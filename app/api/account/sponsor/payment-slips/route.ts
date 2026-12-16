import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { accountJson, getAccountFromRequest, unauthorized } from '@/lib/security/accountSession';
import { limitRequests } from '@/lib/services/accountAuthService';
import { isUploadedSlipUrl } from '@/lib/services/boothSlipService';
import { buildSponsorPortalData, type SponsorPortalData } from '@/lib/services/sponsorPortalService';
import { getPaymentChannel } from '@/lib/services/settingsService';
import { getSponsorBillLinks } from '@/lib/services/sponsorReceiptRequestService';
import { attachSlipToBill, CANCELLED_BILL_MESSAGE, findSponsorBill, notifySlipReceived } from '@/lib/services/sponsorSlipAttachService';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export const dynamic = 'force-dynamic';

const billLinkFields = (l: Awaited<ReturnType<typeof getSponsorBillLinks>>[number] | undefined) => ({
  billTitle: l?.title || '',
  billType: l?.billType || '',
  billStatus: l?.statusKey || '',
  billStatusLabel: l?.statusLabel || '',
  receipt: l?.receipt ?? 'not_applicable',
  receiptLabel: l?.receiptLabel || '',
  canRequestReceipt: l?.canRequestReceipt ?? false,
});

const sponsorOf = (id: string) => prisma.sponsors.findUnique({ where: { id }, select: { id: true, name: true, contact_email: true } });

/** บิลที่มียอดชำระ: ชื่อรอบ สถานะบิล และสถานะใบเสร็จ ใช้ระบบกลางชุดเดียวกับแท็บบิลและขอใบเสร็จ */
async function paymentItems(data: SponsorPortalData, sponsor: { id: string; name: string; contact_email: string }) {
  const linkOf = new Map((await getSponsorBillLinks(sponsor)).filter((l) => l.slipId).map((l) => [l.slipId as string, l]));
  return data.slips
    .filter((s) => s.amount > 0)
    .map((s) => ({
      ...billLinkFields(linkOf.get(s.slip_id)),
      slipId: s.slip_id,
      ticketCode: s.ticket_code,
      meetingName: s.meeting_name,
      title: s.title,
      amount: s.amount,
      itemStatus: s.itemStatus,
      statusKey: s.statusKey,
      requiresSlipUpload: s.requiresSlipUpload,
      rejectionReason: s.rejection_reason || null,
      attendeeNames: s.attendeeNames as string[],
      attendees: s.attendeePeople as { name: string; nameEn: string }[],
      createdAt: s.created_at,
    }));
}

// GET /api/account/sponsor/payment-slips - บิลที่ต้องแนบสลิป (ชำระภายหลัง / ถูกส่งกลับ) และบิลที่ส่งสลิปแล้ว
export async function GET(req: NextRequest) {
  try {
    const account = await getAccountFromRequest(req, 'sponsor');
    if (!account) return unauthorized();
    const [data, sponsor] = await Promise.all([buildSponsorPortalData(account.email), sponsorOf(account.id)]);
    if (!data || !sponsor) return unauthorized();
    return accountJson(account, { success: true, items: await paymentItems(data, sponsor), bank: await getPaymentChannel() });
  } catch (error) {
    console.error('[AccountPaymentSlips] GET Error:', error);
    return NextResponse.json({ success: false, message: 'โหลดรายการชำระเงินไม่สำเร็จ' }, { status: 500 });
  }
}

// POST /api/account/sponsor/payment-slips - แนบสลิปให้บิล (แนบได้เฉพาะบิลที่ยังต้องแนบสลิป)
export async function POST(req: NextRequest) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  const limited = limitRequests(req, 'payment-slip', 10);
  if (limited) return limited;

  try {
    const account = await getAccountFromRequest(req, 'sponsor');
    if (!account) return unauthorized();

    const body = await req.json().catch(() => ({}));
    const slipId = String(body.slipId ?? '').trim();
    if (!slipId || !isUploadedSlipUrl(body.slipUrl)) {
      return accountJson(account, { success: false, message: 'กรุณาแนบไฟล์สลิปโอนเงิน' }, { status: 400 });
    }

    const sponsor = await sponsorOf(account.id);
    if (!sponsor) return unauthorized();

    const bill = await findSponsorBill(sponsor, account.email, { slipId });
    if (!bill) return accountJson(account, { success: false, message: 'ไม่พบรายการชำระเงินนี้ในบัญชีของบริษัท' }, { status: 404 });
    if (bill.status === 'cancelled') return accountJson(account, { success: false, message: CANCELLED_BILL_MESSAGE }, { status: 409 });

    // ใช้เกณฑ์เดียวกับรายการที่แสดง: แนบได้เฉพาะบิลที่ยังไม่ได้ส่งสลิป หรือถูกส่งกลับให้แก้ไข
    const data = await buildSponsorPortalData(account.email);
    if (!data?.slips.find((s) => s.slip_id === slipId)?.requiresSlipUpload) {
      return accountJson(account, { success: false, message: 'รายการนี้ส่งสลิปแล้ว หรือไม่ต้องชำระเงินเพิ่ม' }, { status: 409 });
    }

    const updated = await attachSlipToBill(bill, String(body.slipUrl).trim());
    notifySlipReceived({ to: account.email, sponsorId: sponsor.id, bill: updated });

    const refreshed = await buildSponsorPortalData(account.email);
    return accountJson(account, {
      success: true,
      message: 'แนบสลิปเรียบร้อยแล้ว เจ้าหน้าที่จะตรวจสอบยอดเงิน',
      items: refreshed ? await paymentItems(refreshed, sponsor) : [],
    });
  } catch (error) {
    console.error('[AccountPaymentSlips] POST Error:', error);
    return NextResponse.json({ success: false, message: 'แนบสลิปไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
