import { NextRequest, NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { getEmailQuotaStatus } from '@/lib/services/emailLog';
import { smtpAccountOf } from '@/lib/email';

export const dynamic = 'force-dynamic';

/** GET /api/email/quota — จำนวนอีเมลที่บัญชีผู้ส่งปัจจุบันส่งสำเร็จใน 24 ชม. ที่ผ่านมา เทียบกับโควตารายวัน */
export async function GET(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    return NextResponse.json({ success: true, data: await getEmailQuotaStatus(smtpAccountOf()) });
  } catch (error) {
    console.error('API /api/email/quota GET error:', error);
    return NextResponse.json({ success: false, error: 'โหลดจำนวนอีเมลที่ส่งไม่สำเร็จ' }, { status: 500 });
  }
}
