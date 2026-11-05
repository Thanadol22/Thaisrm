import { sanitizeReceiptRequest } from '@/lib/receiptRequest';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { NextRequest, NextResponse } from 'next/server';
import { cleanNameFields } from '@/lib/personName';
import prisma from '@/lib/prisma';
import { getSystemSettings } from '@/lib/services/settingsService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { reviewSlip } from '@/lib/services/slipReviewService';
import { byCreatedAtDesc, getPaymentSlipSnapshot } from '@/lib/services/paymentSlipSnapshot';
import { getAdminAttachedSlipUrl, isSponsorAttachedSlipUrl } from '@/lib/adminAttachedSlip';
import {
  ADD_ON_MERGED_STATUS,
  isAddOnPayload,
  parseSlipPayload,
  slipActivityList,
} from '@/lib/services/registrationAddOnService';
import { isMainProgram, mainProgramPrice, type MeetingPricing } from '@/lib/registrationRules';
import { normalizeMemberNo } from '@/lib/memberRules';
import { isGroupConferenceTicket, isGroupMembershipTicket } from '@/lib/slipKind';
import { slipTransferView } from '@/lib/slipTransfer';


type GroupPaidInfo = { slipId: string; ticketCode: string; companyName: string; price: number };

/**
 * กิจกรรมที่บริษัทลงทะเบียนเพิ่มให้สมาชิก (รวมเข้ารายการเดิมแต่ยอดเงินอยู่ในบิลกลุ่ม)
 * อ่านจาก marker ใน addOnSlipIds รูปแบบ `${groupSlipId}:${memberNo}` → Map<originalSlipId, Map<activityId, ผู้ชำระ>>
 */
async function resolveGroupPaidActivities(slips: any[]): Promise<Map<string, Map<string, GroupPaidInfo>>> {
  const result = new Map<string, Map<string, GroupPaidInfo>>();
  try {
    const markersBySlip = new Map<string, { groupSlipId: string; memberKey: string }[]>();
    slips.forEach((s: any) => {
      const ids = parseSlipPayload(s.selected_activities)?.addOnSlipIds;
      if (!Array.isArray(ids)) return;
      const markers = ids
        .map((m: unknown) => String(m))
        .filter((m: string) => m.includes(':'))
        .map((m: string) => {
          const i = m.lastIndexOf(':');
          return { groupSlipId: m.slice(0, i), memberKey: normalizeMemberNo(m.slice(i + 1)) };
        });
      if (markers.length > 0) markersBySlip.set(s.slip_id, markers);
    });
    const groupSlipIds = Array.from(new Set(Array.from(markersBySlip.values()).flat().map((m) => m.groupSlipId)));
    if (groupSlipIds.length === 0) return result;

    const groupSlips = (await getPaymentSlipSnapshot()).filter((g) => groupSlipIds.includes(g.slip_id));
    const groupById = new Map(groupSlips.map((g) => [g.slip_id, g]));
    markersBySlip.forEach((markers, originalId) => {
      const paid = new Map<string, GroupPaidInfo>();
      markers.forEach(({ groupSlipId, memberKey }) => {
        const group = groupById.get(groupSlipId);
        const payload = parseSlipPayload(group?.selected_activities);
        if (!group || !Array.isArray(payload?.attendees)) return;
        const att = payload.attendees.find((a: any) =>
          a?.isAddOn &&
          a.addOnOriginalSlipId === originalId &&
          normalizeMemberNo(a.memberNo || a.member_no) === memberKey
        );
        if (!att) return;
        const acts: any[] = Array.isArray(att.selectedActivities) && typeof att.selectedActivities[0] === 'object'
          ? att.selectedActivities
          : (att.selectedProgramIds || []).map((id: string) => ({ id }));
        acts.forEach((a: any) => {
          if (!a?.id) return;
          paid.set(String(a.id), {
            slipId: group.slip_id,
            ticketCode: group.ticket_code || '',
            companyName: payload.companyName || payload.groupContact?.coordinatorName || group.guest_name || '',
            price: Number(a.price) || 0,
          });
        });
      });
      if (paid.size > 0) result.set(originalId, paid);
    });
  } catch (err) {
    console.warn('Could not resolve group-paid add-on activities:', err);
  }
  return result;
}

/** ติดป้ายผู้ชำระ (บริษัท) ให้กิจกรรมที่ชำระในบิลกลุ่ม */
function tagGroupPaidActivities(activities: any, paid: Map<string, GroupPaidInfo> | undefined) {
  if (!paid || !Array.isArray(activities)) return activities;
  return activities.map((a: any) => {
    const by = a?.id ? paid.get(String(a.id)) : undefined;
    return by ? { ...a, paidByGroup: by } : a;
  });
}

// ส่งอีเมล (รวมงานใน after()) ทีละฉบับ — ให้เวลาพอสำหรับกลุ่มใหญ่
export const maxDuration = 300;

function attendeeHasMainProgram(att: any): boolean {
  const acts = [
    ...(Array.isArray(att?.selectedActivities) ? att.selectedActivities : []),
    ...(Array.isArray(att?.activities) ? att.activities : []),
  ];
  // ไม่มีข้อมูลกิจกรรม = ลงเฉพาะการประชุมหลัก
  if (acts.length === 0 && !att?.programNameTh && !att?.programNameEn) return true;
  const isMainName = (name: unknown) => {
    const n = String(name || '').toLowerCase();
    return n.includes('การประชุมหลัก') || n.includes('main');
  };
  return (
    acts.some((a: any) =>
      typeof a === 'object' && a !== null
        ? isMainProgram(a) || isMainName(a.name)
        : a === 'main' || isMainName(a)
    ) ||
    isMainName(att?.programNameTh) ||
    isMainName(att?.programNameEn)
  );
}

/**
 * ส่วนลดคูปองของผู้ลงทะเบียนในกลุ่ม: ใช้ค่าที่บันทึกไว้ตอนลงทะเบียน (รวมถึง 0)
 * ประมาณค่าเฉพาะรายการเก่าที่ไม่มีข้อมูลส่วนลด โดยคูปองครอบคลุมเฉพาะการประชุมหลักของสมาชิก
 */
function estimateAttendeeCouponDiscount(att: any, couponRecord: any, meeting: MeetingPricing | null): number {
  if (!att) return 0;
  // ลงเพิ่ม: ได้ส่วนลดเฉพาะกรณีลงการประชุมหลักเพิ่มด้วยคูปองบริษัท (ใช้ค่าที่บันทึกไว้เท่านั้น)
  if (att.isAddOn) return Number(att.discountTotal ?? att.discountAmount) || 0;
  const stored = att.discountTotal ?? att.discountAmount;
  if (stored !== undefined && stored !== null && stored !== '') return Number(stored) || 0;

  const isMember = Boolean(att.isMember || att.memberNo) && !att.isExpiredMember;
  if (!isMember) return 0;
  const type = String(couponRecord?.discount_type || 'free').toLowerCase();
  if (type === 'fixed') return Number(couponRecord?.discount_value) || 0;
  // คูปองฟรีครอบคลุมการประชุมหลัก: ใช้ราคาสมาชิกที่ตั้งไว้ในการประชุมของรายการนี้
  return attendeeHasMainProgram(att) ? mainProgramPrice(meeting, true, att.attendanceType === 'online' ? 'online' : 'onsite') : 0;
}

// GET: Fetch all payment slips for Admin Review
export async function GET(request: NextRequest) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { searchParams } = new URL(request.url);
    const meetingId = searchParams.get('meetingId');
    const status = searchParams.get('status');
    const settings = await getSystemSettings();
    const defaultBank = settings.bank_name || 'ธนาคารกสิกรไทย (KBANK)';

    let formattedSlips: any[] = [];

    const slipsModel = (prisma as any).payment_slips || (prisma as any).paymentSlip;

    const parseActivitiesData = (act: any, slipAmount?: any): any => {
      if (!act) return { activities: [], isMembership: false, isGroupMembership: false, isGroupConference: false, isFormatChange: false, formatChangePayload: null, memberPayload: null, guestPayload: null, groupPayload: null };
      let parsed = act;
      if (typeof act === 'string') {
        try {
          parsed = JSON.parse(act);
        } catch {
          return { activities: [], isMembership: false, isGroupMembership: false, isGroupConference: false, isFormatChange: false, formatChangePayload: null, memberPayload: null, guestPayload: null, groupPayload: null };
        }
      }

      if (
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        (parsed.type === 'membership_group_registration' || (parsed.isGroup && Array.isArray(parsed.applicants) && parsed.applicants.length > 0))
      ) {
        const applicantCount = parsed.applicants?.length || 1;
        const effectivePrice = Number(slipAmount) || Number(parsed.amount) || (applicantCount * 1000);
        // ผู้สมัครที่พบบัญชีสมาชิกเดิมตอนสมัคร (renewMemberNo) = การต่ออายุ
        const renewalCount = Array.isArray(parsed.applicants)
          ? parsed.applicants.filter((a: any) => a?.renewMemberNo).length
          : 0;
        return {
          activities: [{
            id: 'membership_group_registration',
            name: renewalCount > 0
              ? `ค่าสมัครและต่ออายุสมาชิกแบบกลุ่ม (${parsed.companyName || 'Corporate'} - ${applicantCount} ท่าน ต่ออายุ ${renewalCount} ท่าน)`
              : `ค่าสมัครสมาชิกแบบกลุ่ม (${parsed.companyName || 'Corporate'} - ${applicantCount} ท่าน)`,
            type: 'membership_group_registration',
            price: effectivePrice,
            rateBadgeTh: `กลุ่ม ${applicantCount} ท่าน`,
            rateBadgeEn: `Group (${applicantCount})`,
          }],
          isMembership: true,
          isGroupMembership: true,
          isGroupConference: false,
          isFormatChange: false,
          formatChangePayload: null,
          memberPayload: null,
          guestPayload: null,
          groupPayload: parsed,
        };
      }

      if (
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        (parsed.type === 'conference_group_registration' || (parsed.isGroup && Array.isArray(parsed.attendees) && parsed.attendees.length > 0))
      ) {
        const attendeeCount = Array.isArray(parsed.attendees) ? parsed.attendees.length : 1;
        const attendeesSum = Array.isArray(parsed.attendees)
          ? parsed.attendees.reduce((sum: number, a: any) => sum + Number(a.subtotal || a.price || 0), 0)
          : 0;
        const effectivePrice = Number(slipAmount) || Number(parsed.amount) || attendeesSum || 0;
        const hasMemberAttendees = Array.isArray(parsed.attendees) && parsed.attendees.some((a: any) => a.isMember || a.memberNo);
        const groupActivities: any[] = [{
          id: 'conference_group_registration',
          name: hasMemberAttendees
            ? `ลงทะเบียนประชุมแบบกลุ่ม - สมาชิกสมาคม (${parsed.companyName || 'Corporate'} - รวม ${attendeeCount} ท่าน)`
            : `ลงทะเบียนประชุมแบบกลุ่ม (${parsed.companyName || 'Corporate'} - รวม ${attendeeCount} ท่าน)`,
          type: 'conference_group',
          price: effectivePrice,
          rateBadgeTh: hasMemberAttendees ? `กลุ่มสมาชิก ${attendeeCount} ท่าน` : `กลุ่ม ${attendeeCount} ท่าน`,
          rateBadgeEn: hasMemberAttendees ? `Member Group (${attendeeCount})` : `Group (${attendeeCount})`,
        }];

        return {
          activities: groupActivities,
          isMembership: false,
          isGroupMembership: false,
          isGroupConference: true,
          hasMemberAttendees,
          isFormatChange: false,
          formatChangePayload: null,
          memberPayload: null,
          guestPayload: null,
          groupPayload: parsed,
        };
      }

      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.type === 'membership_registration') {
        // ไม่มียอดในสลิป: ใช้ค่าสมาชิกจากหน้าตั้งค่าระบบ
        const effectivePrice = Number(slipAmount) || Number(parsed.amount) || settings.annual_membership_fee;
        // ตอนสมัครพบบัญชีสมาชิกเดิม -> บันทึก renewMemberNo ไว้ = การต่ออายุ
        const renewMemberNo = parsed.renewMemberNo || null;
        return {
          activities: [{
            id: 'membership_registration',
            name: renewMemberNo ? 'ค่าต่ออายุสมาชิก' : 'ค่าสมัครสมาชิก',
            type: 'membership_registration',
            price: effectivePrice,
            rateBadgeTh: renewMemberNo ? 'ต่ออายุสมาชิก' : 'สมัครสมาชิกใหม่',
            rateBadgeEn: renewMemberNo ? 'Renewal' : 'New Member',
          }],
          isMembership: true,
          renewMemberNo,
          isGroupMembership: false,
          isGroupConference: false,
          isFormatChange: false,
          formatChangePayload: null,
          memberPayload: parsed.memberPayload || null,
          guestPayload: null,
          groupPayload: null,
        };
      }

      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.isFormatChange) {
        const origFmt = parsed.originalFormat === 'onsite' ? 'Onsite' : 'Online';
        const targetFmt = parsed.targetFormat === 'onsite' ? 'Onsite' : 'Online';
        const effectivePrice = Number(slipAmount) || Number(parsed.changeFee) || 0;
        return {
          activities: [{
            id: 'format_change',
            // รายการเปลี่ยนแปลงที่แอดมินบันทึกเอง (เปลี่ยนผู้ลงทะเบียน / เปลี่ยนรายการ) ใช้ข้อความที่ระบุแทนรูปแบบ
            name: `ค่าธรรมเนียมเปลี่ยนรูปแบบการเข้าร่วม ${parsed.changeLabel || `(${origFmt} ➔ ${targetFmt})`}`,
            type: 'format_change',
            price: effectivePrice,
            rateBadgeTh: parsed.changeBadge || `เปลี่ยนเป็น ${targetFmt}`,
            rateBadgeEn: `Change to ${targetFmt}`,
          }],
          isMembership: false,
          isGroupMembership: false,
          isGroupConference: false,
          isFormatChange: true,
          formatChangePayload: parsed,
          memberPayload: null,
          guestPayload: null,
          groupPayload: null,
        };
      }

      if (Array.isArray(parsed)) {
        const activities = parsed.map((actItem: any) => {
          if (parsed.length === 1 && (!actItem.price || Number(actItem.price) === 0) && Number(slipAmount) > 0) {
            return { ...actItem, price: Number(slipAmount) };
          }
          return actItem;
        });
        return { activities, isMembership: false, isGroupMembership: false, isGroupConference: false, isFormatChange: false, formatChangePayload: null, memberPayload: null, guestPayload: null, groupPayload: null };
      }

      if (parsed && typeof parsed === 'object') {
        const actsList = Array.isArray(parsed.activities)
          ? parsed.activities
          : (Array.isArray(parsed.selectedActivities) ? parsed.selectedActivities : []);

        const activities = actsList.map((actItem: any) => {
          if (actsList.length === 1 && (!actItem.price || Number(actItem.price) === 0) && Number(slipAmount) > 0) {
            return { ...actItem, price: Number(slipAmount) };
          }
          return actItem;
        });

        if (activities.length === 0 && (parsed.programNameTh || parsed.selectedPackage || (slipAmount && Number(slipAmount) > 0))) {
          activities.push({
            id: 'registration_package',
            name: parsed.programNameTh || parsed.selectedPackage || 'การลงทะเบียนประชุมวิชาการ',
            price: Number(slipAmount) || 0,
          });
        }

        const guestPayload = {
          nameTh: parsed.nameTh || (parsed.attendees?.[0]?.nameTh) || null,
          nameEn: parsed.nameEn || (parsed.attendees?.[0]?.nameEn) || null,
          email: parsed.email || (parsed.attendees?.[0]?.email) || null,
          phone: parsed.phone || (parsed.attendees?.[0]?.phone) || parsed.mobile || (parsed.attendees?.[0]?.mobile) || null,
          workplace: parsed.workplace || (parsed.attendees?.[0]?.workplace) || null,
          position: parsed.position || (parsed.attendees?.[0]?.position) || null,
          positionCode: parsed.positionCode || (parsed.attendees?.[0]?.positionCode) || null,
          attendanceType: parsed.attendanceType || (parsed.attendees?.[0]?.attendanceType) || null,
          dietaryPreference: parsed.dietaryPreference || (parsed.attendees?.[0]?.dietaryPreference) || null,
          foodAllergies: parsed.foodAllergies || (parsed.attendees?.[0]?.foodAllergies) || null,
          specialRequirements: parsed.specialRequirements || (parsed.attendees?.[0]?.specialRequirements) || null,
          isFellow: Boolean(parsed.isFellow || parsed.priceTier === 'fellow' || parsed.attendees?.[0]?.isFellow),
        };

        return {
          activities,
          isMembership: Boolean(parsed.type === 'membership_registration' || parsed.memberPayload),
          isGroupMembership: false,
          isGroupConference: false,
          isFormatChange: false,
          formatChangePayload: null,
          memberPayload: parsed.memberPayload || null,
          guestPayload,
          groupPayload: null,
        };
      }

      return { activities: [], isMembership: false, isGroupMembership: false, isGroupConference: false, isFormatChange: false, formatChangePayload: null, memberPayload: null, guestPayload: null, groupPayload: null };
    };

    const resolveSlipCouponAndDiscount = (
      s: any,
      parsedAct: any,
      companyName: string,
      ctx: {
        allCoupons: any[];
        allCouponUsages: any[];
        allSponsorGroupMembers: any[];
        allMeetingAttendances: any[];
      }
    ) => {
      const { allCoupons, allCouponUsages, allSponsorGroupMembers, allMeetingAttendances } = ctx;
      // ราคาจากการตั้งค่าการประชุมของรายการนี้ (ไม่มีราคาฝังในโค้ด)
      const meetingPricing: MeetingPricing | null = s.meetings || (s.pricing_tiers !== undefined ? { pricing_tiers: s.pricing_tiers, base_price: s.base_price } : null);
      const mainMemberPrice = mainProgramPrice(meetingPricing, true, 'onsite');

      const matchedUsages = allCouponUsages.filter(
        (cu: any) => (s.ticket_code && cu.ticket_code === s.ticket_code) || (s.slip_id && cu.slip_id === s.slip_id)
      );

      const matchedSgm = allSponsorGroupMembers.filter(
        (sgm: any) => s.ticket_code && sgm.ticket_code === s.ticket_code
      );

      let couponCode = parsedAct.groupPayload?.couponCode || parsedAct.groupPayload?.couponData?.code || null;
      if (!couponCode && matchedUsages.length > 0) {
        couponCode = matchedUsages[0]?.coupon?.code || null;
      }
      if (!couponCode && matchedSgm.length > 0) {
        couponCode = matchedSgm.find((m: any) => m.coupon_code)?.coupon_code || null;
      }
      // ดูคูปองจาก meeting_attendances เฉพาะรายการกลุ่ม — รายบุคคลไม่มีคูปอง
      // (สมาชิกที่เคยลงแบบกลุ่มแล้วลงรายบุคคลเพิ่ม จะมีคูปองของรายการกลุ่มติดอยู่ที่ attendance)
      if (!couponCode && parsedAct.groupPayload) {
        const matchedAtt = allMeetingAttendances.find(
          (a: any) => a.meeting_id === s.meeting_id && (
            (s.member_no && a.member_no === s.member_no) ||
            (parsedAct.groupPayload?.attendees && Array.isArray(parsedAct.groupPayload.attendees) &&
             parsedAct.groupPayload.attendees.some((att: any) => att.memberNo && att.memberNo === a.member_no))
          )
        );
        if (matchedAtt?.coupon_code) {
          couponCode = matchedAtt.coupon_code;
        }
      }

      const couponRecord = couponCode
        ? allCoupons.find((c: any) => c.code?.toUpperCase() === couponCode?.toUpperCase()) || matchedUsages[0]?.coupon || null
        : null;

      const attendees = parsedAct.groupPayload?.attendees || [];
      const attendeesCount = Array.isArray(attendees) ? attendees.length : 1;

      const couponInfo = couponRecord
        ? {
            code: couponRecord.code,
            companyName: couponRecord.company_name,
            discountType: couponRecord.discount_type,
            discountValue: Number(couponRecord.discount_value) || 0,
            remarks: couponRecord.remarks,
            usedCount: matchedUsages.length || matchedSgm.length || attendeesCount,
          }
        : (parsedAct.groupPayload?.couponData
          ? {
              code: parsedAct.groupPayload.couponData.code || couponCode,
              companyName: parsedAct.groupPayload.couponData.companyName,
              discountType: parsedAct.groupPayload.couponData.discountType || 'free',
              discountValue: Number(parsedAct.groupPayload.couponData.discountValue) || 0,
              remarks: parsedAct.groupPayload.couponData.description,
              usedCount: attendeesCount,
            }
          : (couponCode
            ? {
                code: couponCode,
                companyName: companyName,
                discountType: 'free',
                discountValue: 0,
                remarks: null,
                usedCount: matchedSgm.length || attendeesCount,
              }
            : null));

      // 1. Calculate discount across attendees if group attendees are present
      let calculatedAttendeesDiscount = 0;
      if (Array.isArray(attendees) && attendees.length > 0) {
        calculatedAttendeesDiscount = attendees.reduce((sum: number, att: any) => {
          const matchedCu = matchedUsages.find(
            (cu: any) => (att.memberNo && cu.member_no === att.memberNo) ||
              (att.email && cu.attendee_email?.toLowerCase() === att.email.toLowerCase()) ||
              (att.nameTh && cu.attendee_name === att.nameTh)
          );
          if (matchedCu?.discount_applied && Number(matchedCu.discount_applied) > 0) {
            return sum + Number(matchedCu.discount_applied);
          }
          return sum + (couponCode ? estimateAttendeeCouponDiscount(att, couponRecord, meetingPricing) : 0);
        }, 0);
      }

      // 2. Sum from matchedUsages directly
      let usageSum = 0;
      if (matchedUsages.length > 0) {
        usageSum = matchedUsages.reduce((sum: number, cu: any) => sum + (Number(cu.discount_applied) || 0), 0);
        if (usageSum === 0 && (couponRecord?.discount_type === 'free' || couponInfo?.discountType === 'free')) {
          usageSum = matchedUsages.length * mainMemberPrice;
        }
      }

      // 3. Payload discount amount
      const payloadDiscount = Number(parsedAct.groupPayload?.discountAmount) || 0;

      // 4. Difference from original total
      let diffDiscount = 0;
      if (Array.isArray(attendees) && attendees.length > 0) {
        const origSum = attendees.reduce((sum: number, a: any) => sum + Number(a.originalTotal || a.subtotal || a.price || 0), 0);
        if (origSum > Number(s.amount)) {
          diffDiscount = origSum - Number(s.amount);
        }
      }

      // 5. If individual registration with free coupon
      let singleFreeDiscount = 0;
      if (!Array.isArray(attendees) || attendees.length === 0) {
        if (couponRecord?.discount_type === 'free' || couponInfo?.discountType === 'free' || Boolean(couponCode)) {
          singleFreeDiscount = mainMemberPrice;
        }
      }

      // Combine by taking the most accurate and complete discount value
      const discountTotal = Math.max(
        calculatedAttendeesDiscount,
        usageSum,
        payloadDiscount,
        diffDiscount,
        singleFreeDiscount
      );

      const couponUsagesList: any[] = matchedUsages.map((cu: any) => ({
        id: cu.id.toString(),
        couponCode: cu.coupon?.code || couponCode,
        memberNo: cu.member_no,
        attendeeName: cu.attendee_name,
        attendeeEmail: cu.attendee_email,
        attendeePhone: cu.attendee_phone,
        workplace: cu.workplace,
        discountApplied: Number(cu.discount_applied) > 0 ? Number(cu.discount_applied) : (couponRecord?.discount_type === 'free' ? mainMemberPrice : 0),
        finalAmount: Number(cu.final_amount) || 0,
      }));

      if (couponUsagesList.length === 0 && (couponRecord || couponCode)) {
        if (matchedSgm.length > 0) {
          matchedSgm.forEach((sgm: any) => {
            const attInGroup = attendees.find(
              (a: any) => (a.memberNo && a.memberNo === sgm.member_no) || (a.email && a.email.toLowerCase() === sgm.attendee_email?.toLowerCase())
            );
            const discount = Number(sgm.discount_amount) > 0
              ? Number(sgm.discount_amount)
              : (attInGroup ? estimateAttendeeCouponDiscount(attInGroup, couponRecord, meetingPricing) : 0);
            if (discount <= 0) return;

            couponUsagesList.push({
              id: sgm.id ? sgm.id.toString() : `sgm-${sgm.member_no}`,
              couponCode: sgm.coupon_code || couponCode,
              memberNo: sgm.member_no,
              attendeeName: sgm.attendee_name,
              attendeeEmail: sgm.attendee_email,
              attendeePhone: sgm.attendee_phone,
              workplace: sgm.workplace,
              discountApplied: discount,
              finalAmount: Number(sgm.net_price) || 0,
            });
          });
        } else if (Array.isArray(attendees) && attendees.length > 0) {
          attendees.forEach((att: any, idx: number) => {
            const discount = estimateAttendeeCouponDiscount(att, couponRecord, meetingPricing);
            if (discount <= 0) return; // ผู้ที่ลงเพิ่ม บุคคลทั่วไป หรือไม่ได้ลงการประชุมหลัก ไม่ได้ใช้สิทธิ์คูปอง
            couponUsagesList.push({
              id: `att-${idx}`,
              couponCode: couponCode,
              memberNo: att.memberNo || null,
              attendeeName: att.nameTh || att.nameEn || '',
              attendeeEmail: att.email || '',
              attendeePhone: att.mobile || '',
              workplace: att.workplace || companyName || '',
              discountApplied: discount,
              finalAmount: Math.max(0, Number(att.subtotal || att.price || 0) - discount),
            });
          });
        }
      } else if (Array.isArray(attendees) && attendees.length > couponUsagesList.length && (couponRecord || couponCode)) {
        // Supplement any missing group attendees to couponUsagesList
        attendees.forEach((att: any, idx: number) => {
          const alreadyInList = couponUsagesList.some(
            (cu: any) => (att.memberNo && cu.memberNo === att.memberNo) ||
              (att.email && cu.attendeeEmail?.toLowerCase() === att.email.toLowerCase()) ||
              (att.nameTh && cu.attendeeName === att.nameTh)
          );
          const discount = alreadyInList ? 0 : estimateAttendeeCouponDiscount(att, couponRecord, meetingPricing);
          if (discount > 0) {
            couponUsagesList.push({
              id: `att-supp-${idx}`,
              couponCode: couponCode,
              memberNo: att.memberNo || null,
              attendeeName: att.nameTh || att.nameEn || '',
              attendeeEmail: att.email || '',
              attendeePhone: att.mobile || att.phone || '',
              workplace: att.workplace || companyName || '',
              discountApplied: discount,
              finalAmount: Math.max(0, Number(att.subtotal || att.price || 0) - discount),
            });
          }
        });
      }

      return {
        couponCode,
        couponInfo,
        discountTotal,
        couponUsagesList,
        mainMemberPrice,
      };
    };

    if (slipsModel) {
      // สลิปทั้งตารางจากแคชที่ตรวจการเปลี่ยนแปลงแล้ว (selected_activities มีขนาดใหญ่) ใช้ทั้งรายการหลักและรายการเพิ่มเติม
      const allSlips = await getPaymentSlipSnapshot();
      const inMeeting = (s: { meeting_id: string }) => !meetingId || s.meeting_id === meetingId;
      // รายการเพิ่มเติมที่รวมเข้ารายการเดิมแล้วจะแสดงเป็นประวัติการชำระของรายการเดิมแทน
      const matchesStatus = (s: { status: string }) =>
        status && status !== 'all' ? s.status === status : s.status !== ADD_ON_MERGED_STATUS;
      const listed = allSlips.filter((s) => inMeeting(s) && matchesStatus(s)).sort(byCreatedAtDesc);

      const listedMemberNos = [...new Set(listed.map((s) => s.member_no).filter((v): v is string => Boolean(v)))];
      const [slipMembers, slipMeetings] = await Promise.all([
        listedMemberNos.length > 0
          ? prisma.member.findMany({
              where: { member_no: { in: listedMemberNos } },
              select: {
                member_no: true,
                fullNameTh: true,
                fullNameEn: true,
                email: true,
                mobile: true,
                workplace: true,
                position: true,
              },
            })
          : Promise.resolve([]),
        prisma.meetings.findMany({ select: { meeting_id: true, meeting_name: true, meeting_date: true, pricing_tiers: true, base_price: true } }),
      ]);
      const memberByNo = new Map(slipMembers.map((m) => [m.member_no, m]));
      const meetingById = new Map(slipMeetings.map((m) => [m.meeting_id, m]));
      const slips = listed.map((s) => ({
        ...s,
        members: (s.member_no && memberByNo.get(s.member_no)) || null,
        meetings: meetingById.get(s.meeting_id) || null,
      }));

      const allTicketCodes = slips.map((s: any) => s.ticket_code).filter(Boolean);
      const allSlipIds = slips.map((s: any) => s.slip_id).filter(Boolean);

      let allCouponUsages: any[] = [];
      let allCoupons: any[] = [];
      let allSponsors: any[] = [];
      let allSponsorGroupMembers: any[] = [];
      let allMeetingAttendances: any[] = [];
      let allAttendeeMembers: any[] = [];
      try {
        allCouponUsages = await prisma.coupon_usages.findMany({
          where: {
            OR: [
              { ticket_code: { in: allTicketCodes } },
              { slip_id: { in: allSlipIds } },
            ],
          },
          include: {
            coupon: true,
          },
        });
        allCoupons = await prisma.coupons.findMany();
        allSponsors = await (prisma as any).sponsors.findMany();
        try {
          allSponsorGroupMembers = await (prisma as any).sponsor_group_members.findMany({
            where: { ticket_code: { in: allTicketCodes } },
          });
        } catch {
          allSponsorGroupMembers = await prisma.$queryRawUnsafe(
            `SELECT * FROM sponsor_group_members WHERE ticket_code = ANY($1::varchar[])`,
            allTicketCodes
          );
        }
        allMeetingAttendances = await prisma.meeting_attendances.findMany({
          where: {
            meeting_id: { in: slips.map((s: any) => s.meeting_id).filter(Boolean) },
            coupon_code: { not: null },
          },
          select: {
            attendance_id: true,
            meeting_id: true,
            member_no: true,
            coupon_code: true,
            sponsor_id: true,
            sponsor_company_name: true,
          },
        });

        // Query member profiles for all group attendees to enrich mobile/phone numbers
        const allMemberNosToLookup = new Set<string>();
        const allAttendeeEmailsToLookup = new Set<string>();
        slips.forEach((s: any) => {
          if (s.member_no) {
            allMemberNosToLookup.add(String(s.member_no).trim());
            allMemberNosToLookup.add(String(s.member_no).trim().padStart(4, '0'));
          }
          const parsed = typeof s.selected_activities === 'string'
            ? (() => { try { return JSON.parse(s.selected_activities); } catch { return {}; } })()
            : (s.selected_activities || {});
          const attendees = parsed.attendees || parsed.applicants || [];
          if (Array.isArray(attendees)) {
            attendees.forEach((a: any) => {
              if (a.memberNo) {
                allMemberNosToLookup.add(String(a.memberNo).trim());
                allMemberNosToLookup.add(String(a.memberNo).trim().padStart(4, '0'));
              }
              if (a.email) {
                allAttendeeEmailsToLookup.add(String(a.email).trim().toLowerCase());
              }
            });
          }
        });

        if (allMemberNosToLookup.size > 0 || allAttendeeEmailsToLookup.size > 0) {
          try {
            allAttendeeMembers = await prisma.member.findMany({
              where: {
                OR: [
                  ...(allMemberNosToLookup.size > 0 ? [{ member_no: { in: Array.from(allMemberNosToLookup) } }] : []),
                  ...(allAttendeeEmailsToLookup.size > 0 ? [{ email: { in: Array.from(allAttendeeEmailsToLookup) } }] : []),
                ],
              },
              select: {
                member_no: true,
                fullNameTh: true,
                fullNameEn: true,
                email: true,
                mobile: true,
                lineId: true,
                workplace: true,
                position: true,
              },
            });
          } catch (memErr) {
            console.warn('Could not query attendee members:', memErr);
          }
        }
      } catch (cErr) {
        console.warn('Could not query coupon data for slips:', cErr);
      }

      // ── การลงทะเบียนเพิ่มเติม: รายการเดิมของรายการที่รออนุมัติ และประวัติรายการที่รวมแล้ว ──
      const pendingAddOnOriginalIds: string[] = slips
        .filter((s: any) => isAddOnPayload(s.selected_activities))
        .map((s: any) => parseSlipPayload(s.selected_activities)?.originalSlipId)
        .filter(Boolean);
      const addOnOriginalsById = new Map<string, any>();
      const pendingAddOnCountByOriginal = new Map<string, number>();
      slips.forEach((s: any) => {
        if (s.status !== 'pending' || !isAddOnPayload(s.selected_activities)) return;
        const originalId = parseSlipPayload(s.selected_activities)?.originalSlipId;
        if (originalId) pendingAddOnCountByOriginal.set(originalId, (pendingAddOnCountByOriginal.get(originalId) || 0) + 1);
      });
      const mergedAddOnsByOriginal = new Map<string, any[]>();
      try {
        const originals = allSlips.filter((s) => pendingAddOnOriginalIds.includes(s.slip_id));
        const mergedAddOns = allSlips
          .filter((s) => s.status === ADD_ON_MERGED_STATUS && inMeeting(s))
          .sort((a, b) => -byCreatedAtDesc(a, b));
        originals.forEach((o: any) => addOnOriginalsById.set(o.slip_id, o));
        mergedAddOns.forEach((a: any) => {
          const originalId = parseSlipPayload(a.selected_activities)?.originalSlipId;
          if (!originalId) return;
          const list = mergedAddOnsByOriginal.get(originalId) || [];
          list.push({
            slipId: a.slip_id,
            ticketCode: a.ticket_code || '',
            amount: a.amount,
            bank: a.bank || '',
            ...slipTransferView(a),
            refNo: a.ref_no || '',
            slipUrl: a.slip_url,
            activities: slipActivityList(a.selected_activities),
            reviewedBy: a.reviewed_by || '',
            reviewedAt: a.reviewed_at ? new Date(a.reviewed_at).toISOString() : null,
          });
          mergedAddOnsByOriginal.set(originalId, list);
        });
      } catch (addOnErr) {
        console.warn('Could not query add-on registrations:', addOnErr);
      }

      const groupPaidByOriginal = await resolveGroupPaidActivities(slips);

      formattedSlips = slips.map((s: any) => {
        const parsedAct = parseActivitiesData(s.selected_activities, s.amount);
        const addOnPayload = isAddOnPayload(s.selected_activities) ? parseSlipPayload(s.selected_activities) : null;
        const addOnOriginal = addOnPayload ? addOnOriginalsById.get(addOnPayload.originalSlipId) : null;

        const hasMemberAttendees = Boolean(
          parsedAct.hasMemberAttendees ||
          (parsedAct.groupPayload?.attendees && Array.isArray(parsedAct.groupPayload.attendees) &&
           parsedAct.groupPayload.attendees.some((a: any) => a.isMember || a.memberNo))
        );
        const isMember = (s.is_member && s.members) || hasMemberAttendees;
        const isGroupConference = parsedAct.isGroupConference || isGroupConferenceTicket(s.ticket_code);
        const isCorporate = parsedAct.isGroupMembership || isGroupConference || isGroupConferenceTicket(s.ticket_code) || isGroupMembershipTicket(s.ticket_code);
        const companyName = parsedAct.groupPayload?.companyName || (isCorporate ? s.guest_workplace : null) || '';

        // Enrich attendees and applicants with mobile/phone from members table
        if (parsedAct.groupPayload?.attendees && Array.isArray(parsedAct.groupPayload.attendees)) {
          parsedAct.groupPayload.attendees.forEach((att: any) => {
            const mem = allAttendeeMembers.find((m: any) => {
              if (att.memberNo && (
                String(m.member_no).trim() === String(att.memberNo).trim() ||
                String(m.member_no).trim() === String(att.memberNo).trim().padStart(4, '0') ||
                parseInt(m.member_no, 10) === parseInt(att.memberNo, 10)
              )) {
                return true;
              }
              if (att.email && m.email && m.email.trim().toLowerCase() === att.email.trim().toLowerCase()) {
                return true;
              }
              return false;
            });
            const sgm = allSponsorGroupMembers.find((sg: any) => s.ticket_code && sg.ticket_code === s.ticket_code && (
              (att.memberNo && (
                String(sg.member_no).trim() === String(att.memberNo).trim() ||
                String(sg.member_no).trim() === String(att.memberNo).trim().padStart(4, '0') ||
                parseInt(sg.member_no, 10) === parseInt(att.memberNo, 10)
              )) ||
              (att.email && sg.attendee_email && sg.attendee_email.trim().toLowerCase() === att.email.trim().toLowerCase())
            ));

            const phoneVal = att.mobile || att.phone || att.tel || mem?.mobile || sgm?.attendee_phone || '';
            att.mobile = phoneVal;
            att.phone = phoneVal;
            att.lineId = att.lineId || mem?.lineId || '';
            att.workplace = att.workplace || mem?.workplace || companyName || '';
            att.position = att.position || mem?.position || '';
          });
        }

        if (parsedAct.groupPayload?.applicants && Array.isArray(parsedAct.groupPayload.applicants)) {
          parsedAct.groupPayload.applicants.forEach((app: any) => {
            const mem = allAttendeeMembers.find((m: any) => {
              if (app.memberNo && (
                String(m.member_no).trim() === String(app.memberNo).trim() ||
                String(m.member_no).trim() === String(app.memberNo).trim().padStart(4, '0') ||
                parseInt(m.member_no, 10) === parseInt(app.memberNo, 10)
              )) {
                return true;
              }
              if (app.email && m.email && m.email.trim().toLowerCase() === app.email.trim().toLowerCase()) {
                return true;
              }
              return false;
            });
            const phoneVal = app.mobile || app.phone || app.tel || mem?.mobile || '';
            app.mobile = phoneVal;
            app.phone = phoneVal;
            app.lineId = app.lineId || mem?.lineId || '';
          });
        }
        
        const guestPayload: any = parsedAct.guestPayload || {};

        // Isolate company data from personal attendee data (Rule: do not mix personal with corporate)
        const nameTh = isCorporate && companyName
          ? companyName
          : isMember
            ? (s.members?.fullNameTh || 'สมาชิก')
            : (s.guest_name || parsedAct.memberPayload?.full_name_th || guestPayload.nameTh || 'ผู้สมัครทั่วไป');
        const nameEn = isCorporate && companyName
          ? companyName
          : isMember
            ? (s.members?.fullNameEn || '')
            : (parsedAct.memberPayload?.full_name_en || guestPayload.nameEn || '');

        const position = isCorporate
          ? ''
          : isMember
            ? (s.members?.position || '')
            : (parsedAct.memberPayload?.position || guestPayload.position || '');

        const attendanceType = isCorporate
          ? ''
          : (parsedAct.memberPayload?.attendanceType || guestPayload.attendanceType || '');

        // For corporate, use coordinator contact only, NEVER personal attendee email/phone
        let coordinatorEmail = parsedAct.groupPayload?.groupContact?.coordinatorEmail || null;
        let coordinatorPhone = parsedAct.groupPayload?.groupContact?.coordinatorPhone || null;
        let coordinatorName = parsedAct.groupPayload?.groupContact?.coordinatorName || null;

        if (isCorporate && !coordinatorEmail && companyName) {
          const matchedSp = allSponsors.find((sp: any) =>
            sp.name && (
              sp.name.trim().toLowerCase() === companyName.trim().toLowerCase() ||
              companyName.trim().toLowerCase().includes(sp.name.trim().toLowerCase())
            )
          );
          if (matchedSp?.contact_email) {
            coordinatorEmail = matchedSp.contact_email;
            coordinatorName = matchedSp.contact_name || matchedSp.name || coordinatorName;
          }
        }

        const email = isCorporate
          ? (coordinatorEmail || '')
          : isMember
            ? (s.members?.email || '')
            : (s.guest_email || parsedAct.memberPayload?.email || guestPayload.email || '');
        const phone = isCorporate
          ? (coordinatorPhone || '')
          : isMember
            ? (s.members?.mobile || '')
            : (s.guest_phone || parsedAct.memberPayload?.mobile || guestPayload.phone || '');
        const workplace = isCorporate
          ? companyName
          : isMember
            ? (guestPayload.workplace || parsedAct.memberPayload?.workplace || s.members?.workplace || '')
            : (s.guest_workplace || parsedAct.memberPayload?.workplace || guestPayload.workplace || '');

        // Resolve coupon and discount
        const { couponCode, couponInfo, discountTotal, couponUsagesList, mainMemberPrice } = resolveSlipCouponAndDiscount(
          s,
          parsedAct,
          companyName,
          {
            allCoupons,
            allCouponUsages,
            allSponsorGroupMembers,
            allMeetingAttendances,
          }
        );

        const ticketType = addOnPayload
          ? '➕ ลงทะเบียนเพิ่มเติม'
          : parsedAct.isFormatChange
          ? `🔄 ขอเปลี่ยนเป็น ${parsedAct.formatChangePayload?.targetFormat === 'onsite' ? 'Onsite' : 'Online'}`
          : parsedAct.isMembership
            ? (parsedAct.isGroupMembership ? 'Group Membership' : 'Membership Registration')
            : isGroupConference
              ? (hasMemberAttendees
                  ? `Group Member Pass (${parsedAct.groupPayload?.attendees?.length || 0} ท่าน)`
                  : `Group Conference Pass (${parsedAct.groupPayload?.attendees?.length || 0} ท่าน)`)
              : s.is_member
                ? 'Member Pass'
                : 'Non-Member Pass';

        return {
          id: s.slip_id,
          dbId: s.id.toString(),
          meetingId: s.meeting_id,
          meetingName: parsedAct.isMembership
            ? (parsedAct.renewMemberNo ? 'ต่ออายุสมาชิกสมาคม' : 'สมัครสมาชิกสมาคม')
            : parsedAct.isFormatChange
              ? `แจ้งเปลี่ยนรูปแบบ - ${s.meetings?.meeting_name || ''}`
              : addOnPayload
                ? `ลงทะเบียนเพิ่มเติม - ${s.meetings?.meeting_name || ''}`
                : (s.meetings?.meeting_name || ''),
          memberNo: s.member_no,
          isAddOn: Boolean(addOnPayload),
          originalSlipId: addOnPayload?.originalSlipId || null,
          originalTicketCode: addOnPayload?.originalTicketCode || addOnOriginal?.ticket_code || null,
          originalActivities: addOnOriginal ? slipActivityList(addOnOriginal.selected_activities) : [],
          originalStatus: addOnOriginal?.status || null,
          pendingAddOnCount: pendingAddOnCountByOriginal.get(s.slip_id) || 0,
          addOnPayments: mergedAddOnsByOriginal.get(s.slip_id) || [],
          isMember: Boolean(s.is_member || hasMemberAttendees),
          isMembershipRegistration: parsedAct.isMembership,
          renewMemberNo: parsedAct.renewMemberNo || null,
          isGroupMembership: parsedAct.isGroupMembership,
          isGroupConference,
          groupPayload: parsedAct.groupPayload,
          companyName,
          coordinatorName,
          coordinatorEmail,
          coordinatorPhone,
          isFormatChange: parsedAct.isFormatChange,
          formatChangePayload: parsedAct.formatChangePayload,
          memberPayload: parsedAct.memberPayload,
          guestPayload,
          nameTh,
          nameEn,
          position,
          attendanceType,
          email,
          phone,
          workplace,
          ticketType,
          ticketCode: s.ticket_code || '',
          // ป้ายที่แอดมินฝังไว้ในรายการ (เช่น เปลี่ยนผู้ลงทะเบียน / เปลี่ยนรายการ) ให้ดูย้อนหลังเข้าใจ
          adminTag: parseSlipPayload(s.selected_activities)?.adminTag || null,
          cancelInfo: cancelInfoOf(s.status, s.selected_activities),
          // คำขอใบเสร็จรับเงินที่ผู้ลงทะเบียนแจ้งมา
          receiptRequest: sanitizeReceiptRequest(parseSlipPayload(s.selected_activities)?.receiptRequest),
          amount: s.amount,
          bank: s.bank || defaultBank,
          ...slipTransferView(s),
          refNo: s.ref_no || s.slip_id,
          slipUrl: getAdminAttachedSlipUrl(s.slip_url) || s.slip_url,
          adminAttachedSlip: Boolean(getAdminAttachedSlipUrl(s.slip_url)),
          sponsorAttachedSlip: isSponsorAttachedSlipUrl(s.slip_url),
          status: s.status as 'pending' | 'approved' | 'rejected' | 'cancelled',
          notes: s.rejection_reason || undefined,
          resubmitToken: s.resubmit_token,
          selectedActivities: tagGroupPaidActivities(parsedAct.activities, groupPaidByOriginal.get(s.slip_id)),
          createdAt: s.created_at ? new Date(s.created_at).toISOString() : new Date().toISOString(),
          couponCode: couponCode || null,
          couponInfo: couponInfo || null,
          couponUsages: couponUsagesList,
          discountTotal: discountTotal || 0,
          // ราคา Main Program สำหรับสมาชิกจากการตั้งค่าการประชุมของรายการนี้ (ใช้ประมาณส่วนลดคูปองฟรี)
          mainMemberPrice,
          // บันทึกแยกสำหรับผู้ดูแลระบบ (ยอดรวมอยู่ในบิลอื่นแล้ว): ไม่นับรายได้/ยอดค้างชำระซ้ำ
          isAdminLedger: Boolean(parseSlipPayload(s.selected_activities)?.adminOnly),
          includedInTicketCode: parseSlipPayload(s.selected_activities)?.includedInTicketCode || null,
          // ── สถานะย่อยสำหรับ Pay Later flow ──
          isPayLater: !parseSlipPayload(s.selected_activities)?.adminOnly && Boolean(
            s.slip_url === 'PAY_LATER' ||
            s.slip_url === 'pay_later_pending' ||
            (typeof s.bank === 'string' && (s.bank.includes('ชำระเงินภายหลัง') || s.bank.toLowerCase().includes('pay later')))
          ),
          // true = มีสลิปจริง + pending = "ส่งสลิปแล้ว รอตรวจสอบการชำระ"
          isPendingPaymentReview: Boolean(
            s.slip_url &&
            s.slip_url !== 'PAY_LATER' &&
            s.slip_url !== 'pay_later_pending' &&
            s.slip_url !== '/placeholder-slip.png' &&
            s.slip_url !== 'GROUP_REGISTRATION' &&
            s.slip_url !== 'GROUP_MEMBERSHIP' &&
            !s.slip_url.startsWith('TEMP_') &&
            s.status === 'pending'
          ),
        };
      });

    } else {
      // Fallback SQL query
      let query = `
        SELECT 
          s.id, s.slip_id, s.meeting_id, s.member_no, s.guest_name, s.guest_email, s.guest_phone,
          s.guest_workplace, s.is_member, s.ticket_code, s.amount, s.bank, s.transfer_date, s.transfer_time, s.transfer_at,
          s.ref_no, s.slip_url, s.status, s.rejection_reason, s.resubmit_token, s.selected_activities,
          s.reviewed_by, s.reviewed_at, s.created_at, s.updated_at,
          m.full_name_th AS member_full_name_th,
          m.full_name_en AS member_full_name_en,
          m.email AS member_email,
          m.mobile AS member_mobile,
          m.workplace AS member_workplace,
          m.position AS member_position,
          mtg.meeting_name,
          mtg.meeting_date,
          mtg.pricing_tiers,
          mtg.base_price
        FROM payment_slips s
        LEFT JOIN members m ON s.member_no = m.member_no
        LEFT JOIN meetings mtg ON s.meeting_id = mtg.meeting_id
        WHERE 1=1
      `;
      const params: any[] = [];
      if (meetingId) {
        params.push(meetingId);
        query += ` AND s.meeting_id = $${params.length}`;
      }
      if (status && status !== 'all') {
        params.push(status);
        query += ` AND s.status = $${params.length}`;
      }
      query += ` ORDER BY s.created_at DESC`;

      const slips: any[] = await prisma.$queryRawUnsafe(query, ...params);

      const allTicketCodes = slips.map((s: any) => s.ticket_code).filter(Boolean);
      const allSlipIds = slips.map((s: any) => s.slip_id).filter(Boolean);

      let allCouponUsages: any[] = [];
      let allCoupons: any[] = [];
      let allSponsorGroupMembers: any[] = [];
      let allMeetingAttendances: any[] = [];
      let allAttendeeMembers: any[] = [];
      try {
        allCouponUsages = await prisma.coupon_usages.findMany({
          where: {
            OR: [
              { ticket_code: { in: allTicketCodes } },
              { slip_id: { in: allSlipIds } },
            ],
          },
          include: {
            coupon: true,
          },
        });
        allCoupons = await prisma.coupons.findMany();
        try {
          allSponsorGroupMembers = await (prisma as any).sponsor_group_members.findMany({
            where: { ticket_code: { in: allTicketCodes } },
          });
        } catch {
          allSponsorGroupMembers = await prisma.$queryRawUnsafe(
            `SELECT * FROM sponsor_group_members WHERE ticket_code = ANY($1::varchar[])`,
            allTicketCodes
          );
        }
        allMeetingAttendances = await prisma.meeting_attendances.findMany({
          where: {
            meeting_id: { in: slips.map((s: any) => s.meeting_id).filter(Boolean) },
            coupon_code: { not: null },
          },
          select: {
            attendance_id: true,
            meeting_id: true,
            member_no: true,
            coupon_code: true,
            sponsor_id: true,
            sponsor_company_name: true,
          },
        });
        // Query member profiles for all group attendees to enrich mobile/phone numbers
        const allMemberNosToLookup = new Set<string>();
        const allAttendeeEmailsToLookup = new Set<string>();
        slips.forEach((s: any) => {
          if (s.member_no) {
            allMemberNosToLookup.add(String(s.member_no).trim());
            allMemberNosToLookup.add(String(s.member_no).trim().padStart(4, '0'));
          }
          const parsed = typeof s.selected_activities === 'string'
            ? (() => { try { return JSON.parse(s.selected_activities); } catch { return {}; } })()
            : (s.selected_activities || {});
          const attendees = parsed.attendees || parsed.applicants || [];
          if (Array.isArray(attendees)) {
            attendees.forEach((a: any) => {
              if (a.memberNo) {
                allMemberNosToLookup.add(String(a.memberNo).trim());
                allMemberNosToLookup.add(String(a.memberNo).trim().padStart(4, '0'));
              }
              if (a.email) {
                allAttendeeEmailsToLookup.add(String(a.email).trim().toLowerCase());
              }
            });
          }
        });

        if (allMemberNosToLookup.size > 0 || allAttendeeEmailsToLookup.size > 0) {
          try {
            allAttendeeMembers = await prisma.member.findMany({
              where: {
                OR: [
                  ...(allMemberNosToLookup.size > 0 ? [{ member_no: { in: Array.from(allMemberNosToLookup) } }] : []),
                  ...(allAttendeeEmailsToLookup.size > 0 ? [{ email: { in: Array.from(allAttendeeEmailsToLookup) } }] : []),
                ],
              },
              select: {
                member_no: true,
                fullNameTh: true,
                fullNameEn: true,
                email: true,
                mobile: true,
                lineId: true,
                workplace: true,
                position: true,
              },
            });
          } catch (memErr) {
            console.warn('Could not query attendee members in fallback:', memErr);
          }
        }
      } catch (cErr) {
        console.warn('Could not query coupon data for fallback slips:', cErr);
      }

      const groupPaidByOriginal = await resolveGroupPaidActivities(slips);

      formattedSlips = slips.map((s: any) => {
        const parsedAct = parseActivitiesData(s.selected_activities, s.amount);

        const hasMemberAttendees = Boolean(
          parsedAct.hasMemberAttendees ||
          (parsedAct.groupPayload?.attendees && Array.isArray(parsedAct.groupPayload.attendees) &&
           parsedAct.groupPayload.attendees.some((a: any) => a.isMember || a.memberNo))
        );
        const isMember = (s.is_member && s.member_full_name_th) || hasMemberAttendees;
        const isGroupConference = parsedAct.isGroupConference || isGroupConferenceTicket(s.ticket_code);
        const isCorporate = parsedAct.isGroupMembership || isGroupConference || isGroupConferenceTicket(s.ticket_code) || isGroupMembershipTicket(s.ticket_code);
        const companyName = parsedAct.groupPayload?.companyName || (isCorporate ? (s.guest_workplace || s.member_workplace) : null) || '';

        // Enrich attendees and applicants with mobile/phone from members table
        if (parsedAct.groupPayload?.attendees && Array.isArray(parsedAct.groupPayload.attendees)) {
          parsedAct.groupPayload.attendees.forEach((att: any) => {
            const mem = allAttendeeMembers.find((m: any) => {
              if (att.memberNo && (
                String(m.member_no).trim() === String(att.memberNo).trim() ||
                String(m.member_no).trim() === String(att.memberNo).trim().padStart(4, '0') ||
                parseInt(m.member_no, 10) === parseInt(att.memberNo, 10)
              )) {
                return true;
              }
              if (att.email && m.email && m.email.trim().toLowerCase() === att.email.trim().toLowerCase()) {
                return true;
              }
              return false;
            });
            const sgm = allSponsorGroupMembers.find((sg: any) => s.ticket_code && sg.ticket_code === s.ticket_code && (
              (att.memberNo && (
                String(sg.member_no).trim() === String(att.memberNo).trim() ||
                String(sg.member_no).trim() === String(att.memberNo).trim().padStart(4, '0') ||
                parseInt(sg.member_no, 10) === parseInt(att.memberNo, 10)
              )) ||
              (att.email && sg.attendee_email && sg.attendee_email.trim().toLowerCase() === att.email.trim().toLowerCase())
            ));

            const phoneVal = att.mobile || att.phone || att.tel || mem?.mobile || sgm?.attendee_phone || '';
            att.mobile = phoneVal;
            att.phone = phoneVal;
            att.lineId = att.lineId || mem?.lineId || '';
            att.workplace = att.workplace || mem?.workplace || companyName || '';
            att.position = att.position || mem?.position || '';
          });
        }

        if (parsedAct.groupPayload?.applicants && Array.isArray(parsedAct.groupPayload.applicants)) {
          parsedAct.groupPayload.applicants.forEach((app: any) => {
            const mem = allAttendeeMembers.find((m: any) => {
              if (app.memberNo && (
                String(m.member_no).trim() === String(app.memberNo).trim() ||
                String(m.member_no).trim() === String(app.memberNo).trim().padStart(4, '0') ||
                parseInt(m.member_no, 10) === parseInt(app.memberNo, 10)
              )) {
                return true;
              }
              if (app.email && m.email && m.email.trim().toLowerCase() === app.email.trim().toLowerCase()) {
                return true;
              }
              return false;
            });
            const phoneVal = app.mobile || app.phone || app.tel || mem?.mobile || '';
            app.mobile = phoneVal;
            app.phone = phoneVal;
            app.lineId = app.lineId || mem?.lineId || '';
          });
        }
        
        const guestPayload: any = parsedAct.guestPayload || {};

        const nameTh = isCorporate && companyName
          ? companyName
          : isMember
            ? (s.member_full_name_th || 'สมาชิก')
            : (s.guest_name || parsedAct.memberPayload?.full_name_th || guestPayload.nameTh || 'ผู้สมัครทั่วไป');
        const nameEn = isCorporate && companyName
          ? companyName
          : isMember
            ? (s.member_full_name_en || '')
            : (parsedAct.memberPayload?.full_name_en || guestPayload.nameEn || '');

        const position = isCorporate
          ? ''
          : isMember
            ? (s.member_position || '')
            : (parsedAct.memberPayload?.position || guestPayload.position || '');

        const attendanceType = isCorporate
          ? ''
          : (parsedAct.memberPayload?.attendanceType || guestPayload.attendanceType || '');

        const coordinatorEmail = parsedAct.groupPayload?.groupContact?.coordinatorEmail || null;
        const coordinatorPhone = parsedAct.groupPayload?.groupContact?.coordinatorPhone || null;
        const coordinatorName = parsedAct.groupPayload?.groupContact?.coordinatorName || null;

        const email = isCorporate
          ? (coordinatorEmail || '')
          : isMember
            ? (s.member_email || '')
            : (s.guest_email || parsedAct.memberPayload?.email || guestPayload.email || '');
        const phone = isCorporate
          ? (coordinatorPhone || '')
          : isMember
            ? (s.member_mobile || '')
            : (s.guest_phone || parsedAct.memberPayload?.mobile || guestPayload.phone || '');
        const workplace = isCorporate
          ? companyName
          : isMember
            ? (s.member_workplace || '')
            : (s.guest_workplace || parsedAct.memberPayload?.workplace || guestPayload.workplace || '');

        // Resolve coupon and discount
        const { couponCode, couponInfo, discountTotal, couponUsagesList, mainMemberPrice } = resolveSlipCouponAndDiscount(
          s,
          parsedAct,
          companyName,
          {
            allCoupons,
            allCouponUsages,
            allSponsorGroupMembers,
            allMeetingAttendances,
          }
        );

        const ticketType = parsedAct.isMembership
          ? (parsedAct.isGroupMembership ? 'Group Membership' : 'Membership Registration')
          : isGroupConference
            ? (hasMemberAttendees
                ? `Group Member Pass (${parsedAct.groupPayload?.attendees?.length || 0} ท่าน)`
                : `Group Conference Pass (${parsedAct.groupPayload?.attendees?.length || 0} ท่าน)`)
            : s.is_member
              ? 'Member Pass'
              : 'Non-Member Pass';

        return {
          id: s.slip_id,
          dbId: s.id?.toString(),
          meetingId: s.meeting_id,
          meetingName: parsedAct.isMembership
            ? (parsedAct.renewMemberNo ? 'ต่ออายุสมาชิกสมาคม' : 'สมัครสมาชิกสมาคม')
            : (s.meeting_name || ''),
          memberNo: s.member_no,
          isMember: Boolean(s.is_member || hasMemberAttendees),
          isMembershipRegistration: parsedAct.isMembership,
          renewMemberNo: parsedAct.renewMemberNo || null,
          isGroupMembership: parsedAct.isGroupMembership,
          isGroupConference,
          groupPayload: parsedAct.groupPayload,
          companyName,
          coordinatorName,
          coordinatorEmail,
          coordinatorPhone,
          memberPayload: parsedAct.memberPayload,
          guestPayload,
          nameTh,
          nameEn,
          position,
          attendanceType,
          email,
          phone,
          workplace,
          ticketType,
          ticketCode: s.ticket_code || '',
          adminTag: parseSlipPayload(s.selected_activities)?.adminTag || null,
          cancelInfo: cancelInfoOf(s.status, s.selected_activities),
          amount: Number(s.amount) || 0,
          bank: s.bank || defaultBank,
          ...slipTransferView(s),
          refNo: s.ref_no || s.slip_id,
          slipUrl: getAdminAttachedSlipUrl(s.slip_url) || s.slip_url,
          adminAttachedSlip: Boolean(getAdminAttachedSlipUrl(s.slip_url)),
          sponsorAttachedSlip: isSponsorAttachedSlipUrl(s.slip_url),
          status: s.status as 'pending' | 'approved' | 'rejected' | 'cancelled',
          notes: s.rejection_reason || undefined,
          resubmitToken: s.resubmit_token,
          selectedActivities: tagGroupPaidActivities(parsedAct.activities, groupPaidByOriginal.get(s.slip_id)),
          createdAt: s.created_at ? new Date(s.created_at).toISOString() : new Date().toISOString(),
          couponCode: couponCode || null,
          couponInfo: couponInfo || null,
          couponUsages: couponUsagesList,
          discountTotal: discountTotal || 0,
          // ราคา Main Program สำหรับสมาชิกจากการตั้งค่าการประชุมของรายการนี้ (ใช้ประมาณส่วนลดคูปองฟรี)
          mainMemberPrice,
          // บันทึกแยกสำหรับผู้ดูแลระบบ (ยอดรวมอยู่ในบิลอื่นแล้ว): ไม่นับรายได้/ยอดค้างชำระซ้ำ
          isAdminLedger: Boolean(parseSlipPayload(s.selected_activities)?.adminOnly),
          includedInTicketCode: parseSlipPayload(s.selected_activities)?.includedInTicketCode || null,
          // ── สถานะย่อยสำหรับ Pay Later flow ──
          isPayLater: !parseSlipPayload(s.selected_activities)?.adminOnly && Boolean(
            s.slip_url === 'PAY_LATER' ||
            s.slip_url === 'pay_later_pending' ||
            (typeof s.bank === 'string' && (s.bank.includes('ชำระเงินภายหลัง') || s.bank.toLowerCase().includes('pay later')))
          ),
          // true = มีสลิปจริง + pending = "ส่งสลิปแล้ว รอตรวจสอบการชำระ"
          isPendingPaymentReview: Boolean(
            s.slip_url &&
            s.slip_url !== 'PAY_LATER' &&
            s.slip_url !== 'pay_later_pending' &&
            s.slip_url !== '/placeholder-slip.png' &&
            s.slip_url !== 'GROUP_REGISTRATION' &&
            s.slip_url !== 'GROUP_MEMBERSHIP' &&
            !s.slip_url.startsWith('TEMP_') &&
            s.status === 'pending'
          ),
        };
      });
    }

    return NextResponse.json({
      success: true,
      data: formattedSlips,
    });
  } catch (error: any) {
    console.error('Error fetching admin slips:', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลสลิป' },
      { status: 500 }
    );
  }
}

/** ข้อมูลการยกเลิกรายการ (เวลา ผู้ยกเลิก เหตุผล) สำหรับแสดงในหน้าตรวจสอบ */
function cancelInfoOf(status: string, raw: unknown) {
  if (status !== 'cancelled') return null;
  const p = parseSlipPayload(raw);
  return {
    at: p?.cancelledAt || null,
    by: p?.cancelledBy || null,
    reason: p?.cancelReason || null,
    // รายการที่ยกเลิกก่อนมีบันทึกนี้ ยกเลิกได้เฉพาะรายการที่ถูกปฏิเสธ
    fromStatus: p?.cancelledFromStatus || 'rejected',
  };
}

async function handlePOST(request: NextRequest) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  let body: any;
  try {
    body = cleanNameFields(await request.json());
  } catch (error: any) {
    console.error('Error reviewing slip:', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการตรวจสอบสลิป' },
      { status: 500 }
    );
  }
  const origin = request.headers.get('origin') || (request.headers.get('host') ? `https://${request.headers.get('host')}` : '');
  return reviewSlip(body, { username: session.username, origin });
}

export const POST = withAdminAudit(handlePOST, { target: 'slip', action: (b) => (b.action === 'approve' ? 'approve' : b.action === 'reject' ? 'reject' : b.action === 'cancel' ? 'cancel' : 'reset') });
