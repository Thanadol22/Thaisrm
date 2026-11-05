import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { deletePrintBatch, getPrintBatches, savePrintBatch, type PrintBatchPerson } from '@/lib/services/printBatchService';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** GET /api/admin/print-batches?meetingId= — ประวัติการส่งออกรายชื่อ (ไม่ระบุ = ทุกงาน) */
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
    return NextResponse.json({ success: false, error: 'โหลดประวัติการส่งออกไม่สำเร็จ' }, { status: 500 });
  }
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * POST /api/admin/print-batches { meetingId, listKey, listLabel, kind, people: [{ id, name, code, no }] }
 * บันทึกรายชื่อที่ส่งออกเป็นรอบใหม่ของรายการ — เก็บเฉพาะรายชื่อที่เป็นของงานนี้จริง (ตรวจจากฐานข้อมูล)
 */
async function handlePOST(request: NextRequest) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await request.json();
    const meetingId = str(body.meetingId, 50);
    const listKey = str(body.listKey, 100);
    const listLabel = str(body.listLabel, 255);
    if (!meetingId || !listKey) {
      return NextResponse.json({ success: false, error: 'ไม่ได้ระบุรอบการประชุมหรือรายการ' }, { status: 400 });
    }

    const people: PrintBatchPerson[] = [];
    const ids: bigint[] = [];
    for (const raw of Array.isArray(body.people) ? body.people : []) {
      try {
        ids.push(BigInt(String(raw?.id)));
        const no = Number(raw.no);
        people.push({
          id: String(raw.id),
          name: str(raw.name, 255),
          code: str(raw.code, 50),
          ...(Number.isInteger(no) && no > 0 ? { no } : {}),
        });
      } catch {
        // ข้ามรหัสที่ไม่ถูกต้อง
      }
    }
    const valid = new Set(
      (
        await prisma.meeting_attendances.findMany({
          where: { attendance_id: { in: ids }, meeting_id: meetingId },
          select: { attendance_id: true },
        })
      ).map((r) => r.attendance_id.toString())
    );
    const list = people.filter((p) => valid.has(p.id));
    if (list.length === 0) {
      return NextResponse.json({ success: false, error: 'ไม่พบรายชื่อของรอบการประชุมนี้' }, { status: 404 });
    }

    const batch = await savePrintBatch(meetingId, { listKey, listLabel, kind: str(body.kind, 20), people: list }, session.username);
    return NextResponse.json({ success: true, saved: { no: batch.no, count: batch.attendanceIds.length }, batches: await getPrintBatches() });
  } catch (error) {
    console.error('POST /api/admin/print-batches error:', error);
    return NextResponse.json({ success: false, error: 'บันทึกประวัติการส่งออกไม่สำเร็จ' }, { status: 500 });
  }
}

/** DELETE /api/admin/print-batches?meetingId=&listKey=&no= — ลบรอบที่บันทึกผิด */
async function handleDELETE(request: NextRequest) {
  if (!getAdminSessionFromRequest(request)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const params = new URL(request.url).searchParams;
    const meetingId = params.get('meetingId') || '';
    const listKey = params.get('listKey') || '';
    const no = Number(params.get('no'));
    if (!meetingId || !listKey || !Number.isInteger(no)) {
      return NextResponse.json({ success: false, error: 'ข้อมูลไม่ครบ' }, { status: 400 });
    }
    if (!(await deletePrintBatch(meetingId, listKey, no))) {
      return NextResponse.json({ success: false, error: 'ไม่พบรอบที่ต้องการลบ' }, { status: 404 });
    }
    return NextResponse.json({ success: true, batches: await getPrintBatches() });
  } catch (error) {
    console.error('DELETE /api/admin/print-batches error:', error);
    return NextResponse.json({ success: false, error: 'ลบรอบไม่สำเร็จ' }, { status: 500 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'print_batch', action: 'create' });
export const DELETE = withAdminAudit(handleDELETE, { target: 'print_batch', action: 'delete' });
