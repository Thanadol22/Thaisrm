import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { accountJson, getAccountFromRequest, unauthorized } from '@/lib/security/accountSession';
import { serializeSponsorReceiptRequest } from '@/lib/services/sponsorReceiptRequestService';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export const dynamic = 'force-dynamic';

// DELETE /api/account/sponsor/receipt-requests/[id] - บริษัทยกเลิกคำขอที่ยังรอดำเนินการ (เก็บประวัติไว้เป็นสถานะยกเลิก)
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  try {
    const account = await getAccountFromRequest(req, 'sponsor');
    if (!account) return unauthorized();

    const { id } = await params;
    const { count } = await prisma.sponsor_receipt_requests.updateMany({
      where: { id, sponsor_id: account.id, status: 'pending' },
      data: { status: 'cancelled' },
    });
    if (count === 0) {
      return accountJson(account, { success: false, message: 'ยกเลิกได้เฉพาะคำขอที่ยังรอดำเนินการ' }, { status: 400 });
    }
    const row = await prisma.sponsor_receipt_requests.findUniqueOrThrow({ where: { id } });
    return accountJson(account, { success: true, message: 'ยกเลิกคำขอแล้ว', request: serializeSponsorReceiptRequest(row) });
  } catch (error) {
    console.error('[AccountReceiptRequests] DELETE Error:', error);
    return NextResponse.json({ success: false, message: 'ยกเลิกคำขอไม่สำเร็จ' }, { status: 500 });
  }
}
