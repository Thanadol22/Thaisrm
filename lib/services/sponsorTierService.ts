import prisma from '@/lib/prisma';

/**
 * ตั้ง sponsors.tier ให้เท่ากับระดับของการประชุมล่าสุดที่บริษัทได้รับการกำหนดระดับ
 * (หน้าที่ไม่ได้เลือกการประชุม เช่น อีเมลประวัติ รายได้รายบริษัท ใช้ค่านี้เรียงบริษัท)
 */
export async function syncSponsorCurrentTier(sponsorId: string): Promise<void> {
  const latest = await prisma.sponsor_quotas.findFirst({
    where: { sponsor_id: sponsorId, tier: { not: null } },
    orderBy: [{ meeting: { meeting_date: 'desc' } }, { updated_at: 'desc' }],
    select: { tier: true },
  });
  if (latest?.tier) {
    await prisma.sponsors.update({ where: { id: sponsorId }, data: { tier: latest.tier } });
  }
}
