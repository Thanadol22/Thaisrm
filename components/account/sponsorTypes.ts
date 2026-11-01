import type { RegistrationStatusKey } from '@/lib/registrationStatus';
import type { PersonCheckin } from '@/lib/services/sponsorCheckinService';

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
}

export interface SponsorInfo {
  id: string;
  name: string;
  tier: string;
  contactName: string;
  contactEmail: string;
}

export const BILL_STATUS_TONE: Record<string, string> = {
  paid: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  free: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  review: 'bg-sky-50 text-sky-800 border-sky-200',
  awaiting: 'bg-orange-50 text-orange-800 border-orange-200',
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
};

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
