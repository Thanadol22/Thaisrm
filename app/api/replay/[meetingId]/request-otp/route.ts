import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { discardUnusedOtp, issueOtp, isOtpLocked, OTP_TOO_MANY_ATTEMPTS_MESSAGE, OTP_TTL_MS } from '@/lib/security/otpCode';
import { normalizeEmail } from '@/lib/security/accountSession';
import { replayOtpKey } from '@/lib/security/replaySession';
import { sendAccountOtpEmail } from '@/lib/email';
import { limitRequests, maskEmail } from '@/lib/services/accountAuthService';
import { findReplayViewer, REPLAY_NOT_ELIGIBLE_MESSAGE } from '@/lib/services/replayVideoService';
import { decodeMeetingParam } from '@/lib/replayVideos';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

/** ขอรหัสใหม่ของอีเมลเดียวกันได้หลังจากนี้ (กันการยิงขอรหัสวนจนอีเมลผู้ใช้เต็มและโควตาส่งอีเมลหมด) */
const RESEND_SECONDS = 60;
/** คีย์ที่กำลังออกรหัสอยู่ในเครื่องนี้ (กันคำขอพร้อมกันผ่านการตรวจ 60 วินาทีไปด้วยกันแล้วส่งอีเมลสองฉบับ) */
const issuing = new Set<string>();

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ meetingId: string }> };

// POST /api/replay/[meetingId]/request-otp - ขอรหัสเข้าชมวิดีโอย้อนหลัง
// (เฉพาะสมาชิกสถานะปกติที่ลงการประชุมหลักของรอบนี้ ไม่ดูการชำระเงิน — กฎอยู่ที่ isReplayEligible)
export async function POST(req: NextRequest, { params }: Ctx) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  // ต่อ IP เผื่อแพทย์หลายคนใช้เครือข่ายโรงพยาบาลเดียวกัน (ต่ออีเมลคุมด้วย RESEND_SECONDS)
  const limited = limitRequests(req, 'replay-otp', 30);
  if (limited) return limited;

  try {
    const meetingId = decodeMeetingParam((await params).meetingId);
    const body = await req.json().catch(() => ({}));
    const email = normalizeEmail(body.email);
    // เกณฑ์เดียวกับอีเมลในรายชื่อผู้เข้าร่วม (eventPassService) ผู้มีสิทธิ์ทุกคนจึงผ่านด่านนี้ได้
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return NextResponse.json({ success: false, message: 'รูปแบบอีเมลไม่ถูกต้อง' }, { status: 400 });
    }

    const meeting = await prisma.meetings.findUnique({
      where: { meeting_id: meetingId },
      select: { meeting_name: true },
    });
    if (!meeting) return NextResponse.json({ success: false, message: 'ไม่พบการประชุมนี้' }, { status: 404 });

    const viewer = await findReplayViewer(meetingId, email);
    if (!viewer) return NextResponse.json({ success: false, message: REPLAY_NOT_ELIGIBLE_MESSAGE }, { status: 404 });

    const otpKey = replayOtpKey(meetingId, email);
    if (issuing.has(otpKey)) {
      return NextResponse.json({ success: false, message: 'กำลังส่งรหัส กรุณารอสักครู่' }, { status: 429, headers: { 'Retry-After': '5' } });
    }
    issuing.add(otpKey);
    try {
      const recent = await prisma.sponsor_otp_codes.findFirst({
        // issueOtp เก็บคีย์เป็นตัวพิมพ์เล็ก จึงเทียบแบบไม่สนตัวพิมพ์ (เหมือน otpCode.ts)
        where: {
          email: { equals: otpKey, mode: 'insensitive' },
          is_used: false,
          created_at: { gte: new Date(Date.now() - RESEND_SECONDS * 1000) },
        },
        select: { created_at: true },
      });
      if (recent) {
        const wait = Math.max(1, RESEND_SECONDS - Math.floor((Date.now() - recent.created_at.getTime()) / 1000));
        return NextResponse.json(
          {
            success: false,
            message: `เพิ่งส่งรหัสไปแล้ว กรุณารอ ${wait} วินาทีแล้วขอใหม่ หรือตรวจสอบกล่องจดหมายและจดหมายขยะ`,
          },
          { status: 429, headers: { 'Retry-After': String(wait) } },
        );
      }

      if (await isOtpLocked(otpKey)) {
        return NextResponse.json({ success: false, message: OTP_TOO_MANY_ATTEMPTS_MESSAGE }, { status: 429 });
      }

      const otpCode = await issueOtp(otpKey);
      const sent = await sendAccountOtpEmail(email, {
        otpCode,
        purpose: 'replay',
        recipientName: viewer.name,
        meetingName: meeting.meeting_name,
        expiresInMinutes: OTP_TTL_MS / 60000,
      });
      if (!sent.success) {
        // ไม่มีรหัสไปถึงผู้ใช้: ลบทิ้งเพื่อให้ขอใหม่ได้ทันที (ไม่ติดการรอ 60 วินาที)
        await discardUnusedOtp(otpKey);
        return NextResponse.json({ success: false, message: 'ส่งรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 502 });
      }
      return NextResponse.json({
        success: true,
        message: `ส่งรหัสยืนยัน 6 หลักไปที่ ${maskEmail(email)} แล้ว รหัสใช้ได้ 10 นาที`,
      });
    } finally {
      issuing.delete(otpKey);
    }
  } catch (error) {
    console.error('[ReplayRequestOtp] Error:', error);
    return NextResponse.json({ success: false, message: 'ส่งรหัสยืนยันไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
