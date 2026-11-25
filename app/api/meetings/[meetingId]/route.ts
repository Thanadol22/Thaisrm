import { NextRequest, NextResponse } from 'next/server';
import { DeleteBlockedError } from '@/lib/services/deleteGuard';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import {
  getMeetingById,
  toPublicMeeting,
  updateMeeting,
  deleteMeeting,
  UpdateMeetingInput,
} from '@/lib/services/meetingService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';

/**
 * GET /api/meetings/[meetingId]
 * ดึงข้อมูลการประชุมรายการเดียวตาม meeting_id
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ meetingId: string }> }
) {
  try {
    const { meetingId } = await params;
    const meeting = await getMeetingById(meetingId);

    if (!meeting) {
      return NextResponse.json(
        { success: false, error: `ไม่พบการประชุมรหัส ${meetingId}` },
        { status: 404 }
      );
    }

    // รหัสเจ้าหน้าที่ส่งให้เฉพาะแอดมิน
    const data = getAdminSessionFromRequest(req) ? meeting : toPublicMeeting(meeting);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (err: unknown) {
    console.error('API /api/meetings/[id] GET error:', err);
    return NextResponse.json(
      {
        success: false,
        error: 'เกิดข้อผิดพลาดในการดึงข้อมูลการประชุม',
      },
      { status: 500 }
    );
  }
}

/**
 * PUT /api/meetings/[meetingId]
 * อัปเดตข้อมูลการประชุม
 */
async function handlePUT(
  req: NextRequest,
  { params }: { params: Promise<{ meetingId: string }> }
) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { meetingId } = await params;
    const body: UpdateMeetingInput = await req.json();

    // Check if meeting exists
    const existing = await getMeetingById(meetingId);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: `ไม่พบการประชุมรหัส ${meetingId}` },
        { status: 404 }
      );
    }

    const updated = await updateMeeting(meetingId, body);

    return NextResponse.json(
      {
        success: true,
        data: updated,
        message: `อัปเดตการประชุม "${updated.meeting_name}" สำเร็จ`,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    console.error('API /api/meetings/[id] PUT error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการอัปเดตข้อมูลการประชุม',
      },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/meetings/[meetingId]
 * ลบการประชุม (และ attendance records ที่เกี่ยวข้อง)
 */
async function handleDELETE(
  req: NextRequest,
  { params }: { params: Promise<{ meetingId: string }> }
) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { meetingId } = await params;

    const existing = await getMeetingById(meetingId);
    if (!existing) {
      return NextResponse.json(
        { success: false, error: `ไม่พบการประชุมรหัส ${meetingId}` },
        { status: 404 }
      );
    }

    await deleteMeeting(meetingId);

    return NextResponse.json(
      {
        success: true,
        message: `ลบการประชุม "${existing.meeting_name}" สำเร็จ`,
      },
      { status: 200 }
    );
  } catch (err: unknown) {
    if (err instanceof DeleteBlockedError) {
      return NextResponse.json({ success: false, error: err.message }, { status: 409 });
    }
    console.error('API /api/meetings/[id] DELETE error:', err);
    return NextResponse.json(
      {
        success: false,
        error: 'เกิดข้อผิดพลาดในการลบการประชุม',
      },
      { status: 500 }
    );
  }
}

export const PUT = withAdminAudit(handlePUT, { target: 'meeting', action: 'update' });
export const DELETE = withAdminAudit(handleDELETE, { target: 'meeting', action: 'delete' });
