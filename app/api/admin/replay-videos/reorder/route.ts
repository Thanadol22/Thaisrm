import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { listReplayVideos, reorderReplayVideos } from '@/lib/services/replayVideoService';

export const dynamic = 'force-dynamic';

/**
 * PUT /api/admin/replay-videos/reorder
 * body: { meetingId, ids: string[] } — ลำดับใหม่ของวิดีโอทั้งหมดในการประชุม
 */
async function handlePUT(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await req.json();
    const meetingId = String(body?.meetingId ?? '').trim();
    const ids: string[] | null = Array.isArray(body?.ids) ? body.ids.map((id: unknown) => String(id)) : null;
    if (!meetingId || !ids || ids.some((id) => !/^\d{1,18}$/.test(id))) {
      return NextResponse.json({ success: false, error: 'ข้อมูลลำดับไม่ครบถ้วน' }, { status: 400 });
    }
    const error = await reorderReplayVideos(meetingId, ids);
    if (error) return NextResponse.json({ success: false, error }, { status: 409 });
    return NextResponse.json({ success: true, data: await listReplayVideos(meetingId) });
  } catch (error) {
    console.error('PUT /api/admin/replay-videos/reorder error:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถบันทึกลำดับวิดีโอได้' }, { status: 500 });
  }
}

export const PUT = withAdminAudit(handlePUT, { target: 'replay_video', action: 'update' });
