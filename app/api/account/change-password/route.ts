import { NextRequest, NextResponse } from 'next/server';
import { getAccountFromRequest, savePassword, setSessionCookie, unauthorized, validateNewPassword, verifyPassword } from '@/lib/security/accountSession';
import { limitRequests } from '@/lib/services/accountAuthService';

export const dynamic = 'force-dynamic';

// POST /api/account/change-password - เปลี่ยนรหัสผ่าน (session ในเครื่องอื่นจะหลุดทั้งหมด)
export async function POST(req: NextRequest) {
  const limited = limitRequests(req, 'change-password', 5);
  if (limited) return limited;

  try {
    const account = await getAccountFromRequest(req);
    if (!account?.passwordHash) return unauthorized();

    const body = await req.json().catch(() => ({}));
    if (!(await verifyPassword(String(body.currentPassword ?? ''), account.passwordHash))) {
      return NextResponse.json({ success: false, message: 'รหัสผ่านปัจจุบันไม่ถูกต้อง' }, { status: 400 });
    }
    const invalid = validateNewPassword(body.password, body.confirmPassword);
    if (invalid) return NextResponse.json({ success: false, message: invalid }, { status: 400 });

    const hash = await savePassword(account.type, account.id, String(body.password));
    const res = NextResponse.json({ success: true, message: 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว' });
    setSessionCookie(res, account, hash);
    return res;
  } catch (error) {
    console.error('[AccountChangePassword] Error:', error);
    return NextResponse.json({ success: false, message: 'เปลี่ยนรหัสผ่านไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
