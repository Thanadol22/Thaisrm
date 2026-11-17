import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { findExistingFellow, normalizeFellowInput, serializeFellow } from '@/lib/services/fellowService';

export const dynamic = 'force-dynamic';

const parseId = (raw: string): bigint | null => (/^\d+$/.test(raw) ? BigInt(raw) : null);

/** PATCH /api/admin/fellows/[id] — แก้ไขข้อมูล หรือเปิด/ปิดสิทธิ์ (ส่ง { isActive } อย่างเดียวได้) */
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ success: false, error: 'ไม่พบรายชื่อ' }, { status: 404 });
  try {
    const body = await req.json();
    const current = await prisma.fellows.findUnique({ where: { id } });
    if (!current) return NextResponse.json({ success: false, error: 'ไม่พบรายชื่อ' }, { status: 404 });

    const onlyToggle = Object.keys(body).every((k) => k === 'isActive');
    const data: any = onlyToggle ? {} : await normalizeFellowInput(body);
    if (!onlyToggle) {
      const dup = await findExistingFellow(data, id);
      if (dup) return NextResponse.json({ success: false, error: `${dup.full_name_th} อยู่ในรายชื่อ Fellow แล้ว` }, { status: 409 });
      // ไม่ได้แนบหลักฐานใหม่: คงหลักฐานเดิม
      if (!data.proof_doc) data.proof_doc = current.proof_doc;
    }
    if (typeof body.isActive === 'boolean') data.is_active = body.isActive;
    const row = await prisma.fellows.update({ where: { id }, data });
    return NextResponse.json({ success: true, data: serializeFellow(row) });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'บันทึกไม่สำเร็จ' }, { status: 400 });
  }
}

/** DELETE /api/admin/fellows/[id] — ลบรายชื่อที่เพิ่มผิด (ถ้าแค่หมดสิทธิ์ให้ปิดสิทธิ์แทน) */
async function handleDELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ success: false, error: 'ไม่พบรายชื่อ' }, { status: 404 });
  // ไม่พบรายชื่อ (ถูกลบไปแล้ว) ต้องไม่ตอบว่าสำเร็จ ไม่งั้นบันทึกการใช้งานจะจดการลบที่ไม่ได้เกิดขึ้น
  const { count } = await prisma.fellows.deleteMany({ where: { id } });
  if (count === 0) return NextResponse.json({ success: false, error: 'ไม่พบรายชื่อ' }, { status: 404 });
  return NextResponse.json({ success: true });
}

export const PATCH = withAdminAudit(handlePATCH, { target: 'fellow', action: 'update' });
export const DELETE = withAdminAudit(handleDELETE, { target: 'fellow', action: 'delete' });
