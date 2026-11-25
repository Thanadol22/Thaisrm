import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { checkMemberRenewal, renewalBlockedMessage, RenewalApplicant } from '@/lib/services/membershipRenewalService';
import { hasPendingMembershipRequest, pendingMembershipRequestMessage } from '@/lib/services/pendingMembershipRequestService';

export const dynamic = 'force-dynamic';

/** ตรวจผู้สมัคร 1 ท่าน คืนข้อความปัญหา หรือ null ถ้าผ่าน */
async function checkApplicant(applicant: RenewalApplicant): Promise<{ message: string | null; isRenewal: boolean }> {
  const email = applicant.email?.trim().toLowerCase() || '';

  if (email) {
    // อีเมลของบริษัทสปอนเซอร์
    const existingSponsor = await (prisma as any).sponsors.findFirst({
      where: { contact_email: { equals: email, mode: 'insensitive' } },
      select: { name: true },
    });
    if (existingSponsor) {
      return {
        message: `ไม่สามารถใช้อีเมลนี้สมัครสมาชิกได้ เนื่องจากเป็นอีเมลของบริษัท (${existingSponsor.name}) กรุณาใช้อีเมลส่วนตัวของผู้สมัคร`,
        isRenewal: false,
      };
    }

    // มีคำขอที่รอตรวจสลิปอยู่แล้ว (ทั้งใบสมัครรายบุคคลและรายชื่อในใบสมัครกลุ่ม)
    if (await hasPendingMembershipRequest(email)) {
      return { message: pendingMembershipRequestMessage(email), isRenewal: false };
    }
  }

  // มีบัญชีสมาชิกอยู่แล้วหรือไม่ (อีเมล + ชื่อ) บัญชีสถานะไม่ปกติและชื่อตรงกัน -> ผ่าน นับเป็นการต่ออายุ
  // ไม่ระบุชื่อ/เลขสมาชิก/สถานะของเจ้าของข้อมูล (กันการใช้ตรวจว่าข้อมูลนี้เป็นของใคร)
  const result = await checkMemberRenewal(applicant);
  if (result.kind === 'blocked') return { message: renewalBlockedMessage(result, email), isRenewal: false };
  return { message: null, isRenewal: result.kind === 'renewal' };
}

/**
 * POST /api/members/check-duplicate
 * body: { applicants: [{ email, fullNameTh, fullNameEn }] }
 * ตรวจผู้สมัครทุกท่าน แล้วคืนผลรายคน เพื่อให้ฟอร์มแสดงรายงานและพาไปแก้เฉพาะคนที่ไม่ผ่าน
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const applicants: RenewalApplicant[] = Array.isArray(body.applicants)
      ? body.applicants
      : body.email
      ? [{ email: String(body.email) }]
      : [];

    const results: Array<{ index: number; message: string | null }> = [];
    let renewalCount = 0;
    for (let index = 0; index < applicants.length; index++) {
      const { message, isRenewal } = await checkApplicant(applicants[index] || {});
      if (isRenewal) renewalCount++;
      results.push({ index, message });
    }

    const firstIssue = results.find((r) => r.message);
    return NextResponse.json({
      success: true,
      isDuplicate: Boolean(firstIssue),
      message: firstIssue?.message || undefined,
      results,
      renewalCount,
    });
  } catch (err: any) {
    console.error('API /api/members/check-duplicate error:', err);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการตรวจสอบข้อมูลซ้ำ กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}
