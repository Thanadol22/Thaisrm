import { NextRequest, NextResponse } from 'next/server';
import { findAccountByEmail, normalizeEmail, setSessionCookie, verifyPassword } from '@/lib/security/accountSession';
import { limitRequests } from '@/lib/services/accountAuthService';

export const dynamic = 'force-dynamic';

const WRONG_MESSAGE = 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';

// POST /api/account/login - เข้าสู่ระบบด้วยอีเมลและรหัสผ่าน
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const email = normalizeEmail(body.email);
    const password = String(body.password ?? '');

    // จำกัดทั้งต่อเครื่องและต่ออีเมล กันการเดารหัสผ่าน
    const limited = limitRequests(req, 'login', 10) || limitRequests(req, 'login-email', 5, email);
    if (limited) return limited;

    if (!email || !password) {
      return NextResponse.json({ success: false, message: 'กรุณากรอกอีเมลและรหัสผ่าน' }, { status: 400 });
    }

    const account = await findAccountByEmail(email);
    if (account && !account.passwordHash) {
      return NextResponse.json(
        { success: false, needsSetup: true, message: 'บัญชีนี้ยังไม่ได้ตั้งรหัสผ่าน กรุณาตั้งรหัสผ่านจากลิงก์ที่สมาคมฯ ส่งให้ หรือกด ลืมรหัสผ่าน เพื่อรับรหัสยืนยันทางอีเมล' },
        { status: 401 }
      );
    }
    if (!account?.passwordHash || !(await verifyPassword(password, account.passwordHash))) {
      return NextResponse.json({ success: false, message: WRONG_MESSAGE }, { status: 401 });
    }

    const res = NextResponse.json({ success: true, userType: account.type });
    setSessionCookie(res, account, account.passwordHash);
    return res;
  } catch (error) {
    console.error('[AccountLogin] Error:', error);
    return NextResponse.json({ success: false, message: 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
