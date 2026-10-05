import { NextRequest, NextResponse } from 'next/server';
import { serializeStaffMeeting, verifyStaffPin } from '@/lib/security/staffAuth';
import { getTodayPassStats } from '@/lib/services/eventPassService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(req: NextRequest) {
  try {
    const { pin } = await req.json();
    if (!pin || typeof pin !== 'string' || pin.trim().length !== 6) {
      return NextResponse.json(
        { success: false, error: 'กรุณากรอกรหัสผ่านเจ้าหน้าที่ 6 หลัก' },
        { status: 400 }
      );
    }

    const auth = await verifyStaffPin(req, pin);
    if (!auth.ok) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    return NextResponse.json({
      success: true,
      token: auth.token,
      meeting: serializeStaffMeeting(auth.meeting),
      stats: await getTodayPassStats(auth.meeting.meeting_id),
    });
  } catch (err: unknown) {
    console.error('Staff PIN Verification Error:', err);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดภายในระบบในการตรวจสอบรหัส' },
      { status: 500 }
    );
  }
}
