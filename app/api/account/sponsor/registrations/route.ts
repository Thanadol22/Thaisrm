import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { accountJson, getAccountFromRequest, unauthorized } from '@/lib/security/accountSession';
import { getSponsorRegistrationRows, groupRowsByBill, rowsForSponsor } from '@/lib/services/sponsorRegistrationService';
import { checkinKey, getCheckinsForPeople } from '@/lib/services/sponsorCheckinService';
import { getSponsorBillLinks } from '@/lib/services/sponsorReceiptRequestService';
import { memberNoVariants, normalizeMemberNo } from '@/lib/memberRules';

export const dynamic = 'force-dynamic';

const linkFields = (l: Awaited<ReturnType<typeof getSponsorBillLinks>>[number] | undefined) => ({
  round: l?.round ?? 1,
  title: l?.title ?? '',
  canAttachSlip: l?.canAttachSlip ?? false,
  receipt: l?.receipt ?? 'not_applicable',
  receiptLabel: l?.receiptLabel ?? '',
  canRequestReceipt: l?.canRequestReceipt ?? false,
  receiptBlockedReason: l?.receiptBlockedReason ?? null,
});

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

    // ชื่ออังกฤษที่ไม่ได้กรอกในบิล เติมจากทะเบียนสมาชิก: จับคู่เลขสมาชิก (ไม่สนเลขศูนย์นำหน้า) หรืออีเมลเมื่อไม่มีเลขสมาชิก
    const missingEn = rows.filter((r) => !r.nameEn);
    const missingEnNos = [...new Set(missingEn.map((r) => normalizeMemberNo(r.memberNo)))].filter(Boolean);
    const missingEnEmails = [...new Set(missingEn.map((r) => r.email.trim().toLowerCase()))].filter(Boolean);
    const memberEnByNo = new Map<string, string>();
    const memberEnByEmail = new Map<string, string>();
    if (missingEnNos.length > 0 || missingEnEmails.length > 0) {
      const members = await prisma.member.findMany({
        where: {
          fullNameEn: { not: null },
          OR: [
            { member_no: { in: missingEnNos.flatMap(memberNoVariants) } },
            { email: { in: missingEnEmails, mode: 'insensitive' } },
          ],
        },
        select: { member_no: true, email: true, fullNameEn: true },
      });
      for (const m of members) {
        const en = (m.fullNameEn || '').trim();
        if (!en) continue;
        memberEnByNo.set(normalizeMemberNo(m.member_no), en);
        if (m.email) memberEnByEmail.set(m.email.trim().toLowerCase(), en);
      }
    }
    const englishNameOf = (r: (typeof rows)[number]) =>
      r.nameEn || memberEnByNo.get(normalizeMemberNo(r.memberNo)) || memberEnByEmail.get(r.email.trim().toLowerCase()) || '';

    // รอบ สถานะการแนบสลิป และสถานะใบเสร็จ จากระบบกลางชุดเดียวกับแท็บแนบสลิปและขอใบเสร็จ
    const linkOf = new Map((await getSponsorBillLinks(sponsor)).map((l) => [l.billNo, l]));
    const bills = groupRowsByBill(rows).map((b) => ({
      ...linkFields(linkOf.get(b.billNo)),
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
        nameEn: englishNameOf(r),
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
