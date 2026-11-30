'use client';

import { registrationStatusLabel } from '@/lib/registrationStatus';
import { setMembershipSignupDraftIssue } from '@/lib/membershipSignupDraft';
import React, { useState } from 'react';
import { PaymentView, type GroupAttendeeCategory } from '@/components/views/PaymentView';
import { SlipUploadModal } from '@/components/SlipUploadModal';
import { RegistrationSuccessModal } from '@/components/RegistrationSuccessModal';
import { ToastNotification } from '@/components/ToastNotification';
import { useLanguage } from '@/context/LanguageContext';
import { formatLabel } from '@/lib/services/attendanceFormatService';
import { sanitizeReceiptRequest } from '@/lib/receiptRequest';
import { usePublicSettings } from '@/lib/usePublicSettings';
import {
  applyCouponToAttendee,
  createCouponPool,
  effectiveProgramFormat,
  isMainProgram,
  programPrice,
  resolveAttendanceType,
} from '@/lib/registrationRules';

export type RegistrationPaymentData = {
  isGroup?: boolean;
  companyName?: string;
  groupContact?: {
    coordinatorName: string;
    coordinatorEmail: string;
    coordinatorPhone: string;
    coordinatorTaxId?: string;
  };
  attendees?: any[];
  category?: string;
  meetingId?: string;
  meetingName?: string;
  meetingDate?: string;
  meetingLocation?: string;
  pricingTiers?: any;
  basePrice?: number;
  selectedProgramIds?: string[];
  selectedActivities?: Array<{
    id: string;
    name: string;
    type?: string;
    format?: 'onsite' | 'online' | 'both';
    date?: string;
    memberPrice?: number;
    nonMemberPrice?: number;
    price?: number;
  }>;
  activities?: Array<{
    id: string;
    name: string;
    type?: string;
    format?: 'onsite' | 'online' | 'both';
    date?: string;
    memberPrice?: number;
    nonMemberPrice?: number;
  }>;
  attendanceType?: 'onsite' | 'online';
  memberNo?: string;
  isMember?: boolean;
  isExpiredMember?: boolean;
  memberStatus?: string;
  expireDate?: string | null;
  nameTh?: string;
  nameEn?: string;
  email?: string;
  phone?: string;
  mobile?: string;
  workplace?: string;
  position?: string;
  positionCode?: string;
  couponData?: {
    code: string;
    companyName: string;
    discountType: string;
    discountValue: number;
    isFullFree: boolean;
    discountAmount: number;
  };
  registeredAt?: string;
  /** ลงทะเบียนกิจกรรมเพิ่มเติม: รายการเดิมที่อนุมัติแล้วซึ่งจะรวมเข้าด้วยเมื่ออนุมัติ */
  addOnToSlipId?: string;
  addOnTicketCode?: string | null;
  registeredActivities?: Array<{ id: string; name: string; type?: string }>;
};

export type AdminPaymentStatus = 'paid' | 'pending';
/** ผลลัพธ์ที่แอดมินบันทึก: ชำระแล้ว (อนุมัติแล้ว), รอชำระ, ไม่มียอดชำระ, หรือบันทึกแล้วแต่อนุมัติไม่สำเร็จ */
export type AdminSubmittedStatus = AdminPaymentStatus | 'free' | 'approve_failed';

interface PaymentFlowProps {
  paymentType: 'registration' | 'membership';
  regData: RegistrationPaymentData | null;
  membershipRegData: any;
  /** แอดมินทำรายการแทน: เลือกสถานะการชำระเงินเอง (ชำระแล้ว / รอชำระ) และไม่บังคับแนบสลิป */
  adminMode?: boolean;
  onNavigateBack: () => void;
  /** เรียกหลังบันทึกสำเร็จ (ก่อนแสดงหน้าต่างสำเร็จ) */
  onSubmitted?: (info: { isPayLater: boolean; adminStatus?: AdminSubmittedStatus }) => void;
  onSuccessClose: () => void;
  onMissingMembershipData?: () => void;
}

/**
 * ขั้นตอนชำระเงิน (คำนวณยอด + แนบสลิป + ส่งข้อมูล) ใช้ร่วมกันระหว่างหน้า /payment และแอดมิน
 */
export function PaymentFlow({
  paymentType,
  regData,
  membershipRegData,
  adminMode = false,
  onNavigateBack,
  onSubmitted,
  onSuccessClose,
  onMissingMembershipData,
}: PaymentFlowProps) {
  const { t, lang } = useLanguage();
  const [copiedBank, setCopiedBank] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);
  const [uploadedSlipData, setUploadedSlipData] = useState<{ fileName: string; fileUrl: string } | null>(null);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // บัญชีรับเงินและค่าสมัครสมาชิกจากหน้าตั้งค่าแอดมิน (ค่าเริ่มต้นชุดกลางระหว่างโหลด)
  const systemSettings = usePublicSettings();

  // Dynamic Pricing Calculation (Main Program uses Participant pricing + Workshops + Coupon deduction)
  const calculationResult = React.useMemo(() => {
    if (paymentType !== 'registration' || !regData) {
      if (membershipRegData?.isGroup) {
        const applicants = membershipRegData.applicants || [];
        const feePerPerson = systemSettings.annual_membership_fee;
        const total = applicants.length * feePerPerson;
        const groupList = applicants.map((app: any) => ({
          name: app.full_name_th || app.full_name_en || 'ผู้สมัคร',
          email: app.email,
          position: app.position || app.job_category,
          workplace: app.workplace || membershipRegData.companyName,
          price: feePerPerson,
          isMember: false,
          details: `ค่าสมัครสมาชิก (${app.email || ''})`,
        }));
        return {
          originalAmount: total,
          totalAmount: total,
          discountAmount: 0,
          isCouponSponsored: false,
          items: [] as Array<{
            id: string;
            name: string;
            type: string;
            format?: string;
            date?: string;
            price: number;
            rateBadgeTh: string;
            rateBadgeEn: string;
          }>,
          isMemberUser: false,
          attendType: 'onsite' as const,
          groupSummary: groupList,
        };
      }

      return {
        originalAmount: systemSettings.annual_membership_fee,
        totalAmount: systemSettings.annual_membership_fee,
        discountAmount: 0,
        isCouponSponsored: false,
        items: [] as Array<{
          id: string;
          name: string;
          type: string;
          format?: string;
          date?: string;
          price: number;
          rateBadgeTh: string;
          rateBadgeEn: string;
        }>,
        isMemberUser: true,
        attendType: 'onsite' as const,
        groupSummary: [] as Array<{
          name: string;
          email?: string;
          position?: string;
          workplace?: string;
          price: number;
          isMember?: boolean;
          details?: string;
        }>,
      };
    }

    // Check if Corporate / Group Conference Registration
    if (regData.isGroup && (regData as any).attendees) {
      const attendees = (regData as any).attendees as any[];
      const meetingPricing = { pricingTiers: regData.pricingTiers, basePrice: regData.basePrice };
      const allActivities = regData.selectedActivities || regData.activities || [];
      const couponData = regData.couponData as any;

      // โควตาคูปอง (สิทธิ์ฟรีที่เหลือ / ยอดส่วนลดรวม) ใช้กฎกลางชุดเดียวกับเซิร์ฟเวอร์
      const couponPool = createCouponPool(
        couponData ? (couponData.isFullFree ? 'free' : couponData.discountType) : null,
        {
          freeSeats: couponData?.remainingSeats ?? couponData?.remainingUses ?? couponData?.totalSeats ?? null,
          fixedValue: couponData?.discountValue,
        }
      );

      const groupList = attendees.map((att: any) => {
        const isMem = Boolean(att.isMember) && !att.isExpiredMember && Boolean(att.memberNo?.trim());

        // Determine attendee's selected activities
        let rawAttendeeActivities: any[] = [];
        if (att.selectedActivities && Array.isArray(att.selectedActivities) && att.selectedActivities.length > 0) {
          rawAttendeeActivities = att.selectedActivities;
        } else {
          const selProgs = att.selectedPrograms || att.selectedProgramIds || [];
          if (selProgs.length > 0 && allActivities.length > 0) {
            rawAttendeeActivities = allActivities.filter((a: any) => selProgs.includes(a.id));
          } else {
            rawAttendeeActivities = [{ id: 'main', type: 'main', name: regData.meetingName || 'Main Program' }];
          }
        }

        const attType = resolveAttendanceType(att.attendanceType, rawAttendeeActivities, isMem);
        const pricedActs = rawAttendeeActivities.map((act: any) => {
          const format = effectiveProgramFormat(act, attType);
          return { act, format, price: programPrice(act, meetingPricing, isMem, format) };
        });
        const attendeeOriginalTotal = pricedActs.reduce((sum, a) => sum + a.price, 0);
        const coupon = applyCouponToAttendee(
          couponPool,
          pricedActs.map((a) => ({ main: isMainProgram(a.act), price: a.price })),
          { isActiveMember: isMem, isAddOn: Boolean(att.isAddOn) }
        );
        const attendeeDiscount = coupon.discount;
        const itemizedActs = pricedActs.map(({ act, format, price }, i) => ({
          id: act.id,
          name: act.name,
          type: act.type || 'main',
          format,
          originalPrice: price,
          discount: coupon.itemDiscounts[i],
          netPrice: price - coupon.itemDiscounts[i],
          isDiscounted: coupon.itemDiscounts[i] > 0,
        }));

        // ข้อความแจ้งผลคูปองของผู้ลงทะเบียนคนนี้
        const addOnUsesCoupon = Boolean(att.isAddOn) && coupon.result !== 'add_on_only';
        let discountNotice: string | undefined = undefined;
        if (coupon.result === 'add_on_only') {
          // ลงทะเบียนเพิ่มเติมเฉพาะเวิร์กช็อป: ไม่ใช้สิทธิ์คูปอง และไม่ตัดโควต้าฟรีของบริษัท
          discountNotice = lang === 'th'
            ? `➕ ลงทะเบียนเพิ่มเติม${att.addOnOriginalTicketCode ? ` สำหรับรายการ ${att.addOnOriginalTicketCode}` : ''} คิดเฉพาะกิจกรรมที่เพิ่ม`
            : `➕ Add-on${att.addOnOriginalTicketCode ? ` for ${att.addOnOriginalTicketCode}` : ''}: added activities only`;
        } else if (!isMem) {
          // ผู้ที่ไม่ใช่สมาชิก/สมาชิกสถานะไม่ปกติ: คิดราคาบุคคลทั่วไป ไม่ได้รับสิทธิ์คูปอง และไม่ตัดโควต้าของบริษัท
          const couponTh = couponData ? ' ไม่ได้รับสิทธิ์คูปองบริษัท' : '';
          const couponEn = couponData ? ', not eligible for the company coupon' : '';
          if (att.isExpiredMember) {
            discountNotice = lang === 'th'
              ? `⚠️ สมาชิกสถานะไม่ปกติ คิดราคาบุคคลทั่วไป${couponTh}`
              : `⚠️ Inactive membership: non-member rate${couponEn}`;
          } else if (couponData) {
            discountNotice = lang === 'th'
              ? `⚠️ ไม่ใช่สมาชิก คิดราคาบุคคลทั่วไป${couponTh}`
              : `⚠️ Non-member rate${couponEn}`;
          }
        } else if (coupon.result === 'free') {
          const hasNonMain = pricedActs.some((a) => !isMainProgram(a.act));
          discountNotice = lang === 'th'
            ? (hasNonMain
                ? '✅ ได้รับสิทธิ์ฟรีค่าลงทะเบียนการประชุมหลักจากคูปองบริษัท ชำระเฉพาะเวิร์กช็อปเพิ่มเติม'
                : '✅ ได้รับสิทธิ์เข้าร่วมการประชุมหลักฟรีจากคูปองบริษัท')
            : (hasNonMain
                ? '✅ Free Main Program Pass Granted (Workshops billed separately)'
                : '✅ Free Main Program Pass Granted');
        } else if (coupon.result === 'fixed') {
          discountNotice = lang === 'th'
            ? `✅ ได้รับส่วนลดจากคูปอง: -${attendeeDiscount.toLocaleString()} บาท`
            : `✅ Coupon Discount: -${attendeeDiscount.toLocaleString()} THB`;
        } else if (coupon.result === 'quota_exceeded') {
          discountNotice = lang === 'th'
            ? '⚠️ เกินจำนวนสิทธิ์ของคูปอง คิดราคาสมาชิกตามปกติ'
            : '⚠️ Coupon uses exceeded: member rate';
        }
        if (addOnUsesCoupon) {
          const addOnLabel = lang === 'th'
            ? `➕ ลงทะเบียนเพิ่มเติม${att.addOnOriginalTicketCode ? ` สำหรับรายการ ${att.addOnOriginalTicketCode}` : ''}`
            : `➕ Add-on${att.addOnOriginalTicketCode ? ` for ${att.addOnOriginalTicketCode}` : ''}`;
          discountNotice = discountNotice ? `${addOnLabel} ${discountNotice}` : addOnLabel;
        }

        const attendeeNetPrice = Math.max(0, attendeeOriginalTotal - attendeeDiscount);
        // ประเภทสำหรับสรุปยอดในหน้าชำระเงิน
        const category: GroupAttendeeCategory = att.isAddOn && attendeeDiscount <= 0
          ? 'addOn'
          : !isMem
            ? (att.isExpiredMember ? 'expired' : 'nonMember')
            : (attendeeDiscount > 0 ? 'couponMember' : 'member');

        return {
          name: att.nameTh || att.nameEn || 'ผู้ลงทะเบียน',
          email: att.email,
          position: att.position,
          workplace: att.workplace || (regData as any).companyName,
          memberNo: att.memberNo,
          price: attendeeNetPrice,
          originalTotal: attendeeOriginalTotal,
          discountTotal: attendeeDiscount,
          discountAppliedNotice: discountNotice,
          isMember: isMem,
          isExpiredMember: Boolean(att.isExpiredMember),
          category,
          attendanceType: attType,
          activities: itemizedActs,
          details: `${attType === 'online' ? '💻' : '🏢'} ${formatLabel(attType, lang)}${itemizedActs.length > 1 ? (lang === 'th' ? ` · ${itemizedActs.length} รายการ` : ` · ${itemizedActs.length} items`) : ''}`,
        };
      });

      const groupOriginalTotal = groupList.reduce((sum, g) => sum + (g.originalTotal || g.price), 0);
      const groupDiscountTotal = groupList.reduce((sum, g) => sum + (g.discountTotal || 0), 0);
      const groupNetTotal = Math.max(0, groupOriginalTotal - groupDiscountTotal);
      const isCouponSponsored = groupNetTotal === 0 && groupDiscountTotal > 0;

      return {
        originalAmount: groupOriginalTotal,
        totalAmount: groupNetTotal,
        discountAmount: groupDiscountTotal,
        isCouponSponsored,
        items: [] as any[],
        isMemberUser: false,
        attendType: 'onsite' as const,
        groupSummary: groupList,
      };
    }

    // A member is only granted member rate if active (not expired) and isMember is true
    const isMemberUser = Boolean(regData.isMember) && !regData.isExpiredMember && Boolean(regData.memberNo?.trim());
    const meetingPricing = { pricingTiers: regData.pricingTiers, basePrice: regData.basePrice };

    // Get list of activity items to evaluate
    const allActivities = (regData.selectedActivities && regData.selectedActivities.length > 0)
      ? regData.selectedActivities
      : (regData.activities && regData.activities.length > 0)
        ? regData.activities
        : [
            { id: 'main', type: 'main', name: regData.meetingName || 'Main Program' }
          ];

    const selectedIds = regData.selectedProgramIds || allActivities.map(a => a.id);
    const activitiesToCalculate = allActivities.filter(a => selectedIds.includes(a.id));

    // รูปแบบและราคาใช้กฎกลาง (ออนไลน์ได้เฉพาะสมาชิกสถานะปกติ หลักสูตรที่เปิดแบบเดียวใช้รูปแบบของตัวเอง)
    const attendType = resolveAttendanceType(regData.attendanceType, activitiesToCalculate, isMemberUser);
    const rateLabel = isMemberUser ? 'ราคาสมาชิก' : 'ราคาบุคคลทั่วไป';
    const rateLabelEn = isMemberUser ? 'Member Rate' : 'Non-Member Rate';

    const calculatedItems = activitiesToCalculate.map((act) => {
      const resolvedFormat = effectiveProgramFormat(act, attendType);
      const price = programPrice(act, meetingPricing, isMemberUser, resolvedFormat);
      const kindEn = isMainProgram(act) ? (resolvedFormat === 'online' ? 'Online' : 'Onsite') : 'Workshop';
      return {
        id: act.id,
        name: act.name,
        type: act.type || 'main',
        format: resolvedFormat,
        date: act.date,
        originalPrice: price,
        discount: 0,
        netPrice: price,
        price,
        rateBadgeTh: rateLabel,
        rateBadgeEn: `${kindEn} (${rateLabelEn})`,
      };
    });

    const originalAmount = calculatedItems.reduce((sum, item) => sum + item.originalPrice, 0);

    // ลงทะเบียนรายบุคคลไม่มีระบบคูปอง (คูปองใช้ได้เฉพาะการลงทะเบียนแบบกลุ่มสำหรับบริษัท)
    const discountAmount = 0;
    const isCouponSponsored = false;

    const totalAmount = Math.max(0, originalAmount - discountAmount);

    return {
      originalAmount,
      totalAmount,
      discountAmount,
      isCouponSponsored,
      items: calculatedItems,
      isMemberUser,
      attendType,
      groupSummary: [] as Array<{
        name: string;
        email?: string;
        position?: string;
        workplace?: string;
        price: number;
        isMember?: boolean;
        details?: string;
      }>,
    };
  }, [paymentType, regData, membershipRegData, systemSettings]);

  const bankAccountNumber = systemSettings.bank_account_no;

  const triggerNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3500);
  };

  const handleCopyBank = () => {
    navigator.clipboard.writeText(bankAccountNumber);
    setCopiedBank(true);
    triggerNotification(t.payment.copyToast);
    setTimeout(() => setCopiedBank(false), 2500);
  };

  const handleSlipUploadSuccess = (slipData: { fileName: string; fileUrl: string }) => {
    setUploadedSlipData(slipData);
    triggerNotification(t.payment.uploadSuccessToast);
  };

  const handleRemoveSlip = () => {
    setUploadedSlipData(null);
  };

  const [isPayLaterSubmitted, setIsPayLaterSubmitted] = useState(false);
  // แอดมิน: สถานะการชำระเงินที่เลือกเอง (ไม่ขึ้นกับการแนบสลิป)
  const [adminPaymentStatus, setAdminPaymentStatus] = useState<AdminPaymentStatus | null>(null);
  const [adminSubmittedStatus, setAdminSubmittedStatus] = useState<AdminSubmittedStatus | null>(null);

  // แอดมินเลือก "ชำระแล้ว" -> อนุมัติรายการทันทีด้วยขั้นตอนเดียวกับเมนูตรวจสอบการชำระเงิน
  const approveSlipAsAdmin = async (slipId: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/admin/slips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slipId, action: 'approve' }),
      });
      const json = await res.json();
      return Boolean(res.ok && json.success);
    } catch (err) {
      console.error('Admin auto-approve failed:', err);
      return false;
    }
  };

  const finishAdminSubmission = async (slipId: string | undefined, isFreeOrSponsored: boolean): Promise<AdminSubmittedStatus> => {
    if (isFreeOrSponsored) return 'free';
    if (adminPaymentStatus !== 'paid') return 'pending';
    if (!slipId) return 'approve_failed';
    return (await approveSlipAsAdmin(slipId)) ? 'paid' : 'approve_failed';
  };

  const handleConfirmPayment = async (isPayLaterInput: boolean = false) => {
    const isFreeOrSponsored = calculationResult.isCouponSponsored || calculationResult.totalAmount === 0;

    if (adminMode && !isFreeOrSponsored && !adminPaymentStatus) {
      triggerNotification('กรุณาเลือกสถานะการชำระเงินก่อนบันทึก');
      return;
    }

    // แอดมิน: "รอชำระ" และยังไม่มีสลิป = บันทึกแบบชำระภายหลัง / "ชำระแล้ว" ไม่ต้องมีสลิปก็ได้
    const isPayLater = adminMode
      ? !isFreeOrSponsored && adminPaymentStatus === 'pending' && !uploadedSlipData
      : isPayLaterInput;
    const slipFileUrl =
      uploadedSlipData?.fileUrl ||
      (adminMode && adminPaymentStatus === 'paid'
        ? (paymentType === 'registration' ? 'GROUP_REGISTRATION' : 'GROUP_MEMBERSHIP')
        : undefined);
    let createdSlipId: string | undefined;

    if (!adminMode && !isPayLater && !isFreeOrSponsored && !uploadedSlipData) {
      triggerNotification(t.payment.noSlipWarning);
      setUploadModalOpen(true);
      return;
    }

    setIsPayLaterSubmitted(Boolean(isPayLater));

    if (paymentType === 'registration') {
      const meetingId = regData?.meetingId;
      if (!meetingId) {
        triggerNotification(lang === 'th' ? 'ไม่พบรหัสการประชุม กรุณาลองลงทะเบียนใหม่อีกครั้ง' : 'Meeting ID not found. Please register again.');
        return;
      }

      setSubmitting(true);
      try {
        if ((regData as any)?.isGroup) {
          // Group Conference Registration Submission
          const enrichedAttendees = ((regData as any).attendees || []).map((att: any, idx: number) => {
            const summaryItem = calculationResult.groupSummary?.[idx];
            // ใช้รูปแบบที่ผ่านการตรวจสิทธิ์แล้ว (ออนไลน์เฉพาะสมาชิกสถานะปกติ) ไม่ใช่ค่าที่เลือกไว้เดิม
            const attType: 'onsite' | 'online' = (summaryItem as any)?.attendanceType || att.attendanceType || 'onsite';
            return {
              ...att,
              attendanceType: attType,
              selectedActivities: Array.isArray(att.selectedActivities)
                ? att.selectedActivities.map((a: any) =>
                    isMainProgram(a) && a.format === 'online' && attType !== 'online'
                      ? { ...a, format: attType }
                      : a
                  )
                : att.selectedActivities,
              originalTotal: summaryItem?.originalTotal || att.originalTotal || att.subtotal || att.price || 0,
              subtotal: summaryItem?.originalTotal || att.subtotal || att.price || 0,
              price: summaryItem?.price !== undefined ? summaryItem.price : att.price,
              discountTotal: summaryItem?.discountTotal || att.discountTotal || 0,
              discountAppliedNotice: summaryItem?.discountAppliedNotice || att.discountAppliedNotice || undefined,
            };
          });

          const sponsorToken: string | undefined = (regData as any)?.sponsorSession?.sessionToken;
          const res = await fetch(`/api/meetings/${meetingId}/register`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              // ยืนยันสิทธิ์บริษัทที่ลงทะเบียนในนาม
              ...(sponsorToken ? { 'x-session-token': sponsorToken } : {}),
            },
            body: JSON.stringify({
              isGroup: true,
              isPayLater: Boolean(isPayLater),
              companyName: (regData as any).companyName || regData?.couponData?.companyName,
              groupContact: (regData as any).groupContact || ((regData as any)?.sponsorSession ? {
                coordinatorEmail: (regData as any)?.sponsorSession?.contactEmail,
                coordinatorName: (regData as any)?.sponsorSession?.contactName || (regData as any)?.sponsorSession?.sponsorName,
                coordinatorPhone: '',
              } : undefined),
              attendees: enrichedAttendees,
              receiptRequest: sanitizeReceiptRequest((regData as any)?.receiptRequest),
              amount: calculationResult.totalAmount,
              originalAmount: calculationResult.originalAmount,
              discountAmount: calculationResult.discountAmount,
              couponCode: regData?.couponData?.code || undefined,
              couponData: regData?.couponData || undefined,
              sponsorId: (regData as any)?.sponsorSession?.sponsorId || (regData?.couponData as any)?.sponsorId || undefined,
              // ฟอร์มเฉพาะ: เซิร์ฟเวอร์ตรวจสิทธิ์จาก token ของฟอร์ม และคำนวณราคาใหม่จากรายการของฟอร์ม
              specialFormId: (regData as any)?.specialForm?.id || undefined,
              specialFormToken: (regData as any)?.specialForm?.token || undefined,
              bank: isFreeOrSponsored
                ? `สิทธิ์สปอนเซอร์: ${regData?.couponData?.companyName || (regData as any).companyName || 'Corporate Pass'}`
                : (isPayLater ? 'ชำระเงินภายหลัง' : systemSettings.bank_name),
              slipUrl: isPayLater
                ? 'PAY_LATER'
                : (isFreeOrSponsored
                    ? `SPONSORED:${regData?.couponData?.companyName || (regData as any).companyName || 'COUPON'}`
                    : slipFileUrl),
            }),
          });

          const data = await res.json();
          if (!res.ok || !data.success) {
            throw new Error(data.error || 'Failed to submit group conference registration');
          }
          createdSlipId = data.data?.slipId;
        } else {
          // Individual Conference Registration Submission
          const isMember = calculationResult.isMemberUser;
          const itemsList = calculationResult.items.map(item => ({
            id: item.id,
            name: item.name,
            type: item.type,
            price: item.price,
            date: item.date,
          }));

          const selectedActivitiesPayload = {
            activities: itemsList,
            type: 'conference_individual_registration',
            nameTh: regData?.nameTh,
            nameEn: regData?.nameEn,
            email: regData?.email,
            phone: regData?.phone || regData?.mobile,
            workplace: regData?.workplace,
            position: regData?.position,
            positionCode: regData?.positionCode,
            // เลข ว. ของตำแหน่ง RM / Fellow RM (บันทึกลงทะเบียนสมาชิกเมื่อยังว่าง)
            scientistNo: (regData as any)?.scientistNo,
            memberNo: regData?.memberNo,
            attendanceType: calculationResult.attendType,
            receiptRequest: sanitizeReceiptRequest((regData as any)?.receiptRequest),
            attendees: [
              {
                nameTh: regData?.nameTh,
                nameEn: regData?.nameEn,
                email: regData?.email,
                phone: regData?.phone || regData?.mobile,
                workplace: regData?.workplace,
                position: regData?.position,
                positionCode: regData?.positionCode,
                scientistNo: (regData as any)?.scientistNo,
                memberNo: regData?.memberNo,
                attendanceType: calculationResult.attendType,
              }
            ]
          };

          const res = await fetch(`/api/meetings/${meetingId}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              isMember: isMember,
              memberNo: isMember ? regData?.memberNo : undefined,
              guestName: !isMember ? (regData?.nameTh || regData?.nameEn || 'Guest Attendee') : undefined,
              guestNameEn: !isMember ? regData?.nameEn : undefined,
              guestEmail: !isMember ? (regData?.email || 'guest@tsrm.org') : undefined,
              guestPhone: !isMember ? (regData?.phone || regData?.mobile || undefined) : undefined,
              guestWorkplace: !isMember ? (regData?.workplace || null) : undefined,
              guestPosition: !isMember ? (regData?.position || null) : undefined,
              amount: calculationResult.totalAmount,
              originalAmount: calculationResult.originalAmount,
              bank: isPayLater
                ? 'ชำระเงินภายหลัง'
                : (isFreeOrSponsored ? `สิทธิ์สปอนเซอร์: ${regData?.couponData?.companyName || 'Corporate Pass'}` : systemSettings.bank_name),
              slipUrl: isPayLater
                ? 'PAY_LATER'
                : (isFreeOrSponsored ? `SPONSORED:${regData?.couponData?.companyName || 'COUPON'}` : slipFileUrl),
              selectedActivities: selectedActivitiesPayload,
              addOnToSlipId: regData?.addOnToSlipId || undefined,
            }),
          });

          const data = await res.json();
          if (!res.ok || !data.success) {
            throw new Error(data.error || 'Failed to submit conference registration');
          }
          createdSlipId = data.data?.slipId;
        }

        const adminStatus = adminMode ? await finishAdminSubmission(createdSlipId, isFreeOrSponsored) : undefined;
        if (adminStatus) setAdminSubmittedStatus(adminStatus);
        onSubmitted?.({ isPayLater: Boolean(isPayLater), adminStatus });
        setShowSuccessModal(true);
      } catch (err: any) {
        console.error('Registration submission error:', err);
        triggerNotification(err.message || (lang === 'th' ? 'เกิดข้อผิดพลาดในการบันทึกข้อมูลการลงทะเบียน' : 'Failed to submit registration. Please try again.'));
      } finally {
        setSubmitting(false);
      }
    } else {
      // Membership payment with Slip Upload (Wait for Admin Approval before DB insert)
      if (!membershipRegData) {
        triggerNotification(lang === 'th' ? 'ไม่พบข้อมูลการสมัครสมาชิก กรุณากรอกใบสมัครใหม่อีกครั้ง' : 'Registration data not found. Please fill out the form again.');
        onMissingMembershipData?.();
        return;
      }

      setSubmitting(true);
      try {
        const isGroupMembership = Boolean(membershipRegData.isGroup);
        const res = await fetch('/api/members/register-slip', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(isGroupMembership && membershipRegData.sponsorSession?.sessionToken ? { 'x-session-token': membershipRegData.sponsorSession.sessionToken } : {}),
          },
          body: JSON.stringify({
            isGroup: isGroupMembership,
            sponsorId: isGroupMembership ? membershipRegData.sponsorId : undefined,
            isPayLater: Boolean(isPayLater),
            companyName: membershipRegData.companyName,
            groupContact: membershipRegData.groupContact,
            applicants: membershipRegData.applicants,
            memberPayload: isGroupMembership ? undefined : membershipRegData,
            receiptRequest: sanitizeReceiptRequest(membershipRegData.receiptRequest),
            amount: calculationResult.totalAmount,
            bank: isPayLater ? 'ชำระเงินภายหลัง' : systemSettings.bank_name,
            slipUrl: isPayLater ? 'PAY_LATER' : (slipFileUrl || ''),
          }),
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          const failMessage = data.error || (lang === 'th' ? 'ไม่สามารถส่งใบสมัครได้ กรุณาลองใหม่อีกครั้ง' : 'Failed to submit application.');
          // เก็บปัญหาไว้ในร่างใบสมัคร เมื่อกดย้อนกลับจะพาไปแก้ผู้สมัครคนที่ไม่ผ่าน โดยข้อมูลที่กรอกไว้ยังอยู่
          setMembershipSignupDraftIssue({
            applicantIndex: typeof data.applicantIndex === 'number' ? data.applicantIndex : null,
            message: failMessage,
          });
          throw new Error(
            lang === 'th'
              ? `${failMessage} กรุณากดย้อนกลับเพื่อแก้ไขข้อมูล`
              : `${failMessage} Please go back to correct the details.`
          );
        }
        createdSlipId = data.data?.slipId;

        const adminStatus = adminMode ? await finishAdminSubmission(createdSlipId, false) : undefined;
        if (adminStatus) setAdminSubmittedStatus(adminStatus);
        onSubmitted?.({ isPayLater: Boolean(isPayLater), adminStatus });
        setShowSuccessModal(true);
      } catch (err: any) {
        console.error('Membership submission error:', err);
        triggerNotification(err.message || (lang === 'th' ? 'เกิดข้อผิดพลาดในการส่งใบสมัคร' : 'Submission failed. Please try again.'));
      } finally {
        setSubmitting(false);
      }
    }
  };

  const handleCloseSuccessModal = () => {
    setShowSuccessModal(false);
    onSuccessClose();
  };

  const totalAmountValue = paymentType === 'registration'
    ? calculationResult.totalAmount
    : systemSettings.annual_membership_fee;

  const amountDueText = lang === 'th'
    ? `จำนวน ${totalAmountValue.toLocaleString()} บาท`
    : `Amount: ${totalAmountValue.toLocaleString()} THB`;

  const ADMIN_SUCCESS: Record<AdminSubmittedStatus, { title: string; message: string; badge: string }> = {
    paid: {
      title: `บันทึกรายการเรียบร้อย สถานะ${registrationStatusLabel('registered')}`,
      message: 'ระบบอนุมัติรายการให้เรียบร้อยแล้ว',
      badge: `สถานะ: ${registrationStatusLabel('registered')}`,
    },
    pending: {
      title: `บันทึกรายการเรียบร้อย สถานะ${registrationStatusLabel('pending')}`,
      message: 'รายการอยู่ในเมนูตรวจสอบการชำระเงิน อนุมัติได้เมื่อได้รับชำระแล้ว',
      badge: `สถานะ: ${registrationStatusLabel('pending')}`,
    },
    free: {
      title: 'บันทึกรายการเรียบร้อย',
      message: 'ไม่มียอดที่ต้องชำระ ระบบอนุมัติรายการให้อัตโนมัติ',
      badge: `สถานะ: ${registrationStatusLabel('registered')}`,
    },
    approve_failed: {
      title: 'บันทึกรายการแล้ว แต่ยังอนุมัติไม่สำเร็จ',
      message: 'กรุณาอนุมัติรายการนี้ที่เมนูตรวจสอบการชำระเงิน',
      badge: `สถานะ: ${registrationStatusLabel('pending')}`,
    },
  };
  const adminSuccess = adminMode && adminSubmittedStatus ? ADMIN_SUCCESS[adminSubmittedStatus] : null;

  const successModalTitle = adminSuccess
    ? adminSuccess.title
    : isPayLaterSubmitted
    ? (lang === 'th' ? 'บันทึกการลงทะเบียนสำหรับบริษัทเรียบร้อยแล้ว' : 'Corporate Registration Submitted')
    : (paymentType === 'registration'
        ? (calculationResult.isCouponSponsored
            ? (lang === 'th' ? 'ลงทะเบียนด้วยสิทธิ์คูปองสปอนเซอร์สำเร็จ' : 'Sponsor Registration Confirmed')
            : (t.successModal as any).paymentSuccessTitle || (lang === 'th' ? 'ลงทะเบียนเข้าร่วมงานประชุมสำเร็จ' : 'Conference Registration Submitted'))
        : (lang === 'th' ? 'ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว' : 'Membership Application & Slip Submitted'));

  const successModalMessage = adminSuccess
    ? adminSuccess.message
    : isPayLaterSubmitted
    ? (lang === 'th'
        ? 'ระบบได้บันทึกข้อมูลเรียบร้อยแล้วในสถานะ "รอชำระเงิน" ท่านสามารถชำระเงินและแจ้งหลักฐานการโอนในภายหลังได้'
        : 'Registration has been recorded with "Pending Payment" status. You may settle the payment and upload proof later.')
    : (paymentType === 'membership'
        ? (lang === 'th'
            ? 'ระบบได้รับข้อมูลการสมัครสมาชิกและหลักฐานของท่านแล้ว เจ้าหน้าที่จะดำเนินการตรวจสอบและแจ้งผลการอนุมัติทางอีเมล'
            : 'Your membership application and proof of payment have been received. Staff will review and notify you via email.')
        : undefined);

  const successStatusBadge = adminSuccess
    ? adminSuccess.badge
    : isPayLaterSubmitted
    ? (lang === 'th' ? 'สถานะ: รอชำระเงิน' : 'Status: Pending Payment')
    : undefined;

  return (
    <>
      <ToastNotification message={notification} />

      <RegistrationSuccessModal
        isOpen={showSuccessModal}
        onClose={handleCloseSuccessModal}
        title={successModalTitle}
        message={successModalMessage}
        statusBadge={successStatusBadge}
        type={paymentType}
        hideEmailInfo={adminMode}
      />

      <PaymentView
        paymentType={paymentType}
        customAmount={calculationResult.totalAmount}
        originalAmount={calculationResult.originalAmount}
        isGroup={Boolean(paymentType === 'registration' ? regData?.isGroup : membershipRegData?.isGroup)}
        companyName={paymentType === 'registration' ? regData?.companyName : membershipRegData?.companyName}
        groupAttendees={calculationResult.groupSummary}
        isMember={paymentType === 'registration' ? calculationResult.isMemberUser : true}
        attendeeName={paymentType === 'registration' ? (regData?.nameTh || regData?.nameEn) : (membershipRegData?.full_name_th || membershipRegData?.full_name_en)}
        attendeePosition={paymentType === 'registration' ? regData?.position : (membershipRegData?.position || membershipRegData?.job_category)}
        attendeeWorkplace={paymentType === 'registration' ? regData?.workplace : membershipRegData?.workplace}
        attendeeMemberNo={paymentType === 'registration' ? regData?.memberNo : undefined}
        isExpiredMember={regData?.isExpiredMember}
        attendanceType={calculationResult.attendType}
        itemizedActivities={calculationResult.items}
        isCouponSponsored={calculationResult.isCouponSponsored}
        sponsorCompanyName={regData?.couponData?.companyName}
        couponCode={regData?.couponData?.code}
        discountAmount={calculationResult.discountAmount}
        submitting={submitting}
        adminPaymentStatus={adminMode ? adminPaymentStatus : undefined}
        onAdminPaymentStatusChange={adminMode ? setAdminPaymentStatus : undefined}
        onNavigateBack={onNavigateBack}
        onOpenUploadModal={() => setUploadModalOpen(true)}
        onCopyBank={handleCopyBank}
        copiedBank={copiedBank}
        bankAccount={bankAccountNumber}
        uploadedSlipData={uploadedSlipData}
        onRemoveSlip={handleRemoveSlip}
        onConfirmPayment={handleConfirmPayment}
        isAddOn={paymentType === 'registration' && Boolean(regData?.addOnToSlipId)}
        addOnTicketCode={regData?.addOnTicketCode}
        registeredActivityNames={(regData?.registeredActivities || []).map((a) => a.name).filter(Boolean)}
      />

      <SlipUploadModal
        isOpen={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        onSuccess={handleSlipUploadSuccess}
        bankAccount={bankAccountNumber}
        bankName={systemSettings.bank_name}
        amountDueText={amountDueText}
      />
    </>
  );
}
