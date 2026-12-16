import { NextRequest, NextResponse, after } from 'next/server';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { isUploadedSlipUrl, SLIP_URL_INVALID_MESSAGE } from '@/lib/slipUrl';
import { sendFormatChangeReceivedEmail } from '@/lib/email';
import { getSystemSettings } from '@/lib/services/settingsService';
import {
  getMemberRegistrationSummary,
  isAddOnPayload,
} from '@/lib/services/registrationAddOnService';
import { findPersonRegistrations, personFormatOf } from '@/lib/services/formatChangeService';
import { isActiveMemberNo, ONLINE_MEMBERS_ONLY_MESSAGE } from '@/lib/services/onlineEligibilityService';
import { changeFormatFee } from '@/lib/registrationRules';
import { memberNoWhere } from '@/lib/memberRules';
import { rejectWhilePublicEditingClosed } from '@/lib/security/publicEditingGuard';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * หาผู้ขอเปลี่ยนรูปแบบจากการลงทะเบียนเดิมของงานนี้ เพื่อส่งอีเมลแจ้งรับคำขอ
 * สมาชิก: ต้องมีการลงทะเบียนในงานนี้ และใช้อีเมลจากทะเบียนสมาชิก
 * บุคคลทั่วไป: ต้องอ้างรายการเดิมของงานนี้ และใช้อีเมลที่บันทึกในรายการนั้น
 * ไม่พบ = ไม่ส่งอีเมล (คำขอยังบันทึกตามปกติ)
 */
async function findFormatChangeRequester(
  meetingId: string,
  memberNo: string | null | undefined,
  originalSlipId: string | null | undefined,
  changeSlipId: string
): Promise<{ email: string; name: string; ticketCode: string | null } | null> {
  const valid = (email?: string | null) => (email && email.includes('@') ? email.trim() : null);

  if (memberNo) {
    const [member, summary] = await Promise.all([
      prisma.member.findUnique({ where: { member_no: memberNo }, select: { email: true, fullNameTh: true } }),
      getMemberRegistrationSummary(meetingId, memberNo),
    ]);
    const email = valid(member?.email);
    if (!email || !summary.registered) return null;
    return { email, name: member?.fullNameTh || 'ผู้ลงทะเบียน', ticketCode: summary.originalTicketCode };
  }

  if (originalSlipId && originalSlipId !== changeSlipId) {
    const slip = await prisma.payment_slips.findUnique({
      where: { slip_id: originalSlipId },
      select: { meeting_id: true, guest_email: true, guest_name: true, ticket_code: true, status: true },
    });
    const email = valid(slip?.guest_email);
    if (!slip || !email || slip.meeting_id !== meetingId || !['pending', 'approved'].includes(slip.status)) return null;
    return { email, name: slip.guest_name || 'ผู้ลงทะเบียน', ticketCode: slip.ticket_code };
  }

  return null;
}

/** ค่าธรรมเนียม กำหนดวัน และนโยบายการเปลี่ยนรูปแบบ จากการตั้งค่างานประชุม (ใช้ร่วมกันทั้งหน้าค้นหาและตอนบันทึกคำขอ) */
function changeFormatPolicy(meeting: any) {
  const changeFeeConfig = (meeting?.pricing_tiers as any)?.changeFee;
  // ค่าธรรมเนียมจากการตั้งค่างานประชุม (กฎกลางเดียวกับหน้าลงทะเบียน)
  const changeFee: number = changeFormatFee(meeting);
  const changeDeadline: string | null = meeting?.change_format_deadline
    ? new Date(meeting.change_format_deadline).toISOString().slice(0, 10)
    : changeFeeConfig?.conditionDate || null;
  const changePolicy: string | null = meeting?.change_format_policy || changeFeeConfig?.policyText || null;
  let isDeadlinePassed = false;
  if (changeDeadline) {
    const deadlineDate = new Date(changeDeadline);
    deadlineDate.setHours(23, 59, 59, 999);
    isDeadlinePassed = Date.now() > deadlineDate.getTime();
  }
  return { changeFee, changeDeadline, changePolicy, isDeadlinePassed };
}

/** มีคำขอเปลี่ยนรูปแบบที่รอตรวจอยู่แล้ว (ดูทุกรายการที่รอตรวจ ไม่ใช่เฉพาะรายการแรก) */
async function hasPendingFormatChange(
  db: Pick<typeof prisma, 'payment_slips'>,
  meetingId: string,
  memberNo: string,
  ticketCode?: string | null
): Promise<boolean> {
  const pendingSlips = await db.payment_slips.findMany({
    where: {
      meeting_id: meetingId,
      status: 'pending',
      OR: [{ member_no: memberNo }, ...(ticketCode ? [{ ticket_code: ticketCode }] : [])],
    },
    select: { selected_activities: true },
  });
  return pendingSlips.some((s) => {
    let act: any = s.selected_activities;
    if (typeof act === 'string') {
      try { act = JSON.parse(act); } catch {}
    }
    return Boolean(act?.isFormatChange);
  });
}

/**
 * GET /api/meetings/[meetingId]/change-format?query=...
 * Search for an existing registration to request attendance format change.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ meetingId: string }> }
) {
  try {
    const { meetingId } = await params;
    const { searchParams } = new URL(req.url);
    const query = searchParams.get('query')?.trim() || '';

    if (!meetingId) {
      return NextResponse.json(
        { success: false, error: 'Meeting ID is required' },
        { status: 400 }
      );
    }

    if (!query) {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุเลขสมาชิก, Ticket Code หรืออีเมลเพื่อค้นหา' },
        { status: 400 }
      );
    }

    // 1. Fetch meeting configuration & change format policy
    let meeting = await prisma.meetings.findUnique({
      where: { meeting_id: meetingId },
    });

    if (!meeting) {
      meeting = await prisma.meetings.findFirst({
        where: {
          OR: [
            { meeting_id: { equals: meetingId, mode: 'insensitive' } },
            { meeting_name: { contains: meetingId, mode: 'insensitive' } },
          ],
        },
      });
    }

    if (!meeting) {
      meeting = await prisma.meetings.findFirst({
        orderBy: { meeting_date: 'desc' },
      });
    }

    if (!meeting) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบข้อมูลงานประชุม' },
        { status: 404 }
      );
    }

    const effectiveMeetingId = meeting.meeting_id;
    const { changeFee, changeDeadline, changePolicy, isDeadlinePassed } = changeFormatPolicy(meeting);

    // 2. Lookup existing registration in payment_slips & meeting_attendances
    // ค้นหาด้วยรหัสที่ระบุตัวตนได้ตรงตัวเท่านั้น (เลขสมาชิก / อีเมล / รหัสการลงทะเบียน)
    // ไม่ค้นแบบบางส่วนด้วยชื่อหรือเบอร์โทร เพื่อไม่ให้ใช้ไล่ดูข้อมูลผู้ลงทะเบียนคนอื่น
    const cleanQuery = query.trim();
    const isEmailQuery = cleanQuery.includes('@');
    const paddedMemberNo = /^\d{1,4}$/.test(cleanQuery) ? cleanQuery.padStart(4, '0') : null;

    let matchingSlips: any[] = await (prisma as any).payment_slips.findMany({
      where: {
        meeting_id: effectiveMeetingId,
        status: { in: ['approved', 'pending'] },
        OR: isEmailQuery
          ? [
              { guest_email: { equals: cleanQuery, mode: 'insensitive' } },
              { members: { email: { equals: cleanQuery, mode: 'insensitive' } } },
            ]
          : [
              { member_no: cleanQuery },
              ...(paddedMemberNo ? [{ member_no: paddedMemberNo }] : []),
              { ticket_code: { equals: cleanQuery, mode: 'insensitive' } },
            ],
      },
      include: {
        members: true,
      },
      orderBy: {
        created_at: 'desc',
      },
    });

    // Filter out format change slips (which have isFormatChange) to find the primary registration
    const primarySlip: any = matchingSlips.find((s: any) => {
      let act = s.selected_activities;
      if (typeof act === 'string') {
        try { act = JSON.parse(act); } catch {}
      }
      return !act?.isFormatChange && !isAddOnPayload(act);
    }) || matchingSlips[0];

    // Fallback: If not found in payment_slips, check meeting_attendances table
    let attendanceRecord: any = null;
    if (!primarySlip) {
      attendanceRecord = await (prisma as any).meeting_attendances.findFirst({
        where: {
          meeting_id: effectiveMeetingId,
          OR: isEmailQuery
            ? [
                { attendee_email: { equals: cleanQuery, mode: 'insensitive' } },
                { members: { email: { equals: cleanQuery, mode: 'insensitive' } } },
              ]
            : [
                { member_no: cleanQuery },
                ...(paddedMemberNo ? [{ member_no: paddedMemberNo }] : []),
              ],
        },
        include: {
          members: true,
        },
      });
    }

    if (!primarySlip && !attendanceRecord) {
      return NextResponse.json(
        {
          success: false,
          error: `ไม่พบข้อมูลการลงทะเบียนเข้าร่วมงาน "${meeting.meeting_name}" ที่ตรงกับ "${cleanQuery}" (กรุณาตรวจสอบเลขสมาชิก หรืออีเมลสมาชิก)`,
        },
        { status: 404 }
      );
    }

    // Check if attendee is a member - ONLY members are allowed to change format
    const isAttendeeMember = primarySlip
      ? (primarySlip.is_member && !!primarySlip.member_no)
      : (!!attendanceRecord?.member_no);

    if (!isAttendeeMember) {
      return NextResponse.json(
        {
          success: false,
          error: 'ขออภัย การแจ้งขอเปลี่ยนรูปแบบการเข้าร่วมสงวนสิทธิ์เฉพาะสมาชิกสมาคมฯ เท่านั้น (บุคคลทั่วไปไม่สามารถขอเปลี่ยนรูปแบบได้)',
          code: 'MEMBER_ONLY',
        },
        { status: 403 }
      );
    }

    // 3. Check if there is already a pending format change request
    const pendingChangeRequest = matchingSlips.find((s: any) => {
      let act = s.selected_activities;
      if (typeof act === 'string') {
        try { act = JSON.parse(act); } catch {}
      }
      return act?.isFormatChange && s.status === 'pending';
    });

    // 4. Parse current format and attendee details
    let currentFormat: 'onsite' | 'online' = 'onsite';
    let attendeeName = '';
    let attendeeEmail = '';
    let attendeePhone = '';
    let attendeeWorkplace = '';
    let ticketCode = '';
    let memberNo: string | null = null;
    let isMember = true;
    let slipId: string | null = null;
    let registrationStatus = 'approved';

    if (primarySlip) {
      slipId = primarySlip.slip_id;
      ticketCode = primarySlip.ticket_code || '';
      memberNo = primarySlip.member_no || null;
      isMember = true;
      registrationStatus = primarySlip.status;

      let parsedActivities = primarySlip.selected_activities;
      if (typeof parsedActivities === 'string') {
        try { parsedActivities = JSON.parse(parsedActivities); } catch {}
      }

      if (Array.isArray(parsedActivities)) {
        const hasOnline = parsedActivities.some((a: any) => a.format === 'online');
        if (hasOnline) currentFormat = 'online';
      } else if (parsedActivities && typeof parsedActivities === 'object') {
        if (parsedActivities.format === 'online' || parsedActivities.attendanceType === 'online') {
          currentFormat = 'online';
        }
      }

      const pMem = primarySlip.members;
      attendeeName = pMem
        ? (pMem.fullNameTh || pMem.fullNameEn || 'สมาชิก TSRM')
        : (primarySlip.guest_name || 'สมาชิก TSRM');

      attendeeEmail = pMem
        ? (pMem.email || '')
        : (primarySlip.guest_email || '');

      attendeePhone = pMem
        ? (pMem.mobile || '')
        : (primarySlip.guest_phone || '');

      attendeeWorkplace = pMem
        ? (pMem.workplace || '')
        : (primarySlip.guest_workplace || '');
    } else if (attendanceRecord) {
      memberNo = attendanceRecord.member_no || null;
      isMember = true;
      attendeeName = attendanceRecord.members?.fullNameTh || attendanceRecord.attendee_name || 'สมาชิก TSRM';
      attendeeEmail = attendanceRecord.members?.email || attendanceRecord.attendee_email || '';
      attendeePhone = attendanceRecord.members?.mobile || attendanceRecord.attendee_phone || '';
      attendeeWorkplace = attendanceRecord.members?.workplace || attendanceRecord.workplace || '';
      ticketCode = memberNo ? `TSRM-${effectiveMeetingId}-${memberNo}` : `M-${memberNo}`;
    }

    // รายการเดิมและรูปแบบปัจจุบันใช้กฎกลาง: รายการแรกของสมาชิกท่านนี้ (รวมรายการกลุ่ม)
    // และรูปแบบจากทุกรายการของท่าน แบบเดียวกับหน้ารายชื่อ (ไม่ใช้รายการล่าสุด ซึ่งอาจเป็นรายการที่ลงแยกภายหลัง)
    if (memberNo) {
      const summary = await getMemberRegistrationSummary(effectiveMeetingId, memberNo);
      if (summary.originalSlipId) {
        const originalSlip = await prisma.payment_slips.findUnique({ where: { slip_id: summary.originalSlipId } });
        if (originalSlip) {
          slipId = originalSlip.slip_id;
          ticketCode = originalSlip.ticket_code || ticketCode;
          registrationStatus = originalSlip.status;
        }
      }
      const person = { memberNo, email: primarySlip?.members?.email || attendanceRecord?.members?.email || null };
      const regs = await findPersonRegistrations(effectiveMeetingId, person);
      if (regs.length > 0) currentFormat = personFormatOf(regs, person, meeting.activities);
    }

    // Get bank info from system settings
    const systemSettings = await getSystemSettings();
    const defaultBank = systemSettings.bank_name;
    const defaultAccount = systemSettings.bank_account_no;
    const defaultAccName = systemSettings.bank_account_name;

    return NextResponse.json({
      success: true,
      data: {
        slipId: slipId || null,
        meetingId: effectiveMeetingId,
        meetingName: meeting.meeting_name,
        ticketCode: ticketCode || '',
        memberNo: memberNo || null,
        isMember: isMember,
        attendeeName,
        // ไม่ส่งอีเมล/เบอร์โทรออกไปหน้าเว็บ (ตอนบันทึกคำขอ ระบบใช้ข้อมูลจากฐานข้อมูลเอง)
        attendeeEmail: '',
        attendeePhone: '',
        attendeeWorkplace,
        currentFormat,
        registrationStatus: registrationStatus,
        changeFee,
        changeDeadline,
        changePolicy,
        isDeadlinePassed,
        hasPendingChangeRequest: !!pendingChangeRequest,
        pendingChangeSlipId: pendingChangeRequest?.slip_id || null,
        bankInfo: {
          bankName: defaultBank,
          accountNo: defaultAccount,
          accountName: defaultAccName,
        },
      },
    });
  } catch (err: any) {
    console.error('Error in change-format GET API:', err);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/meetings/[meetingId]/change-format
 * Submit a format change request with slip upload.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ meetingId: string }> }
) {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนบันทึก/แก้ไขข้อมูลเองไม่ได้ (แอดมินผ่านได้)
  const closed = rejectWhilePublicEditingClosed(req);
  if (closed) return closed;

  try {
    const { meetingId } = await params;
    const body = await req.json();

    // ชื่อ/อีเมล/เบอร์/สถานะสมาชิกที่ส่งมาจากหน้าเว็บไม่ถูกใช้ (ตรวจจากฐานข้อมูลเอง)
    const {
      originalSlipId,
      memberNo,
      ticketCode,
      originalFormat,
      targetFormat,
      changeFee,
      slipUrl,
      bank,
      transferDate,
      transferTime,
      refNo,
    } = body;

    if (!meetingId || !originalFormat || !targetFormat || !slipUrl) {
      return NextResponse.json(
        { success: false, error: 'ข้อมูลไม่ครบถ้วน กรุณาแนบสลิปและเลือกรูปแบบที่ต้องการเปลี่ยน' },
        { status: 400 }
      );
    }

    if (!isUploadedSlipUrl(slipUrl)) {
      return NextResponse.json({ success: false, error: SLIP_URL_INVALID_MESSAGE, code: 'SLIP_URL_INVALID' }, { status: 400 });
    }

    if (targetFormat !== 'onsite' && targetFormat !== 'online') {
      return NextResponse.json({ success: false, error: 'รูปแบบที่ขอเปลี่ยนไม่ถูกต้อง' }, { status: 400 });
    }

    if (originalFormat === targetFormat) {
      return NextResponse.json(
        { success: false, error: 'รูปแบบใหม่ที่เลือกตรงกับรูปแบบปัจจุบัน' },
        { status: 400 }
      );
    }

    // ตรวจสถานะสมาชิกจากฐานข้อมูล ไม่เชื่อค่า isMember ที่ส่งมา
    if (targetFormat === 'online' && !(await isActiveMemberNo(memberNo))) {
      return NextResponse.json(
        { success: false, error: ONLINE_MEMBERS_ONLY_MESSAGE, code: 'ONLINE_MEMBERS_ONLY' },
        { status: 400 }
      );
    }

    // 1. Verify meeting exists
    const meeting = await prisma.meetings.findUnique({
      where: { meeting_id: meetingId },
    });

    if (!meeting) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบข้อมูลงานประชุม' },
        { status: 404 }
      );
    }

    // ค่าธรรมเนียมและกำหนดวันใช้ตามการตั้งค่างานประชุม (ไม่ใช้ค่าที่ส่งมาจากหน้าเว็บ)
    const policy = changeFormatPolicy(meeting);
    if (policy.isDeadlinePassed) {
      return NextResponse.json(
        { success: false, error: 'เลยกำหนดวันแจ้งขอเปลี่ยนรูปแบบการเข้าร่วมแล้ว', code: 'DEADLINE_PASSED' },
        { status: 400 }
      );
    }

    // ขอเปลี่ยนรูปแบบได้เฉพาะสมาชิกที่ลงทะเบียนงานนี้แล้ว (ตรวจจากฐานข้อมูล เกณฑ์เดียวกับหน้าค้นหา)
    const cleanMemberNo = String(memberNo || '').trim();
    const registeredMember = cleanMemberNo
      ? await prisma.member.findFirst({
          where: memberNoWhere(cleanMemberNo),
          select: { member_no: true },
        })
      : null;
    if (!registeredMember || !(await getMemberRegistrationSummary(meetingId, registeredMember.member_no)).registered) {
      return NextResponse.json(
        {
          success: false,
          error: 'ขออภัย การแจ้งขอเปลี่ยนรูปแบบการเข้าร่วมสงวนสิทธิ์เฉพาะสมาชิกสมาคมฯ ที่ลงทะเบียนงานนี้แล้วเท่านั้น',
          code: 'MEMBER_ONLY',
        },
        { status: 403 }
      );
    }

    // รูปแบบปัจจุบันตรวจจากรายการลงทะเบียนในฐานข้อมูล (ไม่เชื่อค่าที่ส่งมาจากหน้าเว็บ ซึ่งอาจค้างจากก่อนเปลี่ยน)
    const requester = { memberNo: registeredMember.member_no };
    const requesterRegs = await findPersonRegistrations(meetingId, requester);
    const currentFormat = requesterRegs.length > 0 ? personFormatOf(requesterRegs, requester, meeting.activities) : originalFormat;
    if (currentFormat === targetFormat) {
      return NextResponse.json(
        { success: false, error: 'รูปแบบใหม่ที่เลือกตรงกับรูปแบบปัจจุบัน' },
        { status: 400 }
      );
    }

    // 3. Generate unique Slip ID for this change request
    const changeSlipId = `SLIP-CHG-${Date.now().toString(36).toUpperCase()}${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const feeAmount = policy.changeFee;
    if (typeof changeFee === 'number' && changeFee !== feeAmount) {
      console.warn(`[change-format] client fee ${changeFee} ignored, using meeting fee ${feeAmount} meeting="${meetingId}"`);
    }

    const changePayload = {
      isFormatChange: true,
      originalFormat: currentFormat,
      targetFormat,
      originalSlipId: originalSlipId || null,
      originalTicketCode: ticketCode || null,
      changeFee: feeAmount,
      requestedAt: new Date().toISOString(),
    };

    // 4. บันทึกคำขอ: ล็อกต่อคนแล้วตรวจซ้ำ กันกดส่งซ้อนหรือเปิดสองแท็บแล้วได้หลายคำขอ
    const defaultBank = (await getSystemSettings()).bank_name;
    const newSlip = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${`format-change:${meetingId}:${registeredMember.member_no}`}))`;
      if (await hasPendingFormatChange(tx, meetingId, registeredMember.member_no, ticketCode)) return null;
      return tx.payment_slips.create({
        data: {
          slip_id: changeSlipId,
          meeting_id: meetingId,
          // ผู้ขอเป็นสมาชิกที่ตรวจแล้วเสมอ: ข้อมูลติดต่อดูจากทะเบียนสมาชิก ไม่บันทึกค่าที่ส่งมาจากหน้าเว็บ
          member_no: registeredMember.member_no,
          guest_name: null,
          guest_email: null,
          guest_phone: null,
          guest_workplace: null,
          is_member: true,
          ticket_code: ticketCode || null,
          amount: feeAmount,
          bank: bank || defaultBank,
          transfer_date: transferDate || new Date().toISOString().slice(0, 10),
          transfer_time: transferTime || null,
          ref_no: refNo || `CHG:${currentFormat}->${targetFormat}`,
          slip_url: slipUrl,
          status: 'pending',
          selected_activities: changePayload as any,
          created_at: new Date(),
          updated_at: new Date(),
        },
      });
    });
    if (!newSlip) {
      return NextResponse.json(
        {
          success: false,
          error: 'ท่านมีรายการแจ้งขอเปลี่ยนรูปแบบที่กำลังรอแอดมินตรวจสอบอยู่แล้ว ไม่สามารถส่งซ้ำได้',
        },
        { status: 400 }
      );
    }

    // แจ้งรับคำขอกลับไปยังผู้ขอ — endpoint นี้ไม่มีการยืนยันตัวตน จึงส่งเฉพาะเมื่อพบการลงทะเบียนเดิมของงานนี้
    // และใช้อีเมล/ชื่อ/รหัสจากฐานข้อมูลเท่านั้น (ไม่ใช้ค่าจากคำขอ กันการใช้ระบบส่งอีเมลไปหาผู้อื่น)
    const notifyTarget = await findFormatChangeRequester(meetingId, registeredMember.member_no, originalSlipId, changeSlipId);
    if (notifyTarget) {
      after(() =>
        sendFormatChangeReceivedEmail({
          to: notifyTarget.email,
          recipientName: notifyTarget.name,
          meetingName: meeting.meeting_name,
          ticketCode: notifyTarget.ticketCode,
          originalFormat: currentFormat,
          targetFormat,
          fee: feeAmount,
        }).catch((mailErr) => console.error('[change-format] Failed to send request received email:', mailErr))
      );
    }

    return NextResponse.json({
      success: true,
      message: 'ส่งคำขอเปลี่ยนรูปแบบการเข้าร่วมสำเร็จ แอดมินจะดำเนินการตรวจสอบสลิปของท่าน',
      data: {
        slipId: newSlip.slip_id,
        targetFormat,
        amount: feeAmount,
      },
    });
  } catch (err: any) {
    console.error('Error in change-format POST API:', err);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}
