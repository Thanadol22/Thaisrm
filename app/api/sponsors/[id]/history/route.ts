import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSponsorRegistrationRows, sponsorMemberHistory } from '@/lib/services/sponsorRegistrationService';
import { resolveSponsorAccess, SPONSOR_SESSION_EXPIRED_MESSAGE } from '@/lib/security/sponsorAccess';

// GET /api/sponsors/[id]/history - ดึงประวัติสมาชิกทั้งหมดที่บริษัทนี้เคยส่งลงทะเบียน
// รวมทั้งบิลลงทะเบียนกลุ่ม (ไม่มีใน sponsor_group_members) และรายการที่ลงผ่านโควต้าบริษัท
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // แอดมิน หรือตัวแทนของบริษัทนี้ที่ยืนยันตัวตนแล้วเท่านั้น
    if (!resolveSponsorAccess(req, id).ok) {
      return NextResponse.json({ success: false, message: SPONSOR_SESSION_EXPIRED_MESSAGE }, { status: 401 });
    }

    const sponsor = await prisma.sponsors.findUnique({
      where: { id },
      include: { quotas: { include: { meeting: true } } },
    });

    if (!sponsor) {
      return NextResponse.json(
        { success: false, message: 'ไม่พบข้อมูลบริษัทสปอนเซอร์' },
        { status: 404 }
      );
    }

    const history = sponsorMemberHistory(await getSponsorRegistrationRows(), sponsor).map((r) => ({
      id: r.key,
      memberNo: r.memberNo,
      attendeeName: r.name,
      attendeeEmail: r.email,
      attendeePhone: r.phone,
      workplace: r.company,
      ticketCode: r.ticketCode || r.billNo,
      meetingId: r.meetingId,
      meetingName: r.meetingName,
      couponCode: r.couponCode,
      submittedByEmail: r.guestEmail,
      status: r.billStatus,
      registeredAt: r.billDate,
      // แถวจากบริการกลางคำนวณสถานะลงทะเบียนจากสลิปและการเข้าร่วมแล้ว
      registrationStatus: r.attendanceStatus,
    }));

    return NextResponse.json({
      success: true,
      sponsor: {
        id: sponsor.id,
        name: sponsor.name,
        tier: sponsor.tier,
        contactName: sponsor.contact_name,
        contactEmail: sponsor.contact_email,
        isActive: sponsor.is_active,
      },
      quotas: sponsor.quotas,
      history,
    });
  } catch (error: any) {
    console.error('[GetSponsorHistory] Error:', error);
    return NextResponse.json(
      { success: false, message: 'เกิดข้อผิดพลาดในการดึงประวัติสมาชิกของบริษัท' },
      { status: 500 }
    );
  }
}
