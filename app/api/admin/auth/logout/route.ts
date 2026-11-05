import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_COOKIE_NAME, getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { recordAdminAudit } from '@/lib/services/adminAuditService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (session) {
    await recordAdminAudit(req, {
      actorUsername: session.username,
      sessionId: session.sessionId,
      action: 'logout',
      target: 'session',
      summary: 'ออกจากระบบ',
    });
  }

  const response = NextResponse.json({
    success: true,
    message: 'ออกจากระบบสำเร็จ',
  });

  // Clear cookie
  response.cookies.set({
    name: ADMIN_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });

  return response;
}
