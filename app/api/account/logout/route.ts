import { NextResponse } from 'next/server';
import { clearSessionCookie } from '@/lib/security/accountSession';

// POST /api/account/logout - ออกจากระบบ
export async function POST() {
  const res = NextResponse.json({ success: true });
  clearSessionCookie(res);
  return res;
}
