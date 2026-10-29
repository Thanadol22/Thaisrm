import { NextRequest, NextResponse } from 'next/server';
import { issueOtp, OTP_TTL_MS } from '@/lib/security/otpCode';
import { checkRateLimit, getClientIp } from '@/lib/security/rateLimiter';
import { sendAccountOtpEmail } from '@/lib/email';
import type { AccountOtpPurpose } from '@/lib/emailTemplates/accountOtpTemplate';
import type { AccountRecord } from '@/lib/security/accountSession';

export const ACCOUNT_NOT_FOUND_MESSAGE =
  'ไม่พบอีเมลนี้ในระบบ หากจำอีเมลไม่ได้หรืออีเมลไม่ถูกต้อง กรุณาติดต่อสมาคมฯ';

/** จำกัดจำนวนคำขอ (คืนคำตอบ 429 เมื่อเกิน) */
export function limitRequests(req: NextRequest, scope: string, maxRequests: number, extraKey = ''): NextResponse | null {
  const result = checkRateLimit(`account-${scope}:${getClientIp(req)}${extraKey ? `:${extraKey}` : ''}`, {
    maxRequests,
    windowSeconds: 60,
    banDurationSeconds: 600,
    maxViolationsBeforeBan: 3,
  });
  if (result.success) return null;
  return NextResponse.json(
    { success: false, message: `ทำรายการถี่เกินไป กรุณารอ ${result.retryAfterSeconds} วินาทีแล้วลองใหม่` },
    { status: 429, headers: { 'Retry-After': String(result.retryAfterSeconds) } }
  );
}

/** ออก OTP แล้วส่งอีเมล (ค่าเริ่มต้นส่งไปอีเมลของบัญชี; เปลี่ยนอีเมลส่งไปอีเมลใหม่) */
export async function sendAccountOtp(account: AccountRecord, purpose: AccountOtpPurpose, toEmail = account.email) {
  const otpCode = await issueOtp(toEmail);
  const result = await sendAccountOtpEmail(toEmail, {
    otpCode,
    purpose,
    recipientName: account.displayName || (account.type === 'member' ? 'สมาชิกสมาคมฯ' : 'บริษัท'),
    memberNo: account.type === 'member' ? account.id : undefined,
    expiresInMinutes: OTP_TTL_MS / 60000,
  });
  return result;
}

/** ซ่อนบางส่วนของอีเมลในข้อความแจ้ง */
export function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!domain) return email;
  const visible = user.slice(0, Math.min(2, user.length));
  return `${visible}${'*'.repeat(Math.max(1, user.length - visible.length))}@${domain}`;
}
