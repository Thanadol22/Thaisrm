import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { accountJson, getAccountFromRequest, unauthorized } from '@/lib/security/accountSession';
import { limitRequests } from '@/lib/services/accountAuthService';
import { sanitizePayer } from '@/lib/receiptRequest';
import { createSponsorReceiptRequest, getRequestableItems, serializeSponsorReceiptRequest } from '@/lib/services/sponsorReceiptRequestService';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export const dynamic = 'force-dynamic';

async function sponsorOf(id: string) {
  return prisma.sponsors.findUnique({ where: { id }, select: { id: true, name: true, contact_email: true } });
}

// GET /api/account/sponsor/receipt-requests - รายการที่ขอใบเสร็จได้ + คำขอที่เคยส่ง (ใหม่สุดก่อน)
export async function GET(req: NextRequest) {
  try {
    const account = await getAccountFromRequest(req, 'sponsor');
    if (!account) return unauthorized();
    const sponsor = await sponsorOf(account.id);
    if (!sponsor) return unauthorized();

    const [items, rows] = await Promise.all([
      getRequestableItems(sponsor),
      prisma.sponsor_receipt_requests.findMany({ where: { sponsor_id: sponsor.id }, orderBy: { created_at: 'desc' } }),
    ]);
    const requests = rows.map(serializeSponsorReceiptRequest);
    // ผู้รับใบเสร็จจากคำขอล่าสุด ใช้เติมฟอร์มให้ ไม่ต้องกรอกใหม่ทุกครั้ง
    const last = requests[0];
    const defaults = {
      payerName: last?.payerName || sponsor.name,
      branchName: last?.branchName || '',
      payerAddress: last?.payerAddress || '',
      payerTaxId: last?.payerTaxId || '',
      payerPhone: last?.payerPhone || '',
    };
    return accountJson(account, { success: true, items, requests, defaults });
  } catch (error) {
    console.error('[AccountReceiptRequests] GET Error:', error);
    return NextResponse.json({ success: false, message: 'โหลดข้อมูลคำขอใบเสร็จไม่สำเร็จ' }, { status: 500 });
  }
}

// POST /api/account/sponsor/receipt-requests - ส่งคำขอใบเสร็จ { keys, payerName, branchName, payerAddress, payerTaxId, payerPhone, note }
export async function POST(req: NextRequest) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  const limited = limitRequests(req, 'receipt-request', 5);
  if (limited) return limited;

  try {
    const account = await getAccountFromRequest(req, 'sponsor');
    if (!account) return unauthorized();
    const sponsor = await sponsorOf(account.id);
    if (!sponsor) return unauthorized();

    const body = await req.json().catch(() => ({}));
    const keys: string[] = Array.isArray(body.keys) ? body.keys.filter((k: unknown) => typeof k === 'string').slice(0, 200) : [];
    const result = await createSponsorReceiptRequest(sponsor, keys, sanitizePayer(body));
    if (!result.ok) return accountJson(account, { success: false, message: result.message }, { status: 400 });
    return accountJson(account, { success: true, message: 'ส่งคำขอใบเสร็จเรียบร้อยแล้ว รอเจ้าหน้าที่ดำเนินการ', request: result.request });
  } catch (error) {
    console.error('[AccountReceiptRequests] POST Error:', error);
    return NextResponse.json({ success: false, message: 'ส่งคำขอใบเสร็จไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
