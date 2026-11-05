import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { listProgramImages, reorderProgramImages } from '@/lib/services/programImageService';

export const dynamic = 'force-dynamic';

/**
 * PUT /api/admin/program-images/reorder
 * body: { meetingId, ids: string[] } — ลำดับใหม่ของรูปทั้งหมดในการประชุม (จากการลากในหน้าแอดมิน)
 */
async function handlePUT(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await req.json();
    const meetingId = String(body?.meetingId ?? '').trim();
    const ids = Array.isArray(body?.ids) ? body.ids.map((id: unknown) => String(id)) : null;
    if (!meetingId || !ids) {
      return NextResponse.json({ success: false, error: 'ข้อมูลลำดับไม่ครบถ้วน' }, { status: 400 });
    }
    const error = await reorderProgramImages(meetingId, ids);
    if (error) return NextResponse.json({ success: false, error }, { status: 409 });
    return NextResponse.json({ success: true, data: await listProgramImages(meetingId) });
  } catch (error) {
    console.error('PUT /api/admin/program-images/reorder error:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถบันทึกลำดับรูปได้' }, { status: 500 });
  }
}

export const PUT = withAdminAudit(handlePUT, { target: 'program_image', action: 'update' });
