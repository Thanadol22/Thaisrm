import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { computeEventAttendees, thaiDateLabel } from '@/lib/services/eventPassService';
import { getReminderLog, markRemindersSent, MEETING_REMINDER_DATE } from '@/lib/services/onlineReminderLog';
import { formatThaiDateRange } from '@/lib/emailTemplates/components';
import { BULK_EMAIL_BATCH_SIZE, runBulkSend } from '@/lib/services/bulkEmailSender';

export const dynamic = 'force-dynamic';
// ฝั่งหน้าจอเรียกซ้ำจนกว่าจะส่งครบ (ครั้งละ BULK_EMAIL_BATCH_SIZE ฉบับ) เพื่อไม่ให้คำขอเดียวใช้เวลานานเกินไป
export const maxDuration = 300;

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
    const summary = await runBulkSend(
      queue.slice(0, BULK_EMAIL_BATCH_SIZE),
      async (a) => {
        const result = await sendMeetingReminderEmail({
          to: a.email,
          recipientName: a.name || 'ผู้เข้าร่วมประชุม',
          meetingName: meeting.meeting_name,
          dateLabel,
          timeLabel: meeting.meeting_time || undefined,
          location: meeting.location || undefined,
          programs: a.registeredPrograms.map((p) => ({ name: p.programName, date: thaiDateLabel(p.date), format: p.format })),
        });
        if (!result.success) return { ok: false, error: result.error || 'ส่งไม่สำเร็จ', rateLimited: result.rateLimited };
        if (result.fallback) return { ok: false, fallback: true, error: 'ยังไม่ได้ตั้งค่า SMTP ระบบจึงไม่ได้ส่งอีเมลจริง' };
        return { ok: true };
      },
      {
        resumable: true,
        // บันทึกผู้ที่ได้รับแล้วทันทีทีละคน (ต่อกันตามลำดับ เพราะบันทึกเป็นแถวเดียว เขียนพร้อมกันจะทับกัน)
        // คำขอถูกตัดกลางทางก็ไม่ส่งซ้ำให้คนที่ได้รับแล้ว
        onSent: (a) => markRemindersSent(meetingId, MEETING_REMINDER_DATE, [a.attendanceId.toString()], 'meeting'),
      }
    );

    const failed = summary.failed.map(({ item, error }) => ({
      attendanceId: item.attendanceId.toString(),
      name: item.name || '-',
      email: item.email,
      error,
    }));

    console.info(
      `[MeetingReminder] admin="${session.username}" meeting="${meetingId}" sent=${summary.sent.length} failed=${failed.length} deferred=${summary.deferred.length}` +
        (summary.stopped ? ' stopped' : '')
    );
    return NextResponse.json({
      success: true,
      sent: summary.sent.length,
      failed,
      remaining: Math.max(0, queue.length - summary.sent.length - failed.length),
      stopped: summary.stopped,
      message: summary.message,
    });
  } catch (error: any) {
    console.error('POST /api/admin/event-passes/remind error:', error);
    return NextResponse.json({ success: false, error: error?.message || 'ไม่สามารถส่งอีเมลได้' }, { status: 500 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'event_pass', action: 'send' });
