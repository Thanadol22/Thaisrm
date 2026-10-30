import { NextRequest, NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { getRevenueLedger } from '@/lib/services/revenueLedgerService';

export const dynamic = 'force-dynamic';

// GET /api/admin/revenue/ledger - สมุดรายได้กลาง: บิลทุกใบพร้อมสถานะการเงิน ประเภท บริษัท และเหตุผลของราคา
export async function GET(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const data = await getRevenueLedger();
    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('[AdminRevenueLedger] Error:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถโหลดสมุดรายได้ได้' }, { status: 500 });
  }
}
