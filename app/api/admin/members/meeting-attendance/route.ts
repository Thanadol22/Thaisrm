import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';

/**
 * GET /api/admin/members/meeting-attendance
 * ดัชนีการลงทะเบียนของสมาชิกแต่ละรอบการประชุม (อ่านอย่างเดียว) ใช้กรองการส่งออกข้อมูลสมาชิกตามรอบการประชุม
 * คืนค่า meetings: รอบการประชุมใหม่สุดก่อน, attendance: { [member_no]: meeting_id[] }
 */
export async function GET(request: NextRequest) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const [meetings, rows] = await Promise.all([
      prisma.meetings.findMany({
        select: { meeting_id: true, meeting_name: true },
        orderBy: { meeting_date: 'desc' },
      }),
      prisma.meeting_attendances.findMany({
        where: { member_no: { not: null }, attendance_status: { not: 'Cancelled' } },
        select: { member_no: true, meeting_id: true },
      }),
    ]);

    const attendance: Record<string, string[]> = {};
    rows.forEach((r) => {
      if (!r.member_no) return;
      (attendance[r.member_no] ||= []).push(r.meeting_id);
    });

    return NextResponse.json({
      success: true,
      meetings: meetings.map((m) => ({ id: m.meeting_id, name: m.meeting_name })),
      attendance,
    });
  } catch (error) {
    console.error('Error building member meeting attendance index:', error);
    return NextResponse.json(
      { success: false, error: error instanceof Error ? error.message : 'เกิดข้อผิดพลาด' },
      { status: 500 }
    );
  }
}
