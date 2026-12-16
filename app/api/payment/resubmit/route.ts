import { NextRequest, NextResponse } from 'next/server';
import { cleanNameFields } from '@/lib/personName';
import prisma from '@/lib/prisma';
import { assertSeatsForReactivatedSlip, SeatUnavailableError } from '@/lib/services/activitySeatService';
import { isGroupConferenceTicket, isGroupMembershipTicket } from '@/lib/slipKind';
import { scientistLicenseOf } from '@/lib/memberPosition';
import { normalizeMemberNo } from '@/lib/memberRules';
import { fillBlankMemberFieldsFromRegistration } from '@/lib/services/memberRegistrationFillService';
import { slipTransferView } from '@/lib/slipTransfer';
import { isUploadedSlipUrl } from '@/lib/services/boothSlipService';
import { memberNoWhere } from '@/lib/memberRules';
import { collectOtherActiveRegistrants } from '@/lib/services/registrationAddOnService';
import { mergeGroupResubmit, publicApplicant, ResubmitScopeError, resubmitTouchesAttendance, storedBillKind } from '@/lib/services/resubmitGuard';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

// GET: Retrieve slip & rejection details by token with full registration details
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get('token');

    if (!token) {
      return NextResponse.json(
        { success: false, error: 'Token is required' },
        { status: 400 }
      );
    }

    const slip = await (prisma as any).payment_slips.findUnique({
      where: { resubmit_token: token },
      include: {
        members: {
          select: {
            member_no: true,
            fullNameTh: true,
            fullNameEn: true,
            email: true,
            mobile: true,
            workplace: true,
            work_start_date: true,
            position: true,
            address: true,
            job_category: true,
            scientist_license_no: true,
            referees: true,
            photo_url: true,
            degree_cert_doc: true,
            work_cert_doc: true,
            fellow_proof_doc: true,
            medical_proof_doc: true,
            member_educations: {
              select: {
                edu_id: true,
                degree: true,
                institution: true,
                graduation_year: true,
              },
            },
          },
        },
        meetings: {
          select: {
            meeting_name: true,
            meeting_date: true,
            location: true,
          },
        },
      },
    });

    if (!slip) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบรายการ หรือลิงก์หมดอายุแล้ว' },
        { status: 404 }
      );
    }

    let memberPayload: any = null;
    let groupPayload: any = null;
    let actObj: any = null;
    let isMembershipRegistration = false;
    let isGroup = false;
    let rejectType: 'info' | 'slip' = 'info';

    if (slip.selected_activities) {
      actObj = slip.selected_activities;
      if (typeof actObj === 'string') {
        try { actObj = JSON.parse(actObj); } catch { }
      }
      if (actObj && typeof actObj === 'object') {
        if (actObj.rejectType) {
          rejectType = actObj.rejectType;
        }
        if (
          actObj.type === 'membership_group_registration' ||
          (actObj.isGroup === true && Array.isArray(actObj.applicants) && actObj.applicants.length > 0) ||
          isGroupMembershipTicket(slip.ticket_code)
        ) {
          isGroup = true;
          isMembershipRegistration = true;
          groupPayload = actObj.groupPayload || actObj;
        } else if (
          actObj.type === 'conference_group_registration' ||
          (actObj.isGroup === true && Array.isArray(actObj.attendees) && actObj.attendees.length > 0) ||
          isGroupConferenceTicket(slip.ticket_code) ||
          isGroupConferenceTicket(slip.ticket_code) ||
          (Array.isArray(actObj.attendees) && actObj.attendees.length > 0 && (actObj.isGroup || actObj.companyName))
        ) {
          isGroup = true;
          isMembershipRegistration = false;
          groupPayload = actObj.groupPayload || actObj;
        } else if (actObj.type === 'membership_registration' || actObj.memberPayload) {
          isMembershipRegistration = true;
          memberPayload = actObj.memberPayload;
        }
      }
    }

    // Fallback if not stored in selected_activities:
    if (!rejectType || (rejectType !== 'info' && rejectType !== 'slip')) {
      const reason = slip.rejection_reason || '';
      rejectType = reason.includes('ข้อมูล') && !reason.includes('สลิป') ? 'info' : 'slip';
    }

    if (!groupPayload && (slip.ticket_code?.startsWith('MEM-') || slip.meeting_id === 'membership')) {
      isMembershipRegistration = true;
    }
    if (isGroupMembershipTicket(slip.ticket_code)) {
      isGroup = true;
      isMembershipRegistration = true;
      if (!groupPayload && actObj) {
        groupPayload = actObj.groupPayload || actObj;
      }
    } else if (isGroupConferenceTicket(slip.ticket_code)) {
      isGroup = true;
      isMembershipRegistration = false;
      if (!groupPayload && actObj) {
        groupPayload = actObj.groupPayload || actObj;
      }
    }

    const isCorporate = Boolean(
      (isGroup && groupPayload) ||
      isGroupMembershipTicket(slip.ticket_code) ||
      isGroupConferenceTicket(slip.ticket_code) ||
      isGroupConferenceTicket(slip.ticket_code) ||
      (groupPayload?.isGroup === true && (
        (Array.isArray(groupPayload?.attendees) && groupPayload.attendees.length > 0) ||
        (Array.isArray(groupPayload?.applicants) && groupPayload.applicants.length > 0)
      )) ||
      Boolean(slip.guest_name?.includes('ท่าน') && (isGroupConferenceTicket(slip.ticket_code) || isGroupMembershipTicket(slip.ticket_code)))
    );

    let companyName = '';
    if (isCorporate) {
      companyName = groupPayload?.companyName || slip.guest_workplace || (slip.guest_name ? slip.guest_name.replace(/\s*\(\d+\s*ท่าน\)/, '') : '');
    }

    // Try finding matched member if guest email exists and slip.members is null
    let matchedMember = slip.members;
    if (!matchedMember && (slip.guest_email || slip.member_no)) {
      try {
        matchedMember = await prisma.member.findFirst({
          where: {
            OR: [
              ...(slip.member_no ? [{ member_no: slip.member_no }] : []),
              ...(slip.guest_email ? [{ email: { equals: slip.guest_email.trim(), mode: 'insensitive' as const } }] : []),
            ],
          },
          select: {
            member_no: true,
            fullNameTh: true,
            fullNameEn: true,
            email: true,
            mobile: true,
            workplace: true,
            work_start_date: true,
            position: true,
            address: true,
            job_category: true,
            scientist_license_no: true,
            referees: true,
            photo_url: true,
            degree_cert_doc: true,
            work_cert_doc: true,
            fellow_proof_doc: true,
            medical_proof_doc: true,
            member_educations: {
              select: {
                edu_id: true,
                degree: true,
                institution: true,
                graduation_year: true,
              },
            },
          },
        });
      } catch { }
    }

    const attendeesList = groupPayload?.attendees || groupPayload?.applicants || actObj?.attendees || [];
    const attendeeEmails = new Set<string>();
    if (Array.isArray(attendeesList)) {
      for (const a of attendeesList) {
        const em = (a.email || a.attendee_email)?.trim()?.toLowerCase();
        if (em) attendeeEmails.add(em);
      }
    }
    if (slip.members?.email) {
      attendeeEmails.add(slip.members.email.trim().toLowerCase());
    }

    let coordinatorName = groupPayload?.groupContact?.coordinatorName || '';
    let coordinatorEmail = groupPayload?.groupContact?.coordinatorEmail || '';
    let coordinatorPhone = groupPayload?.groupContact?.coordinatorPhone || '';

    if (coordinatorEmail && attendeeEmails.has(coordinatorEmail.trim().toLowerCase())) {
      coordinatorEmail = '';
    }

    if (!coordinatorEmail && slip.guest_email && !attendeeEmails.has(slip.guest_email.trim().toLowerCase())) {
      coordinatorEmail = slip.guest_email.trim();
    }

    if (isCorporate && !coordinatorEmail && companyName) {
      try {
        const sp = await (prisma as any).sponsors.findFirst({
          where: { name: { equals: companyName.trim(), mode: 'insensitive' } },
          select: { contact_email: true, contact_name: true },
        });
        if (sp?.contact_email && !attendeeEmails.has(sp.contact_email.trim().toLowerCase())) {
          coordinatorEmail = sp.contact_email.trim();
          coordinatorName = coordinatorName || sp.contact_name || companyName;
        }
      } catch { }
    }

    const nameTh = isCorporate
      ? companyName || slip.guest_name || ''
      : (slip.is_member
        ? slip.members?.fullNameTh || matchedMember?.fullNameTh || actObj?.nameTh || actObj?.fullNameTh || actObj?.attendees?.[0]?.nameTh || actObj?.attendees?.[0]?.fullNameTh || ''
        : (slip.guest_name && !slip.guest_name.includes('ท่าน') ? slip.guest_name : '') || actObj?.nameTh || actObj?.fullNameTh || actObj?.attendees?.[0]?.nameTh || actObj?.attendees?.[0]?.fullNameTh || memberPayload?.full_name_th || matchedMember?.fullNameTh || slip.guest_name || '');

    const nameEn = isCorporate
      ? ''
      : (slip.is_member
        ? slip.members?.fullNameEn || matchedMember?.fullNameEn || actObj?.nameEn || actObj?.fullNameEn || actObj?.attendees?.[0]?.nameEn || actObj?.attendees?.[0]?.fullNameEn || ''
        : actObj?.nameEn || actObj?.fullNameEn || actObj?.attendees?.[0]?.nameEn || actObj?.attendees?.[0]?.fullNameEn || groupPayload?.attendees?.[0]?.nameEn || memberPayload?.full_name_en || matchedMember?.fullNameEn || '');

    const email = isCorporate
      ? (coordinatorEmail || slip.guest_email || '')
      : (slip.is_member
        ? slip.members?.email || matchedMember?.email || actObj?.email || actObj?.attendees?.[0]?.email || ''
        : slip.guest_email || actObj?.email || actObj?.attendees?.[0]?.email || memberPayload?.email || matchedMember?.email || '');

    // ถ้าเป็นข้อมูลบริษัท อย่าดึงเบอร์โทรของคนสมัครมาปน
    const phone = isCorporate
      ? (coordinatorPhone || '')
      : (slip.is_member
        ? slip.members?.mobile || matchedMember?.mobile || actObj?.mobile || actObj?.phone || actObj?.attendees?.[0]?.mobile || actObj?.attendees?.[0]?.phone || ''
        : slip.guest_phone || actObj?.phone || actObj?.mobile || actObj?.attendees?.[0]?.phone || actObj?.attendees?.[0]?.mobile || memberPayload?.mobile || matchedMember?.mobile || '');

    const workplace = isCorporate
      ? companyName
      : (slip.is_member
        ? slip.members?.workplace || matchedMember?.workplace || actObj?.workplace || actObj?.attendees?.[0]?.workplace || ''
        : slip.guest_workplace || actObj?.workplace || actObj?.attendees?.[0]?.workplace || memberPayload?.workplace || matchedMember?.workplace || '');

    const position = isCorporate
      ? ''
      : (slip.members?.position || actObj?.position || actObj?.guestPosition || actObj?.attendees?.[0]?.position || groupPayload?.attendees?.[0]?.position || memberPayload?.position || matchedMember?.position || '');

    // เลข ว.: ค่าที่ทะเบียนสมาชิกมีแล้วฟอร์มจะล็อกไว้ ส่วนค่าที่เคยกรอกในบิลใช้เป็นค่าตั้งต้น
    const memberScientistNo = scientistLicenseOf(slip.members?.scientist_license_no || matchedMember?.scientist_license_no);
    const scientistNo = memberScientistNo || scientistLicenseOf(
      actObj?.scientistNo ||
      actObj?.attendees?.[0]?.scientistNo ||
      groupPayload?.attendees?.[0]?.scientistNo ||
      memberPayload?.scientist_reg_no
    );

    // รายชื่อกลุ่ม: แนบเลข ว. ที่ทะเบียนสมาชิกมีอยู่แล้ว เพื่อให้ฟอร์มแสดงแบบแก้ไขไม่ได้
    type GroupAttendee = Record<string, unknown>;
    let groupAttendees: GroupAttendee[] = Array.isArray(groupPayload?.attendees) ? groupPayload.attendees : [];
    if (groupAttendees.length > 0) {
      const attendeeNos = groupAttendees
        .map((a) => String(a?.memberNo || a?.member_no || '').trim())
        .filter(Boolean)
        .flatMap((no: string) => [no, no.padStart(4, '0')]);
      if (attendeeNos.length > 0) {
        const licenseRows = await prisma.member.findMany({
          where: { member_no: { in: Array.from(new Set(attendeeNos)) } },
          select: { member_no: true, scientist_license_no: true },
        });
        const licenseByNo = new Map(
          licenseRows.map((m) => [normalizeMemberNo(m.member_no), scientistLicenseOf(m.scientist_license_no)])
        );
        groupAttendees = groupAttendees.map((a) => {
          const license = licenseByNo.get(normalizeMemberNo(a?.memberNo || a?.member_no)) || '';
          return license ? { ...a, memberScientistNo: license, scientistNo: scientistLicenseOf(a?.scientistNo) || license } : a;
        });
      }
    }

    const address = slip.members?.address || actObj?.address || memberPayload?.address || matchedMember?.address || '';
    const jobCategory = slip.members?.job_category || actObj?.jobCategory || memberPayload?.job_category || matchedMember?.job_category || '';

    // Resolve coupon information for resubmit page
    let couponCode = groupPayload?.couponCode || groupPayload?.couponData?.code || null;
    let couponInfo: any = null;
    let discountTotal = Number(groupPayload?.discountAmount) || 0;

    try {
      if (!couponCode && slip.ticket_code) {
        const sgm = await (prisma as any).sponsor_group_members.findFirst({
          where: { ticket_code: slip.ticket_code, coupon_code: { not: null } },
        });
        if (sgm?.coupon_code) couponCode = sgm.coupon_code;
      }
      // รายบุคคลไม่มีคูปอง: ดูจาก meeting_attendances เฉพาะรายการกลุ่ม
      if (!couponCode && slip.meeting_id && groupPayload) {
        const att = await prisma.meeting_attendances.findFirst({
          where: {
            meeting_id: slip.meeting_id,
            coupon_code: { not: null },
            OR: [
              { member_no: slip.member_no },
              { sponsor_company_name: companyName || undefined },
            ],
          },
        });
        if (att?.coupon_code) couponCode = att.coupon_code;
      }

      if (couponCode) {
        const cRec = await prisma.coupons.findFirst({
          where: { code: { equals: couponCode.trim(), mode: 'insensitive' } },
        });
        if (cRec) {
          couponInfo = {
            code: cRec.code,
            companyName: cRec.company_name,
            discountType: cRec.discount_type,
            discountValue: Number(cRec.discount_value) || 0,
            remarks: cRec.remarks,
          };
          if (!discountTotal) {
            const attendees = groupPayload?.attendees || [];
            if (attendees.length > 0) {
              const origSum = attendees.reduce((sum: number, a: any) => sum + Number(a.subtotal || a.price || 0), 0);
              if (origSum > Number(slip.amount)) {
                discountTotal = origSum - Number(slip.amount);
              } else if (cRec.discount_type === 'free') {
                discountTotal = attendees.length * 4000;
              }
            } else if (cRec.discount_type === 'free') {
              discountTotal = 4000;
            }
          }
        }
      }
    } catch (e) {
      console.warn('Error resolving coupon for resubmit slip:', e);
    }

    if (isMembershipRegistration) {
      const sourceMember = slip.members || matchedMember;
      memberPayload = {
        full_name_th: memberPayload?.full_name_th || sourceMember?.fullNameTh || nameTh,
        full_name_en: memberPayload?.full_name_en || sourceMember?.fullNameEn || nameEn,
        mobile: memberPayload?.mobile || sourceMember?.mobile || phone,
        email: memberPayload?.email || sourceMember?.email || email,
        workplace: memberPayload?.workplace || sourceMember?.workplace || workplace,
        start_date: memberPayload?.start_date || (sourceMember?.work_start_date ? new Date(sourceMember.work_start_date).toISOString().split('T')[0] : '') || '',
        position: memberPayload?.position || sourceMember?.position || position,
        positionOther: memberPayload?.positionOther || memberPayload?.member_type_other || '',
        job_category: memberPayload?.job_category || sourceMember?.job_category || jobCategory,
        scientist_reg_no: memberPayload?.scientist_reg_no || memberPayload?.scientistNo || sourceMember?.scientist_license_no || '',
        referees: memberPayload?.referees || sourceMember?.referees || '',
        address: memberPayload?.address || sourceMember?.address || address,
        photo_path: memberPayload?.photo_path || memberPayload?.photo_url || sourceMember?.photo_url || null,
        degree_cert_doc: memberPayload?.degree_cert_doc || sourceMember?.degree_cert_doc || null,
        work_cert_doc: memberPayload?.work_cert_doc || sourceMember?.work_cert_doc || null,
        fellow_proof_doc: memberPayload?.fellow_proof_doc || sourceMember?.fellow_proof_doc || null,
        medical_proof_doc: memberPayload?.medical_proof_doc || sourceMember?.medical_proof_doc || null,
        educations: Array.isArray(memberPayload?.educations) && memberPayload.educations.length > 0
          ? memberPayload.educations.map((e: any, idx: number) => ({
              id: String(e.id || e.edu_id || idx + 1),
              degree: e.degree || '',
              institution: e.institution || '',
              year: e.graduation_year || e.year ? String(e.graduation_year || e.year) : '',
            }))
          : Array.isArray(sourceMember?.member_educations) && sourceMember.member_educations.length > 0
          ? sourceMember.member_educations.map((e: any, idx: number) => ({
              id: String(e.edu_id || idx + 1),
              degree: e.degree || '',
              institution: e.institution || '',
              year: e.graduation_year ? String(e.graduation_year) : '',
            }))
          : [{ id: '1', degree: '', institution: '', year: '' }],
      };
    }

    return NextResponse.json({
      success: true,
      data: {
        slipId: slip.slip_id,
        meetingName: isMembershipRegistration
          ? 'การสมัครสมาชิก สมาคมเวชศาสตร์การเจริญพันธุ์ไทย (TSRM)'
          : (slip.meetings?.meeting_name || 'การประชุมวิชาการ สมาคมเวชศาสตร์การเจริญพันธุ์ไทย (TSRM)'),
        applicantName: nameTh || 'ผู้ลงทะเบียน',
        nameTh,
        nameEn,
        email,
        phone,
        workplace,
        position,
        scientistNo,
        memberScientistNo,
        address,
        jobCategory,
        isMember: slip.is_member,
        memberNo: slip.member_no,
        isMembershipRegistration,
        isGroup: Boolean(isGroup || groupPayload),
        isCorporate,
        companyName,
        groupPayload: groupPayload ? {
          ...groupPayload,
          companyName: groupPayload.companyName || companyName,
          groupContact: groupPayload.groupContact || {
            coordinatorName,
            coordinatorEmail,
            coordinatorPhone,
          },
          attendees: groupAttendees,
          applicants: groupPayload.applicants || [],
        } : null,
        amount: slip.amount,
        bank: slip.bank,
        ...slipTransferView(slip),
        refNo: slip.ref_no,
        rejectionReason: slip.rejection_reason,
        status: slip.status,
        oldSlipUrl: slip.slip_url,
        ticketCode: slip.ticket_code,
        memberPayload,
        rejectType,
        couponCode: couponCode || null,
        couponInfo: couponInfo || null,
        discountTotal: discountTotal || 0,
      },
    });
  } catch (error: any) {
    console.error('Error fetching slip by token:', error);
    // route สาธารณะ: ไม่ส่งรายละเอียดข้อผิดพลาดภายในกลับไป
    return NextResponse.json(
      { success: false, error: 'โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}

// POST: Resubmit edited details and/or new slip
export async function POST(request: NextRequest) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(request);
  if (closed) return closed;

  try {
    const body: any = cleanNameFields(await request.json());
    const {
      token,
      slipUrl,
      bank,
      transferDate,
      transferTime,
      refNo,
      nameTh,
      nameEn,
      email,
      phone,
      workplace,
      position,
      address,
      jobCategory,
    } = body;
    const cleanScientistNo = scientistLicenseOf(body.scientistNo);

    const rawMemberPayload = body.customMemberPayload || body.memberPayload || null;
    const rawGroupPayload = body.customGroupPayload || body.groupPayload || null;

    if (!token) {
      return NextResponse.json(
        { success: false, error: 'Token is required' },
        { status: 400 }
      );
    }

    const slip = await (prisma as any).payment_slips.findUnique({
      where: { resubmit_token: token },
      include: {
        members: true,
      },
    });

    if (!slip) {
      return NextResponse.json(
        { success: false, error: 'Invalid or expired token' },
        { status: 404 }
      );
    }

    // ส่งใหม่ได้เฉพาะรายการที่ถูกปฏิเสธ หรือส่งแก้ไขแล้วรอตรวจ (รายการที่อนุมัติ/ยกเลิก/รวมแล้วห้ามแก้ผ่านลิงก์นี้)
    if (!['rejected', 'pending'].includes(slip.status)) {
      return NextResponse.json(
        { success: false, error: 'รายการนี้ดำเนินการเสร็จสิ้นแล้ว ไม่สามารถแก้ไขผ่านลิงก์นี้ได้' },
        { status: 409 }
      );
    }

    // สลิปใหม่ต้องเป็นไฟล์ที่อัปโหลดผ่านระบบเท่านั้น (สลิปเดิมที่ส่งกลับมาเหมือนเดิมไม่ต้องตรวจ)
    if (slipUrl && slipUrl !== slip.slip_url && !isUploadedSlipUrl(slipUrl)) {
      return NextResponse.json(
        { success: false, error: 'ไฟล์สลิปไม่ถูกต้อง กรุณาแนบสลิปใหม่อีกครั้ง' },
        { status: 400 }
      );
    }

    const finalSlipUrl = slipUrl || slip.slip_url;
    if (!finalSlipUrl || (finalSlipUrl === 'PAY_LATER' && !slipUrl)) {
      return NextResponse.json(
        { success: false, error: 'กรุณาแนบรูปภาพสลิปหลักฐานการชำระเงิน' },
        { status: 400 }
      );
    }

    const cleanEmail = email ? email.trim().toLowerCase() : (slip.guest_email || slip.members?.email || '');
    const cleanNameTh = nameTh?.trim() || slip.guest_name || slip.members?.fullNameTh || '';
    const cleanPhone = phone?.trim() || slip.guest_phone || slip.members?.mobile || '';
    const cleanWorkplace = workplace?.trim() || slip.guest_workplace || slip.members?.workplace || '';

    // Handle updating selected_activities if this was a group registration or individual membership registration
    let updatedActivities: any = slip.selected_activities;
    if (updatedActivities) {
      if (typeof updatedActivities === 'string') {
        try { updatedActivities = JSON.parse(updatedActivities); } catch { }
      }
    }

    // ชนิดบิลดูจากฐานข้อมูล และรับเฉพาะช่องที่แก้ได้ (lib/services/resubmitGuard.ts)
    const billKind = storedBillKind(slip, updatedActivities);
    const touchesAttendance = resubmitTouchesAttendance(billKind, updatedActivities);
    const baseGroup: any = updatedActivities && typeof updatedActivities === 'object' && !Array.isArray(updatedActivities) ? updatedActivities : {};
    if (rawMemberPayload && billKind !== 'membership') {
      throw new ResubmitScopeError('ข้อมูลที่ส่งมาไม่ตรงกับชนิดของรายการนี้ กรุณาเปิดลิงก์แล้วลองใหม่อีกครั้ง', 'BILL_TYPE_MISMATCH');
    }
    const customMemberPayload = rawMemberPayload ? publicApplicant({ ...(baseGroup.memberPayload || {}), ...rawMemberPayload }) : null;
    const customGroupPayload: any = rawGroupPayload
      ? {
          companyName: String(rawGroupPayload.companyName || '').trim() || undefined,
          groupContact: rawGroupPayload.groupContact
            ? {
                ...(baseGroup.groupContact || {}),
                coordinatorName: rawGroupPayload.groupContact.coordinatorName,
                coordinatorEmail: rawGroupPayload.groupContact.coordinatorEmail,
                coordinatorPhone: rawGroupPayload.groupContact.coordinatorPhone,
              }
            : undefined,
          ...(await mergeGroupResubmit(billKind, baseGroup, rawGroupPayload)),
        }
      : null;

    if (customGroupPayload) {
      const baseAct = typeof updatedActivities === 'object' && !Array.isArray(updatedActivities) ? updatedActivities : {};
      const isMemGroup = billKind === 'membership_group';

      updatedActivities = {
        ...baseAct,
        ...(customGroupPayload.attendees ? { attendees: customGroupPayload.attendees } : {}),
        ...(customGroupPayload.applicants ? { applicants: customGroupPayload.applicants } : {}),
        isGroup: true,
        type: isMemGroup ? 'membership_group_registration' : 'conference_group_registration',
        companyName: customGroupPayload.companyName || baseAct.companyName || cleanWorkplace,
        groupContact: customGroupPayload.groupContact || baseAct.groupContact || {
          coordinatorName: cleanNameTh,
          coordinatorEmail: cleanEmail,
          coordinatorPhone: cleanPhone,
        },
        rejectType: undefined,
      };

      if (isMemGroup) delete updatedActivities.attendees;
      else delete updatedActivities.applicants;
    } else if (customMemberPayload) {
      const baseAct = typeof updatedActivities === 'object' && !Array.isArray(updatedActivities) ? updatedActivities : {};
      updatedActivities = {
        ...baseAct,
        type: 'membership_registration',
        memberPayload: {
          ...(baseAct.memberPayload || {}),
          ...customMemberPayload,
          full_name_th: customMemberPayload.full_name_th || cleanNameTh,
          full_name_en: customMemberPayload.full_name_en || (nameEn ? nameEn.trim() : null),
          email: customMemberPayload.email || cleanEmail,
          mobile: customMemberPayload.mobile || cleanPhone,
          workplace: customMemberPayload.workplace || cleanWorkplace,
          position: customMemberPayload.position || (position ? position.trim() : null),
          address: customMemberPayload.address || (address ? address.trim() : null),
          job_category: customMemberPayload.job_category || (jobCategory ? jobCategory.trim() : null),
        },
        rejectType: undefined,
      };
    } else if (updatedActivities && typeof updatedActivities === 'object') {
      if (updatedActivities.memberPayload || updatedActivities.type === 'membership_registration' || slip.ticket_code?.startsWith('MEM-') || slip.meeting_id === 'membership') {
        updatedActivities.type = 'membership_registration';
        updatedActivities.memberPayload = {
          ...(updatedActivities.memberPayload || {}),
          full_name_th: cleanNameTh,
          ...(nameEn ? { full_name_en: nameEn.trim() } : {}),
          email: cleanEmail,
          mobile: cleanPhone,
          workplace: cleanWorkplace,
          ...(position ? { position: position.trim() } : {}),
          ...(address ? { address: address.trim() } : {}),
          ...(jobCategory ? { job_category: jobCategory.trim() } : {}),
        };
        updatedActivities.rejectType = undefined;
      } else {
        updatedActivities = {
          ...updatedActivities,
          nameTh: cleanNameTh,
          fullNameTh: cleanNameTh,
          nameEn: nameEn?.trim() || '',
          fullNameEn: nameEn?.trim() || '',
          email: cleanEmail,
          phone: cleanPhone,
          mobile: cleanPhone,
          workplace: cleanWorkplace,
          position: position?.trim() || '',
          ...(cleanScientistNo ? { scientistNo: cleanScientistNo } : {}),
          rejectType: undefined,
        };
        if (Array.isArray(updatedActivities.attendees) && updatedActivities.attendees.length === 1) {
          updatedActivities.attendees[0] = {
            ...updatedActivities.attendees[0],
            nameTh: cleanNameTh,
            fullNameTh: cleanNameTh,
            nameEn: nameEn?.trim() || '',
            fullNameEn: nameEn?.trim() || '',
            email: cleanEmail,
            phone: cleanPhone,
            mobile: cleanPhone,
            workplace: cleanWorkplace,
            position: position?.trim() || '',
            ...(cleanScientistNo ? { scientistNo: cleanScientistNo } : {}),
          };
        }
      }
    } else {
      updatedActivities = {
        nameTh: cleanNameTh,
        fullNameTh: cleanNameTh,
        nameEn: nameEn?.trim() || '',
        fullNameEn: nameEn?.trim() || '',
        email: cleanEmail,
        phone: cleanPhone,
        mobile: cleanPhone,
        workplace: cleanWorkplace,
        position: position?.trim() || '',
        ...(cleanScientistNo ? { scientistNo: cleanScientistNo } : {}),
      };
    }

    const isGroupResubmit = Boolean(
      customGroupPayload ||
      (updatedActivities && typeof updatedActivities === 'object' && (
        updatedActivities.type === 'conference_group_registration' ||
        updatedActivities.type === 'membership_group_registration' ||
        (updatedActivities.isGroup === true && (
          (Array.isArray(updatedActivities.attendees) && updatedActivities.attendees.length > 1) ||
          (Array.isArray(updatedActivities.applicants) && updatedActivities.applicants.length > 1)
        ))
      ))
    );

    const groupCompany = customGroupPayload?.companyName || cleanWorkplace || 'Corporate Group';
    const groupAttendeesCount = customGroupPayload?.attendees?.length || customGroupPayload?.applicants?.length || 0;
    const groupCoordEmail = customGroupPayload?.groupContact?.coordinatorEmail || cleanEmail;
    const groupCoordPhone = customGroupPayload?.groupContact?.coordinatorPhone || cleanPhone;

    // รายการที่ถูกปฏิเสธคืนที่นั่งไปแล้ว: ส่งใหม่ได้เฉพาะเมื่อเวิร์กช็อปยังมีที่นั่งเหลือ
    if (slip.status === 'rejected') {
      try {
        await assertSeatsForReactivatedSlip({ ...slip, selected_activities: updatedActivities });
      } catch (seatErr) {
        if (seatErr instanceof SeatUnavailableError) {
          return NextResponse.json(
            { success: false, error: seatErr.message, code: 'SEATS_UNAVAILABLE' },
            { status: 409 }
          );
        }
        throw seatErr;
      }
    }

    // Update payment_slips record in place (ไม่สร้าง record ใหม่!)
    await (prisma as any).payment_slips.update({
      where: { resubmit_token: token },
      data: {
        slip_url: finalSlipUrl,
        bank: bank || slip.bank,
        transfer_date: transferDate || slip.transfer_date,
        transfer_time: transferTime || slip.transfer_time,
        ref_no: refNo || slip.ref_no,
        guest_name: isGroupResubmit
          ? `${groupCompany} (${groupAttendeesCount} ท่าน)`
          : (!slip.is_member ? cleanNameTh : slip.guest_name),
        guest_email: isGroupResubmit ? groupCoordEmail : (!slip.is_member ? cleanEmail : slip.guest_email),
        guest_phone: isGroupResubmit ? groupCoordPhone : (!slip.is_member ? cleanPhone : slip.guest_phone),
        guest_workplace: isGroupResubmit ? groupCompany : (!slip.is_member ? cleanWorkplace : slip.guest_workplace),
        selected_activities: updatedActivities,
        status: 'pending',
        rejection_reason: null,
      },
    });

    // ช่องที่ทะเบียนสมาชิกยังว่าง (รวมเลข ว.) บันทึกครั้งเดียวจากข้อมูลที่แก้ไขเข้ามา
    // ช่องที่ทะเบียนมีข้อมูลแล้วไม่ถูกเขียนทับ และฟอร์มครั้งถัดไปจะดึงมาแสดงแบบแก้ไขไม่ได้
    await fillBlankMemberFieldsFromRegistration(prisma, updatedActivities, slip.member_no).catch((fillErr) =>
      console.error('[Resubmit] Failed to fill blank member fields:', fillErr)
    );

    // Synchronize meeting_attendances back to pending and update details
    if (!touchesAttendance) {
      // ใบสมัครสมาชิก คำขอเปลี่ยนรูปแบบ และรายการลงเพิ่ม: ไม่แตะสิทธิ์ประชุมที่มีอยู่
    } else if (isGroupResubmit && customGroupPayload?.attendees && Array.isArray(customGroupPayload.attendees)) {
      // จับคู่สิทธิ์ด้วยเลขสมาชิกและอีเมลเดิมในบิลเท่านั้น ไม่ใช้ค่าที่เพิ่งส่งมา และข้ามผู้ที่มีสิทธิ์จากรายการอื่น
      const others = await collectOtherActiveRegistrants(slip.meeting_id, slip.slip_id);
      for (let i = 0; i < customGroupPayload.attendees.length; i++) {
        const before = baseGroup.attendees?.[i] || {};
        const att = customGroupPayload.attendees[i];
        const oldMemberNo = String(before.memberNo || before.member_no || '').trim();
        const oldEmail = String(before.email || '').trim().toLowerCase();
        if (others.has({ memberNo: oldMemberNo, email: oldMemberNo ? '' : oldEmail })) continue;
        const attPhone = att.phone?.trim() || null;
        const attWorkplace = att.workplace || groupCompany;

        if (oldMemberNo) {
          await prisma.meeting_attendances.updateMany({
            where: { meeting_id: slip.meeting_id, OR: memberNoWhere(oldMemberNo).OR },
            data: {
              attendance_status: 'Pending_Payment',
              ...(attWorkplace ? { workplace: attWorkplace } : {}),
              ...(attPhone ? { attendee_phone: attPhone } : {}),
            },
          });
        } else if (oldEmail) {
          await prisma.meeting_attendances.updateMany({
            where: { meeting_id: slip.meeting_id, member_no: null, attendee_email: { equals: oldEmail, mode: 'insensitive' } },
            data: {
              attendance_status: 'Non-Member-Pending',
              attendee_name: att.nameTh || att.nameEn || 'Attendee',
              attendee_email: String(att.email || oldEmail).trim().toLowerCase(),
              attendee_phone: attPhone,
              workplace: attWorkplace,
            },
          });
        }
      }
    } else if (slip.member_no) {
      await prisma.$executeRaw`
        UPDATE meeting_attendances
        SET attendance_status = 'Pending_Payment'
        WHERE meeting_id = ${slip.meeting_id} AND member_no = ${slip.member_no}
      `;
      // ไม่แก้ทะเบียนสมาชิกจากหน้าส่งสลิปใหม่: ข้อมูลในรายการลงทะเบียน (เช่น หน่วยงาน) แยกจากทะเบียนสมาชิก
      // สมาชิกแก้ข้อมูลส่วนตัวได้ที่หน้าแก้ไขข้อมูล (ยืนยันตัวตนด้วยรหัสผ่านชั่วคราว)
      // (เดิมเรียก prisma.members ซึ่งไม่มีอยู่ จึงไม่เคยแก้ข้อมูลได้จริง)
    } else if (slip.guest_email) {
      const targetOldEmail = slip.guest_email.trim().toLowerCase();
      await prisma.$executeRaw`
        UPDATE meeting_attendances
        SET 
          attendance_status = 'Non-Member-Pending',
          attendee_name = ${cleanNameTh},
          attendee_email = ${cleanEmail},
          attendee_phone = ${cleanPhone},
          workplace = ${cleanWorkplace}
        WHERE meeting_id = ${slip.meeting_id} AND LOWER(attendee_email) = ${targetOldEmail}
      `;
    }

    return NextResponse.json({
      success: true,
      data: {
        status: 'pending',
        message: 'แก้ไขข้อมูลและส่งหลักฐานเรียบร้อยแล้ว เจ้าหน้าที่จะทำการตรวจสอบใหม่อีกครั้ง',
      },
    });
  } catch (error: any) {
    if (error instanceof ResubmitScopeError) {
      return NextResponse.json({ success: false, error: error.message, code: error.code }, { status: 400 });
    }
    console.error('Error resubmitting slip and details:', error);
    // route สาธารณะ: ไม่ส่งรายละเอียดข้อผิดพลาดภายในกลับไป
    return NextResponse.json(
      { success: false, error: 'บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}
