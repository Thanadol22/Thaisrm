import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { copyTiersFromPreviousMeeting, getTierSettings, saveTierSettings, setSponsorMeetingTier } from '@/lib/services/sponsorTierSettingsService';

export const dynamic = 'force-dynamic';

async function meetingExists(meetingId: string) {
  if (!meetingId) return false;
  return Boolean(await prisma.meetings.findUnique({ where: { meeting_id: meetingId }, select: { meeting_id: true } }));
}

// GET /api/admin/sponsors/tiers?meetingId= - โควต้าเริ่มต้นของแต่ละระดับในงานประชุม
export async function GET(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  const meetingId = req.nextUrl.searchParams.get('meetingId') || '';
  if (!(await meetingExists(meetingId))) {
    return NextResponse.json({ success: false, error: 'ไม่พบงานประชุม' }, { status: 404 });
  }
  try {
    return NextResponse.json({ success: true, settings: await getTierSettings(meetingId) });
  } catch (error) {
    console.error('[SponsorTiers] GET error:', error);
    return NextResponse.json({ success: false, error: 'โหลดการตั้งค่าระดับไม่สำเร็จ' }, { status: 500 });
  }
}

// PUT /api/admin/sponsors/tiers - บันทึกโควต้าเริ่มต้นของแต่ละระดับ { meetingId, quotas }
async function handlePUT(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await req.json();
    const meetingId = String(body?.meetingId || '');
    if (!(await meetingExists(meetingId))) {
      return NextResponse.json({ success: false, error: 'ไม่พบงานประชุม' }, { status: 404 });
    }
    return NextResponse.json({ success: true, settings: await saveTierSettings(meetingId, body?.quotas) });
  } catch (error) {
    console.error('[SponsorTiers] PUT error:', error);
    return NextResponse.json({ success: false, error: 'บันทึกการตั้งค่าระดับไม่สำเร็จ' }, { status: 500 });
  }
}

// PATCH /api/admin/sponsors/tiers - เลือกระดับของบริษัทในงาน { meetingId, sponsorId, tier } (tier ว่าง = ยังไม่กำหนด)
async function handlePATCH(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await req.json();
    const meetingId = String(body?.meetingId || '');
    const sponsorId = String(body?.sponsorId || '');
    if (!(await meetingExists(meetingId))) {
      return NextResponse.json({ success: false, error: 'ไม่พบงานประชุม' }, { status: 404 });
    }
    if (!sponsorId || !(await prisma.sponsors.findUnique({ where: { id: sponsorId }, select: { id: true } }))) {
      return NextResponse.json({ success: false, error: 'ไม่พบบริษัท' }, { status: 404 });
    }
    const quota = await setSponsorMeetingTier(sponsorId, meetingId, body?.tier);
    return NextResponse.json({
      success: true,
      quota: { meeting_id: quota.meeting_id, tier: quota.tier, quota_seats: quota.quota_seats, used_seats: quota.used_seats },
    });
  } catch (error) {
    console.error('[SponsorTiers] PATCH error:', error);
    return NextResponse.json({ success: false, error: 'บันทึกระดับของบริษัทไม่สำเร็จ' }, { status: 500 });
  }
}

// POST /api/admin/sponsors/tiers - คัดลอกระดับของบริษัทจากรอบก่อน { meetingId }
async function handlePOST(req: NextRequest) {
  if (!getAdminSessionFromRequest(req)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = await req.json();
    const meetingId = String(body?.meetingId || '');
    if (!(await meetingExists(meetingId))) {
      return NextResponse.json({ success: false, error: 'ไม่พบงานประชุม' }, { status: 404 });
    }
    const result = await copyTiersFromPreviousMeeting(meetingId);
    if (!result.from) {
      return NextResponse.json({ success: false, error: 'ไม่มีรอบก่อนหน้าที่กำหนดระดับบริษัทไว้' }, { status: 400 });
    }
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error('[SponsorTiers] POST error:', error);
    return NextResponse.json({ success: false, error: 'คัดลอกระดับบริษัทไม่สำเร็จ' }, { status: 500 });
  }
}

export const PUT = withAdminAudit(handlePUT, { target: 'sponsor_tier', action: 'update' });
export const PATCH = withAdminAudit(handlePATCH, { target: 'sponsor_tier', action: 'update' });
export const POST = withAdminAudit(handlePOST, { target: 'sponsor_tier', action: 'update' });
