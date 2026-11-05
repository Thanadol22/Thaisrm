import { NextRequest, NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { listAdminAuditLogs } from '@/lib/services/adminAuditService';

export const dynamic = 'force-dynamic';

// GET /api/admin/audit-logs - บันทึกการใช้งานของแอดมิน อ่านอย่างเดียว ไม่มี API แก้หรือลบ
export async function GET(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const params = req.nextUrl.searchParams;
    const page = Math.max(1, Number(params.get('page')) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.get('pageSize')) || 20));
    const data = await listAdminAuditLogs({
      actor: params.get('actor') || undefined,
      action: params.get('action') || undefined,
      target: params.get('target') || undefined,
      search: params.get('q')?.trim() || undefined,
      from: params.get('from') || undefined,
      to: params.get('to') || undefined,
      page,
      pageSize,
    });
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[AdminAudit] GET error:', error);
    return NextResponse.json({ success: false, error: 'โหลดบันทึกการใช้งานไม่สำเร็จ' }, { status: 500 });
  }
}
