import prisma from '@/lib/prisma';
import QRCode from 'qrcode';
import { recordManualStatusOverride } from '@/lib/services/membershipStatusService';
import { sanitizeMemberInput, sanitizeString } from '@/lib/validators/memberValidator';
import {
  Member,
  MemberEducation,
  CreateMemberInput,
  UpdateMemberInput,
  MemberQueryParams,
  MemberType,
  MEMBER_TYPE_LABELS,
  MemberStats,
} from '@/types/member';


/**
 * ฟังก์ชันช่วยแปลงค่า job_category (เช่น "RM", "Embryologist", "1") เป็น MemberType Enum
 */
export function parseJobCategoryToMemberType(jobCat: string | number | null | undefined): MemberType | null {
  if (jobCat === null || jobCat === undefined || jobCat === '') return null;
  if (typeof jobCat === 'number') return jobCat as MemberType;
  const str = String(jobCat).trim();
  if (/^\d+$/.test(str)) {
    const num = parseInt(str, 10);
    return num in MEMBER_TYPE_LABELS ? (num as MemberType) : MemberType.OTHER;
  }
  const lower = str.toLowerCase();
  if (lower === 'rm' || lower.includes('ob-gyn') || lower.includes('obgyn')) return MemberType.RM;
  if (lower.includes('fellow')) return MemberType.FELLOW_RM;
  if (lower.includes('embryo')) return MemberType.EMBRYOLOGIST;
  if (lower.includes('andrology') || lower === 'technologist sa') return MemberType.TECHNOLOGIST_ANDROLOGY;
  if (lower.includes('pgt') || lower.includes('genetic')) return MemberType.MOLECULAR_GENETICIST;
  if (lower.includes('nurse')) return MemberType.NURSE;
  return MemberType.OTHER;
}

/**
 * Format Prisma Member Model to Frontend/API Safe DTO (Handles BigInt & Dates)
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toMemberDto(member: any): Member {
  const memberNo = member.member_no ? String(member.member_no).padStart(4, '0') : '';
  const memberId = member.id ? member.id.toString() : memberNo;
  const rawJobCategory = member.job_category ?? null;
  const memberType = parseJobCategoryToMemberType(rawJobCategory);

  // ตำแหน่ง: หากไม่มีค่า position ให้ดึงจาก job_category หรือประเภทสมาชิกอัตโนมัติ
  const resolvedPosition =
    member.position && member.position.trim() !== ''
      ? member.position
      : rawJobCategory
      ? (MEMBER_TYPE_LABELS[memberType as MemberType] || rawJobCategory)
      : null;

  return {
    member_id: memberId,
    member_no: memberNo,
    code: memberNo,
    membership_no: memberNo,
    full_name_th: member.fullNameTh || '',
    full_name_en: member.fullNameEn ?? null,
    id_last4: member.idLast4 ?? null,
    mobile: member.mobile ?? null,
    email: member.email ?? null,
    line_id: member.lineId ?? null,
    address: member.address ?? null,
    workplace: member.workplace ?? null,
    work_phone: member.work_phone ?? null,
    start_date: member.work_start_date ? new Date(member.work_start_date).toISOString().split('T')[0] : null,
    position: resolvedPosition,
    job_category: rawJobCategory,
    member_type: memberType,
    member_type_other: member.job_category_other ?? (memberType === MemberType.OTHER ? rawJobCategory : null),
    scientist_reg_no: member.scientist_license_no ?? null,
    scientist_reg_nw: null,
    referees: member.referees ?? null,
    membership_status: member.membership_status ?? 'Active',
    membership_type: member.membership_type ?? 'Regular',
    expire_date: member.expire_date ? new Date(member.expire_date).toISOString().split('T')[0] : null,
    photo_path: member.photo_url ?? null,
    degree_cert_doc: member.degree_cert_doc ?? null,
    work_cert_doc: member.work_cert_doc ?? null,
    fellow_proof_doc: member.fellow_proof_doc ?? null,
    qr_code_path: member.qr_code_image_url ?? null,
    created_at: member.applied_at ? new Date(member.applied_at).toISOString() : new Date().toISOString(),
    updated_at: member.applied_at ? new Date(member.applied_at).toISOString() : new Date().toISOString(),
    educations: Array.isArray(member.member_educations)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? member.member_educations.map((edu: any, idx: number): MemberEducation => ({
          education_id: edu.edu_id ? edu.edu_id.toString() : undefined,
          member_id: edu.member_no || memberNo,
          degree: edu.degree ?? null,
          institution: edu.institution ?? null,
          graduation_year: edu.graduation_year ? (isNaN(Number(edu.graduation_year)) ? undefined : Number(edu.graduation_year)) : null,
          display_order: idx + 1,
        }))
      : undefined,
  };
}

/**
 * ดึงเลขรหัสสมาชิก (member_no) ถัดไปจากค่าสูงสุดที่มีอยู่ในปัจจุบัน (Hybrid Auto-Sync Sequence)
 * ช่วยให้รันเลขต่อจากข้อมูลล่าสุดเสมอ แม้ว่าจะมีการลบข้อมูลออกไป
 */
export async function getNextMemberCodes(): Promise<{ member_no: string }> {
  try {
    const rawResult = await prisma.$queryRaw<Array<{ max_no: number | bigint | string | null }>>`
      SELECT COALESCE(MAX(CAST(member_no AS INTEGER)), 0) AS max_no 
      FROM members 
      WHERE member_no ~ '^[0-9]+$'
    `;

    const maxNo = Number(rawResult?.[0]?.max_no) || 0;
    const nextVal = maxNo + 1;
    const nextMemberNo = String(nextVal).padStart(4, '0');

    // Sync PostgreSQL sequence member_no_seq ให้สอดคล้องกับค่าล่าสุด
    try {
      if (maxNo > 0) {
        await prisma.$executeRaw`SELECT setval('member_no_seq', ${maxNo}, true)`;
      } else {
        await prisma.$executeRaw`SELECT setval('member_no_seq', 1, false)`;
      }
    } catch {
      // หากยังไม่มี sequence หรือ error ให้ข้ามการ sync sequence
    }

    return { member_no: nextMemberNo };
  } catch (error) {
    console.warn('Query max member_no failed, falling back to count:', error);
    const count = await prisma.member.count();
    const nextNum = (count + 1).toString().padStart(4, '0');
    return { member_no: nextNum };
  }
}

/**
 * ซิงค์ Sequence ของตาราง member_educations ให้ตรงกับค่า MAX(edu_id)
 * เพื่อป้องกันปัญหา Primary Key Collision (edu_id unique constraint error)
 */
export async function syncEducationSequence(): Promise<void> {
  try {
    const rawResult = await prisma.$queryRaw<Array<{ max_id: bigint | number | null }>>`
      SELECT COALESCE(MAX(edu_id), 0) AS max_id FROM member_educations
    `;
    const maxId = Number(rawResult?.[0]?.max_id || 0);
    if (maxId > 0) {
      await prisma.$executeRawUnsafe(`SELECT setval('member_educations_edu_id_seq', ${maxId}, true)`);
    }
  } catch {
    // ignore if sequence does not exist or permission denied
  }
}

/**
 * สร้าง QR Code ในรูปแบบ Data URL (Base64)
 */
export async function generateQrCode(text: string): Promise<string> {
  try {
    return await QRCode.toDataURL(text, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 300,
      color: {
        dark: '#000000',
        light: '#ffffff',
      },
    });
  } catch (err) {
    console.error('QR Code Generation error:', err);
    return '';
  }
}

let statsCache: { data: MemberStats; timestamp: number } | null = null;
const STATS_CACHE_TTL_MS = 20000; // 20 seconds cache

export function invalidateMemberStatsCache() {
  statsCache = null;
}

/**
 * สถิติภาพรวมสมาชิกทั้งหมดจากฐานข้อมูล (Total, Regular, Lifelong, Active, Inactive)
 * ปรับปรุงให้รัน Single SQL Aggregation Query เพียง 1 รอบ แทนการยิง 5 queries แยกกัน
 */
export async function getMemberStats(): Promise<MemberStats> {
  const now = Date.now();
  if (statsCache && now - statsCache.timestamp < STATS_CACHE_TTL_MS) {
    return statsCache.data;
  }

  try {
    const rows = await prisma.$queryRaw<Array<{
      total: bigint | number;
      regular_count: bigint | number;
      lifelong_count: bigint | number;
      active_count: bigint | number;
      inactive_count: bigint | number;
    }>>`
      SELECT
        COUNT(*)::integer AS total,
        COUNT(CASE WHEN LOWER(COALESCE(membership_type, 'Regular')) = 'regular' OR membership_type IS NULL OR membership_type = '' THEN 1 END)::integer AS regular_count,
        COUNT(CASE WHEN LOWER(membership_type) = 'lifelong' THEN 1 END)::integer AS lifelong_count,
        COUNT(CASE WHEN LOWER(COALESCE(membership_status, 'Active')) = 'active' OR membership_status IS NULL OR membership_status = '' THEN 1 END)::integer AS active_count,
        COUNT(CASE WHEN LOWER(membership_status) = 'inactive' THEN 1 END)::integer AS inactive_count
      FROM members
    `;

    const row = rows?.[0];
    const stats: MemberStats = {
      total: Number(row?.total || 0),
      regular_count: Number(row?.regular_count || 0),
      lifelong_count: Number(row?.lifelong_count || 0),
      active_count: Number(row?.active_count || 0),
      inactive_count: Number(row?.inactive_count || 0),
    };

    statsCache = { data: stats, timestamp: now };
    return stats;
  } catch (err) {
    console.warn('Optimized member stats query failed, falling back to count:', err);
    const total = await prisma.member.count();
    return {
      total,
      regular_count: 0,
      lifelong_count: 0,
      active_count: total,
      inactive_count: 0,
    };
  }
}

/**
 * 1. สร้างสมาชิกใหม่ (Create Member) พร้อมประวัติการศึกษาและ QR Code
 */
export async function createMember(rawInput: CreateMemberInput): Promise<Member> {
  const input = sanitizeMemberInput(rawInput);

  // ดึงรหัสสมาชิกอัตโนมัติ (เช่น 1283)
  const { member_no } = await getNextMemberCodes();

  // Parse start_date if provided
  const parsedStartDate = input.start_date ? new Date(input.start_date) : null;

  // Generate QR Code data URL
  let qrCodeUrl: string | null = null;
  try {
    qrCodeUrl = await generateQrCode(member_no);
  } catch (qrErr) {
    console.warn('Failed to generate QR Code:', qrErr);
  }

  // Calculate default 1-year expire date for Regular membership
  const defaultExpireDate = new Date();
  defaultExpireDate.setFullYear(defaultExpireDate.getFullYear() + 1);

  // Filter valid educations (having at least degree or institution)
  const validEducations = (input.educations || []).filter(
    (edu) => (edu.degree && edu.degree.trim() !== '') || (edu.institution && edu.institution.trim() !== '')
  );

  const newMember = await prisma.member.create({
    data: {
      member_no,
      fullNameTh: input.full_name_th,
      fullNameEn: input.full_name_en || null,
      idLast4: input.id_last4 || null,
      mobile: input.mobile || null,
      email: input.email || null,
      lineId: input.line_id || null,
      address: input.address || null,
      workplace: input.workplace || null,
      work_phone: input.work_phone || null,
      work_start_date: parsedStartDate,
      position: input.position || null,
      job_category: input.job_category || (input.member_type !== undefined && input.member_type !== null ? (MEMBER_TYPE_LABELS[input.member_type as MemberType] || String(input.member_type)) : null),
      job_category_other: input.member_type_other || null,
      scientist_license_no: input.scientist_reg_no || null,
      username: input.email || member_no,
      password_hash: null,
      referees: input.referees || null,
      photo_url: input.photo_path || null,
      id_card_doc: null,
      degree_cert_doc: input.degree_cert_doc || null,
      work_cert_doc: input.work_cert_doc || null,
      fellow_proof_doc: input.fellow_proof_doc || null,
      membership_status: input.membership_status || 'Active',
      membership_type: input.membership_type || 'Regular',
      applied_at: new Date(),
      expire_date: defaultExpireDate,
      special_expire_date: null,
      qr_code_data: { member_no },
      qr_code_image_url: null,
      member_educations: validEducations.length > 0
        ? {
            create: validEducations.map((edu) => ({
              degree: edu.degree || '',
              institution: edu.institution || '',
              graduation_year: edu.graduation_year ? String(edu.graduation_year) : null,
            })),
          }
        : undefined,
    },
    include: {
      member_educations: true,
    },
  });

  invalidateMemberStatsCache();
  return toMemberDto(newMember);
}

/**
 * 2. ค้นหาและดึงรายการสมาชิก (Search, Filter, Pagination)
 */
export async function getMembers(params: MemberQueryParams = {}) {
  const page = Math.max(1, Number(params.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(params.limit) || 20));
  const skip = (page - 1) * limit;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const where: any = {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const andConditions: any[] = [];

  // ค้นหาตามคำค้นหา (ทำความสะอาดข้อความเพื่อความปลอดภัย)
  if (params.search && params.search.trim() !== '') {
    const searchClean = sanitizeString(params.search);
    if (searchClean !== '') {
      andConditions.push({
        OR: [
          { fullNameTh: { contains: searchClean, mode: 'insensitive' } },
          { fullNameEn: { contains: searchClean, mode: 'insensitive' } },
          { member_no: { contains: searchClean, mode: 'insensitive' } },
          { mobile: { contains: searchClean, mode: 'insensitive' } },
          { email: { contains: searchClean, mode: 'insensitive' } },
          { workplace: { contains: searchClean, mode: 'insensitive' } },
          { position: { contains: searchClean, mode: 'insensitive' } },
          { job_category: { contains: searchClean, mode: 'insensitive' } },
        ],
      });
    }
  }

  // กรองตามตำแหน่ง / สาขาวิชาชีพ (Job Category / Member Type)
  const filterCat = params.job_category || (params.member_type !== undefined ? String(params.member_type) : undefined);
  if (
    filterCat !== undefined &&
    filterCat !== '' &&
    filterCat !== null &&
    filterCat !== 'all'
  ) {
    const val = filterCat.trim();
    if (val === '1' || val.toLowerCase() === 'rm') {
      andConditions.push({
        OR: [
          { job_category: '1' },
          { job_category: { equals: 'RM', mode: 'insensitive' } },
          { job_category: { contains: 'OB-GYN', mode: 'insensitive' } },
        ],
      });
    } else if (val === '2' || val.toLowerCase().includes('fellow')) {
      andConditions.push({
        OR: [
          { job_category: '2' },
          { job_category: { contains: 'Fellow', mode: 'insensitive' } },
        ],
      });
    } else if (val === '3' || val.toLowerCase().includes('embryo')) {
      andConditions.push({
        OR: [
          { job_category: '3' },
          { job_category: { contains: 'Embryo', mode: 'insensitive' } },
        ],
      });
    } else if (val === '4' || val.toLowerCase().includes('andrology')) {
      andConditions.push({
        OR: [
          { job_category: '4' },
          { job_category: { contains: 'Andrology', mode: 'insensitive' } },
          { job_category: { contains: 'SA', mode: 'insensitive' } },
        ],
      });
    } else if (val === '5' || val.toLowerCase().includes('genetic') || val.toLowerCase().includes('pgt')) {
      andConditions.push({
        OR: [
          { job_category: '5' },
          { job_category: { contains: 'PGT', mode: 'insensitive' } },
          { job_category: { contains: 'Genetic', mode: 'insensitive' } },
        ],
      });
    } else if (val === '6' || val.toLowerCase().includes('nurse')) {
      andConditions.push({
        OR: [
          { job_category: '6' },
          { job_category: { contains: 'Nurse', mode: 'insensitive' } },
        ],
      });
    } else if (val === '0' || val.toLowerCase().includes('other')) {
      andConditions.push({
        OR: [
          { job_category: '0' },
          { job_category: { contains: 'Other', mode: 'insensitive' } },
          { job_category: { contains: 'อื่นๆ', mode: 'insensitive' } },
          { job_category: { contains: 'Technician', mode: 'insensitive' } },
        ],
      });
    } else {
      andConditions.push({
        job_category: { contains: val, mode: 'insensitive' }
      });
    }
  }

  // กรองตามประเภทสมาชิก (Regular / Lifelong)
  if (params.membership_type && params.membership_type !== 'all') {
    andConditions.push({
      membership_type: { equals: params.membership_type, mode: 'insensitive' }
    });
  }

  // กรองตามสถานะสมาชิก (Active / Inactive)
  if (params.membership_status && params.membership_status !== 'all' && params.membership_status.trim() !== '') {
    andConditions.push({
      membership_status: { equals: params.membership_status, mode: 'insensitive' }
    });
  }

  if (andConditions.length > 0) {
    where.AND = andConditions;
  }

  // การจัดเรียงเริ่มต้น: รหัสสมาชิกล่าสุด (มากไปน้อย) (member_no desc)
  const sortBy = params.sort_by || 'member_no';
  const order = params.order || 'desc';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const orderBy: any = {};
  if (sortBy === 'created_at') orderBy.applied_at = order;
  else if (sortBy === 'full_name_th') orderBy.fullNameTh = order;
  else if (sortBy === 'member_no' || sortBy === 'code' || sortBy === 'membership_no') orderBy.member_no = order;
  else orderBy.member_no = 'asc';

  const [total, members, stats] = await Promise.all([
    prisma.member.count({ where }),
    prisma.member.findMany({
      where,
      skip,
      take: limit,
      orderBy,
      include: {
        member_educations: true,
      },
    }),
    getMemberStats(),
  ]);

  return {
    data: members.map(toMemberDto),
    stats,
    pagination: {
      total,
      page,
      limit,
      total_pages: Math.ceil(total / limit) || 1,
    },
  };

}

/**
 * 3. ดึงข้อมูลสมาชิกระบุ ID หรือ member_no
 */
export async function getMemberById(id: string | number | bigint): Promise<Member | null> {
  const strId = String(id).trim();

  let member = await prisma.member.findFirst({
    where: {
      OR: [
        { member_no: strId },
        { member_no: strId.padStart(4, '0') },
        { member_no: strId.replace(/^0+/, '') },
      ],
    },
    include: {
      member_educations: true,
    },
  });

  if (!member && /^\d+$/.test(strId)) {
    try {
      member = await prisma.member.findFirst({
        where: { id: BigInt(strId) },
        include: {
          member_educations: true,
        },
      });
    } catch {
      // ignore
    }
  }

  if (!member) return null;
  return toMemberDto(member);
}

/**
 * 4. ค้นหาหรือตรวจสอบสมาชิกด้วย member_no (สำหรับสแกน QR)
 */
export async function getMemberByCodeOrNo(identifier: string): Promise<Member | null> {
  const trimmed = sanitizeString(identifier);
  if (!trimmed) return null;

  const member = await prisma.member.findFirst({
    where: {
      OR: [
        { member_no: trimmed },
        { member_no: trimmed.padStart(4, '0') },
        { member_no: trimmed.replace(/^0+/, '') },
      ],
    },
    include: {
      member_educations: true,
    },
  });

  if (!member) return null;
  return toMemberDto(member);
}

/**
 * 5. อัปเดตข้อมูลสมาชิก (Update Member)
 */
export async function updateMember(id: string | number | bigint, rawInput: UpdateMemberInput): Promise<Member | null> {
  const strId = String(id).trim();
  const input = sanitizeMemberInput(rawInput);

  // ตรวจสอบว่ามีสมาชิกนี้อยู่หรือไม่
  let existing = await prisma.member.findFirst({
    where: {
      OR: [
        { member_no: strId },
        { member_no: strId.padStart(4, '0') },
        { member_no: strId.replace(/^0+/, '') },
      ],
    },
  });

  if (!existing && /^\d+$/.test(strId)) {
    try {
      existing = await prisma.member.findFirst({
        where: { id: BigInt(strId) },
      });
    } catch {
      // ignore
    }
  }

  if (!existing) return null;

  const member_no = existing.member_no;

  // ซิงค์ Sequence อัตโนมัติป้องกัน edu_id collision
  await syncEducationSequence();

  // ดำเนินการ Transaction สำหรับอัปเดตสมาชิกและรายการศึกษา
  const updated = await prisma.$transaction(async (tx) => {
    // อัปเดตตารางวุฒิการศึกษา หากส่งมา
    if (input.educations !== undefined) {
      // ลบรายการเดิมทั้งหมด
      await tx.member_educations.deleteMany({
        where: { member_no },
      });

      // เพิ่มรายการใหม่
      if (input.educations.length > 0) {
        try {
          await tx.member_educations.createMany({
            data: input.educations.map((edu) => ({
              member_no,
              degree: edu.degree || '',
              institution: edu.institution || '',
              graduation_year: edu.graduation_year ? String(edu.graduation_year) : null,
            })),
          });
        } catch (eduErr: any) {
          if (eduErr?.code === 'P2002') {
            await syncEducationSequence();
            for (const edu of input.educations) {
              await tx.member_educations.create({
                data: {
                  member_no,
                  degree: edu.degree || '',
                  institution: edu.institution || '',
                  graduation_year: edu.graduation_year ? String(edu.graduation_year) : null,
                },
              });
            }
          } else {
            throw eduErr;
          }
        }
      }
    }

    // อัปเดตข้อมูลหลักของสมาชิก
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updateData: any = {};
    if (input.full_name_th !== undefined) updateData.fullNameTh = input.full_name_th;
    if (input.full_name_en !== undefined) updateData.fullNameEn = input.full_name_en;
    if (input.id_last4 !== undefined) updateData.idLast4 = input.id_last4;
    if (input.mobile !== undefined) updateData.mobile = input.mobile;
    if (input.email !== undefined) updateData.email = input.email;
    if (input.line_id !== undefined) updateData.lineId = input.line_id;
    if (input.address !== undefined) updateData.address = input.address;
    if (input.workplace !== undefined) updateData.workplace = input.workplace;
    if (input.work_phone !== undefined) updateData.work_phone = input.work_phone;
    if (input.start_date !== undefined) {
      updateData.work_start_date = input.start_date ? new Date(input.start_date) : null;
    }
    if (input.position !== undefined) updateData.position = input.position;
    if (input.job_category !== undefined) {
      updateData.job_category = input.job_category;
    } else if (input.member_type !== undefined) {
      updateData.job_category = input.member_type !== null ? (MEMBER_TYPE_LABELS[input.member_type as MemberType] || String(input.member_type)) : null;
    }
    if (input.member_type_other !== undefined) updateData.job_category_other = input.member_type_other;
    if (input.membership_type !== undefined) updateData.membership_type = input.membership_type;
    if (input.membership_status !== undefined) updateData.membership_status = input.membership_status;
    if (input.scientist_reg_no !== undefined) updateData.scientist_license_no = input.scientist_reg_no;
    if (input.referees !== undefined) updateData.referees = input.referees;
    if (input.photo_path !== undefined) updateData.photo_url = input.photo_path;
    if (input.degree_cert_doc !== undefined) updateData.degree_cert_doc = input.degree_cert_doc;
    if (input.work_cert_doc !== undefined) updateData.work_cert_doc = input.work_cert_doc;
    if (input.fellow_proof_doc !== undefined) updateData.fellow_proof_doc = input.fellow_proof_doc;

    return await tx.member.update({
      where: { member_no },
      data: updateData,
      include: {
        member_educations: true,
      },
    });
  });

  // แอดมินปรับสถานะด้วยตนเอง -> ถือว่าต่ออายุแล้ว การประมวลผล 4 ครั้งล่าสุดจะนับเฉพาะการประชุมหลังจากนี้
  const previousStatus = (existing.membership_status || 'Active').trim().toLowerCase();
  if (input.membership_status && input.membership_status.trim().toLowerCase() !== previousStatus) {
    try {
      await recordManualStatusOverride(member_no, input.membership_status);
    } catch (err) {
      console.error('Failed to record manual membership status override:', err);
    }
  }

  invalidateMemberStatsCache();
  return toMemberDto(updated);
}

/**
 * 6. ลบสมาชิก (Delete Member)
 */
export async function deleteMember(id: string | number | bigint): Promise<boolean> {
  const strId = String(id).trim();

  try {
    let member_no = strId;
    const existing = await prisma.member.findFirst({
      where: {
        OR: [
          { member_no: strId },
          { member_no: strId.padStart(4, '0') },
          { member_no: strId.replace(/^0+/, '') },
        ],
      },
      select: { member_no: true },
    });

    if (existing) {
      member_no = existing.member_no;
    } else if (/^\d+$/.test(strId)) {
      const byId = await prisma.member.findFirst({
        where: { id: BigInt(strId) },
        select: { member_no: true },
      });
      if (byId) member_no = byId.member_no;
    }

    await prisma.member.delete({
      where: { member_no },
    });
    invalidateMemberStatsCache();
    return true;
  } catch (error) {
    console.error('Delete member error:', error);
    return false;
  }
}
