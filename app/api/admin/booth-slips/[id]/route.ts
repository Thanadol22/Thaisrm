import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { serializeBoothSlip } from '@/lib/services/boothSlipService';

export const dynamic = 'force-dynamic';

// PATCH /api/admin/booth-slips/[id] - อนุมัติ หรือตีกลับสลิปค่าบูธ (ตีกลับต้องมีเหตุผล)
async function handlePATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const admin = getAdminSessionFromRequest(req);
  if (!admin) {
    return NextResponse.json({ success: false, message: 'ไม่มีสิทธิ์เข้าถึง' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const action = body.action;
    const reason = String(body.reason ?? '').trim().slice(0, 500);

    if (action !== 'approve' && action !== 'reject' && action !== 'reset') {
      return NextResponse.json({ success: false, message: 'คำสั่งไม่ถูกต้อง' }, { status: 400 });
    }
    if (action === 'reject' && !reason) {
      return NextResponse.json({ success: false, message: 'กรุณาระบุเหตุผลที่ส่งกลับ' }, { status: 400 });
    }

    const exists = await prisma.sponsor_booth_slips.findUnique({ where: { id }, select: { id: true } });
    if (!exists) {
      return NextResponse.json({ success: false, message: 'ไม่พบรายการสลิปนี้' }, { status: 404 });
    }

    const slip = await prisma.sponsor_booth_slips.update({
      where: { id },
      data:
        action === 'reset'
          ? { status: 'pending', rejection_reason: null, reviewed_by: null, reviewed_at: null }
          : {
              status: action === 'approve' ? 'approved' : 'rejected',
              rejection_reason: action === 'reject' ? reason : null,
              reviewed_by: admin.username,
              reviewed_at: new Date(),
            },
      include: {
        meeting: { select: { meeting_name: true } },
        sponsor: { select: { name: true, contact_email: true } },
      },
    });

    return NextResponse.json({ success: true, slip: serializeBoothSlip(slip) });
  } catch (error) {
    console.error('[AdminBoothSlips] PATCH Error:', error);
    return NextResponse.json({ success: false, message: 'บันทึกผลการตรวจไม่สำเร็จ' }, { status: 500 });
  }
}

export const PATCH = withAdminAudit(handlePATCH, { target: 'booth_slip', action: (b) => (b.action === 'approve' ? 'approve' : b.action === 'reject' ? 'reject' : 'reset') });
