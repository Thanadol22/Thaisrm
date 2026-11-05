import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { ONLINE_MEMBERS_ONLY_MESSAGE } from '@/lib/services/onlineEligibilityService';
import { cleanNameFields } from '@/lib/personName';
import { matchesAttendeeSearch } from '@/lib/attendeeSearch';
import prisma from '@/lib/prisma';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import {
  type AttendeeProgram,
  adminRegistrationTicketCode,
  buildSlipMatcher,
  extractAttendanceType,
  findAttendeeNameEn,
  findGroupPerson,
  isGroupActivities,
  parseActivities,
  extractAttendeePrograms,
  filterPrimarySlips,
} from '@/lib/services/attendeeProgramService';
import {
  adminCheckInAttendance,
  adminUndoCheckInAttendance,
  buildRegistrationIndex,
  dateKeyOf,
  formatCheckinTime,
  memberStatusOf,
  todayKey,
} from '@/lib/services/eventPassService';
import { formatBangkokDate } from '@/lib/services/dailyCheckinService';
import { byCreatedAtDesc, getPaymentSlipSnapshot, pickSlipFields } from '@/lib/services/paymentSlipSnapshot';
import { chosenFormatOf } from '@/lib/services/formatChangeService';
import {
  assertActivitiesStillAvailable,
  carriedMainActivity,
  claimRegistrationTurn,
  carriesPriorEntitlement,
  collectOtherActiveRegistrants,
  describeRegistrationSources,
  DuplicateRegistrationError,
  getRegistrationSummary,
} from '@/lib/services/registrationAddOnService';
import {
  assertSeatsForReactivatedSlip,
  countSlipSeatClaims,
  lockAndAssertSeats,
  SeatUnavailableError,
} from '@/lib/services/activitySeatService';
import { memberNoWhere } from '@/lib/memberRules';
import { effectiveProgramFormat, programPrice } from '@/lib/registrationRules';
import { fillBlankMemberFieldsFromRegistration } from '@/lib/services/memberRegistrationFillService';
import { slipTransferView } from '@/lib/slipTransfer';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

type ProgramCheckin = { programId: string; programName: string; date: string; dateKey: string; time: string };

/**
 * บัตรที่เช็คอินแล้วของแต่ละรายการลงทะเบียน แยกรายหลักสูตร-วันที่ (คนที่ลงหลายรายการรู้ว่าเช็คอินรายการไหนแล้ว)
 * todayTimes = เวลาเช็คอินบัตรใบแรกของวันนี้: คนที่ลงหลายวัน (เช่น เวิร์กช็อปเมื่อวาน การประชุมหลักวันนี้) ต้องเช็คอินได้ทุกวัน
 * withPassToday = มีบัตรที่ใช้ได้ของวันนี้ — ไม่มี = ไม่มีรายการของวันนี้ (เช่น ลงแค่เวิร์กช็อปเมื่อวาน) จึงไม่ต้องเช็คอินอีก
 * passDays = บัตรที่ใช้ได้ทุกใบ (หลักสูตร-วันที่) ให้หน้ารายชื่อดูการเข้าร่วมแยกรายวัน เช่น Main วันที่ 21 กับ 22
 */
async function loadProgramCheckins(attendanceIds: bigint[]) {
  const rows = await prisma.meeting_daily_checkins.findMany({
    where: { attendance_id: { in: attendanceIds }, checkin_status: { not: 'void' } },
    select: { attendance_id: true, program_id: true, program_name: true, checkin_date: true, checkin_time: true, checkin_status: true },
    orderBy: [{ checkin_date: 'asc' }, { checkin_time: 'asc' }],
  });
  const today = todayKey();
  const byAttendance = new Map<string, ProgramCheckin[]>();
  const todayTimes = new Map<string, Date | null>();
  const withPassToday = new Set<string>();
  const passDays = new Map<string, Array<{ programId: string; date: string }>>();
  for (const row of rows) {
    if (!row.attendance_id) continue;
    const key = row.attendance_id.toString();
    const dateKey = dateKeyOf(row.checkin_date);
    if (dateKey === today) withPassToday.add(key);
    const days = passDays.get(key) || [];
    days.push({ programId: row.program_id || 'main', date: dateKey });
    passDays.set(key, days);
    if (row.checkin_status !== 'attended') continue;
    if (dateKeyOf(row.checkin_date) === today && !todayTimes.has(key)) todayTimes.set(key, row.checkin_time);
    const list = byAttendance.get(key) || [];
    list.push({
      programId: row.program_id || 'main',
      programName: row.program_name || '',
      date: row.checkin_date.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }),
      dateKey,
      time: formatCheckinTime(row.checkin_time) || '',
    });
    byAttendance.set(key, list);
  }
  return { byAttendance, todayTimes, withPassToday, passDays };
}

/**
 * GET /api/admin/attendees
 * ดึงรายชื่อผู้ลงทะเบียน/ผู้เข้าร่วมประชุมทั้งหมดจากฐานข้อมูลจริง
 */
export async function GET(request: NextRequest) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const { searchParams } = new URL(request.url);
    const meetingId = searchParams.get('meetingId');
    const search = searchParams.get('search');

    // สิทธิ์ที่ถูกยกเลิกแล้ว (แอดมินยกเลิกรายการ / ยกเลิกสิทธิ์คูปอง) ไม่ใช่ผู้ลงทะเบียนอีกต่อไป
    const whereClause: any = { attendance_status: { not: 'Cancelled' } };
    if (meetingId && meetingId !== 'all') {
      whereClause.meeting_id = meetingId;
    }

    // 1. Fetch attendances from database
    const attendances: any[] = await (prisma as any).meeting_attendances.findMany({
      where: whereClause,
      include: {
        members: {
          select: {
            member_no: true,
            fullNameTh: true,
            fullNameEn: true,
            idLast4: true,
            email: true,
            mobile: true,
            workplace: true,
            membership_type: true,
            membership_status: true,
          },
        },
        meetings: {
          select: {
            meeting_id: true,
            meeting_name: true,
            meeting_date: true,
            base_price: true,
          },
        },
      },
      orderBy: [
        { checkin_time: 'desc' },
        { attendance_id: 'desc' },
      ],
    });

    // 2. Fetch payment slips to map payment status & ticket info
    let slips: any[] = [];
    let rawSlips: any[] = [];
    if ((prisma as any).payment_slips) {
      const snapshot = (await getPaymentSlipSnapshot())
        .filter((s) => !meetingId || meetingId === 'all' || s.meeting_id === meetingId)
        .sort(byCreatedAtDesc);
      slips = pickSlipFields(snapshot, [
        'slip_id',
        'meeting_id',
        'member_no',
        'guest_name',
        'guest_email',
        'guest_phone',
        'ticket_code',
        'amount',
        'status',
        'rejection_reason',
        'transfer_date',
        'transfer_time',
        'transfer_at',
        'is_member',
        'selected_activities',
      ]);
      rawSlips = slips;
      slips = filterPrimarySlips(slips);
    }
    // ผู้ที่ลงทะเบียนหลายรายการ (เช่น ต่างบริษัท หรือรายบุคคล + กลุ่ม) แสดงหลักสูตรรวมจากทุกรายการที่อนุมัติแล้ว
    // แยกดัชนีตามรอบการประชุม เพื่อไม่ให้หลักสูตรของรอบอื่นปนเข้ามา (กรณีเลือกดูทุกรอบ)
    const slipsByMeeting = new Map<string, any[]>();
    for (const s of rawSlips) {
      const list = slipsByMeeting.get(s.meeting_id) || [];
      list.push(s);
      slipsByMeeting.set(s.meeting_id, list);
    }
    // ค่ารูปแบบของแต่ละหลักสูตร (ใช้หาว่ารูปแบบที่เลือกอยู่ในรายการไหน) ดึงครั้งเดียวต่อรอบ ไม่แนบไปกับทุกแถวผู้เข้าร่วม
    const meetingActivities = new Map(
      (
        await prisma.meetings.findMany({
          where: { meeting_id: { in: [...new Set(attendances.map((a: any) => a.meeting_id as string))] } },
          select: { meeting_id: true, activities: true },
        })
      ).map((m) => [m.meeting_id, m.activities] as const)
    );
    const registrationIndexes = new Map(
      [...slipsByMeeting.entries()].map(([id, list]) => [id, buildRegistrationIndex(list)] as const)
    );

    // Fetch sponsor group members to enrich ticket_code & slip matching
    let sponsorGroupMembers: any[] = [];
    try {
      if ((prisma as any).sponsor_group_members) {
        sponsorGroupMembers = await (prisma as any).sponsor_group_members.findMany({
          where: meetingId && meetingId !== 'all' ? { meeting_id: meetingId } : {},
        });
      }
    } catch (e) {
      console.warn('Could not query sponsor_group_members:', e);
    }

    const matchSlip = buildSlipMatcher(slips, sponsorGroupMembers);

    // รายการที่ยกเลิกแล้วย้ายไปลงรายการใหม่ (เช่น ยกเลิก Main ไปลง WS): ผูกกับรหัสของรายการใหม่
    // ใช้คงชื่อไว้ในรายชื่อหลักสูตรเดิมพร้อมหมายเหตุ ไม่นับรายได้และไม่ออกบัตร (สลิปเดิมเป็นสถานะยกเลิก)
    const movedSlipsByTicket = new Map<string, typeof rawSlips>();
    for (const s of rawSlips) {
      if (s.status !== 'cancelled') continue;
      const payload = parseActivities(s.selected_activities);
      const target = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload.replacedByTicketCode : null;
      if (!target) continue;
      const key = `${s.meeting_id}_${target}`;
      movedSlipsByTicket.set(key, [...(movedSlipsByTicket.get(key) || []), s]);
    }

    // 3. Deduplicate attendances (Filter out ghost non-member records if a member record already exists, or if duplicate non-member rows exist)
    const memberAttendanceKeys = new Set<string>();
    const seenNonMemberKeys = new Set<string>();
    const ghostAttendanceIdsToDelete: any[] = [];

    // Index all member attendances in this meeting
    attendances.forEach((att: any) => {
      if (att.member_no && att.members) {
        if (att.members.email) memberAttendanceKeys.add(`${att.meeting_id}_${att.members.email.trim().toLowerCase()}`);
        if (att.members.mobile) memberAttendanceKeys.add(`${att.meeting_id}_${att.members.mobile.trim()}`);
        if (att.members.fullNameTh) memberAttendanceKeys.add(`${att.meeting_id}_${att.members.fullNameTh.trim()}`);
      }
    });

    const cleanAttendances = attendances.filter((att: any) => {
      if (att.member_no && att.members) return true;

      // Non-member attendance check
      const attEmail = att.attendee_email?.trim()?.toLowerCase() || '';
      const attPhone = att.attendee_phone?.trim() || '';
      const attName = att.attendee_name?.trim() || '';

      // If matches an existing member attendance in the same meeting, this is a ghost duplicate
      if (
        (attEmail && memberAttendanceKeys.has(`${att.meeting_id}_${attEmail}`)) ||
        (attPhone && attName && memberAttendanceKeys.has(`${att.meeting_id}_${attPhone}`))
      ) {
        ghostAttendanceIdsToDelete.push(att.attendance_id);
        return false;
      }

      // Check duplicate non-member in same meeting
      const nonMemKey = `${att.meeting_id}_${attEmail || (attName + '_' + attPhone)}`;
      if (seenNonMemberKeys.has(nonMemKey)) {
        ghostAttendanceIdsToDelete.push(att.attendance_id);
        return false;
      }
      seenNonMemberKeys.add(nonMemKey);
      return true;
    });

    // Prune ghost attendance IDs if any found in background
    if (ghostAttendanceIdsToDelete.length > 0) {
      (prisma as any).meeting_attendances.deleteMany({
        where: {
          attendance_id: { in: ghostAttendanceIdsToDelete },
        },
      }).catch((e: any) => console.warn('Pruning ghost attendances:', e));
    }

    // บัตรที่เจ้าหน้าที่สแกนเช็คอินแล้ว (รายหลักสูตร-วันที่) ใช้ส่งออกรายชื่อผู้เข้าร่วมจริงแยกตามโปรแกรม
    const today = todayKey();
    const {
      byAttendance: checkinsByAttendance,
      todayTimes: todayCheckinTimes,
      withPassToday,
      passDays,
    } = await loadProgramCheckins(
      cleanAttendances.map((att: any) => att.attendance_id)
    );

    // 4. Format attendee items
    const formattedAttendees = cleanAttendances.map((att: any) => {
      const isMember = !!att.members;
      const mem = att.members;

      // Find matching payment slip
      const matchingSlip: any = matchSlip(att);

      const nameTh = isMember ? mem?.fullNameTh || 'สมาชิก' : att.attendee_name || 'ผู้สมัครทั่วไป';
      let nameEn = isMember ? mem?.fullNameEn || '' : '';
      const email = isMember ? mem?.email || '' : att.attendee_email || '';
      const phone = isMember ? mem?.mobile || '' : att.attendee_phone || '';
      // สมาชิก: ใช้หน่วยงานที่กรอกในฟอร์มลงทะเบียนครั้งนี้ก่อน หากไม่มีจึงใช้ข้อมูลจากทะเบียนสมาชิก
      let slipWorkplace = '';
      if (isMember && matchingSlip?.selected_activities) {
        let slipAct = matchingSlip.selected_activities;
        if (typeof slipAct === 'string') {
          try {
            slipAct = JSON.parse(slipAct);
          } catch {
            slipAct = null;
          }
        }
        if (slipAct && typeof slipAct === 'object' && !Array.isArray(slipAct)) {
          slipWorkplace = slipAct.workplace || slipAct.memberPayload?.workplace || '';
        }
      }
      const workplace = isMember ? att.workplace || slipWorkplace || mem?.workplace || '' : att.workplace || '';
      const id4Digits = isMember ? mem?.idLast4 || phone.slice(-4) : phone.slice(-4);
      const code = isMember ? mem?.member_no || '' : `G-${att.attendance_id.toString().padStart(4, '0')}`;

      // Ticket and Payment details
      let paymentStatus: 'paid' | 'pending' | 'rejected' | 'unpaid' = 'unpaid';
      if (att.attendance_status === 'Registered' || att.attendance_status === 'Attended') {
        // หากได้รับการอนุมัติสิทธิ์แล้ว ให้คงสถานะชำระแล้ว (paid) ไว้เสมอ
        paymentStatus = 'paid';
      } else if (matchingSlip) {
        if (matchingSlip.status === 'approved') paymentStatus = 'paid';
        else if (matchingSlip.status === 'pending') paymentStatus = 'pending';
        else if (matchingSlip.status === 'rejected') paymentStatus = 'rejected';
      } else if (att.attendance_status === 'Rejected') {
        paymentStatus = 'rejected';
      } else if (att.attendance_status === 'Pending_Payment' || att.attendance_status === 'Non-Member-Pending') {
        paymentStatus = 'pending';
      }

      const ticketCode = matchingSlip?.ticket_code || `TSRM-${att.meeting_id}-${code || att.attendance_id}`;
      const ticketType = isMember
        ? `${mem?.membership_type === 'Lifelong' ? 'สมาชิกตลอดชีพ' : 'สมาชิกสามัญ'}`
        : 'บุคคลทั่วไป';

      const isCheckedIn = att.checkin_time !== null || att.attendance_status === 'Attended';
      const checkInTimeFormatted = att.checkin_time
        ? new Date(att.checkin_time).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) + ' น.'
        : undefined;
      // เช็คอินแบบเด็ดขาด (ไม่มีบัตร) บันทึกเฉพาะเวลาเข้างาน จึงดูจากวันที่ของเวลานั้นด้วย
      const attKey = att.attendance_id.toString();
      const checkedInToday =
        todayCheckinTimes.has(attKey) || (!!att.checkin_time && formatBangkokDate(att.checkin_time) === today);
      const todayCheckinTime = todayCheckinTimes.has(attKey) ? todayCheckinTimes.get(attKey) : att.checkin_time;

      const attendeeMatch = {
        memberNo: att.member_no,
        email: email || att.attendee_email,
        phone: phone || att.attendee_phone,
      };
      const programs: AttendeeProgram[] = matchingSlip ? extractAttendeePrograms(matchingSlip.selected_activities, attendeeMatch) : [];
      // รหัสของทุกรายการที่อนุมัติแล้วของคนนี้ (รายการลงเพิ่ม / ลงแยก / หลายบริษัท) ให้ค้นด้วยรหัสใดก็เจอ เหมือนหน้าประวัติการลงทะเบียน
      const ticketCodes = new Set<string>(matchingSlip?.ticket_code ? [matchingSlip.ticket_code] : []);
      const approvedRegs = registrationIndexes.get(att.meeting_id)?.find(att) || [];
      for (const reg of approvedRegs) {
        if (reg.ticketCode) ticketCodes.add(reg.ticketCode);
        for (const prog of reg.programs) {
          if (!programs.some((p) => (prog.id && p.id === prog.id) || (!!prog.name && p.name === prog.name))) programs.push(prog);
        }
      }
      // บุคคลทั่วไปไม่มีทะเบียนสมาชิก ชื่อภาษาอังกฤษจึงอยู่ในข้อมูลที่กรอกตอนลงทะเบียน (สลิป)
      // สลิปที่จับคู่ได้อาจเป็นรายการลงเพิ่มที่ไม่มีชื่อ จึงหาต่อจากสลิปอื่นในรอบเดียวกันที่มีคนนี้อยู่
      if (!nameEn) nameEn = findAttendeeNameEn(matchingSlip, slipsByMeeting.get(att.meeting_id) || [], attendeeMatch);
      // รูปแบบที่เลือกเป็นของการประชุมหลัก: ใช้รายการที่มีการประชุมหลักจากทุกรายการที่อนุมัติแล้ว (กฎเดียวกับบัตรเข้างาน)
      // ถ้าใช้แค่รายการที่จับคู่ได้ ผู้ที่มีหลายรายการ (เช่น ลงเวิร์กช็อปแยก) จะแสดงการประชุมหลักผิดรูปแบบ
      const attendanceType = chosenFormatOf(
        approvedRegs,
        meetingActivities.get(att.meeting_id),
        matchingSlip ? extractAttendanceType(matchingSlip.selected_activities, attendeeMatch) : 'onsite'
      );

      const sameProgram = (a: AttendeeProgram, b: AttendeeProgram) => (!!a.id && a.id === b.id) || (!!a.name && a.name === b.name);
      const movedPrograms: Array<{ id: string; name: string; note: string }> = [];
      const movedSlips = matchingSlip?.ticket_code ? movedSlipsByTicket.get(`${att.meeting_id}_${matchingSlip.ticket_code}`) || [] : [];
      for (const old of movedSlips) {
        const oldPrograms = extractAttendeePrograms(old.selected_activities, attendeeMatch);
        const targets = programs.filter((p) => !oldPrograms.some((o) => sameProgram(o, p)));
        const note = `ย้ายไปลง ${targets.map((p) => p.name || p.id).join(', ') || 'รายการใหม่'}`;
        for (const prog of oldPrograms) {
          if (!programs.some((p) => sameProgram(p, prog)) && !movedPrograms.some((p) => sameProgram(p, prog))) {
            movedPrograms.push({ id: prog.id, name: prog.name, note });
          }
        }
      }
      // หลักสูตรที่แอดมินยกเลิกหรือย้ายออก (เช่น โอนสิทธิ์ให้ผู้อื่น, ย้ายไปลงหลักสูตรอื่น): คงชื่อไว้ในรายชื่อหลักสูตรนั้นพร้อมหมายเหตุ
      // รายการกลุ่มเก็บไว้ที่ผู้เข้าร่วมแต่ละคน รายบุคคลเก็บไว้ที่ระดับบนของรายการ
      if (matchingSlip) {
        const parsed = parseActivities(matchingSlip.selected_activities);
        const person = isGroupActivities(parsed)
          ? findGroupPerson(parsed, attendeeMatch)
          : parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed
            : null;
        for (const c of Array.isArray(person?.cancelledPrograms) ? person.cancelledPrograms : []) {
          const prog = { id: String(c?.id || ''), name: String(c?.name || '') };
          if ((prog.id || prog.name) && !programs.some((p) => sameProgram(p, prog)) && !movedPrograms.some((p) => sameProgram(p, prog))) {
            movedPrograms.push({ ...prog, note: String(c?.note || 'ยกเลิก') });
          }
        }
      }

      return {
        id: att.attendance_id.toString(),
        code,
        programs,
        ...(movedPrograms.length > 0 ? { movedPrograms } : {}),
        attendanceType,
        nameTh,
        nameEn,
        id4Digits,
        email,
        phone,
        workplace,
        memberType: isMember ? (mem?.membership_type === 'Lifelong' ? 'สมาชิกตลอดชีพ' : 'สมาชิกสามัญ') : 'บุคคลทั่วไป',
        ticketType,
        ticketCode,
        ticketCodes: [...ticketCodes],
        companyName: att.sponsor_company_name || '',
        slipId: matchingSlip?.slip_id || null,
        rejectionReason: matchingSlip?.rejection_reason || null,
        meetingId: att.meeting_id,
        meetingTitle: att.meetings?.meeting_name || att.meeting_id,
        registeredDate: (matchingSlip ? slipTransferView(matchingSlip).transferDate : '') || (att.meetings?.meeting_date ? new Date(att.meetings.meeting_date).toLocaleDateString('th-TH') : '10 มี.ค. 2569'),
        paymentStatus,
        checkInStatus: (isCheckedIn ? 'checked_in' : 'not_checked_in') as 'checked_in' | 'not_checked_in',
        checkInTime: checkInTimeFormatted,
        checkedInToday,
        todayCheckInTime: checkedInToday ? formatCheckinTime(todayCheckinTime) || undefined : undefined,
        hasPassToday: withPassToday.has(attKey),
        passDays: passDays.get(attKey) || [],
        checkInDateKey: att.checkin_time ? formatBangkokDate(att.checkin_time) : undefined,
        programCheckins: checkinsByAttendance.get(att.attendance_id.toString()) || [],
      };
    });

    // Apply text search if requested
    let result = formattedAttendees;
    if (search) {
      result = result.filter((a) => matchesAttendeeSearch(a, search));
    }

    return NextResponse.json({
      success: true,
      data: result,
      total: result.length,
    });
  } catch (error: any) {
    console.error('Error fetching admin attendees:', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลผู้เข้าร่วม' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/attendees
 * บันทึกผู้เข้าร่วมประชุมลงฐานข้อมูลจริง (ลงทะเบียนโดยแอดมิน)
 */
/** ยอดลงทะเบียนจากราคาที่ตั้งไว้ในการประชุม (ใช้เมื่อหน้าแอดมินไม่ได้ส่งยอดมา) */
async function meetingRegistrationAmount(
  meetingId: string,
  programs: AttendeeProgram[],
  who: { isMember: boolean; format: 'onsite' | 'online'; fellow: boolean }
): Promise<number> {
  const meeting = await prisma.meetings.findUnique({
    where: { meeting_id: meetingId },
    select: { pricing_tiers: true, base_price: true, activities: true },
  });
  if (!meeting) return 0;
  const meetingActs: any[] = Array.isArray(meeting.activities) ? (meeting.activities as any[]) : [];
  const list = programs.length > 0 ? programs : [{ id: 'main', name: '' }];
  return list.reduce((sum, p: any) => {
    const act = meetingActs.find((a) => String(a?.id) === String(p.id)) || (p.id === 'main' ? { id: 'main', type: 'main' } : null);
    if (!act) return sum;
    const requested = p.format === 'online' || p.format === 'onsite' ? p.format : who.format;
    return sum + programPrice(act, meeting, who.isMember, effectiveProgramFormat(act, requested), { fellow: who.fellow });
  }, 0);
}

async function handlePOST(request: NextRequest) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = cleanNameFields(await request.json());
    const {
      meetingId,
      nameTh,
      nameEn,
      phone,
      email,
      workplace,
      memberType,
      ticketType,
      paymentStatus = 'pending',
      checkInNow = false,
      amount,
      programs = [],
      position,
      memberNo,
      isFellow = false,
      slipUrl,
      isFree = false,
      isPayLater = false,
      attendanceType,
      overrideSeatLimit = false,
    } = body;
    // แอดมินลงเกินจำนวนที่นั่งของเวิร์กช็อป (รายการพิเศษที่ได้รับอนุญาต): ไม่ตรวจที่นั่งคงเหลือ
    const seatOverride = overrideSeatLimit === true;
    const attendFormat: 'onsite' | 'online' = attendanceType === 'online' ? 'online' : 'onsite';
    // แอดมินลงทะเบียนให้ฟรี: ยอด 0 บาทและถือว่าชำระแล้วเสมอ
    const freeReg = isFree === true;
    // ชำระภายหลัง: ยังไม่มีสลิป อนุมัติสิทธิ์ทันทีเป็น "ลงทะเบียนแล้ว รอชำระเงิน" (สลิป approved + PAY_LATER)
    const payLaterReg = !freeReg && isPayLater === true;
    const finalPaymentStatus = freeReg ? 'paid' : payLaterReg ? 'pending' : paymentStatus;

    // แอดมินไม่บังคับกรอกข้อมูล บังคับเฉพาะรอบการประชุม
    const cleanName = String(nameTh || '').trim() || null;
    const cleanEmail = String(email || '').trim() || null;
    const cleanPhone = String(phone || '').trim() || null;
    if (!meetingId) {
      return NextResponse.json(
        { success: false, error: 'ข้อมูลไม่ครบถ้วน: กรุณาระบุรอบการประชุม' },
        { status: 400 }
      );
    }

    // ผูกกับสมาชิกด้วย member_no เท่านั้น ตรวจจากฐานข้อมูลอีกครั้ง ไม่เชื่อข้อมูลจากหน้าเว็บ
    const rawMemberNo = String(memberNo || '').trim();
    let linkedMember: { member_no: string; membership_status: string | null } | null = null;
    if (rawMemberNo) {
      linkedMember = await prisma.member.findFirst({
        where: memberNoWhere(rawMemberNo),
        select: { member_no: true, membership_status: true },
      });
      if (!linkedMember) {
        return NextResponse.json({ success: false, error: `ไม่พบเลขสมาชิก ${rawMemberNo} ในระบบ` }, { status: 404 });
      }
    }
    const linkedStatus = String(linkedMember?.membership_status || '').toLowerCase().trim();
    const isActiveMember = Boolean(linkedMember) && (linkedStatus === '' || linkedStatus === 'active');
    if (attendFormat === 'online' && !isActiveMember) {
      return NextResponse.json(
        { success: false, error: ONLINE_MEMBERS_ONLY_MESSAGE, code: 'ONLINE_MEMBERS_ONLY' },
        { status: 400 }
      );
    }

    const activities = (Array.isArray(programs) ? programs : [])
      .map((p: any) => ({
        id: String(p?.id ?? ''),
        name: String(p?.name ?? ''),
        // รูปแบบรายหลักสูตร (เวิร์กช็อปออนไซต์อย่างเดียวคงเป็นออนไซต์) แบบเดียวกับฟอร์มลงทะเบียน
        ...(p?.format === 'online' || p?.format === 'onsite' ? { format: p.format } : {}),
      }))
      .filter((p: AttendeeProgram) => p.id || p.name);

    // ลงทะเบียนไว้แล้ว (จากบริษัทใดหรือช่องทางใดก็ได้): เพิ่มได้เฉพาะกิจกรรมที่ยังไม่ได้ลง
    // สมาชิกเทียบเลขสมาชิก บุคคลทั่วไปเทียบอีเมล
    const identity = linkedMember ? { memberNo: linkedMember.member_no } : cleanEmail ? { email: cleanEmail } : null;
    const prior = identity ? await getRegistrationSummary(meetingId, identity) : null;
    if (prior?.registered) {
      const who = linkedMember ? `สมาชิกเลขที่ ${linkedMember.member_no}` : `อีเมล ${cleanEmail}`;
      const via = describeRegistrationSources(prior.sources);
      if (activities.length === 0) {
        return NextResponse.json(
          { success: false, error: `${who} ลงทะเบียนการประชุมรอบนี้แล้ว${via ? ` (${via})` : ''} กรุณาเลือกกิจกรรมที่ต้องการลงเพิ่ม` },
          { status: 409 }
        );
      }
      const registeredIds = new Set(prior.registeredActivities.map((a) => a.id));
      const duplicated = activities.filter((a: AttendeeProgram) => registeredIds.has(a.id));
      if (duplicated.length > 0) {
        return NextResponse.json(
          {
            success: false,
            error: `${who} ลงทะเบียนกิจกรรมนี้ไว้แล้ว: ${duplicated.map((a: AttendeeProgram) => a.name || a.id).join(', ')}${via ? ` (${via})` : ''}`,
            code: 'DUPLICATE_REGISTRATION',
          },
          { status: 409 }
        );
      }
    }

    // สิทธิ์เข้าร่วมเดิมของคนนี้ (สมาชิก 1 คนมีได้ 1 แถวต่อรอบ บุคคลทั่วไปใช้แถวเดิมของอีเมลเดียวกัน) ใช้ต่อแทนการสร้างใหม่
    const existingAttendance = linkedMember
      ? await prisma.meeting_attendances.findFirst({
          where: { meeting_id: meetingId, member_no: linkedMember.member_no },
        })
      : cleanEmail
        ? await prisma.meeting_attendances.findFirst({
            where: { meeting_id: meetingId, member_no: null, attendee_email: { equals: cleanEmail, mode: 'insensitive' } },
            orderBy: { attendance_id: 'asc' },
          })
        : null;
    // ลงเพิ่มให้ผู้ที่ลงทะเบียนไว้แล้ว: เป็นรายการแยกจากรายการเดิม และใส่การประชุมหลักเดิมที่ไม่มีรายการชำระเงินติดไป
    const carriedMain =
      prior?.registered && prior.originalKind === 'attendance'
        ? carriedMainActivity(
            prior,
            await prisma.meetings.findUnique({ where: { meeting_id: meetingId }, select: { activities: true, meeting_name: true } }),
            activities.map((a: AttendeeProgram) => a.id)
          )
        : null;
    const cleanNameEn = String(nameEn || '').trim();
    const selectedActivities =
      activities.length > 0 || position || isFellow || freeReg || cleanNameEn || attendFormat === 'online'
        ? {
            attendanceType: attendFormat,
            activities: carriedMain ? [carriedMain, ...activities] : activities,
            // meeting_attendances ไม่มีคอลัมน์ชื่อภาษาอังกฤษ จึงเก็บไว้ในสลิปแบบเดียวกับฟอร์มลงทะเบียน
            ...(cleanNameEn ? { nameEn: cleanNameEn } : {}),
            ...(prior?.registered ? { isSeparateFromPrior: true, priorTicketCode: prior.originalTicketCode } : {}),
            position: position || null,
            memberType,
            ticketType,
            ...(isFellow ? { isFellow: true, priceTier: 'fellow' } : {}),
            ...(freeReg ? { isFree: true } : {}),
            ...(seatOverride ? { seatOverride: true } : {}),
          }
        : null;
    // ยอดจากหน้าแอดมิน (คิดจากราคาที่ตั้งตอนสร้างการประชุม) ไม่ได้ส่งมา: คิดใหม่จากราคาการประชุม ไม่มีราคาฝังในโค้ด
    const parsedAmount = amount === undefined || amount === null || amount === '' ? NaN : Number(amount);
    const slipAmount = freeReg
      ? 0
      : Number.isFinite(parsedAmount) && parsedAmount >= 0
        ? parsedAmount
        : await meetingRegistrationAmount(meetingId, activities, {
            isMember: isActiveMember,
            format: attendFormat,
            fellow: isFellow === true,
          });

    // สร้างสลิปเสมอ (ทั้งสถานะ paid และ pending) เพื่อให้การลงทะเบียนบันทึกรูปแบบเดียวกับระบบอื่นๆ
    const canCreateSlip = Boolean((prisma as any).payment_slips);

    const hasUploadedSlip = !freeReg && !payLaterReg && Boolean(slipUrl && String(slipUrl).trim());
    // กำหนด status ของสลิปตามสถานะการชำระเงินจริง
    const slipStatus = finalPaymentStatus === 'paid' || payLaterReg ? 'approved' : 'pending';

    const { attendance, ticketCode } = await prisma.$transaction(async (tx: any) => {
      // ตรวจที่นั่งเวิร์กช็อปที่จำกัดจำนวน (นับเฉพาะรายการที่มีสลิป)
      if (canCreateSlip && selectedActivities && !seatOverride) {
        const meeting = await tx.meetings.findUnique({ where: { meeting_id: meetingId }, select: { activities: true } });
        const requested = countSlipSeatClaims({ selected_activities: selectedActivities }, meeting?.activities);
        await lockAndAssertSeats(tx, meetingId, requested, { meetingActivities: meeting?.activities });
      }

      // บันทึกพร้อมกับรายการอื่น: ต่อคิวตามเวลาที่ระบบได้รับ แล้วตรวจซ้ำกับรายการที่มาก่อน
      const receivedAt = await claimRegistrationTurn(tx, meetingId);
      if (identity) {
        await assertActivitiesStillAvailable(tx, meetingId, [
          {
            label: linkedMember ? `สมาชิกเลขที่ ${linkedMember.member_no}` : `อีเมล ${cleanEmail}`,
            ...identity,
            activityIds: activities.map((a: AttendeeProgram) => a.id).filter(Boolean),
          },
        ]);
      }

      // 1. Create meeting_attendances record (หรือใช้แถวเดิมของคนนี้ เมื่อลงกิจกรรมเพิ่ม)
      let created: any;
      let code: string;
      if (existingAttendance) {
        const reactivate = ['Cancelled', 'Rejected'].includes(existingAttendance.attendance_status || '');
        created = await tx.meeting_attendances.update({
          where: { attendance_id: existingAttendance.attendance_id },
          data: {
            ...(reactivate ? { attendance_status: 'Registered' } : {}),
            ...(checkInNow ? { attendance_status: 'Attended', checkin_time: existingAttendance.checkin_time || new Date() } : {}),
          },
        });
        // แยกรหัสรายการจากรายการเดิมของแถวเดียวกัน
        const baseCode = adminRegistrationTicketCode(created.attendance_id);
        const sameBase = await tx.payment_slips.count({
          where: {
            meeting_id: meetingId,
            OR: [{ ticket_code: baseCode }, { ticket_code: { startsWith: `${baseCode}-` } }],
          },
        });
        code = sameBase > 0 ? `${baseCode}-${sameBase + 1}` : baseCode;
      } else {
        created = await tx.meeting_attendances.create({
          data: {
            meeting_id: meetingId,
            member_no: linkedMember?.member_no ?? null,
            attendee_name: cleanName,
            attendee_email: cleanEmail,
            attendee_phone: cleanPhone,
            workplace: String(workplace || '').trim() || null,
            attendance_status: checkInNow ? 'Attended' : 'Registered',
            checkin_time: checkInNow ? new Date() : null,
          },
        });
        code = adminRegistrationTicketCode(created.attendance_id);
      }

      // 2. Create payment slip record (ทั้ง paid และ pending)
      if (canCreateSlip) {
        await tx.payment_slips.create({
          data: {
            created_at: receivedAt,
            meeting_id: meetingId,
            member_no: linkedMember?.member_no ?? null,
            guest_name: cleanName,
            guest_email: cleanEmail,
            guest_phone: cleanPhone,
            guest_workplace: String(workplace || '').trim() || null,
            is_member: isActiveMember,
            ticket_code: code,
            amount: slipAmount,
            selected_activities: selectedActivities ?? undefined,
            bank: freeReg
              ? 'ลงทะเบียนฟรีโดยแอดมิน'
              : payLaterReg
                ? 'ชำระเงินภายหลัง'
                : hasUploadedSlip ? 'โอนเงิน' : 'ลงทะเบียนโดยแอดมิน',
            transfer_date: new Date().toLocaleDateString('th-TH'),
            transfer_time: new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }),
            slip_url: payLaterReg ? 'PAY_LATER' : hasUploadedSlip ? String(slipUrl).trim() : '/admin-registered.png',
            status: slipStatus,
            reviewed_by: slipStatus === 'approved' ? `Admin: ${session.username || 'admin'}` : null,
            reviewed_at: slipStatus === 'approved' ? new Date() : null,
          },
        });
      }

      // ช่องที่ทะเบียนสมาชิกยังว่าง → บันทึกค่าที่แอดมินกรอก (ระบบกลาง)
      if (linkedMember) {
        await fillBlankMemberFieldsFromRegistration(
          tx,
          { nameEn: cleanNameEn, email: cleanEmail, workplace, position },
          linkedMember.member_no,
          { allowEmail: true }
        );
      }

      return { attendance: created, ticketCode: code };
    }, { timeout: 30000 }); // รอคิวเมื่อมีหลายรายการส่งพร้อมกัน

    return NextResponse.json({
      success: true,
      data: {
        id: attendance.attendance_id.toString(),
        ticketCode,
        message: 'บันทึกการลงทะเบียนสำเร็จ',
      },
    });
  } catch (error: any) {
    if (error instanceof SeatUnavailableError) {
      return NextResponse.json(
        { success: false, error: error.message, code: 'SEATS_UNAVAILABLE' },
        { status: 409 }
      );
    }
    if (error instanceof DuplicateRegistrationError) {
      return NextResponse.json(
        { success: false, error: error.message, code: 'DUPLICATE_REGISTRATION' },
        { status: 409 }
      );
    }
    console.error('Error creating attendee registration:', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการบันทึกข้อมูล' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/admin/attendees
 * อัปเดตสถานะการเช็คอิน (Toggle Check-in / Check-out) หรือ ปรับปรุงสถานะการชำระเงิน (paid / pending / rejected)
 */
async function handlePATCH(request: NextRequest) {
  const session = getAdminSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = cleanNameFields(await request.json());
    const { attendanceId, action, paymentStatus, rejectionReason, slipId: requestedSlipId } = body;
    // เช็คอิน/ยกเลิกเฉพาะรายการ (คนที่ลงหลายรายการ) ไม่ส่ง = บัตรทุกใบของวันนี้
    const programId = typeof body.programId === 'string' && body.programId.trim() ? body.programId.trim() : undefined;

    if (!attendanceId) {
      return NextResponse.json(
        { success: false, error: 'attendanceId is required' },
        { status: 400 }
      );
    }

    const attId = BigInt(attendanceId);

    const existing = await (prisma as any).meeting_attendances.findUnique({
      where: { attendance_id: attId },
      include: {
        members: true,
      },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบรายการผู้เข้าร่วมประชุมนี้' },
        { status: 404 }
      );
    }

    // Handle Payment Status Update Action
    if (paymentStatus || action === 'update_payment_status') {
      const targetPaymentStatus = paymentStatus as 'paid' | 'pending' | 'rejected';

      // Find corresponding payment slip
      const slipWhereOr: any[] = [];
      if (existing.member_no) slipWhereOr.push({ member_no: existing.member_no });
      if (existing.attendee_email) slipWhereOr.push({ guest_email: existing.attendee_email });
      if (existing.attendee_phone) slipWhereOr.push({ guest_phone: existing.attendee_phone });

      // ใช้รายการที่แสดงอยู่บนแถวนี้ (หน้าจอส่งรหัสมา) — ไม่เช่นนั้นใช้รายการหลักล่าสุดของคนนี้
      // ไม่ใช้รายการลงเพิ่ม/ลงแยก ซึ่งไม่ได้แสดงบนแถว เพื่อไม่ให้เปลี่ยนสถานะผิดรายการ
      const requestedSlip = requestedSlipId
        ? await (prisma as any).payment_slips.findFirst({
            where: { slip_id: String(requestedSlipId), meeting_id: existing.meeting_id, status: { not: 'cancelled' } },
          })
        : null;
      const slip =
        requestedSlip ||
        (slipWhereOr.length > 0 && (prisma as any).payment_slips
          ? filterPrimarySlips(
              await (prisma as any).payment_slips.findMany({
                where: {
                  meeting_id: existing.meeting_id,
                  // รายการที่ยกเลิกและคืนสิทธิ์แล้ว เปลี่ยนสถานะกลับไม่ได้
                  status: { not: 'cancelled' },
                  OR: slipWhereOr,
                },
                orderBy: { created_at: 'desc' },
              })
            )[0] || null
          : null);

      // รายการที่ถูกปฏิเสธคืนที่นั่งไปแล้ว: เปลี่ยนกลับได้เฉพาะเมื่อเวิร์กช็อปยังมีที่นั่งเหลือ
      if (slip?.status === 'rejected' && targetPaymentStatus !== 'rejected') {
        try {
          await assertSeatsForReactivatedSlip(slip);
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

      // ผู้ที่ยังมีรายการลงทะเบียนอื่นที่มีผลอยู่ (เช่น ลงเพิ่มต่างบริษัท) หรือมีสิทธิ์เดิมจากโควต้าติดมากับรายการนี้
      // ปฏิเสธ/ย้อนเฉพาะรายการนี้ ไม่ลดสิทธิ์เข้าร่วมของคนนั้น
      const keepAttendance =
        targetPaymentStatus !== 'paid' &&
        Boolean(slip) &&
        (carriesPriorEntitlement(slip.selected_activities) ||
          (await collectOtherActiveRegistrants(existing.meeting_id, slip.slip_id)).has({
            memberNo: existing.member_no,
            email: existing.attendee_email || existing.members?.email,
          }));

      let nextAttendanceStatus = existing.attendance_status;
      if (targetPaymentStatus === 'paid') {
        nextAttendanceStatus = existing.checkin_time ? 'Attended' : 'Registered';
      } else if (keepAttendance) {
        nextAttendanceStatus = existing.attendance_status;
      } else if (targetPaymentStatus === 'rejected') {
        nextAttendanceStatus = 'Rejected';
      } else if (targetPaymentStatus === 'pending') {
        nextAttendanceStatus = 'Pending_Payment';
      }

      await (prisma as any).meeting_attendances.update({
        where: { attendance_id: attId },
        data: {
          attendance_status: nextAttendanceStatus,
        },
      });

      // Update corresponding payment slip
      if (slip) {
        const slipStatus = targetPaymentStatus === 'paid' ? 'approved' : targetPaymentStatus;
        await (prisma as any).payment_slips.update({
          where: { slip_id: slip.slip_id },
          data: {
            status: slipStatus,
            rejection_reason: targetPaymentStatus === 'rejected' ? (rejectionReason || 'ผู้ดูแลระบบปฏิเสธการชำระเงิน') : null,
            reviewed_by: session.username || 'Admin',
            reviewed_at: new Date(),
          },
        });
      }

      return NextResponse.json({
        success: true,
        data: {
          id: existing.attendance_id.toString(),
          paymentStatus: targetPaymentStatus,
          attendanceStatus: nextAttendanceStatus,
          message: `อัปเดตสถานะการชำระเงินเป็น "${targetPaymentStatus === 'paid' ? 'ชำระแล้ว' : targetPaymentStatus === 'rejected' ? 'สลิปถูกปฏิเสธ' : 'รอชำระ'}" สำเร็จ`,
        },
      });
    }

    // เช็คอิน/ยกเลิก: ใช้บัตรรายวันและเงื่อนไขเดียวกับเจ้าหน้าที่ — action 'force_checkin' คือเช็คอินแบบเด็ดขาด
    const isCheckIn =
      action === 'checkin' || action === 'force_checkin' ? true : action === 'checkout' ? false : existing.checkin_time === null;
    const id = attId.toString();
    // รายการที่เช็คอินแล้วหลังกดปุ่ม ให้หน้ารายชื่ออัปเดตว่าเช็คอินรายการไหนโดยไม่ต้องโหลดใหม่
    const programCheckinsNow = async () => (await loadProgramCheckins([attId])).byAttendance.get(id) || [];

    if (!isCheckIn) {
      const undo = await adminUndoCheckInAttendance(attId, existing.meeting_id, programId);
      if (undo.status === 'refused') {
        return NextResponse.json({ success: false, error: undo.message }, { status: 409 });
      }
      const programCheckins = await programCheckinsNow();
      return NextResponse.json({
        success: true,
        data: undo.stillCheckedIn
          ? {
              id,
              result: 'undone',
              checkInStatus: 'checked_in',
              checkInTime: formatCheckinTime(undo.checkinTime) || undefined,
              // ยกเลิกเฉพาะรายการ: รายการอื่นของวันนี้อาจยังเช็คอินอยู่
              checkedInToday: programCheckins.some((c: { dateKey?: string }) => c.dateKey === formatBangkokDate()),
              programCheckins,
              message: undo.message,
            }
          : { id, result: 'undone', checkInStatus: 'not_checked_in', checkInTime: undefined, checkedInToday: false, programCheckins, message: 'ยกเลิกการเช็คอินแล้ว เช็คอินใหม่ได้' },
      });
    }

    const outcome = await adminCheckInAttendance(attId, existing.meeting_id, action === 'force_checkin', action === 'force_checkin' ? undefined : programId);
    if (outcome.status === 'blocked') {
      return NextResponse.json({
        success: true,
        data: { id, result: 'blocked', checkInStatus: 'not_checked_in', reason: outcome.reason, memberStatus: memberStatusOf(existing) },
      });
    }
    return NextResponse.json({
      success: true,
      data: {
        id,
        result: outcome.status,
        via: outcome.status === 'checked_in' ? outcome.via : 'pass',
        checkInStatus: 'checked_in',
        // เวลาเข้างานครั้งแรกของรอบนี้ (อาจเป็นของวันก่อน) แยกจากเวลาเช็คอินของวันนี้
        checkInTime: formatCheckinTime(existing.checkin_time || outcome.checkinTime) || undefined,
        checkedInToday: true,
        todayCheckInTime: formatCheckinTime(outcome.checkinTime) || undefined,
        programNames: outcome.programNames,
        programCheckins: await programCheckinsNow(),
        memberStatus: memberStatusOf(existing),
        message: outcome.status === 'already' ? 'เช็คอินที่จุดลงทะเบียนไปแล้ว' : 'เช็คอินสำเร็จ',
      },
    });
  } catch (error: any) {
    console.error('Error updating attendance:', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการอัปเดตข้อมูล' },
      { status: 500 }
    );
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'attendee', action: 'create' });
export const PATCH = withAdminAudit(handlePATCH, { target: 'attendee', action: (b) => {
    if (b.paymentStatus === 'paid') return 'approve';
    if (b.paymentStatus === 'rejected') return 'reject';
    if (b.paymentStatus === 'pending') return 'reset';
    if (b.action === 'checkin' || b.action === 'force_checkin') return 'checkin';
    if (b.action === 'checkout') return 'undo_checkin';
    return 'update';
  } });
