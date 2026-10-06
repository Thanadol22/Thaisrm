import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { getPrintBatches, savePrintBatch } from '@/lib/services/printBatchService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** GET /api/admin/print-batches?meetingId= — ประวัติรอบพิมพ์รายชื่อ (ไม่ระบุ = ทุกงาน) */
export async function GET(request: NextRequest) {
  if (!getAdminSessionFromRequest(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const meetingId = new URL(request.url).searchParams.get('meetingId');
    const batches = await getPrintBatches(meetingId && meetingId !== 'all' ? [meetingId] : undefined);
    return NextResponse.json({ success: true, batches });
  } catch (error) {
    console.error('GET /api/admin/print-batches error:', error);
    return NextResponse.json({ success: false, error: 'โหลดประวัติการพิมพ์ไม่สำเร็จ' }, { status: 500 });
  }
}

/**
 * POST /api/admin/print-batches { attendanceIds } — บันทึกรายชื่อที่ส่งพิมพ์เป็นรอบใหม่
 * แยกรอบตามงานประชุมของแต่ละรายชื่อ (ตรวจจากฐานข้อมูล ไม่เชื่อรหัสงานจากฝั่งผู้ใช้)
 */
export async function POST(request: NextRequest) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { attendanceIds } = await request.json();
    const ids: bigint[] = [];
    for (const raw of Array.isArray(attendanceIds) ? attendanceIds : []) {
      try {
        ids.push(BigInt(String(raw)));
      } catch {
        // ข้ามรหัสที่ไม่ถูกต้อง
      }
    }
    if (ids.length === 0) {
      return NextResponse.json({ success: false, error: 'ไม่มีรายชื่อที่จะบันทึก' }, { status: 400 });
    }

    const rows = await prisma.meeting_attendances.findMany({
      where: { attendance_id: { in: ids } },
      select: { attendance_id: true, meeting_id: true },
    });
    const byMeeting = new Map<string, string[]>();
    for (const r of rows) {
      byMeeting.set(r.meeting_id, [...(byMeeting.get(r.meeting_id) || []), r.attendance_id.toString()]);
    }
    if (byMeeting.size === 0) {
      return NextResponse.json({ success: false, error: 'ไม่พบรายชื่อในระบบ' }, { status: 404 });
    }

    const saved = [];
    for (const [meetingId, list] of byMeeting) {
      const batch = await savePrintBatch(meetingId, list, session.username);
      saved.push({ meetingId, no: batch.no, count: batch.attendanceIds.length });
    }
    return NextResponse.json({ success: true, saved, batches: await getPrintBatches() });
  } catch (error) {
    console.error('POST /api/admin/print-batches error:', error);
    return NextResponse.json({ success: false, error: 'บันทึกรอบพิมพ์ไม่สำเร็จ' }, { status: 500 });
  }
}
