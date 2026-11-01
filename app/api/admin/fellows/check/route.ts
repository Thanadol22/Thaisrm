import { NextRequest, NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { findActiveFellow } from '@/lib/services/fellowService';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/fellows/check?memberNo=&email= — อยู่ในรายชื่อ Fellow หรือไม่
 * ใช้ใน modal ลงทะเบียนผู้เข้าร่วมของแอดมิน (ราคา Fellow ให้เฉพาะตอนแอดมินลงทะเบียนให้)
 */
export async function GET(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const memberNo = req.nextUrl.searchParams.get('memberNo') || '';
  const email = req.nextUrl.searchParams.get('email') || '';
  try {
    const fellow = await findActiveFellow({ memberNo, email });
    return NextResponse.json({ success: true, isFellow: Boolean(fellow) });
  } catch (err) {
    console.error('[admin/fellows/check] error:', err);
    return NextResponse.json({ success: false, isFellow: false }, { status: 500 });
  }
}
