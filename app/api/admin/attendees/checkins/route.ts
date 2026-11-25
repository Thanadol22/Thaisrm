import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import {
  adminEditPassCheckin,
  adminUndoOverrideCheckin,
  getOverrideCheckin,
  listAttendancePassDays,
  todayKey,
} from '@/lib/services/eventPassService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * หน้าต่างแก้ไขการเช็คอินของแอดมิน: ดูบัตรทุกวันของรายการลงทะเบียน เช็คอินย้อนหลัง หรือยกเลิกการเช็คอินของวันใดก็ได้
 * (ปุ่มเช็คอินในรายชื่อและเครื่องสแกนของเจ้าหน้าที่ยังใช้ได้เฉพาะบัตรของวันนี้)
 */

const parseId = (v: unknown): bigint | null => {
  const s = String(v ?? '').trim();
  return /^\d+$/.test(s) ? BigInt(s) : null;
};

const loadCheckins = async (attendanceId: bigint) => {
  const [passes, override] = await Promise.all([listAttendancePassDays(attendanceId), getOverrideCheckin(attendanceId)]);
  return { today: todayKey(), passes, override };
};

export async function GET(request: NextRequest) {
  if (!getAdminSessionFromRequest(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const attendanceId = parseId(request.nextUrl.searchParams.get('attendanceId'));
  if (!attendanceId) return NextResponse.json({ success: false, error: 'attendanceId is required' }, { status: 400 });
  try {
    return NextResponse.json({ success: true, data: await loadCheckins(attendanceId) });
  } catch (error) {
    console.error('Error loading attendance passes:', error);
    return NextResponse.json({ success: false, error: 'โหลดข้อมูลการเช็คอินไม่สำเร็จ' }, { status: 500 });
  }
}

async function handlePOST(request: NextRequest) {
  if (!getAdminSessionFromRequest(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await request.json();
    const attendanceId = parseId(body.attendanceId);
    const passId = parseId(body.passId);
    const undoOverride = body.action === 'undo_override';
    const action = body.action === 'undo' ? 'undo' : body.action === 'checkin' ? 'checkin' : null;
    if (!attendanceId || (!undoOverride && (!passId || !action))) {
      return NextResponse.json({ success: false, error: 'ข้อมูลไม่ครบ' }, { status: 400 });
    }
    const outcome =
      passId && action && !undoOverride
        ? await adminEditPassCheckin(attendanceId, passId, action, typeof body.time === 'string' ? body.time : undefined)
        : await adminUndoOverrideCheckin(attendanceId);
    if (outcome.status === 'refused') {
      return NextResponse.json({ success: false, error: outcome.message }, { status: 409 });
    }
    return NextResponse.json({
      success: true,
      data: { message: outcome.message, ...(await loadCheckins(attendanceId)) },
    });
  } catch (error) {
    console.error('Error editing attendance check-in:', error);
    return NextResponse.json({ success: false, error: 'บันทึกการเช็คอินไม่สำเร็จ' }, { status: 500 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'attendee', action: (b) => (b.action === 'checkin' ? 'checkin' : 'undo_checkin') });
