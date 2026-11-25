import prisma from '@/lib/prisma';
import { isMainProgram } from '@/lib/registrationRules';

const CODE_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

interface SponsorRef {
  id: string;
  name: string;
}

export interface SponsorCouponResult {
  coupon: any | null;
  remainingQuota: number;
  totalQuota: number;
  meetingName: string | null;
}

const MAIN_PROGRAM_LABELS = ['การประชุมหลัก', 'main program', 'main congress', 'main'];

const normalizeProgramName = (name: unknown) =>
  String(name || '').replace(/\s*\(Main Congress\)/gi, '').trim().toLowerCase();

const isMainActivity = isMainProgram;

/**
 * โปรแกรมที่คูปองครอบคลุม (เก็บใน remarks เป็น JSON จากหน้าจัดการคูปอง)
 * ไม่มีข้อมูล = ครอบคลุมเฉพาะการประชุมหลัก
 */
export function getCouponProgramScope(remarks: string | null | undefined): { all: boolean; programs: string[] } {
  if (remarks && remarks.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(remarks);
      if (parsed?.allPrograms === true) return { all: true, programs: [] };
      if (Array.isArray(parsed?.programs) && parsed.programs.length > 0) {
        return { all: false, programs: parsed.programs.map(normalizeProgramName).filter(Boolean) };
      }
    } catch {
      // remarks ไม่ใช่ JSON ใช้ค่าเริ่มต้น
    }
  }
  return { all: false, programs: [MAIN_PROGRAM_LABELS[0]] };
}

/**
 * ตรวจว่ารายการที่ลงทะเบียนมีโปรแกรมที่คูปองครอบคลุมหรือไม่
 * activities ว่าง = ลงเฉพาะการประชุมหลัก
 */
export function isCouponApplicableToActivities(
  coupon: { remarks?: string | null },
  activities: any[] | null | undefined
): boolean {
  const scope = getCouponProgramScope(coupon.remarks);
  if (scope.all) return true;

  const list = Array.isArray(activities) && activities.length > 0 ? activities : [{ id: 'main', type: 'main' }];
  const coversMain = scope.programs.some((p) => MAIN_PROGRAM_LABELS.includes(p));
  return list.some((act) => {
    if (isMainActivity(act) && coversMain) return true;
    const name = normalizeProgramName(act?.name);
    return Boolean(name) && scope.programs.includes(name);
  });
}

/**
 * รายการโปรแกรมของผู้ลงทะเบียนในกลุ่ม: ใช้ selectedActivities ก่อน หากไม่มีจึงแปลงจาก selectedProgramIds
 */
export function resolveAttendeeActivities(att: any, meetingActivities: unknown): any[] {
  const own = att?.activities || att?.selectedActivities;
  if (Array.isArray(own) && own.length > 0 && typeof own[0] === 'object') return own;

  const ids: string[] = att?.selectedProgramIds || att?.selectedPrograms || [];
  const acts = Array.isArray(meetingActivities) ? (meetingActivities as any[]) : [];
  if (ids.length > 0 && acts.length > 0) return acts.filter((a) => ids.includes(a?.id));
  return [];
}

/**
 * รายการลงบิลย้อนหลังของผู้เข้าร่วม (เช่น Main Program (เพิ่มเติม)) ที่แอดมินบันทึกใน `backdatedCharge`
 * แสดงเป็นบรรทัดในบิล ไม่ผูกกับสิทธิ์กิจกรรมหรือที่นั่ง ยอดนับเป็นรายได้ของหลักสูตรที่คนนั้นลง
 */
export function attendeeBackdatedCharges(att: any): { label: string; amount: number }[] {
  const raw = att?.backdatedCharge;
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return list
    .filter((c: any) => c && typeof c === 'object' && c.label)
    .map((c: any) => ({ label: String(c.label), amount: Number(c.amount) || 0 }));
}

function buildCouponPrefix(companyName: string): string {
  const words = (companyName || '').toUpperCase().replace(/[^A-Z0-9\s]/g, '').split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0].slice(0, 2) + words[1].slice(0, 1)).toUpperCase();
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return 'SPN';
}

/** คำนำหน้ารหัสตามรอบประชุม เช่น TSRM35 → T35 (ไม่มีเลขรอบใช้ TSRM) */
function meetingCodePrefix(meetingId: string): string {
  const num = meetingId.match(/(\d{2})(?!.*\d)/)?.[1];
  return num ? `T${num}` : 'TSRM';
}

async function generateUniqueCouponCode(companyName: string, meetingId: string): Promise<string> {
  const prefix = buildCouponPrefix(companyName);
  const meetingPrefix = meetingCodePrefix(meetingId);
  for (let attempt = 0; attempt < 10; attempt++) {
    let token = '';
    for (let i = 0; i < 6; i++) {
      token += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
    }
    const code = `${meetingPrefix}-${prefix}-${token}`;
    const dup = await prisma.coupons.findUnique({ where: { code } });
    if (!dup) return code;
  }
  return `${meetingPrefix}-${prefix}-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

/** รอบประชุมที่ใช้คูปอง: ที่ระบุมา หรือรอบล่าสุดที่เปิดรับลงทะเบียน */
async function resolveCouponMeetingId(meetingId?: string | null): Promise<string | null> {
  const given = (meetingId || '').trim();
  if (given) return given;
  const { getLatestActiveMeeting } = await import('@/lib/services/meetingService');
  const latest = await getLatestActiveMeeting();
  return latest?.meeting_id || null;
}

/**
 * คืนคูปองที่ใช้งานได้ของบริษัทสำหรับรอบประชุมหนึ่ง (ระบบ 1 คูปอง / 1 ครั้ง)
 * โควต้าผูกกับรอบประชุม: ใช้เฉพาะโควต้าของรอบนี้ ไม่นำสิทธิ์คงเหลือจากรอบอื่นมาใช้ (ผู้ใช้กำหนด 11 พ.ย. 2026)
 * - ไม่ระบุรอบ = รอบล่าสุดที่เปิดรับลงทะเบียน
 * - บริษัทไม่มีโควต้าในรอบนี้ หรือสิทธิ์หมด -> ไม่มีคูปอง
 * - คูปองของรอบนี้ยังไม่เคยถูกใช้ -> ใช้รหัสเดิม
 * - ถูกใช้แล้ว/ถูกปิด หรือยังไม่มีคูปองของรอบนี้ -> ปิดรหัสเดิมของรอบนี้แล้วออกรหัสใหม่ตามสิทธิ์คงเหลือ
 */
/** คูปองหมดอายุแล้วหรือไม่ (ใช้ได้ถึงสิ้นวันที่ตั้งไว้ เกณฑ์เดียวกับหน้าตรวจคูปอง) */
export function isCouponExpired(coupon: { expire_date?: Date | string | null }, now = new Date()): boolean {
  if (!coupon.expire_date) return false;
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return new Date(coupon.expire_date) < today;
}

/**
 * คูปองนี้เป็นของบริษัทหรือไม่ (เทียบชื่อบริษัท)
 * ชื่อในคูปองที่ไม่ตรงกับบริษัทใดเลย (แอดมินพิมพ์เอง) ให้บริษัทที่ยืนยันตัวตนแล้วใช้ได้
 */
export async function couponBelongsToSponsor(couponCompany: string, sponsorName: string): Promise<boolean> {
  const key = (v: string) => v.trim().replace(/\s+/g, ' ').toLowerCase();
  if (key(couponCompany) === key(sponsorName)) return true;
  const owner = await prisma.sponsors.findFirst({
    where: { name: { equals: couponCompany.trim(), mode: 'insensitive' } },
    select: { id: true },
  });
  return !owner;
}

export async function ensureActiveSponsorCoupon(
  sponsor: SponsorRef,
  meetingIdInput?: string | null
): Promise<SponsorCouponResult> {
  const result = await resolveActiveSponsorCoupon(sponsor, meetingIdInput);
  // คูปองหมดอายุไม่เติมให้บริษัท (ตัวแทนไม่ได้พิมพ์เอง ถ้าเติมไว้จะต้องลบเองก่อนจึงลงทะเบียนได้)
  return result.coupon && isCouponExpired(result.coupon) ? { ...result, coupon: null } : result;
}

async function resolveActiveSponsorCoupon(
  sponsor: SponsorRef,
  meetingIdInput?: string | null
): Promise<SponsorCouponResult> {
  const meetingId = await resolveCouponMeetingId(meetingIdInput);
  if (!meetingId) return { coupon: null, remainingQuota: 0, totalQuota: 0, meetingName: null };

  const meeting = await prisma.meetings.findUnique({ where: { meeting_id: meetingId }, select: { meeting_name: true } });
  const meetingName = meeting?.meeting_name || null;
  const companyWhere = { company_name: { equals: sponsor.name, mode: 'insensitive' as const } };

  const quota = await prisma.sponsor_quotas.findFirst({ where: { sponsor_id: sponsor.id, meeting_id: meetingId } });
  const activeCoupon = await prisma.coupons.findFirst({
    where: { ...companyWhere, meeting_id: meetingId, is_active: true },
    include: { meetings: { select: { meeting_name: true } } },
    orderBy: { created_at: 'desc' },
  });

  // ไม่มีแถวโควต้าของรอบนี้ (แอดมินสร้างคูปองให้บริษัทโดยไม่ตั้งระดับ): ใช้สิทธิ์ของคูปองรอบนี้เอง ไม่ดึงจากรอบอื่น
  if (!quota) {
    if (!activeCoupon) return { coupon: null, remainingQuota: 0, totalQuota: 0, meetingName };
    const total = activeCoupon.max_uses || 0;
    const left = Math.max(0, total - (activeCoupon.used_count || 0));
    return { coupon: left > 0 ? activeCoupon : null, remainingQuota: left, totalQuota: total, meetingName };
  }

  const totalQuota = quota.quota_seats || 0;
  const remainingQuota = Math.max(0, totalQuota - (quota.used_seats || 0));

  if (remainingQuota <= 0) return { coupon: null, remainingQuota: 0, totalQuota, meetingName };
  if (activeCoupon && activeCoupon.used_count === 0) return { coupon: activeCoupon, remainingQuota, totalQuota, meetingName };

  // ต้นแบบชนิดส่วนลดและขอบเขต: คูปองล่าสุดของรอบนี้ ถ้าไม่มีใช้ของรอบก่อน (คัดลอกเฉพาะเงื่อนไข ไม่คัดลอกสิทธิ์)
  const template =
    activeCoupon ||
    (await prisma.coupons.findFirst({ where: { ...companyWhere, meeting_id: meetingId }, orderBy: { created_at: 'desc' } })) ||
    (await prisma.coupons.findFirst({ where: companyWhere, orderBy: { created_at: 'desc' } }));
  // บริษัทที่ไม่เคยมีคูปองเลย แอดมินยังไม่ได้สร้างให้ ไม่ออกเอง (เหมือนเดิม)
  if (!template) return { coupon: null, remainingQuota, totalQuota, meetingName };

  const newCode = await generateUniqueCouponCode(sponsor.name, meetingId);
  const newCoupon = await prisma.$transaction(async (tx) => {
    if (activeCoupon) {
      // ปิดรหัสเดิม โดยคง max_uses / used_count ไว้เป็นประวัติการใช้สิทธิ์
      await tx.coupons.update({ where: { id: activeCoupon.id }, data: { is_active: false } });
    }
    return tx.coupons.create({
      data: {
        code: newCode,
        company_name: sponsor.name,
        meeting_id: meetingId,
        discount_type: template.discount_type || 'free',
        discount_value: template.discount_value || 0,
        applicable_type: template.applicable_type || 'all',
        max_uses: remainingQuota,
        used_count: 0,
        expire_date: template.meeting_id === meetingId ? template.expire_date : null,
        is_active: true,
        remarks: template.remarks,
      },
      include: { meetings: { select: { meeting_name: true } } },
    });
  });

  return { coupon: newCoupon, remainingQuota, totalQuota, meetingName };
}

/**
 * เรียกหลังบันทึกการใช้คูปองสำเร็จ: หากเป็นคูปองของบริษัทสปอนเซอร์ ให้ปิดรหัสที่เพิ่งใช้
 * แล้วออกรหัสใหม่สำหรับสิทธิ์คงเหลือทันที (1 คูปอง / 1 ครั้ง)
 */
export async function retireUsedSponsorCoupon(
  couponCode: string | null | undefined,
  options: { deductQuotaSeats?: number; meetingId?: string } = {}
): Promise<void> {
  const code = (couponCode || '').trim().toUpperCase();
  if (!code) return;

  const coupon = await prisma.coupons.findUnique({ where: { code } });
  if (!coupon) return;

  const sponsor = await prisma.sponsors.findFirst({
    where: { name: { equals: coupon.company_name, mode: 'insensitive' } },
    select: { id: true, name: true },
  });
  // คูปองทั่วไปที่ไม่ได้ผูกกับบริษัทสปอนเซอร์ ใช้ตามโควต้า max_uses ตามเดิม
  if (!sponsor) return;

  // ตัดสิทธิ์จากโควต้าบริษัท (กรณีเส้นทางที่ยังไม่ได้หักโควต้าเอง)
  if (options.deductQuotaSeats && options.deductQuotaSeats > 0) {
    await prisma.sponsor_quotas.updateMany({
      where: { sponsor_id: sponsor.id, meeting_id: options.meetingId || coupon.meeting_id },
      data: { used_seats: { increment: options.deductQuotaSeats } },
    });
  }

  const meetingId = options.meetingId || coupon.meeting_id;
  const quota = await prisma.sponsor_quotas.findFirst({ where: { sponsor_id: sponsor.id, meeting_id: meetingId } });

  // บริษัทที่ไม่มีโควต้าของรอบนี้ (แอดมินออกคูปองให้โดยไม่ตั้งระดับ): สิทธิ์อยู่ที่คูปองเอง
  // ออกรหัสใหม่ด้วยสิทธิ์ที่เหลือของคูปองที่เพิ่งใช้ ไม่อย่างนั้นสิทธิ์ที่เหลือจะหายเมื่อปิดรหัสเดิม
  if (!quota) {
    // รหัสที่ปิดไปแล้ว = หมุนรหัสไปแล้ว ไม่ออกซ้ำ
    if (!coupon.is_active) return;
    const left = Math.max(0, (coupon.max_uses || 0) - (coupon.used_count || 0));
    const newCode = left > 0 ? await generateUniqueCouponCode(sponsor.name, meetingId) : null;
    await prisma.$transaction(async (tx) => {
      await tx.coupons.update({ where: { id: coupon.id }, data: { is_active: false } });
      if (!newCode) return;
      await tx.coupons.create({
        data: {
          code: newCode,
          company_name: coupon.company_name,
          meeting_id: coupon.meeting_id,
          discount_type: coupon.discount_type,
          discount_value: coupon.discount_value,
          applicable_type: coupon.applicable_type,
          max_uses: left,
          used_count: 0,
          expire_date: coupon.expire_date,
          is_active: true,
          remarks: coupon.remarks,
        },
      });
    });
    return;
  }

  if (coupon.is_active) {
    await prisma.coupons.update({ where: { id: coupon.id }, data: { is_active: false } });
  }
  await ensureActiveSponsorCoupon(sponsor, meetingId);
}
