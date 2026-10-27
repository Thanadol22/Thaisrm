import { NextRequest, NextResponse, after } from 'next/server';
import prisma from '@/lib/prisma';
import { sendSponsorSlipReceivedEmail } from '@/lib/email';
import { extractOtpSessionFromRequest } from '@/lib/security/otpSessionAuth';
import { toSponsorAttachedSlipUrl } from '@/lib/adminAttachedSlip';
import { Prisma } from '@prisma/client';
import { autoVerifySlip } from '@/lib/services/slipAutoVerifyService';

const NO_SLIP_URLS = new Set(['PAY_LATER', 'pay_later_pending', '/placeholder-slip.png', 'GROUP_REGISTRATION', 'GROUP_MEMBERSHIP']);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      sponsorId,
      contactEmail,
      meetingId,
      slip_url,
      targetSlipId,
      targetTicketCode,
      sessionToken,
      // legacy fields (ไม่บังคับใช้แล้ว แต่รับไว้เผื่อ fallback สร้างรายการใหม่)
      sponsorName,
      amount,
      bank,
      transfer_date,
      transfer_time,
      ref_no,
    } = body;

    if (!sponsorId || !contactEmail || !slip_url) {
      return NextResponse.json(
        { success: false, message: 'ข้อมูลไม่ครบถ้วน (กรุณาระบุหลักฐานสลิปโอนเงิน)' },
        { status: 400 }
      );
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

    const prismaAny = prisma as any;
    let targetRecord: any = null;

    // 1. ค้นหารายการเดิมตาม targetSlipId หรือ targetTicketCode เฉพาะรายการของบริษัทนี้
    //    (เกณฑ์เดียวกับรายการที่แสดงในพอร์ทัลบริษัท)
    if (targetSlipId || targetTicketCode) {
      targetRecord = await prisma.payment_slips.findFirst({
        where: {
          AND: [
            {
              OR: [
                ...(targetSlipId ? [{ slip_id: targetSlipId }] : []),
                ...(targetTicketCode ? [{ ticket_code: targetTicketCode }] : []),
              ],
            },
            {
              OR: [
                { guest_email: { equals: session.email, mode: 'insensitive' } },
                { guest_email: { equals: ownSponsor.contact_email, mode: 'insensitive' } },
                { guest_workplace: { equals: ownSponsor.name, mode: 'insensitive' } },
                { selected_activities: { path: ['sponsorId'], equals: ownSponsor.id } },
              ],
            },
          ],
        },
      });
      if (!targetRecord) {
        return NextResponse.json(
          { success: false, message: 'ไม่พบรายการชำระเงินนี้ในบัญชีของบริษัท' },
          { status: 404 }
        );
      }
    }

    // รายการที่แอดมินยกเลิกและคืนสิทธิ์แล้ว ส่งสลิปเพิ่มไม่ได้ (ต้องลงทะเบียนใหม่)
    if (targetRecord?.status === 'cancelled') {
      return NextResponse.json(
        {
          success: false,
          message: 'รายการนี้ถูกยกเลิกโดยเจ้าหน้าที่แล้ว ไม่สามารถส่งสลิปได้ หากต้องการเข้าร่วมกรุณาลงทะเบียนใหม่',
        },
        { status: 409 }
      );
    }

    let updatedOrCreatedSlip: any = null;

    const currentUrl: string = targetRecord?.slip_url || '';
    const hasPaidSlip = Boolean(currentUrl) && !NO_SLIP_URLS.has(currentUrl) && !currentUrl.startsWith('TEMP_');

    if (targetRecord && targetRecord.status === 'approved' && !hasPaidSlip) {
      // อนุมัติสิทธิ์แล้ว รอชำระเงิน: คงสิทธิ์ผู้เข้าร่วมไว้ เก็บสลิปเป็นสลิปที่รออนุมัติการชำระเงิน
      // แอดมินตรวจยอดแล้วกดอนุมัติ (ชำระเรียบร้อย) หรือไม่อนุมัติ (กลับเป็นรอชำระเงิน ให้แนบใหม่)
      updatedOrCreatedSlip = await prisma.payment_slips.update({
        where: { id: targetRecord.id },
        data: {
          slip_url: toSponsorAttachedSlipUrl(slip_url),
          rejection_reason: null,
          auto_verify: Prisma.DbNull,
          updated_at: new Date(),
        },
      });
    } else if (targetRecord) {
      // อัปเดตรายการเดิม — เก็บแค่ slip_url ใหม่ + รีเซ็ตสถานะเป็น pending
      // preserve ค่าเดิมทั้งหมด (amount, bank, date, time) จาก DB โดยไม่ต้องรับจาก frontend
      updatedOrCreatedSlip = await prisma.payment_slips.update({
        where: { id: targetRecord.id },
        data: {
          slip_url: slip_url,
          status: 'pending',
          rejection_reason: null,
          auto_verify: Prisma.DbNull,
          updated_at: new Date(),
        },
      });
    } else {
      // fallback: สร้างรายการสลิปใหม่ (กรณีไม่พบรายการเดิมใน DB)
      const newSlipId = `SLIP-SPON-${Date.now().toString(36).toUpperCase()}`;
      if (prismaAny.payment_slips) {
        updatedOrCreatedSlip = await prismaAny.payment_slips.create({
          data: {
            slip_id: newSlipId,
            meeting_id: meetingId || 'TSRM34',
            guest_name: sponsorName || 'ตัวแทนบริษัทสปอนเซอร์',
            guest_email: contactEmail,
            is_member: false,
            amount: Number(amount) || 0,
            bank: bank || null,
            transfer_date: transfer_date || null,
            transfer_time: transfer_time || null,
            ref_no: ref_no || null,
            slip_url: slip_url,
            status: 'pending',
          },
        });
      } else {
        const inserted: any[] = await prisma.$queryRaw`
          INSERT INTO payment_slips (
            slip_id, meeting_id, guest_name, guest_email, is_member,
            amount, bank, transfer_date, transfer_time, ref_no, slip_url, status, created_at, updated_at
          )
          VALUES (
            ${newSlipId}, ${meetingId || 'TSRM34'}, ${sponsorName || 'ตัวแทนบริษัทสปอนเซอร์'}, ${contactEmail}, false,
            ${Number(amount) || 0}, ${bank || null}, ${transfer_date || null}, ${transfer_time || null}, ${ref_no || null}, ${slip_url}, 'pending', NOW(), NOW()
          )
          RETURNING *
        `;
        updatedOrCreatedSlip = inserted[0] || null;
      }
    }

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

    // สลิปของรายการเดิม (ยอดจากระบบ): ตรวจกับ EasySlip ผ่านแล้วอนุมัติทันที
    // รายการที่สร้างใหม่ใช้ยอดที่ส่งมาจากหน้าเว็บ จึงให้เจ้าหน้าที่ตรวจเอง
    const autoVerify = targetRecord && updatedOrCreatedSlip ? await autoVerifySlip(updatedOrCreatedSlip.slip_id) : null;
    const autoApproved = autoVerify?.status === 'approved';

    // แจ้งรับสลิปกลับไปยังอีเมลบริษัทที่ยืนยันตัวตนด้วย OTP (อนุมัติอัตโนมัติแล้วได้อีเมลแจ้งผลแทน)
    if (updatedOrCreatedSlip && !autoApproved) {
      const slipMeetingId = updatedOrCreatedSlip.meeting_id || meetingId;
      const [sponsor, meeting] = await Promise.all([
        prisma.sponsors.findUnique({ where: { id: sponsorId }, select: { name: true, contact_name: true } }).catch(() => null),
        slipMeetingId
          ? prisma.meetings.findUnique({ where: { meeting_id: slipMeetingId }, select: { meeting_name: true } }).catch(() => null)
          : null,
      ]);
      after(() =>
        sendSponsorSlipReceivedEmail({
          to: session.email,
          companyName: sponsor?.name || sponsorName || 'บริษัท',
          contactName: sponsor?.contact_name,
          meetingName: meeting?.meeting_name || 'การประชุมวิชาการ',
          ticketCode: updatedOrCreatedSlip.ticket_code,
          amount: Number(updatedOrCreatedSlip.amount) || null,
        }).catch((mailErr) => console.error('[SponsorUploadSlip] Failed to send slip received email:', mailErr))
      );
    }

    return NextResponse.json({
      success: true,
      message: autoApproved
        ? 'ตรวจสอบสลิปเรียบร้อยแล้ว ระบบอนุมัติการชำระเงินและส่งอีเมลแจ้งผลแล้ว'
        : 'แนบสลิปการโอนเงินเรียบร้อยแล้ว เจ้าหน้าที่จะทำการตรวจสอบข้อมูล',
      slip: safeSlip ? { ...safeSlip, status: autoApproved ? 'approved' : safeSlip.status } : null,
      autoVerify,
    });

  } catch (error: any) {
    console.error('[SponsorUploadSlip] Error:', error);
    return NextResponse.json(
      { success: false, message: 'เกิดข้อผิดพลาดในการแนบสลิป กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}
