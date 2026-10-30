import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const stamp = (d: Date | null | undefined) => (d ? d.toISOString() : '-');

/**
 * GET /api/admin/live-status?meetingId= — ตัวบอกว่าข้อมูลเปลี่ยนหรือยัง (นับและเวลาล่าสุดเท่านั้น ข้อมูลน้อยมาก)
 * หน้าแอดมินเรียกเป็นระยะ แล้วดึงสลิป/รายชื่อใหม่เฉพาะเมื่อค่าเปลี่ยน — มีคนลงทะเบียนระหว่างงานจึงเห็นทันที
 * โดยไม่ต้องดึงรายการทั้งหมดซ้ำทุกรอบ (ประหยัดปริมาณข้อมูลจาก Neon)
 */
export async function GET(request: NextRequest) {
  if (!getAdminSessionFromRequest(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const meetingId = new URL(request.url).searchParams.get('meetingId') || '';
    const [pendingSlips, slipsAgg, receiptAgg, printedMarks, attendanceAgg, checkinAgg] = await Promise.all([
      prisma.payment_slips.count({ where: { status: 'pending' } }),
      prisma.payment_slips.aggregate({ _max: { updated_at: true }, _count: { _all: true } }),
      prisma.sponsor_receipt_requests.aggregate({ _max: { updated_at: true }, _count: { _all: true } }),
      prisma.system_settings.findUnique({ where: { key: 'receipt_requests_printed' }, select: { updated_at: true } }),
      meetingId
        ? prisma.meeting_attendances.aggregate({
            where: { meeting_id: meetingId },
            _max: { attendance_id: true },
            _count: { _all: true },
          })
        : null,
      meetingId
        ? prisma.meeting_daily_checkins.aggregate({ where: { meeting_id: meetingId }, _max: { updated_at: true } })
        : null,
    ]);
    return NextResponse.json({
      success: true,
      pendingSlips,
      // สลิปใหม่ / เปลี่ยนสถานะ (อนุมัติ ปฏิเสธ) → ดึงรายการสลิปใหม่
      slipsVersion: `${slipsAgg._count._all}|${pendingSlips}|${stamp(slipsAgg._max.updated_at)}`,
      // คำขอใบเสร็จจากบริษัท / เครื่องหมายพิมพ์แล้ว (คำขอที่แจ้งตอนลงทะเบียนเปลี่ยนตาม slipsVersion) → นับคำขอที่ยังไม่พิมพ์ใหม่
      receiptsVersion: `${receiptAgg._count._all}|${stamp(receiptAgg._max.updated_at)}|${stamp(printedMarks?.updated_at)}`,
      // ผู้ลงทะเบียนเพิ่ม (รวมที่เพิ่งอนุมัติ) / เช็คอินจากเจ้าหน้าที่ → ดึงรายชื่อของรอบนี้ใหม่
      attendeesVersion: attendanceAgg
        ? `${attendanceAgg._count._all}|${attendanceAgg._max.attendance_id ?? '-'}|${stamp(checkinAgg?._max.updated_at)}`
        : '',
    });
  } catch (error) {
    console.error('GET /api/admin/live-status error:', error);
    return NextResponse.json({ success: false, error: 'ตรวจสอบข้อมูลล่าสุดไม่สำเร็จ' }, { status: 500 });
  }
}
