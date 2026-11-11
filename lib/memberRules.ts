/**
 * กฎกลางของเลขสมาชิกและสถานะสมาชิก — ใช้ได้ทั้งหน้าเว็บและเซิร์ฟเวอร์ (ไม่มีการเรียกฐานข้อมูล)
 * ทุกจุดที่เทียบเลขสมาชิกหรือตรวจว่าเป็นสมาชิกสถานะปกติต้องใช้ฟังก์ชันในไฟล์นี้
 */

import { cleanPersonName } from '@/lib/personName';

/** ความยาวสูงสุดของเลขสมาชิก ตามคอลัมน์ members.member_no VARCHAR(20) (เลขเติมศูนย์ 4 หลัก แต่เกิน 9999 จะเป็น 5 หลักขึ้นไป) */
export const MEMBER_NO_MAX_LENGTH = 20;

/** เลขสมาชิกสำหรับเทียบกัน: ตัดช่องว่างและเลขศูนย์นำหน้า ("0012" กับ "12" เป็นคนเดียวกัน) */
export function normalizeMemberNo(value: unknown): string {
  return String(value ?? '').trim().replace(/^0+/, '');
}

/** เลขสมาชิกสองค่าเป็นคนเดียวกันหรือไม่ (ค่าว่างไม่นับว่าตรงกัน) */
export function sameMemberNo(a: unknown, b: unknown): boolean {
  const x = normalizeMemberNo(a);
  return x !== '' && x === normalizeMemberNo(b);
}

/** รูปแบบเลขสมาชิกที่อาจเก็บไว้ในฐานข้อมูล (ตามที่กรอก / เติมศูนย์ 4 หลัก / ตัดศูนย์นำหน้า) */
export function memberNoVariants(value: unknown): string[] {
  const raw = String(value ?? '').trim();
  if (!raw) return [];
  const stripped = raw.replace(/^0+/, '');
  return [...new Set([raw, raw.padStart(4, '0'), stripped, stripped.padStart(4, '0')].filter(Boolean))];
}

/** เงื่อนไขค้นหาสมาชิกด้วยเลขสมาชิกทุกรูปแบบ ใช้กับ prisma.member.findFirst({ where }) */
export function memberNoWhere(value: unknown): { OR: Array<{ member_no: string }> } {
  return { OR: memberNoVariants(value).map((member_no) => ({ member_no })) };
}

/** ชื่อสำหรับเทียบกัน: ตัดช่องว่างซ้ำ ไม่สนตัวพิมพ์ */
function nameKey(value: unknown): string {
  // ทำความสะอาดแบบเดียวกับที่เซิร์ฟเวอร์ทำกับชื่อในคำขอ (cleanPersonName) เพื่อเทียบกับข้อมูลเก่าได้
  return cleanPersonName(String(value ?? '')).replace(/\s+/g, ' ').toLowerCase();
}

/** ชื่อที่กรอกตรงกับชื่อสมาชิกในฐานข้อมูลหรือไม่ (ตรงอย่างใดอย่างหนึ่ง ไทยหรืออังกฤษ) กฎข้อ 10 */
export function memberNameMatches(
  input: { nameTh?: unknown; nameEn?: unknown },
  member: { fullNameTh?: string | null; fullNameEn?: string | null },
): boolean {
  const th = nameKey(input.nameTh);
  const en = nameKey(input.nameEn);
  return (th !== '' && th === nameKey(member.fullNameTh)) || (en !== '' && en === nameKey(member.fullNameEn));
}

/** สถานะสมาชิกปกติ: ค่าว่างถือเป็นปกติ (ข้อมูลเก่า) นอกนั้นต้องเป็น Active */
export function isActiveMembershipStatus(status: unknown): boolean {
  const s = String(status ?? '').trim().toLowerCase();
  return s === '' || s === 'active';
}
