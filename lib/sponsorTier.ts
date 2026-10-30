/**
 * ระดับสปอนเซอร์ โควต้า และจำนวนผู้ลงทะเบียน ของบริษัทในแต่ละการประชุม
 * ระดับเก็บที่ sponsor_quotas.tier (แยกตามการประชุม) การประชุมที่ยังไม่ได้กำหนด = เริ่มใหม่ทั้งหมด
 * sponsors.tier คือระดับของการประชุมล่าสุดที่กำหนดไว้ ใช้เรียงบริษัทในหน้าที่ไม่ได้เลือกการประชุม
 */

export const SPONSOR_TIERS = ['Platinum', 'Gold', 'Silver'] as const;
export type SponsorTier = (typeof SPONSOR_TIERS)[number];

/** ลำดับการเรียง: Platinum ก่อน แล้ว Gold, Silver ส่วนที่ยังไม่กำหนดอยู่ท้ายสุด */
export const tierWeight = (tier: string | null | undefined) => {
  const i = SPONSOR_TIERS.indexOf((tier || '') as SponsorTier);
  return i === -1 ? SPONSOR_TIERS.length : i;
};

/** ค่าที่รับจากฟอร์ม: ระดับที่รู้จัก หรือ null (ยังไม่กำหนด) */
export const normalizeTier = (tier: unknown): SponsorTier | null =>
  SPONSOR_TIERS.includes(tier as SponsorTier) ? (tier as SponsorTier) : null;

/** โควต้าเริ่มต้น (ที่นั่ง) ของแต่ละระดับในงานประชุม แก้ได้รายงาน งานที่ยังไม่ตั้งใช้ของรอบก่อน */
export type TierQuotas = Record<SponsorTier, number>;
export const DEFAULT_TIER_QUOTAS: TierQuotas = { Platinum: 20, Gold: 8, Silver: 0 };

/** ค่าจากฟอร์มหรือฐานข้อมูล: จำนวนเต็มไม่ติดลบ ค่าที่ขาดใช้ค่าเริ่มต้นของระบบ */
export function normalizeTierQuotas(input: unknown, fallback: TierQuotas = DEFAULT_TIER_QUOTAS): TierQuotas {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const out = { ...fallback };
  SPONSOR_TIERS.forEach((t) => {
    const n = Math.floor(Number(src[t]));
    if (Number.isFinite(n) && n >= 0) out[t] = n;
  });
  return out;
}

type QuotaLike ={ meeting_id: string; tier?: string | null; quota_seats?: number | null; used_seats?: number | null };

export interface SponsorMeetingView {
  tier: SponsorTier | null;
  quotaSeats: number;
  usedSeats: number;
  registeredMembers: number;
}

/** ข้อมูลของบริษัทในการประชุมที่เลือก (ไม่มีแถวโควต้า = ยังไม่กำหนดระดับ โควต้า 0) */
export function sponsorMeetingView(
  sponsor: { quotas?: QuotaLike[] | null; registered_by_meeting?: Record<string, number> | null },
  meetingId: string
): SponsorMeetingView {
  const quota = (sponsor.quotas || []).find((q) => q.meeting_id === meetingId);
  return {
    tier: normalizeTier(quota?.tier),
    quotaSeats: quota?.quota_seats || 0,
    usedSeats: quota?.used_seats || 0,
    registeredMembers: sponsor.registered_by_meeting?.[meetingId] || 0,
  };
}
