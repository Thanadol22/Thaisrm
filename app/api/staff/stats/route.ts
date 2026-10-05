import { NextRequest, NextResponse } from 'next/server';
import { resolveStaffSession, serializeStaffMeeting } from '@/lib/security/staffAuth';
import { getTodayPassStats } from '@/lib/services/eventPassService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** GET /api/staff/stats (header x-staff-token) — จำนวนบัตรและผู้เช็คอินของวันนี้ รายหลักสูตร */
export async function GET(req: NextRequest) {
  try {
    const auth = await resolveStaffSession(req);
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }
    return NextResponse.json({
      success: true,
      meeting: serializeStaffMeeting(auth.meeting),
      stats: await getTodayPassStats(auth.meeting.meeting_id),
    });
  } catch (error: any) {
    console.error('Error fetching staff stats:', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลสถิติ' },
      { status: 500 }
    );
  }
}
