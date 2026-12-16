import { NextRequest, NextResponse } from 'next/server';
import { receiptRequestError, sanitizeReceiptRequest } from '@/lib/receiptRequest';
import { getSystemSettings } from '@/lib/services/settingsService';
import { cleanNameFields } from '@/lib/personName';
import prisma from '@/lib/prisma';
import { publicApplicant } from '@/lib/services/resubmitGuard';
import { isAcceptableSubmittedSlip, SLIP_URL_INVALID_MESSAGE } from '@/lib/slipUrl';
import { isPersonalEmail, personalEmailRequiredMessage } from '@/lib/validators/emailPolicy';
import { CreateMemberInput } from '@/types/member';
import { missingFieldsMessage, missingMemberProfileFields, profileFieldsFromCreateInput } from '@/lib/validators/memberProfileRequired';
import { generateUniqueTicketCode, newSlipId } from '@/lib/services/ticketCodeService';
import {
  claimMembershipRequest,
  hasPendingMembershipRequest,
  PendingMembershipRequestError,
  pendingMembershipRequestMessage,
} from '@/lib/services/pendingMembershipRequestService';
import { resolveSponsorAccess, SPONSOR_SESSION_EXPIRED_MESSAGE } from '@/lib/security/sponsorAccess';
import {
  checkMemberRenewal,
  renewalBlockedCode,
  renewalBlockedMessage,
} from '@/lib/services/membershipRenewalService';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export async function POST(request: NextRequest) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(request);
  if (closed) return closed;

  try {
    // ธนาคารรับเงินของสมาคมจากหน้าตั้งค่า (ใช้เมื่อหน้าเว็บไม่ได้ส่งชื่อธนาคารมา)
    const systemSettings = await getSystemSettings();
    const defaultBankName = systemSettings.bank_name;
    // ยอดค่าสมัครคิดจากค่าที่ตั้งในหน้าตั้งค่าระบบเสมอ ไม่เชื่อยอดที่หน้าเว็บส่งมา (ค่าสมัครอาจเปลี่ยนในอนาคต)
    const membershipFee = systemSettings.annual_membership_fee;
    const body = cleanNameFields(await request.json());
    const {
      isGroup,
      companyName: rawCompanyName,
      groupContact: rawGroupContact,
      applicants: rawApplicants,
      memberPayload: rawMemberPayload,
      bank,
      transferDate,
      transferTime,
      refNo,
      slipUrl,
      isPayLater: isPayLaterInput,
    } = body;

    // คำขอใบเสร็จรับเงิน (กฎเดียวกับการลงทะเบียนงานประชุม ดู lib/receiptRequest.ts)
    const receiptRequest = sanitizeReceiptRequest(body.receiptRequest);
    const receiptError = receiptRequest ? receiptRequestError(receiptRequest, 'th', { isGroup: Boolean(isGroup) }) : null;
    if (receiptError) {
      return NextResponse.json({ success: false, error: receiptError, code: 'RECEIPT_REQUEST_INVALID' }, { status: 400 });
    }

    // ประเภท สถานะ และเลขสมาชิก ระบบเป็นผู้กำหนด ไม่รับจากหน้าสมัคร
    const applicants = Array.isArray(rawApplicants) ? rawApplicants.map(publicApplicant) : rawApplicants;
    const memberPayload: any = rawMemberPayload ? publicApplicant(rawMemberPayload) : rawMemberPayload;

    const isPayLater = Boolean(isPayLaterInput || body.isPayLater);
    if (!slipUrl && !isPayLater) {
      return NextResponse.json(
        { success: false, error: 'กรุณาแนบรูปภาพสลิปหลักฐานการโอนเงิน (ยกเว้นกรณีเลือกชำระเงินภายหลัง)' },
        { status: 400 }
      );
    }

    if (!isAcceptableSubmittedSlip(slipUrl, { isPayLater })) {
      return NextResponse.json({ success: false, error: SLIP_URL_INVALID_MESSAGE, code: 'SLIP_URL_INVALID' }, { status: 400 });
    }

    // การสมัครสมาชิกสมาคม (Membership Application) เป็นของสมาคมโดยตรง ไม่ได้ผูกกับรอบการประชุมใดๆ
    // การดึง meeting_id มาใช้เพื่อตอบสนอง Foreign Key constraint ของตาราง payment_slips ในฐานข้อมูลเท่านั้น
    let meetingId: string | null = null;
    const refMeeting = await prisma.meetings.findFirst({
      orderBy: { meeting_date: 'desc' },
      select: { meeting_id: true },
    });

    if (refMeeting) {
      meetingId = refMeeting.meeting_id;
    } else {
      const anyMeeting = await prisma.meetings.findFirst({
        select: { meeting_id: true },
      });
      meetingId = anyMeeting?.meeting_id || null;
    }

    if (!meetingId) {
      return NextResponse.json(
        { success: false, error: 'ระบบยังไม่พร้อมรับข้อมูล กรุณาติดต่อเจ้าหน้าที่สมาคม' },
        { status: 500 }
      );
    }
    // Type narrowed: meetingId is string from here
    const safeMeetingId: string = meetingId;

    // Handle Corporate / Group Membership Application
    if (isGroup) {
      if (!Array.isArray(applicants) || applicants.length === 0) {
        return NextResponse.json(
          { success: false, error: 'กรุณาระบุรายชื่อผู้สมัครสมาชิกอย่างน้อย 1 ท่าน' },
          { status: 400 }
        );
      }

      // กฎข้อ 10: สมัครแบบกลุ่มได้เฉพาะตัวแทนบริษัทที่ยืนยันรหัสผ่านชั่วคราวแล้ว ชื่อและอีเมลบริษัทใช้จากทะเบียน (แอดมินทำแทนได้)
      const access = resolveSponsorAccess(request, body.sponsorId);
      const sponsor =
        access.ok && body.sponsorId
          ? await prisma.sponsors.findFirst({
              where: { id: String(body.sponsorId), is_active: true },
              select: { id: true, name: true, contact_email: true, contact_name: true },
            })
          : null;
      if (!access.ok || (!access.isAdmin && !sponsor)) {
        return NextResponse.json({ success: false, error: SPONSOR_SESSION_EXPIRED_MESSAGE, code: 'SPONSOR_SESSION_EXPIRED' }, { status: 401 });
      }
      const companyName: string = sponsor?.name || rawCompanyName;
      const groupContact = sponsor
        ? { ...(rawGroupContact || {}), sponsorId: sponsor.id, coordinatorEmail: sponsor.contact_email, coordinatorName: sponsor.contact_name || sponsor.name }
        : rawGroupContact;

      // Check duplicates and sponsor company email conflict for each applicant
      const renewedInGroup = new Set<string>();
      const emailsInGroup = new Set<string>();
      for (let i = 0; i < applicants.length; i++) {
        const app = applicants[i];
        // ทุกช่องต้องมีข้อมูล (เลข ว.บังคับเฉพาะตำแหน่ง 1 และ 2)
        const missing = missingMemberProfileFields(profileFieldsFromCreateInput(app || {}));
        if (missing.length > 0) {
          return NextResponse.json(
            {
              success: false,
              applicantIndex: i,
              error: `ผู้สมัครลำดับที่ ${i + 1} (${app?.full_name_th || 'ผู้สมัคร'}): ${missingFieldsMessage(missing)}`,
              code: 'REQUIRED_FIELDS_MISSING',
            },
            { status: 400 }
          );
        }
        const appEmail = app.email?.trim()?.toLowerCase();
        if (appEmail && emailsInGroup.has(appEmail)) {
          return NextResponse.json(
            {
              success: false,
              applicantIndex: i,
              error: `ผู้สมัครลำดับที่ ${i + 1} (${app.full_name_th || 'ผู้สมัคร'}): อีเมลซ้ำกับผู้สมัครท่านอื่นในรายการนี้`,
              code: 'DUPLICATE_APPLICANT_IN_GROUP',
            },
            { status: 400 }
          );
        }
        if (appEmail) {
          emailsInGroup.add(appEmail);
          // 0. ห้ามใช้อีเมลองค์กร อนุญาตเฉพาะอีเมลส่วนตัว
          if (!isPersonalEmail(appEmail)) {
            return NextResponse.json(
              {
                success: false,
                applicantIndex: i,
                error: `ผู้สมัครลำดับที่ ${i + 1} (${app.full_name_th || 'ผู้สมัคร'}): ${personalEmailRequiredMessage('th')}`,
                code: 'PERSONAL_EMAIL_REQUIRED',
              },
              { status: 400 }
            );
          }

          // 0.1 มีคำขอสมัครสมาชิกรอตรวจสลิปอยู่แล้ว (กฎเดียวกับรายบุคคล)
          if (await hasPendingMembershipRequest(appEmail)) {
            return NextResponse.json(
              {
                success: false,
                applicantIndex: i,
                error: `ผู้สมัครลำดับที่ ${i + 1} (${app.full_name_th || 'ผู้สมัคร'}): ${pendingMembershipRequestMessage(appEmail)}`,
                code: 'PENDING_REGISTRATION_EXISTS',
              },
              { status: 400 }
            );
          }

          // 1. Check if applicant email matches coordinator/sponsor email submitted
          const coordEmail = groupContact?.coordinatorEmail?.trim()?.toLowerCase();
          if (coordEmail && appEmail === coordEmail) {
            return NextResponse.json(
              {
                success: false,
                applicantIndex: i,
                error: `ผู้สมัครลำดับที่ ${i + 1} (${app.full_name_th || 'ผู้สมัคร'}): ไม่สามารถใช้อีเมลเดียวกับบริษัท/ผู้ประสานงานในการสมัครสมาชิกได้ กรุณาระบุอีเมลส่วนตัวของผู้สมัคร`,
                code: 'SPONSOR_EMAIL_NOT_ALLOWED',
              },
              { status: 400 }
            );
          }

          // 2. Check if applicant email matches any registered sponsor company in database
          const sponsorMatch = await (prisma as any).sponsors.findFirst({
            where: { contact_email: { equals: appEmail, mode: 'insensitive' } },
            select: { name: true },
          });
          if (sponsorMatch) {
            return NextResponse.json(
              {
                success: false,
                applicantIndex: i,
                error: `ผู้สมัครลำดับที่ ${i + 1} (${app.full_name_th || 'ผู้สมัคร'}): ไม่สามารถใช้อีเมลนี้ได้ เนื่องจากเป็นอีเมลของบริษัท (${sponsorMatch.name}) กรุณาระบุอีเมลส่วนตัวของผู้สมัคร`,
                code: 'SPONSOR_EMAIL_NOT_ALLOWED',
              },
              { status: 400 }
            );
          }
        }

        // 3. ตรวจว่ามีบัญชีสมาชิกอยู่แล้วหรือไม่ (อีเมล + ชื่อ) บัญชีสถานะไม่ปกติ -> นับเป็นการต่ออายุ ใช้รหัสสมาชิกเดิม
        const renewal = await checkMemberRenewal({
          email: appEmail,
          fullNameTh: app.full_name_th,
          fullNameEn: app.full_name_en,
        });
        if (renewal.kind === 'blocked') {
          return NextResponse.json(
            {
              success: false,
              applicantIndex: i,
              error: `ผู้สมัครลำดับที่ ${i + 1} (${app.full_name_th || 'ผู้สมัคร'}): ${renewalBlockedMessage(renewal, appEmail)}`,
              code: renewalBlockedCode(renewal),
            },
            { status: 400 }
          );
        }
        if (renewal.kind === 'renewal') {
          // คนเดียวกันใส่ซ้ำในใบสมัครกลุ่มเดียว -> จะถูกเก็บค่าสมัครซ้ำ
          if (renewedInGroup.has(renewal.memberNo)) {
            return NextResponse.json(
              {
                success: false,
                applicantIndex: i,
                error: `ผู้สมัครลำดับที่ ${i + 1} (${app.full_name_th || 'ผู้สมัคร'}): มีชื่อซ้ำกับผู้สมัครท่านอื่นในรายการนี้`,
                code: 'DUPLICATE_APPLICANT_IN_GROUP',
              },
              { status: 400 }
            );
          }
          renewedInGroup.add(renewal.memberNo);
          applicants[i] = { ...app, renewMemberNo: renewal.memberNo };
        } else if (app.renewMemberNo) {
          const { renewMemberNo: _ignored, ...rest } = app;
          applicants[i] = rest;
        }
      }

      const ticketCode = await generateUniqueTicketCode('MEMGRP');
      const slipId = newSlipId('SLIP-MEMGRP');

      const groupPayload = {
        isGroup: true,
        type: 'membership_group_registration',
        companyName: companyName || 'Corporate Group',
        groupContact: groupContact || null,
        applicants: applicants,
        ...(receiptRequest ? { receiptRequest } : {}),
        submittedAt: new Date().toISOString(),
        amount: membershipFee * applicants.length,
      };

      let effectiveCompanyEmail = groupContact?.coordinatorEmail?.trim() || null;
      if (!effectiveCompanyEmail && companyName) {
        try {
          const spRec = await prisma.sponsors.findFirst({
            where: { name: { equals: companyName.trim(), mode: 'insensitive' } },
            select: { contact_email: true },
          });
          if (spRec?.contact_email) {
            effectiveCompanyEmail = spRec.contact_email.trim();
          }
        } catch {}
      }

      const slip = await prisma.$transaction(async (tx) => {
        await claimMembershipRequest(tx, [...emailsInGroup]);
        return tx.payment_slips.create({
          data: {
            slip_id: slipId,
            meeting_id: safeMeetingId,
            member_no: null,
            guest_name: `${companyName || 'Corporate Group'} (${applicants.length} ท่าน)`,
            guest_email: effectiveCompanyEmail || groupContact?.coordinatorEmail || null,
            guest_phone: groupContact?.coordinatorPhone || null,
            guest_workplace: companyName || null,
            is_member: false,
            ticket_code: ticketCode,
            amount: membershipFee * applicants.length,
            bank: isPayLater ? 'ชำระเงินภายหลัง' : (bank || defaultBankName),
            transfer_date: transferDate || null,
            transfer_time: transferTime || null,
            ref_no: refNo || null,
            slip_url: isPayLater ? 'PAY_LATER' : (slipUrl || 'GROUP_MEMBERSHIP'),
            status: 'pending',
            selected_activities: groupPayload as any,
          },
        });
      });

      return NextResponse.json({
        success: true,
        data: {
          slipId: slip.slip_id,
          ticketCode,
          status: 'pending',
          isGroup: true,
          applicantCount: applicants.length,
          message: 'ส่งใบสมัครสมาชิกแบบกลุ่มและหลักฐานการชำระเงินเรียบร้อยแล้ว กรุณารอเจ้าหน้าที่ตรวจสอบและอนุมัติ',
        },
      }, { status: 201 });
    }

    // Individual Membership Application
    if (!memberPayload || !memberPayload.full_name_th || !memberPayload.full_name_th.trim()) {
      return NextResponse.json(
        { success: false, error: 'กรุณากรอกชื่อ-นามสกุล (ภาษาไทย)' },
        { status: 400 }
      );
    }

    // ทุกช่องต้องมีข้อมูล (เลข ว.บังคับเฉพาะตำแหน่ง 1 และ 2)
    const missingIndividual = missingMemberProfileFields(profileFieldsFromCreateInput(memberPayload));
    if (missingIndividual.length > 0) {
      return NextResponse.json(
        { success: false, error: missingFieldsMessage(missingIndividual), code: 'REQUIRED_FIELDS_MISSING' },
        { status: 400 }
      );
    }

    const email = memberPayload.email?.trim()?.toLowerCase();

    // 1. ตรวจสอบว่าเป็นอีเมลส่วนตัว และไม่ใช่อีเมลเดียวกับบริษัทสปอนเซอร์
    if (email) {
      if (!isPersonalEmail(email)) {
        return NextResponse.json(
          { success: false, error: personalEmailRequiredMessage('th'), code: 'PERSONAL_EMAIL_REQUIRED' },
          { status: 400 }
        );
      }

      const sponsorMatch = await (prisma as any).sponsors.findFirst({
        where: { contact_email: { equals: email, mode: 'insensitive' } },
        select: { name: true },
      });

      if (sponsorMatch) {
        return NextResponse.json(
          {
            success: false,
            error: `ไม่สามารถใช้อีเมลนี้ในการสมัครสมาชิกได้ เนื่องจากเป็นอีเมลของบริษัท (${sponsorMatch.name}) กรุณาระบุอีเมลส่วนตัวของผู้สมัคร`,
            code: 'SPONSOR_EMAIL_NOT_ALLOWED',
          },
          { status: 400 }
        );
      }

      // 2. ตรวจสอบว่ามีคำขอสมัครสมาชิกรออนุมัติที่มีอีเมลเดียวกันหรือไม่ (รวมรายชื่อในใบสมัครกลุ่ม)
      if (await hasPendingMembershipRequest(email)) {
        return NextResponse.json(
          {
            success: false,
            error: pendingMembershipRequestMessage(email),
            code: 'PENDING_REGISTRATION_EXISTS',
          },
          { status: 400 }
        );
      }
    }

    // 3. ตรวจว่ามีบัญชีสมาชิกอยู่แล้วหรือไม่ (อีเมล + ชื่อ)
    //    บัญชีสถานะไม่ปกติ -> นับเป็นการต่ออายุ ใช้รหัสสมาชิกเดิม และปรับเป็นปกติเมื่ออนุมัติสลิป
    const renewal = await checkMemberRenewal({
      email,
      fullNameTh: memberPayload.full_name_th,
      fullNameEn: memberPayload.full_name_en,
    });
    if (renewal.kind === 'blocked') {
      return NextResponse.json(
        { success: false, error: renewalBlockedMessage(renewal, email), code: renewalBlockedCode(renewal) },
        { status: 400 }
      );
    }
    const renewMemberNo = renewal.kind === 'renewal' ? renewal.memberNo : null;

    // 4. Generate Slip ID และ Ticket Code สำหรับอ้างอิง
    const ticketCode = await generateUniqueTicketCode('MEM');
    const slipId = newSlipId('SLIP-MEM');

    // 5. บันทึกลงตาราง payment_slips (status = pending, member_no = null)
    const activitiesPayload = {
      type: 'membership_registration',
      memberPayload: memberPayload as CreateMemberInput,
      ...(renewMemberNo ? { renewMemberNo } : {}),
      ...(receiptRequest ? { receiptRequest } : {}),
      submittedAt: new Date().toISOString(),
      amount: membershipFee,
    };

    const slip = await prisma.$transaction(async (tx) => {
      await claimMembershipRequest(tx, [email]);
      return tx.payment_slips.create({
        data: {
          slip_id: slipId,
          meeting_id: safeMeetingId,
          member_no: null,
          guest_name: memberPayload.full_name_th.trim(),
          guest_email: email || null,
          guest_phone: memberPayload.mobile?.trim() || null,
          guest_workplace: memberPayload.workplace?.trim() || null,
          is_member: false,
          ticket_code: ticketCode,
          amount: membershipFee,
          bank: isPayLater ? 'ชำระเงินภายหลัง' : (bank || defaultBankName),
          transfer_date: transferDate || null,
          transfer_time: transferTime || null,
          ref_no: refNo || null,
          slip_url: isPayLater ? 'PAY_LATER' : slipUrl,
          status: 'pending',
          selected_activities: activitiesPayload as any,
        },
      });
    });

    return NextResponse.json({
      success: true,
      data: {
        slipId: slip.slip_id,
        ticketCode,
        status: 'pending',
        message: 'ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว กรุณารอเจ้าหน้าที่ตรวจสอบและอนุมัติ',
      },
    }, { status: 201 });
  } catch (error: any) {
    if (error instanceof PendingMembershipRequestError) {
      return NextResponse.json({ success: false, error: error.message, code: 'PENDING_REGISTRATION_EXISTS' }, { status: 400 });
    }
    console.error('API /api/members/register-slip POST error:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'เกิดข้อผิดพลาดในการส่งใบสมัครสมาชิก กรุณาลองใหม่อีกครั้ง',
      },
      { status: 500 }
    );
  }
}

