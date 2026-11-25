import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { isUploadedSlipUrl, SLIP_URL_INVALID_MESSAGE } from '@/lib/slipUrl';
import { extractOtpSessionFromRequest } from '@/lib/security/otpSessionAuth';
import { buildSponsorPortalData } from '@/lib/services/sponsorPortalService';
import { attachSlipToBill, CANCELLED_BILL_MESSAGE, findSponsorBill, notifySlipReceived } from '@/lib/services/sponsorSlipAttachService';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      sponsorId,
      contactEmail,
      slip_url,
      targetSlipId,
      targetTicketCode,
      sessionToken,
    } = body;

    if (!sponsorId || !contactEmail || !slip_url) {
      return NextResponse.json(
        { success: false, message: 'ข้อมูลไม่ครบถ้วน (กรุณาระบุหลักฐานสลิปโอนเงิน)' },
        { status: 400 }
      );
    }

    if (!isUploadedSlipUrl(slip_url)) {
      return NextResponse.json({ success: false, message: SLIP_URL_INVALID_MESSAGE, code: 'SLIP_URL_INVALID' }, { status: 400 });
    }

    // ตรวจสอบความถูกต้องของสิทธิ์การเข้าใช้งาน
    const session = extractOtpSessionFromRequest(req, sessionToken);
    if (
      !session ||
      session.email !== contactEmail.trim().toLowerCase() ||
      session.userType !== 'sponsor' ||
      (session.sponsorId && session.sponsorId !== sponsorId)
    ) {
      return NextResponse.json(
        { success: false, message: 'สิทธิ์การเข้าใช้งานหมดอายุหรือไม่ถูกต้อง กรุณายืนยันตัวตนด้วยรหัส OTP ใหม่อีกครั้ง' },
        { status: 401 }
      );
    }

    // บริษัทของผู้ใช้ (ตามอีเมลที่ยืนยันแล้ว) ใช้จำกัดว่าแก้ได้เฉพาะรายการของบริษัทตัวเอง
    const ownSponsor = await prisma.sponsors.findFirst({
      where: { id: sponsorId, contact_email: { equals: session.email, mode: 'insensitive' }, is_active: true },
      select: { id: true, name: true, contact_email: true },
    });
    if (!ownSponsor) {
      return NextResponse.json(
        { success: false, message: 'สิทธิ์การเข้าใช้งานหมดอายุหรือไม่ถูกต้อง กรุณายืนยันตัวตนด้วยรหัส OTP ใหม่อีกครั้ง' },
        { status: 401 }
      );
    }

    // แนบได้เฉพาะบิลของบริษัทนี้ที่ยังต้องแนบสลิป (เกณฑ์เดียวกับหน้า /account) ไม่สร้างบิลใหม่
    if (!targetSlipId && !targetTicketCode) {
      return NextResponse.json({ success: false, message: 'กรุณาเลือกรายการที่ต้องการแนบสลิป' }, { status: 400 });
    }
    const targetRecord = await findSponsorBill(ownSponsor, session.email, { slipId: targetSlipId, ticketCode: targetTicketCode });
    if (!targetRecord) {
      return NextResponse.json({ success: false, message: 'ไม่พบรายการชำระเงินนี้ในบัญชีของบริษัท' }, { status: 404 });
    }
    // รายการที่แอดมินยกเลิกและคืนสิทธิ์แล้ว ส่งสลิปเพิ่มไม่ได้ (ต้องลงทะเบียนใหม่)
    if (targetRecord.status === 'cancelled') {
      return NextResponse.json({ success: false, message: CANCELLED_BILL_MESSAGE }, { status: 409 });
    }
    const portal = await buildSponsorPortalData(session.email);
    if (!portal?.slips.find((s) => s.slip_id === targetRecord.slip_id)?.requiresSlipUpload) {
      return NextResponse.json({ success: false, message: 'รายการนี้ส่งสลิปแล้ว หรือไม่ต้องชำระเงินเพิ่ม' }, { status: 409 });
    }

    // เก็บแค่สลิปใหม่ คงยอดเงินและข้อมูลอื่นของบิลไว้ตามเดิม
    const updatedOrCreatedSlip = await attachSlipToBill(targetRecord, slip_url);

    // แปลง BigInt → string ก่อน serialize เพื่อป้องกัน "Do not know how to serialize a BigInt"
    const safeSlip = updatedOrCreatedSlip
      ? {
          slip_id: updatedOrCreatedSlip.slip_id,
          ticket_code: updatedOrCreatedSlip.ticket_code,
          status: updatedOrCreatedSlip.status,
          slip_url: updatedOrCreatedSlip.slip_url,
          id: updatedOrCreatedSlip.id?.toString?.() ?? null,
        }
      : null;

    // แจ้งรับสลิปกลับไปยังอีเมลบริษัทที่ยืนยันตัวตนด้วย OTP
    if (updatedOrCreatedSlip) {
      notifySlipReceived({ to: session.email, sponsorId, bill: updatedOrCreatedSlip, fallbackCompanyName: ownSponsor.name });
    }

    return NextResponse.json({
      success: true,
      message: 'แนบสลิปการโอนเงินเรียบร้อยแล้ว เจ้าหน้าที่จะทำการตรวจสอบข้อมูล',
      slip: safeSlip,
    });

  } catch (error: any) {
    console.error('[SponsorUploadSlip] Error:', error);
    return NextResponse.json(
      { success: false, message: 'เกิดข้อผิดพลาดในการแนบสลิป กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}
