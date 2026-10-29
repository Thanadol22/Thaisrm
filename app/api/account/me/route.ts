import { NextRequest } from 'next/server';
import prisma from '@/lib/prisma';
import { accountJson, getAccountFromRequest, unauthorized } from '@/lib/security/accountSession';
import { loadMemberProfile } from '@/lib/services/memberProfileService';

export const dynamic = 'force-dynamic';

// GET /api/account/me - ข้อมูลบัญชีที่เข้าสู่ระบบอยู่ (หน้าเว็บเรียกซ้ำเมื่อมีการใช้งาน เพื่อต่ออายุ session)
export async function GET(req: NextRequest) {
  const account = await getAccountFromRequest(req);
  if (!account) return unauthorized();

  if (account.type === 'member') {
    const profile = await loadMemberProfile(account.id);
    if (!profile) return unauthorized();
    return accountJson(account, { success: true, userType: 'member', email: account.email, member: profile });
  }

  const sponsor = await prisma.sponsors.findUnique({
    where: { id: account.id },
    select: { id: true, name: true, tier: true, contact_name: true, contact_email: true },
  });
  if (!sponsor) return unauthorized();
  return accountJson(account, {
    success: true,
    userType: 'sponsor',
    email: account.email,
    sponsor: {
      id: sponsor.id,
      name: sponsor.name,
      tier: sponsor.tier,
      contactName: sponsor.contact_name || '',
      contactEmail: sponsor.contact_email,
    },
  });
}
