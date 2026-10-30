import prisma from '@/lib/prisma';
import { DEFAULT_TIER_QUOTAS, normalizeTier, normalizeTierQuotas, type TierQuotas } from '@/lib/sponsorTier';
import { syncSponsorCurrentTier } from '@/lib/services/sponsorTierService';

/**
 * ตั้งค่าระดับสปอนเซอร์รายงานประชุม: โควต้าเริ่มต้นของ Platinum / Gold / Silver
 * เก็บใน system_settings คีย์ละงาน งานที่ยังไม่ตั้งใช้ค่าของรอบก่อนหน้าที่ตั้งไว้ล่าสุด
 */

const settingKey = (meetingId: string) => `sponsor_tier_quotas:${meetingId}`;

type MeetingRef = { id: string; name: string };

export interface TierSettings {
  meetingId: string;
  quotas: TierQuotas;
  /** saved = ตั้งไว้ของงานนี้, inherited = ใช้ของรอบก่อน, default = ค่าเริ่มต้นของระบบ */
  source: 'saved' | 'inherited' | 'default';
  inheritedFrom: MeetingRef | null;
  /** รอบก่อนหน้าที่มีบริษัทกำหนดระดับไว้ ใช้คัดลอกระดับบริษัท */
  previousMeeting: MeetingRef | null;
}

/** งานประชุมก่อนหน้างานนี้ เรียงจากใกล้สุด */
async function earlierMeetings(meetingId: string): Promise<MeetingRef[]> {
  const meetings = await prisma.meetings.findMany({
    select: { meeting_id: true, meeting_name: true, meeting_date: true },
    orderBy: { meeting_date: 'asc' },
  });
  const idx = meetings.findIndex((m) => m.meeting_id === meetingId);
  if (idx <= 0) return [];
  return meetings
    .slice(0, idx)
    .reverse()
    .map((m) => ({ id: m.meeting_id, name: m.meeting_name }));
}

export async function getTierSettings(meetingId: string): Promise<TierSettings> {
  const earlier = await earlierMeetings(meetingId);
  const rows = await prisma.system_settings.findMany({
    where: { key: { in: [meetingId, ...earlier.map((m) => m.id)].map(settingKey) } },
    select: { key: true, value: true },
  });
  const saved = new Map(rows.map((r) => [r.key, r.value]));
  const parse = (value: string) => {
    try {
      return normalizeTierQuotas(JSON.parse(value));
    } catch {
      return null;
    }
  };

  const tieredMeetings = await prisma.sponsor_quotas.findMany({
    where: { meeting_id: { in: earlier.map((m) => m.id) }, tier: { not: null } },
    select: { meeting_id: true },
    distinct: ['meeting_id'],
  });
  const tieredIds = new Set(tieredMeetings.map((q) => q.meeting_id));
  const previousMeeting = earlier.find((m) => tieredIds.has(m.id)) || null;

  const own = saved.get(settingKey(meetingId));
  const ownQuotas = own ? parse(own) : null;
  if (ownQuotas) return { meetingId, quotas: ownQuotas, source: 'saved', inheritedFrom: null, previousMeeting };

  for (const m of earlier) {
    const value = saved.get(settingKey(m.id));
    const quotas = value ? parse(value) : null;
    if (quotas) return { meetingId, quotas, source: 'inherited', inheritedFrom: m, previousMeeting };
  }
  return { meetingId, quotas: { ...DEFAULT_TIER_QUOTAS }, source: 'default', inheritedFrom: null, previousMeeting };
}

export async function saveTierSettings(meetingId: string, quotas: unknown): Promise<TierSettings> {
  const value = JSON.stringify(normalizeTierQuotas(quotas));
  await prisma.system_settings.upsert({
    where: { key: settingKey(meetingId) },
    update: { value },
    create: { key: settingKey(meetingId), value, description: 'โควต้าเริ่มต้นของระดับสปอนเซอร์ในงานประชุม' },
  });
  return getTierSettings(meetingId);
}

/**
 * เลือกระดับของบริษัทในงานประชุม (ตัวเลือกในตารางบริษัท)
 * เลือกระดับ = โควต้าเป็นค่าเริ่มต้นของระดับนั้น แต่ไม่น้อยกว่าที่ใช้ไปแล้ว / ยังไม่กำหนด = คงโควต้าเดิม
 */
export async function setSponsorMeetingTier(sponsorId: string, meetingId: string, tierInput: unknown) {
  const tier = normalizeTier(tierInput);
  const existing = await prisma.sponsor_quotas.findUnique({
    where: { sponsor_id_meeting_id: { sponsor_id: sponsorId, meeting_id: meetingId } },
  });
  const usedSeats = existing?.used_seats ?? 0;
  const quotaSeats = tier ? Math.max((await getTierSettings(meetingId)).quotas[tier], usedSeats) : (existing?.quota_seats ?? 0);

  const quota = await prisma.sponsor_quotas.upsert({
    where: { sponsor_id_meeting_id: { sponsor_id: sponsorId, meeting_id: meetingId } },
    update: { tier, quota_seats: quotaSeats },
    create: { sponsor_id: sponsorId, meeting_id: meetingId, tier, quota_seats: quotaSeats },
  });
  await syncSponsorCurrentTier(sponsorId);
  return quota;
}

/**
 * คัดลอกระดับของทุกบริษัทจากรอบก่อนหน้ามาใส่งานนี้ (ข้ามบริษัทที่กำหนดระดับในงานนี้แล้ว และบริษัทที่ระงับใช้งาน)
 * โควต้าใช้ค่าเริ่มต้นของระดับในงานนี้ ยกเว้นบริษัทที่ตั้งโควต้างานนี้ไว้แล้ว
 */
export async function copyTiersFromPreviousMeeting(meetingId: string): Promise<{ copied: number; skipped: number; from: MeetingRef | null }> {
  const settings = await getTierSettings(meetingId);
  const from = settings.previousMeeting;
  if (!from) return { copied: 0, skipped: 0, from: null };

  const [source, target] = await Promise.all([
    prisma.sponsor_quotas.findMany({
      where: { meeting_id: from.id, tier: { not: null }, sponsor: { is_active: true } },
      select: { sponsor_id: true, tier: true },
    }),
    prisma.sponsor_quotas.findMany({ where: { meeting_id: meetingId }, select: { sponsor_id: true, tier: true, quota_seats: true } }),
  ]);
  const targetBySponsor = new Map(target.map((q) => [q.sponsor_id, q]));

  let copied = 0;
  let skipped = 0;
  for (const q of source) {
    const tier = normalizeTier(q.tier);
    const existing = targetBySponsor.get(q.sponsor_id);
    if (!tier || existing?.tier) {
      skipped += 1;
      continue;
    }
    const seats = existing && existing.quota_seats > 0 ? existing.quota_seats : settings.quotas[tier];
    await prisma.sponsor_quotas.upsert({
      where: { sponsor_id_meeting_id: { sponsor_id: q.sponsor_id, meeting_id: meetingId } },
      update: { tier, quota_seats: seats },
      create: { sponsor_id: q.sponsor_id, meeting_id: meetingId, tier, quota_seats: seats },
    });
    await syncSponsorCurrentTier(q.sponsor_id);
    copied += 1;
  }
  return { copied, skipped, from };
}
