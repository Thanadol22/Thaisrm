import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { couponDiscountError } from '@/lib/validators/couponDiscount';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';

// GET /api/coupons - ดึงรายการคูปองทั้งหมด
export async function GET(request: NextRequest) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const meetingId = searchParams.get('meetingId');
    const search = searchParams.get('search');

    const where: any = {};

    if (meetingId && meetingId !== 'all') {
      where.meeting_id = meetingId;
    }

    if (search && search.trim()) {
      const term = search.trim();
      where.OR = [
        { code: { contains: term, mode: 'insensitive' } },
        { company_name: { contains: term, mode: 'insensitive' } },
        { remarks: { contains: term, mode: 'insensitive' } },
      ];
    }

    const couponsList = await (prisma as any).coupons.findMany({
      where,
      orderBy: { created_at: 'desc' },
      include: {
        meetings: {
          select: {
            meeting_id: true,
            meeting_name: true,
            meeting_date: true,
            status: true,
          },
        },
        usages: {
          orderBy: { used_at: 'desc' },
          select: {
            id: true,
            attendee_name: true,
            attendee_email: true,
            member_no: true,
            ticket_code: true,
            discount_applied: true,
            final_amount: true,
            used_at: true,
          },
        },
      },
    });

    // Fetch sponsor quotas for matching company names
    let allSponsorsWithQuotas: any[] = [];
    try {
      allSponsorsWithQuotas = await (prisma as any).sponsors.findMany({
        include: {
          quotas: true,
        },
      });
    } catch (spErr) {
      console.warn('Could not fetch sponsors for coupons quota enrichment:', spErr);
    }

    // สิทธิ์ของบริษัทต่อการประชุม (โควต้าผูกกับรอบประชุม ไม่ใช้โควต้าของรอบอื่น)
    // บริษัทที่ไม่มีโควต้าของรอบนี้: สิทธิ์อยู่ที่คูปอง ซึ่งถูกหมุนเป็นรหัสใหม่ที่มีเฉพาะสิทธิ์ที่เหลือ
    // จึงรวมการใช้ของทุกรหัสในสาย ใช้แล้ว = ผลรวม used_count, ทั้งหมด = ใช้ในรหัสเก่า + max_uses ของรหัสล่าสุด
    const chainKey = (c: any) => `${String(c.company_name || '').trim().toLowerCase()}_${c.meeting_id}`;
    const chains = new Map<string, any[]>();
    for (const c of couponsList) {
      const list = chains.get(chainKey(c)) || [];
      list.push(c); // couponsList เรียงใหม่สุดก่อน
      chains.set(chainKey(c), list);
    }

    // Format BigInt and response
    const formatted = couponsList.map((c: any) => {
      const sp = allSponsorsWithQuotas.find(
        (s: any) => s.name && c.company_name && s.name.trim().toLowerCase() === c.company_name.trim().toLowerCase()
      );
      const quota = sp?.quotas?.find((q: any) => q.meeting_id === c.meeting_id);
      const chain = chains.get(chainKey(c)) || [c];
      const chainUsed = chain.reduce((sum: number, x: any) => sum + (x.used_count || 0), 0);
      const chainTotal = chain.slice(1).reduce((sum: number, x: any) => sum + (x.used_count || 0), 0) + (chain[0].max_uses || 0);

      return {
        ...c,
        sponsor_id: sp?.id || null,
        quota_seats: quota ? quota.quota_seats : chainTotal,
        used_seats: quota ? quota.used_seats : chainUsed,
        usages: (c.usages || []).map((u: any) => ({
          ...u,
          id: u.id ? u.id.toString() : '',
        })),
      };
    });

    return NextResponse.json({
      success: true,
      data: formatted,
    });
  } catch (error: any) {
    console.error('Error fetching coupons:', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}

// POST /api/coupons - สร้างคูปองใหม่
async function handlePOST(request: NextRequest) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const {
      code,
      company_name,
      meeting_id,
      discount_type = 'free',
      discount_value = 0,
      applicable_type = 'all',
      max_uses = 1,
      expire_date = null,
      is_active = true,
      remarks = null,
    } = body;

    // Validate required fields
    if (!code || !code.trim()) {
      return NextResponse.json(
        { success: false, error: 'กรุณากรอกรหัสคูปอง' },
        { status: 400 }
      );
    }

    if (!company_name || !company_name.trim()) {
      return NextResponse.json(
        { success: false, error: 'กรุณากรอกชื่อบริษัท / ผู้ให้การสนับสนุน' },
        { status: 400 }
      );
    }

    if (!meeting_id) {
      return NextResponse.json(
        { success: false, error: 'กรุณาเลือกรอบการประชุม' },
        { status: 400 }
      );
    }

    // คูปองมีเฉพาะแบบฟรี และลดเป็นจำนวนเงิน
    if (!['free', 'fixed'].includes(discount_type)) {
      return NextResponse.json(
        { success: false, error: 'ประเภทส่วนลดไม่ถูกต้อง เลือกได้เฉพาะฟรี หรือลดเป็นจำนวนเงิน' },
        { status: 400 }
      );
    }

    const discountError = couponDiscountError({ discountType: discount_type, discountValue: discount_value, maxUses: max_uses });
    if (discountError) {
      return NextResponse.json({ success: false, error: discountError }, { status: 400 });
    }

    const meetingExists = await prisma.meetings.findUnique({ where: { meeting_id }, select: { meeting_id: true } });
    if (!meetingExists) {
      return NextResponse.json({ success: false, error: 'ไม่พบรอบการประชุมที่เลือก' }, { status: 400 });
    }

    const cleanCode = code.trim().toUpperCase();

    // Check if code already exists
    const existing = await (prisma as any).coupons.findUnique({
      where: { code: cleanCode },
    });

    if (existing) {
      return NextResponse.json(
        { success: false, error: `รหัสคูปอง "${cleanCode}" มีอยู่ในระบบแล้ว กรุณาใช้รหัสอื่น` },
        { status: 400 }
      );
    }

    const newCoupon = await (prisma as any).coupons.create({
      data: {
        code: cleanCode,
        company_name: company_name.trim(),
        meeting_id,
        discount_type,
        discount_value: discount_type === 'fixed' ? Number(discount_value) : 0,
        applicable_type,
        max_uses: Math.max(1, Number(max_uses) || 1),
        used_count: 0,
        expire_date: expire_date ? new Date(expire_date) : null,
        is_active: Boolean(is_active),
        remarks: remarks ? remarks.trim() : null,
      },
      include: {
        meetings: {
          select: {
            meeting_id: true,
            meeting_name: true,
          },
        },
      },
    });

    return NextResponse.json({
      success: true,
      data: newCoupon,
      message: 'สร้างคูปองเรียบร้อยแล้ว',
    });
  } catch (error: any) {
    console.error('Error creating coupon:', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการสร้างคูปอง กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'coupon', action: 'create' });
