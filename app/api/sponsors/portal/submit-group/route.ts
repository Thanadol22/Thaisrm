import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { cleanNameFields } from '@/lib/personName';
import prisma from '@/lib/prisma';
import { couponBelongsToSponsor, isCouponApplicableToActivities, isCouponExpired, retireUsedSponsorCoupon } from '@/lib/services/sponsorCouponService';
import crypto from 'crypto';
import { resolveSponsorAccess, SPONSOR_SESSION_EXPIRED_MESSAGE } from '@/lib/security/sponsorAccess';
import { sendAttendeeTicketEmail, sendAttendeeSponsoredRegistrationEmail, sendRegistrationApprovedEmail } from '@/lib/email';
import { isActiveMembershipStatus, memberNameMatches } from '@/lib/memberRules';
import { isCompletePosition, MEDICAL_LICENSE_REQUIRED_MESSAGE, memberPositionOf, missingScientistLicense, registrationPositionOf } from '@/lib/memberPosition';
import { fillBlankMemberFieldsFromRegistration } from '@/lib/services/memberRegistrationFillService';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

// ส่งอีเมล (รวมงานใน after()) ทีละฉบับ — ให้เวลาพอสำหรับกลุ่มใหญ่
export const maxDuration = 300;

interface MemberEntry {
  memberNo: string;
  fullName: string;
  email: string;
  phone?: string;
  workplace?: string;
  /** ตำแหน่งที่เลือก (ค่ามาตรฐาน เช่น "1 RM") — ส่งมาเมื่อทะเบียนสมาชิกยังไม่มีตำแหน่ง */
  position?: string;
  /** รายละเอียดเมื่อเลือก "0 อื่นๆ" */
  positionOther?: string;
  /** เลข ว. — ส่งมาเมื่อตำแหน่งเป็น RM หรือ Fellow RM และทะเบียนสมาชิกยังไม่มี */
  scientistNo?: string;
}

async function handlePOST(req: NextRequest) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  let releaseUnused: (() => Promise<void>) | null = null;
  try {
    const body = cleanNameFields(await req.json());
    const {
      sponsorId,
      meetingId,
      members = [],
      couponCode,
      submittedByEmail,
    } = body;

    if (!sponsorId || !meetingId || !Array.isArray(members) || members.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: 'ข้อมูลไม่ครบถ้วน กรุณาระบุบริษัท, งานประชุม และรายชื่อสมาชิกที่ต้องการลงทะเบียน',
        },
        { status: 400 }
      );
    }

    // ─── Sponsor Identity Verification ────────────────────────────────────
    // ต้องมีโทเค็นที่ได้หลังยืนยันรหัสผ่านชั่วคราวของบริษัทนี้ (หรือแอดมินทำรายการแทน)
    const access = resolveSponsorAccess(req, sponsorId, body.sessionToken);
    const sponsor = access.ok
      ? await (prisma as any).sponsors.findFirst({ where: { id: sponsorId, is_active: true } })
      : null;

    // ตัวแทนบริษัท: อีเมลในโทเค็นต้องยังเป็นอีเมลตัวแทนปัจจุบันของบริษัท
    const tokenEmail = access.ok && !access.isAdmin ? access.session.email : null;
    if (!sponsor || (tokenEmail !== null && tokenEmail !== String(sponsor.contact_email || '').trim().toLowerCase())) {
      return NextResponse.json(
        { success: false, message: SPONSOR_SESSION_EXPIRED_MESSAGE },
        { status: 401 }
      );
    }

    const cleanEmail = String(tokenEmail || submittedByEmail || sponsor.contact_email || '').trim().toLowerCase();
    // ──────────────────────────────────────────────────────────────────────



    // 2. ตรวจสอบงานประชุม
    const meeting = await prisma.meetings.findUnique({
      where: { meeting_id: meetingId },
    });

    if (!meeting) {
      return NextResponse.json(
        { success: false, message: 'ไม่พบงานประชุมที่เลือก' },
        { status: 404 }
      );
    }

    // 3. ตรวจสอบโควต้าของบริษัทสำหรับงานประชุมนี้
    const quota = await (prisma as any).sponsor_quotas.findFirst({
      where: {
        sponsor_id: sponsorId,
        meeting_id: meetingId,
      },
    });

    const requestedCount = members.length;
    let isUsingQuota = false;

    // พอร์ทัลนี้ใช้บันทึกรายชื่อกรณีพิเศษที่ชำระเงิน/ตรวจสอบสิทธิ์มาจากภายนอกแล้ว
    // - แอดมินกำหนดจำนวนที่นั่งไว้ (มากกว่า 0): ส่งได้ไม่เกินที่นั่งคงเหลือ
    // - ไม่ได้กำหนดจำนวนที่นั่ง: ต้องมีคูปองฟรีของรอบนี้ที่เหลือพอ (แอดมินทำรายการแทนได้ไม่จำกัด)
    if (quota && quota.quota_seats > 0) {
      const remainingQuota = Math.max(0, quota.quota_seats - quota.used_seats);
      if (remainingQuota >= requestedCount) {
        isUsingQuota = true;
      } else if (!(access.ok && access.isAdmin)) {
        // ส่งเกินที่นั่งคงเหลือไม่ได้ (แอดมินทำรายการแทนได้ตามเดิม)
        return NextResponse.json(
          {
            success: false,
            message: `โควต้าของบริษัทสำหรับงานนี้เหลือ ${remainingQuota} ที่นั่ง แต่ส่งรายชื่อมา ${requestedCount} ท่าน กรุณาลดจำนวนรายชื่อ หรือติดต่อเจ้าหน้าที่สมาคมฯ`,
            code: 'QUOTA_EXCEEDED',
          },
          { status: 400 }
        );
      }
    }

    // 4. ตรวจสอบคูปอง (ถ้ามีการระบุคูปองมา หรือดึงคูปองปัจจุบันของบริษัท)
    let couponRecord: any = null;
    if (couponCode) {
      couponRecord = await (prisma as any).coupons.findFirst({
        where: {
          code: { equals: couponCode.trim(), mode: 'insensitive' },
          is_active: true,
        },
      });
    }
    const isAdmin = access.ok && access.isAdmin;
    const couponLeft = (c: any) => Math.max(0, (c?.max_uses || 0) - (c?.used_count || 0));
    if (couponCode && !isAdmin) {
      let couponError = '';
      if (!couponRecord) couponError = 'ไม่พบรหัสคูปองนี้ หรือถูกปิดใช้งานแล้ว';
      else if (!(await couponBelongsToSponsor(couponRecord.company_name, sponsor.name))) couponError = 'รหัสคูปองนี้เป็นของบริษัทอื่น กรุณาใช้คูปองของบริษัทท่าน';
      else if (couponRecord.meeting_id && couponRecord.meeting_id !== meetingId) couponError = 'รหัสคูปองนี้ไม่ตรงกับรอบการประชุมที่เลือก';
      else if (isCouponExpired(couponRecord)) couponError = 'รหัสคูปองนี้หมดอายุแล้ว';
      else if (couponLeft(couponRecord) < requestedCount) couponError = `รหัสคูปองนี้เหลือ ${couponLeft(couponRecord)} สิทธิ์ แต่ส่งรายชื่อมา ${requestedCount} ท่าน`;
      if (couponError) {
        return NextResponse.json({ success: false, message: couponError, code: 'COUPON_INVALID' }, { status: 400 });
      }
    }
    if (!couponRecord) {
      couponRecord = await (prisma as any).coupons.findFirst({
        where: {
          company_name: { equals: sponsor.name, mode: 'insensitive' },
          meeting_id: meetingId,
          is_active: true,
        },
        orderBy: { created_at: 'desc' },
      });
    }

    // ช่องทางนี้ลงทะเบียนเฉพาะการประชุมหลัก: คูปองที่ไม่ครอบคลุมการประชุมหลักจะไม่ถูกนับการใช้สิทธิ์
    // คูปองที่ระบบเติมให้เองแต่หมดอายุหรือสิทธิ์ไม่พอ ไม่นับเป็นการใช้คูปอง
    const couponNotApplicable =
      Boolean(couponRecord) &&
      (!isCouponApplicableToActivities(couponRecord, []) ||
        (!isAdmin && (isCouponExpired(couponRecord) || couponLeft(couponRecord) < requestedCount)));
    if (couponNotApplicable) {
      couponRecord = null;
    }

    // ช่องทางนี้ไม่มีบิล: บริษัทที่ไม่มีที่นั่งของรอบนี้และไม่มีคูปองฟรีเหลือ ส่งไม่ได้ (ผู้ใช้กำหนด 25 พ.ย. 2026)
    if (!isAdmin && !isUsingQuota && couponRecord?.discount_type !== 'free') {
      return NextResponse.json(
        {
          success: false,
          message: 'บริษัทของท่านไม่มีที่นั่งหรือคูปองคงเหลือสำหรับงานนี้ กรุณาลงทะเบียนผ่านหน้าลงทะเบียนกลุ่มบริษัท หรือติดต่อเจ้าหน้าที่สมาคมฯ',
          code: 'NO_QUOTA',
        },
        { status: 400 }
      );
    }

    const effectiveCouponCode =
      couponRecord?.code || (couponCode && !couponNotApplicable ? couponCode.trim().toUpperCase() : null);

    // 5. ดำเนินการตรวจสอบและบันทึกข้อมูลสมาชิกแต่ละคน
    const results: any[] = [];
    const errors: string[] = [];

    // จองที่นั่งและสิทธิ์คูปองก่อนบันทึกด้วยเงื่อนไขในคำสั่งเดียว กันส่งพร้อมกันแล้วใช้เกิน
    // คืนส่วนที่ไม่ได้ใช้ (รายชื่อที่ไม่ผ่าน หรือบันทึกไม่สำเร็จ) ใน finally
    const limitSeats = Boolean(quota && quota.quota_seats > 0 && !isAdmin);
    if (quota) {
      const reserved = limitSeats
        ? await prisma.$executeRaw`
            UPDATE sponsor_quotas SET used_seats = used_seats + ${requestedCount}, updated_at = NOW()
            WHERE id = ${quota.id} AND used_seats + ${requestedCount} <= quota_seats`
        : await prisma.$executeRaw`
            UPDATE sponsor_quotas SET used_seats = used_seats + ${requestedCount}, updated_at = NOW() WHERE id = ${quota.id}`;
      if (reserved === 0) {
        return NextResponse.json(
          { success: false, message: 'ที่นั่งของบริษัทเพิ่งถูกใช้ไปโดยรายการอื่น กรุณาโหลดหน้าใหม่แล้วตรวจสอบที่นั่งคงเหลือ', code: 'QUOTA_EXCEEDED' },
          { status: 409 }
        );
      }
    }
    if (couponRecord) {
      const reserved = isAdmin
        ? await prisma.$executeRaw`
            UPDATE coupons SET used_count = used_count + ${requestedCount}, updated_at = NOW() WHERE id = ${couponRecord.id}`
        : await prisma.$executeRaw`
            UPDATE coupons SET used_count = used_count + ${requestedCount}, updated_at = NOW()
            WHERE id = ${couponRecord.id} AND is_active = true AND used_count + ${requestedCount} <= max_uses`;
      if (reserved === 0) {
        if (quota) {
          await prisma.$executeRaw`UPDATE sponsor_quotas SET used_seats = GREATEST(0, used_seats - ${requestedCount}) WHERE id = ${quota.id}`;
        }
        return NextResponse.json(
          { success: false, message: 'สิทธิ์คูปองเพิ่งถูกใช้ไปโดยรายการอื่น กรุณาตรวจสอบคูปองอีกครั้ง', code: 'COUPON_QUOTA_EXCEEDED' },
          { status: 409 }
        );
      }
    }
    releaseUnused = async () => {
      const unused = requestedCount - results.length;
      if (unused <= 0) return;
      if (quota) {
        await prisma.$executeRaw`UPDATE sponsor_quotas SET used_seats = GREATEST(0, used_seats - ${unused}) WHERE id = ${quota.id}`;
      }
      if (couponRecord) {
        await prisma.$executeRaw`UPDATE coupons SET used_count = GREATEST(0, used_count - ${unused}) WHERE id = ${couponRecord.id}`;
      }
    };

    for (let i = 0; i < members.length; i++) {
      const entry: MemberEntry = members[i];
      let memberNo = (entry.memberNo || '').trim();
      if (/^\d+$/.test(memberNo) && memberNo.length < 4) {
        memberNo = memberNo.padStart(4, '0');
      }

      // ตรวจสอบสมาชิกในฐานข้อมูล
      const dbMember = await (prisma as any).member.findFirst({
        where: {
          OR: [{ member_no: memberNo }, { member_no: entry.memberNo }],
        },
      });

      if (!dbMember) {
        errors.push(`ลำดับที่ ${i + 1}: ไม่พบสมาชิกหมายเลข ${entry.memberNo} ในระบบ`);
        continue;
      }

      // กฎข้อ 10: ชื่อที่ส่งมาต้องตรงกับเลขสมาชิก (หน้าเว็บตรวจแล้ว แต่คำขอส่งตรงได้)
      if (!isAdmin && !memberNameMatches({ nameTh: entry.fullName, nameEn: entry.fullName }, dbMember)) {
        errors.push(`ลำดับที่ ${i + 1}: เลขสมาชิก ${entry.memberNo} ไม่ตรงกับชื่อในระบบ`);
        continue;
      }

      // ตรวจสอบสถานะสมาชิกภาพ
      if (!isActiveMembershipStatus(dbMember.membership_status)) {
        errors.push(
          `ลำดับที่ ${i + 1}: สมาชิก ${dbMember.member_no} (${dbMember.fullNameTh}) สถานะเป็น "${dbMember.membership_status}" ไม่อนุญาตให้ลงทะเบียน`
        );
        continue;
      }

      // ตรวจสอบว่าลงทะเบียนงานนี้ไปแล้วหรือยัง
      const alreadyRegistered = await (prisma as any).meeting_attendances.findFirst({
        where: {
          meeting_id: meetingId,
          member_no: dbMember.member_no,
        },
      });

      if (alreadyRegistered) {
        errors.push(
          `ลำดับที่ ${i + 1}: สมาชิก ${dbMember.member_no} (${dbMember.fullNameTh}) ได้ลงทะเบียนงานนี้แล้ว`
        );
        continue;
      }

      // บังคับตำแหน่ง: ใช้ตำแหน่งในทะเบียนสมาชิก ถ้ายังไม่มีต้องเลือกในฟอร์ม (แอดมินทำรายการแทนเว้นได้)
      const memberHasPosition = isCompletePosition(memberPositionOf(dbMember));
      const selectedPosition = registrationPositionOf({ positionCode: entry.position, position: entry.positionOther || entry.position });
      if (!memberHasPosition && !isCompletePosition(selectedPosition) && !(access.ok && access.isAdmin)) {
        errors.push(
          `ลำดับที่ ${i + 1}: สมาชิก ${dbMember.member_no} (${dbMember.fullNameTh}) ยังไม่มีตำแหน่งในระบบ กรุณาเลือกตำแหน่ง ถ้าเลือก "อื่นๆ" ต้องระบุรายละเอียดด้วย`
        );
        continue;
      }

      // บังคับเลข ว. ของตำแหน่ง 1 RM / 2 Fellow RM (ใช้ค่าในทะเบียนก่อน แอดมินทำรายการแทนเว้นได้)
      const effectivePosition = memberHasPosition ? memberPositionOf(dbMember) : selectedPosition;
      if (
        missingScientistLicense(effectivePosition, entry.scientistNo, dbMember.scientist_license_no) &&
        !(access.ok && access.isAdmin)
      ) {
        errors.push(
          `ลำดับที่ ${i + 1}: สมาชิก ${dbMember.member_no} (${dbMember.fullNameTh}) ${MEDICAL_LICENSE_REQUIRED_MESSAGE}`
        );
        continue;
      }

      if (entry.email && sponsor.contact_email && entry.email.trim().toLowerCase() === sponsor.contact_email.trim().toLowerCase()) {
        errors.push(
          `ลำดับที่ ${i + 1}: ไม่สามารถใช้อีเมลเดียวกับตัวแทนบริษัทสปอนเซอร์ในการลงทะเบียนได้ กรุณาระบุอีเมลของผู้เข้าร่วม`
        );
        continue;
      }

      // สุ่มรหัส Ticket Code ที่ไม่ซ้ำ
      const randomSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
      const ticketCode = `TSRM-${meetingId.substring(0, 4).toUpperCase()}-SP${randomSuffix}`;

      // บันทึกลง meeting_attendances (อัปเดตรายการเดิมถ้ามี หรือสร้างรายการใหม่)
      let attendance: any = null;
      const existingAttendanceRecord = await (prisma as any).meeting_attendances.findFirst({
        where: {
          meeting_id: meetingId,
          member_no: dbMember.member_no,
        },
      });

      if (existingAttendanceRecord) {
        attendance = await (prisma as any).meeting_attendances.update({
          where: { attendance_id: existingAttendanceRecord.attendance_id },
          data: {
            attendee_name: dbMember.fullNameTh || entry.fullName,
            attendee_email: dbMember.email || entry.email,
            attendee_phone: dbMember.mobile || entry.phone || null,
            workplace: dbMember.workplace || entry.workplace || null,
            attendance_status: 'Registered',
            sponsor_id: sponsor.id,
            sponsor_company_name: sponsor.name,
            coupon_code: effectiveCouponCode,
          },
        });
      } else {
        attendance = await (prisma as any).meeting_attendances.create({
          data: {
            meeting_id: meetingId,
            member_no: dbMember.member_no,
            attendee_name: dbMember.fullNameTh || entry.fullName,
            attendee_email: dbMember.email || entry.email,
            attendee_phone: dbMember.mobile || entry.phone || null,
            workplace: dbMember.workplace || entry.workplace || null,
            attendance_status: 'Registered',
            sponsor_id: sponsor.id,
            sponsor_company_name: sponsor.name,
            coupon_code: effectiveCouponCode,
          },
        });
      }

      // ลบรายการบุคคลทั่วไปที่ตกค้างออกหากเป็นสมาชิก
      const effectiveAttendeeEmail = (dbMember.email || entry.email || '').trim().toLowerCase();
      if (effectiveAttendeeEmail) {
        await (prisma as any).meeting_attendances.deleteMany({
          where: {
            meeting_id: meetingId,
            member_no: null,
            attendee_email: { equals: effectiveAttendeeEmail, mode: 'insensitive' },
          },
        }).catch(() => {});
      }

      // บันทึกลง sponsor_group_members
      await (prisma as any).sponsor_group_members.create({
        data: {
          sponsor_id: sponsor.id,
          meeting_id: meetingId,
          member_no: dbMember.member_no,
          attendee_name: dbMember.fullNameTh || entry.fullName,
          attendee_email: dbMember.email || entry.email,
          attendee_phone: dbMember.mobile || entry.phone || null,
          workplace: dbMember.workplace || entry.workplace || null,
          ticket_code: ticketCode,
          attendance_id: attendance.attendance_id,
          coupon_code: effectiveCouponCode,
          discount_amount: meeting.base_price || 0,
          net_price: 0,
          submitted_by_email: submittedByEmail || sponsor.contact_email,
          status: 'confirmed',
        },
      });

      // บันทึกประวัติการใช้คูปองลง coupon_usages เพื่อติดตามรายชื่อผู้ใช้สิทธิ์แยกตามรหัสคูปอง
      if (couponRecord) {
        try {
          await (prisma as any).coupon_usages.create({
            data: {
              coupon_id: couponRecord.id,
              meeting_id: meetingId,
              member_no: dbMember.member_no,
              attendee_name: dbMember.fullNameTh || entry.fullName,
              attendee_email: dbMember.email || entry.email,
              attendee_phone: dbMember.mobile || entry.phone || null,
              workplace: dbMember.workplace || entry.workplace || sponsor.name || null,
              discount_applied: meeting.base_price || 0,
              final_amount: 0,
              ticket_code: ticketCode,
              slip_id: `GRP-${sponsor.name}`,
              used_at: new Date(),
            },
          });
        } catch (usageErr) {
          console.error('[SubmitGroupRegistration] Failed to create coupon_usages:', usageErr);
        }
      }

      // ตำแหน่งและเลข ว. ที่กรอกบันทึกลงทะเบียนสมาชิก (เติมเฉพาะช่องที่ทะเบียนยังว่าง)
      // เพราะรายการบริษัทไม่มีช่องเก็บข้อมูลเหล่านี้ และครั้งถัดไปฟอร์มจะดึงจากทะเบียนมาแสดงแบบแก้ไขไม่ได้
      if ((!memberHasPosition && selectedPosition) || entry.scientistNo) {
        await fillBlankMemberFieldsFromRegistration(prisma, {
          memberNo: dbMember.member_no,
          positionCode: entry.position,
          position: entry.positionOther || entry.position,
          scientistNo: entry.scientistNo,
        }).catch((fillErr) => console.error('[SubmitGroupRegistration] Failed to save member position:', fillErr));
      }

      // อัปเดต Member ให้ระบุว่าได้รับการสนับสนุนโดยบริษัท
      await (prisma as any).member.update({
        where: { member_no: dbMember.member_no },
        data: {
          sponsor_id: sponsor.id,
          sponsored_by_company: sponsor.name,
        },
      });

      // จัดการ format วันที่ของงานประชุมอย่างปลอดภัย
      let meetingDateStr: string | undefined = undefined;
      if (meeting) {
        if (meeting.start_date && meeting.end_date) {
          const start = new Date(meeting.start_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
          const end = new Date(meeting.end_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
          meetingDateStr = start === end ? start : `${start} - ${end}`;
        } else if (meeting.meeting_date) {
          meetingDateStr = new Date(meeting.meeting_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });
        }
      }

      // ส่งอีเมลแจ้งผลการลงทะเบียนให้สมาชิกแต่ละท่าน (ถ้ามีอีเมล)
      const recipientEmail = (dbMember.email || entry.email)?.trim();
      const recipientName = dbMember.fullNameTh || entry.fullName || 'ผู้เข้าร่วมประชุม';
      const attendeeWorkplace = dbMember.workplace || entry.workplace || sponsor.name || undefined;

      if (recipientEmail && recipientEmail.includes('@')) {
        try {
          console.log(`📧 [SPONSOR PORTAL] Sending sponsored registration email to attendee: ${recipientEmail} (${recipientName})`);
          await sendAttendeeSponsoredRegistrationEmail({
            to: recipientEmail,
            recipientName,
            recipientEmail,
            memberNo: dbMember.member_no,
            workplace: attendeeWorkplace,
            companyName: sponsor.name,
            meetingName: meeting.meeting_name,
            meetingDate: meetingDateStr,
            ticketCode,
            items: [{
              name: meeting.meeting_name,
              format: 'onsite',
            }],
            format: 'onsite',
          });
        } catch (mailErr) {
          console.error(`Failed to send sponsored registration email to ${recipientEmail}:`, mailErr);
        }
      } else {
        console.warn(`⚠️ [SPONSOR PORTAL] Skipping email for member ${dbMember.member_no}: No email found.`);
      }

      results.push({
        memberNo: dbMember.member_no,
        fullName: dbMember.fullNameTh,
        email: recipientEmail,
        ticketCode,
      });
    }

    if (results.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: 'ไม่สามารถลงทะเบียนได้เนื่องจากพบข้อผิดพลาดในรายชื่อทั้งหมด',
          errors,
        },
        { status: 400 }
      );
    }

    // ส่งอีเมลสรุปยืนยันการลงทะเบียนให้ตัวแทนบริษัทผู้ส่ง
    const coordinatorEmail = sponsor.contact_email?.trim() || cleanEmail;
    if (coordinatorEmail && results.length > 0) {
      try {
        let meetingDateStr: string | undefined = undefined;
        if (meeting) {
          if (meeting.start_date && meeting.end_date) {
            const start = new Date(meeting.start_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
            const end = new Date(meeting.end_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
            meetingDateStr = start === end ? start : `${start} - ${end}`;
          } else if (meeting.meeting_date) {
            meetingDateStr = new Date(meeting.meeting_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });
          }
        }

        console.log(`📧 [SPONSOR PORTAL] Sending group registration summary email to sponsor coordinator: ${coordinatorEmail}`);
        await sendRegistrationApprovedEmail({
          to: coordinatorEmail,
          recipientName: sponsor.contact_name || sponsor.name || 'ตัวแทนบริษัท',
          meetingName: meeting.meeting_name,
          meetingDate: meetingDateStr,
          ticketCode: `GRP-${sponsor.name}`,
          amountPaid: 0,
          isMember: true,
          sponsorCompanyName: sponsor.name,
          isFreeRegistration: true,
          selectedActivities: {
            isGroup: true,
            companyName: sponsor.name,
            attendees: results,
          },
        });
      } catch (coordMailErr) {
        console.error('Failed to send sponsor coordinator summary email:', coordMailErr);
      }
    }

    // 6. คืนที่นั่งและสิทธิ์คูปองของรายชื่อที่ไม่ผ่าน (จองไว้ก่อนบันทึกแล้ว)
    await releaseUnused();
    releaseUnused = null;

    // 7. ปิดรหัสคูปองที่ใช้แล้ว
    if (couponRecord) {
      // คูปองบริษัทใช้ได้ 1 ครั้ง: ปิดรหัสที่ใช้แล้วและออกรหัสใหม่สำหรับสิทธิ์คงเหลือ
      if (results.length > 0) {
        try {
          await retireUsedSponsorCoupon(couponRecord.code);
        } catch (rotateErr) {
          console.error('[SubmitGroupRegistration] Failed to rotate sponsor coupon:', rotateErr);
        }
      }
    }

    return NextResponse.json({
      success: true,
      message: `ลงทะเบียนสำเร็จเรียบร้อยแล้ว จำนวน ${results.length} ท่าน`,
      results,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (error: any) {
    console.error('[SubmitGroupRegistration] Error:', error);
    return NextResponse.json(
      { success: false, message: 'เกิดข้อผิดพลาดในการลงทะเบียนกลุ่ม กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  } finally {
    if (releaseUnused) {
      await releaseUnused().catch((err) => console.error('[SubmitGroupRegistration] Failed to release reserved seats:', err));
    }
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'group_registration', action: 'create' });
