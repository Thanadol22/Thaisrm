import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { resolveStaffSession } from '@/lib/security/staffAuth';
import {
  type PassRow,
  checkInPass,
  formatCheckinTime,
  getTodayPassStats,
  maskEmail,
  memberStatusOf,
  normalizePassCode,
  PASS_STATUS,
  searchEventAttendees,
  serializeAttendeeForStaff,
  serializePassForStaff,
  thaiDateLabel,
  dateKeyOf,
} from '@/lib/services/eventPassService';
import { getPrintBatches, type PrintBatch } from '@/lib/services/printBatchService';
import { findAttendeeNameEn } from '@/lib/services/attendeeProgramService';
import { getPaymentSlipSnapshot } from '@/lib/services/paymentSlipSnapshot';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** ข้อมูลผู้ถือบัตร พร้อมบัตรทั้งหมดของคนนั้น (ให้เจ้าหน้าที่เลือกบัตรที่ถูกต้องได้) */
async function personOfPass(pass: PassRow, printBatches: PrintBatch[]) {
  if (!pass.attendance_id) return null;
  const [att, passes] = await Promise.all([
    prisma.meeting_attendances.findUnique({
      where: { attendance_id: pass.attendance_id },
      include: { members: { select: { fullNameTh: true, fullNameEn: true, email: true, mobile: true, membership_status: true, photo_url: true } } },
    }),
    prisma.meeting_daily_checkins.findMany({
      where: { attendance_id: pass.attendance_id, checkin_status: { not: PASS_STATUS.void } },
      orderBy: [{ checkin_date: 'asc' }, { program_name: 'asc' }],
    }),
  ]);
  // บุคคลทั่วไปไม่มีทะเบียนสมาชิก ชื่อภาษาอังกฤษอยู่ในข้อมูลที่กรอกตอนลงทะเบียน (สลิป)
  let nameEn = att?.members?.fullNameEn?.trim() || '';
  if (!nameEn && att) {
    const slips = (await getPaymentSlipSnapshot()).filter((s) => s.meeting_id === pass.meeting_id);
    nameEn = findAttendeeNameEn(null, slips, {
      memberNo: att.member_no,
      email: att.members?.email || att.attendee_email,
      phone: att.members?.mobile || att.attendee_phone,
    });
  }
  return {
    attendanceId: pass.attendance_id.toString(),
    name: att?.members?.fullNameTh || att?.attendee_name || 'ผู้เข้าร่วมประชุม',
    nameEn,
    photoUrl: att?.members?.photo_url || null,
    memberNo: att?.member_no || null,
    memberStatus: att ? memberStatusOf(att) : 'non_member',
    email: maskEmail(att?.members?.email || att?.attendee_email || ''),
    onlineOnly: false,
    passes: passes.map((p) => serializePassForStaff(p, printBatches)),
  };
}

/**
 * POST /api/staff/scan { code } (header x-staff-token)
 * - รหัสบัตร (QR หรือพิมพ์เอง) → เช็คอินบัตรนั้นทันที (ครั้งเดียว และเฉพาะวันที่ของบัตร)
 * - ข้อความอื่น (ชื่อ เลขสมาชิก QR บัตรสมาชิก อีเมล เบอร์โทร) → คืนรายชื่อที่ตรงกันให้เจ้าหน้าที่เลือกเช็คอิน
 */
export async function POST(req: NextRequest) {
  try {
    const { code } = await req.json();
    const auth = await resolveStaffSession(req);
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    const meetingId = auth.meeting.meeting_id;

    const rawCode = String(code || '').trim();
    if (!rawCode) {
      return NextResponse.json({ success: false, error: 'กรุณาสแกน QR หรือกรอกรหัสบัตร' }, { status: 400 });
    }

    const passCode = normalizePassCode(rawCode);
    const pass = passCode
      ? await prisma.meeting_daily_checkins.findFirst({ where: { meeting_id: meetingId, daily_qr_token: passCode } })
      : null;

    // ลำดับในรายชื่อที่ส่งออก (ชุดเดียวกับหน้าตรวจสอบ) ให้เจ้าหน้าที่หาชื่อในใบรายชื่อได้ทันที
    const printBatches = (await getPrintBatches([meetingId]))[meetingId] || [];

    if (pass) {
      const result = await checkInPass(pass);
      const person = await personOfPass(result.pass, printBatches);
      const passInfo = serializePassForStaff(result.pass, printBatches);
      const dateLabel = thaiDateLabel(dateKeyOf(result.pass.checkin_date), 'short');
      const base = { success: true, pass: passInfo, person, stats: await getTodayPassStats(meetingId) };

      if (result.status === 'success') {
        return NextResponse.json({
          ...base,
          status: 'success',
          message: `เช็คอิน ${passInfo.programName} สำเร็จ`,
        });
      }
      if (result.status === 'duplicate') {
        const time = formatCheckinTime(result.checkinTime) || 'ก่อนหน้านี้';
        return NextResponse.json({
          ...base,
          status: 'duplicate',
          message: `บัตรนี้เช็คอินไปแล้วเมื่อ ${time}`,
        });
      }
      if (result.status === 'wrong_date') {
        return NextResponse.json({
          ...base,
          status: 'invalid',
          message: `บัตรนี้สำหรับ ${passInfo.programName} วันที่ ${dateLabel} ไม่ใช่บัตรของวันนี้`,
        });
      }
      return NextResponse.json({
        ...base,
        status: 'invalid',
        message: 'บัตรนี้ถูกยกเลิกแล้ว เนื่องจากการลงทะเบียนเปลี่ยนแปลง กรุณาตรวจสอบรายชื่อด้านล่างหรือติดต่อจุดลงทะเบียน',
      });
    }

    // ไม่ใช่รหัสบัตร: ค้นหาผู้เข้าร่วมให้เจ้าหน้าที่เลือก
    const { attendees, passesByAttendance } = await searchEventAttendees(meetingId, rawCode);
    const candidates = attendees.map((a) => serializeAttendeeForStaff(a, passesByAttendance.get(a.attendanceId.toString()) || [], printBatches));
    const stats = await getTodayPassStats(meetingId);

    if (candidates.length === 0) {
      return NextResponse.json({
        success: true,
        status: 'invalid',
        message: passCode
          ? `ไม่พบรหัสบัตร ${passCode} ในงานนี้ กรุณาตรวจสอบรหัสหรือค้นหาด้วยชื่อ`
          : 'ไม่พบผู้ลงทะเบียนที่ตรงกับข้อมูลนี้',
        candidates: [],
        stats,
      });
    }
    return NextResponse.json({
      success: true,
      status: 'select',
      message: `พบ ${candidates.length} รายการ กรุณาเลือกบัตรที่ต้องการเช็คอิน`,
      candidates,
      stats,
    });
  } catch (error: any) {
    console.error('Staff Check-in Error:', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการประมวลผลการสแกน กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}
