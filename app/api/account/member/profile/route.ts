import { NextRequest, NextResponse } from 'next/server';
import { accountJson, getAccountFromRequest, unauthorized } from '@/lib/security/accountSession';
import { limitRequests } from '@/lib/services/accountAuthService';
import { loadMemberProfile, updateMemberProfile } from '@/lib/services/memberProfileService';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export const dynamic = 'force-dynamic';

// PUT /api/account/member/profile - บันทึกข้อมูลส่วนตัวของสมาชิก (เปลี่ยนอีเมลใช้ /api/account/member/email)
export async function PUT(req: NextRequest) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  const limited = limitRequests(req, 'profile', 10);
  if (limited) return limited;

  try {
    const account = await getAccountFromRequest(req, 'member');
    if (!account) return unauthorized();

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
    }

    const result = await updateMemberProfile(account.id, body);
    if (!result.ok) {
      return accountJson(account, { success: false, message: result.message, missingFields: result.missingFields }, { status: result.status });
    }

    return accountJson(account, {
      success: true,
      message: 'บันทึกข้อมูลส่วนตัวเรียบร้อยแล้ว',
      member: await loadMemberProfile(account.id),
    });
  } catch (error) {
    console.error('[AccountMemberProfile] Error:', error);
    return NextResponse.json({ success: false, message: 'บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' }, { status: 500 });
  }
}
