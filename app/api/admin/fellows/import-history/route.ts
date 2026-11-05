import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { importFellowHistory } from '@/lib/services/fellowService';

export const dynamic = 'force-dynamic';

/** POST /api/admin/fellows/import-history — เพิ่มคนที่เคยได้ราคา fellow จากรายการลงทะเบียนเข้ารายชื่อ (ข้ามคนที่มีอยู่แล้ว) */
async function handlePOST(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    return NextResponse.json({ success: true, data: await importFellowHistory(session.username) });
  } catch (err: any) {
    console.error('[admin/fellows/import-history] error:', err);
    return NextResponse.json({ success: false, error: err?.message || 'นำเข้าไม่สำเร็จ' }, { status: 500 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'fellow', action: 'import' });
