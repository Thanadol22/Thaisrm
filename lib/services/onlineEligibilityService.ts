import prisma from '@/lib/prisma';
import { isActiveMembershipStatus, memberNoWhere } from '@/lib/memberRules';
import { configuredProgramFormat, isMainProgram } from '@/lib/registrationRules';

/**
 * การเข้าร่วมการประชุมหลักแบบออนไลน์สงวนสิทธิ์เฉพาะสมาชิกสถานะปกติ
 * ตรวจสถานะจากฐานข้อมูลเท่านั้น — ไม่เชื่อค่า isMember จากฝั่งผู้ใช้
 */
export const ONLINE_MEMBERS_ONLY_MESSAGE =
  'การเข้าร่วมการประชุมหลักแบบออนไลน์สงวนสิทธิ์เฉพาะสมาชิกสมาคมฯ ที่มีสถานะปกติ กรุณาเปลี่ยนเป็นเข้าร่วมที่งาน';

/** ผู้ลงทะเบียนเลือกเข้าร่วมการประชุมหลักแบบออนไลน์หรือไม่ (ไม่มีรายการกิจกรรม = ถือว่าลงการประชุมหลัก) */
export function wantsOnlineMain(attendanceType: unknown, activities: any[]): boolean {
  if (activities.length === 0) return attendanceType === 'online';
  return activities.some(
    (a) =>
      isMainProgram(a) &&
      (a?.format === 'online' || (attendanceType === 'online' && configuredProgramFormat(a) !== 'onsite'))
  );
}

export async function isActiveMemberNo(rawNo: unknown): Promise<boolean> {
  const no = String(rawNo || '').trim();
  if (!no) return false;
  const member = await prisma.member.findFirst({ where: memberNoWhere(no), select: { membership_status: true } });
  return Boolean(member) && isActiveMembershipStatus(member?.membership_status);
}
