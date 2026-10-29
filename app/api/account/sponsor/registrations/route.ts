import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { accountJson, getAccountFromRequest, unauthorized } from '@/lib/security/accountSession';
import { getSponsorRegistrationRows, groupRowsByBill, rowsForSponsor } from '@/lib/services/sponsorRegistrationService';
import { checkinKey, getCheckinsForPeople } from '@/lib/services/sponsorCheckinService';

export const dynamic = 'force-dynamic';

/**
 * GET /api/account/sponsor/registrations - การลงทะเบียนแบบกลุ่มทุกรอบของบริษัท
 * คืนเป็นบิล (แต่ละบิล = การส่งรายชื่อหนึ่งรอบ) พร้อมรายคนในบิล หน้าเว็บนำไปแสดงประวัติ รายชื่อ และบิลแยก/รวม
 */
export async function GET(req: NextRequest) {
  try {
    const account = await getAccountFromRequest(req, 'sponsor');
    if (!account) return unauthorized();

    const sponsor = await prisma.sponsors.findUnique({
      where: { id: account.id },
      select: { id: true, name: true, contact_email: true },
    });
    if (!sponsor) return unauthorized();

    const rows = rowsForSponsor(await getSponsorRegistrationRows(), sponsor);
    const checkins = await getCheckinsForPeople(
      rows
        .filter((r) => r.billType !== 'สมัครสมาชิก' && r.billStatus !== 'rejected')
        .map((r) => ({
          meetingId: r.meetingId,
          memberNo: r.memberNo,
          email: r.email,
          programNames: r.programItems.map((p) => p.name),
          online: r.format === 'ออนไลน์',
        }))
    );

    const bills = groupRowsByBill(rows).map((b) => ({
      billNo: b.billNo,
      billDate: b.billDate,
      billType: b.billType,
      billStatus: b.billStatus,
      billStatusLabel: b.billStatusLabel,
      billAmount: b.billAmount,
      isOutstanding: b.isOutstanding,
      couponCode: b.couponCode,
      meetingId: b.meetingId,
      meetingName: b.meetingName,
      attendees: b.attendees.map((r) => ({
        key: r.key,
        seq: r.seq,
        memberNo: r.memberNo,
        name: r.name,
        email: r.email,
        phone: r.phone,
        programs: r.programs,
        format: r.format,
        isAddOn: r.isAddOn,
        originalPrice: r.originalPrice,
        discount: r.discount,
        netPrice: r.netPrice,
        attendanceStatus: r.attendanceStatus,
        ticketCode: r.ticketCode || null,
        pricingReason: r.pricingReason || null,
        checkin: b.billType === 'สมัครสมาชิก' ? null : checkins.get(checkinKey(r.meetingId, r.memberNo, r.email)) || null,
      })),
    }));

    return accountJson(account, { success: true, bills });
  } catch (error) {
    console.error('[AccountSponsorRegistrations] Error:', error);
    return NextResponse.json({ success: false, message: 'โหลดประวัติการลงทะเบียนไม่สำเร็จ' }, { status: 500 });
  }
}
