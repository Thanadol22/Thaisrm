import type { RegistrationStatusKey } from '@/lib/registrationStatus';
import type { PersonCheckin } from '@/lib/services/sponsorCheckinService';
import type { BillReceiptStatus } from '@/lib/statusLabels';

/** แท็บของพอร์ทัลบริษัท */
export type SponsorTab = 'history' | 'attendees' | 'bills' | 'payment' | 'booth' | 'receipts' | 'password';

/** แถวรายคนในบิล (จาก /api/account/sponsor/registrations) */
export interface SponsorBillAttendee {
  key: string;
  seq: number;
  memberNo: string;
  name: string;
  /** ชื่อภาษาอังกฤษ (ว่างเมื่อไม่มีข้อมูล) */
  nameEn: string;
  email: string;
  phone: string;
  programs: string;
  format: string;
  isAddOn: boolean;
  originalPrice: number;
  discount: number;
  netPrice: number;
  attendanceStatus: RegistrationStatusKey | null;
  ticketCode: string | null;
  pricingReason: string | null;
  /** null = ยังไม่เช็คอิน (หรือเป็นบิลสมัครสมาชิก) */
  checkin: PersonCheckin | null;
}

/** บิลหนึ่งใบ = การส่งรายชื่อแบบกลุ่มหนึ่งรอบ */
export interface SponsorBill {
  billNo: string;
  billDate: string;
  billType: string;
  /** rejected | free | paid | review | awaiting | pending */
  billStatus: string;
  billStatusLabel: string;
  billAmount: number;
  isOutstanding: boolean;
  couponCode: string | null;
  meetingId: string;
  meetingName: string;
  attendees: SponsorBillAttendee[];
  /** ข้อมูลเชื่อมโยงจากระบบกลาง (getSponsorBillLinks) ใช้ชุดเดียวกับแท็บแนบสลิปและขอใบเสร็จ */
  round: number;
  title: string;
  canAttachSlip: boolean;
  receipt: BillReceiptStatus;
  receiptLabel: string;
  canRequestReceipt: boolean;
  receiptBlockedReason: string | null;
}

export interface SponsorInfo {
  id: string;
  name: string;
  tier: string;
  contactName: string;
  contactEmail: string;
}

/** การประชุมที่มีบิล เรียงจากบิลล่าสุด */
export function meetingsOf(bills: SponsorBill[]): { id: string; name: string }[] {
  const seen = new Map<string, string>();
  [...bills]
    .sort((a, b) => new Date(b.billDate).getTime() - new Date(a.billDate).getTime())
    .forEach((b) => {
      if (!seen.has(b.meetingId)) seen.set(b.meetingId, b.meetingName);
    });
  return [...seen].map(([id, name]) => ({ id, name }));
}
