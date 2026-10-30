/**
 * เติมข้อมูลสมาชิกที่ยังว่างจากฟอร์มลงทะเบียน
 *
 * กฎ (ตรงกับหน้าลงทะเบียน):
 * - ช่องที่ทะเบียนสมาชิกมีข้อมูลแล้ว ฟอร์มล็อกไว้ ไม่แก้ทะเบียน ค่าที่ส่งมาเก็บไว้ในบิลอย่างเดียว
 * - ช่องที่ทะเบียนยังว่าง (ฟอร์มให้กรอก) → บันทึกค่าที่กรอกลงทะเบียนสมาชิก
 * ช่องที่ใช้: ชื่อภาษาอังกฤษ อีเมล สถานที่ทำงาน ตำแหน่ง เลขทะเบียน นว. (ชื่อไทยมีในทะเบียนเสมอ)
 * อีเมลเติมได้เฉพาะช่องทางที่แอดมินกรอก (allowEmail) เพราะหน้าลงทะเบียนสาธารณะไม่ได้ยืนยันตัวตน
 * ถ้าเติมอีเมลจากหน้าสาธารณะ คนอื่นจะใส่อีเมลตัวเองให้สมาชิกที่ยังไม่มีอีเมล แล้วเข้าบัญชีนั้นด้วย OTP ได้
 * ทุกช่องทางที่สร้างหรือแก้รายชื่อในบิลต้องเรียกฟังก์ชันนี้
 */
import prisma from '@/lib/prisma';
import { memberNoWhere, normalizeMemberNo } from '@/lib/memberRules';
import { memberPositionOf, registrationPositionOf, scientistLicenseOf, type ResolvedPosition } from '@/lib/memberPosition';
import { memberEmailConflict } from '@/lib/validators/accountEmail';
import { isBlankValue } from '@/lib/validators/memberProfileRequired';
import { MemberType } from '@/types/member';

type Db = Parameters<Parameters<typeof prisma.$transaction>[0]>[0] | typeof prisma;

export interface MemberFillRow {
  member_no: string;
  fullNameEn: string | null;
  email: string | null;
  workplace: string | null;
  position: string | null;
  job_category: string | null;
  job_category_other: string | null;
  scientist_license_no: string | null;
}

/** ข้อมูลของผู้ลงทะเบียนหนึ่งคนจากบิล */
export interface RegistrationFields {
  memberNo: string;
  nameEn: string;
  email: string;
  workplace: string;
  position: ResolvedPosition | null;
  /** เลขทะเบียน นว. ที่กรอกในฟอร์ม (ตำแหน่ง 1 RM และ 2 Fellow RM) */
  scientistNo: string;
}

export type MemberFillData = { fullNameEn?: string; email?: string; workplace?: string; position?: string; job_category_other?: string; scientist_license_no?: string };

// ค่าแทนช่องว่างที่ไม่ใช่ข้อมูลจริง ไม่บันทึกลงทะเบียนสมาชิก
const PLACEHOLDER = /^(-+|n\/?a|null|none|ไม่ได้แจ้ง|ไม่ระบุ|ไม่มี)$/i;
const text = (v: unknown) => {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  return PLACEHOLDER.test(s) ? '' : s;
};

/** ช่องที่จะเติม (เฉพาะช่องที่ทะเบียนยังว่าง) — ไม่เรียกฐานข้อมูล ยกเว้นการตรวจอีเมลซ้ำซึ่งทำใน fill */
export function planMemberFill(member: MemberFillRow, incoming: RegistrationFields): MemberFillData {
  const data: MemberFillData = {};
  if (isBlankValue(member.fullNameEn) && incoming.nameEn) data.fullNameEn = incoming.nameEn;
  if (isBlankValue(member.email) && incoming.email) data.email = incoming.email.toLowerCase();
  if (isBlankValue(member.workplace) && incoming.workplace) data.workplace = incoming.workplace;
  if (!memberPositionOf(member) && incoming.position) {
    data.position = incoming.position.code;
    if (incoming.position.type === MemberType.OTHER && incoming.position.other) data.job_category_other = incoming.position.other;
  }
  // เลขทะเบียน นว. บันทึกครั้งเดียว ครั้งถัดไปฟอร์มจะดึงจากทะเบียนมาแสดงและล็อกไว้
  if (!scientistLicenseOf(member.scientist_license_no) && incoming.scientistNo) data.scientist_license_no = incoming.scientistNo;
  return data;
}

/** ช่องที่ใช้จากรายการในบิล (รายบุคคล หรือแต่ละคนในรายการกลุ่ม) */
interface SlipPersonEntry {
  memberNo?: unknown;
  member_no?: unknown;
  isAddOn?: unknown;
  nameEn?: unknown;
  email?: unknown;
  workplace?: unknown;
  position?: unknown;
  positionCode?: unknown;
  scientistNo?: unknown;
  scientist_reg_no?: unknown;
  scientist_license_no?: unknown;
  isFellow?: unknown;
  priceTier?: unknown;
}
interface SlipPayload extends SlipPersonEntry {
  isGroup?: unknown;
  type?: unknown;
  attendees?: SlipPersonEntry[];
}

/** ข้อมูลผู้ลงทะเบียนที่เป็นสมาชิกจากบิล ทั้งรายบุคคลและรายการกลุ่ม */
export function registrationFieldsOf(payload: unknown, fallbackMemberNo?: string | null): RegistrationFields[] {
  const p = (typeof payload === 'string' ? safeJson(payload) : payload) as SlipPayload | null;
  if (!p || typeof p !== 'object' || Array.isArray(p)) return [];
  const out: RegistrationFields[] = [];
  const push = (rawNo: unknown, entry: SlipPersonEntry | undefined) => {
    const memberNo = normalizeMemberNo(rawNo);
    if (!memberNo || !entry) return;
    out.push({
      memberNo,
      nameEn: text(entry.nameEn),
      email: text(entry.email),
      workplace: text(entry.workplace),
      position: registrationPositionOf(entry),
      scientistNo: scientistLicenseOf(text(entry.scientistNo ?? entry.scientist_reg_no ?? entry.scientist_license_no)),
    });
  };
  const isGroup = Boolean(p.isGroup || p.type === 'conference_group_registration') && Array.isArray(p.attendees);
  if (isGroup) {
    // รายการ fellow แบบกลุ่ม (isFellow ที่ระดับบิล) ใช้กับทุกคนในรายการ
    for (const a of p.attendees ?? []) if (a && !a.isAddOn) push(a.memberNo ?? a.member_no, p.isFellow ? { ...a, isFellow: true } : a);
  } else {
    push(p.memberNo ?? fallbackMemberNo, { ...p.attendees?.[0], ...p });
  }
  return out;
}

function safeJson(s: string) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/** เติมข้อมูลสมาชิกที่ยังว่างจากบิลลงทะเบียน คืนเลขสมาชิกที่เติม */
export async function fillBlankMemberFieldsFromRegistration(
  db: Db,
  payload: unknown,
  fallbackMemberNo?: string | null,
  options: { allowEmail?: boolean } = {}
): Promise<string[]> {
  const filled: string[] = [];
  for (const incoming of registrationFieldsOf(payload, fallbackMemberNo)) {
    const member = await db.member.findFirst({
      where: memberNoWhere(incoming.memberNo),
      select: {
        member_no: true,
        fullNameEn: true,
        email: true,
        workplace: true,
        position: true,
        job_category: true,
        job_category_other: true,
        scientist_license_no: true,
      },
    });
    if (!member) continue;
    const data = planMemberFill(member, incoming);
    if (!options.allowEmail) delete data.email;
    // อีเมลซ้ำกับสมาชิกอื่นหรือผู้ติดต่อบริษัท: ไม่บันทึกลงทะเบียน (ยังอยู่ในบิล) และไม่ทำให้การลงทะเบียนล้ม
    if (data.email && (await memberEmailConflict(data.email, member.member_no))) delete data.email;
    if (!Object.keys(data).length) continue;
    // updateMany ไม่ดึงทุกคอลัมน์กลับมา จึงใช้ได้แม้ฐานข้อมูลจริงยังไม่มีคอลัมน์ใหม่บางคอลัมน์
    await db.member.updateMany({ where: { member_no: member.member_no }, data });
    filled.push(member.member_no);
  }
  return filled;
}
