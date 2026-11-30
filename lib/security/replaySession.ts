import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { timingSafeCompare } from '@/lib/security/adminAuth';

/**
 * session ของหน้ารับชมวิดีโอย้อนหลัง (/replay/<meeting_id>)
 * - ผูกกับการประชุมหนึ่งรอบและอีเมลที่ยืนยันด้วย OTP แล้ว ใช้ข้ามรอบไม่ได้
 * - cookie แยกชื่อตามรอบ: เข้าดูหลายรอบพร้อมกันได้ และออกจากระบบรอบหนึ่งไม่กระทบรอบอื่น
 * - เก็บใน httpOnly cookie แบบ session (ปิดเบราว์เซอร์แล้วต้องเข้าใหม่) และหมดอายุเองตาม exp
 * - ลงนามด้วยคำนำหน้าเฉพาะ จึงใช้แทน cookie ของหน้าบัญชีหรือแอดมินไม่ได้
 * - เซิร์ฟเวอร์ตรวจสิทธิ์รับชมซ้ำทุกครั้งที่ขอรายการวิดีโอ (ยกเลิกการลงทะเบียนแล้วจะดูต่อไม่ได้)
 */

/** ชื่อ cookie ของแต่ละรอบ (ใช้ลายนิ้วมือของรหัสการประชุม เพราะรหัสอาจมีอักขระที่ใช้ในชื่อ cookie ไม่ได้) */
export const replayCookieName = (meetingId: string) =>
  `tsrm_replay_${crypto.createHash('sha256').update(meetingId).digest('base64url').slice(0, 16)}`;
const SESSION_SECONDS = 8 * 60 * 60;

export const REPLAY_SESSION_EXPIRED_MESSAGE = 'หมดเวลาการรับชม กรุณาเข้าสู่ระบบอีกครั้ง';

interface ReplayPayload {
  kind: 'replay';
  m: string;
  e: string;
  exp: number;
}

function secret(): string {
  const value = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!value) throw new Error('AUTH_SECRET environment variable is not configured.');
  return value;
}

const sign = (data: string) => crypto.createHmac('sha256', secret()).update(`replay:${data}`).digest('base64url');

function encode(payload: ReplayPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

function decode(token: string | undefined | null): ReplayPayload | null {
  if (!token || typeof token !== 'string') return null;
  const [body, signature] = token.split('.');
  if (!body || !signature || !timingSafeCompare(signature, sign(body))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (p?.kind !== 'replay' || typeof p.m !== 'string' || typeof p.e !== 'string' || typeof p.exp !== 'number') return null;
    if (p.exp < Math.floor(Date.now() / 1000)) return null;
    return p as ReplayPayload;
  } catch {
    return null;
  }
}

export function setReplayCookie(res: NextResponse, meetingId: string, email: string) {
  res.cookies.set({
    name: replayCookieName(meetingId),
    value: encode({ kind: 'replay', m: meetingId, e: email, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS }),
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
}

export function clearReplayCookie(res: NextResponse, meetingId: string) {
  res.cookies.set({ name: replayCookieName(meetingId), value: '', httpOnly: true, path: '/', maxAge: 0 });
}

/** อีเมลที่เข้าสู่ระบบไว้สำหรับการประชุมนี้ (null = ไม่มี session หรือเป็นของรอบอื่น) */
export function getReplayEmail(req: NextRequest, meetingId: string): string | null {
  const payload = decode(req.cookies.get(replayCookieName(meetingId))?.value);
  return payload && payload.m === meetingId ? payload.e : null;
}

/**
 * คีย์ OTP แยกจากการเข้าสู่ระบบหน้าบัญชี: รหัสที่ขอจากหน้ารับชมใช้เข้าหน้าบัญชีไม่ได้ และกลับกัน
 * ใช้ลายนิ้วมือของอีเมลแทนอีเมลเต็ม เพื่อให้ไม่เกินความยาวคอลัมน์ sponsor_otp_codes.email (255)
 */
export const replayOtpKey = (meetingId: string, email: string) =>
  `replay:${meetingId}:${crypto.createHash('sha256').update(email.trim().toLowerCase()).digest('base64url')}`;
