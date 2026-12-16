import { NextRequest, NextResponse } from 'next/server';
import { consumeOtp, OTP_TOO_MANY_ATTEMPTS_MESSAGE } from '@/lib/security/otpCode';
import { normalizeEmail } from '@/lib/security/accountSession';
import { replayOtpKey, setReplayCookie } from '@/lib/security/replaySession';
import { limitRequests } from '@/lib/services/accountAuthService';
import { findReplayViewer, REPLAY_NOT_ELIGIBLE_MESSAGE } from '@/lib/services/replayVideoService';
import { decodeMeetingParam } from '@/lib/replayVideos';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ meetingId: string }> };

// POST /api/replay/[meetingId]/verify-otp - ยืนยันรหัส แล้วเข้าหน้ารับชมของรอบนี้
export async function POST(req: NextRequest, { params }: Ctx) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  // ต่อ IP เผื่อหลายคนในเครือข่ายเดียวกัน (การเดารหัสต่ออีเมลคุมด้วย MAX_FAILED_ATTEMPTS ใน otpCode.ts)
  const limited = limitRequests(req, 'replay-verify', 40);
  if (limited) return limited;

  try {
    const meetingId = decodeMeetingParam((await params).meetingId);
    const body = await req.json().catch(() => ({}));
    const email = normalizeEmail(body.email);
    const otp = String(body.otp ?? '').trim();
    if (!email || !/^\d{6}$/.test(otp)) {
      return NextResponse.json({ success: false, message: 'กรุณากรอกรหัสยืนยันเป็นตัวเลข 6 หลัก' }, { status: 400 });
    }

    const check = await consumeOtp(replayOtpKey(meetingId, email), otp);
    if (!check.ok) {
      const tooMany = check.reason === 'too_many_attempts';
      return NextResponse.json(
        { success: false, message: tooMany ? OTP_TOO_MANY_ATTEMPTS_MESSAGE : 'รหัสยืนยันไม่ถูกต้องหรือหมดอายุแล้ว กรุณาขอรหัสใหม่' },
        { status: tooMany ? 429 : 401 }
      );
    }

    // ตรวจสิทธิ์ซ้ำ (สถานะอาจเปลี่ยนระหว่างรอรหัส)
    const viewer = await findReplayViewer(meetingId, email);
    if (!viewer) return NextResponse.json({ success: false, message: REPLAY_NOT_ELIGIBLE_MESSAGE }, { status: 403 });

    const res = NextResponse.json({ success: true, viewer });
    setReplayCookie(res, meetingId, viewer.email);
    return res;
  } catch (error) {
    console.error('[ReplayVerifyOtp] Error:', error);
    return NextResponse.json({ success: false, message: 'เกิดข้อผิดพลาดในการตรวจสอบรหัส' }, { status: 500 });
  }
}
