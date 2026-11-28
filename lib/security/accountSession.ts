import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { timingSafeCompare } from '@/lib/security/adminAuth';
import { ACCOUNT_IDLE_SECONDS } from '@/lib/accountIdle';

/**
 * การเข้าสู่ระบบหน้า /account (สมาชิกและบริษัท)
 * - กรอกอีเมล → OTP ทางอีเมล → เข้าหน้าบัญชีทันที ขอ OTP ใหม่ทุกครั้งที่เข้าสู่ระบบ ไม่มีรหัสผ่าน
 *   (แผนเดิมแบบตั้งรหัสผ่านเก็บไว้ใน docs/ACCOUNT_LOGIN_PLAN.md คอลัมน์ password_hash ไม่ได้ใช้แล้ว)
 * - session เก็บใน httpOnly cookie และต่ออายุทุกครั้งที่เรียก API (ไม่ใช้งานเกินกำหนดจึงหมดอายุ)
 *   บริษัท 5 นาที ตามกฎการตัด session ของตัวแทนบริษัท / สมาชิก 2 ชั่วโมง
 * - โทเค็นผูกกับอีเมลปัจจุบัน (ev): เปลี่ยนอีเมลแล้ว session ในเครื่องอื่นใช้ไม่ได้
 */

export const ACCOUNT_COOKIE_NAME = 'tsrm_account_session';

export type AccountType = 'member' | 'sponsor';

interface SessionPayload {
  kind: 'session';
  type: AccountType;
  /** member_no หรือ sponsors.id */
  id: string;
  ev: string;
  exp: number;
}

function secret(): string {
  const value = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!value) throw new Error('AUTH_SECRET environment variable is not configured.');
  return value;
}

// ใส่คำนำหน้าเฉพาะระบบนี้ โทเค็นจึงใช้แทนโทเค็น OTP เดิมหรือ cookie แอดมินไม่ได้
const sign = (data: string) => crypto.createHmac('sha256', secret()).update(`account:${data}`).digest('base64url');

function encode(payload: SessionPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

function decode(token: string | undefined | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const [body, signature] = token.split('.');
  if (!body || !signature || !timingSafeCompare(signature, sign(body))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload?.kind !== 'session' || typeof payload.ev !== 'string' || typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload as SessionPayload;
  } catch {
    return null;
  }
}

/** ลายนิ้วมือของอีเมลปัจจุบัน (ไม่เก็บอีเมลไว้ใน cookie ตรง ๆ) */
const emailVersion = (email: string) => crypto.createHash('sha256').update(email).digest('base64url').slice(0, 12);

export const normalizeEmail = (email: unknown) => String(email ?? '').trim().toLowerCase();
export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

/* ─── ค้นหาบัญชี ───────────────────────────────────────────────────── */

export interface AccountRecord {
  type: AccountType;
  id: string;
  email: string;
  displayName: string;
}

/** อีเมลหนึ่งเป็นได้ประเภทเดียว (อีเมลผู้ติดต่อบริษัทห้ามซ้ำอีเมลสมาชิก) จึงหาสมาชิกก่อนแล้วจึงหาบริษัท */
export async function findAccountByEmail(rawEmail: unknown): Promise<AccountRecord | null> {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const member = await prisma.member.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { member_no: true, email: true, fullNameTh: true, fullNameEn: true },
  });
  if (member) {
    return {
      type: 'member',
      id: member.member_no,
      email: normalizeEmail(member.email),
      displayName: member.fullNameTh || member.fullNameEn || '',
    };
  }
  const sponsor = await prisma.sponsors.findFirst({
    where: { contact_email: { equals: email, mode: 'insensitive' }, is_active: true },
    select: { id: true, contact_email: true, name: true },
  });
  if (sponsor) {
    return {
      type: 'sponsor',
      id: sponsor.id,
      email: normalizeEmail(sponsor.contact_email),
      displayName: sponsor.name,
    };
  }
  return null;
}

async function findAccountById(type: AccountType, id: string): Promise<AccountRecord | null> {
  if (type === 'member') {
    const m = await prisma.member.findUnique({
      where: { member_no: id },
      select: { member_no: true, email: true, fullNameTh: true, fullNameEn: true },
    });
    return m
      ? { type, id: m.member_no, email: normalizeEmail(m.email), displayName: m.fullNameTh || m.fullNameEn || '' }
      : null;
  }
  const s = await prisma.sponsors.findFirst({
    where: { id, is_active: true },
    select: { id: true, contact_email: true, name: true },
  });
  return s ? { type, id: s.id, email: normalizeEmail(s.contact_email), displayName: s.name } : null;
}

/* ─── session cookie ──────────────────────────────────────────────── */

/**
 * cookie แบบ session (ไม่ตั้ง maxAge): ปิดเบราว์เซอร์แล้วต้องเข้าสู่ระบบใหม่
 * เวลาไม่ใช้งานเกินกำหนดตรวจจาก exp ในโทเค็นที่เซิร์ฟเวอร์ลงนามไว้
 */
export function setSessionCookie(res: NextResponse, account: { type: AccountType; id: string; email: string }) {
  const idleSeconds = ACCOUNT_IDLE_SECONDS[account.type];
  res.cookies.set({
    name: ACCOUNT_COOKIE_NAME,
    value: encode({ kind: 'session', type: account.type, id: account.id, ev: emailVersion(account.email), exp: Math.floor(Date.now() / 1000) + idleSeconds }),
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
}

export function clearSessionCookie(res: NextResponse) {
  res.cookies.set({ name: ACCOUNT_COOKIE_NAME, value: '', httpOnly: true, path: '/', maxAge: 0 });
}

export const ACCOUNT_SESSION_EXPIRED_MESSAGE = 'หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบอีกครั้ง';

/** บัญชีที่เข้าสู่ระบบอยู่ (ตรวจกับฐานข้อมูลทุกครั้ง: บัญชีถูกปิด ไม่มีอีเมล หรือเปลี่ยนอีเมลแล้วจะหลุดทันที) */
export async function getAccountFromRequest(req: NextRequest, type?: AccountType): Promise<AccountRecord | null> {
  const payload = decode(req.cookies.get(ACCOUNT_COOKIE_NAME)?.value);
  if (!payload || (type && payload.type !== type)) return null;
  const account = await findAccountById(payload.type, payload.id);
  if (!account?.email || emailVersion(account.email) !== payload.ev) return null;
  return account;
}

/** คำตอบ JSON ที่ต่ออายุ session ไปพร้อมกัน */
export function accountJson(account: AccountRecord, body: unknown, init?: ResponseInit): NextResponse {
  const res = NextResponse.json(body, init);
  setSessionCookie(res, account);
  return res;
}

/** ไม่ลบ cookie: เรียก API ผิดประเภทบัญชีต้องไม่ทำให้ session ที่ยังใช้ได้หลุด (โทเค็นหมดอายุเองตาม exp) */
export function unauthorized(): NextResponse {
  return NextResponse.json({ success: false, message: ACCOUNT_SESSION_EXPIRED_MESSAGE, expired: true }, { status: 401 });
}
