import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { resolveStaffSession } from '@/lib/security/staffAuth';
import {
  checkInPass,
  dateKeyOf,
  formatCheckinTime,
  getTodayPassStats,
  isDocumentEligiblePass,
  serializePassForStaff,
  thaiDateLabel,
  undoCheckInPass,
} from '@/lib/services/eventPassService';
import { getPrintBatches } from '@/lib/services/printBatchService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * POST /api/staff/checkin { passId, action: 'checkin' | 'undo' } (header x-staff-token)
 * เจ้าหน้าที่เลือกบัตรจากผลการค้นหาเพื่อเช็คอิน หรือยกเลิกการเช็คอินที่บันทึกผิด
 */
export async function POST(req: NextRequest) {
  try {
    const { passId, action } = await req.json();
    const auth = await resolveStaffSession(req);
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    const meetingId = auth.meeting.meeting_id;

    let id: bigint;
    try {
      id = BigInt(String(passId));
    } catch {
      return NextResponse.json({ success: false, error: 'ไม่พบบัตร' }, { status: 400 });
    }
    const pass = await prisma.meeting_daily_checkins.findFirst({ where: { id, meeting_id: meetingId } });
    if (!pass) {
      return NextResponse.json({ success: false, error: 'ไม่พบบัตรในงานนี้' }, { status: 404 });
    }

    const printBatches = (await getPrintBatches([meetingId]))[meetingId] || [];

    if (action === 'undo') {
      const undone = await undoCheckInPass(pass);
      console.info(`[StaffCheckin] undo meeting="${meetingId}" pass=${pass.daily_qr_token} ok=${undone}`);
      return NextResponse.json({
        success: undone,
        ...(undone ? { message: 'ยกเลิกการเช็คอินแล้ว' } : { error: 'บัตรนี้ยังไม่ได้เช็คอิน' }),
        pass: serializePassForStaff(undone ? { ...pass, checkin_status: 'pending', checkin_time: null } : pass, printBatches),
        stats: await getTodayPassStats(meetingId),
      });
    }

    const result = await checkInPass(pass);
    const passInfo = serializePassForStaff(result.pass, printBatches);
    const messages: Record<typeof result.status, string> = {
      success: `เช็คอิน ${passInfo.programName} สำเร็จ`,
      duplicate: `บัตรนี้เช็คอินไปแล้วเมื่อ ${formatCheckinTime(result.pass.checkin_time) || 'ก่อนหน้านี้'}`,
      wrong_date: `บัตรนี้สำหรับวันที่ ${thaiDateLabel(dateKeyOf(result.pass.checkin_date), 'short')} ไม่ใช่บัตรของวันนี้`,
      void: 'บัตรนี้ถูกยกเลิกแล้ว',
    };
    return NextResponse.json({
      success: true,
      status: result.status === 'success' ? 'success' : result.status === 'duplicate' ? 'duplicate' : 'invalid',
      message: messages[result.status],
      pass: passInfo,
      documentEligible: result.status === 'success' ? await isDocumentEligiblePass(result.pass) : false,
      stats: await getTodayPassStats(meetingId),
    });
  } catch (error: any) {
    console.error('POST /api/staff/checkin error:', error);
    return NextResponse.json({ success: false, error: 'ไม่สามารถบันทึกการเช็คอินได้' }, { status: 500 });
  }
}
