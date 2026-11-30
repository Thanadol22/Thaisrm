import crypto from 'crypto';
import prisma from '@/lib/prisma';

/**
 * รหัสผ่านชั่วคราว (OTP) ที่เก็บในตาราง sponsor_otp_codes
 * - สุ่มด้วย crypto.randomInt (ไม่ใช้ Math.random)
 * - ไม่เก็บรหัสจริง: เก็บ HMAC ของ (อีเมล + รหัส) ด้วย AUTH_SECRET ตัดเหลือ 10 ตัวอักษร ให้พอดีคอลัมน์ otp_code VARCHAR(10)
 *   ผู้ที่อ่านฐานข้อมูลได้แต่ไม่มี secret จึงไล่เดารหัสจากค่าที่เก็บไม่ได้
 * - กรอกผิดเกิน MAX_FAILED_ATTEMPTS ครั้งใน 10 นาที: ยกเลิกรหัสที่ยังไม่ใช้ของอีเมลนั้น ต้องขอรหัสใหม่
 *   (นับจากแถวบันทึกความผิดพลาดในตารางเดียวกัน จึงนับรวมทุกเครื่องเซิร์ฟเวอร์)
 */

export const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 5;
const FAILED_WINDOW_MS = 10 * 60 * 1000;
/** แถวบันทึกการกรอกผิด (is_used = true จึงไม่มีทางถูกใช้เป็นรหัสได้) */
const FAILED_MARKER = '!FAIL';

// ขอรหัสใหม่ไม่ล้างจำนวนครั้งที่กรอกผิด (กันการขอรหัสใหม่วนเพื่อเดาต่อ) จึงต้องรอให้พ้นช่วงเวลา
export const OTP_TOO_MANY_ATTEMPTS_MESSAGE = 'กรอกรหัสผ่านชั่วคราวผิดหลายครั้ง กรุณารอ 10 นาที แล้วขอรหัสใหม่อีกครั้ง';

function secret(): string {
  const value = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!value) throw new Error('AUTH_SECRET environment variable is not configured.');
  return value;
}

const normalizeEmail = (email: string) => String(email || '').trim().toLowerCase();

export function generateOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

/** ค่าที่เก็บใน otp_code (ยาว 10 ตัวอักษร) */
export function hashOtp(email: string, otp: string): string {
  return crypto
    .createHmac('sha256', secret())
    .update(`otp:${normalizeEmail(email)}:${String(otp).trim()}`)
    .digest('base64url')
    .slice(0, 10);
}

/** ออกรหัสใหม่ให้อีเมล (ยกเลิกรหัสเดิมที่ยังไม่ใช้) คืนรหัสจริงไว้ส่งอีเมล */
export async function issueOtp(email: string): Promise<string> {
  const cleanEmail = normalizeEmail(email);
  const otp = generateOtp();
  await prisma.sponsor_otp_codes.deleteMany({
    where: {
      email: { equals: cleanEmail, mode: 'insensitive' },
      OR: [{ is_used: false }, { otp_code: FAILED_MARKER, created_at: { lt: new Date(Date.now() - FAILED_WINDOW_MS) } }],
    },
  });
  await prisma.sponsor_otp_codes.create({
    data: { email: cleanEmail, otp_code: hashOtp(cleanEmail, otp), expires_at: new Date(Date.now() + OTP_TTL_MS), is_used: false },
  });
  return otp;
}

/** ถูกล็อกจากการกรอกผิดเกินกำหนดอยู่หรือไม่ (ออกรหัสใหม่ตอนนี้ก็ใช้ไม่ได้ จึงไม่ควรส่งอีเมล) */
export async function isOtpLocked(email: string): Promise<boolean> {
  const failures = await prisma.sponsor_otp_codes.count({
    where: {
      email: { equals: normalizeEmail(email), mode: 'insensitive' },
      otp_code: FAILED_MARKER,
      created_at: { gte: new Date(Date.now() - FAILED_WINDOW_MS) },
    },
  });
  return failures >= MAX_FAILED_ATTEMPTS;
}

/** ลบรหัสที่ยังไม่ใช้ของอีเมลนี้ (เช่น ส่งอีเมลไม่สำเร็จ ให้ขอใหม่ได้ทันที) */
export async function discardUnusedOtp(email: string): Promise<void> {
  await prisma.sponsor_otp_codes.deleteMany({ where: { email: { equals: normalizeEmail(email), mode: 'insensitive' }, is_used: false } });
}

export type OtpCheckResult = { ok: true } | { ok: false; reason: 'invalid' | 'too_many_attempts' };

/** ตรวจรหัสและทำเครื่องหมายว่าใช้แล้ว (ใช้ได้ครั้งเดียว) */
export async function consumeOtp(email: string, otp: string): Promise<OtpCheckResult> {
  const cleanEmail = normalizeEmail(email);
  const cleanOtp = String(otp || '').trim();
  const emailWhere = { equals: cleanEmail, mode: 'insensitive' as const };

  const recentFailures = await prisma.sponsor_otp_codes.count({
    where: { email: emailWhere, otp_code: FAILED_MARKER, created_at: { gte: new Date(Date.now() - FAILED_WINDOW_MS) } },
  });
  if (recentFailures >= MAX_FAILED_ATTEMPTS) {
    await prisma.sponsor_otp_codes.deleteMany({ where: { email: emailWhere, is_used: false } });
    return { ok: false, reason: 'too_many_attempts' };
  }

  // รองรับรหัสที่ออกก่อนเปลี่ยนวิธีเก็บ (รหัสจริง 6 หลัก) ซึ่งหมดอายุภายใน 10 นาทีหลังอัปเดตระบบ
  const record = /^\d{6}$/.test(cleanOtp)
    ? await prisma.sponsor_otp_codes.findFirst({
        where: {
          email: emailWhere,
          otp_code: { in: [hashOtp(cleanEmail, cleanOtp), cleanOtp] },
          is_used: false,
          expires_at: { gte: new Date() },
        },
        orderBy: { created_at: 'desc' },
      })
    : null;

  if (!record) {
    await prisma.sponsor_otp_codes.create({
      data: { email: cleanEmail, otp_code: FAILED_MARKER, expires_at: new Date(Date.now() + FAILED_WINDOW_MS), is_used: true },
    });
    if (recentFailures + 1 >= MAX_FAILED_ATTEMPTS) {
      await prisma.sponsor_otp_codes.deleteMany({ where: { email: emailWhere, is_used: false } });
      return { ok: false, reason: 'too_many_attempts' };
    }
    return { ok: false, reason: 'invalid' };
  }

  // ใช้ได้ครั้งเดียว: อัปเดตเฉพาะเมื่อยังไม่ถูกใช้ (กันการยืนยันซ้อนพร้อมกัน)
  const claimed = await prisma.sponsor_otp_codes.updateMany({
    where: { id: record.id, is_used: false },
    data: { is_used: true },
  });
  if (claimed.count === 0) return { ok: false, reason: 'invalid' };

  await prisma.sponsor_otp_codes.deleteMany({ where: { email: emailWhere, otp_code: FAILED_MARKER } });
  return { ok: true };
}
