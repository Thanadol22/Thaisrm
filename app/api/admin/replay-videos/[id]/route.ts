import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { meetingProgramIds, parseReplayVideoInput, serializeReplayVideo, toReplayDbData } from '@/lib/services/replayVideoService';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

const unauthorized = () => NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
const parseId = (id: string): bigint | null => (/^\d{1,18}$/.test(id) ? BigInt(id) : null);

/** PUT /api/admin/replay-videos/[id] — แก้ไขข้อมูลทั้งชุด */
async function handlePUT(req: NextRequest, { params }: Ctx) {
  if (!getAdminSessionFromRequest(req)) return unauthorized();
  const id = parseId((await params).id);
  if (id === null) return NextResponse.json({ success: false, error: 'รหัสวิดีโอไม่ถูกต้อง' }, { status: 400 });
  try {
    const existing = await prisma.meeting_replay_videos.findUnique({ where: { id }, select: { meeting_id: true } });
    if (!existing) return NextResponse.json({ success: false, error: 'ไม่พบวิดีโอนี้' }, { status: 404 });

    const programIds = (await meetingProgramIds(existing.meeting_id)) ?? [];
    const { data, error } = parseReplayVideoInput(await req.json(), programIds);
    if (!data) return NextResponse.json({ success: false, error }, { status: 400 });

    const row = await prisma.meeting_replay_videos.update({ where: { id }, data: toReplayDbData(data) });
    return NextResponse.json({ success: true, data: serializeReplayVideo(row) });
  } catch (error) {
    console.error('PUT /api/admin/replay-videos/[id] error:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถแก้ไขวิดีโอได้' }, { status: 500 });
  }
}

/** PATCH /api/admin/replay-videos/[id]  body: { published } — เปิด/ซ่อนในหน้ารับชม */
async function handlePATCH(req: NextRequest, { params }: Ctx) {
  if (!getAdminSessionFromRequest(req)) return unauthorized();
  const id = parseId((await params).id);
  if (id === null) return NextResponse.json({ success: false, error: 'รหัสวิดีโอไม่ถูกต้อง' }, { status: 400 });
  try {
    const body = await req.json().catch(() => ({}));
    if (typeof body?.published !== 'boolean') {
      return NextResponse.json({ success: false, error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
    }
    const { count } = await prisma.meeting_replay_videos.updateMany({ where: { id }, data: { is_published: body.published } });
    if (count === 0) return NextResponse.json({ success: false, error: 'ไม่พบวิดีโอนี้' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('PATCH /api/admin/replay-videos/[id] error:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถเปลี่ยนการแสดงผลได้' }, { status: 500 });
  }
}

/** DELETE /api/admin/replay-videos/[id] */
async function handleDELETE(req: NextRequest, { params }: Ctx) {
  if (!getAdminSessionFromRequest(req)) return unauthorized();
  const id = parseId((await params).id);
  if (id === null) return NextResponse.json({ success: false, error: 'รหัสวิดีโอไม่ถูกต้อง' }, { status: 400 });
  try {
    const { count } = await prisma.meeting_replay_videos.deleteMany({ where: { id } });
    if (count === 0) return NextResponse.json({ success: false, error: 'ไม่พบวิดีโอนี้' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('DELETE /api/admin/replay-videos/[id] error:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถลบวิดีโอได้' }, { status: 500 });
  }
}

export const PUT = withAdminAudit(handlePUT, { target: 'replay_video', action: 'update' });
export const PATCH = withAdminAudit(handlePATCH, { target: 'replay_video', action: 'update' });
export const DELETE = withAdminAudit(handleDELETE, { target: 'replay_video', action: 'delete' });
