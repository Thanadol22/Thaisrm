import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { accountJson, getAccountFromRequest, unauthorized } from '@/lib/security/accountSession';
import { getRegistrationHistory } from '@/lib/services/registrationHistoryService';

export const dynamic = 'force-dynamic';

// GET /api/account/member/history - ประวัติการเข้าประชุมของสมาชิก แยกตามการประชุม
export async function GET(req: NextRequest) {
  try {
    const account = await getAccountFromRequest(req, 'member');
    if (!account) return unauthorized();

    const m = await prisma.member.findUnique({
      where: { member_no: account.id },
      select: { member_no: true, fullNameTh: true, email: true, mobile: true },
    });
    if (!m) return unauthorized();

    const meetings = await getRegistrationHistory({
      memberNo: m.member_no,
      name: m.fullNameTh.trim().replace(/\s+/g, ' '),
      email: m.email || '',
      phone: m.mobile || '',
    });

    return accountJson(account, { success: true, meetings });
  } catch (error) {
    console.error('[AccountMemberHistory] Error:', error);
    return NextResponse.json({ success: false, message: 'โหลดประวัติการเข้าประชุมไม่สำเร็จ' }, { status: 500 });
  }
}
