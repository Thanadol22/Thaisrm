import crypto from 'crypto';
import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { getClientIp } from '@/lib/security/rateLimiter';
import { timingSafeCompare } from '@/lib/security/adminAuth';

/**
 * สิทธิ์เจ้าหน้าที่หน้าจอสแกน
 * - กรอก PIN (meetings.staff_code) ครั้งเดียวที่ /api/staff/verify-pin แล้วได้โทเค็นที่ลงนามไว้
 * - คำขออื่นใช้โทเค็นใน header x-staff-token (ไม่ส่ง PIN ซ้ำ)
 * - กรอก PIN ผิดเกิน 10 ครั้งใน 10 นาที ระงับการกรอก PIN จาก IP นั้น 10 นาที
 *   เครื่องที่เข้าระบบแล้วใช้โทเค็นต่อได้ตามปกติ (หน้างานหลายเครื่องมักใช้ Wi-Fi เดียวกัน)
 * - แอดมินเปลี่ยนรหัส PIN ของงาน โทเค็นเดิมจะใช้ไม่ได้ทันที
 */

export const STAFF_TOKEN_HEADER = 'x-staff-token';
const TOKEN_TTL_SECONDS = 24 * 60 * 60;
const MAX_FAILURES = 10;
const WINDOW_MS = 10 * 60 * 1000;
const failures = new Map<string, { count: number; firstAt: number; blockedUntil?: number }>();

export type StaffMeeting = {
  meeting_id: string;
  meeting_name: string;
  meeting_date: Date;
  meeting_time: string | null;
  location: string | null;
  meeting_type: string | null;
  status: string | null;
  staff_code: string | null;
};

export type StaffAuthResult =
  | { ok: true; meeting: StaffMeeting }
  | { ok: false; status: 401 | 429; error: string };

const MEETING_SELECT = {
  meeting_id: true,
  meeting_name: true,
  meeting_date: true,
  meeting_time: true,
  location: true,
  meeting_type: true,
  status: true,
  staff_code: true,
} as const;

function signingSecret(): string {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret) throw new Error('AUTH_SECRET environment variable is not configured.');
  return secret;
}

const sign = (data: string) => crypto.createHmac('sha256', signingSecret()).update(data).digest('base64url');
// ผูกโทเค็นกับรหัส PIN ปัจจุบันของงาน โดยไม่เก็บรหัสไว้ในโทเค็น
const pinFingerprint = (meetingId: string, pin: string) => sign(`staff-pin:${meetingId}:${pin}`).slice(0, 16);

function createStaffToken(meeting: StaffMeeting): string {
  const payload = Buffer.from(
    JSON.stringify({
      m: meeting.meeting_id,
      p: pinFingerprint(meeting.meeting_id, meeting.staff_code || ''),
      exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS,
    })
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

/** ตรวจรหัส PIN (หน้าเข้าสู่ระบบเจ้าหน้าที่) และออกโทเค็น */
export async function verifyStaffPin(
  req: NextRequest,
  pin: unknown
): Promise<{ ok: true; meeting: StaffMeeting; token: string } | Extract<StaffAuthResult, { ok: false }>> {
  const ip = getClientIp(req);
  const now = Date.now();
  const record = failures.get(ip);
  if (record?.blockedUntil && record.blockedUntil > now) {
    return { ok: false, status: 429, error: 'กรอกรหัสผิดหลายครั้ง กรุณารอ 10 นาทีแล้วลองใหม่ เครื่องที่เข้าระบบอยู่แล้วยังใช้งานได้ตามปกติ' };
  }

  const cleanPin = String(pin ?? '').trim();
  const meeting = /^\d{6}$/.test(cleanPin)
    ? (await prisma.meetings.findFirst({
        where: { staff_code: cleanPin, status: { in: ['ongoing', 'upcoming'] } },
        orderBy: { meeting_date: 'desc' },
        select: MEETING_SELECT,
      })) ||
      (await prisma.meetings.findFirst({
        where: { staff_code: cleanPin },
        orderBy: { meeting_date: 'desc' },
        select: MEETING_SELECT,
      }))
    : null;

  if (!meeting) {
    const current = record && now - record.firstAt < WINDOW_MS ? record : { count: 0, firstAt: now };
    current.count += 1;
    if (current.count >= MAX_FAILURES) current.blockedUntil = now + WINDOW_MS;
    failures.set(ip, current);
    return { ok: false, status: 401, error: 'รหัสเจ้าหน้าที่ไม่ถูกต้อง หรือไม่มีการประชุมที่ใช้รหัสนี้' };
  }

  failures.delete(ip);
  return { ok: true, meeting, token: createStaffToken(meeting) };
}

/** ตรวจโทเค็นเจ้าหน้าที่ของทุกคำขอจากหน้าจอสแกน */
export async function resolveStaffSession(req: NextRequest): Promise<StaffAuthResult> {
  const denied = { ok: false as const, status: 401 as const, error: 'สิทธิ์เจ้าหน้าที่หมดอายุ กรุณากรอกรหัส PIN ใหม่' };
  const token = req.headers.get(STAFF_TOKEN_HEADER) || '';
  const [payload, signature] = token.split('.');
  if (!payload || !signature || !timingSafeCompare(signature, sign(payload))) return denied;

  let data: { m?: string; p?: string; exp?: number };
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return denied;
  }
  if (!data.m || !data.p || !data.exp || data.exp < Math.floor(Date.now() / 1000)) return denied;

  const meeting = await prisma.meetings.findUnique({ where: { meeting_id: data.m }, select: MEETING_SELECT });
  if (!meeting?.staff_code || !timingSafeCompare(data.p, pinFingerprint(meeting.meeting_id, meeting.staff_code))) {
    return denied;
  }
  return { ok: true, meeting };
}

export function serializeStaffMeeting(m: StaffMeeting) {
  return {
    id: m.meeting_id,
    name: m.meeting_name,
    date: m.meeting_date,
    time: m.meeting_time,
    location: m.location,
    type: m.meeting_type,
    status: m.status,
  };
}
