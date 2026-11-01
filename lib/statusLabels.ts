import { normalizeRegistrationStatus, registrationStatusLabel } from '@/lib/registrationStatus';

/**
 * ชื่อสถานะกลางของทั้งระบบ (แก้ชื่อสถานะที่นี่ที่เดียว ทุกหน้าดึงไปใช้)
 * - สถานะการลงทะเบียน/การชำระเงินอยู่ใน lib/registrationStatus.ts
 * - สถานะการเงินของบิลอยู่ใน lib/revenueStatus.ts
 * - เหตุผลของราคารายคนอยู่ใน lib/attendeePricingReason.ts
 */

type Label = { th: string; en: string };
type Lang = 'th' | 'en';

/* ─── สถานะสมาชิก (สมาชิกไม่มีวันหมดอายุ ขาดประชุมต่อเนื่อง 4 ครั้งจึงไม่ปกติ) ─── */

export type MembershipStatusKey = 'active' | 'inactive';

export const MEMBERSHIP_STATUS: Record<MembershipStatusKey, Label> = {
  active: { th: 'ปกติ', en: 'Active' },
  inactive: { th: 'ไม่ปกติ', en: 'Inactive' },
};

/** ตัวเลือกสถานะสมาชิก (ค่าที่เก็บใน members.membership_status) */
export const MEMBERSHIP_STATUS_OPTIONS = [
  { value: 'Active', label: MEMBERSHIP_STATUS.active.th },
  { value: 'Inactive', label: MEMBERSHIP_STATUS.inactive.th },
];

/** แปลงค่าสถานะสมาชิกดิบเป็นสถานะกลาง (ค่าว่างหรือค่าที่ไม่รู้จัก = null) */
export function normalizeMembershipStatus(raw: string | null | undefined): MembershipStatusKey | null {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'active' || s === 'ปกติ') return 'active';
  if (s === 'inactive' || s === 'expired' || s === 'ไม่ปกติ' || s === 'หมดอายุ') return 'inactive';
  return null;
}

/** ชื่อสถานะสมาชิก (ค่าว่าง = fallback, ค่าที่ไม่รู้จักแสดงค่าเดิม) */
export function membershipStatusLabel(raw: string | null | undefined, lang: Lang = 'th', fallback = '-'): string {
  const key = normalizeMembershipStatus(raw);
  if (key) return MEMBERSHIP_STATUS[key][lang];
  return String(raw || '').trim() || fallback;
}

/* ─── สลิปค่าบูธ (sponsor_booth_slips.status) ─── */

export type BoothSlipStatus = 'pending' | 'approved' | 'rejected';

export const BOOTH_SLIP_STATUS_LABEL: Record<BoothSlipStatus, string> = {
  pending: 'รอตรวจสอบ',
  approved: 'อนุมัติแล้ว',
  rejected: 'ไม่อนุมัติ',
};

/* ─── คำขอใบเสร็จ (sponsor_receipt_requests.status) ─── */

export type ReceiptRequestStatus = 'pending' | 'issued' | 'rejected' | 'cancelled';

export const RECEIPT_REQUEST_STATUS_LABEL: Record<ReceiptRequestStatus, string> = {
  pending: 'รอดำเนินการ',
  issued: 'ออกใบเสร็จแล้ว',
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิกแล้ว',
};

/* ─── ใบเสร็จของบิลลงทะเบียน (พอร์ทัลบริษัท: บิล / แนบสลิป / ขอใบเสร็จ ใช้ชุดเดียวกัน) ─── */

export type BillReceiptStatus = 'not_requested' | 'requested_at_registration' | 'pending' | 'issued' | 'not_applicable';

export const BILL_RECEIPT_STATUS_LABEL: Record<BillReceiptStatus, string> = {
  not_requested: 'ยังไม่ได้ขอใบเสร็จ',
  requested_at_registration: 'ขอใบเสร็จพร้อมการลงทะเบียนแล้ว',
  pending: 'ขอใบเสร็จแล้ว รอดำเนินการ',
  issued: 'ออกใบเสร็จแล้ว',
  not_applicable: 'ไม่มีค่าใช้จ่าย',
};

/* ─── การเช็คอิน ─── */

export type CheckInStatusKey = 'checked_in' | 'not_checked_in' | 'missed' | 'not_yet';

export const CHECKIN_STATUS_LABEL: Record<CheckInStatusKey, string> = {
  checked_in: 'เช็คอินแล้ว',
  not_checked_in: 'ยังไม่เช็คอิน',
  missed: 'ไม่ได้เช็คอิน',
  not_yet: 'ยังไม่ถึงวัน',
};

/* ─── คูปอง ─── */

export type CouponStatusKey = 'active' | 'full' | 'expired' | 'suspended' | 'rotated';

export const COUPON_STATUS_LABEL: Record<CouponStatusKey, string> = {
  active: 'ใช้งานได้',
  full: 'สิทธิ์เต็ม',
  expired: 'หมดอายุ',
  suspended: 'ระงับ',
  rotated: 'หมุนเวียนรหัสแล้ว',
};

/** สถานะคูปอง เรียงตามลำดับความสำคัญ: ปิดใช้ > หมดอายุ > สิทธิ์เต็ม (ปิดใช้แต่มีรหัสใหม่แทน = หมุนเวียนรหัสแล้ว) */
export function couponStatusOf(c: { isFull: boolean; isExpired: boolean; isActive?: boolean; isLatest?: boolean }): CouponStatusKey {
  if (c.isActive === false) return c.isLatest === false ? 'rotated' : 'suspended';
  if (c.isExpired) return 'expired';
  if (c.isFull) return 'full';
  return 'active';
}

/* ─── สถานะ/ประเภทอื่นที่เก็บในฐานข้อมูล ─── */

const STATUS_LABELS_TH: Record<string, string> = {
  // สถานะสมาชิก
  active: MEMBERSHIP_STATUS.active.th,
  inactive: MEMBERSHIP_STATUS.inactive.th,
  expired: MEMBERSHIP_STATUS.inactive.th,

  // ประเภทสมาชิก
  lifelong: 'สมาชิกตลอดชีพ',
  regular: 'สมาชิกสามัญ',

  // สถานะการชำระเงินที่ไม่ใช่สถานะการลงทะเบียน
  paid: 'ชำระแล้ว',
  unpaid: 'ยังไม่ชำระ',
  issued: 'ออกใบเสร็จแล้ว',
  free_quota: 'ใช้โควต้าฟรี',

  // สถานะงานประชุม
  upcoming: 'กำลังจะมาถึง',
  ongoing: 'กำลังดำเนินการ',
  completed: 'เสร็จสิ้น',
};

export function statusLabelTh(value: string | null | undefined, fallback = '-'): string {
  if (!value) return fallback;
  const key = value.trim().toLowerCase();
  if (STATUS_LABELS_TH[key]) return STATUS_LABELS_TH[key];
  const reg = normalizeRegistrationStatus(key);
  return reg ? registrationStatusLabel(reg) : value;
}
