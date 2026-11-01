import prisma from '@/lib/prisma';
import { recordManualStatusOverride } from '@/lib/services/membershipStatusService';
import { getSystemSettings } from '@/lib/services/settingsService';
import { updateMember } from '@/lib/services/memberService';
import { CreateMemberInput, UpdateMemberInput } from '@/types/member';

/**
 * การต่ออายุสมาชิกผ่านการสมัครใหม่
 * สมาชิกเดิมที่สถานะไม่ปกติ (ขาดประชุม/หมดอายุ) สมัครเข้ามาใหม่ได้ โดยใช้รหัสสมาชิกเดิม
 * เมื่อเจ้าหน้าที่อนุมัติสลิป สถานะจะกลับเป็นปกติและเริ่มนับกฎขาดประชุม 4 ครั้งใหม่
 */

export interface RenewalApplicant {
  email?: string | null;
  fullNameTh?: string | null;
  fullNameEn?: string | null;
}

export type RenewalCheckResult =
  | { kind: 'new' }
  | { kind: 'renewal'; memberNo: string }
  | { kind: 'blocked'; reason: 'active' | 'name_mismatch' | 'renewal_closed' | 'name_exists'; memberNo: string };

function isActiveStatus(status: string | null | undefined): boolean {
  return (status || 'Active').trim().toLowerCase() === 'active';
}

function normalizeName(name: string | null | undefined): string {
  return (name || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function nameMatches(
  applicant: RenewalApplicant,
  member: { fullNameTh: string | null; fullNameEn: string | null }
): boolean {
  const th = normalizeName(applicant.fullNameTh);
  const en = normalizeName(applicant.fullNameEn);
  const memberTh = normalizeName(member.fullNameTh);
  const memberEn = normalizeName(member.fullNameEn);
  return Boolean((th && (th === memberTh || th === memberEn)) || (en && (en === memberEn || en === memberTh)));
}

/** หาสมาชิกที่ชื่อไทยหรืออังกฤษตรงกับผู้สมัคร (ไม่สนเว้นวรรคเกินและตัวพิมพ์เล็กใหญ่) */
async function findMemberNoByName(applicant: RenewalApplicant): Promise<string | null> {
  const names = [normalizeName(applicant.fullNameTh), normalizeName(applicant.fullNameEn)].filter(Boolean);
  if (names.length === 0) return null;
  const rows = await prisma.$queryRaw<Array<{ member_no: string }>>`
    SELECT member_no FROM members
    WHERE lower(regexp_replace(trim(full_name_th), '\\s+', ' ', 'g')) = ANY(${names})
       OR lower(regexp_replace(trim(COALESCE(full_name_en, '')), '\\s+', ' ', 'g')) = ANY(${names})
    LIMIT 1
  `;
  return rows[0]?.member_no ?? null;
}

/**
 * ตรวจว่าผู้สมัครมีบัญชีสมาชิกเดิมหรือไม่ ยืนยันตัวตนด้วยอีเมลคู่กับชื่อ-นามสกุล
 * (เลข 4 หลักท้ายบัตรเป็นข้อมูลจากระบบเก่า ไม่ใช้ตรวจสอบ)
 * - ไม่มีบัญชีที่ใช้อีเมลนี้ แต่มีบัญชีชื่อเดียวกัน -> แจ้งว่าเป็นสมาชิกอยู่แล้ว ให้อัปเดตข้อมูลหรือติดต่อเจ้าหน้าที่
 * - ไม่มีบัญชีที่ใช้อีเมลนี้และไม่มีชื่อซ้ำ -> สมัครใหม่
 * - บัญชีสถานะปกติ -> ห้ามสมัครซ้ำ
 * - บัญชีสถานะไม่ปกติ ชื่อไม่ตรง -> ไม่ผ่าน
 * - บัญชีสถานะไม่ปกติ ชื่อตรง แต่แอดมินเปิดบล็อกการต่ออายุในเมนูตั้งค่า -> ต่ออายุไม่ได้ รับเฉพาะผู้สมัครใหม่
 * - บัญชีสถานะไม่ปกติ และชื่อตรงกัน -> ต่ออายุ ใช้รหัสสมาชิกเดิม
 *   (บริษัทสมัครแทนได้ ผู้ได้ประโยชน์คือเจ้าของชื่อ)
 */
export async function checkMemberRenewal(applicant: RenewalApplicant): Promise<RenewalCheckResult> {
  const email = applicant.email?.trim().toLowerCase() || '';

  const member = email
    ? await prisma.member.findFirst({
        where: { email: { equals: email, mode: 'insensitive' } },
        select: { member_no: true, fullNameTh: true, fullNameEn: true, membership_status: true },
      })
    : null;
  if (!member) {
    const sameName = await findMemberNoByName(applicant);
    return sameName ? { kind: 'blocked', reason: 'name_exists', memberNo: sameName } : { kind: 'new' };
  }

  if (isActiveStatus(member.membership_status)) {
    return { kind: 'blocked', reason: 'active', memberNo: member.member_no };
  }
  if (!nameMatches(applicant, member)) {
    return { kind: 'blocked', reason: 'name_mismatch', memberNo: member.member_no };
  }
  // ปิดรับการต่ออายุ: สมาชิกสถานะไม่ปกติทุกคนต่ออายุไม่ได้
  const { block_membership_renewal: renewalClosed } = await getSystemSettings();
  if (renewalClosed) return { kind: 'blocked', reason: 'renewal_closed', memberNo: member.member_no };
  return { kind: 'renewal', memberNo: member.member_no };
}

// ช่องข้อมูลจากใบสมัครที่ใช้แทนข้อมูลเดิมได้ (ไม่รวมประเภท/สถานะสมาชิก ซึ่งระบบกำหนดเอง)
const RENEWABLE_FIELDS = [
  'full_name_th',
  'full_name_en',
  'id_last4',
  'mobile',
  'email',
  'line_id',
  'address',
  'workplace',
  'work_phone',
  'start_date',
  'position',
  'job_category',
  'member_type_other',
  'scientist_reg_no',
  'referees',
  'photo_path',
  'degree_cert_doc',
  'work_cert_doc',
  'fellow_proof_doc',
  'medical_proof_doc',
] as const;

/**
 * ปรับสมาชิกเดิมกลับเป็นสถานะปกติ และเริ่มนับกฎขาดประชุม 4 ครั้งใหม่จากวันนี้
 * ข้อมูลที่กรอกมาในใบสมัครใหม่จะแทนที่ข้อมูลเดิม ช่องที่ไม่ได้กรอกมาใช้ข้อมูลเดิม
 */
export async function renewMembership(memberNo: string, payload?: Partial<CreateMemberInput> | null) {
  const input: UpdateMemberInput = { membership_status: 'Active' };

  if (payload) {
    const source = payload as Record<string, unknown>;
    const target = input as Record<string, unknown>;
    for (const field of RENEWABLE_FIELDS) {
      const value = source[field];
      if (typeof value === 'string' ? value.trim() !== '' : value !== undefined && value !== null) {
        target[field] = typeof value === 'string' ? value.trim() : value;
      }
    }

    // ฟอร์มกลุ่มบางแบบส่งเลข 4 หลักท้ายบัตรมาในชื่ออื่น
    const idLast4 = [source.id_last4, source.idLast4, source.id4Digits]
      .find((v): v is string => typeof v === 'string' && v.trim() !== '');
    if (idLast4) input.id_last4 = idLast4.trim();

    // เลือกตำแหน่งใหม่ที่ไม่ใช่ "อื่นๆ" -> ล้างข้อความตำแหน่งอื่นๆ เดิม
    if (input.job_category && !input.member_type_other) input.member_type_other = null;

    const educations = (payload.educations || []).filter(
      (edu) => (edu.degree && edu.degree.trim() !== '') || (edu.institution && edu.institution.trim() !== '')
    );
    if (educations.length > 0) input.educations = educations;

    // อีเมลใหม่ถูกสมาชิกท่านอื่นใช้ไปแล้วระหว่างรออนุมัติ -> คงอีเมลเดิม (อีเมลต้องไม่ซ้ำ)
    if (input.email) {
      const taken = await prisma.member.findFirst({
        where: { email: { equals: input.email, mode: 'insensitive' }, NOT: { member_no: memberNo } },
        select: { member_no: true },
      });
      if (taken) delete input.email;
    }
  }

  const member = await updateMember(memberNo, input);
  if (!member) throw new Error(`ไม่พบสมาชิกรหัส ${memberNo}`);
  await recordManualStatusOverride(memberNo, 'Active');
  return member;
}

type BlockedRenewal = Extract<RenewalCheckResult, { kind: 'blocked' }>;

export function renewalBlockedCode(result: BlockedRenewal): string {
  if (result.reason === 'renewal_closed') return 'MEMBERSHIP_RENEWAL_CLOSED';
  if (result.reason === 'name_exists') return 'DUPLICATE_MEMBER_NAME';
  return 'DUPLICATE_MEMBER_EMAIL';
}

/**
 * ข้อความแจ้งผู้สมัคร (หน้าสาธารณะ) ไม่ระบุรหัสสมาชิก และไม่แยกว่าบัญชีสถานะปกติหรือชื่อไม่ตรง
 * กันการใช้ตรวจว่าอีเมลนี้เป็นของใครหรือสถานะอะไร
 */
export function renewalBlockedMessage(result: BlockedRenewal, email?: string | null): string {
  if (result.reason === 'name_exists') {
    return `คุณเป็นสมาชิกสมาคมฯ อยู่แล้ว หากเปลี่ยนอีเมลหรือข้อมูลอื่น กรุณาอัปเดตข้อมูลที่ปุ่ม "อัปเดตข้อมูล" ด้านบน หรือติดต่อเจ้าหน้าที่สมาคมฯ`;
  }
  if (result.reason === 'renewal_closed') {
    return `อีเมล ${email} มีบัญชีสมาชิกเดิมอยู่แล้ว ขณะนี้สมาคมฯ ปิดรับการต่ออายุสมาชิก และเปิดรับเฉพาะผู้สมัครสมาชิกใหม่เท่านั้น`;
  }
  return `อีเมล ${email} มีบัญชีสมาชิกในระบบแล้ว หากเป็นอีเมลของท่าน กรุณากรอกชื่อ-นามสกุลให้ตรงกับที่เคยสมัครไว้ หรือติดต่อเจ้าหน้าที่สมาคมฯ`;
}
