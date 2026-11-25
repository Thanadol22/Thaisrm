import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { timingSafeCompare } from '@/lib/security/adminAuth';
import { ACCOUNT_IDLE_SECONDS, PASSWORD_MIN_LENGTH } from '@/lib/accountIdle';

/**
 * การเข้าสู่ระบบหน้า /account (สมาชิกและบริษัท)
 * - เข้าครั้งแรก / ลืมรหัสผ่าน: ยืนยัน OTP ทางอีเมล แล้วได้โทเค็นตั้งรหัสผ่าน (อายุ 15 นาที)
 * - ครั้งถัดไป: อีเมล + รหัสผ่าน (bcrypt ใน members.password_hash / sponsors.password_hash)
 * - session เก็บใน httpOnly cookie และต่ออายุทุกครั้งที่เรียก API (ไม่ใช้งานเกินกำหนดจึงหมดอายุ)
 *   บริษัท 5 นาที ตามกฎการตัด session ของตัวแทนบริษัท / สมาชิก 2 ชั่วโมง
 * - โทเค็นผูกกับรหัสผ่านปัจจุบัน (pv): เปลี่ยนหรือรีเซ็ตรหัสผ่านแล้ว session เดิมทุกเครื่องใช้ไม่ได้
 */

export const ACCOUNT_COOKIE_NAME = 'tsrm_account_session';
const SETUP_TOKEN_SECONDS = 15 * 60;

export type AccountType = 'member' | 'sponsor';

interface SessionPayload {
  kind: 'session';
  type: AccountType;
  /** member_no หรือ sponsors.id */
  id: string;
  pv: string;
  exp: number;
}

interface SetupPayload {
  kind: 'setup';
  type: AccountType;
  id: string;
  email: string;
  exp: number;
}

function secret(): string {
  const value = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!value) throw new Error('AUTH_SECRET environment variable is not configured.');
  return value;
}

// ใส่คำนำหน้าเฉพาะระบบนี้ โทเค็นจึงใช้แทนโทเค็น OTP เดิมหรือ cookie แอดมินไม่ได้
const sign = (data: string) => crypto.createHmac('sha256', secret()).update(`account:${data}`).digest('base64url');

function encode(payload: SessionPayload | SetupPayload): string {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sign(body)}`;
}

function decode<T extends SessionPayload | SetupPayload>(token: string | undefined | null, kind: T['kind']): T | null {
  if (!token || typeof token !== 'string') return null;
  const [body, signature] = token.split('.');
  if (!body || !signature || !timingSafeCompare(signature, sign(body))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload?.kind !== kind || typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload as T;
  } catch {
    return null;
  }
}

/** ลายนิ้วมือของรหัสผ่านปัจจุบัน (ไม่เปิดเผยค่าแฮช) */
const passwordVersion = (hash: string) => crypto.createHash('sha256').update(hash).digest('base64url').slice(0, 12);

export const normalizeEmail = (email: unknown) => String(email ?? '').trim().toLowerCase();
export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

/* ─── รหัสผ่าน ─────────────────────────────────────────────────────── */

export function validateNewPassword(password: unknown, confirm: unknown): string | null {
  const p = String(password ?? '');
  if (p.length < PASSWORD_MIN_LENGTH) return `รหัสผ่านต้องมีอย่างน้อย ${PASSWORD_MIN_LENGTH} ตัวอักษร`;
  if (p.length > 72) return 'รหัสผ่านยาวเกินไป';
  if (p !== String(confirm ?? '')) return 'รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน';
  return null;
}

export const hashPassword = (password: string) => bcrypt.hash(password, 12);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

/* ─── ค้นหาบัญชี ───────────────────────────────────────────────────── */

export interface AccountRecord {
  type: AccountType;
  id: string;
  email: string;
  displayName: string;
  passwordHash: string | null;
}

/**
 * รหัสผ่านที่ตั้งในระบบนี้ (bcrypt) เท่านั้น ค่าจากระบบเก่าในคอลัมน์เดียวกันใช้เข้าระบบไม่ได้
 * จึงถือว่ายังไม่ได้ตั้งรหัสผ่าน ให้สมาชิกเห็นคำแนะนำตั้งรหัสแทน "รหัสผ่านไม่ถูกต้อง"
 */
const usableHash = (hash: string | null) => (hash && /^\$2[aby]\$\d{2}\$.{53}$/.test(hash) ? hash : null);

/** อีเมลหนึ่งเป็นได้ประเภทเดียว (อีเมลผู้ติดต่อบริษัทห้ามซ้ำอีเมลสมาชิก) จึงหาสมาชิกก่อนแล้วจึงหาบริษัท */
export async function findAccountByEmail(rawEmail: unknown): Promise<AccountRecord | null> {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const member = await prisma.member.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { member_no: true, email: true, fullNameTh: true, fullNameEn: true, password_hash: true },
  });
  if (member) {
    return {
      type: 'member',
      id: member.member_no,
      email: normalizeEmail(member.email),
      displayName: member.fullNameTh || member.fullNameEn || '',
      passwordHash: usableHash(member.password_hash),
    };
  }
  const sponsor = await prisma.sponsors.findFirst({
    where: { contact_email: { equals: email, mode: 'insensitive' }, is_active: true },
    select: { id: true, contact_email: true, name: true, password_hash: true },
  });
  if (sponsor) {
    return {
      type: 'sponsor',
      id: sponsor.id,
      email: normalizeEmail(sponsor.contact_email),
      displayName: sponsor.name,
      passwordHash: usableHash(sponsor.password_hash),
    };
  }
  return null;
}

async function findAccountById(type: AccountType, id: string): Promise<AccountRecord | null> {
  if (type === 'member') {
    const m = await prisma.member.findUnique({
      where: { member_no: id },
      select: { member_no: true, email: true, fullNameTh: true, fullNameEn: true, password_hash: true },
    });
    return m
      ? { type, id: m.member_no, email: normalizeEmail(m.email), displayName: m.fullNameTh || m.fullNameEn || '', passwordHash: usableHash(m.password_hash) }
      : null;
  }
  const s = await prisma.sponsors.findFirst({
    where: { id, is_active: true },
    select: { id: true, contact_email: true, name: true, password_hash: true },
  });
  return s ? { type, id: s.id, email: normalizeEmail(s.contact_email), displayName: s.name, passwordHash: usableHash(s.password_hash) } : null;
}

export async function savePassword(type: AccountType, id: string, password: string): Promise<string> {
  const hash = await hashPassword(password);
  if (type === 'member') {
    await prisma.member.update({ where: { member_no: id }, data: { password_hash: hash } });
  } else {
    await prisma.sponsors.update({ where: { id }, data: { password_hash: hash } });
  }
  return hash;
}

/* ─── โทเค็นตั้งรหัสผ่าน (ได้หลังยืนยัน OTP) ───────────────────────── */

export function createSetupToken(account: AccountRecord): string {
  return encode({
    kind: 'setup',
    type: account.type,
    id: account.id,
    email: account.email,
    exp: Math.floor(Date.now() / 1000) + SETUP_TOKEN_SECONDS,
  });
}

export const readSetupToken = (token: unknown) => decode<SetupPayload>(String(token ?? ''), 'setup');

/* ─── session cookie ──────────────────────────────────────────────── */

/**
 * cookie แบบ session (ไม่ตั้ง maxAge): ปิดเบราว์เซอร์แล้วต้องเข้าสู่ระบบใหม่
 * เวลาไม่ใช้งานเกินกำหนดตรวจจาก exp ในโทเค็นที่เซิร์ฟเวอร์ลงนามไว้
 */
export function setSessionCookie(res: NextResponse, account: { type: AccountType; id: string }, passwordHash: string) {
  const idleSeconds = ACCOUNT_IDLE_SECONDS[account.type];
  res.cookies.set({
    name: ACCOUNT_COOKIE_NAME,
    value: encode({ kind: 'session', type: account.type, id: account.id, pv: passwordVersion(passwordHash), exp: Math.floor(Date.now() / 1000) + idleSeconds }),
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

/** บัญชีที่เข้าสู่ระบบอยู่ (ตรวจกับฐานข้อมูลทุกครั้ง: บัญชีถูกปิดหรือเปลี่ยนรหัสผ่านแล้วจะหลุดทันที) */
export async function getAccountFromRequest(req: NextRequest, type?: AccountType): Promise<AccountRecord | null> {
  const payload = decode<SessionPayload>(req.cookies.get(ACCOUNT_COOKIE_NAME)?.value, 'session');
  if (!payload || (type && payload.type !== type)) return null;
  const account = await findAccountById(payload.type, payload.id);
  if (!account?.passwordHash || passwordVersion(account.passwordHash) !== payload.pv) return null;
  return account;
}

/** คำตอบ JSON ที่ต่ออายุ session ไปพร้อมกัน */
export function accountJson(account: AccountRecord, body: unknown, init?: ResponseInit): NextResponse {
  const res = NextResponse.json(body, init);
  if (account.passwordHash) setSessionCookie(res, account, account.passwordHash);
  return res;
}

/** ไม่ลบ cookie: เรียก API ผิดประเภทบัญชีต้องไม่ทำให้ session ที่ยังใช้ได้หลุด (โทเค็นหมดอายุเองตาม exp) */
export function unauthorized(): NextResponse {
  return NextResponse.json({ success: false, message: ACCOUNT_SESSION_EXPIRED_MESSAGE, expired: true }, { status: 401 });
}
