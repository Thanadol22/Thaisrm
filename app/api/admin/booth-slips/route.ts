import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { serializeBoothSlip } from '@/lib/services/boothSlipService';

export const dynamic = 'force-dynamic';

// GET /api/admin/booth-slips - สลิปค่าบูธทั้งหมด (รอตรวจสอบก่อน แล้วใหม่สุดก่อน)
export async function GET(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, message: 'ไม่มีสิทธิ์เข้าถึง' }, { status: 401 });
  }

  try {
    const slips = await prisma.sponsor_booth_slips.findMany({
      orderBy: { created_at: 'desc' },
      include: {
        meeting: { select: { meeting_name: true } },
        sponsor: { select: { name: true, contact_email: true } },
      },
    });
    const rows = slips.map(serializeBoothSlip);
    rows.sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'));
    return NextResponse.json({ success: true, slips: rows });
  } catch (error) {
    console.error('[AdminBoothSlips] GET Error:', error);
    return NextResponse.json({ success: false, message: 'โหลดรายการสลิปค่าบูธไม่สำเร็จ' }, { status: 500 });
  }
}
