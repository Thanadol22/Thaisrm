/**
 * เติมข้อมูลสมาชิกที่ยังว่างจากฟอร์มลงทะเบียน (บิลทุกการประชุม ยกเว้นที่ไม่อนุมัติ)
 * ใช้กฎเดียวกับตอนลงทะเบียน (lib/services/memberRegistrationFillService): เติมเฉพาะช่องที่ทะเบียนยังว่าง ไม่แก้ช่องที่มีข้อมูลแล้ว
 * ไม่เติมอีเมล เพราะบิลจากหน้าลงทะเบียนสาธารณะไม่ได้ยืนยันตัวตน
 *
 * รัน:  npx tsx scripts/backfill-member-fields.ts                      (Local, ดูอย่างเดียว)
 *       npx tsx scripts/backfill-member-fields.ts --neon               (Neon, ดูอย่างเดียว)
 *       --fields=position,workplace,nameEn,scientistNo  เลือกช่อง (ค่าเริ่มต้น position)
 *       --apply  บันทึกจริง
 */
process.loadEnvFile('.env');
const USE_NEON = process.argv.includes('--neon');
const APPLY = process.argv.includes('--apply');
const FIELDS = (process.argv.find((a) => a.startsWith('--fields='))?.slice(9) || 'position').split(',');
if (USE_NEON) process.env.DATABASE_URL = process.env.NEON_URL;

(async () => {
  const { prisma } = await import('@/lib/prisma');
  const { planMemberFill, registrationFieldsOf } = await import('@/lib/services/memberRegistrationFillService');
  const { normalizeMemberNo } = await import('@/lib/memberRules');

  const slips = await prisma.payment_slips.findMany({
    where: { status: { not: 'rejected' } },
    orderBy: { created_at: 'asc' },
    select: { member_no: true, selected_activities: true },
  });
  // บิลที่ส่งทีหลังเป็นข้อมูลล่าสุด (ช่องว่างในบิลหลังไม่ลบค่าจากบิลก่อน)
  const latest = new Map<string, ReturnType<typeof registrationFieldsOf>[number]>();
  for (const s of slips) {
    for (const r of registrationFieldsOf(s.selected_activities, s.member_no)) {
      const prev = latest.get(r.memberNo);
      latest.set(r.memberNo, {
        memberNo: r.memberNo,
        nameEn: r.nameEn || prev?.nameEn || '',
        email: '',
        workplace: r.workplace || prev?.workplace || '',
        position: r.position || prev?.position || null,
        scientistNo: r.scientistNo || prev?.scientistNo || '',
      });
    }
  }

  const members = await prisma.member.findMany({
    select: {
      member_no: true,
      fullNameTh: true,
      fullNameEn: true,
      email: true,
      workplace: true,
      position: true,
      job_category: true,
      job_category_other: true,
      scientist_license_no: true,
    },
  });
  const byNo = new Map(members.map((m) => [normalizeMemberNo(m.member_no), m]));

  const fieldKeys: Record<string, string[]> = {
    position: ['position', 'job_category_other'],
    workplace: ['workplace'],
    nameEn: ['fullNameEn'],
    scientistNo: ['scientist_license_no'],
  };
  const allowed = new Set(FIELDS.flatMap((f) => fieldKeys[f] || []));
  const updates: Array<{ member_no: string; name: string; data: Record<string, string> }> = [];
  for (const [no, incoming] of latest) {
    const m = byNo.get(no);
    if (!m) continue;
    const data = Object.fromEntries(Object.entries(planMemberFill(m, incoming)).filter(([k]) => allowed.has(k))) as Record<string, string>;
    if (Object.keys(data).length) updates.push({ member_no: m.member_no, name: m.fullNameTh, data });
  }

  console.log(`DB: ${USE_NEON ? 'Neon' : 'Local'} | mode: ${APPLY ? 'APPLY' : 'dry-run'} | fields: ${FIELDS.join(', ')}`);
  console.log(`members in registration slips: ${latest.size} | to fill: ${updates.length}`);
  for (const k of allowed) console.log(`  ${k}: ${updates.filter((u) => u.data[k]).length}`);
  for (const u of updates.slice(0, 15)) console.log('  e.g.', u.member_no, u.name, JSON.stringify(u.data));

  if (APPLY && updates.length) {
    await prisma.$transaction(updates.map((u) => prisma.member.updateMany({ where: { member_no: u.member_no }, data: u.data })));
    console.log(`updated ${updates.length} members`);
  }
  await prisma.$disconnect();
})();
