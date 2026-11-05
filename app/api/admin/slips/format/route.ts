import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import {
  applyAttendanceFormat,
  attendeeFormatOf,
  isGroupFormatPayload,
  type AttendanceFormat,
} from '@/lib/services/attendanceFormatService';
import { isActiveMemberNo, ONLINE_MEMBERS_ONLY_MESSAGE } from '@/lib/services/onlineEligibilityService';
import { applyFormatToPerson } from '@/lib/services/formatChangeService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function parseActivities(raw: any): any {
  if (typeof raw !== 'string') return raw || null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * POST /api/admin/slips/format
 * ผู้ดูแลระบบแก้ไขรูปแบบการเข้าร่วม (ออนไซต์ / ออนไลน์) ของรายการลงทะเบียนโดยตรง
 * - รายบุคคล: ปรับค่าระดับบนสุดของ selected_activities ที่ระบบใช้อ่านรูปแบบ
 * - กลุ่ม: ระบุ attendeeIndex เพื่อปรับเฉพาะผู้เข้าร่วมคนนั้น
 * ไม่คิดค่าธรรมเนียมและไม่สร้างคำขอเปลี่ยนรูปแบบ (ต่างจากเมนูที่ผู้ลงทะเบียนแจ้งขอเอง)
 */
async function handlePOST(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const slipId = String(body.slipId || '').trim();
    const format = body.format as AttendanceFormat;
    const hasAttendeeIndex = body.attendeeIndex !== undefined && body.attendeeIndex !== null;
    const attendeeIndex = Number(body.attendeeIndex);

    if (!slipId || (format !== 'onsite' && format !== 'online')) {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุรายการและรูปแบบการเข้าร่วม' },
        { status: 400 }
      );
    }

    const slip = await prisma.payment_slips.findUnique({ where: { slip_id: slipId } });
    if (!slip) {
      return NextResponse.json({ success: false, error: 'ไม่พบรายการลงทะเบียน' }, { status: 404 });
    }
    if (slip.status !== 'pending' && slip.status !== 'approved') {
      return NextResponse.json(
        { success: false, error: 'แก้ไขรูปแบบได้เฉพาะรายการที่รอตรวจสอบหรืออนุมัติสิทธิ์แล้ว' },
        { status: 400 }
      );
    }

    const parsed = parseActivities(slip.selected_activities);
    if (!parsed || typeof parsed !== 'object') {
      return NextResponse.json(
        { success: false, error: 'รายการนี้ไม่มีข้อมูลการลงทะเบียนประชุมให้แก้ไข' },
        { status: 400 }
      );
    }
    if (!Array.isArray(parsed)) {
      if (parsed.isFormatChange || parsed.type === 'format_change') {
        return NextResponse.json(
          { success: false, error: 'รายการนี้เป็นคำขอเปลี่ยนรูปแบบ กรุณาอนุมัติหรือปฏิเสธคำขอแทน' },
          { status: 400 }
        );
      }
      const isMembershipOnly =
        parsed.type === 'membership_group_registration' ||
        Array.isArray(parsed.applicants) ||
        (parsed.type === 'membership_registration' && !parsed.memberPayload?.attendanceType);
      if (isMembershipOnly) {
        return NextResponse.json(
          { success: false, error: 'รายการสมัครสมาชิกไม่มีรูปแบบการเข้าร่วมให้แก้ไข' },
          { status: 400 }
        );
      }
    }

    const meeting = slip.meeting_id
      ? await prisma.meetings.findUnique({ where: { meeting_id: slip.meeting_id }, select: { activities: true } })
      : null;
    const meetingActivities = Array.isArray(meeting?.activities) ? (meeting!.activities as any[]) : [];

    let previousFormat: string | null = null;

    if (Array.isArray(parsed)) {
      previousFormat = parsed.some((a: any) => a?.format === 'online') ? 'online' : 'onsite';
    } else if (isGroupFormatPayload(parsed)) {
      if (!hasAttendeeIndex || !Number.isInteger(attendeeIndex) || attendeeIndex < 0 || attendeeIndex >= parsed.attendees.length) {
        return NextResponse.json(
          { success: false, error: 'กรุณาระบุผู้เข้าร่วมในกลุ่มที่ต้องการแก้ไข' },
          { status: 400 }
        );
      }
      previousFormat = attendeeFormatOf(parsed.attendees[attendeeIndex]);
    } else {
      previousFormat = parsed.memberPayload?.attendanceType || parsed.attendanceType || parsed.format || null;
    }
    // เปลี่ยนเป็นออนไลน์ได้เฉพาะสมาชิกสถานะปกติ (ผู้ที่เป็นออนไลน์อยู่แล้วคงไว้ตามเดิม)
    if (format === 'online' && previousFormat !== 'online') {
      const targetMemberNo = isGroupFormatPayload(parsed)
        ? parsed.attendees[attendeeIndex]?.memberNo
        : slip.member_no || (!Array.isArray(parsed) ? parsed.memberNo : null);
      if (!(await isActiveMemberNo(targetMemberNo))) {
        return NextResponse.json(
          { success: false, error: ONLINE_MEMBERS_ONLY_MESSAGE, code: 'ONLINE_MEMBERS_ONLY' },
          { status: 400 }
        );
      }
    }

    const updatedActivities = applyAttendanceFormat(
      parsed,
      format,
      meetingActivities,
      isGroupFormatPayload(parsed) ? attendeeIndex : null
    );

    await prisma.payment_slips.update({
      where: { id: slip.id },
      data: { selected_activities: updatedActivities },
    });

    // สมาชิกที่มีหลายรายการในงานนี้ (รายบุคคล + กลุ่ม, ลงแยกภายหลัง): ปรับทุกรายการให้ตรงกัน
    // ไม่เช่นนั้นหน้ารายชื่อหรือบัตรเข้างานอาจอ่านรายการอื่นที่ยังเป็นรูปแบบเดิม
    const personMemberNo = isGroupFormatPayload(parsed)
      ? parsed.attendees[attendeeIndex]?.memberNo || parsed.attendees[attendeeIndex]?.member_no
      : slip.member_no || (!Array.isArray(parsed) ? parsed.memberNo : null);
    const synced =
      slip.meeting_id && personMemberNo ? await applyFormatToPerson(slip.meeting_id, { memberNo: personMemberNo }, format) : [];

    console.info(
      `[AdminChangeFormat] admin="${session.username}" slip="${slipId}"` +
        `${hasAttendeeIndex ? ` attendee=${attendeeIndex}` : ''} ${previousFormat || 'unknown'} -> ${format}` +
        `${synced.length > 0 ? ` synced=${synced.map((r) => r.slip.slip_id).join(',')}` : ''}`
    );

    return NextResponse.json({
      success: true,
      data: {
        slipId: slip.slip_id,
        format,
        previousFormat,
        attendeeIndex: hasAttendeeIndex ? attendeeIndex : null,
      },
    });
  } catch (error) {
    console.error('API /api/admin/slips/format POST error:', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถแก้ไขรูปแบบการเข้าร่วมได้ กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'registration', action: 'update' });
