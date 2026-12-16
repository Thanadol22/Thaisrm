import { NextRequest, NextResponse } from 'next/server';
import { consumeOtp, OTP_TOO_MANY_ATTEMPTS_MESSAGE } from '@/lib/security/otpCode';
import { findAccountByEmail, normalizeEmail, setSessionCookie } from '@/lib/security/accountSession';
import { ACCOUNT_NOT_FOUND_MESSAGE, limitRequests } from '@/lib/services/accountAuthService';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export const dynamic = 'force-dynamic';

// POST /api/account/verify-otp - ยืนยันรหัส แล้วเข้าสู่ระบบทันที (ขอรหัสใหม่ทุกครั้งที่เข้าสู่ระบบ)
export async function POST(req: NextRequest) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  const limited = limitRequests(req, 'verify', 10);
  if (limited) return limited;

  try {
    const body = await req.json().catch(() => ({}));
    const email = normalizeEmail(body.email);
    const otp = String(body.otp ?? '').trim();
    if (!/^\d{6}$/.test(otp)) {
      return NextResponse.json({ success: false, message: 'กรุณากรอกรหัสยืนยันเป็นตัวเลข 6 หลัก' }, { status: 400 });
    }

    const check = await consumeOtp(email, otp);
    if (!check.ok) {
      const tooMany = check.reason === 'too_many_attempts';
      return NextResponse.json(
        { success: false, message: tooMany ? OTP_TOO_MANY_ATTEMPTS_MESSAGE : 'รหัสยืนยันไม่ถูกต้องหรือหมดอายุแล้ว กรุณาขอรหัสใหม่' },
        { status: tooMany ? 429 : 401 }
      );
    }

    const account = await findAccountByEmail(email);
    if (!account) {
      return NextResponse.json({ success: false, message: ACCOUNT_NOT_FOUND_MESSAGE }, { status: 404 });
    }

    const res = NextResponse.json({ success: true, userType: account.type });
    setSessionCookie(res, account);
    return res;
  } catch (error) {
    console.error('[AccountVerifyOtp] Error:', error);
    return NextResponse.json({ success: false, message: 'เกิดข้อผิดพลาดในการตรวจสอบรหัส' }, { status: 500 });
  }
}
