/**
 * ตรวจสลิปและเปลี่ยนสถานะรายการ (อนุมัติ / ไม่อนุมัติ / กลับเป็นรอตรวจสอบ / ยกเลิก)
 * ใช้โดยแอดมิน (POST /api/admin/slips)
 * ผู้เรียกต้องตรวจสิทธิ์เองก่อนเรียก reviewSlip
 */
import { NextResponse, after } from 'next/server';
import prisma from '@/lib/prisma';
import crypto from 'crypto';
import { 
  sendRegistrationApprovedEmail, 
  sendSlipRejectionEmail, 
  sendMembershipApprovedEmail, 
  sendCompanyGroupMembershipApprovedEmail,
  sendAttendeeSponsoredRegistrationEmail,
  sendGroupFormatChangedEmail,
  sendPaymentApprovedEmail,
  sendPaymentRejectedEmail
} from '@/lib/email';
import { createMember } from '@/lib/services/memberService';
import { addFellowFromApprovedMember } from '@/lib/services/fellowService';
import { getSystemSettings } from '@/lib/services/settingsService';
import { renewMembership } from '@/lib/services/membershipRenewalService';
import { getAdminAttachedSlipUrl } from '@/lib/adminAttachedSlip';
import {
  ADD_ON_MERGED_STATUS,
  AddOnMergeError,
  isAddOnPayload,
  carriesPriorEntitlement,
  mergeAddOnSlip,
  mergeGroupAddOnAttendees,
  parseSlipPayload,
  collectOtherActiveRegistrants,
  getMemberRegistrationSummary,
} from '@/lib/services/registrationAddOnService';
import { cancelSlip, SlipCancelError, SLIP_CANCELLED_STATUS } from '@/lib/services/slipCancellationService';
import {
  applyAttendanceFormat,
  findGroupAttendeeIndex,
  isGroupFormatPayload,
} from '@/lib/services/attendanceFormatService';
import { assertSeatsForReactivatedSlip, SeatUnavailableError } from '@/lib/services/activitySeatService';
import { isActiveMemberNo, ONLINE_MEMBERS_ONLY_MESSAGE } from '@/lib/services/onlineEligibilityService';
import { isGroupConferenceTicket, isGroupMembershipTicket } from '@/lib/slipKind';
import { sendBillResultEmail, type BillResultEmailParams } from '@/lib/services/billNotificationService';

export type SlipReviewContext = {
  /** ชื่อผู้ตรวจที่บันทึกเมื่อไม่ได้ส่ง reviewer มา */
  username: string;
  /** โดเมนสำรองสำหรับลิงก์ส่งสลิปใหม่ เมื่อไม่ได้ตั้ง FRONTEND_URL */
  origin: string;
};

/**
 * Safely resolves the corporate sponsor's official contact email and coordinator name.
 * Strictly excludes any individual registrant / attendee personal email addresses.
 */
/** ส่งอีเมลแจ้งผลบิล + บิลรวมปัจจุบัน; คืน null เมื่อใช้กับบิลนี้ไม่ได้หรือประกอบข้อมูลไม่สำเร็จ ให้ผู้เรียกส่งอีเมลแบบเดิม */
async function trySendBillResultEmail(params: BillResultEmailParams) {
  try {
    return await sendBillResultEmail(params);
  } catch (err) {
    console.error(`[Bill Email] Failed to build bill result email for slip ${params.slipId}:`, err);
    return null;
  }
}

async function resolveCorporateEmail(slip: any, groupPayload: any): Promise<{ email: string; name: string }> {
  // 1. Gather all attendee / applicant emails to exclude them strictly
  const attendeesList = groupPayload?.attendees || groupPayload?.applicants || [];
  const attendeeEmails = new Set<string>();
  if (Array.isArray(attendeesList)) {
    for (const a of attendeesList) {
      const em = (a.email || a.attendee_email)?.trim()?.toLowerCase();
      if (em) attendeeEmails.add(em);
    }
  }
  if (slip.members?.email) {
    attendeeEmails.add(slip.members.email.trim().toLowerCase());
  }

  const compNameCandidate = (
    groupPayload?.companyName ||
    slip.guest_workplace ||
    (slip.guest_name ? slip.guest_name.replace(/\s*\(\d+\s*ท่าน\)/, '').trim() : '')
  )?.trim() || '';

  // 2. Direct coordinator email from groupPayload (ensure it's not an attendee's personal email)
  const directEmail =
    groupPayload?.groupContact?.coordinatorEmail?.trim() ||
    groupPayload?.companyEmail?.trim() ||
    groupPayload?.coordinatorEmail?.trim() ||
    groupPayload?.sponsorSession?.contactEmail?.trim() ||
    groupPayload?.sponsorEmail?.trim();

  if (directEmail && !attendeeEmails.has(directEmail.toLowerCase())) {
    return {
      email: directEmail,
      name: groupPayload?.groupContact?.coordinatorName || compNameCandidate || 'ตัวแทนบริษัท',
    };
  }

  // 3. From sponsor_group_members table (lookup sponsor_id -> sponsors.contact_email)
  if (slip.ticket_code) {
    try {
      const sgmList = await prisma.$queryRaw<Array<{ sponsor_id: string | null; submitted_by_email: string | null }>>`
        SELECT sponsor_id, submitted_by_email FROM sponsor_group_members
        WHERE ticket_code = ${slip.ticket_code}
        LIMIT 5
      `;
      for (const row of sgmList) {
        if (row.sponsor_id) {
          const sp = await (prisma as any).sponsors.findUnique({
            where: { id: row.sponsor_id },
            select: { contact_email: true, name: true, contact_name: true },
          });
          if (sp?.contact_email && !attendeeEmails.has(sp.contact_email.trim().toLowerCase())) {
            return {
              email: sp.contact_email.trim(),
              name: sp.contact_name || sp.name || compNameCandidate || 'ตัวแทนบริษัท',
            };
          }
        }
        if (row.submitted_by_email && !attendeeEmails.has(row.submitted_by_email.trim().toLowerCase())) {
          return {
            email: row.submitted_by_email.trim(),
            name: compNameCandidate || 'ตัวแทนบริษัท',
          };
        }
      }
    } catch (err) {
      console.warn('Could not query sponsor_group_members for corporate email:', err);
    }
  }

  // 4. From meeting_attendances table (lookup sponsor_id -> sponsors.contact_email)
  if (slip.meeting_id) {
    try {
      const attSponsors = await prisma.$queryRaw<Array<{ sponsor_id: string | null; sponsor_company_name: string | null }>>`
        SELECT sponsor_id, sponsor_company_name FROM meeting_attendances
        WHERE meeting_id = ${slip.meeting_id} AND sponsor_id IS NOT NULL
          AND (
            member_no = ${slip.member_no || ''} OR
            sponsor_company_name = ${slip.guest_workplace || ''} OR
            sponsor_company_name = ${compNameCandidate || ''}
          )
        LIMIT 5
      `;
      for (const row of attSponsors) {
        if (row.sponsor_id) {
          const sp = await (prisma as any).sponsors.findUnique({
            where: { id: row.sponsor_id },
            select: { contact_email: true, name: true, contact_name: true },
          });
          if (sp?.contact_email && !attendeeEmails.has(sp.contact_email.trim().toLowerCase())) {
            return {
              email: sp.contact_email.trim(),
              name: sp.contact_name || sp.name || row.sponsor_company_name || compNameCandidate || 'ตัวแทนบริษัท',
            };
          }
        }
      }
    } catch (err) {
      console.warn('Could not query meeting_attendances for corporate email:', err);
    }
  }

  // 5. From coupon_usages table (lookup coupon -> company_name -> sponsors.contact_email)
  try {
    const usages = await (prisma as any).coupon_usages.findMany({
      where: {
        OR: [
          { slip_id: slip.slip_id },
          { ticket_code: slip.ticket_code || '' },
        ],
      },
      include: { coupon: true },
      take: 5,
    });
    for (const u of usages) {
      if (u.coupon?.company_name) {
        const sp = await (prisma as any).sponsors.findFirst({
          where: { name: { equals: u.coupon.company_name.trim(), mode: 'insensitive' } },
          select: { contact_email: true, name: true, contact_name: true },
        });
        if (sp?.contact_email && !attendeeEmails.has(sp.contact_email.trim().toLowerCase())) {
          return {
            email: sp.contact_email.trim(),
            name: sp.contact_name || sp.name || u.coupon.company_name,
          };
        }
      }
    }
  } catch (err) {
    console.warn('Could not query coupon_usages for corporate email:', err);
  }

  // 6. From company name lookup in sponsors table
  if (compNameCandidate) {
    try {
      let sp = await (prisma as any).sponsors.findFirst({
        where: { name: { equals: compNameCandidate, mode: 'insensitive' } },
        select: { contact_email: true, name: true, contact_name: true },
      });
      if (!sp) {
        sp = await (prisma as any).sponsors.findFirst({
          where: {
            OR: [
              { name: { contains: compNameCandidate, mode: 'insensitive' } },
            ],
          },
          select: { contact_email: true, name: true, contact_name: true },
        });
      }
      if (sp?.contact_email && !attendeeEmails.has(sp.contact_email.trim().toLowerCase())) {
        return {
          email: sp.contact_email.trim(),
          name: sp.contact_name || sp.name || compNameCandidate,
        };
      }
    } catch (err) {
      console.warn('Could not query sponsors table by company name:', err);
    }
  }

  // 7. Check slip.guest_email ONLY IF it is NOT an attendee email
  if (slip.guest_email && !attendeeEmails.has(slip.guest_email.trim().toLowerCase())) {
    return {
      email: slip.guest_email.trim(),
      name: compNameCandidate || 'ตัวแทนบริษัท',
    };
  }

  // 8. Fallback: If no separate dedicated coordinator email was found, use slip.guest_email, member email, or first attendee email so notifications are never dropped
  if (slip.guest_email) {
    return {
      email: slip.guest_email.trim(),
      name: compNameCandidate || slip.guest_name || 'ผู้ลงทะเบียน',
    };
  }

  if (slip.members?.email) {
    return {
      email: slip.members.email.trim(),
      name: slip.members.fullNameTh || slip.members.fullNameEn || compNameCandidate || 'ผู้ลงทะเบียน',
    };
  }

  if (attendeesList.length > 0) {
    const fallbackEmail = (attendeesList[0]?.email || attendeesList[0]?.attendee_email)?.trim();
    if (fallbackEmail) {
      return {
        email: fallbackEmail,
        name: compNameCandidate || attendeesList[0]?.nameTh || attendeesList[0]?.nameEn || 'ผู้ลงทะเบียน',
      };
    }
  }

  return { email: '', name: compNameCandidate || 'ตัวแทนบริษัท' };
}

// POST: Review slip (Approve / Reject / Reset)
export async function reviewSlip(body: any, ctx: SlipReviewContext): Promise<NextResponse> {
  try {
    const { slipId, action, notes, reviewer, rejectType } = body;

    if (!slipId || !action || !['approve', 'reject', 'reset', 'cancel'].includes(action)) {
      return NextResponse.json(
        { success: false, error: 'slipId and valid action (approve/reject/reset/cancel) are required' },
        { status: 400 }
      );
    }

    let slip: any = null;
    if ((prisma as any).payment_slips) {
      slip = await (prisma as any).payment_slips.findUnique({
        where: { slip_id: slipId },
        include: {
          members: true,
          meetings: true,
        },
      });
    } else {
      const rows: any[] = await prisma.$queryRaw`
        SELECT 
          s.*,
          m.full_name_th, m.full_name_en, m.email AS member_email, m.mobile AS member_mobile, m.workplace AS member_workplace,
          mtg.meeting_name, mtg.meeting_date, mtg.start_date, mtg.end_date
        FROM payment_slips s
        LEFT JOIN members m ON s.member_no = m.member_no
        LEFT JOIN meetings mtg ON s.meeting_id = mtg.meeting_id
        WHERE s.slip_id = ${slipId}
        LIMIT 1
      `;
      if (rows.length > 0) {
        const r = rows[0];
        slip = {
          ...r,
          members: r.member_no ? {
            member_no: r.member_no,
            fullNameTh: r.full_name_th,
            fullNameEn: r.full_name_en,
            email: r.member_email,
            mobile: r.member_mobile,
            workplace: r.member_workplace,
          } : null,
          meetings: {
            meeting_name: r.meeting_name,
            meeting_date: r.meeting_date,
            start_date: r.start_date,
            end_date: r.end_date,
          },
        };
      }
    }

    if (!slip) {
      return NextResponse.json(
        { success: false, error: 'Payment slip not found' },
        { status: 404 }
      );
    }

    if (slip.status === ADD_ON_MERGED_STATUS) {
      return NextResponse.json(
        { success: false, error: 'รายการนี้ถูกรวมเข้ากับรายการลงทะเบียนเดิมแล้ว ไม่สามารถเปลี่ยนสถานะได้' },
        { status: 400 }
      );
    }

    // ยกเลิกรายการแล้วคืนสิทธิ์ไปแล้ว: เปลี่ยนสถานะอีกไม่ได้ (ให้ลงทะเบียนใหม่)
    if (slip.status === SLIP_CANCELLED_STATUS) {
      return NextResponse.json(
        { success: false, error: 'รายการนี้ถูกยกเลิกและคืนสิทธิ์แล้ว ไม่สามารถเปลี่ยนสถานะได้ กรุณาลงทะเบียนใหม่' },
        { status: 400 }
      );
    }

    // แอดมินยกเลิกทั้งบิล: คืนที่นั่ง สิทธิ์คูปอง โควต้า สิทธิ์เข้าร่วม และยกเลิกบัตรที่ยังไม่เช็คอิน
    if (action === 'cancel') {
      try {
        const result = await cancelSlip(slipId, reviewer || ctx.username || 'Admin', notes);
        return NextResponse.json({
          success: true,
          data: {
            status: SLIP_CANCELLED_STATUS,
            ...result,
            message: `ยกเลิกรายการ ${result.ticketCode || slipId} และคืนสิทธิ์เรียบร้อยแล้ว`,
          },
        });
      } catch (cancelErr) {
        if (cancelErr instanceof SlipCancelError) {
          return NextResponse.json({ success: false, error: cancelErr.message }, { status: 400 });
        }
        throw cancelErr;
      }
    }

    // รายการที่ถูกปฏิเสธคืนที่นั่งไปแล้ว: ก่อนกลับมาเป็นรอตรวจสอบ/อนุมัติ ต้องตรวจว่ายังมีที่นั่งเหลือ
    if (slip.status === 'rejected' && (action === 'approve' || action === 'reset')) {
      try {
        await assertSeatsForReactivatedSlip(slip);
      } catch (seatErr) {
        if (seatErr instanceof SeatUnavailableError) {
          return NextResponse.json(
            { success: false, error: seatErr.message, code: 'SEATS_UNAVAILABLE' },
            { status: 409 }
          );
        }
        throw seatErr;
      }
    }

    // อนุมัติสิทธิ์แล้วและมีสลิปรออนุมัติการชำระเงิน (แอดมินหรือบริษัทแนบ): ตรวจยอดอย่างเดียว ไม่แตะสิทธิ์ผู้เข้าร่วม
    const isPaymentReview =
      slip.status === 'approved' &&
      Boolean(getAdminAttachedSlipUrl(slip.slip_url)) &&
      (action === 'approve' || action === 'reject');

    // สลิปที่แอดมินแนบไว้ล่วงหน้า: อนุมัติแล้วจึงนับเป็นสลิปจริง (ชำระเงินเรียบร้อย)
    const adminAttachedSlipUrl = action === 'approve' ? getAdminAttachedSlipUrl(slip.slip_url) : null;
    if (adminAttachedSlipUrl) {
      await prisma.payment_slips.update({
        where: { slip_id: slipId },
        data: { slip_url: adminAttachedSlipUrl },
      });
      slip.slip_url = adminAttachedSlipUrl;
    }

    // ลงทะเบียนเพิ่มเติม: อนุมัติแล้วรวมกิจกรรมและยอดเงินเข้ารายการเดิม
    if (action === 'approve' && isAddOnPayload(slip.selected_activities)) {
      return approveAddOnSlip(slip, reviewer || 'Admin');
    }

    // Check if this slip is a membership registration or format change request
    let isMembershipRegistration = false;
    let isGroupMembership = false;
    let isGroupConference = false;
    let isFormatChange = false;
    let memberPayload: any = null;
    let renewMemberNo: string | null = null;
    let groupPayload: any = null;
    let formatChangePayload: any = null;

    if (isGroupMembershipTicket(slip.ticket_code) || slip.ticket_code?.startsWith('MEM-') || slip.meeting_id === 'membership') {
      isMembershipRegistration = true;
      if (isGroupMembershipTicket(slip.ticket_code)) {
        isGroupMembership = true;
      }
    }

    if (isGroupConferenceTicket(slip.ticket_code)) {
      isGroupConference = true;
    }

    if (slip.selected_activities) {
      let actObj = slip.selected_activities;
      if (typeof actObj === 'string') {
        try { actObj = JSON.parse(actObj); } catch { }
      }
      if (actObj && typeof actObj === 'object') {
        if (actObj.type === 'membership_group_registration' || (actObj.isGroup && Array.isArray(actObj.applicants) && actObj.applicants.length > 0)) {
          isMembershipRegistration = true;
          isGroupMembership = true;
          isGroupConference = false;
          groupPayload = actObj;
        } else if (actObj.type === 'membership_registration') {
          isMembershipRegistration = true;
          memberPayload = actObj.memberPayload;
          renewMemberNo = actObj.renewMemberNo || null;
        } else if (
          actObj.type === 'conference_group_registration' ||
          (actObj.isGroup === true && Array.isArray(actObj.attendees) && actObj.attendees.length > 0) ||
          (Array.isArray(actObj.attendees) && actObj.attendees.length > 0 && (actObj.isGroup || actObj.companyName))
        ) {
          isGroupConference = true;
          isGroupMembership = false;
          isMembershipRegistration = false;
          groupPayload = actObj;
        } else if (actObj.isFormatChange) {
          isFormatChange = true;
          formatChangePayload = actObj;
        }
      }
    }

    const isCorporate = Boolean(
      isGroupMembership ||
      isGroupConference ||
      isGroupMembershipTicket(slip.ticket_code) ||
      isGroupConferenceTicket(slip.ticket_code) ||
      isGroupConferenceTicket(slip.ticket_code) ||
      slip.slip_id?.includes('GRP') ||
      (groupPayload?.isGroup === true && (
        (Array.isArray(groupPayload?.attendees) && groupPayload.attendees.length > 0) ||
        (Array.isArray(groupPayload?.applicants) && groupPayload.applicants.length > 0)
      )) ||
      Boolean(slip.guest_name?.includes('ท่าน') && (isGroupConferenceTicket(slip.ticket_code) || slip.slip_id?.includes('GRP'))) ||
      Boolean(slip.guest_workplace && (isGroupConferenceTicket(slip.ticket_code) || slip.slip_id?.includes('GRP')))
    );

    if (isPaymentReview) {
      return reviewPendingPayment(slip, action as 'approve' | 'reject', {
        reviewer: reviewer || ctx.username || 'Admin',
        notes,
        isCorporate,
        isMembershipRegistration,
        groupPayload: groupPayload || memberPayload,
      });
    }

    // คำขอเปลี่ยนเป็นออนไลน์: ผู้ขอต้องเป็นสมาชิกสถานะปกติตามฐานข้อมูล
    if (
      action === 'approve' &&
      isFormatChange &&
      formatChangePayload?.targetFormat === 'online' &&
      !(await isActiveMemberNo(slip.member_no))
    ) {
      return NextResponse.json(
        { success: false, error: `ไม่สามารถอนุมัติได้: ${ONLINE_MEMBERS_ONLY_MESSAGE}`, code: 'ONLINE_MEMBERS_ONLY' },
        { status: 400 }
      );
    }

    if (action === 'approve') {
      let assignedMemberNo = slip.member_no;

      // 1. If this is a group membership registration slip, create members for all applicants!
      if (isGroupMembership && groupPayload?.applicants && Array.isArray(groupPayload.applicants)) {
        // Pre-validate all applicants to ensure none use sponsor company emails
        for (let i = 0; i < groupPayload.applicants.length; i++) {
          const applicant = groupPayload.applicants[i];
          const cleanEmail = applicant.email?.trim()?.toLowerCase();
          if (cleanEmail) {
            const sponsorMatch = await (prisma as any).sponsors.findFirst({
              where: { contact_email: { equals: cleanEmail, mode: 'insensitive' } },
              select: { name: true },
            });
            if (sponsorMatch) {
              return NextResponse.json(
                {
                  success: false,
                  error: `ไม่สามารถอนุมัติได้: ผู้สมัครลำดับที่ ${i + 1} (${applicant.full_name_th || 'ผู้สมัคร'}) ใช้อีเมลเดียวกับบริษัท (${sponsorMatch.name}) กรุณาแก้ไขอีเมลของผู้สมัครก่อนอนุมัติ`,
                },
                { status: 400 }
              );
            }
          }
        }

        try {
          const approvedApplicants: Array<{ name: string; email: string; memberNo: string }> = [];

          for (const applicant of groupPayload.applicants) {
            const cleanEmail = applicant.email?.trim()?.toLowerCase();
            const existing = applicant.renewMemberNo
              ? await prisma.member.findUnique({ where: { member_no: applicant.renewMemberNo } })
              : cleanEmail ? await prisma.member.findFirst({
                  where: { email: { equals: cleanEmail, mode: 'insensitive' } },
                }) : null;

            let applicantMemberNo = existing?.member_no || '';

            // มีบัญชีเดิม -> นับเป็นการต่ออายุ ปรับสถานะเป็นปกติ
            const isRenewal = Boolean(existing && applicant.renewMemberNo);
            if (isRenewal) {
              await renewMembership(applicantMemberNo, applicant);
            }

            if (!existing || isRenewal) {
              if (!existing) {
                const created = await createMember(applicant);
                applicantMemberNo = created.member_no || '';
              }
              // ตำแหน่ง Fellow ที่แนบหลักฐาน: อนุมัติแล้วนับเป็น Fellow ทันที
              if (applicantMemberNo) await addFellowFromApprovedMember(applicantMemberNo, reviewer || ctx.username || 'Admin');
              if (applicant.email) {
                try {
                  const applicantEmail = applicant.email;
                  const applicantName = applicant.full_name_th || applicant.full_name_en || 'สมาชิก';
                  const newMemberNo = applicantMemberNo;
                  // ส่งอีเมลหลังตอบกลับผู้ดูแลแล้ว เพื่อไม่ให้การอนุมัติต้องรอ SMTP
                  after(async () => {
                    console.log(`📧 [SLIP APPROVAL] Sending group member approval email to: ${applicantEmail} (Member: ${newMemberNo})`);
                    await sendMembershipApprovedEmail({
                      to: applicantEmail,
                      recipientName: applicantName,
                      memberNo: newMemberNo,
                      // ค่าสมาชิกจากหน้าตั้งค่าระบบ (ไม่ฝังในโค้ด)
                      amountPaid: (await getSystemSettings()).annual_membership_fee,
                    }).catch((e) => console.error('Failed to send group member approval email:', e));
                  });
                } catch (e) {
                  console.error('Failed to send group member approval email:', e);
                }
              }
            }

            approvedApplicants.push({
              name: applicant.full_name_th || applicant.full_name_en || 'ผู้สมัคร',
              email: applicant.email || '',
              memberNo: applicantMemberNo,
            });
          }

          // Send approval summary email to company / coordinator
          let companyEmail = '';
          const companyName =
            groupPayload.companyName?.trim() ||
            slip.guest_workplace?.trim() ||
            'บริษัท / องค์กร';
          let coordinatorName =
            groupPayload.groupContact?.coordinatorName?.trim() ||
            companyName;

          const resolvedCorp = await resolveCorporateEmail(slip, groupPayload);
          if (resolvedCorp.email) {
            companyEmail = resolvedCorp.email;
            coordinatorName = resolvedCorp.name || coordinatorName;
          }

          const hasActualSlip = Boolean(
            slip.slip_url &&
            slip.slip_url !== 'PAY_LATER' &&
            slip.slip_url !== 'pay_later_pending' &&
            slip.slip_url !== '/placeholder-slip.png' &&
            slip.slip_url !== 'GROUP_REGISTRATION' &&
            slip.slip_url !== 'GROUP_MEMBERSHIP' &&
            !slip.slip_url.startsWith('TEMP_')
          );

          // หากมีสลิปจริงที่แนบเข้ามาแล้ว ไม่ต้องแสดงสถานะรอชำระ (isPayLater = false -> แสดงชำระเงินเรียบร้อยแล้ว)
          const isPayLater = !hasActualSlip && Boolean(
            slip.slip_url === 'PAY_LATER' ||
            slip.slip_url === 'pay_later_pending' ||
            (typeof slip.bank === 'string' && (slip.bank.includes('ชำระเงินภายหลัง') || slip.bank.toLowerCase().includes('pay later')))
          );

          if (companyEmail && approvedApplicants.length > 0) {
            const companyMailParams = {
              to: companyEmail,
              companyName,
              coordinatorName,
              ticketCode: slip.ticket_code || slip.slip_id,
              amountPaid: slip.amount || approvedApplicants.length * 1000,
              isPayLater,
              applicants: approvedApplicants,
            };
            after(async () => {
              console.log(`📧 [SLIP APPROVAL] Sending company group membership approval email to: ${companyMailParams.to}`);
              await sendCompanyGroupMembershipApprovedEmail(companyMailParams).catch((companyMailErr) =>
                console.error('Failed to send company group approval email:', companyMailErr)
              );
            });
          }
        } catch (grpCreateErr: any) {
          // ยังไม่อนุมัติสลิป ให้แอดมินกดอนุมัติใหม่ได้ (ผู้สมัครที่สร้างแล้วจะถูกใช้ซ้ำจากอีเมล ไม่สร้างซ้ำ)
          console.error('Failed to create group members on slip approval:', grpCreateErr);
          return NextResponse.json(
            {
              success: false,
              error: `ไม่สามารถสร้างหรือต่ออายุสมาชิกในกลุ่มได้ครบ กรุณากดอนุมัติอีกครั้ง: ${grpCreateErr?.message || 'ข้อมูลไม่ถูกต้อง'}`,
            },
            { status: 500 }
          );
        }
      } else if (isMembershipRegistration && memberPayload && !assignedMemberNo) {
        // Individual membership registration
        const cleanEmail = memberPayload.email?.trim()?.toLowerCase();
        if (cleanEmail) {
          const sponsorMatch = await (prisma as any).sponsors.findFirst({
            where: { contact_email: { equals: cleanEmail, mode: 'insensitive' } },
            select: { name: true },
          });
          if (sponsorMatch) {
            return NextResponse.json(
              {
                success: false,
                error: `ไม่สามารถอนุมัติได้: ผู้สมัคร (${memberPayload.full_name_th || 'ผู้สมัคร'}) ใช้อีเมลเดียวกับบริษัท (${sponsorMatch.name}) กรุณาแก้ไขอีเมลของผู้สมัครก่อนอนุมัติ`,
              },
              { status: 400 }
            );
          }
        }

        try {
          const renewTarget = renewMemberNo
            ? await prisma.member.findUnique({ where: { member_no: renewMemberNo }, select: { member_no: true } })
            : null;
          if (renewTarget) {
            // มีบัญชีเดิม -> นับเป็นการต่ออายุ ใช้รหัสสมาชิกเดิมและปรับสถานะเป็นปกติ
            await renewMembership(renewTarget.member_no, memberPayload);
            assignedMemberNo = renewTarget.member_no;
          } else {
            const newMember = await createMember(memberPayload);
            assignedMemberNo = newMember.member_no;
          }
          // ตำแหน่ง Fellow ที่แนบหลักฐาน: อนุมัติแล้วนับเป็น Fellow ทันที
          if (assignedMemberNo) await addFellowFromApprovedMember(assignedMemberNo, reviewer || ctx.username || 'Admin');
        } catch (createErr: any) {
          console.error('Failed to create member on slip approval:', createErr);
          return NextResponse.json(
            { success: false, error: `ไม่สามารถสร้างข้อมูลสมาชิกได้: ${createErr.message || 'ข้อมูลไม่ถูกต้อง'}` },
            { status: 400 }
          );
        }
      }

      // 2. Update slip status to approved and attach member_no
      const hasMemberAttendeesInGroup = Boolean(
        groupPayload?.attendees &&
        Array.isArray(groupPayload.attendees) &&
        groupPayload.attendees.some((a: any) => a.isMember || a.memberNo)
      );

      if ((prisma as any).payment_slips) {
        await (prisma as any).payment_slips.update({
          where: { slip_id: slipId },
          data: {
            status: 'approved',
            member_no: assignedMemberNo || null,
            is_member: !!assignedMemberNo || hasMemberAttendeesInGroup,
            rejection_reason: null,
            resubmit_token: null,
            reviewed_by: reviewer || 'Admin',
            reviewed_at: new Date(),
          },
        });
      } else {
        await prisma.$executeRaw`
          UPDATE payment_slips
          SET status = 'approved',
              member_no = ${assignedMemberNo || null},
              is_member = ${!!assignedMemberNo || hasMemberAttendeesInGroup},
              rejection_reason = NULL,
              resubmit_token = NULL,
              reviewed_by = ${reviewer || 'Admin'},
              reviewed_at = NOW(),
              updated_at = NOW()
          WHERE slip_id = ${slipId}
        `;
      }

      // 3. If this is a format change slip, update the original registration slip
      if (isFormatChange && formatChangePayload) {
        try {
          const targetFormat: 'onsite' | 'online' = formatChangePayload.targetFormat === 'online' ? 'online' : 'onsite';
          const origSlipId = formatChangePayload.originalSlipId;
          const requesterMemberNo = slip.member_no || assignedMemberNo || null;

          let origSlip = null;
          if (origSlipId) {
            origSlip = await (prisma as any).payment_slips.findUnique({
              where: { slip_id: origSlipId },
            });
          }

          // สมาชิกที่ลงทะเบียนผ่านรายการกลุ่ม: รายการเดิมคือรายการกลุ่มที่มีชื่อสมาชิกท่านนี้
          if (!origSlip && slip.meeting_id && requesterMemberNo) {
            const summary = await getMemberRegistrationSummary(slip.meeting_id, requesterMemberNo);
            if (summary.originalSlipId) {
              origSlip = await (prisma as any).payment_slips.findUnique({
                where: { slip_id: summary.originalSlipId },
              });
            }
          }

          if (!origSlip && (slip.ticket_code || assignedMemberNo)) {
            const candidates = await (prisma as any).payment_slips.findMany({
              where: {
                meeting_id: slip.meeting_id,
                OR: [
                  ...(slip.ticket_code ? [{ ticket_code: slip.ticket_code }] : []),
                  ...(assignedMemberNo ? [{ member_no: assignedMemberNo }] : []),
                ],
                slip_id: { not: slipId },
              },
            });
            // สลิปสมัครสมาชิก/แจ้งเปลี่ยนรูปแบบผูกกับงานประชุมด้วย แต่ไม่ใช่รายการลงทะเบียนเดิม
            origSlip = candidates.find((c: any) => {
              const p = parseSlipPayload(c.selected_activities);
              return !(
                p?.isFormatChange ||
                p?.type === 'membership_registration' ||
                p?.type === 'membership_group_registration'
              );
            }) || null;
          }

          if (origSlip) {
            const origActs = parseSlipPayload(origSlip.selected_activities);
            const meetingActs = Array.isArray(slip.meetings?.activities)
              ? (slip.meetings.activities as any[])
              : [];
            let attendeeIndex: number | null = null;
            if (isGroupFormatPayload(origActs)) {
              attendeeIndex = findGroupAttendeeIndex(origActs, {
                memberNo: requesterMemberNo,
                email: slip.members?.email || slip.guest_email,
              });
              if (attendeeIndex < 0) {
                throw new Error(`ไม่พบผู้ขอเปลี่ยนรูปแบบในรายการกลุ่ม ${origSlip.ticket_code || origSlip.slip_id}`);
              }
            }

            const targetMemberNo = attendeeIndex !== null ? origActs.attendees[attendeeIndex]?.memberNo : origSlip.member_no;
            if (targetFormat === 'online' && !(await isActiveMemberNo(targetMemberNo))) {
              throw new Error(`รายการ ${origSlip.ticket_code || origSlip.slip_id}: ${ONLINE_MEMBERS_ONLY_MESSAGE}`);
            }

            await (prisma as any).payment_slips.update({
              where: { slip_id: origSlip.slip_id },
              data: {
                selected_activities: applyAttendanceFormat(origActs, targetFormat, meetingActs, attendeeIndex),
              },
            });

            // ผู้เข้าร่วมในรายการกลุ่ม: แจ้งบริษัทผู้ลงทะเบียนให้ทราบรูปแบบใหม่ (ผู้ขอได้รับอีเมลยืนยันตามปกติ)
            if (attendeeIndex !== null) {
              const groupAttendee = origActs.attendees[attendeeIndex] || {};
              const companyEmail = String(origActs.groupContact?.coordinatorEmail || origSlip.guest_email || '').trim();
              if (companyEmail.includes('@')) {
                after(() =>
                  sendGroupFormatChangedEmail({
                    to: companyEmail,
                    companyName: origActs.companyName || origActs.sponsorCompanyName || origSlip.guest_name || 'บริษัท',
                    attendeeName: groupAttendee.nameTh || groupAttendee.fullName || groupAttendee.nameEn || slip.members?.fullNameTh || 'ผู้เข้าร่วม',
                    memberNo: targetMemberNo,
                    meetingName: slip.meetings?.meeting_name || '',
                    ticketCode: origSlip.ticket_code,
                    originalFormat: formatChangePayload.originalFormat,
                    targetFormat,
                  }).catch((mailErr) => console.error('[FormatChange] Failed to notify company:', mailErr))
                );
              }
            }
          }
        } catch (fmtErr) {
          console.error('Error updating original registration format:', fmtErr);
        }
      }

      // Look up member data if member_no or assignedMemberNo exists
      let effectiveMemberRec: any = slip.members || null;
      const targetMemberNo = assignedMemberNo || slip.member_no;
      if (!effectiveMemberRec && targetMemberNo) {
        try {
          effectiveMemberRec = await prisma.member.findUnique({
            where: { member_no: targetMemberNo },
          });
        } catch (memFindErr) {
          console.warn('[Slip Approval] Failed to fetch member by member_no:', targetMemberNo, memFindErr);
        }
      }

      // 4. If conference meeting attendance exists, upsert into meeting_attendances
      if (!isMembershipRegistration && slip.meeting_id) {
        let actsObj = slip.selected_activities;
        if (typeof actsObj === 'string') {
          try { actsObj = JSON.parse(actsObj); } catch { actsObj = null; }
        }

        const effectiveSponsorId = (slip as any).sponsor_id || actsObj?.sponsorId || actsObj?.groupContact?.sponsorId || null;
        const effectiveSponsorName = (slip as any).sponsor_company_name || actsObj?.companyName || actsObj?.sponsorName || null;
        const effectiveCouponCode = (slip as any).coupon_code || actsObj?.couponCode || null;

        if (isGroupConference && groupPayload?.attendees && Array.isArray(groupPayload.attendees)) {
          for (const att of groupPayload.attendees) {
            let attMemberNo = att.memberNo ? att.memberNo.trim() : null;
            const attEmail = att.email ? att.email.trim().toLowerCase() : null;
            const attName = att.nameTh || att.nameEn || att.fullNameTh || att.fullNameEn || 'ผู้เข้าร่วมประชุม';
            const attPhone = att.phone || att.mobile || null;
            const attWorkplace = att.workplace || groupPayload.companyName || null;
            // บันทึกรหัสคูปองเฉพาะผู้ที่ได้รับส่วนลดจากคูปองจริง
            const attCouponCode = Number(att.discountTotal ?? att.discountAmount ?? 0) > 0 ? effectiveCouponCode : null;

            if (!attMemberNo && attEmail) {
              const foundMem = await prisma.member.findFirst({
                where: { email: { equals: attEmail, mode: 'insensitive' } },
                select: { member_no: true },
              });
              if (foundMem?.member_no) {
                attMemberNo = foundMem.member_no.trim();
              }
            }

            if (attMemberNo) {
              await prisma.$executeRaw`
                INSERT INTO meeting_attendances (
                  meeting_id, member_no, attendee_name, attendee_email, attendee_phone, workplace, attendance_status, sponsor_id, sponsor_company_name, coupon_code
                ) VALUES (
                  ${slip.meeting_id}, ${attMemberNo}, ${attName}, ${attEmail}, ${attPhone}, ${attWorkplace}, 'Registered', ${effectiveSponsorId}, ${effectiveSponsorName}, ${attCouponCode}
                )
                ON CONFLICT (meeting_id, member_no)
                DO UPDATE SET
                  attendance_status = 'Registered',
                  attendee_name = COALESCE(meeting_attendances.attendee_name, ${attName}),
                  attendee_email = COALESCE(meeting_attendances.attendee_email, ${attEmail}),
                  attendee_phone = COALESCE(meeting_attendances.attendee_phone, ${attPhone}),
                  workplace = COALESCE(meeting_attendances.workplace, ${attWorkplace}),
                  sponsor_id = COALESCE(meeting_attendances.sponsor_id, ${effectiveSponsorId}),
                  sponsor_company_name = COALESCE(meeting_attendances.sponsor_company_name, ${effectiveSponsorName}),
                  coupon_code = COALESCE(meeting_attendances.coupon_code, ${attCouponCode})
              `;

              // Clean up any orphaned non-member ghost record
              if (attEmail) {
                await prisma.$executeRaw`
                  DELETE FROM meeting_attendances
                  WHERE meeting_id = ${slip.meeting_id}
                    AND member_no IS NULL
                    AND LOWER(attendee_email) = ${attEmail}
                `.catch(() => {});
              }
            } else if (attEmail) {
              const existingAtt = await (prisma as any).meeting_attendances.findFirst({
                where: {
                  meeting_id: slip.meeting_id,
                  member_no: null,
                  attendee_email: { equals: attEmail, mode: 'insensitive' },
                },
              });
              if (existingAtt) {
                // แถวเดิมยังมีผล: คงบริษัทแรกไว้ / แถวที่ถูกยกเลิกหรือปฏิเสธ: ใช้บริษัทของรายการนี้แทน
                const keepFirst = !['Cancelled', 'Rejected'].includes(existingAtt.attendance_status || '');
                await (prisma as any).meeting_attendances.update({
                  where: { attendance_id: existingAtt.attendance_id },
                  data: {
                    attendance_status: 'Non-Member',
                    attendee_name: attName,
                    attendee_phone: attPhone || existingAtt.attendee_phone,
                    workplace: attWorkplace || existingAtt.workplace,
                    sponsor_id: keepFirst ? existingAtt.sponsor_id || effectiveSponsorId : effectiveSponsorId,
                    sponsor_company_name: keepFirst ? existingAtt.sponsor_company_name || effectiveSponsorName : effectiveSponsorName,
                    coupon_code: keepFirst ? existingAtt.coupon_code || attCouponCode : attCouponCode,
                  },
                });
              } else {
                await (prisma as any).meeting_attendances.create({
                  data: {
                    meeting_id: slip.meeting_id,
                    member_no: null,
                    attendee_name: attName,
                    attendee_email: attEmail,
                    attendee_phone: attPhone,
                    workplace: attWorkplace,
                    attendance_status: 'Non-Member',
                    sponsor_id: effectiveSponsorId,
                    sponsor_company_name: effectiveSponsorName,
                    coupon_code: attCouponCode,
                  },
                });
              }
            }
          }
          // รายชื่อในหน้าบริษัท: กลับมาเป็นยืนยันสิทธิ์ (กรณีเคยย้อนสถานะหรือถูกปฏิเสธแล้วอนุมัติใหม่)
          if (slip.ticket_code) {
            await prisma.$executeRaw`
              UPDATE sponsor_group_members
              SET status = 'confirmed', updated_at = NOW()
              WHERE ticket_code = ${slip.ticket_code}
            `.catch(() => {});
          }
        } else if (assignedMemberNo || slip.member_no) {
          const targetMemNo = (assignedMemberNo || slip.member_no).trim();
          let memberRec: any = effectiveMemberRec;
          if (!memberRec) {
            memberRec = await prisma.member.findUnique({ where: { member_no: targetMemNo } });
          }
          const memName = memberRec?.fullNameTh || memberRec?.fullNameEn || slip.guest_name || 'สมาชิก';
          const memEmail = memberRec?.email || slip.guest_email || null;
          const memPhone = memberRec?.mobile || slip.guest_phone || null;
          const memWorkplace = memberRec?.workplace || slip.guest_workplace || null;

          await prisma.$executeRaw`
            INSERT INTO meeting_attendances (
              meeting_id, member_no, attendee_name, attendee_email, attendee_phone, workplace, attendance_status, sponsor_id, sponsor_company_name, coupon_code
            ) VALUES (
              ${slip.meeting_id}, ${targetMemNo}, ${memName}, ${memEmail}, ${memPhone}, ${memWorkplace}, 'Registered', ${effectiveSponsorId}, ${effectiveSponsorName}, ${effectiveCouponCode}
            )
            ON CONFLICT (meeting_id, member_no)
            DO UPDATE SET
              attendance_status = 'Registered',
              attendee_name = COALESCE(meeting_attendances.attendee_name, ${memName}),
              attendee_email = COALESCE(meeting_attendances.attendee_email, ${memEmail}),
              attendee_phone = COALESCE(meeting_attendances.attendee_phone, ${memPhone}),
              workplace = COALESCE(meeting_attendances.workplace, ${memWorkplace})
          `;

          if (memEmail) {
            await prisma.$executeRaw`
              DELETE FROM meeting_attendances
              WHERE meeting_id = ${slip.meeting_id}
                AND member_no IS NULL
                AND LOWER(attendee_email) = ${memEmail.trim().toLowerCase()}
            `.catch(() => {});
          }
        } else {
          // Individual non-member conference registration (e.g. SLIP-MUJOERWK)
          const guestName = slip.guest_name || actsObj?.nameTh || actsObj?.fullNameTh || actsObj?.attendees?.[0]?.nameTh || actsObj?.attendees?.[0]?.fullNameTh || 'ผู้สมัครทั่วไป';
          const guestEmail = slip.guest_email || actsObj?.email || actsObj?.attendees?.[0]?.email || null;
          const guestPhone = slip.guest_phone || actsObj?.phone || actsObj?.mobile || actsObj?.attendees?.[0]?.phone || null;
          const guestWorkplace = slip.guest_workplace || actsObj?.workplace || actsObj?.attendees?.[0]?.workplace || null;

          let existingAtt: any = null;
          if (guestEmail) {
            existingAtt = await (prisma as any).meeting_attendances.findFirst({
              where: {
                meeting_id: slip.meeting_id,
                attendee_email: { equals: guestEmail.trim(), mode: 'insensitive' },
              },
            });
          }
          if (existingAtt) {
            // แถวเดิมยังมีผล: คงบริษัทแรกไว้ / แถวที่ถูกยกเลิกหรือปฏิเสธ: ใช้บริษัทของรายการนี้แทน
            const keepFirst = !['Cancelled', 'Rejected'].includes(existingAtt.attendance_status || '');
            await (prisma as any).meeting_attendances.update({
              where: { attendance_id: existingAtt.attendance_id },
              data: {
                attendance_status: 'Non-Member',
                attendee_name: guestName,
                attendee_phone: guestPhone || existingAtt.attendee_phone,
                workplace: guestWorkplace || existingAtt.workplace,
                sponsor_id: keepFirst ? existingAtt.sponsor_id || effectiveSponsorId : effectiveSponsorId,
                sponsor_company_name: keepFirst ? existingAtt.sponsor_company_name || effectiveSponsorName : effectiveSponsorName,
                coupon_code: keepFirst ? existingAtt.coupon_code || effectiveCouponCode : effectiveCouponCode,
              },
            });
          } else {
            await (prisma as any).meeting_attendances.create({
              data: {
                meeting_id: slip.meeting_id,
                member_no: null,
                attendee_name: guestName,
                attendee_email: guestEmail,
                attendee_phone: guestPhone,
                workplace: guestWorkplace,
                attendance_status: 'Non-Member',
                sponsor_id: effectiveSponsorId,
                sponsor_company_name: effectiveSponsorName,
                coupon_code: effectiveCouponCode,
              },
            });
          }
        }
      }

      // 4.1 ผู้ที่ลงทะเบียนเพิ่มเติมในรายการกลุ่ม: รวมกิจกรรมที่เพิ่มเข้ารายการลงทะเบียนเดิมของแต่ละคน
      if (isGroupConference) {
        await mergeGroupAddOnAttendees(slipId).catch((mergeErr) =>
          console.error('Failed to merge group add-on attendees:', mergeErr)
        );
      }

      // 5. Send approval confirmation email after the response is sent (with DB Fallbacks)
      after(async () => {
      try {

        if (isMembershipRegistration) {
          // Individual membership registration
          if (!isGroupMembership) {
            const recipientEmail = (
              effectiveMemberRec?.email ||
              slip.members?.email ||
              slip.guest_email ||
              memberPayload?.email ||
              ''
            ).trim();

            const recipientName = (
              effectiveMemberRec?.fullNameTh ||
              slip.members?.fullNameTh ||
              slip.guest_name ||
              memberPayload?.full_name_th ||
              'ผู้สมัครสมาชิก'
            ).trim();

            if (recipientEmail) {
              console.log(`📧 [SLIP APPROVAL] Sending membership approval email to: ${recipientEmail} (Member: ${targetMemberNo || 'N/A'})`);
              await sendMembershipApprovedEmail({
                to: recipientEmail,
                recipientName,
                memberNo: targetMemberNo || '',
                amountPaid: slip.amount || (await getSystemSettings()).annual_membership_fee,
              });
            } else {
              console.warn(`⚠️ [SLIP APPROVAL] No recipient email found for membership slip ${slip.slip_id}`);
            }
          }
        } else {
          // ONLY for conference/meeting registrations
          let effectiveMeetingRec = slip.meetings;
          if (!effectiveMeetingRec && slip.meeting_id) {
            try {
              effectiveMeetingRec = await (prisma as any).meetings.findUnique({
                where: { meeting_id: slip.meeting_id },
              });
            } catch (mtgErr) {
              console.warn('[Slip Approval] Could not fetch meeting record:', mtgErr);
            }
          }

          let meetingDateStr: string | undefined = undefined;
          if (effectiveMeetingRec) {
            const m = effectiveMeetingRec;
            if (m.start_date && m.end_date) {
              const start = new Date(m.start_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
              const end = new Date(m.end_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
              meetingDateStr = start === end ? start : `${start} - ${end}`;
            } else if (m.meeting_date) {
              meetingDateStr = new Date(m.meeting_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });
            }
          }

          const meetingNameStr = effectiveMeetingRec?.meeting_name || 'งานประชุมวิชาการ TSRM 2026';

          // Look up attendance record for extra fields if needed
          let attendanceRec: any = null;
          if (slip.meeting_id) {
            try {
              const attList = await prisma.$queryRaw<Array<any>>`
                SELECT * FROM meeting_attendances
                WHERE meeting_id = ${slip.meeting_id}
                  AND (
                    (member_no IS NOT NULL AND member_no = ${targetMemberNo || ''})
                    OR (attendee_email IS NOT NULL AND LOWER(attendee_email) = LOWER(${slip.guest_email || ''}))
                  )
                LIMIT 1
              `;
              attendanceRec = attList?.[0] || null;
            } catch (attQueryErr) {
              console.warn('[Slip Approval] Could not query meeting_attendances:', attQueryErr);
            }
          }

          let attendeesList = Array.isArray(groupPayload?.attendees) ? [...groupPayload.attendees] : [];

          // Fallback: If attendeesList is empty in groupPayload but this is a group slip, lookup sponsor_group_members or meeting_attendances
          if (isCorporate && attendeesList.length === 0 && (slip.ticket_code || slip.slip_id)) {
            try {
              const sgmList = await (prisma as any).sponsor_group_members.findMany({
                where: { ticket_code: slip.ticket_code },
              });
              if (sgmList && sgmList.length > 0) {
                attendeesList = sgmList.map((sgm: any) => ({
                  memberNo: sgm.member_no,
                  nameTh: sgm.attendee_name,
                  email: sgm.attendee_email,
                  phone: sgm.attendee_phone,
                  workplace: sgm.workplace,
                  ticketCode: sgm.ticket_code,
                }));
              }
            } catch (sgmErr) {
              console.warn('[Slip Approval] Failed to fallback query sponsor_group_members:', sgmErr);
            }
          }

          const hasCorporateAttendees = isCorporate && attendeesList.length > 0;

          if (isCorporate && hasCorporateAttendees) {
            // 1. For Corporate Group Conference: Send summary approval confirmation to the corporate coordinator
            const resolved = await resolveCorporateEmail(slip, groupPayload);
            // แจ้งผลบิลพร้อมบิลรวมปัจจุบันของบริษัท (บิลที่ไม่ใช่ลงทะเบียนประชุมใช้อีเมลยืนยันแบบเดิม)
            const billMail = await trySendBillResultEmail({ slipId: slip.slip_id, result: 'approved', to: resolved.email });
            if (billMail) {
              console.log(`📧 [SLIP APPROVAL] Bill result email to company for slip ${slip.slip_id}: ${billMail.success ? 'sent' : 'failed'}`);
            } else if (resolved.email) {
              console.log(`📧 [SLIP APPROVAL] Sending corporate group approval email to coordinator: ${resolved.email}`);
              await sendRegistrationApprovedEmail({
                to: resolved.email,
                recipientName: resolved.name || 'ตัวแทนบริษัท',
                meetingName: meetingNameStr,
                meetingDate: meetingDateStr,
                ticketCode: slip.ticket_code || '',
                amountPaid: slip.amount,
                isMember: slip.is_member,
                selectedActivities: slip.selected_activities,
              }).catch((coordMailErr) =>
                console.error(`Failed to send coordinator approval email to ${resolved.email}:`, coordMailErr)
              );
            } else {
              console.warn(`[Conference Group Approval] Could not resolve corporate coordinator email for slip ${slip.slip_id}`);
            }

            // 2. Send sponsored registration approval notification to EACH individual attendee
            const companyName = groupPayload?.companyName?.trim() || slip.guest_workplace?.trim() || resolved.name || 'บริษัทผู้สนับสนุน';

            await Promise.all(attendeesList.map(async (att: any) => {
              let attEmail = (att.email || att.attendee_email)?.trim();
              let attName = att.nameTh || att.nameEn || att.fullName || att.fullNameTh || att.attendee_name || '';
              let attMemberNo = att.memberNo ? String(att.memberNo).trim() : undefined;
              let attWorkplace = att.workplace || undefined;
              let attPhone = att.phone || att.mobile || undefined;

              // If attendee email or name is missing, look up the member in the database
              if ((!attEmail || !attName || !attWorkplace) && attMemberNo) {
                try {
                  const cleanNo = attMemberNo.padStart(4, '0');
                  const dbMem = await prisma.member.findFirst({
                    where: {
                      OR: [
                        { member_no: attMemberNo },
                        { member_no: cleanNo },
                      ],
                    },
                  });
                  if (dbMem) {
                    attEmail = attEmail || dbMem.email?.trim();
                    attName = attName || dbMem.fullNameTh || dbMem.fullNameEn || '';
                    attWorkplace = attWorkplace || dbMem.workplace || undefined;
                    attPhone = attPhone || dbMem.mobile || undefined;
                  }
                } catch (dbMemErr) {
                  console.warn('[Slip Approval] Failed to lookup member by member_no:', attMemberNo, dbMemErr);
                }
              }

              if (attEmail && attEmail.includes('@')) {
                let attItems: any[] = [];
                if (Array.isArray(att.selectedActivities) && att.selectedActivities.length > 0) {
                  attItems = att.selectedActivities.map((a: any) => {
                    // รูปแบบที่บันทึกไว้รายหลักสูตร (หลักสูตรที่เปิดแบบเดียวเก็บรูปแบบของหลักสูตรเอง)
                    const resolvedFormat = a.format === 'onsite' || a.format === 'online'
                      ? a.format
                      : (att.attendanceType || a.attendanceType || 'onsite');
                    return {
                      name: a.name || a.title || a.programNameTh || a.programNameEn || 'กิจกรรมการประชุม',
                      date: a.date || undefined,
                      format: resolvedFormat,
                    };
                  });
                } else if (att.programNameTh || att.programNameEn) {
                  attItems = [{
                    name: att.programNameTh || att.programNameEn,
                    format: att.attendanceType || 'onsite',
                  }];
                } else if (effectiveMeetingRec?.meeting_name) {
                  attItems = [{
                    name: effectiveMeetingRec.meeting_name,
                    format: att.attendanceType || 'onsite',
                  }];
                }

                console.log(`📧 [SLIP APPROVAL] Sending sponsored registration approval email to attendee: ${attEmail} (${attName || 'Attendee'})`);
                try {
                  await sendAttendeeSponsoredRegistrationEmail({
                    to: attEmail,
                    recipientName: attName || 'ผู้เข้าร่วมประชุม',
                    recipientEmail: attEmail,
                    memberNo: attMemberNo,
                    workplace: attWorkplace || companyName,
                    companyName,
                    meetingName: meetingNameStr,
                    meetingDate: meetingDateStr,
                    ticketCode: att.ticketCode || slip.ticket_code || '',
                    items: attItems,
                    format: att.attendanceType || undefined,
                  });
                } catch (mailErr) {
                  console.error(`❌ [SLIP APPROVAL] Failed to send email to attendee ${attEmail}:`, mailErr);
                }
              } else {
                console.warn(`⚠️ [SLIP APPROVAL] Skipping attendee email: No valid email found for attendee "${attName || attMemberNo || 'unknown'}"`);
              }
            }));
          } else {
            // Individual conference registration (or single attendee fallback)
            let parsedActObj: any = null;
            if (typeof slip.selected_activities === 'string') {
              try {
                parsedActObj = JSON.parse(slip.selected_activities);
              } catch {}
            } else if (typeof slip.selected_activities === 'object' && slip.selected_activities !== null) {
              parsedActObj = slip.selected_activities;
            }

            const recipientEmail = (
              effectiveMemberRec?.email ||
              slip.members?.email ||
              slip.guest_email ||
              parsedActObj?.email ||
              parsedActObj?.guestEmail ||
              attendanceRec?.attendee_email ||
              ''
            ).trim();

            const recipientName = (
              effectiveMemberRec?.fullNameTh ||
              slip.members?.fullNameTh ||
              slip.guest_name ||
              parsedActObj?.nameTh ||
              parsedActObj?.guestName ||
              attendanceRec?.attendee_name ||
              'ผู้ลงทะเบียน'
            ).trim();

            // แจ้งผลบิลพร้อมบิลรวมปัจจุบันของผู้ลงทะเบียน (บิลที่ไม่ใช่ลงทะเบียนประชุมใช้อีเมลยืนยันแบบเดิม)
            const billMail = recipientEmail
              ? await trySendBillResultEmail({ slipId: slip.slip_id, result: 'approved', to: recipientEmail, recipientName })
              : null;
            if (billMail) {
              console.log(`📧 [SLIP APPROVAL] Bill result email to ${recipientEmail}: ${billMail.success ? 'sent' : 'failed'}`);
            } else if (recipientEmail) {
              console.log(`📧 [SLIP APPROVAL] Sending individual registration approval email to: ${recipientEmail} (Ticket: ${slip.ticket_code || 'N/A'})`);
              await sendRegistrationApprovedEmail({
                to: recipientEmail,
                recipientName,
                nameEn: effectiveMemberRec?.fullNameEn || slip.members?.fullNameEn || parsedActObj?.nameEn || parsedActObj?.guestNameEn || undefined,
                memberNo: targetMemberNo || undefined,
                position: effectiveMemberRec?.position || slip.members?.position || parsedActObj?.position || parsedActObj?.guestPosition || undefined,
                workplace: effectiveMemberRec?.workplace || slip.members?.workplace || slip.guest_workplace || parsedActObj?.workplace || parsedActObj?.guestWorkplace || attendanceRec?.workplace || undefined,
                email: recipientEmail,
                phone: effectiveMemberRec?.mobile || slip.members?.mobile || slip.guest_phone || parsedActObj?.phone || parsedActObj?.guestPhone || attendanceRec?.attendee_phone || undefined,
                attendanceType: parsedActObj?.attendanceType || undefined,
                sponsorCompanyName: parsedActObj?.companyName || parsedActObj?.sponsorCompanyName || undefined,
                meetingName: meetingNameStr,
                meetingDate: meetingDateStr,
                ticketCode: slip.ticket_code || '',
                amountPaid: slip.amount,
                isMember: slip.is_member,
                selectedActivities: slip.selected_activities,
              });
            } else {
              console.warn(`⚠️ [SLIP APPROVAL] No recipient email found for conference slip ${slip.slip_id}`);
            }
          }
        }
      } catch (mailDispatchErr) {
        console.error('❌ [SLIP APPROVAL EMAIL DISPATCH ERROR]:', mailDispatchErr);
      }
      });

      return NextResponse.json({
        success: true,
        data: {
          status: 'approved',
          memberNo: assignedMemberNo,
          message: isMembershipRegistration
            ? `อนุมัติสิทธิ์และบันทึกข้อมูลสมาชิกสำเร็จ (รหัสสมาชิก: ${assignedMemberNo || 'Group'})`
            : 'Slip approved and attendee confirmed successfully.',
        },
      });
    } else if (action === 'reset') {
      // Reset action back to pending
      if ((prisma as any).payment_slips) {
        await (prisma as any).payment_slips.update({
          where: { slip_id: slipId },
          data: {
            status: 'pending',
            rejection_reason: null,
            resubmit_token: null,
            reviewed_by: null,
            reviewed_at: null,
          },
        });
      } else {
        await prisma.$executeRaw`
          UPDATE payment_slips
          SET status = 'pending', rejection_reason = NULL, resubmit_token = NULL,
              reviewed_by = NULL, reviewed_at = NULL, updated_at = NOW()
          WHERE slip_id = ${slipId}
        `;
      }

      // Revert attendance status to pending if conference registration
      // ไม่แตะสิทธิ์ของผู้ที่ยังมีรายการอื่นที่รอตรวจสอบ/อนุมัติแล้ว (เช่น ลงซ้ำ หรือลงกิจกรรมเพิ่มเติมผ่านรายการนี้)
      if (!isMembershipRegistration && slip.meeting_id) {
        const otherRegistrants = await collectOtherActiveRegistrants(slip.meeting_id, slipId);
        if (isGroupConference && groupPayload?.attendees && Array.isArray(groupPayload.attendees)) {
          for (const att of groupPayload.attendees) {
            // คงสิทธิ์เฉพาะผู้ที่ยังมีรายการอื่นที่มีผลอยู่ หรือมีสิทธิ์เดิมจากโควต้า (ติดมากับรายการนี้)
            if (carriesPriorEntitlement(att) || otherRegistrants.has({ memberNo: att.memberNo, email: att.email })) continue;
            if (att.isMember && att.memberNo) {
              await prisma.$executeRaw`
                UPDATE meeting_attendances
                SET attendance_status = 'Pending_Payment'
                WHERE meeting_id = ${slip.meeting_id} AND member_no = ${att.memberNo.trim()}
              `;
            } else if (att.email) {
              await prisma.$executeRaw`
                UPDATE meeting_attendances
                SET attendance_status = 'Non-Member-Pending'
                WHERE meeting_id = ${slip.meeting_id} AND attendee_email = ${att.email.trim().toLowerCase()}
              `;
            }
          }
          if (slip.ticket_code) {
            await prisma.$executeRaw`
              UPDATE sponsor_group_members
              SET status = 'pending', updated_at = NOW()
              WHERE ticket_code = ${slip.ticket_code}
            `.catch(() => {});
          }
        } else if (
          // มีสิทธิ์เดิมจากโควต้าบริษัท (ติดมากับรายการนี้) หรือยังมีรายการอื่นที่ใช้สิทธิ์อยู่: คงสถานะสิทธิ์เข้าร่วมไว้
          carriesPriorEntitlement(slip.selected_activities) ||
          otherRegistrants.has({ memberNo: slip.member_no, email: slip.guest_email })
        ) {
          // มีรายการลงทะเบียนอื่นที่ยังใช้สิทธิ์อยู่: คงสถานะสิทธิ์เข้าร่วมไว้
        } else if (slip.member_no) {
          await prisma.$executeRaw`
            UPDATE meeting_attendances
            SET attendance_status = 'Pending_Payment'
            WHERE meeting_id = ${slip.meeting_id} AND member_no = ${slip.member_no}
          `;
        } else if (slip.guest_email) {
          await prisma.$executeRaw`
            UPDATE meeting_attendances
            SET attendance_status = 'Non-Member-Pending'
            WHERE meeting_id = ${slip.meeting_id} AND attendee_email = ${slip.guest_email}
          `;
        }
      }

      return NextResponse.json({
        success: true,
        data: {
          status: 'pending',
          message: 'Slip status reset to pending.',
        },
      });
    } else {
      // Reject action
      const resubmitToken = crypto.randomBytes(24).toString('hex');
      const rejectionReason = notes || 'ข้อมูลไม่ถูกต้อง กรุณาตรวจสอบและแก้ไขข้อมูลให้ถูกต้อง';
      const effectiveRejectType: 'info' | 'slip' = rejectType || (rejectionReason.includes('ข้อมูล') && !rejectionReason.includes('สลิป') ? 'info' : 'slip');

      // Update selected_activities to include rejectType
      let updatedActivities = slip.selected_activities;
      try {
        let act = typeof slip.selected_activities === 'string'
          ? JSON.parse(slip.selected_activities)
          : (slip.selected_activities || {});
        if (typeof act === 'object' && !Array.isArray(act)) {
          act.rejectType = effectiveRejectType;
          updatedActivities = act;
        } else if (Array.isArray(act)) {
          updatedActivities = {
            activities: act,
            rejectType: effectiveRejectType,
          };
        }
      } catch {}

      if ((prisma as any).payment_slips) {
        await (prisma as any).payment_slips.update({
          where: { slip_id: slipId },
          data: {
            status: 'rejected',
            rejection_reason: rejectionReason,
            resubmit_token: resubmitToken,
            reviewed_by: reviewer || 'Admin',
            reviewed_at: new Date(),
            selected_activities: updatedActivities,
          },
        });
      } else {
        await prisma.$executeRaw`
          UPDATE payment_slips
          SET status = 'rejected', rejection_reason = ${rejectionReason}, resubmit_token = ${resubmitToken},
              reviewed_by = ${reviewer || 'Admin'}, reviewed_at = NOW(), updated_at = NOW()
          WHERE slip_id = ${slipId}
        `;
      }

      // Update attendance status to Rejected if conference registration
      // ไม่แตะสิทธิ์ของผู้ที่ยังมีรายการอื่นที่รอตรวจสอบ/อนุมัติแล้ว (เช่น ลงซ้ำ หรือลงกิจกรรมเพิ่มเติมผ่านรายการนี้)
      if (!isMembershipRegistration && slip.meeting_id) {
        const otherRegistrants = await collectOtherActiveRegistrants(slip.meeting_id, slipId);
        if (isGroupConference && groupPayload?.attendees && Array.isArray(groupPayload.attendees)) {
          for (const att of groupPayload.attendees) {
            const memNo = att.memberNo?.trim();
            const attEmail = att.email?.trim()?.toLowerCase();
            // คงสิทธิ์เฉพาะผู้ที่ยังมีรายการอื่นที่มีผลอยู่ หรือมีสิทธิ์เดิมจากโควต้า (ติดมากับรายการนี้)
            if (carriesPriorEntitlement(att) || otherRegistrants.has({ memberNo: memNo, email: attEmail })) continue;
            if (memNo) {
              await prisma.$executeRaw`
                UPDATE meeting_attendances
                SET attendance_status = 'Rejected'
                WHERE meeting_id = ${slip.meeting_id} AND member_no = ${memNo}
              `;
            }
            if (attEmail) {
              await prisma.$executeRaw`
                UPDATE meeting_attendances
                SET attendance_status = 'Rejected'
                WHERE meeting_id = ${slip.meeting_id} AND member_no IS NULL AND LOWER(attendee_email) = ${attEmail}
              `;
              await prisma.$executeRaw`
                UPDATE meeting_attendances
                SET attendance_status = 'Rejected'
                WHERE meeting_id = ${slip.meeting_id}
                  AND member_no IN (SELECT member_no FROM members WHERE LOWER(email) = ${attEmail})
              `.catch(() => {});
            }
          }
          if (slip.ticket_code) {
            await prisma.$executeRaw`
              UPDATE sponsor_group_members
              SET status = 'rejected', updated_at = NOW()
              WHERE ticket_code = ${slip.ticket_code}
            `.catch(() => {});
          }
        } else if (
          // มีสิทธิ์เดิมจากโควต้าบริษัท (ติดมากับรายการนี้) หรือยังมีรายการอื่นที่ใช้สิทธิ์อยู่: คงสถานะสิทธิ์เข้าร่วมไว้
          carriesPriorEntitlement(slip.selected_activities) ||
          otherRegistrants.has({ memberNo: slip.member_no, email: slip.guest_email })
        ) {
          // มีรายการลงทะเบียนอื่นที่ยังใช้สิทธิ์อยู่: คงสถานะสิทธิ์เข้าร่วมไว้
        } else if (slip.member_no) {
          await prisma.$executeRaw`
            UPDATE meeting_attendances
            SET attendance_status = 'Rejected'
            WHERE meeting_id = ${slip.meeting_id} AND member_no = ${slip.member_no}
          `;
        } else if (slip.guest_email) {
          await prisma.$executeRaw`
            UPDATE meeting_attendances
            SET attendance_status = 'Rejected'
            WHERE meeting_id = ${slip.meeting_id} AND attendee_email = ${slip.guest_email}
          `;
        }

        // สิทธิ์คูปอง โควต้าบริษัท และที่นั่งยังถือไว้ระหว่างรอแก้ไข
        // คืนสิทธิ์เมื่อแอดมินยกเลิกรายการ (action: 'cancel') เท่านั้น เพื่อไม่ให้รายการใหม่แทรกเข้ามาใช้สิทธิ์ของรายการนี้
      }

      // Determine if corporate/group registration
      const isCorporate = Boolean(
        isGroupMembership ||
        isGroupConference ||
        isGroupMembershipTicket(slip.ticket_code) ||
        isGroupConferenceTicket(slip.ticket_code) ||
        isGroupConferenceTicket(slip.ticket_code) ||
        slip.slip_id?.includes('GRP') ||
        (groupPayload?.isGroup === true && (
          (Array.isArray(groupPayload?.attendees) && groupPayload.attendees.length > 1) ||
          (Array.isArray(groupPayload?.applicants) && groupPayload.applicants.length > 1)
        )) ||
        Boolean(slip.guest_name?.includes('ท่าน') && (isGroupConferenceTicket(slip.ticket_code) || slip.slip_id?.includes('GRP'))) ||
        Boolean(slip.guest_workplace && (isGroupConferenceTicket(slip.ticket_code) || slip.slip_id?.includes('GRP')))
      );

      let recipientEmail = '';
      let recipientName = '';

      let actObj = slip.selected_activities;
      if (typeof actObj === 'string') {
        try { actObj = JSON.parse(actObj); } catch { }
      }

      if (isCorporate) {
        const resolved = await resolveCorporateEmail(slip, groupPayload || actObj);
        recipientEmail = resolved.email || slip.guest_email || slip.members?.email || (actObj?.attendees?.[0]?.email) || (groupPayload?.attendees?.[0]?.email) || (actObj?.email) || '';
        recipientName = resolved.name || slip.guest_name || slip.members?.fullNameTh || (actObj?.attendees?.[0]?.nameTh) || (actObj?.attendees?.[0]?.fullNameTh) || (groupPayload?.attendees?.[0]?.nameTh) || 'ผู้สมัคร';
      } else {
        recipientEmail = slip.members?.email || slip.guest_email || memberPayload?.email || (actObj?.attendees?.[0]?.email) || (groupPayload?.attendees?.[0]?.email) || (actObj?.email) || '';
        recipientName = slip.members?.fullNameTh || slip.guest_name || memberPayload?.full_name_th || (actObj?.attendees?.[0]?.nameTh) || (actObj?.attendees?.[0]?.fullNameTh) || (groupPayload?.attendees?.[0]?.nameTh) || (actObj?.nameTh) || 'ผู้สมัคร';
      }

      // แสดงแค่ข้อมูลบริษัท ถ้าเป็นองค์กร/กลุ่ม อย่าดึงเบอร์โทรของผู้สมัครมาปน
      const applicantPhone = isCorporate ? undefined : (slip.members?.mobile || slip.guest_phone || memberPayload?.mobile || actObj?.attendees?.[0]?.mobile || actObj?.attendees?.[0]?.phone || '');
      const applicantWorkplace = isCorporate ? undefined : (slip.members?.workplace || slip.guest_workplace || memberPayload?.workplace || actObj?.attendees?.[0]?.workplace || '');

      const origin = ctx.origin;
      const baseUrl = process.env.FRONTEND_URL || process.env.NEXTAUTH_URL || process.env.AUTH_URL || origin || 'http://localhost:3000';
      const resubmitUrl = `${baseUrl}/resubmit-slip/${resubmitToken}`;

      if (recipientEmail) {
        after(async () => {
        try {
          // บิลลงทะเบียนประชุม: แจ้งเหตุผลพร้อมบิลรวมปัจจุบัน และปุ่มแก้ไขรายการเดิม
          const billMail = await trySendBillResultEmail({
            slipId: slip.slip_id,
            result: 'rejected',
            to: recipientEmail,
            recipientName,
            reason: rejectionReason,
            actionUrl: resubmitUrl,
            actionLabel: effectiveRejectType === 'info' ? 'แก้ไขข้อมูลการลงทะเบียน' : 'แนบสลิปการโอนเงินใหม่',
          });
          if (billMail) {
            console.log(`[Reject Slip] Bill result email to ${recipientEmail}: ${billMail.success ? 'sent' : 'failed'}`);
            return;
          }
          const mailResult = await sendSlipRejectionEmail({
            to: recipientEmail,
            recipientName,
            meetingName: isMembershipRegistration
              ? 'การสมัครสมาชิก สมาคมเวชศาสตร์การเจริญพันธุ์ไทย (TSRM)'
              : (slip.meetings?.meeting_name || 'การประชุมวิชาการ สมาคมเวชศาสตร์การเจริญพันธุ์ไทย (TSRM)'),
            rejectionReason,
            resubmitUrl,
            ticketCode: slip.ticket_code || '',
            amount: slip.amount,
            applicantEmail: recipientEmail,
            applicantPhone,
            applicantWorkplace,
            isCorporate,
            companyName: isCorporate ? recipientName : undefined,
            rejectType: effectiveRejectType,
          });
          console.log(`[Reject Slip] Rejection email sent to ${recipientEmail}, result:`, mailResult);
        } catch (mailErr) {
          console.error(`[Reject Slip] Failed to send rejection email to ${recipientEmail}:`, mailErr);
        }
        });
      } else {
        console.warn(`[Reject Slip] Could not find recipient email for slip ${slip.slip_id}, isCorporate: ${isCorporate}`);
      }

      return NextResponse.json({
        success: true,
        data: {
          status: 'rejected',
          resubmitToken,
          resubmitUrl,
          message: 'Slip rejected and notification email sent.',
        },
      });
    }
  } catch (error: any) {
    console.error('Error reviewing slip:', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการตรวจสอบสลิป' },
      { status: 500 }
    );
  }
}

/**
 * ตรวจยอดสลิปของรายการที่อนุมัติสิทธิ์แล้ว (ชำระภายหลัง) ซึ่งมีสลิปรออนุมัติการชำระเงิน
 * อนุมัติ: สลิปนับเป็นชำระเงินเรียบร้อย ออกใบเสร็จ แจ้งผลถึงบริษัท/ผู้ลงทะเบียน 1 ฉบับ (ไม่ส่งบัตรซ้ำ)
 * ไม่อนุมัติ: กลับเป็นอนุมัติสิทธิ์แล้ว รอชำระเงิน สิทธิ์ผู้เข้าร่วมคงเดิม แจ้งให้แนบสลิปใหม่
 */
async function reviewPendingPayment(
  slip: any,
  action: 'approve' | 'reject',
  opts: { reviewer: string; notes?: string; isCorporate: boolean; isMembershipRegistration: boolean; groupPayload: any }
) {
  const reason = String(opts.notes || '').trim() || 'ยอดเงินในสลิปไม่ตรงกับยอดที่ต้องชำระ';

  if (action === 'approve') {
    // slip_url ถูกตัด prefix เป็นสลิปจริงไปแล้วก่อนเรียกฟังก์ชันนี้
    await prisma.payment_slips.update({
      where: { slip_id: slip.slip_id },
      data: { rejection_reason: null, reviewed_by: opts.reviewer, reviewed_at: new Date() },
    });
  } else {
    await prisma.payment_slips.update({
      where: { slip_id: slip.slip_id },
      data: { slip_url: 'PAY_LATER', rejection_reason: reason, reviewed_by: opts.reviewer, reviewed_at: new Date() },
    });
  }

  let recipientEmail = '';
  let recipientName = '';
  if (opts.isCorporate) {
    const resolved = await resolveCorporateEmail(slip, opts.groupPayload);
    recipientEmail = resolved.email;
    recipientName = opts.groupPayload?.companyName?.trim() || slip.guest_workplace?.trim() || resolved.name || 'บริษัท';
  } else {
    const payload = parseSlipPayload(slip.selected_activities) || {};
    recipientEmail = (slip.members?.email || slip.guest_email || payload.email || '').trim();
    recipientName = slip.members?.fullNameTh || slip.guest_name || payload.nameTh || 'ผู้ลงทะเบียน';
  }

  if (recipientEmail) {
    const mailParams = {
      to: recipientEmail,
      recipientName,
      isCorporate: opts.isCorporate,
      meetingName: opts.isMembershipRegistration
        ? 'การสมัครสมาชิก สมาคมเวชศาสตร์การเจริญพันธุ์ไทย (TSRM)'
        : slip.meetings?.meeting_name || 'การประชุมวิชาการ สมาคมเวชศาสตร์การเจริญพันธุ์ไทย (TSRM)',
      ticketCode: slip.ticket_code || slip.slip_id,
      amount: Number(slip.amount) || null,
      reason: action === 'reject' ? reason : undefined,
    };
    after(async () => {
      const billMail = await trySendBillResultEmail({
        slipId: slip.slip_id,
        result: action === 'approve' ? 'payment_approved' : 'payment_rejected',
        to: recipientEmail,
        recipientName,
        reason: action === 'reject' ? reason : undefined,
      });
      if (billMail) return;
      const send = action === 'approve' ? sendPaymentApprovedEmail : sendPaymentRejectedEmail;
      await send(mailParams).catch((mailErr) =>
        console.error(`[Payment Review] Failed to send payment ${action} email to ${mailParams.to}:`, mailErr)
      );
    });
  } else {
    console.warn(`[Payment Review] Could not find recipient email for slip ${slip.slip_id}`);
  }

  return NextResponse.json({
    success: true,
    data: {
      status: 'approved',
      paymentReview: action === 'approve' ? 'approved' : 'rejected',
      message:
        action === 'approve'
          ? 'อนุมัติการชำระเงินเรียบร้อยแล้ว'
          : 'ไม่อนุมัติสลิป รายการกลับเป็นรอชำระเงิน และแจ้งให้แนบสลิปใหม่แล้ว',
    },
  });
}

async function approveAddOnSlip(slip: any, reviewer: string) {
  let merged: Awaited<ReturnType<typeof mergeAddOnSlip>>;
  try {
    merged = await mergeAddOnSlip(slip.slip_id, reviewer);
  } catch (err) {
    if (err instanceof AddOnMergeError) {
      return NextResponse.json({ success: false, error: err.message }, { status: 400 });
    }
    throw err;
  }

  const { original, newActivities } = merged;

  // ส่งอีเมลยืนยันการลงทะเบียนฉบับปรับปรุง (รวมกิจกรรมทั้งหมด) หลังตอบกลับแอดมินแล้ว
  after(async () => {
    try {
      const member = original.member_no
        ? await prisma.member.findUnique({ where: { member_no: original.member_no } })
        : null;
      const payload = parseSlipPayload(original.selected_activities) || {};
      const recipientEmail = (member?.email || original.guest_email || payload.email || '').trim();
      if (!recipientEmail) {
        console.warn(`⚠️ [ADD-ON APPROVAL] No recipient email for slip ${original.slip_id}`);
        return;
      }

      // แจ้งผลด้วยบิลเดิมที่รวมยอดแล้ว พร้อมบิลรวมปัจจุบัน
      const billMail = await trySendBillResultEmail({
        slipId: original.slip_id,
        result: 'add_on_approved',
        to: recipientEmail,
        recipientName: member?.fullNameTh || original.guest_name || payload.nameTh,
      });
      if (billMail) return;

      const meeting = await prisma.meetings.findUnique({ where: { meeting_id: original.meeting_id } });
      let meetingDateStr: string | undefined;
      if (meeting?.start_date && meeting?.end_date) {
        const start = new Date(meeting.start_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
        const end = new Date(meeting.end_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
        meetingDateStr = start === end ? start : `${start} - ${end}`;
      } else if (meeting?.meeting_date) {
        meetingDateStr = new Date(meeting.meeting_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });
      }

      await sendRegistrationApprovedEmail({
        to: recipientEmail,
        recipientName: member?.fullNameTh || original.guest_name || payload.nameTh || 'ผู้ลงทะเบียน',
        nameEn: member?.fullNameEn || payload.nameEn || undefined,
        memberNo: original.member_no || undefined,
        position: member?.position || payload.position || undefined,
        workplace: payload.workplace || member?.workplace || original.guest_workplace || undefined,
        email: recipientEmail,
        phone: member?.mobile || original.guest_phone || payload.phone || undefined,
        attendanceType: payload.attendanceType || undefined,
        meetingName: meeting?.meeting_name || 'งานประชุมวิชาการ TSRM 2026',
        meetingDate: meetingDateStr,
        ticketCode: original.ticket_code || '',
        amountPaid: original.amount,
        isMember: original.is_member,
        selectedActivities: original.selected_activities,
      });
    } catch (mailErr) {
      console.error('❌ [ADD-ON APPROVAL EMAIL ERROR]:', mailErr);
    }
  });

  return NextResponse.json({
    success: true,
    data: {
      status: 'approved',
      isAddOnMerged: true,
      originalSlipId: original.slip_id,
      message: `อนุมัติและรวมกิจกรรมเพิ่มเติม ${newActivities.length} รายการเข้ากับรายการลงทะเบียนเดิม (${original.ticket_code || original.slip_id}) เรียบร้อยแล้ว`,
    },
  });
}
