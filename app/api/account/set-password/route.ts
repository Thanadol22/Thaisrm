import { NextRequest, NextResponse } from 'next/server';
import { findAccountByEmail, readSetupToken, savePassword, setSessionCookie, validateNewPassword } from '@/lib/security/accountSession';
import { limitRequests } from '@/lib/services/accountAuthService';

export const dynamic = 'force-dynamic';

// POST /api/account/set-password - ตั้งรหัสผ่าน (หลังยืนยัน OTP) แล้วเข้าสู่ระบบทันที
export async function POST(req: NextRequest) {
  const limited = limitRequests(req, 'set-password', 10);
  if (limited) return limited;

  try {
    const body = await req.json().catch(() => ({}));
    const setup = readSetupToken(body.setupToken);
    if (!setup) {
      return NextResponse.json({ success: false, message: 'หมดเวลาตั้งรหัสผ่าน กรุณาขอรหัสยืนยันใหม่อีกครั้ง', expired: true }, { status: 401 });
    }

    const invalid = validateNewPassword(body.password, body.confirmPassword);
    if (invalid) return NextResponse.json({ success: false, message: invalid }, { status: 400 });

    // อีเมลของบัญชีต้องยังเป็นอีเมลเดิมที่ยืนยัน OTP ไว้
    const account = await findAccountByEmail(setup.email);
    if (!account || account.type !== setup.type || account.id !== setup.id) {
      return NextResponse.json({ success: false, message: 'ข้อมูลบัญชีเปลี่ยนไป กรุณาเริ่มเข้าสู่ระบบใหม่', expired: true }, { status: 401 });
    }

    const hash = await savePassword(account.type, account.id, String(body.password));
    const res = NextResponse.json({ success: true, userType: account.type, message: 'ตั้งรหัสผ่านเรียบร้อยแล้ว' });
    setSessionCookie(res, account, hash);
    return res;
  } catch (error) {
    console.error('[AccountSetPassword] Error:', error);
    return NextResponse.json({ success: false, message: 'ตั้งรหัสผ่านไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
