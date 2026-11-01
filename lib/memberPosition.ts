/**
 * กฎกลางของตำแหน่ง / กลุ่มวิชาชีพ — ใช้ได้ทั้งหน้าเว็บและเซิร์ฟเวอร์ (ไม่มีการเรียกฐานข้อมูล)
 * ทุกจุดที่อ่านตำแหน่ง (ทะเบียนสมาชิก บิลลงทะเบียน รายงาน) ต้องตีความผ่านฟังก์ชันในไฟล์นี้
 *
 * ค่ามาตรฐานคือ JOB_CATEGORIES เช่น "1 RM", "2 Fellow RM", "0 อื่นๆ" (อื่นๆ เก็บรายละเอียดแยก)
 * ข้อมูลเก่ามีหลายรูปแบบ เช่น "RM", "Fellow RM", "ART Nurse", "1 RM (แพทย์เวชศาสตร์การเจริญพันธุ์)"
 */
import { JOB_CATEGORIES, MemberType } from '@/types/member';

export type PositionCode = (typeof JOB_CATEGORIES)[number];
export const OTHER_POSITION_CODE: PositionCode = '0 อื่นๆ';

/** ตำแหน่งที่ตีความแล้ว: code = ค่ามาตรฐาน, other = รายละเอียดเมื่อเป็น "0 อื่นๆ" */
export interface ResolvedPosition {
  type: MemberType;
  code: PositionCode;
  other: string;
}

const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** คำว่า "อื่นๆ" ที่เลือกจากรายการ (ไม่ใช่รายละเอียดที่กรอกเอง) */
export function isOtherPositionWord(value: unknown): boolean {
  return /^(0\s*)?(อื่นๆ|other)$/i.test(text(value));
}

/**
 * แปลงข้อความตำแหน่งเป็นกลุ่มวิชาชีพ ค่าว่างคืน null
 * รองรับเลขนำหน้า ("1 RM", "2 Fellow RM (แพทย์ประจำบ้านต่อยอด RM)") และชื่อแบบเก่า ("RM", "ART Nurse")
 */
export function positionTypeOf(value: unknown): MemberType | null {
  if (typeof value === 'number') return value in MemberType ? (value as MemberType) : MemberType.OTHER;
  const s = text(value);
  if (!s) return null;
  const lead = s.match(/^(\d)(?:\s|$)/);
  if (lead) {
    const n = Number(lead[1]);
    return n in MemberType ? (n as MemberType) : MemberType.OTHER;
  }
  const lower = s.toLowerCase();
  if (lower.includes('fellow')) return MemberType.FELLOW_RM;
  if (lower === 'rm' || lower.includes('ob-gyn') || lower.includes('obgyn')) return MemberType.RM;
  if (lower.includes('embryo')) return MemberType.EMBRYOLOGIST;
  if (lower.includes('andrology') || lower === 'technologist sa') return MemberType.TECHNOLOGIST_ANDROLOGY;
  if (lower.includes('pgt') || lower.includes('genetic')) return MemberType.MOLECULAR_GENETICIST;
  if (lower.includes('nurse')) return MemberType.NURSE;
  return MemberType.OTHER;
}

/** ค่ามาตรฐานของกลุ่มวิชาชีพ เช่น MemberType.RM → "1 RM" */
export function positionCodeOf(type: MemberType): PositionCode {
  return JOB_CATEGORIES.find((c) => c.startsWith(`${type} `)) ?? OTHER_POSITION_CODE;
}

/** ตีความข้อความตำแหน่งหนึ่งค่า ข้อความที่ไม่ตรงกลุ่มใดเป็น "0 อื่นๆ" โดยเก็บข้อความเดิมเป็นรายละเอียด */
export function resolvePosition(value: unknown, otherText?: unknown): ResolvedPosition | null {
  const type = positionTypeOf(value);
  if (type === null) return null;
  const s = text(value);
  const other = type === MemberType.OTHER ? text(otherText) || (isOtherPositionWord(s) ? '' : s) : '';
  return { type, code: positionCodeOf(type), other };
}

/** ตำแหน่งในทะเบียนสมาชิก: position ก่อน ถ้าว่างใช้ job_category (ข้อมูลนำเข้าเดิม) */
export function memberPositionOf(member: {
  position?: string | null;
  job_category?: string | null;
  job_category_other?: string | null;
} | null | undefined): ResolvedPosition | null {
  if (!member) return null;
  return resolvePosition(text(member.position) || text(member.job_category), member.job_category_other);
}

/**
 * ตำแหน่งที่เลือกในฟอร์มลงทะเบียน (รายการในบิล)
 * ฟอร์มรายบุคคลเก็บ positionCode = ค่าที่เลือก, position = ข้อความแสดงผล
 * ฟอร์มกลุ่มรุ่นเก่าเก็บสลับกัน (position = "อื่นๆ", positionCode = รายละเอียด) จึงต้องรองรับทั้งสองแบบ
 */
export function registrationPositionOf(
  entry: { position?: unknown; positionCode?: unknown; isFellow?: unknown; priceTier?: unknown } | null | undefined
): ResolvedPosition | null {
  if (!entry) return null;
  // แอดมินติ๊กลงทะเบียนแบบ fellow = ตำแหน่ง 2 Fellow RM
  if (entry.isFellow === true || entry.priceTier === 'fellow') return resolvePosition(positionCodeOf(MemberType.FELLOW_RM));
  const code = text(entry.positionCode);
  const shown = text(entry.position);
  if (!code && !shown) return null;
  // ฝั่งใดเป็นคำว่า "อื่นๆ" อีกฝั่งคือรายละเอียด
  if (isOtherPositionWord(code)) return resolvePosition(OTHER_POSITION_CODE, isOtherPositionWord(shown) ? '' : shown);
  if (isOtherPositionWord(shown)) return resolvePosition(OTHER_POSITION_CODE, code);
  // ใช้ค่าที่ตรงกลุ่มวิชาชีพก่อน (ค่าที่เลือก) แล้วจึงใช้ข้อความแสดงผล
  const fromCode = resolvePosition(code);
  const fromShown = resolvePosition(shown);
  if (fromCode && fromCode.type !== MemberType.OTHER) return fromCode;
  if (fromShown && fromShown.type !== MemberType.OTHER) return fromShown;
  return fromShown || fromCode;
}

/**
 * ตำแหน่งครบถ้วนพอใช้ลงทะเบียน: มีกลุ่มวิชาชีพ และถ้าเป็น "0 อื่นๆ" ต้องมีรายละเอียด
 * ทุกช่องทางลงทะเบียนที่ผู้ใช้กรอกเองต้องบังคับด้วยเงื่อนไขนี้ (ยกเว้นแอดมินที่อาจไม่มีข้อมูลตำแหน่ง)
 */
export function isCompletePosition(p: ResolvedPosition | null | undefined): p is ResolvedPosition {
  return Boolean(p) && (p!.type !== MemberType.OTHER || Boolean(p!.other));
}

/** ค่าที่ตีความแล้ว (ไม่ใช่ข้อความตำแหน่งดิบ) */
function isResolvedPosition(value: unknown): value is ResolvedPosition {
  return typeof value === 'object' && value !== null && 'type' in value && 'code' in value;
}

/**
 * ตำแหน่ง 1 RM และ 2 Fellow RM (แพทย์) ต้องมีเลข ว. ใบอนุญาตประกอบวิชาชีพเวชกรรม (ตำแหน่งอื่นไม่ได้มีทุกคน)
 * เก็บในคอลัมน์ members.scientist_license_no ช่องเดียวกับเลขใบประกอบวิชาชีพของตำแหน่งอื่น
 * รับได้ทั้งข้อความตำแหน่ง ค่ามาตรฐาน และ ResolvedPosition — ทุกช่องทางต้องใช้กฎนี้ร่วมกัน
 */
export function requiresScientistLicense(value: unknown): boolean {
  const type = isResolvedPosition(value) ? value.type : positionTypeOf(value);
  return type === MemberType.RM || type === MemberType.FELLOW_RM;
}

/**
 * ตำแหน่งที่แสดงช่องเลข ว. ในฟอร์ม: แพทย์ (บังคับกรอก ตาม requiresScientistLicense) และ "0 อื่นๆ" (กรอกหรือไม่ก็ได้)
 * ทุกฟอร์มต้องใช้กฎนี้ร่วมกับ requiresScientistLicense เพื่อแยกว่าบังคับหรือไม่
 */
export function showsScientistLicense(value: unknown): boolean {
  const type = isResolvedPosition(value) ? value.type : positionTypeOf(value);
  return type === MemberType.RM || type === MemberType.FELLOW_RM || type === MemberType.OTHER;
}

/**
 * ตำแหน่ง 1 RM และ 2 Fellow RM ต้องแนบหลักฐานรับรองการเป็นแพทย์ (members.medical_proof_doc)
 * กลุ่มตำแหน่งเดียวกับที่บังคับเลข ว.
 */
export function requiresMedicalProof(value: unknown): boolean {
  return requiresScientistLicense(value);
}

/** ชื่อช่องหลักฐานรับรองการเป็นแพทย์ — ทุกหน้าและข้อความแจ้งเตือนต้องใช้ค่านี้ */
export const MEDICAL_PROOF_LABEL = { th: 'หลักฐานรับรองการเป็นแพทย์', en: 'Proof of medical licensure' } as const;
export const MEDICAL_PROOF_HINT = {
  th: 'เช่น ใบอนุญาตประกอบวิชาชีพเวชกรรม หรือบัตรสมาชิกแพทยสภา',
  en: 'e.g. medical license or Medical Council membership card',
} as const;

/** คำอธิบายช่องเลข ว. ของตำแหน่ง "0 อื่นๆ" ซึ่งไม่บังคับกรอก */
export const OPTIONAL_LICENSE_HINT = {
  th: 'ไม่บังคับ กรอกเมื่อมีเลขใบประกอบวิชาชีพ',
  en: 'Optional. Fill in if you hold a professional license.',
} as const;

/** เลขใบประกอบวิชาชีพ (เลข ว.) ที่ใช้ได้จริง ค่าว่างหรือค่าที่นำเข้าจากข้อมูลเก่า ("-", "null") คืนค่าว่าง */
export function scientistLicenseOf(value: unknown): string {
  const s = text(value);
  return s === '-' || s.toLowerCase() === 'null' ? '' : s;
}

/**
 * ตำแหน่งนี้ต้องมีเลข ว. แต่ยังไม่มีสักค่า
 * ส่งค่าที่ใช้เทียบได้หลายแหล่ง เช่น ค่าที่กรอกในฟอร์ม และค่าที่มีอยู่ในทะเบียนสมาชิก
 */
export function missingScientistLicense(position: unknown, ...licenses: unknown[]): boolean {
  return requiresScientistLicense(position) && !licenses.some((v) => scientistLicenseOf(v));
}

/** ชื่อช่องเลข ว. ของแพทย์ (ตำแหน่ง 1 RM / 2 Fellow RM) — ทุกหน้าและข้อความแจ้งเตือนต้องใช้ค่านี้ */
export const MEDICAL_LICENSE_LABEL = { th: 'เลข ว.', en: 'Medical license number' } as const;
export const MEDICAL_LICENSE_PLACEHOLDER = { th: 'เช่น ว.12345', en: 'e.g. 12345' } as const;
/**
 * ชื่อช่องเดียวกันเมื่อเป็นตำแหน่งอื่น — ใช้เฉพาะหน้าแอดมิน
 * ช่องทางสมัครและลงทะเบียนแสดงช่องนี้ผ่าน PositionSelect ตาม showsScientistLicense (RM / Fellow RM บังคับ, อื่นๆ ไม่บังคับ)
 */
export const PROFESSIONAL_LICENSE_LABEL = { th: 'เลขที่ใบประกอบวิชาชีพ', en: 'Professional license number' } as const;

/** ชื่อช่องในหน้าที่แสดงได้ทุกตำแหน่ง (หน้าแอดมิน) */
export const LICENSE_FIELD_LABEL_TH = `${MEDICAL_LICENSE_LABEL.th} หรือ${PROFESSIONAL_LICENSE_LABEL.th}`;

/** ข้อความแจ้งเมื่อแพทย์ RM / Fellow RM ยังไม่กรอกเลข ว. */
export const MEDICAL_LICENSE_REQUIRED_MESSAGE = `ตำแหน่ง RM และ Fellow RM ต้องกรอก${MEDICAL_LICENSE_LABEL.th}`;

/** ข้อความแสดงตำแหน่ง เช่น "1 RM" หรือ "0 อื่นๆ — MFM" */
export function positionLabel(p: ResolvedPosition | null | undefined): string {
  if (!p) return '';
  return p.type === MemberType.OTHER && p.other ? `${p.code} — ${p.other}` : p.code;
}
