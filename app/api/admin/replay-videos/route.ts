import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import {
  countReplayViewers,
  listReplayVideos,
  meetingProgramIds,
  nextReplaySortOrder,
  parseReplayVideoInput,
  serializeReplayVideo,
  toReplayDbData,
} from '@/lib/services/replayVideoService';

export const dynamic = 'force-dynamic';

const unauthorized = () => NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

/**
 * GET /api/admin/replay-videos?meetingId=...
 * วิดีโอทั้งหมดของการประชุม (รวมที่ซ่อนไว้) พร้อมจำนวนผู้มีสิทธิ์รับชม
 */
export async function GET(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) return unauthorized();
  const meetingId = new URL(req.url).searchParams.get('meetingId');
  if (!meetingId) return NextResponse.json({ success: false, error: 'กรุณาระบุงานประชุม' }, { status: 400 });
  try {
    const [videos, viewerCount] = await Promise.all([
      listReplayVideos(meetingId),
      countReplayViewers(meetingId).catch(() => null),
    ]);
    return NextResponse.json({ success: true, data: videos, viewerCount });
  } catch (error) {
    console.error('GET /api/admin/replay-videos error:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถดึงรายการวิดีโอได้' }, { status: 500 });
  }
}

/** POST /api/admin/replay-videos  body: { meetingId, programId, title, videoUrl, ... } */
async function handlePOST(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) return unauthorized();
  try {
    const body = await req.json();
    const meetingId = String(body?.meetingId ?? '').trim();
    if (!meetingId) return NextResponse.json({ success: false, error: 'กรุณาระบุงานประชุม' }, { status: 400 });
    const programIds = await meetingProgramIds(meetingId);
    if (!programIds) return NextResponse.json({ success: false, error: 'ไม่พบงานประชุมนี้' }, { status: 404 });

    const { data, error } = parseReplayVideoInput(body, programIds);
    if (!data) return NextResponse.json({ success: false, error }, { status: 400 });

    const row = await prisma.meeting_replay_videos.create({
      data: { meeting_id: meetingId, ...toReplayDbData(data), sort_order: await nextReplaySortOrder(meetingId) },
    });
    return NextResponse.json({ success: true, data: serializeReplayVideo(row) }, { status: 201 });
  } catch (error) {
    console.error('POST /api/admin/replay-videos error:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถเพิ่มวิดีโอได้' }, { status: 500 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'replay_video', action: 'create' });
