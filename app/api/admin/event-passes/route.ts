import { NextRequest, NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import {
  dateKeyOf,
  formatCheckinTime,
  groupActivePasses,
  PASS_STATUS,
  syncEventPasses,
  thaiDateLabel,
} from '@/lib/services/eventPassService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * GET /api/admin/event-passes?meetingId=...
 * ปรับบัตรเข้างานให้ตรงกับรายการลงทะเบียนล่าสุด แล้วสรุปการส่งอีเมลและการเช็คอินรายหลักสูตร-วันที่
 */
export async function GET(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const meetingId = new URL(req.url).searchParams.get('meetingId');
  if (!meetingId) {
    return NextResponse.json({ success: false, error: 'กรุณาระบุงานประชุม' }, { status: 400 });
  }

  try {
    const { meeting, attendees, unmatchedRegistrants, passes } = await syncEventPasses(meetingId);
    const passesByAttendance = groupActivePasses(passes);
    const attendeeById = new Map(attendees.map((a) => [a.attendanceId.toString(), a]));

    const programs = new Map<string, {
      key: string;
      programId: string;
      programName: string;
      date: string;
      dateLabel: string;
      total: number;
      sent: number;
      unsent: number;
      noEmail: number;
      attended: number;
    }>();
    for (const p of passes) {
      if (p.checkin_status === PASS_STATUS.void || !p.attendance_id) continue;
      const date = dateKeyOf(p.checkin_date);
      const key = `${date}|${p.program_id}`;
      const entry = programs.get(key) || {
        key,
        programId: p.program_id || '',
        programName: p.program_name || '',
        date,
        dateLabel: thaiDateLabel(date),
        total: 0,
        sent: 0,
        unsent: 0,
        noEmail: 0,
        attended: 0,
      };
      entry.total += 1;
      if (p.email_sent_at) entry.sent += 1;
      else if (attendeeById.get(p.attendance_id.toString())?.email) entry.unsent += 1;
      else entry.noEmail += 1;
      if (p.checkin_status === PASS_STATUS.attended) entry.attended += 1;
      programs.set(key, entry);
    }
    const programList = [...programs.values()].sort((a, b) => a.date.localeCompare(b.date) || a.programName.localeCompare(b.programName));

    const people = attendees
      .filter((a) => passesByAttendance.has(a.attendanceId.toString()))
      .map((a) => ({
        attendanceId: a.attendanceId.toString(),
        name: a.name,
        memberNo: a.memberNo,
        email: a.email,
        ticketCode: a.ticketCode,
        passes: (passesByAttendance.get(a.attendanceId.toString()) || []).map((p) => {
          const date = dateKeyOf(p.checkin_date);
          return {
            id: p.id.toString(),
            code: p.daily_qr_token || p.ticket_code,
            programName: p.program_name || '',
            date,
            dateLabel: thaiDateLabel(date, 'short'),
            status: p.checkin_status,
            emailSentAt: p.email_sent_at,
            checkinTime: formatCheckinTime(p.checkin_time),
          };
        }),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'th'));

    return NextResponse.json({
      success: true,
      data: {
        meeting: { id: meeting.meeting_id, name: meeting.meeting_name },
        programs: programList,
        totals: {
          people: people.length,
          onlineOnly: attendees.filter((a) => a.onlineOnly).length,
          passes: programList.reduce((s, p) => s + p.total, 0),
          sent: programList.reduce((s, p) => s + p.sent, 0),
          toSend: programList.reduce((s, p) => s + p.unsent, 0),
          noEmail: programList.reduce((s, p) => s + p.noEmail, 0),
          attended: programList.reduce((s, p) => s + p.attended, 0),
        },
        noEmailPeople: people.filter((p) => !p.email),
        unmatchedRegistrants,
        people,
      },
    });
  } catch (error: any) {
    console.error('GET /api/admin/event-passes error:', error);
    return NextResponse.json({ success: false, error: error?.message || 'ไม่สามารถดึงข้อมูลบัตรเข้างานได้' }, { status: 500 });
  }
}
