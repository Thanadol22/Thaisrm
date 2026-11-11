/**
 * สถานะการเงินและประเภทรายได้ของบิล (payment_slips) — กฎกลางชุดเดียวของทั้งระบบ
 * ใช้กับสมุดรายได้ รายงานรายได้ ยอดรวมรายบริษัท พอร์ทัลบริษัท อีเมลประวัติ และไฟล์ส่งออก
 * แก้เกณฑ์ที่นี่ที่เดียว ทุกช่องทางจะแสดงตัวเลขตรงกัน
 *
 * กลุ่มยอดเงิน (bucket):
 * - received    รับเงินแล้ว: อนุมัติและมีสลิปโอนจริง (หรือไม่มีค่าใช้จ่าย)
 * - outstanding ค้างชำระ: ชำระภายหลังที่ยังไม่แนบสลิป (อนุมัติสิทธิ์แล้วหรือยังไม่อนุมัติ)
 * - review      รอตรวจสอบ: ยังไม่อนุมัติ หรือแนบสลิปแล้วรอเจ้าหน้าที่ตรวจยอด
 * - void        ไม่นับเป็นรายได้: ไม่อนุมัติ / ยกเลิก
 * - hidden      ไม่ใช่บิลรายได้: รายการเพิ่มเติมที่รวมเข้ารายการเดิมแล้ว / บันทึกแยกของผู้ดูแลระบบ (ยอดอยู่ในบิลอื่น)
 */
import {
  REGISTRATION_STATUS_BADGE,
  registrationStatusLabel,
  type RegistrationStatusKey,
  type RegistrationStatusKind,
  type RegistrationStatusTone,
} from '@/lib/registrationStatus';
import { isGroupConferenceSlip, isGroupMembershipSlip } from '@/lib/slipKind';
import { PRICING_KIND_LABEL_TH } from '@/lib/attendeePricingReason';

/** slip_url ที่เป็นตัวแทน ไม่ใช่สลิปโอนจริง */
/** ชื่อธนาคารที่แสดงผล รายการเก่าเคยบันทึก "ชำระเงินภายหลัง (Pay Later)" ซึ่งผิดกฎห้ามวงเล็บอังกฤษ */
export function bankDisplayLabel(bank: string | null | undefined): string {
  return (bank || '').replace(/\s*\(Pay Later\)\s*$/i, '').trim();
}

export const NO_SLIP_URLS = new Set(['PAY_LATER', 'pay_later_pending', '/placeholder-slip.png', 'GROUP_REGISTRATION', 'GROUP_MEMBERSHIP']);

/** ข้อมูลบิลที่ใช้จำแนก รองรับทั้งแถวฐานข้อมูล (slip_url) และข้อมูลหน้าแอดมิน (slipUrl) */
export interface BillMoneyInput {
  status: string;
  amount: number | null | undefined;
  slipUrl?: string | null;
  slip_url?: string | null;
  bank?: string | null;
  /** บันทึกแยกของผู้ดูแลระบบ (selected_activities.adminOnly) */
  adminOnly?: boolean;
}

/** ลักษณะสลิปของบิล */
export function slipPaymentFlags(input: { slipUrl?: string | null; slip_url?: string | null; bank?: string | null }) {
  const url = input.slipUrl ?? input.slip_url ?? '';
  const bank = typeof input.bank === 'string' ? input.bank : '';
  return {
    /** มีสลิปโอนจริงแล้ว */
    hasActualSlip: Boolean(url) && !NO_SLIP_URLS.has(url) && !url.startsWith('TEMP_'),
    /** แนบสลิปไว้แล้ว รอเจ้าหน้าที่ตรวจยอด (ดู lib/adminAttachedSlip.ts) */
    hasAttachedSlip: url.startsWith('TEMP_'),
    /** เลือกชำระเงินภายหลัง */
    isPayLater: url === 'PAY_LATER' || url === 'pay_later_pending' || bank.includes('ชำระเงินภายหลัง') || bank.toLowerCase().includes('pay later'),
  };
}

export type RevenueStatus =
  | 'received'           // รับเงินแล้ว
  | 'free'               // ไม่มีค่าใช้จ่าย
  | 'awaiting_payment'   // อนุมัติสิทธิ์แล้ว รอชำระเงิน
  | 'pay_later_pending'  // ชำระภายหลัง รออนุมัติสิทธิ์
  | 'slip_review'        // แนบสลิปแล้ว รอตรวจยอด
  | 'pending'            // รอตรวจสอบ
  | 'rejected'           // ไม่อนุมัติ
  | 'cancelled'          // ยกเลิก
  | 'merged'             // รวมเข้ารายการเดิมแล้ว
  | 'ledger';            // บันทึกแยกของผู้ดูแลระบบ

export type RevenueBucket = 'received' | 'outstanding' | 'review' | 'void' | 'hidden';

export const REVENUE_STATUS: Record<RevenueStatus, { th: string; bucket: RevenueBucket; reg: RegistrationStatusKey | null; tone: RegistrationStatusTone }> = {
  received: { th: 'รับเงินแล้ว', bucket: 'received', reg: 'registered', tone: 'emerald' },
  free: { th: 'ไม่มีค่าใช้จ่าย', bucket: 'received', reg: 'registered', tone: 'emerald' },
  awaiting_payment: { th: 'อนุมัติแล้ว รอชำระเงิน', bucket: 'outstanding', reg: 'registered_awaiting_payment', tone: 'orange' },
  pay_later_pending: { th: 'ชำระภายหลัง รออนุมัติ', bucket: 'outstanding', reg: 'pending_pay_later', tone: 'orange' },
  slip_review: { th: 'แนบสลิปแล้ว รอตรวจยอด', bucket: 'review', reg: 'pending_payment_review', tone: 'sky' },
  pending: { th: 'รอตรวจสอบ', bucket: 'review', reg: 'pending', tone: 'amber' },
  rejected: { th: 'ไม่อนุมัติ', bucket: 'void', reg: 'rejected', tone: 'rose' },
  cancelled: { th: 'ยกเลิกแล้ว', bucket: 'void', reg: 'cancelled', tone: 'slate' },
  merged: { th: 'รวมเข้ารายการเดิมแล้ว', bucket: 'hidden', reg: null, tone: 'slate' },
  ledger: { th: 'บันทึกแยกของผู้ดูแลระบบ', bucket: 'hidden', reg: null, tone: 'slate' },
};

export const REVENUE_BUCKET: Record<RevenueBucket, { th: string; hint: string; tone: RegistrationStatusTone }> = {
  received: { th: 'รับเงินแล้ว', hint: 'อนุมัติและมีสลิปโอนจริงแล้ว', tone: 'emerald' },
  outstanding: { th: 'ค้างชำระ', hint: 'ชำระภายหลัง ยังไม่แนบสลิป', tone: 'orange' },
  review: { th: 'รอตรวจสอบ', hint: 'รออนุมัติ หรือแนบสลิปแล้วรอตรวจยอด', tone: 'amber' },
  void: { th: 'ไม่นับเป็นรายได้', hint: 'ไม่อนุมัติหรือยกเลิกแล้ว', tone: 'slate' },
  hidden: { th: 'ไม่ใช่บิลรายได้', hint: 'ยอดรวมอยู่ในบิลอื่นแล้ว', tone: 'slate' },
};

/** สถานะการเงินของบิล */
export function classifyBill(input: BillMoneyInput): RevenueStatus {
  if (input.adminOnly) return 'ledger';
  if (input.status === 'merged') return 'merged';
  if (input.status === 'cancelled') return 'cancelled';
  if (input.status === 'rejected') return 'rejected';
  const approved = input.status === 'approved';
  if ((Number(input.amount) || 0) === 0) return approved ? 'free' : 'pending';
  const { hasActualSlip, hasAttachedSlip, isPayLater } = slipPaymentFlags(input);
  if (hasActualSlip) return approved ? 'received' : 'slip_review';
  if (hasAttachedSlip) return 'slip_review';
  if (isPayLater) return approved ? 'awaiting_payment' : 'pay_later_pending';
  return approved ? 'received' : 'pending';
}

export const revenueBucketOf = (status: RevenueStatus): RevenueBucket => REVENUE_STATUS[status].bucket;

/** นับเป็นยอดลงทะเบียน (รับแล้ว + ค้างชำระ + รอตรวจ) */
export const countsTowardRevenue = (status: RevenueStatus) => {
  const b = revenueBucketOf(status);
  return b === 'received' || b === 'outstanding' || b === 'review';
};

/** บิลชำระภายหลังที่ยังไม่แนบสลิป (บริษัทต้องแนบสลิป / แจ้งค้างชำระ) */
export const isOutstandingBill = (input: BillMoneyInput) => revenueBucketOf(classifyBill(input)) === 'outstanding';

/** ชื่อสถานะแบบการลงทะเบียน (ข้อความเดียวกับพอร์ทัลบริษัทและอีเมล) */
export function revenueRegistrationLabel(status: RevenueStatus, kind: RegistrationStatusKind = 'registration', lang: 'th' | 'en' = 'th'): string {
  const reg = REVENUE_STATUS[status].reg;
  return reg ? registrationStatusLabel(reg, lang, kind) : REVENUE_STATUS[status].th;
}

export const revenueStatusBadge = (status: RevenueStatus) => REGISTRATION_STATUS_BADGE[REVENUE_STATUS[status].tone];
export const revenueBucketBadge = (bucket: RevenueBucket) => REGISTRATION_STATUS_BADGE[REVENUE_BUCKET[bucket].tone];

/* ─── ประเภทรายได้ ─────────────────────────────────────────────────────── */

export type RevenueCategory = 'registration' | 'group_registration' | 'add_on' | 'membership' | 'group_membership' | 'format_change';

export const REVENUE_CATEGORY: Record<RevenueCategory, { th: string; channel: 'individual' | 'company'; group: 'registration' | 'membership' | 'fee' }> = {
  registration: { th: 'ลงทะเบียนรายบุคคล', channel: 'individual', group: 'registration' },
  group_registration: { th: 'ลงทะเบียนกลุ่มบริษัท', channel: 'company', group: 'registration' },
  add_on: { th: 'ลงทะเบียนเพิ่มเติม', channel: 'individual', group: 'registration' },
  membership: { th: 'สมัครสมาชิก', channel: 'individual', group: 'membership' },
  group_membership: { th: 'สมัครสมาชิกแบบกลุ่ม', channel: 'company', group: 'membership' },
  format_change: { th: 'ค่าเปลี่ยนรูปแบบการเข้าร่วม', channel: 'individual', group: 'fee' },
};

export const REVENUE_CATEGORY_KEYS = Object.keys(REVENUE_CATEGORY) as RevenueCategory[];

/** ประเภทรายได้จากธงของบิล (ข้อมูลหน้าแอดมิน) */
export function revenueCategoryFromFlags(f: {
  isGroupConference?: boolean | null;
  isGroupMembership?: boolean | null;
  isMembershipRegistration?: boolean | null;
  isFormatChange?: boolean | null;
  isAddOn?: boolean | null;
}): RevenueCategory {
  // ค่าเปลี่ยนรูปแบบอาจใช้เลขบัตรกลุ่มเดิม (GRP-) จึงตรวจก่อน
  if (f.isFormatChange) return 'format_change';
  if (f.isGroupMembership) return 'group_membership';
  if (f.isGroupConference) return 'group_registration';
  if (f.isMembershipRegistration) return 'membership';
  if (f.isAddOn) return 'add_on';
  return 'registration';
}

/** ประเภทรายได้จากแถวฐานข้อมูล (ticket_code + selected_activities ที่แปลงแล้ว) */
export function revenueCategoryOf(s: { ticket_code?: string | null; payload: any }): RevenueCategory {
  const p = s.payload && typeof s.payload === 'object' && !Array.isArray(s.payload) ? s.payload : null;
  const kind = { ticket_code: s.ticket_code, payload: p };
  return revenueCategoryFromFlags({
    isGroupMembership: isGroupMembershipSlip(kind) && p?.type !== 'membership_registration',
    isGroupConference: isGroupConferenceSlip(kind),
    isMembershipRegistration: p?.type === 'membership_registration' || Boolean(p?.memberPayload),
    isFormatChange: Boolean(p?.isFormatChange),
    isAddOn: p?.isAddOn === true,
  });
}

/* ─── เหตุผลของราคา (รายคน) ───────────────────────────────────────────── */

export type RevenuePriceKind =
  | 'member'         // ราคาสมาชิก
  | 'non_member'     // ไม่ใช่สมาชิก
  | 'expired'        // สมาชิกสถานะไม่ปกติ
  | 'coupon'         // ใช้คูปองบริษัท
  | 'fellow'         // ราคา fellow
  | 'special'        // ราคาฟอร์มเฉพาะ
  | 'membership'     // ค่าสมัครสมาชิก
  | 'renewal'        // ค่าต่ออายุสมาชิก
  | 'format_change'  // ค่าเปลี่ยนรูปแบบ
  | 'free';          // ไม่มีค่าใช้จ่าย

export const REVENUE_PRICE_KIND: Record<RevenuePriceKind, string> = {
  // เหตุผลราคาของการลงทะเบียนประชุม ใช้ป้ายชุดเดียวกับ lib/attendeePricingReason.ts
  member: PRICING_KIND_LABEL_TH.member,
  non_member: PRICING_KIND_LABEL_TH.non_member,
  expired: PRICING_KIND_LABEL_TH.expired,
  coupon: PRICING_KIND_LABEL_TH.coupon,
  fellow: 'ราคา fellow',
  special: 'ราคาฟอร์มเฉพาะ',
  membership: 'ค่าสมัครสมาชิก',
  renewal: 'ค่าต่ออายุสมาชิก',
  format_change: 'ค่าธรรมเนียมเปลี่ยนรูปแบบ',
  free: 'ไม่มีค่าใช้จ่าย',
};

export const REVENUE_PRICE_KIND_KEYS = Object.keys(REVENUE_PRICE_KIND) as RevenuePriceKind[];
