import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { dateKeyOf, groupActivePasses, sendPassEmail, syncEventPasses } from '@/lib/services/eventPassService';
import { BULK_EMAIL_BATCH_SIZE, runBulkSend } from '@/lib/services/bulkEmailSender';

export const dynamic = 'force-dynamic';
// ฝั่งหน้าจอเรียกซ้ำจนกว่าจะส่งครบ (ครั้งละ BULK_EMAIL_BATCH_SIZE ฉบับ) เพื่อไม่ให้คำขอเดียวใช้เวลานานเกินไป
export const maxDuration = 300;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * POST /api/admin/event-passes/send
 * body: { meetingId, date: 'YYYY-MM-DD', excludeIds?: string[] }
 * ส่งอีเมลบัตรของวันที่เลือกที่ยังไม่เคยส่ง (1 อีเมลต่อ 1 บัตร) ครั้งละไม่เกิน BULK_EMAIL_BATCH_SIZE ฉบับ ส่งพร้อมกันหลายฉบับ
 * บัตรของวันอื่นไม่ถูกส่ง — แอดมินส่งแยกเป็นรายวัน
 * excludeIds = บัตรที่ส่งไม่สำเร็จในรอบนี้ ไม่ต้องลองซ้ำ
 */
async function handlePOST(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { meetingId, date, excludeIds } = await req.json();
    if (!meetingId || !DATE_RE.test(String(date || ''))) {
      return NextResponse.json({ success: false, error: 'กรุณาระบุงานประชุมและวันที่ที่ต้องการส่ง' }, { status: 400 });
    }
    const excluded = new Set<string>(Array.isArray(excludeIds) ? excludeIds.map(String) : []);

    const { meeting, attendees, passes } = await syncEventPasses(meetingId);
    const attendeeById = new Map(attendees.map((a) => [a.attendanceId.toString(), a]));
    const passesByAttendance = groupActivePasses(passes);

    const queue = [...passesByAttendance.entries()].flatMap(([attendanceId, list]) =>
      list
        .filter(
          (p) =>
            dateKeyOf(p.checkin_date) === date &&
            !p.email_sent_at &&
            !excluded.has(p.id.toString()) &&
            attendeeById.get(attendanceId)?.email
        )
        .map((p) => ({ pass: p, attendanceId }))
    );

    // ส่งพร้อมกันหลายฉบับ แต่ละใบบันทึกเวลาที่ส่งทันทีที่ส่งสำเร็จ (ล่มกลางทางก็ไม่ส่งซ้ำ)
    const summary = await runBulkSend(
      queue.slice(0, BULK_EMAIL_BATCH_SIZE),
      ({ pass, attendanceId }) =>
        sendPassEmail({
          pass,
          attendee: attendeeById.get(attendanceId)!,
          meeting,
          allPasses: passesByAttendance.get(attendanceId) || [],
        }),
      { resumable: true }
    );

    // ใบที่ยังไม่ได้ส่ง (โดนจำกัด/ถึงเพดานโควตา) ไม่นับว่าล้มเหลว ยังไม่ได้บันทึกว่าส่งแล้ว กดส่งอีกครั้งจะส่งต่อเอง
    const failed = summary.failed.map(({ item, error, fallback }) => {
      const attendee = attendeeById.get(item.attendanceId);
      return { passId: item.pass.id.toString(), name: attendee?.name || '-', email: attendee?.email || '-', error, fallback };
    });

    console.info(
      `[EventPasses] admin="${session.username}" meeting="${meetingId}" date=${date} sent=${summary.sent.length} failed=${failed.length} deferred=${summary.deferred.length}` +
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
    console.error('POST /api/admin/event-passes/send error:', error);
    return NextResponse.json({ success: false, error: error?.message || 'ไม่สามารถส่งอีเมลได้' }, { status: 500 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'event_pass', action: 'send' });
