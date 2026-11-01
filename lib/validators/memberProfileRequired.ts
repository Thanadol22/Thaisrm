/**
 * ช่องที่ต้องกรอกในฟอร์มข้อมูลสมาชิก (สมัครสมาชิก และแก้ไขข้อมูลในพอร์ทัลสมาชิก)
 * ทุกช่องต้องมีข้อมูล ยกเว้นเลข ว. ซึ่งบังคับเฉพาะตำแหน่ง 1 RM และ 2 Fellow RM (ตำแหน่งอื่นไม่ได้มีทุกคน)
 * หลักฐานรับรองการเป็นแพทย์ซึ่งบังคับเฉพาะตำแหน่ง 1 RM และ 2 Fellow RM
 * และหลักฐานตำแหน่ง Fellow ซึ่งบังคับเฉพาะตำแหน่ง 2 Fellow RM
 * ใช้ร่วมกันทั้งหน้าเว็บและ API เพื่อให้ข้อมูลที่ส่งจากระบบไม่มีช่องว่าง
 */

/** กฎว่าตำแหน่งใดต้องมีเลข ว. อยู่ที่ lib/memberPosition.ts ที่เดียว */
import { MEDICAL_PROOF_LABEL, requiresMedicalProof, requiresScientistLicense, scientistLicenseOf } from '@/lib/memberPosition';
export { requiresMedicalProof, requiresScientistLicense };

export interface MemberProfileFields {
  fullNameTh?: string | null;
  fullNameEn?: string | null;
  mobile?: string | null;
  email?: string | null;
  workplace?: string | null;
  work_start_date?: string | Date | null;
  position?: string | null;
  job_category_other?: string | null;
  scientist_license_no?: string | null;
  photo_url?: string | null;
  work_cert_doc?: string | null;
  degree_cert_doc?: string | null;
  fellow_proof_doc?: string | null;
  medical_proof_doc?: string | null;
  educations?: Array<{ degree?: string | null; institution?: string | null; graduation_year?: string | number | null }> | null;
}

const OTHER_POSITION_VALUES = ['0 อื่นๆ', '0 Other'];

type Lang = 'th' | 'en';

const LABELS = {
  fullNameTh: { th: 'ชื่อ-นามสกุล (ภาษาไทย)', en: 'Full name in Thai' },
  fullNameEn: { th: 'ชื่อ-นามสกุล (ภาษาอังกฤษ)', en: 'Full name in English' },
  mobile: { th: 'เบอร์โทรศัพท์มือถือ', en: 'Mobile number' },
  email: { th: 'อีเมล', en: 'Email' },
  workplace: { th: 'สถานที่ทำงาน', en: 'Workplace' },
  workStartDate: { th: 'วันที่เริ่มปฏิบัติงาน', en: 'Work start date' },
  position: { th: 'ตำแหน่งงาน', en: 'Position' },
  positionOther: { th: 'รายละเอียดตำแหน่งงาน', en: 'Position details' },
  scientistNo: { th: 'เลข ว.', en: 'Scientist registration number' },
  photo: { th: 'รูปถ่ายหน้าตรง', en: 'Portrait photo' },
  workCert: { th: 'หลักฐานใบรับรองการทำงาน', en: 'Work certificate' },
  medicalProof: MEDICAL_PROOF_LABEL,
  fellowProof: { th: 'หลักฐานตำแหน่ง Fellow', en: 'Fellow position proof' },
  educations: { th: 'ประวัติการศึกษา', en: 'Education history' },
  educationRows: { th: 'ประวัติการศึกษา (วุฒิ สถาบัน และปีที่จบให้ครบทุกแถว)', en: 'Education history: degree, institution and year in every row' },
  degreeCert: { th: 'หลักฐานปริญญาบัตร', en: 'Degree certificate' },
} as const;

/** ค่าว่าง รวมถึงค่าที่นำเข้าจากข้อมูลเก่า เช่น '-' หรือ 'null' */
export function isBlankValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (value instanceof Date) return isNaN(value.getTime());
  const s = String(value).trim();
  return s === '' || s === '-' || s.toLowerCase() === 'null';
}

/** ตำแหน่ง 2 Fellow RM ต้องแนบหลักฐานตำแหน่ง Fellow */
export function requiresFellowProof(position: unknown): boolean {
  return String(position ?? '').trim().startsWith('2');
}

/** ชื่อช่องที่ยังไม่มีข้อมูล (ว่าง = ครบ) */
export function missingMemberProfileFields(input: MemberProfileFields, lang: Lang = 'th'): string[] {
  const missing: string[] = [];
  const need = (value: unknown, key: keyof typeof LABELS) => {
    if (isBlankValue(value)) missing.push(LABELS[key][lang]);
  };

  need(input.fullNameTh, 'fullNameTh');
  need(input.fullNameEn, 'fullNameEn');
  need(input.mobile, 'mobile');
  need(input.email, 'email');
  need(input.workplace, 'workplace');
  need(input.work_start_date, 'workStartDate');
  need(input.position, 'position');
  if (OTHER_POSITION_VALUES.includes(String(input.position ?? '').trim())) {
    need(input.job_category_other, 'positionOther');
  }
  if (requiresScientistLicense(input.position)) need(scientistLicenseOf(input.scientist_license_no), 'scientistNo');
  need(input.photo_url, 'photo');
  need(input.work_cert_doc, 'workCert');
  if (requiresMedicalProof(input.position)) need(input.medical_proof_doc, 'medicalProof');
  if (requiresFellowProof(input.position)) need(input.fellow_proof_doc, 'fellowProof');

  // แถวที่ว่างทั้งแถว (กดเพิ่มแล้วไม่ได้กรอก) ไม่ถูกบันทึกอยู่แล้ว จึงไม่นับ
  const educations = (Array.isArray(input.educations) ? input.educations : []).filter(
    (e) => !(isBlankValue(e?.degree) && isBlankValue(e?.institution) && isBlankValue(e?.graduation_year))
  );
  if (educations.length === 0) {
    missing.push(LABELS.educations[lang]);
  } else if (
    educations.some((e) => isBlankValue(e?.degree) || isBlankValue(e?.institution) || isBlankValue(e?.graduation_year))
  ) {
    missing.push(LABELS.educationRows[lang]);
  }
  need(input.degree_cert_doc, 'degreeCert');

  return missing;
}

export function missingFieldsMessage(missing: string[], lang: Lang = 'th'): string {
  return lang === 'th' ? `กรุณากรอกข้อมูลให้ครบ: ${missing.join(', ')}` : `Please complete: ${missing.join(', ')}`;
}

/** ข้อมูลผู้สมัครที่ส่งไปยัง API สมัครสมาชิก (CreateMemberInput) ในรูปแบบที่ใช้ตรวจ */
export function profileFieldsFromCreateInput(app: {
  full_name_th?: string | null;
  full_name_en?: string | null;
  mobile?: string | null;
  email?: string | null;
  workplace?: string | null;
  start_date?: string | null;
  position?: string | null;
  job_category?: string | null;
  member_type_other?: string | null;
  scientist_reg_no?: string | null;
  photo_path?: string | null;
  work_cert_doc?: string | null;
  degree_cert_doc?: string | null;
  fellow_proof_doc?: string | null;
  medical_proof_doc?: string | null;
  educations?: MemberProfileFields['educations'];
}): MemberProfileFields {
  return {
    fullNameTh: app.full_name_th,
    fullNameEn: app.full_name_en,
    mobile: app.mobile,
    email: app.email,
    workplace: app.workplace,
    work_start_date: app.start_date,
    // job_category เก็บค่าที่เลือก ส่วน position เป็นข้อความที่ระบุเองเมื่อเลือกอื่นๆ
    position: app.job_category || app.position,
    job_category_other: app.member_type_other,
    scientist_license_no: app.scientist_reg_no,
    photo_url: app.photo_path,
    work_cert_doc: app.work_cert_doc,
    degree_cert_doc: app.degree_cert_doc,
    fellow_proof_doc: app.fellow_proof_doc,
    medical_proof_doc: app.medical_proof_doc,
    educations: app.educations,
  };
}
