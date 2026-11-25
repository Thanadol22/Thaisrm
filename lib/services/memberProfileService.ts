import prisma from '@/lib/prisma';
import { cleanNameFields } from '@/lib/personName';
import { hasInvalidMemberDoc, MEMBER_DOC_INVALID_MESSAGE } from '@/lib/slipUrl';
import { missingFieldsMessage, missingMemberProfileFields, type MemberProfileFields } from '@/lib/validators/memberProfileRequired';

/**
 * ข้อมูลส่วนตัวที่สมาชิกแก้เองได้ (ช่องเดียวกับฟอร์มสมัครสมาชิก)
 * ใช้ร่วมกันระหว่างหน้า /account และหน้าต่างแก้ไขข้อมูลเดิม (/api/members/profile-update)
 */

export interface MemberProfileEducation {
  edu_id?: string;
  degree: string;
  institution: string;
  graduation_year: string;
}

export interface MemberProfileData {
  member_no: string;
  fullNameTh: string;
  fullNameEn: string;
  mobile: string;
  email: string;
  workplace: string;
  work_start_date: string;
  position: string;
  job_category_other: string;
  scientist_license_no: string;
  photo_url: string;
  degree_cert_doc: string;
  work_cert_doc: string;
  fellow_proof_doc: string;
  medical_proof_doc: string;
  membership_status: string;
  membership_type: string;
  applied_at: string | null;
  educations: MemberProfileEducation[];
  missingFields: string[];
  isProfileComplete: boolean;
}

export async function loadMemberProfile(memberNo: string): Promise<MemberProfileData | null> {
  const m = await prisma.member.findUnique({
    where: { member_no: memberNo },
    include: { member_educations: { orderBy: { graduation_year: 'desc' } } },
  });
  if (!m) return null;

  const educations = m.member_educations.map((e) => ({
    edu_id: e.edu_id.toString(),
    degree: e.degree || '',
    institution: e.institution || '',
    graduation_year: e.graduation_year || '',
  }));
  const missingFields = missingMemberProfileFields({ ...m, educations });

  return {
    member_no: m.member_no,
    fullNameTh: m.fullNameTh || '',
    fullNameEn: m.fullNameEn || '',
    mobile: m.mobile || '',
    email: m.email || '',
    workplace: m.workplace || '',
    work_start_date: m.work_start_date ? m.work_start_date.toISOString().split('T')[0] : '',
    position: m.position || '',
    job_category_other: m.job_category_other || '',
    scientist_license_no: m.scientist_license_no || '',
    photo_url: m.photo_url || '',
    degree_cert_doc: m.degree_cert_doc || '',
    work_cert_doc: m.work_cert_doc || '',
    fellow_proof_doc: m.fellow_proof_doc || '',
    medical_proof_doc: m.medical_proof_doc || '',
    membership_status: m.membership_status || '',
    membership_type: m.membership_type || '',
    applied_at: m.applied_at ? m.applied_at.toISOString() : null,
    educations,
    missingFields,
    isProfileComplete: missingFields.length === 0,
  };
}

export type ProfileUpdateResult =
  | { ok: true }
  | { ok: false; status: number; message: string; missingFields?: string[] };

const text = (v: unknown) => (v === undefined ? undefined : v ? String(v).trim() : null);

type EducationInput = { degree?: unknown; institution?: unknown; graduation_year?: unknown };

/** ข้อมูลที่หน้าเว็บส่งมา (ใช้เฉพาะช่องที่สมาชิกแก้เองได้) */
export type MemberProfileInput = {
  [K in Exclude<keyof MemberProfileData, 'educations'>]?: unknown;
} & { educations?: unknown };

/**
 * บันทึกข้อมูลส่วนตัว (ไม่รวมการเปลี่ยนอีเมล ซึ่งต้องยืนยันอีเมลใหม่แยกต่างหาก ยกเว้นส่ง options.email มาเอง)
 * ทุกช่องต้องมีข้อมูล ตามกฎเดียวกับการสมัครสมาชิก
 */
export async function updateMemberProfile(
  memberNo: string,
  rawBody: MemberProfileInput,
  options: { email?: string } = {}
): Promise<ProfileUpdateResult> {
  const body = cleanNameFields(rawBody);
  const rawEducations: EducationInput[] | null = Array.isArray(body.educations)
    ? body.educations.filter((e): e is EducationInput => Boolean(e) && typeof e === 'object')
    : null;
  const current = await prisma.member.findUnique({
    where: { member_no: memberNo },
    select: { email: true, photo_url: true, degree_cert_doc: true, work_cert_doc: true, fellow_proof_doc: true, medical_proof_doc: true },
  });
  if (!current) return { ok: false, status: 404, message: 'ไม่พบข้อมูลสมาชิกในระบบ' };
  if (hasInvalidMemberDoc(body, current)) return { ok: false, status: 400, message: MEMBER_DOC_INVALID_MESSAGE };

  // ตัวตรวจช่องว่างรับค่าชนิดใดก็ได้ (ตรวจด้วย isBlankValue)
  const missing = missingMemberProfileFields({
    ...body,
    educations: rawEducations,
    email: options.email ?? current.email,
  } as MemberProfileFields);
  if (missing.length > 0) {
    return { ok: false, status: 400, message: missingFieldsMessage(missing), missingFields: missing };
  }

  let workStartDate: Date | null = null;
  if (body.work_start_date) {
    const d = new Date(String(body.work_start_date));
    if (!isNaN(d.getTime())) workStartDate = d;
  }

  // แถวที่ว่างทั้งวุฒิและสถาบันไม่บันทึก
  const educations = rawEducations?.filter((e) => e.degree || e.institution) ?? null;

  await prisma.$transaction(async (tx) => {
    await tx.member.update({
      where: { member_no: memberNo },
      data: {
        email: options.email,
        fullNameTh: body.fullNameTh ? String(body.fullNameTh).trim() : undefined,
        fullNameEn: text(body.fullNameEn),
        mobile: text(body.mobile),
        workplace: text(body.workplace),
        work_start_date: workStartDate,
        position: text(body.position),
        job_category_other: text(body.job_category_other),
        scientist_license_no: text(body.scientist_license_no),
        photo_url: text(body.photo_url),
        degree_cert_doc: text(body.degree_cert_doc),
        work_cert_doc: text(body.work_cert_doc),
        fellow_proof_doc: text(body.fellow_proof_doc),
        medical_proof_doc: text(body.medical_proof_doc),
      },
    });

    if (educations) {
      await tx.member_educations.deleteMany({ where: { member_no: memberNo } });
      if (educations.length > 0) {
        await tx.member_educations.createMany({
          data: educations.map((e) => ({
            member_no: memberNo,
            degree: String(e.degree || '').trim(),
            institution: String(e.institution || '').trim(),
            graduation_year: e.graduation_year ? String(e.graduation_year).trim() : null,
          })),
        });
      }
    }
  });

  return { ok: true };
}
