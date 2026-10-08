import { NextRequest, NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { getRegistrationHistory, resolvePerson, searchPeople } from '@/lib/services/registrationHistoryService';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/registration-history (อ่านอย่างเดียว)
 * - ?q=คำค้น            ค้นหาบุคคลด้วยเลขสมาชิกหรือชื่อ-นามสกุล
 * - ?memberNo=0781      ประวัติการลงทะเบียนของสมาชิก แยกตามรอบการประชุม
 * - ?name=...&email=... ประวัติของบุคคลทั่วไป
 */
export async function GET(request: NextRequest) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get('q');
    if (q !== null) {
      return NextResponse.json({ success: true, people: await searchPeople(q) });
    }

    const resolved = await resolvePerson({
      memberNo: searchParams.get('memberNo'),
      name: searchParams.get('name'),
      email: searchParams.get('email'),
    });
    if (!resolved) {
      return NextResponse.json({ success: false, error: 'ไม่พบข้อมูลบุคคลนี้' }, { status: 404 });
    }
    const meetings = await getRegistrationHistory(resolved.ref);
    return NextResponse.json({ success: true, person: { ...resolved.person, meetingCount: meetings.length }, meetings });
  } catch (error) {
    console.error('Error loading registration history:', error);
    return NextResponse.json({ success: false, error: 'โหลดประวัติการลงทะเบียนไม่สำเร็จ' }, { status: 500 });
  }
}
