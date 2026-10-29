import { NextRequest, NextResponse } from 'next/server';
import { consumeOtp, OTP_TOO_MANY_ATTEMPTS_MESSAGE } from '@/lib/security/otpCode';
import { createSetupToken, findAccountByEmail, normalizeEmail } from '@/lib/security/accountSession';
import { ACCOUNT_NOT_FOUND_MESSAGE, limitRequests } from '@/lib/services/accountAuthService';

export const dynamic = 'force-dynamic';

// POST /api/account/verify-otp - ยืนยันรหัส แล้วคืนโทเค็นสำหรับตั้งรหัสผ่าน (อายุ 15 นาที)
export async function POST(req: NextRequest) {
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

    return NextResponse.json({ success: true, setupToken: createSetupToken(account), userType: account.type });
  } catch (error) {
    console.error('[AccountVerifyOtp] Error:', error);
    return NextResponse.json({ success: false, message: 'เกิดข้อผิดพลาดในการตรวจสอบรหัส' }, { status: 500 });
  }
}
