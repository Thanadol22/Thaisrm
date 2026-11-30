import { randomInt } from 'crypto';
import prisma from '@/lib/prisma';
import { chosenFormatOf } from '@/lib/services/formatChangeService';
import { programFormatOf } from '@/lib/services/attendanceFormatService';
import {
  type AttendeeProgram,
  adminRegistrationTicketCode,
  attendeeHasProgram,
  buildSlipMatcher,
  extractAttendanceType,
  extractAttendeePrograms,
  extractSlipEmail,
  filterPrimarySlips,
  findAttendeeNameEn,
  groupPersonFormat,
  groupPersonPrograms,
  isGroupActivities,
} from '@/lib/services/attendeeProgramService';
import { formatBangkokDate, getMeetingProgramsAndDates } from '@/lib/services/dailyCheckinService';
import { parseSlipPayload } from '@/lib/services/registrationAddOnService';
import { byCreatedAtDesc, getPaymentSlipSnapshot, pickSlipFields } from '@/lib/services/paymentSlipSnapshot';
import { printedPlaceOf, type ListOrderBatch } from '@/lib/attendeeListOrder';
import { isActiveMembershipStatus, normalizeMemberNo } from '@/lib/memberRules';

/**
 * บัตรเข้างานรายหลักสูตร (ตาราง meeting_daily_checkins)
 *
 * - ผู้เข้าร่วมแบบออนไซต์ได้บัตร 1 ใบต่อ 1 หลักสูตรต่อ 1 วัน (Main 2 วัน = 2 ใบ, เวิร์กช็อป = 1 ใบ)
 * - บัตรแต่ละใบมีรหัสสั้น 6 ตัวอักษร (ticket_code = daily_qr_token = รหัสบัตร) ใช้ทั้งใน QR และพิมพ์เอง
 * - บัตรสแกนได้ครั้งเดียว และเฉพาะวันที่ของบัตร
 * - สิทธิ์คำนวณจากรายการลงทะเบียนทุกครั้ง: ยกเลิกการลงทะเบียนหรือเปลี่ยนเป็นออนไลน์ บัตรจะเป็น void
 *   ลงทะเบียนเพิ่มภายหลังจะได้บัตรใหม่ (รหัสเดิมของบัตรที่มีอยู่ไม่เปลี่ยน)
 */

export const PASS_STATUS = { pending: 'pending', attended: 'attended', void: 'void' } as const;

// ไม่มี 0/O, 1/I/L เพื่อไม่ให้สับสนเวลาพิมพ์เอง
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 6;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/** สถานะสิทธิ์เข้าร่วมที่ได้รับบัตรเข้างาน (อนุมัติแล้ว) */
const ELIGIBLE_STATUSES = ['Registered', 'Attended', 'Checked_In', 'Non-Member'];

export function generatePassCode(): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return code;
}

/** แปลงข้อความที่สแกน/พิมพ์เป็นรหัสบัตร (ไม่สนตัวพิมพ์เล็กใหญ่ ช่องว่าง และขีด) — ไม่ใช่รหัสบัตรคืน null */
export function normalizePassCode(input: string): string | null {
  const cleaned = String(input || '')
    .trim()
    .replace(/^TSRM-PASS:/i, '')
    .replace(/[\s-]/g, '')
    .toUpperCase();
  return CODE_RE.test(cleaned) ? cleaned : null;
}

/** วันที่ของคอลัมน์ @db.Date เป็น YYYY-MM-DD */
export function dateKeyOf(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function todayKey(): string {
  return formatBangkokDate();
}

const toDbDate = (dateKey: string) => new Date(`${dateKey}T00:00:00.000Z`);

const isValidEmail = (email: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);

export interface PassEntitlement {
  programId: string;
  programName: string;
  programType: string;
  date: string; // YYYY-MM-DD
}

/** สถานะสมาชิกของผู้เข้าร่วม: สมาชิก (สถานะปกติ) / สมาชิกสถานะไม่ปกติ / บุคคลทั่วไป */
export type AttendeeMemberStatus = 'member' | 'inactive_member' | 'non_member';

/**
 * ไม่มีเลขสมาชิก หรือลงทะเบียนเป็นบุคคลทั่วไป (Non-Member) = บุคคลทั่วไป
 * ค่าว่างของ membership_status ถือเป็นสถานะปกติ (ตรงกับ membershipStatusService)
 */
export function memberStatusOf(att: {
  attendance_status: string | null;
  members?: { membership_status?: string | null } | null;
}): AttendeeMemberStatus {
  if (!att.members || att.attendance_status === 'Non-Member') return 'non_member';
  return isActiveMembershipStatus(att.members.membership_status) ? 'member' : 'inactive_member';
}

export interface EventAttendee {
  attendanceId: bigint;
  memberNo: string | null;
  memberStatus: AttendeeMemberStatus;
  name: string;
  /** ชื่อภาษาอังกฤษ: สมาชิกจาก members.fullNameEn, บุคคลทั่วไปจากข้อมูลที่กรอกตอนลงทะเบียน ('' = ไม่มี) */
  nameEn: string;
  /** รูปสมาชิก (members.photo_url) ให้เจ้าหน้าที่เทียบหน้าตอนเช็คอิน */
  photoUrl: string | null;
  email: string; // '' = ไม่มีอีเมลที่ใช้ได้
  phone: string;
  ticketCode: string | null; // รหัสรายการลงทะเบียนเดิม (ใช้ค้นหาหน้างาน)
  attendanceType: 'onsite' | 'online';
  /** หลักสูตร-วันที่ที่ได้รับบัตร (เฉพาะที่เข้าร่วมแบบออนไซต์) */
  entitlements: PassEntitlement[];
  /** มีหลักสูตรที่ลงทะเบียนแต่เข้าร่วมแบบออนไลน์ทั้งหมด (ไม่มีบัตร) */
  onlineOnly: boolean;
  /** หลักสูตร-วันที่ทั้งหมดที่ลงทะเบียน พร้อมรูปแบบการเข้าร่วม (ใช้ในอีเมลแจ้งเตือนการประชุม) */
  registeredPrograms: Array<{ programId: string; programName: string; programType: string; date: string; format: 'onsite' | 'online' }>;
  /**
   * อีเมลที่ยืนยันตัวตนผู้เข้าร่วมได้ (ตัวพิมพ์เล็ก): สมาชิกใช้อีเมลบัญชีสมาชิกเท่านั้น บุคคลทั่วไปใช้อีเมลในแถวผู้เข้าร่วม
   * ไม่ใช้อีเมลที่ผู้อื่นกรอกแทน (รายการกลุ่ม/บริษัทอาจใส่อีเมลหรือเบอร์สำนักงานเดียวกันให้หลายคน)
   */
  emails: string[];
}

export interface MeetingForPasses {
  meeting_id: string;
  meeting_name: string;
  meeting_date: Date;
  start_date: Date | null;
  end_date: Date | null;
  meeting_time: string | null;
  location: string | null;
  meeting_type: string | null;
  activities: any;
}

const passKey = (attendanceId: bigint | string, programId: string, date: string) => `${attendanceId}|${programId}|${date}`;

/** รายชื่อในรายการลงทะเบียนที่อนุมัติแล้ว แต่ไม่มีสิทธิ์เข้าร่วมในระบบ (ไม่ได้รับบัตร ต้องตรวจสอบ) */
export interface UnmatchedRegistrant {
  name: string;
  memberNo: string | null;
  email: string;
  ticketCode: string | null;
}

interface Registration {
  programs: AttendeeProgram[];
  format: 'onsite' | 'online';
  email: string;
  ticketCode?: string | null;
}

// ตัดเลข 0 นำหน้าแต่คงไว้อย่างน้อย 1 หลัก (เลขสมาชิก 0000 ต้องไม่กลายเป็นค่าว่าง)
const normalizeNo = normalizeMemberNo;
const normalizeMail = (v: unknown) => String(v ?? '').trim().toLowerCase();

const NON_REGISTRATION_TYPES = new Set(['format_change', 'membership_registration', 'membership_group_registration']);

/**
 * ดัชนีรายการลงทะเบียนที่อนุมัติแล้ว (รายบุคคลและรายชื่อในรายการกลุ่ม) สำหรับรวมสิทธิ์ของผู้เข้าร่วม 1 คนจากทุกรายการ
 * จับคู่ด้วยเลขสมาชิก อีเมล/เบอร์โทร และการลงทะเบียนโดยแอดมินจับคู่ด้วยรหัสรายการ
 * รายการที่ระบุเลขสมาชิกเก็บอีเมล/เบอร์โทรด้วย เพราะแถวผู้เข้าร่วมอาจไม่มีเลขสมาชิก (เช่น สมาชิกไม่ปกติที่ลงเป็นบุคคลทั่วไป)
 */
export function buildRegistrationIndex(slips: Array<{
  slip_id: string;
  guest_name: string | null;
  status: string | null;
  member_no: string | null;
  guest_email: string | null;
  guest_phone: string | null;
  ticket_code: string | null;
  selected_activities: unknown;
}>) {
  const byKey = new Map<string, Array<{ ref: string; reg: Registration }>>();
  const registrants = new Map<string, UnmatchedRegistrant>();
  const add = (key: string, ref: string, reg: Registration) => {
    const list = byKey.get(key) || [];
    list.push({ ref, reg });
    byKey.set(key, list);
  };
  const addContact = (ref: string, reg: Registration, email: unknown, phone: unknown) => {
    const mail = normalizeMail(email);
    const tel = String(phone ?? '').trim();
    if (mail) add(`e:${mail}`, ref, reg);
    if (tel) add(`p:${tel}`, ref, reg);
  };

  for (const s of slips) {
    if (s.status !== 'approved') continue;
    const payload = parseSlipPayload(s.selected_activities);
    if (payload?.isFormatChange || NON_REGISTRATION_TYPES.has(payload?.type)) continue;

    if (isGroupActivities(payload)) {
      payload.attendees.forEach((person: any, idx: number) => {
        if (!person || typeof person !== 'object') return;
        const ref = `${s.slip_id}#${idx}`;
        const reg: Registration = {
          programs: groupPersonPrograms(person),
          format: groupPersonFormat(person),
          email: String(person.email || person.attendee_email || '').trim(),
          ticketCode: s.ticket_code,
        };
        const no = normalizeNo(person.memberNo || person.member_no);
        registrants.set(ref, {
          name: String(person.nameTh || person.fullNameTh || person.name || '').trim(),
          memberNo: no || null,
          email: reg.email,
          ticketCode: s.ticket_code,
        });
        if (no) add(`m:${no}`, ref, reg);
        addContact(ref, reg, person.email || person.attendee_email, person.phone || person.mobile || person.attendee_phone);
      });
      continue;
    }

    const memberNo = s.member_no || payload?.memberNo || null;
    const match = { memberNo, email: s.guest_email, phone: s.guest_phone };
    const reg: Registration = {
      programs: extractAttendeePrograms(s.selected_activities, match),
      format: extractAttendanceType(s.selected_activities, match),
      email: extractSlipEmail(s.selected_activities, match) || String(s.guest_email || '').trim(),
      ticketCode: s.ticket_code,
    };
    if (s.ticket_code) add(`t:${s.ticket_code}`, s.slip_id, reg);
    const no = normalizeNo(memberNo);
    registrants.set(s.slip_id, {
      name: String(s.guest_name || payload?.nameTh || '').trim(),
      memberNo: no || null,
      email: reg.email,
      ticketCode: s.ticket_code,
    });
    if (no) add(`m:${no}`, s.slip_id, reg);
    addContact(s.slip_id, reg, s.guest_email || payload?.email, s.guest_phone);
  }

  const usedRefs = new Set<string>();
  const find = (att: {
    attendance_id: bigint;
    member_no: string | null;
    attendee_email: string | null;
    attendee_phone: string | null;
    members?: { email?: string | null; mobile?: string | null } | null;
  }): Registration[] => {
    const keys = [`t:${adminRegistrationTicketCode(att.attendance_id)}`];
    if (att.member_no) keys.push(`m:${normalizeNo(att.member_no)}`);
    // สมาชิกที่บริษัทส่งชื่อมาโดยไม่ระบุเลขสมาชิก จับคู่ด้วยอีเมล/เบอร์โทรเช่นเดียวกับบุคคลทั่วไป
    for (const mail of [att.attendee_email, att.members?.email]) if (mail) keys.push(`e:${normalizeMail(mail)}`);
    for (const tel of [att.attendee_phone, att.members?.mobile]) if (tel) keys.push(`p:${tel.trim()}`);
    const seen = new Set<string>();
    const regs: Registration[] = [];
    for (const key of keys) {
      for (const { ref, reg } of byKey.get(key) || []) {
        if (seen.has(ref)) continue;
        seen.add(ref);
        usedRefs.add(ref);
        regs.push(reg);
      }
    }
    return regs;
  };

  /** รายชื่อในรายการที่อนุมัติแล้วซึ่งไม่ตรงกับสิทธิ์เข้าร่วมใดเลย (เรียกหลังจับคู่ครบทุกคนแล้ว) */
  const unmatched = () => [...registrants.entries()].filter(([ref]) => !usedRefs.has(ref)).map(([, r]) => r);

  return { find, unmatched };
}

/**
 * คำนวณผู้เข้าร่วมที่อนุมัติแล้วของงาน พร้อมสิทธิ์รับบัตรรายหลักสูตร-วันที่
 * ใช้ตรรกะเดียวกับหน้ารายชื่อผู้ลงทะเบียน (จับคู่รายการลงทะเบียน หลักสูตร และรูปแบบรายหลักสูตร)
 */
export async function computeEventAttendees(
  meetingId: string,
  options: { onlyAttendanceId?: bigint } = {}
): Promise<{
  meeting: MeetingForPasses;
  attendees: EventAttendee[];
  unmatchedRegistrants: UnmatchedRegistrant[];
}> {
  const meeting = await prisma.meetings.findUnique({
    where: { meeting_id: meetingId },
    select: {
      meeting_id: true,
      meeting_name: true,
      meeting_date: true,
      start_date: true,
      end_date: true,
      meeting_time: true,
      location: true,
      meeting_type: true,
      activities: true,
    },
  });
  if (!meeting) throw new Error('ไม่พบงานประชุม');

  const [attendances, rawSlips, sponsorGroupMembers] = await Promise.all([
    prisma.meeting_attendances.findMany({
      where: { meeting_id: meetingId },
      include: {
        members: {
          select: { member_no: true, fullNameTh: true, fullNameEn: true, email: true, mobile: true, membership_status: true, photo_url: true },
        },
      },
      orderBy: { attendance_id: 'asc' },
    }),
    getPaymentSlipSnapshot().then((rows) =>
      pickSlipFields(rows.filter((s) => s.meeting_id === meetingId).sort(byCreatedAtDesc), [
        'slip_id',
        'meeting_id',
        'member_no',
        'guest_name',
        'guest_email',
        'guest_phone',
        'ticket_code',
        'status',
        'selected_activities',
      ])
    ),
    prisma.sponsor_group_members.findMany({ where: { meeting_id: meetingId } }),
  ]);

  const matchSlip = buildSlipMatcher(filterPrimarySlips(rawSlips), sponsorGroupMembers);
  const registrationIndex = buildRegistrationIndex(rawSlips);

  // ผู้ที่ไม่ใช่สมาชิกซึ่งซ้ำกับสมาชิก (อีเมลเดียวกัน) หรือซ้ำกันเอง ไม่ออกบัตรซ้ำ (ตรงกับหน้ารายชื่อผู้ลงทะเบียน)
  const memberEmails = new Set(
    attendances
      .filter((a) => a.member_no && a.members?.email)
      .map((a) => a.members!.email!.trim().toLowerCase())
  );
  const seenGuests = new Set<string>();

  const programDays = getMeetingProgramsAndDates(meeting).map((p) => ({
    id: p.activityId || 'main',
    name: p.programName,
    type: p.type || (p.isMainProgram ? 'main' : 'workshop'),
    format: p.format,
    date: p.date,
  }));

  const attendees: EventAttendee[] = [];
  for (const att of attendances) {
    // จับคู่ทุกสิทธิ์เข้าร่วม (รวมที่ยกเลิก/รอตรวจสอบ) เพื่อไม่ให้รายชื่อของคนเหล่านี้ถูกนับว่าไม่มีสิทธิ์ในระบบ
    const approvedRegistrations = registrationIndex.find(att);
    if (!ELIGIBLE_STATUSES.includes(att.attendance_status || '')) continue;
    const mem = att.members;
    if (!att.member_no || !mem) {
      const guestEmail = att.attendee_email?.trim().toLowerCase() || '';
      if (guestEmail && memberEmails.has(guestEmail)) continue;
      const guestKey = guestEmail || `${att.attendee_name?.trim() || ''}_${att.attendee_phone?.trim() || ''}`;
      if (seenGuests.has(guestKey)) continue;
      seenGuests.add(guestKey);
    }
    // ตรวจสิทธิ์เฉพาะคนเดียว (ตอนสแกน): ยังต้องผ่านการตัดรายชื่อซ้ำด้านบนเหมือนการคำนวณทั้งงาน
    if (options.onlyAttendanceId !== undefined && att.attendance_id !== options.onlyAttendanceId) continue;

    const slip = matchSlip(att);
    // บุคคลทั่วไปที่รายการชำระเงินยังไม่อนุมัติ ยังไม่ได้รับบัตร
    if (att.attendance_status === 'Non-Member' && slip && slip.status !== 'approved') continue;

    const match = {
      memberNo: att.member_no,
      email: mem?.email || att.attendee_email,
      phone: mem?.mobile || att.attendee_phone,
    };

    // ผู้ที่ลงทะเบียนหลายช่องทาง (เช่น รายบุคคล + รายการกลุ่ม) ได้สิทธิ์รวมจากทุกรายการที่อนุมัติแล้ว
    // ไม่พบรายการที่อนุมัติ ใช้รายการที่จับคู่ได้ (เช่น แอดมินอนุมัติสิทธิ์โดยตรง) และไม่มีรายการเลย = การประชุมหลัก
    let registrations = approvedRegistrations;
    if (registrations.length === 0) {
      registrations = [
        slip
          ? {
              programs: extractAttendeePrograms(slip.selected_activities, match),
              format: extractAttendanceType(slip.selected_activities, match),
              email: extractSlipEmail(slip.selected_activities, match),
            }
          : { programs: [], format: 'onsite', email: '' },
      ];
    }
    // รูปแบบที่เลือกเป็นของหลักสูตรที่เลือกได้ทั้งสองแบบ (การประชุมหลัก) ไม่นับรายการเวิร์กช็อปที่ที่งานเท่านั้น
    // ใช้กฎกลางเดียวกับรายชื่อผู้เข้าร่วมในหน้าแอดมิน (chosenFormatOf)
    const attendanceType: 'onsite' | 'online' = chosenFormatOf(registrations, meeting.activities, 'onsite');

    const entitlements: PassEntitlement[] = [];
    const registeredPrograms: EventAttendee['registeredPrograms'] = [];
    for (const prog of programDays) {
      const regs = registrations.filter((r) => attendeeHasProgram(r.programs, prog));
      if (regs.length === 0) continue;
      const onsite = regs.some((r) => programFormatOf(prog, r.format) === 'onsite');
      registeredPrograms.push({ programId: prog.id, programName: prog.name, programType: prog.type, date: prog.date, format: onsite ? 'onsite' : 'online' });
      if (!onsite) continue;
      entitlements.push({ programId: prog.id, programName: prog.name, programType: prog.type, date: prog.date });
    }

    const emailCandidates = [mem?.email, att.attendee_email, ...registrations.map((r) => r.email)]
      .map((e) => String(e || '').trim())
      .filter(Boolean);
    const email = emailCandidates.find(isValidEmail) || '';

    attendees.push({
      attendanceId: att.attendance_id,
      memberNo: att.member_no,
      memberStatus: memberStatusOf(att),
      name: mem?.fullNameTh || att.attendee_name || 'ผู้เข้าร่วมประชุม',
      nameEn: mem?.fullNameEn?.trim() || findAttendeeNameEn(slip, rawSlips, match),
      photoUrl: mem?.photo_url || null,
      email,
      phone: mem?.mobile || att.attendee_phone || '',
      ticketCode: slip?.ticket_code || null,
      attendanceType,
      entitlements,
      onlineOnly: registeredPrograms.length > 0 && entitlements.length === 0,
      registeredPrograms,
      emails: [String((mem ? mem.email : att.attendee_email) || '').trim().toLowerCase()].filter(isValidEmail),
    });
  }

  return { meeting, attendees, unmatchedRegistrants: registrationIndex.unmatched() };
}

export type PassRow = Awaited<ReturnType<typeof prisma.meeting_daily_checkins.findMany>>[number];

/**
 * ปรับบัตรในฐานข้อมูลให้ตรงกับสิทธิ์ปัจจุบัน (เรียกซ้ำได้อย่างปลอดภัย)
 * - สิทธิ์ใหม่ → สร้างบัตรพร้อมรหัสใหม่
 * - บัตรที่ไม่มีสิทธิ์แล้วและยังไม่เช็คอิน → void (บัตรที่เช็คอินแล้วเก็บไว้เป็นประวัติ)
 * - บัตร void ที่กลับมามีสิทธิ์ → ใช้รหัสเดิมต่อ
 * - ทำทีละครั้งต่องาน (advisory lock) เพราะตารางไม่มีข้อบังคับห้ามซ้ำของ ผู้เข้าร่วม+หลักสูตร+วันที่
 *   หากพบบัตรซ้ำจากข้อมูลเดิม เก็บไว้ใบเดียว (ใบที่เช็คอิน/ส่งอีเมลแล้วก่อน) ที่เหลือเป็น void
 */
export async function syncEventPasses(meetingId: string): Promise<{
  meeting: MeetingForPasses;
  attendees: EventAttendee[];
  unmatchedRegistrants: UnmatchedRegistrant[];
  passes: PassRow[];
}> {
  const { meeting, attendees, unmatchedRegistrants } = await computeEventAttendees(meetingId);

  const passes = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`event-passes:${meetingId}`}))`;
      const existing = await tx.meeting_daily_checkins.findMany({ where: { meeting_id: meetingId }, orderBy: { id: 'asc' } });

      // ใบที่ควรเก็บเมื่อซ้ำ: เช็คอินแล้ว > ส่งอีเมลแล้ว > สร้างก่อน
      const rank = (r: PassRow) => (r.checkin_status === PASS_STATUS.attended ? 0 : r.email_sent_at ? 1 : 2);
      const existingByKey = new Map<string, PassRow>();
      const duplicates: PassRow[] = [];
      for (const row of existing) {
        if (!row.attendance_id || !row.program_id || row.checkin_status === PASS_STATUS.void) continue;
        const key = passKey(row.attendance_id, row.program_id, dateKeyOf(row.checkin_date));
        const kept = existingByKey.get(key);
        if (!kept) {
          existingByKey.set(key, row);
        } else if (rank(row) < rank(kept)) {
          duplicates.push(kept);
          existingByKey.set(key, row);
        } else {
          duplicates.push(row);
        }
      }
      // บัตร void ใช้เมื่อไม่มีใบที่ใช้งานอยู่ของสิทธิ์เดียวกัน (กลับมามีสิทธิ์ ใช้รหัสเดิม)
      for (const row of existing) {
        if (!row.attendance_id || !row.program_id || row.checkin_status !== PASS_STATUS.void) continue;
        const key = passKey(row.attendance_id, row.program_id, dateKeyOf(row.checkin_date));
        if (!existingByKey.has(key)) existingByKey.set(key, row);
      }

      const entitledKeys = new Set<string>();
      const toCreate: Array<{ attendee: EventAttendee; ent: PassEntitlement }> = [];
      const toReactivate: bigint[] = [];
      const toRename: Array<{ id: bigint; name: string }> = [];

      for (const attendee of attendees) {
        for (const ent of attendee.entitlements) {
          const key = passKey(attendee.attendanceId, ent.programId, ent.date);
          entitledKeys.add(key);
          const row = existingByKey.get(key);
          if (!row) {
            toCreate.push({ attendee, ent });
            continue;
          }
          if (row.checkin_status === PASS_STATUS.void) toReactivate.push(row.id);
          if (row.program_name !== ent.programName) toRename.push({ id: row.id, name: ent.programName });
        }
      }

      // บัตรที่ยังไม่เช็คอินแต่ไม่มีสิทธิ์แล้ว (รวมบัตรรูปแบบเดิมที่ไม่ได้ผูกกับหลักสูตร) และบัตรซ้ำ
      const toVoid = [
        ...existing.filter((row) => {
          if (row.checkin_status !== PASS_STATUS.pending) return false;
          if (!row.attendance_id || !row.program_id) return true;
          return !entitledKeys.has(passKey(row.attendance_id, row.program_id, dateKeyOf(row.checkin_date)));
        }),
        ...duplicates.filter((row) => row.checkin_status === PASS_STATUS.pending),
      ].map((row) => row.id);

      if (toVoid.length > 0) {
        await tx.meeting_daily_checkins.updateMany({
          where: { id: { in: toVoid }, checkin_status: PASS_STATUS.pending },
          data: { checkin_status: PASS_STATUS.void },
        });
      }
      if (toReactivate.length > 0) {
        await tx.meeting_daily_checkins.updateMany({
          where: { id: { in: toReactivate }, checkin_status: PASS_STATUS.void },
          data: { checkin_status: PASS_STATUS.pending },
        });
      }
      for (const r of toRename) {
        await tx.meeting_daily_checkins.update({ where: { id: r.id }, data: { program_name: r.name } });
      }

      // สร้างบัตรใหม่ รหัสที่ชนกับงานอื่น (โอกาสน้อยมาก) ถูกข้ามแล้วสุ่มรหัสใหม่ในรอบถัดไป
      let pending = toCreate;
      for (let round = 0; round < 5 && pending.length > 0; round++) {
        await tx.meeting_daily_checkins.createMany({
          data: pending.map((item) => {
            const code = generatePassCode();
            return {
              meeting_id: meetingId,
              attendance_id: item.attendee.attendanceId,
              member_no: item.attendee.memberNo,
              ticket_code: code,
              daily_qr_token: code,
              checkin_date: toDbDate(item.ent.date),
              program_id: item.ent.programId,
              program_name: item.ent.programName,
              checkin_status: PASS_STATUS.pending,
            };
          }),
          skipDuplicates: true,
        });
        const created = await tx.meeting_daily_checkins.findMany({
          where: { meeting_id: meetingId, checkin_status: { not: PASS_STATUS.void } },
          select: { attendance_id: true, program_id: true, checkin_date: true },
        });
        const createdKeys = new Set(
          created
            .filter((r) => r.attendance_id && r.program_id)
            .map((r) => passKey(r.attendance_id!, r.program_id!, dateKeyOf(r.checkin_date)))
        );
        pending = pending.filter((item) => !createdKeys.has(passKey(item.attendee.attendanceId, item.ent.programId, item.ent.date)));
      }
      if (pending.length > 0) throw new Error('สร้างรหัสบัตรไม่สำเร็จ กรุณาลองใหม่');

      return tx.meeting_daily_checkins.findMany({
        where: { meeting_id: meetingId },
        orderBy: [{ checkin_date: 'asc' }, { program_name: 'asc' }, { id: 'asc' }],
      });
    },
    { maxWait: 20000, timeout: 60000 }
  );

  return { meeting, attendees, unmatchedRegistrants, passes };
}

/**
 * ตรวจสิทธิ์ล่าสุดของบัตร 1 ใบก่อนเช็คอิน (ไม่รอให้มีการปรับบัตรทั้งงาน)
 * ไม่มีสิทธิ์แล้ว (ยกเลิก/เปลี่ยนเป็นออนไลน์/สลิปถูกปฏิเสธ) → void; กลับมามีสิทธิ์ → ใช้งานได้อีกครั้ง
 */
async function refreshPassEntitlement(pass: PassRow): Promise<PassRow> {
  if (pass.checkin_status === PASS_STATUS.attended) return pass;
  let entitled = false;
  if (pass.attendance_id && pass.program_id) {
    const { attendees } = await computeEventAttendees(pass.meeting_id, { onlyAttendanceId: pass.attendance_id });
    const date = dateKeyOf(pass.checkin_date);
    entitled = !!attendees[0]?.entitlements.some((e) => e.programId === pass.program_id && e.date === date);
  }
  if (!entitled && pass.checkin_status === PASS_STATUS.pending) {
    await prisma.meeting_daily_checkins.updateMany({
      where: { id: pass.id, checkin_status: PASS_STATUS.pending },
      data: { checkin_status: PASS_STATUS.void },
    });
    return { ...pass, checkin_status: PASS_STATUS.void };
  }
  if (entitled && pass.checkin_status === PASS_STATUS.void) {
    // กลับมามีสิทธิ์ แต่ต้องไม่มีใบอื่นของสิทธิ์เดียวกันที่ใช้งานอยู่
    const active = await prisma.meeting_daily_checkins.count({
      where: {
        attendance_id: pass.attendance_id,
        program_id: pass.program_id,
        checkin_date: pass.checkin_date,
        checkin_status: { not: PASS_STATUS.void },
      },
    });
    if (active === 0) {
      await prisma.meeting_daily_checkins.update({ where: { id: pass.id }, data: { checkin_status: PASS_STATUS.pending } });
      return { ...pass, checkin_status: PASS_STATUS.pending };
    }
  }
  return pass;
}

/** บัตรที่เช็คอินได้ (ไม่ใช่ void) */
export const isActivePass = (row: { checkin_status: string }) => row.checkin_status !== PASS_STATUS.void;

const timeLabel = (d: Date) =>
  d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) + ' น.';

export function formatCheckinTime(d: Date | null | undefined): string | null {
  return d ? timeLabel(d) : null;
}

export type CheckInResult =
  | { status: 'success'; pass: PassRow; checkinTime: Date }
  | { status: 'duplicate'; pass: PassRow; checkinTime: Date | null }
  | { status: 'void'; pass: PassRow }
  | { status: 'wrong_date'; pass: PassRow };

/** สถานะที่เปลี่ยนเป็น Attended เมื่อเช็คอิน — บุคคลทั่วไป (Non-Member) คงสถานะเดิม ใช้เวลาเช็คอินแทน */
const STATUSES_MARKED_ATTENDED = ['Registered', 'Checked_In'];

/**
 * เช็คอินบัตร 1 ใบ: ใช้ได้ครั้งเดียว และเฉพาะวันที่ของบัตร
 * ตรวจสิทธิ์ล่าสุดของผู้ถือบัตรก่อนทุกครั้ง (เช่น ยกเลิก/เปลี่ยนเป็นออนไลน์หลังได้รับอีเมลแล้ว)
 * บันทึกเวลาเข้างานครั้งแรกใน meeting_attendances ด้วย (ใช้กับรายงานการเข้าร่วมเดิม)
 */
export async function checkInPass(input: PassRow): Promise<CheckInResult> {
  if (input.checkin_status === PASS_STATUS.attended || input.checkin_time) {
    return { status: 'duplicate', pass: input, checkinTime: input.checkin_time };
  }
  const pass = await refreshPassEntitlement(input);
  if (pass.checkin_status === PASS_STATUS.void) return { status: 'void', pass };
  if (dateKeyOf(pass.checkin_date) !== todayKey()) return { status: 'wrong_date', pass };

  const now = new Date();
  // กันสแกนพร้อมกันจากหลายเครื่อง: บันทึกได้เฉพาะบัตรที่ยังไม่เช็คอิน
  const updated = await prisma.meeting_daily_checkins.updateMany({
    where: { id: pass.id, checkin_status: PASS_STATUS.pending, checkin_time: null },
    data: { checkin_status: PASS_STATUS.attended, checkin_time: now },
  });
  if (updated.count === 0) {
    const fresh = await prisma.meeting_daily_checkins.findUnique({ where: { id: pass.id } });
    if (fresh?.checkin_status === PASS_STATUS.void) return { status: 'void', pass: fresh };
    return { status: 'duplicate', pass: fresh || pass, checkinTime: fresh?.checkin_time || null };
  }

  if (pass.attendance_id) {
    await prisma.meeting_attendances.updateMany({
      where: { attendance_id: pass.attendance_id, checkin_time: null, attendance_status: { in: STATUSES_MARKED_ATTENDED } },
      data: { checkin_time: now, attendance_status: 'Attended' },
    });
    await prisma.meeting_attendances.updateMany({
      where: { attendance_id: pass.attendance_id, checkin_time: null },
      data: { checkin_time: now },
    });
  }
  return { status: 'success', pass: { ...pass, checkin_status: PASS_STATUS.attended, checkin_time: now }, checkinTime: now };
}

/**
 * ยกเลิกการเช็คอินที่บันทึกผิด — ถ้าไม่มีบัตรอื่นที่เช็คอินแล้ว ล้างเวลาเข้างาน
 * สถานะ Attended มาจาก Registered เท่านั้น (บุคคลทั่วไปคงสถานะ Non-Member ไว้ตั้งแต่ตอนเช็คอิน)
 */
export async function undoCheckInPass(pass: PassRow): Promise<boolean> {
  if (pass.checkin_status !== PASS_STATUS.attended) return false;
  await prisma.meeting_daily_checkins.update({
    where: { id: pass.id },
    data: { checkin_status: PASS_STATUS.pending, checkin_time: null },
  });
  if (pass.attendance_id) {
    const others = await prisma.meeting_daily_checkins.count({
      where: { attendance_id: pass.attendance_id, checkin_status: PASS_STATUS.attended },
    });
    if (others === 0) {
      await prisma.meeting_attendances.updateMany({
        where: { attendance_id: pass.attendance_id, attendance_status: 'Attended' },
        data: { checkin_time: null, attendance_status: 'Registered' },
      });
      await prisma.meeting_attendances.updateMany({
        where: { attendance_id: pass.attendance_id, attendance_status: { not: 'Attended' } },
        data: { checkin_time: null },
      });
    }
  }
  return true;
}

export type AdminCheckInOutcome =
  | { status: 'checked_in'; via: 'pass' | 'override'; checkinTime: Date; programNames: string[] }
  | { status: 'already'; checkinTime: Date | null; programNames: string[] }
  | { status: 'blocked'; reason: string };

/**
 * แอดมินเช็คอินจากหน้ารายชื่อ: ใช้บัตรของวันนี้และเงื่อนไขเดียวกับเจ้าหน้าที่
 * ระบุ programId = เช็คอินเฉพาะบัตรของรายการนั้น (คนที่ลงหลายรายการ) ไม่ระบุ = บัตรทุกใบของวันนี้
 * ไม่มีบัตรที่ใช้ได้ → แจ้งเหตุผล แอดมินเลือกเช็คอินแบบเด็ดขาด (force) ได้
 */
export async function adminCheckInAttendance(
  attendanceId: bigint,
  meetingId: string,
  force: boolean,
  programId?: string
): Promise<AdminCheckInOutcome> {
  const today = todayKey();
  const loadToday = () =>
    prisma.meeting_daily_checkins.findMany({
      where: { attendance_id: attendanceId, meeting_id: meetingId, checkin_date: toDbDate(today) },
      orderBy: { id: 'asc' },
    });

  const { attendees } = await computeEventAttendees(meetingId, { onlyAttendanceId: attendanceId });
  const attendee = attendees[0];
  const todayEntitlements = attendee?.entitlements.filter((e) => e.date === today && (!programId || e.programId === programId)) || [];

  let todays = await loadToday();
  // มีสิทธิ์วันนี้แต่ยังไม่มีบัตร (เช่น อนุมัติหลังสร้างบัตร) → สร้างบัตรก่อน
  if (todayEntitlements.some((e) => !todays.some((p) => isActivePass(p) && p.program_id === e.programId))) {
    await syncEventPasses(meetingId);
    todays = await loadToday();
  }

  const checkedIn: PassRow[] = [];
  const already: PassRow[] = [];
  for (const pass of todays.filter((p) => isActivePass(p) && (!programId || p.program_id === programId))) {
    const result = await checkInPass(pass);
    if (result.status === 'success') checkedIn.push(result.pass);
    else if (result.status === 'duplicate') already.push(result.pass);
  }

  if (checkedIn.length > 0) {
    return {
      status: 'checked_in',
      via: 'pass',
      checkinTime: checkedIn[0].checkin_time || new Date(),
      programNames: checkedIn.map((p) => p.program_name || ''),
    };
  }
  if (already.length > 0) {
    return { status: 'already', checkinTime: already[0].checkin_time, programNames: already.map((p) => p.program_name || '') };
  }

  if (!force) {
    let reason = 'ไม่มีบัตรเข้างานที่ใช้ได้ของวันนี้';
    if (!attendee) {
      reason = 'ไม่มีสิทธิ์เข้างานตามรายการลงทะเบียน เช่น ยังไม่อนุมัติ ถูกปฏิเสธ หรือยกเลิกแล้ว';
    } else if (attendee.onlineOnly) {
      reason = 'ลงทะเบียนแบบออนไลน์ จึงไม่มีบัตรเข้างานออนไซต์';
    } else if (programId && !attendee.entitlements.some((e) => e.programId === programId)) {
      reason = 'ไม่มีบัตรเข้างานของรายการนี้';
    } else if (attendee.entitlements.length > 0 && todayEntitlements.length === 0) {
      const own = attendee.entitlements.filter((e) => !programId || e.programId === programId);
      const dates = [...new Set(own.map((e) => thaiDateLabel(e.date, 'short')))];
      reason = `บัตรเข้างานเป็นของวันที่ ${dates.join(', ')} ไม่ใช่วันนี้`;
    }
    return { status: 'blocked', reason };
  }

  const now = new Date();
  await prisma.meeting_attendances.updateMany({
    where: { attendance_id: attendanceId, attendance_status: { in: STATUSES_MARKED_ATTENDED } },
    data: { checkin_time: now, attendance_status: 'Attended' },
  });
  await prisma.meeting_attendances.updateMany({
    where: { attendance_id: attendanceId, checkin_time: null },
    data: { checkin_time: now },
  });
  return { status: 'checked_in', via: 'override', checkinTime: now, programNames: [] };
}

export type AdminUndoOutcome =
  | { status: 'undone'; stillCheckedIn: false }
  | { status: 'undone'; stillCheckedIn: true; checkinTime: Date | null; message: string }
  | { status: 'refused'; message: string };

/**
 * แอดมินยกเลิกการเช็คอิน (กรณีกดผิดชื่อ): ยกเลิกเฉพาะบัตรของวันนี้ เช็คอินใหม่ได้ด้วยบัตรใบเดิม
 * ระบุ programId = ยกเลิกเฉพาะบัตรของรายการนั้น
 * บัตรของวันก่อนไม่แตะ เพราะเช็คอินย้อนหลังไม่ได้ — เช็คอินแบบเด็ดขาด (ไม่มีบัตร) ล้างเวลาเข้างานได้เลย
 */
export async function adminUndoCheckInAttendance(
  attendanceId: bigint,
  meetingId: string,
  programId?: string
): Promise<AdminUndoOutcome> {
  const attended = await prisma.meeting_daily_checkins.findMany({
    where: { attendance_id: attendanceId, meeting_id: meetingId, checkin_status: PASS_STATUS.attended },
    orderBy: { checkin_time: 'asc' },
  });
  const today = todayKey();
  const ofProgram = attended.filter((p) => !programId || p.program_id === programId);
  const todays = ofProgram.filter((p) => dateKeyOf(p.checkin_date) === today);
  const earlier = ofProgram.filter((p) => dateKeyOf(p.checkin_date) !== today);
  const earlierDates = [...new Set(earlier.map((p) => thaiDateLabel(dateKeyOf(p.checkin_date), 'short')))].join(', ');

  if (todays.length === 0 && earlier.length > 0) {
    return {
      status: 'refused',
      message: `ไม่มีการเช็คอินของวันนี้ให้ยกเลิก เช็คอินไว้เมื่อวันที่ ${earlierDates} ซึ่งยกเลิกย้อนหลังไม่ได้`,
    };
  }
  if (programId && todays.length === 0) {
    return { status: 'refused', message: 'รายการนี้ยังไม่ได้เช็คอินของวันนี้' };
  }

  for (const pass of todays) await undoCheckInPass(pass);

  // บัตรที่ยังเช็คอินอยู่ (วันก่อน หรือรายการอื่น): เวลาเข้างานเป็นของบัตรใบแรกที่เหลือ
  const remaining = attended.filter((p) => !todays.includes(p));
  if (remaining.length > 0) {
    await prisma.meeting_attendances.updateMany({
      where: { attendance_id: attendanceId },
      data: { checkin_time: remaining[0].checkin_time },
    });
    const otherToday = remaining.some((p) => dateKeyOf(p.checkin_date) === today);
    return {
      status: 'undone',
      stillCheckedIn: true,
      checkinTime: remaining[0].checkin_time,
      message: otherToday
        ? 'ยกเลิกการเช็คอินของรายการนี้แล้ว รายการอื่นยังเช็คอินอยู่'
        : `ยกเลิกการเช็คอินของวันนี้แล้ว ยังคงการเข้าร่วมเมื่อวันที่ ${earlierDates || [...new Set(remaining.map((p) => thaiDateLabel(dateKeyOf(p.checkin_date), 'short')))].join(', ')}`,
    };
  }

  await prisma.meeting_attendances.updateMany({
    where: { attendance_id: attendanceId, attendance_status: 'Attended' },
    data: { checkin_time: null, attendance_status: 'Registered' },
  });
  await prisma.meeting_attendances.updateMany({
    where: { attendance_id: attendanceId, checkin_time: { not: null } },
    data: { checkin_time: null },
  });
  return { status: 'undone', stillCheckedIn: false };
}

// ─── แก้ไขการเช็คอินรายวันโดยแอดมิน (เช็คอินย้อนหลัง / ยกเลิกของวันใดก็ได้) ───
// ปุ่มเช็คอินหน้างานและเครื่องสแกนยังใช้ได้เฉพาะบัตรของวันนี้ ส่วนนี้ใช้เฉพาะหน้าต่างแก้ไขการเช็คอินของแอดมิน

export interface AdminPassDay {
  passId: string;
  programId: string;
  programName: string;
  dateKey: string;
  dateLabel: string;
  status: 'pending' | 'attended';
  /** เวลาเช็คอิน HH:mm (เวลาไทย) */
  checkinTime: string | null;
}

/** บัตรที่ใช้ได้ทุกใบของรายการลงทะเบียน เรียงตามวันที่และชื่อหลักสูตร */
export async function listAttendancePassDays(attendanceId: bigint): Promise<AdminPassDay[]> {
  const passes = await prisma.meeting_daily_checkins.findMany({
    where: { attendance_id: attendanceId, checkin_status: { not: PASS_STATUS.void } },
    orderBy: [{ checkin_date: 'asc' }, { program_name: 'asc' }],
  });
  return passes.map((p) => {
    const dateKey = dateKeyOf(p.checkin_date);
    return {
      passId: p.id.toString(),
      programId: p.program_id || 'main',
      programName: p.program_name || '',
      dateKey,
      dateLabel: thaiDateLabel(dateKey, 'short'),
      status: p.checkin_status === PASS_STATUS.attended ? 'attended' : 'pending',
      checkinTime: p.checkin_time ? formatCheckinTime(p.checkin_time) : null,
    };
  });
}

/**
 * การเช็คอินแบบเด็ดขาดของรายการนี้ (มีเวลาเข้างานแต่ไม่มีบัตรใบใดเช็คอิน) ให้หน้าต่างแก้ไขยกเลิกได้
 * เฉพาะงานที่ใช้บัตรเข้างาน งานเก่าก่อนมีระบบบัตรไม่นับ เพราะเป็นประวัติการเข้าร่วมที่นำเข้ามา
 */
export async function getOverrideCheckin(attendanceId: bigint): Promise<{ label: string } | null> {
  const att = await prisma.meeting_attendances.findUnique({
    where: { attendance_id: attendanceId },
    select: { meeting_id: true, checkin_time: true },
  });
  if (!att?.checkin_time || !att.meeting_id) return null;
  const [attended, meetingPasses] = await Promise.all([
    prisma.meeting_daily_checkins.count({ where: { attendance_id: attendanceId, checkin_status: PASS_STATUS.attended } }),
    prisma.meeting_daily_checkins.count({ where: { meeting_id: att.meeting_id } }),
  ]);
  if (attended > 0 || meetingPasses === 0) return null;
  return { label: `${thaiDateLabel(formatBangkokDate(att.checkin_time), 'short')} เวลา ${formatCheckinTime(att.checkin_time)}` };
}

/** ยกเลิกการเช็คอินแบบเด็ดขาดที่กดผิด */
export async function adminUndoOverrideCheckin(attendanceId: bigint): Promise<AdminPassEditOutcome> {
  const override = await getOverrideCheckin(attendanceId);
  const att = override
    ? await prisma.meeting_attendances.findUnique({ where: { attendance_id: attendanceId }, select: { meeting_id: true } })
    : null;
  if (!att?.meeting_id) return { status: 'refused', message: 'รายการนี้ไม่ได้เช็คอินแบบเด็ดขาด' };
  const undo = await adminUndoCheckInAttendance(attendanceId, att.meeting_id);
  if (undo.status === 'refused') return undo;
  return { status: 'ok', message: 'ยกเลิกการเช็คอินแบบเด็ดขาดแล้ว' };
}

export type AdminPassEditOutcome = { status: 'ok'; message: string } | { status: 'refused'; message: string };

/**
 * แอดมินเช็คอินบัตรใบหนึ่งย้อนหลัง (time = HH:mm เวลาไทยของวันที่ในบัตร) หรือยกเลิกการเช็คอินของบัตรใบนั้น
 * ใช้เงื่อนไขสิทธิ์เดียวกับการสแกน
 */
export async function adminEditPassCheckin(
  attendanceId: bigint,
  passId: bigint,
  action: 'checkin' | 'undo',
  time?: string
): Promise<AdminPassEditOutcome> {
  const pass = await prisma.meeting_daily_checkins.findFirst({ where: { id: passId, attendance_id: attendanceId } });
  if (!pass) return { status: 'refused', message: 'ไม่พบบัตรเข้างานของรายการนี้' };
  const dateKey = dateKeyOf(pass.checkin_date);
  const dayText = thaiDateLabel(dateKey, 'short');

  if (action === 'undo') {
    if (pass.checkin_status !== PASS_STATUS.attended) return { status: 'refused', message: 'บัตรใบนี้ยังไม่ได้เช็คอิน' };
    await undoCheckInPass(pass);
    // ยังมีบัตรอื่นที่เช็คอินอยู่: เวลาเข้างานเป็นของบัตรใบแรกที่เหลือ
    const first = await prisma.meeting_daily_checkins.findFirst({
      where: { attendance_id: attendanceId, checkin_status: PASS_STATUS.attended, checkin_time: { not: null } },
      orderBy: { checkin_time: 'asc' },
    });
    if (first) {
      await prisma.meeting_attendances.updateMany({ where: { attendance_id: attendanceId }, data: { checkin_time: first.checkin_time } });
    }
    return { status: 'ok', message: `ยกเลิกการเช็คอิน ${pass.program_name || ''} วันที่ ${dayText} แล้ว` };
  }

  if (pass.checkin_status === PASS_STATUS.attended) return { status: 'refused', message: 'บัตรใบนี้เช็คอินแล้ว' };
  if (dateKey > todayKey()) return { status: 'refused', message: `ยังไม่ถึงวันที่ ${dayText} จึงเช็คอินล่วงหน้าไม่ได้` };
  if (!time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { status: 'refused', message: 'กรุณาระบุเวลาเช็คอินให้ถูกต้อง' };
  const at = new Date(`${dateKey}T${time}:00+07:00`);
  if (at.getTime() > Date.now()) return { status: 'refused', message: 'เวลาเช็คอินต้องไม่เกินเวลาปัจจุบัน' };

  const fresh = await refreshPassEntitlement(pass);
  if (fresh.checkin_status === PASS_STATUS.void) {
    return { status: 'refused', message: 'ไม่มีสิทธิ์เข้างานของบัตรใบนี้แล้ว เช่น ยกเลิกการลงทะเบียน หรือเปลี่ยนเป็นออนไลน์' };
  }
  const updated = await prisma.meeting_daily_checkins.updateMany({
    where: { id: pass.id, checkin_status: PASS_STATUS.pending, checkin_time: null },
    data: { checkin_status: PASS_STATUS.attended, checkin_time: at },
  });
  if (updated.count === 0) return { status: 'refused', message: 'บัตรใบนี้เพิ่งถูกเช็คอิน กรุณาโหลดข้อมูลใหม่' };

  // เวลาเข้างานของรายการ = การเช็คอินครั้งแรกสุด (การเช็คอินย้อนหลังอาจเก่ากว่าเวลาเดิม)
  const att = await prisma.meeting_attendances.findUnique({ where: { attendance_id: attendanceId }, select: { checkin_time: true } });
  const firstTime = att?.checkin_time && att.checkin_time < at ? att.checkin_time : at;
  await prisma.meeting_attendances.updateMany({
    where: { attendance_id: attendanceId, attendance_status: { in: STATUSES_MARKED_ATTENDED } },
    data: { attendance_status: 'Attended' },
  });
  await prisma.meeting_attendances.updateMany({ where: { attendance_id: attendanceId }, data: { checkin_time: firstTime } });
  return { status: 'ok', message: `เช็คอิน ${pass.program_name || ''} วันที่ ${dayText} เวลา ${time} น. แล้ว` };
}

/** สรุปบัตรของวันนี้รายหลักสูตร (สำหรับหน้าจอเจ้าหน้าที่) */
export async function getTodayPassStats(meetingId: string) {
  const rows = await prisma.meeting_daily_checkins.groupBy({
    by: ['program_id', 'program_name', 'checkin_status'],
    where: { meeting_id: meetingId, checkin_date: toDbDate(todayKey()), program_id: { not: null } },
    _count: { id: true },
  });
  const byProgram = new Map<string, { programId: string; programName: string; total: number; checkedIn: number }>();
  for (const r of rows) {
    if (r.checkin_status === PASS_STATUS.void) continue;
    const id = r.program_id || '';
    const entry = byProgram.get(id) || { programId: id, programName: r.program_name || '', total: 0, checkedIn: 0 };
    entry.total += r._count.id;
    if (r.checkin_status === PASS_STATUS.attended) entry.checkedIn += r._count.id;
    byProgram.set(id, entry);
  }
  const programs = [...byProgram.values()].sort((a, b) => a.programName.localeCompare(b.programName));
  return {
    date: todayKey(),
    total: programs.reduce((s, p) => s + p.total, 0),
    checkedIn: programs.reduce((s, p) => s + p.checkedIn, 0),
    programs,
  };
}

// ─── วันที่สำหรับแสดงผล ─────────────────────────────────────────────

/** วันที่ภาษาไทย เช่น "วันอังคารที่ 20 ตุลาคม 2569" (long) หรือ "20 ต.ค. 2569" (short) */
export function thaiDateLabel(dateKey: string, style: 'long' | 'short' = 'long'): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(Date.UTC(y, m - 1, d, 5));
  if (style === 'short') {
    return date.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' });
  }
  const weekday = date.toLocaleDateString('th-TH', { weekday: 'long', timeZone: 'Asia/Bangkok' });
  const full = date.toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' });
  return `${weekday}ที่ ${full}`;
}

// ─── การส่งอีเมล ─────────────────────────────────────────────────────

export interface PassEmailResult {
  passId: string;
  ok: boolean;
  /** SMTP ยังไม่ได้ตั้งค่า: ระบบไม่ได้ส่งจริง จึงไม่บันทึกว่าส่งแล้ว */
  fallback?: boolean;
  error?: string;
  /** เซิร์ฟเวอร์อีเมลจำกัดการส่ง — ควรหยุดรอบนั้น */
  rateLimited?: boolean;
}

/**
 * ส่งอีเมลบัตร 1 ใบ แล้วบันทึกเวลาที่ส่ง (เฉพาะเมื่อส่งได้จริง)
 * allPasses = บัตรที่ใช้งานได้ทั้งหมดของผู้เข้าร่วมคนนี้ (แสดงรายการในอีเมล)
 */
export async function sendPassEmail(input: {
  pass: PassRow;
  attendee: Pick<EventAttendee, 'name' | 'email'>;
  meeting: Pick<MeetingForPasses, 'meeting_name' | 'meeting_time' | 'location'>;
  allPasses: PassRow[];
  toEmail?: string;
}): Promise<PassEmailResult> {
  const { pass, attendee, meeting } = input;
  const passId = pass.id.toString();
  const to = String(input.toEmail || attendee.email || '').trim();
  if (!isValidEmail(to)) return { passId, ok: false, error: 'ไม่มีอีเมลที่ใช้ได้' };

  // ส่งผ่าน lib/email แบบ dynamic import เพื่อไม่ให้โมดูลนี้ผูกกับ nodemailer เวลาใช้คำนวณสิทธิ์อย่างเดียว
  const { sendEventPassEmail } = await import('@/lib/email');
  const dateKey = dateKeyOf(pass.checkin_date);
  const result = await sendEventPassEmail({
    to,
    recipientName: attendee.name,
    meetingName: meeting.meeting_name,
    programName: pass.program_name || 'การประชุม',
    dateLabel: thaiDateLabel(dateKey),
    shortDateLabel: thaiDateLabel(dateKey, 'short'),
    timeLabel: meeting.meeting_time || undefined,
    location: meeting.location || undefined,
    passCode: pass.daily_qr_token || pass.ticket_code,
    allPasses: input.allPasses.map((p) => ({
      dateLabel: thaiDateLabel(dateKeyOf(p.checkin_date), 'short'),
      programName: p.program_name || '',
      current: p.id === pass.id,
    })),
  });

  if (!result.success) return { passId, ok: false, error: result.error || 'ส่งไม่สำเร็จ', rateLimited: result.rateLimited };
  if (result.fallback) return { passId, ok: false, fallback: true, error: 'ยังไม่ได้ตั้งค่า SMTP ระบบจึงไม่ได้ส่งอีเมลจริง' };
  await prisma.meeting_daily_checkins.update({ where: { id: pass.id }, data: { email_sent_at: new Date() } });
  return { passId, ok: true };
}

/** บัตรที่ใช้งานได้ของผู้เข้าร่วมแต่ละคน เรียงตามวันที่ */
export function groupActivePasses(passes: PassRow[]): Map<string, PassRow[]> {
  const map = new Map<string, PassRow[]>();
  for (const p of passes) {
    if (!p.attendance_id || !isActivePass(p)) continue;
    const key = p.attendance_id.toString();
    const list = map.get(key) || [];
    list.push(p);
    map.set(key, list);
  }
  for (const list of map.values()) {
    list.sort((a, b) => a.checkin_date.getTime() - b.checkin_date.getTime() || (a.program_name || '').localeCompare(b.program_name || ''));
  }
  return map;
}

// ─── การค้นหาหน้างาน ─────────────────────────────────────────────────

export function maskEmail(email: string): string {
  const [user, domain] = String(email || '').split('@');
  if (!user || !domain) return '';
  const shown = user.length <= 2 ? user.slice(0, 1) : user.slice(0, 2);
  return `${shown}${'*'.repeat(Math.max(2, user.length - shown.length))}@${domain}`;
}

/**
 * ข้อมูลบัตรสำหรับหน้าสแกน — ส่งประวัติการส่งออกรายชื่อของงานมาด้วย เพื่อบอกลำดับในรายชื่อที่ส่งออก
 * (เลขชุดเดียวกับหน้าตรวจสอบและไฟล์ส่งออก ยังไม่เคยส่งออก = null)
 */
export function serializePassForStaff(p: PassRow, printBatches?: ListOrderBatch[]) {
  const dateKey = dateKeyOf(p.checkin_date);
  return {
    id: p.id.toString(),
    code: p.daily_qr_token || p.ticket_code,
    programName: p.program_name || '',
    date: dateKey,
    dateLabel: thaiDateLabel(dateKey, 'short'),
    isToday: dateKey === todayKey(),
    status: p.checkin_status as 'pending' | 'attended' | 'void',
    checkinTime: formatCheckinTime(p.checkin_time),
    listPlace:
      printBatches && p.attendance_id && p.program_id ? printedPlaceOf(printBatches, p.attendance_id.toString(), p.program_id) : null,
  };
}

export function serializeAttendeeForStaff(attendee: EventAttendee, passes: PassRow[], printBatches?: ListOrderBatch[]) {
  return {
    attendanceId: attendee.attendanceId.toString(),
    name: attendee.name,
    nameEn: attendee.nameEn,
    photoUrl: attendee.photoUrl,
    memberNo: attendee.memberNo,
    memberStatus: attendee.memberStatus,
    email: maskEmail(attendee.email),
    onlineOnly: attendee.onlineOnly,
    passes: passes.filter((p) => p.checkin_status !== PASS_STATUS.void).map((p) => serializePassForStaff(p, printBatches)),
  };
}

const collapse = (s: string) => s.toLowerCase().replace(/\s+/g, '');

/**
 * ค้นหาผู้เข้าร่วมหน้างาน: รหัสบัตร, เลขสมาชิก, QR บัตรสมาชิก, รหัสรายการลงทะเบียน, อีเมล, เบอร์โทร หรือชื่อ
 * ปรับบัตรให้ตรงกับสิทธิ์ล่าสุดก่อนค้นหา (เช่น อนุมัติการลงทะเบียนหลังจากส่งอีเมลแล้ว)
 */
export async function searchEventAttendees(meetingId: string, rawQuery: string, limit = 15) {
  const { attendees, passes } = await syncEventPasses(meetingId);
  const query = String(rawQuery || '').trim().replace(/^TSRM-(MEMBER|PASS):/i, '').trim();
  if (!query) return { attendees: [], passesByAttendance: new Map<string, PassRow[]>() };

  const passesByAttendance = new Map<string, PassRow[]>();
  for (const p of passes) {
    if (!p.attendance_id) continue;
    const key = p.attendance_id.toString();
    passesByAttendance.set(key, [...(passesByAttendance.get(key) || []), p]);
  }

  const code = normalizePassCode(query);
  const digits = query.replace(/\D/g, '');
  const memberNo = /^\d{1,5}$/.test(query) ? normalizeNo(query) : null;
  const lower = query.toLowerCase();
  const nameQuery = collapse(query);

  const matches = attendees.filter((a) => {
    const own = passesByAttendance.get(a.attendanceId.toString()) || [];
    if (code && own.some((p) => p.daily_qr_token === code)) return true;
    if (memberNo && a.memberNo && normalizeNo(a.memberNo) === memberNo) return true;
    if (a.ticketCode && a.ticketCode.toLowerCase() === lower) return true;
    if (lower.includes('@') && a.email.toLowerCase() === lower) return true;
    if (digits.length >= 9 && a.phone.replace(/\D/g, '') === digits) return true;
    return nameQuery.length >= 2 && collapse(a.name).includes(nameQuery);
  });

  return { attendees: matches.slice(0, limit), passesByAttendance };
}
