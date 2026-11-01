import { NextRequest, NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { checkSponsorBillConsistency } from '@/lib/services/sponsorBillConsistencyService';

export const dynamic = 'force-dynamic';

// GET /api/admin/sponsors/bill-check - บิลบริษัทที่ข้อมูลไม่ตรงกันระหว่างพอร์ทัลบริษัทกับระบบแอดมิน (เลขที่บิล ยอดเงิน สถานะ คำขอใบเสร็จ)
export async function GET(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    return NextResponse.json({ success: true, issues: await checkSponsorBillConsistency() });
  } catch (error) {
    console.error('[AdminSponsorBillCheck] Error:', error);
    return NextResponse.json({ success: false, error: 'ตรวจบิลไม่สำเร็จ' }, { status: 500 });
  }
}
