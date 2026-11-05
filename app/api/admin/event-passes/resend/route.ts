import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { groupActivePasses, sendPassEmail, syncEventPasses } from '@/lib/services/eventPassService';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/**
 * POST /api/admin/event-passes/resend
 * body: { meetingId, attendanceId, passIds?: string[], toEmail?: string }
 * ส่งบัตรของผู้เข้าร่วม 1 คนอีกครั้ง (ทุกใบ หรือเฉพาะที่เลือก) — ระบุ toEmail เพื่อส่งไปอีเมลอื่นได้
 */
async function handlePOST(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { meetingId, attendanceId, passIds, toEmail } = await req.json();
    if (!meetingId || !attendanceId) {
      return NextResponse.json({ success: false, error: 'ข้อมูลไม่ครบถ้วน' }, { status: 400 });
    }

    const { meeting, attendees, passes } = await syncEventPasses(meetingId);
    const attendee = attendees.find((a) => a.attendanceId.toString() === String(attendanceId));
    const own = groupActivePasses(passes).get(String(attendanceId)) || [];
    if (!attendee || own.length === 0) {
      return NextResponse.json({ success: false, error: 'ไม่พบบัตรของผู้เข้าร่วมคนนี้' }, { status: 404 });
    }
    const selected = Array.isArray(passIds) && passIds.length > 0
      ? own.filter((p) => passIds.map(String).includes(p.id.toString()))
      : own;

    const results = [];
    for (const pass of selected) {
      results.push(await sendPassEmail({ pass, attendee, meeting, allPasses: own, toEmail: toEmail || undefined }));
    }
    const sent = results.filter((r) => r.ok).length;
    const firstError = results.find((r) => !r.ok)?.error;

    console.info(
      `[EventPasses] resend admin="${session.username}" meeting="${meetingId}" attendance=${attendanceId} sent=${sent}/${results.length}${toEmail ? ' (override email)' : ''}`
    );
    return NextResponse.json({
      success: sent > 0,
      sent,
      total: results.length,
      ...(sent === results.length ? {} : { error: firstError || 'ส่งไม่สำเร็จบางรายการ' }),
    });
  } catch (error: any) {
    console.error('POST /api/admin/event-passes/resend error:', error);
    return NextResponse.json({ success: false, error: error?.message || 'ไม่สามารถส่งอีเมลได้' }, { status: 500 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'event_pass', action: 'send' });
