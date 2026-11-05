import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { findExistingFellow, findUnpricedRegistrations, normalizeFellowInput, registrationsOfFellows, serializeFellow } from '@/lib/services/fellowService';

export const dynamic = 'force-dynamic';

/** GET /api/admin/fellows — รายชื่อ Fellow ทั้งหมด พร้อมรายการที่ลงทะเบียนแต่ละรอบ */
export async function GET(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const rows = await prisma.fellows.findMany({ orderBy: [{ is_active: 'desc' }, { full_name_th: 'asc' }] });
  // รายการที่แต่ละคนลงทะเบียนทุกรอบ (แสดงคู่กับรายชื่อ)
  const regs = await registrationsOfFellows(rows);
  return NextResponse.json({
    success: true,
    data: rows.map((r) => ({ ...serializeFellow(r), registrations: regs.get(String(r.id)) || [] })),
  });
}

/** POST /api/admin/fellows — เพิ่มรายชื่อ Fellow (แอดมินตรวจจากภายนอกแล้ว) */
async function handlePOST(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const data = await normalizeFellowInput(await req.json());
    const existing = await findExistingFellow(data);
    if (existing) {
      return NextResponse.json(
        { success: false, error: `${existing.full_name_th} อยู่ในรายชื่อ Fellow แล้ว`, existing: serializeFellow(existing) },
        { status: 409 }
      );
    }
    const row = await prisma.fellows.create({ data: { ...data, source: 'manual', verified_by: session.username } });
    // รับรองทีหลัง: แจ้งรายการที่ลงไว้แล้วในราคาปกติ ให้แอดมินเลือกปรับบิลเอง
    const unpriced = await findUnpricedRegistrations({ memberNo: row.member_no, email: row.email }).catch(() => []);
    return NextResponse.json({ success: true, data: serializeFellow(row), unpriced });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'เพิ่มรายชื่อไม่สำเร็จ' }, { status: 400 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'fellow', action: 'create' });
