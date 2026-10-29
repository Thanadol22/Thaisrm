import { NextRequest, NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { listAllReceiptRequests } from '@/lib/services/sponsorReceiptRequestService';

export const dynamic = 'force-dynamic';

// GET /api/admin/receipt-requests - คำขอใบเสร็จทุกช่องทาง (บัญชีบริษัท + แจ้งตอนลงทะเบียน) รอดำเนินการก่อน
export async function GET(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, message: 'ไม่มีสิทธิ์เข้าถึง' }, { status: 401 });
  }

  try {
    return NextResponse.json({ success: true, requests: await listAllReceiptRequests() });
  } catch (error) {
    console.error('[AdminReceiptRequests] GET Error:', error);
    return NextResponse.json({ success: false, message: 'โหลดคำขอใบเสร็จไม่สำเร็จ' }, { status: 500 });
  }
}
