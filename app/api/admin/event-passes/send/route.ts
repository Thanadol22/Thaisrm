import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import {
  type PassEmailResult,
  dateKeyOf,
  groupActivePasses,
  sendPassEmail,
  syncEventPasses,
} from '@/lib/services/eventPassService';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

// ฝั่งหน้าจอเรียกซ้ำจนกว่าจะส่งครบ เพื่อไม่ให้คำขอเดียวใช้เวลานานเกินไป
const BATCH_SIZE = 20;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * POST /api/admin/event-passes/send
 * body: { meetingId, date: 'YYYY-MM-DD', excludeIds?: string[] }
 * ส่งอีเมลบัตรของวันที่เลือกที่ยังไม่เคยส่ง (1 อีเมลต่อ 1 บัตร) ครั้งละไม่เกิน BATCH_SIZE ฉบับ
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

    const results: PassEmailResult[] = [];
    for (const { pass, attendanceId } of queue.slice(0, BATCH_SIZE)) {
      const attendee = attendeeById.get(attendanceId)!;
      try {
        results.push(
          await sendPassEmail({ pass, attendee, meeting, allPasses: passesByAttendance.get(attendanceId) || [] })
        );
      } catch (err: any) {
        results.push({ passId: pass.id.toString(), ok: false, error: err?.message || 'ส่งไม่สำเร็จ' });
      }
    }

    const sent = results.filter((r) => r.ok).length;
    const failed = results
      .filter((r) => !r.ok)
      .map((r) => {
        const item = queue.find((q) => q.pass.id.toString() === r.passId);
        const attendee = item ? attendeeById.get(item.attendanceId) : undefined;
        return { passId: r.passId, name: attendee?.name || '-', email: attendee?.email || '-', error: r.error, fallback: r.fallback };
      });

    console.info(`[EventPasses] admin="${session.username}" meeting="${meetingId}" date=${date} sent=${sent} failed=${failed.length}`);
    return NextResponse.json({
      success: true,
      sent,
      failed,
      remaining: Math.max(0, queue.length - results.length),
    });
  } catch (error: any) {
    console.error('POST /api/admin/event-passes/send error:', error);
    return NextResponse.json({ success: false, error: error?.message || 'ไม่สามารถส่งอีเมลได้' }, { status: 500 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'event_pass', action: 'send' });
