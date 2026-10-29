import prisma from '@/lib/prisma';

/**
 * อีเมลหนึ่งใช้เข้าสู่ระบบได้บัญชีเดียว: อีเมลผู้ติดต่อบริษัทห้ามเป็นอีเมลสมาชิก และกลับกัน
 * ใช้ทุกจุดที่บันทึกอีเมลสมาชิก (สมัคร แก้ข้อมูล เปลี่ยนอีเมล แอดมินแก้) และอีเมลผู้ติดต่อบริษัท
 */

const clean = (email: unknown) => String(email ?? '').trim().toLowerCase();

const memberNoVariants = (memberNo: string) => {
  const no = memberNo.trim();
  return [...new Set([no, no.padStart(4, '0'), no.replace(/^0+/, '')])].filter(Boolean);
};

/** ข้อความแจ้งเมื่ออีเมลนี้เป็นอีเมลผู้ติดต่อบริษัท (null = ไม่ใช่) */
export async function sponsorContactEmailConflict(email: unknown): Promise<string | null> {
  const value = clean(email);
  if (!value) return null;
  const sponsor = await prisma.sponsors.findFirst({
    where: { contact_email: { equals: value, mode: 'insensitive' } },
    select: { name: true },
  });
  return sponsor ? `ไม่สามารถใช้อีเมลนี้ได้ เนื่องจากเป็นอีเมลผู้ติดต่อของบริษัท ${sponsor.name} กรุณาใช้อีเมลส่วนตัว` : null;
}

/** ข้อความแจ้งเมื่ออีเมลนี้ใช้เป็นอีเมลสมาชิกไม่ได้ (null = ใช้ได้) */
export async function memberEmailConflict(email: unknown, excludeMemberNo?: string | null): Promise<string | null> {
  const value = clean(email);
  if (!value) return null;

  const sponsorConflict = await sponsorContactEmailConflict(value);
  if (sponsorConflict) return sponsorConflict;

  const member = await prisma.member.findFirst({
    where: {
      email: { equals: value, mode: 'insensitive' },
      ...(excludeMemberNo ? { member_no: { notIn: memberNoVariants(excludeMemberNo) } } : {}),
    },
    select: { member_no: true },
  });
  if (member) return `อีเมลนี้มีสมาชิกท่านอื่นใช้งานแล้ว (รหัสสมาชิก ${member.member_no})`;

  return null;
}

/** ข้อความแจ้งเมื่ออีเมลนี้ใช้เป็นอีเมลผู้ติดต่อบริษัทไม่ได้เพราะเป็นอีเมลสมาชิก (null = ใช้ได้) */
export async function sponsorEmailMemberConflict(email: unknown): Promise<string | null> {
  const value = clean(email);
  if (!value) return null;
  const member = await prisma.member.findFirst({
    where: { email: { equals: value, mode: 'insensitive' } },
    select: { member_no: true },
  });
  return member
    ? `อีเมลนี้เป็นอีเมลของสมาชิก (รหัสสมาชิก ${member.member_no}) ใช้เป็นอีเมลผู้ติดต่อบริษัทไม่ได้ กรุณาใช้อีเมลของบริษัท`
    : null;
}
