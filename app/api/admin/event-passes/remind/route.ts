import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { computeEventAttendees, thaiDateLabel } from '@/lib/services/eventPassService';
import { getReminderLog, markRemindersSent, MEETING_REMINDER_DATE } from '@/lib/services/onlineReminderLog';
import { formatThaiDateRange } from '@/lib/emailTemplates/components';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// ฝั่งหน้าจอเรียกซ้ำจนกว่าจะส่งครบ เพื่อไม่ให้คำขอเดียวใช้เวลานานเกินไป
const BATCH_SIZE = 20;

/**
 * POST /api/admin/event-passes/remind
 * body: { meetingId, excludeIds?: string[] }
 * ส่งอีเมลเชิญชวนและเตือนความจำก่อนเริ่มการประชุม 1 วัน ถึงผู้ลงทะเบียนสำเร็จทุกคน (ทั้งออนไซต์และออนไลน์)
 * 1 คนได้รับ 1 ฉบับ พร้อมรายการทั้งหมดที่ลงทะเบียน ผู้ที่เคยได้รับแล้วจะไม่ได้รับซ้ำ
 * excludeIds = attendance_id ที่ส่งไม่สำเร็จในรอบนี้ ไม่ต้องลองซ้ำ
 */
async function handlePOST(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { meetingId, excludeIds } = await req.json();
    if (!meetingId) {
      return NextResponse.json({ success: false, error: 'กรุณาระบุงานประชุม' }, { status: 400 });
    }
    const excluded = new Set<string>(Array.isArray(excludeIds) ? excludeIds.map(String) : []);

    const [{ meeting, attendees }, log] = await Promise.all([
      computeEventAttendees(meetingId),
      getReminderLog(meetingId, MEETING_REMINDER_DATE, 'meeting'),
    ]);
    const queue = attendees.filter((a) => a.email && !log[a.attendanceId.toString()] && !excluded.has(a.attendanceId.toString()));

    const start = meeting.start_date || meeting.meeting_date;
    const dateLabel = formatThaiDateRange(start, meeting.end_date || start) || thaiDateLabel(start.toISOString().slice(0, 10));

    const { sendMeetingReminderEmail } = await import('@/lib/email');
    const sentIds: string[] = [];
    const failed: Array<{ attendanceId: string; name: string; email: string; error: string }> = [];
    for (const a of queue.slice(0, BATCH_SIZE)) {
      const attendanceId = a.attendanceId.toString();
      try {
        const result = await sendMeetingReminderEmail({
          to: a.email,
          recipientName: a.name || 'ผู้เข้าร่วมประชุม',
          meetingName: meeting.meeting_name,
          dateLabel,
          timeLabel: meeting.meeting_time || undefined,
          location: meeting.location || undefined,
          programs: a.registeredPrograms.map((p) => ({ name: p.programName, date: thaiDateLabel(p.date), format: p.format })),
        });
        if (!result.success) throw new Error(result.error || 'ส่งไม่สำเร็จ');
        if (result.fallback) throw new Error('ยังไม่ได้ตั้งค่า SMTP ระบบจึงไม่ได้ส่งอีเมลจริง');
        sentIds.push(attendanceId);
      } catch (err: any) {
        failed.push({ attendanceId, name: a.name || '-', email: a.email, error: err?.message || 'ส่งไม่สำเร็จ' });
      }
    }
    await markRemindersSent(meetingId, MEETING_REMINDER_DATE, sentIds, 'meeting');

    console.info(`[MeetingReminder] admin="${session.username}" meeting="${meetingId}" sent=${sentIds.length} failed=${failed.length}`);
    return NextResponse.json({
      success: true,
      sent: sentIds.length,
      failed,
      remaining: Math.max(0, queue.length - sentIds.length - failed.length),
    });
  } catch (error: any) {
    console.error('POST /api/admin/event-passes/remind error:', error);
    return NextResponse.json({ success: false, error: error?.message || 'ไม่สามารถส่งอีเมลได้' }, { status: 500 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'event_pass', action: 'send' });
