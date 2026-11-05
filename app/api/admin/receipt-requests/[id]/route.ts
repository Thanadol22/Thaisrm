import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { setReceiptRequestPrinted } from '@/lib/services/sponsorReceiptRequestService';

export const dynamic = 'force-dynamic';

// PATCH /api/admin/receipt-requests/[id] - ติ๊กว่าพิมพ์ใบเสร็จแล้ว { printed: boolean } (id = company:<id> หรือ slip:<slip_id>)
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = getAdminSessionFromRequest(req);
  if (!admin) {
    return NextResponse.json({ success: false, message: 'ไม่มีสิทธิ์เข้าถึง' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    if (typeof body.printed !== 'boolean') {
      return NextResponse.json({ success: false, message: 'คำสั่งไม่ถูกต้อง' }, { status: 400 });
    }

    const result = await setReceiptRequestPrinted(decodeURIComponent(id), body.printed, admin.username);
    if (!result.ok) {
      return NextResponse.json({ success: false, message: result.message }, { status: result.status });
    }
    return NextResponse.json({ success: true, request: result.request });
  } catch (error) {
    console.error('[AdminReceiptRequests] PATCH Error:', error);
    return NextResponse.json({ success: false, message: 'บันทึกไม่สำเร็จ' }, { status: 500 });
  }
}

export const PATCH = withAdminAudit(handlePATCH, { target: 'receipt_request', action: 'update' });
