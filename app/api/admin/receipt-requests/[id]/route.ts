import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { companyRequestForAdmin, serializeSponsorReceiptRequest } from '@/lib/services/sponsorReceiptRequestService';

export const dynamic = 'force-dynamic';

// PATCH /api/admin/receipt-requests/[id] - คำขอจากบัญชีบริษัท: ออกใบเสร็จแล้ว (ต้องมีเลขที่) / ปฏิเสธ (ต้องมีเหตุผล) / ยกเลิกผล
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = getAdminSessionFromRequest(req);
  if (!admin) {
    return NextResponse.json({ success: false, message: 'ไม่มีสิทธิ์เข้าถึง' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const action = body.action;
    const reason = String(body.reason ?? '').trim().slice(0, 500);
    const receiptNo = String(body.receiptNo ?? '').trim().slice(0, 255);

    if (action !== 'issue' && action !== 'reject' && action !== 'reset') {
      return NextResponse.json({ success: false, message: 'คำสั่งไม่ถูกต้อง' }, { status: 400 });
    }
    if (action === 'issue' && !receiptNo) {
      return NextResponse.json({ success: false, message: 'กรุณาระบุเลขที่ใบเสร็จ' }, { status: 400 });
    }
    if (action === 'reject' && !reason) {
      return NextResponse.json({ success: false, message: 'กรุณาระบุเหตุผลที่ปฏิเสธ' }, { status: 400 });
    }

    const exists = await prisma.sponsor_receipt_requests.findUnique({ where: { id }, select: { status: true } });
    if (!exists) {
      return NextResponse.json({ success: false, message: 'ไม่พบคำขอนี้' }, { status: 404 });
    }
    if (exists.status === 'cancelled') {
      return NextResponse.json({ success: false, message: 'บริษัทยกเลิกคำขอนี้แล้ว' }, { status: 400 });
    }

    const row = await prisma.sponsor_receipt_requests.update({
      where: { id },
      data:
        action === 'reset'
          ? { status: 'pending', receipt_no: null, rejection_reason: null, reviewed_by: null, reviewed_at: null }
          : {
              status: action === 'issue' ? 'issued' : 'rejected',
              receipt_no: action === 'issue' ? receiptNo : null,
              rejection_reason: action === 'reject' ? reason : null,
              reviewed_by: admin.username,
              reviewed_at: new Date(),
            },
      include: { sponsor: { select: { name: true, contact_email: true } } },
    });

    return NextResponse.json({ success: true, request: await companyRequestForAdmin(serializeSponsorReceiptRequest(row)) });
  } catch (error) {
    console.error('[AdminReceiptRequests] PATCH Error:', error);
    return NextResponse.json({ success: false, message: 'บันทึกผลไม่สำเร็จ' }, { status: 500 });
  }
}
