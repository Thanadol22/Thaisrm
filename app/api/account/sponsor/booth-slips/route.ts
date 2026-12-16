import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { accountJson, getAccountFromRequest, unauthorized } from '@/lib/security/accountSession';
import { limitRequests } from '@/lib/services/accountAuthService';
import { getPaymentChannel } from '@/lib/services/settingsService';
import { currentBoothMeeting, isUploadedSlipUrl, serializeBoothSlip } from '@/lib/services/boothSlipService';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export const dynamic = 'force-dynamic';

const include = { meeting: { select: { meeting_name: true } } } as const;

// GET /api/account/sponsor/booth-slips - สลิปค่าบูธที่บริษัทเคยส่ง (ใหม่สุดก่อน)
export async function GET(req: NextRequest) {
  try {
    const account = await getAccountFromRequest(req, 'sponsor');
    if (!account) return unauthorized();

    const [slips, meeting, bank] = await Promise.all([
      prisma.sponsor_booth_slips.findMany({ where: { sponsor_id: account.id }, orderBy: { created_at: 'desc' }, include }),
      currentBoothMeeting(),
      getPaymentChannel(),
    ]);
    return accountJson(account, { success: true, meeting, bank, slips: slips.map(serializeBoothSlip) });
  } catch (error) {
    console.error('[AccountBoothSlips] GET Error:', error);
    return NextResponse.json({ success: false, message: 'โหลดรายการสลิปค่าบูธไม่สำเร็จ' }, { status: 500 });
  }
}

// POST /api/account/sponsor/booth-slips - ส่งสลิปค่าบูธ (ฟอร์มมีแค่ไฟล์สลิป)
export async function POST(req: NextRequest) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  const limited = limitRequests(req, 'booth-slip', 5);
  if (limited) return limited;

  try {
    const account = await getAccountFromRequest(req, 'sponsor');
    if (!account) return unauthorized();

    const body = await req.json().catch(() => ({}));
    if (!isUploadedSlipUrl(body.slipUrl)) {
      return accountJson(account, { success: false, message: 'กรุณาแนบไฟล์สลิปโอนเงิน' }, { status: 400 });
    }

    const meeting = await currentBoothMeeting();
    if (!meeting) {
      return accountJson(account, { success: false, message: 'ยังไม่มีการประชุมที่รับสลิปค่าบูธ กรุณาติดต่อสมาคมฯ' }, { status: 400 });
    }

    const slip = await prisma.sponsor_booth_slips.create({
      data: { sponsor_id: account.id, meeting_id: meeting.meeting_id, slip_url: String(body.slipUrl).trim() },
      include,
    });
    return accountJson(account, { success: true, message: 'ส่งสลิปค่าบูธเรียบร้อยแล้ว รอเจ้าหน้าที่ตรวจสอบ', slip: serializeBoothSlip(slip) });
  } catch (error) {
    console.error('[AccountBoothSlips] POST Error:', error);
    return NextResponse.json({ success: false, message: 'ส่งสลิปค่าบูธไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
