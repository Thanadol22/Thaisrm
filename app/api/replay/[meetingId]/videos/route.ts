import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { clearReplayCookie, getReplayEmail, REPLAY_SESSION_EXPIRED_MESSAGE } from '@/lib/security/replaySession';
import { findReplayViewer, listReplayVideos } from '@/lib/services/replayVideoService';
import { decodeMeetingParam, replayProgramsOf } from '@/lib/replayVideos';
import { limitRequests } from '@/lib/services/accountAuthService';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ meetingId: string }> };

// GET /api/replay/[meetingId]/videos - วิดีโอที่เปิดแสดงของรอบนี้ (ต้องเข้าสู่ระบบและยังมีสิทธิ์รับชม)
export async function GET(req: NextRequest, { params }: Ctx) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  const limited = limitRequests(req, 'replay-videos', 120);
  if (limited) return limited;

  try {
    const meetingId = decodeMeetingParam((await params).meetingId);
    const email = getReplayEmail(req, meetingId);
    if (!email) {
      return NextResponse.json({ success: false, message: REPLAY_SESSION_EXPIRED_MESSAGE, expired: true }, { status: 401 });
    }

    // ตรวจสิทธิ์ทุกครั้ง: ยกเลิกหรือไม่อนุมัติภายหลังจะดูต่อไม่ได้
    const viewer = await findReplayViewer(meetingId, email);
    if (!viewer) {
      const res = NextResponse.json({ success: false, message: REPLAY_SESSION_EXPIRED_MESSAGE, expired: true }, { status: 401 });
      clearReplayCookie(res, meetingId);
      return res;
    }

    const [videos, meeting] = await Promise.all([
      listReplayVideos(meetingId, { publishedOnly: true }),
      prisma.meetings.findUnique({ where: { meeting_id: meetingId }, select: { activities: true } }),
    ]);
    return NextResponse.json(
      { success: true, viewer, videos, programs: replayProgramsOf(meeting?.activities) },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch (error) {
    console.error('[ReplayVideos] Error:', error);
    return NextResponse.json({ success: false, message: 'ไม่สามารถดึงรายการวิดีโอได้' }, { status: 500 });
  }
}
