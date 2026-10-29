import { NextRequest, NextResponse } from 'next/server';
import { findAccountByEmail, normalizeEmail } from '@/lib/security/accountSession';
import { ACCOUNT_NOT_FOUND_MESSAGE, limitRequests, maskEmail, sendAccountOtp } from '@/lib/services/accountAuthService';

export const dynamic = 'force-dynamic';

// POST /api/account/request-otp - ขอรหัสยืนยันใหม่ (ส่งซ้ำ หรือ ลืมรหัสผ่าน)
export async function POST(req: NextRequest) {
  const limited = limitRequests(req, 'otp', 5);
  if (limited) return limited;

  try {
    const body = await req.json().catch(() => ({}));
    const account = await findAccountByEmail(normalizeEmail(body.email));
    if (!account) {
      return NextResponse.json({ success: false, message: ACCOUNT_NOT_FOUND_MESSAGE }, { status: 404 });
    }

    await sendAccountOtp(account, account.passwordHash ? 'reset' : 'setup');
    return NextResponse.json({
      success: true,
      message: `ส่งรหัสยืนยัน 6 หลักไปที่ ${maskEmail(account.email)} แล้ว รหัสใช้ได้ 10 นาที`,
    });
  } catch (error) {
    console.error('[AccountRequestOtp] Error:', error);
    return NextResponse.json({ success: false, message: 'ส่งรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
