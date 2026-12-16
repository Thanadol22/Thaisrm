import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { consumeOtp, OTP_TOO_MANY_ATTEMPTS_MESSAGE } from '@/lib/security/otpCode';
import { accountJson, EMAIL_REGEX, getAccountFromRequest, normalizeEmail, unauthorized } from '@/lib/security/accountSession';
import { limitRequests, sendAccountOtp } from '@/lib/services/accountAuthService';
import { memberEmailConflict } from '@/lib/validators/accountEmail';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export const dynamic = 'force-dynamic';

/**
 * POST /api/account/member/email - เปลี่ยนอีเมลของสมาชิก
 * - action 'request': ตรวจว่าอีเมลใหม่ใช้ได้ แล้วส่งรหัสยืนยันไปที่อีเมลใหม่
 * - action 'confirm': ยืนยันรหัสแล้วบันทึกอีเมลใหม่ เครื่องนี้ใช้ต่อได้ เครื่องอื่นที่เข้าอยู่จะหลุด
 */
export async function POST(req: NextRequest) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  const limited = limitRequests(req, 'email-change', 5);
  if (limited) return limited;

  try {
    const account = await getAccountFromRequest(req, 'member');
    if (!account) return unauthorized();

    const body = await req.json().catch(() => ({}));
    const newEmail = normalizeEmail(body.newEmail);
    if (!EMAIL_REGEX.test(newEmail)) {
      return accountJson(account, { success: false, message: 'กรุณากรอกอีเมลใหม่ให้ถูกต้อง' }, { status: 400 });
    }
    if (newEmail === account.email) {
      return accountJson(account, { success: false, message: 'อีเมลใหม่ตรงกับอีเมลปัจจุบัน' }, { status: 400 });
    }

    const conflict = await memberEmailConflict(newEmail, account.id);
    if (conflict) return accountJson(account, { success: false, message: conflict }, { status: 409 });

    if (body.action === 'request') {
      await sendAccountOtp(account, 'email_change', newEmail);
      return accountJson(account, { success: true, message: `ส่งรหัสยืนยัน 6 หลักไปที่ ${newEmail} แล้ว รหัสใช้ได้ 10 นาที` });
    }

    if (body.action === 'confirm') {
      const check = await consumeOtp(newEmail, String(body.otp ?? '').trim());
      if (!check.ok) {
        const tooMany = check.reason === 'too_many_attempts';
        return accountJson(
          account,
          { success: false, message: tooMany ? OTP_TOO_MANY_ATTEMPTS_MESSAGE : 'รหัสยืนยันไม่ถูกต้องหรือหมดอายุแล้ว' },
          { status: tooMany ? 429 : 400 }
        );
      }
      await prisma.member.update({ where: { member_no: account.id }, data: { email: newEmail } });
      return accountJson({ ...account, email: newEmail }, { success: true, email: newEmail, message: 'เปลี่ยนอีเมลเรียบร้อยแล้ว ครั้งถัดไปให้เข้าสู่ระบบด้วยอีเมลใหม่' });
    }

    return accountJson(account, { success: false, message: 'คำสั่งไม่ถูกต้อง' }, { status: 400 });
  } catch (error) {
    console.error('[AccountMemberEmail] Error:', error);
    return NextResponse.json({ success: false, message: 'เปลี่ยนอีเมลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
