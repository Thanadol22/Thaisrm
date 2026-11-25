import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import {
  type AttendeeMatch,
  type AttendeeProgram,
  adminRegistrationTicketCode,
  buildSlipMatcher,
  extractAttendanceType,
  extractAttendeePrograms,
  filterPrimarySlips,
  findGroupPerson,
  isGroupActivities,
  parseActivities,
} from '@/lib/services/attendeeProgramService';
import { type AttendanceFormat, programFormatOf } from '@/lib/services/attendanceFormatService';
import { buildRegistrationIndex } from '@/lib/services/eventPassService';
import { chosenFormatOf } from '@/lib/services/formatChangeService';
import { isAddOnPayload, isSeparateFromPriorPayload } from '@/lib/services/registrationAddOnService';
import {
  type RegistrationStatusKey,
  deriveRegistrationStatus,
  normalizeRegistrationStatus,
} from '@/lib/registrationStatus';
import { memberNoVariants, memberNoWhere, normalizeMemberNo } from '@/lib/memberRules';

/**
 * ค้นหาประวัติการลงทะเบียนรายบุคคล (อ่านอย่างเดียว) สำหรับหน้าผู้ดูแลระบบ
 * ค้นด้วยเลขสมาชิกหรือชื่อ-นามสกุล แล้วรวมสิทธิ์เข้าร่วม รายการลงทะเบียน (สลิป)
 * และการส่งชื่อของบริษัท แยกตามรอบการประชุม
 */

export type HistoryPerson = {
  key: string;
  memberNo: string | null;
  nameTh: string;
  nameEn: string;
  email: string;
  phone: string;
  workplace: string;
  membershipStatus: string | null;
  meetingCount: number;
};

/** หลักสูตรพร้อมรูปแบบที่ใช้เข้าร่วมหลักสูตรนั้น (null = ไม่มีรายการลงทะเบียนให้ดูรูปแบบ) */
export type HistoryProgram = AttendeeProgram & { format: AttendanceFormat | null };

export type HistoryTransaction = {
  slipId: string;
  kind: 'registration' | 'add_on' | 'separate' | 'format_change';
  status: RegistrationStatusKey | null;
  rawStatus: string;
  amount: number;
  isGroup: boolean;
  groupSize: number;
  submittedBy: string;
  companyName: string;
  programs: HistoryProgram[];
  format: 'onsite' | 'online';
  ticketCode: string;
  createdAt: string;
  rejectionReason: string;
};

export type HistoryAttendance = {
  attendanceId: string;
  status: RegistrationStatusKey;
  /** null = ไม่มีรายการลงทะเบียนให้ดูรูปแบบ (เช่น ข้อมูลการเข้าร่วมที่นำเข้าย้อนหลัง) */
  format: 'onsite' | 'online' | null;
  programs: HistoryProgram[];
  channel: 'self' | 'group' | 'sponsor' | 'admin' | 'none';
  companyName: string;
  couponCode: string;
  ticketCode: string;
  netPrice: number | null;
  checkinTime: string | null;
  programCheckins: Array<{ programName: string; date: string; time: string }>;
};

export type HistoryMeeting = {
  meetingId: string;
  meetingName: string;
  meetingDate: string;
  meetingStatus: string | null;
  attendance: HistoryAttendance | null;
  transactions: HistoryTransaction[];
};

const SEARCH_LIMIT = 30;
const NON_MEETING_TYPES = new Set(['membership_registration', 'membership_group_registration']);

const normalizeNo = normalizeMemberNo;
const normalizeMail = (v: unknown) => String(v ?? '').trim().toLowerCase();
const normalizeName = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ');

function tokensOf(q: string): string[] {
  return normalizeName(q).split(' ').filter(Boolean);
}

/* ─── ค้นหาบุคคล ───────────────────────────────────────────────────── */

export async function searchPeople(rawQuery: string): Promise<HistoryPerson[]> {
  const q = normalizeName(rawQuery);
  if (!q) return [];
  const tokens = tokensOf(q);
  const isNumber = /^\d+$/.test(q);

  const nameWhere = (field: string) => ({ AND: tokens.map((t) => ({ [field]: { contains: t, mode: 'insensitive' } })) });

  const members = await prisma.member.findMany({
    where: isNumber
      ? { OR: [{ member_no: q.padStart(4, '0') }, { member_no: q }, { member_no: { contains: q } }] }
      : { OR: [nameWhere('fullNameTh'), nameWhere('fullNameEn')] as Prisma.MemberWhereInput[] },
    select: {
      member_no: true,
      fullNameTh: true,
      fullNameEn: true,
      email: true,
      mobile: true,
      workplace: true,
      membership_status: true,
      _count: { select: { meeting_attendances: true } },
    },
    orderBy: { member_no: 'asc' },
    take: SEARCH_LIMIT,
  });

  const people: HistoryPerson[] = members
    // เลขที่ตรงทั้งหมดขึ้นก่อน
    .sort((a, b) => Number(normalizeNo(b.member_no) === normalizeNo(q)) - Number(normalizeNo(a.member_no) === normalizeNo(q)))
    .map((m) => ({
      key: `m:${m.member_no}`,
      memberNo: m.member_no,
      nameTh: m.fullNameTh,
      nameEn: m.fullNameEn || '',
      email: m.email || '',
      phone: m.mobile || '',
      workplace: m.workplace || '',
      membershipStatus: m.membership_status,
      meetingCount: m._count.meeting_attendances,
    }));

  if (isNumber) return people;

  // บุคคลทั่วไป: จากสิทธิ์เข้าร่วมและรายการลงทะเบียนรายบุคคลที่ไม่มีเลขสมาชิก
  const [attRows, slipRows] = await Promise.all([
    prisma.meeting_attendances.findMany({
      where: { member_no: null, ...(nameWhere('attendee_name') as Prisma.meeting_attendancesWhereInput) },
      select: { meeting_id: true, attendee_name: true, attendee_email: true, attendee_phone: true, workplace: true },
      take: 200,
    }),
    prisma.payment_slips.findMany({
      where: { member_no: null, ...(nameWhere('guest_name') as Prisma.payment_slipsWhereInput) },
      select: { meeting_id: true, guest_name: true, guest_email: true, guest_phone: true, guest_workplace: true },
      take: 200,
    }),
  ]);

  const guests = new Map<string, HistoryPerson & { meetings: Set<string> }>();
  const addGuest = (name: string | null, email: string | null, phone: string | null, workplace: string | null, meetingId: string) => {
    const nameTh = normalizeName(name);
    if (!nameTh) return;
    const key = `g:${normalizeMail(email) || nameTh.toLowerCase()}`;
    const entry = guests.get(key) || {
      key,
      memberNo: null,
      nameTh,
      nameEn: '',
      email: String(email || '').trim(),
      phone: String(phone || '').trim(),
      workplace: String(workplace || '').trim(),
      membershipStatus: null,
      meetingCount: 0,
      meetings: new Set<string>(),
    };
    entry.meetings.add(meetingId);
    entry.meetingCount = entry.meetings.size;
    if (!entry.phone && phone) entry.phone = phone.trim();
    if (!entry.workplace && workplace) entry.workplace = workplace.trim();
    guests.set(key, entry);
  };
  attRows.forEach((r) => addGuest(r.attendee_name, r.attendee_email, r.attendee_phone, r.workplace, r.meeting_id));
  slipRows.forEach((r) => addGuest(r.guest_name, r.guest_email, r.guest_phone, r.guest_workplace, r.meeting_id));

  // ผู้ที่มีอีเมลเดียวกับสมาชิกที่พบแล้ว คือคนเดียวกัน
  const memberEmails = new Set(people.map((p) => normalizeMail(p.email)).filter(Boolean));
  for (const g of guests.values()) {
    if (g.email && memberEmails.has(normalizeMail(g.email))) continue;
    const { meetings: _meetings, ...person } = g; // eslint-disable-line @typescript-eslint/no-unused-vars
    people.push(person);
    if (people.length >= SEARCH_LIMIT) break;
  }
  return people;
}

/* ─── ประวัติรายบุคคล ───────────────────────────────────────────────── */

type PersonRef = {
  memberNo: string | null;
  name: string;
  email: string;
  phone: string;
  /**
   * หน้าที่เจ้าตัวเปิดเอง: ชื่อและเบอร์ในทะเบียนแก้เองได้ จึงใช้จับคู่ไม่ได้ (จะเห็นรายการของคนชื่อเดียวกัน)
   * ใช้ชื่อที่บันทึกไว้ในสิทธิ์เข้าร่วมของรอบนั้นแทน
   */
  selfService?: boolean;
};

export async function resolvePerson(params: { memberNo?: string | null; name?: string | null; email?: string | null }) {
  if (params.memberNo) {
    const no = String(params.memberNo).trim();
    const m = await prisma.member.findFirst({
      where: memberNoWhere(no),
      select: { member_no: true, fullNameTh: true, fullNameEn: true, email: true, mobile: true, workplace: true, membership_status: true },
    });
    if (!m) return null;
    return {
      person: {
        key: `m:${m.member_no}`,
        memberNo: m.member_no,
        nameTh: m.fullNameTh,
        nameEn: m.fullNameEn || '',
        email: m.email || '',
        phone: m.mobile || '',
        workplace: m.workplace || '',
        membershipStatus: m.membership_status,
        meetingCount: 0,
      } satisfies HistoryPerson,
      ref: { memberNo: m.member_no, name: normalizeName(m.fullNameTh), email: m.email || '', phone: m.mobile || '' } as PersonRef,
    };
  }
  const name = normalizeName(params.name);
  const email = String(params.email || '').trim();
  if (!name && !email) return null;
  return {
    person: {
      key: `g:${normalizeMail(email) || name.toLowerCase()}`,
      memberNo: null,
      nameTh: name,
      nameEn: '',
      email,
      phone: '',
      workplace: '',
      membershipStatus: null,
      meetingCount: 0,
    } satisfies HistoryPerson,
    ref: { memberNo: null, name, email, phone: '' } as PersonRef,
  };
}

/** รายการลงทะเบียนนี้เป็นของบุคคลนี้หรือไม่ (รายการกลุ่มดูจากรายชื่อในกลุ่ม) */
type SlipForMatch = { member_no: string | null; guest_email: string | null; guest_name: string | null; selected_activities: unknown };
type GroupPerson = { nameTh?: string; fullNameTh?: string; name?: string } | null;

function slipBelongsTo(slip: SlipForMatch, ref: PersonRef): boolean {
  const no = normalizeNo(ref.memberNo);
  const mail = normalizeMail(ref.email);
  const parsed = parseActivities(slip.selected_activities);
  if (isGroupActivities(parsed)) {
    if (findGroupPerson(parsed, { memberNo: ref.memberNo, email: ref.email || null, phone: ref.phone || null })) return true;
    return parsed.attendees.some(
      (p: GroupPerson) => ref.name && normalizeName(p?.nameTh || p?.fullNameTh || p?.name) === ref.name
    );
  }
  if (no && normalizeNo(slip.member_no || parsed?.memberNo) === no) return true;
  if (no && slip.member_no) return false;
  if (mail && normalizeMail(slip.guest_email) === mail) return true;
  return !!ref.name && normalizeName(slip.guest_name) === ref.name;
}

function slipKind(raw: unknown): HistoryTransaction['kind'] {
  const payload = parseActivities(raw);
  if (payload?.isFormatChange || payload?.type === 'format_change') return 'format_change';
  if (isAddOnPayload(payload)) return 'add_on';
  if (isSeparateFromPriorPayload(payload)) return 'separate';
  return 'registration';
}

const fmtDateTime = (d: Date | null | undefined) =>
  d
    ? d.toLocaleString('th-TH', {
        day: 'numeric',
        month: 'short',
        year: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Bangkok',
      }) + ' น.'
    : '';

export async function getRegistrationHistory(person: PersonRef): Promise<HistoryMeeting[]> {
  const ref: PersonRef = person.selfService ? { ...person, name: '', phone: '' } : person;
  const no = ref.memberNo ? String(ref.memberNo).trim() : null;
  const noVariants = memberNoVariants(no);

  // 1. สิทธิ์เข้าร่วมทุกสถานะ (รวมที่ยกเลิกแล้ว เพื่อให้เห็นประวัติครบ)
  const attendances = await prisma.meeting_attendances.findMany({
    where: no
      ? { member_no: { in: noVariants } }
      : {
          member_no: null,
          OR: [
            ...(ref.email ? [{ attendee_email: { equals: ref.email, mode: 'insensitive' as const } }] : []),
            ...(ref.name ? [{ attendee_name: ref.name }] : []),
          ],
        },
    include: { members: { select: { email: true, mobile: true } } },
  });

  const recordedNames = new Map(person.selfService ? attendances.map((a) => [a.meeting_id, normalizeName(a.attendee_name)]) : []);

  // 2. รายการลงทะเบียน: ค้นแบบหยาบจากคอลัมน์และข้อความใน selected_activities แล้วตรวจซ้ำทีละรายการ
  const needles = [
    ...noVariants.map((v) => `%"${v}"%`),
    ...(ref.email ? [`%${ref.email}%`] : []),
    ...(ref.name ? [`%${ref.name}%`] : []),
    ...[...recordedNames.values()].filter(Boolean).map((n) => `%${n}%`),
  ];
  const candidateIds = needles.length
    ? await prisma.$queryRaw<Array<{ id: bigint }>>`
        SELECT id FROM payment_slips
        WHERE selected_activities::text ILIKE ANY (${needles}::text[])
           OR member_no = ANY (${noVariants}::text[])
           OR (${ref.email} <> '' AND lower(guest_email) = lower(${ref.email}))
           OR (${ref.name} <> '' AND guest_name = ${ref.name})
           OR guest_name = ANY (${[...recordedNames.values()].filter(Boolean)}::text[])`
    : [];
  const candidates = candidateIds.length
    ? await prisma.payment_slips.findMany({
        where: { id: { in: candidateIds.map((r) => r.id) } },
        orderBy: { created_at: 'desc' },
        select: {
          slip_id: true,
          meeting_id: true,
          member_no: true,
          guest_name: true,
          guest_email: true,
          guest_phone: true,
          ticket_code: true,
          amount: true,
          status: true,
          rejection_reason: true,
          selected_activities: true,
          created_at: true,
        },
      })
    : [];
  const slips = candidates.filter((s) => {
    const payload = parseActivities(s.selected_activities);
    return !NON_MEETING_TYPES.has(payload?.type) && slipBelongsTo(s, { ...ref, name: ref.name || recordedNames.get(s.meeting_id) || '' });
  });

  // 3. ชื่อที่บริษัทส่งมา
  const sponsorRows = no
    ? await prisma.sponsor_group_members.findMany({
        where: { member_no: { in: noVariants } },
        include: { sponsor: { select: { name: true } } },
      })
    : ref.email
      ? await prisma.sponsor_group_members.findMany({
          where: { attendee_email: { equals: ref.email, mode: 'insensitive' } },
          include: { sponsor: { select: { name: true } } },
        })
      : [];

  const meetingIds = [...new Set([...attendances.map((a) => a.meeting_id), ...slips.map((s) => s.meeting_id)])];
  if (meetingIds.length === 0) return [];

  const [meetings, checkins] = await Promise.all([
    prisma.meetings.findMany({
      where: { meeting_id: { in: meetingIds } },
      select: { meeting_id: true, meeting_name: true, meeting_date: true, start_date: true, status: true, activities: true },
    }),
    prisma.meeting_daily_checkins.findMany({
      where: { attendance_id: { in: attendances.map((a) => a.attendance_id) }, checkin_status: 'attended' },
      select: { attendance_id: true, program_name: true, checkin_date: true, checkin_time: true },
      orderBy: [{ checkin_date: 'asc' }, { checkin_time: 'asc' }],
    }),
  ]);

  const matchSlip = buildSlipMatcher(filterPrimarySlips(slips), sponsorRows);
  const match: AttendeeMatch = { memberNo: no, email: ref.email || null, phone: ref.phone || null };

  return meetings
    .map((m): HistoryMeeting => {
      // ชื่อหลักสูตรที่สลิปเก็บไว้แค่รหัส เติมชื่อจากรายการหลักสูตรของงาน
      // และหารูปแบบของแต่ละหลักสูตร (เวิร์กช็อปที่เปิดรูปแบบเดียวไม่ตามรูปแบบที่เลือก)
      const defs = (Array.isArray(m.activities) ? m.activities : []) as Array<{ id?: unknown; name?: unknown } | null>;
      const named = (list: AttendeeProgram[], format: AttendanceFormat | null): HistoryProgram[] =>
        list.map((p) => {
          const def = defs.find((d) => String(d?.id) === p.id);
          return {
            id: p.id,
            name: p.name || String(def?.name || p.id),
            format: format ? programFormatOf(def || { id: p.id }, format) : null,
          };
        });

      const meetingSlips = slips.filter((s) => s.meeting_id === m.meeting_id);
      const att = attendances.find((a) => a.meeting_id === m.meeting_id) || null;

      let attendance: HistoryAttendance | null = null;
      if (att) {
        const slip: (typeof slips)[number] | null = matchSlip(att) || null;
        const attMatch: AttendeeMatch = { ...match, email: ref.email || att.attendee_email, phone: ref.phone || att.attendee_phone };
        const programs: AttendeeProgram[] = slip ? extractAttendeePrograms(slip.selected_activities, attMatch) : [];
        const approvedRegs = buildRegistrationIndex(meetingSlips).find(att);
        for (const reg of approvedRegs) {
          for (const prog of reg.programs) {
            if (!programs.some((p) => (prog.id && p.id === prog.id) || (!!prog.name && p.name === prog.name))) programs.push(prog);
          }
        }
        // รูปแบบของการประชุมหลักจากทุกรายการที่อนุมัติแล้ว (กฎเดียวกับหน้ารายชื่อและบัตรเข้างาน)
        const slipFormat = slip ? extractAttendanceType(slip.selected_activities, attMatch) : null;
        const attFormat = approvedRegs.length > 0 ? chosenFormatOf(approvedRegs, m.activities, slipFormat ?? 'onsite') : slipFormat;
        const sponsorRow = sponsorRows.find((r) => r.meeting_id === m.meeting_id);
        const isAdminAdded = slip?.ticket_code === adminRegistrationTicketCode(att.attendance_id);
        const channel: HistoryAttendance['channel'] =
          att.sponsor_company_name || sponsorRow
            ? 'sponsor'
            : isAdminAdded
              ? 'admin'
              : slip && isGroupActivities(parseActivities(slip.selected_activities))
                ? 'group'
                : slip
                  ? 'self'
                  : 'none';

        attendance = {
          attendanceId: att.attendance_id.toString(),
          status: deriveRegistrationStatus({ slipStatus: slip?.status, attendanceStatus: att.attendance_status }),
          format: attFormat,
          programs: named(programs, attFormat),
          channel,
          companyName: att.sponsor_company_name || sponsorRow?.sponsor?.name || '',
          couponCode: att.coupon_code || sponsorRow?.coupon_code || '',
          ticketCode: slip?.ticket_code || sponsorRow?.ticket_code || '',
          netPrice: sponsorRow ? sponsorRow.net_price : null,
          checkinTime: att.checkin_time ? fmtDateTime(att.checkin_time) : null,
          programCheckins: checkins
            .filter((c) => c.attendance_id === att.attendance_id)
            .map((c) => ({
              programName: c.program_name || 'การประชุมหลัก',
              date: c.checkin_date.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }),
              time: c.checkin_time
                ? c.checkin_time.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) + ' น.'
                : '',
            })),
        };
      }

      const transactions = meetingSlips.map((s): HistoryTransaction => {
        const parsed = parseActivities(s.selected_activities);
        const isGroup = isGroupActivities(parsed);
        const format = extractAttendanceType(s.selected_activities, match);
        return {
          slipId: s.slip_id,
          kind: slipKind(s.selected_activities),
          status: normalizeRegistrationStatus(s.status),
          rawStatus: s.status,
          amount: s.amount,
          isGroup,
          groupSize: isGroup ? parsed.attendees.length : 1,
          submittedBy: isGroup ? normalizeName(s.guest_name) : '',
          companyName: (s.ticket_code && sponsorRows.find((r) => r.ticket_code === s.ticket_code)?.sponsor?.name) || '',
          programs: named(extractAttendeePrograms(s.selected_activities, match), format),
          format,
          ticketCode: s.ticket_code || '',
          createdAt: fmtDateTime(s.created_at),
          rejectionReason: s.rejection_reason || '',
        };
      });

      const date = m.start_date || m.meeting_date;
      return {
        meetingId: m.meeting_id,
        meetingName: m.meeting_name,
        meetingDate: date.toISOString().slice(0, 10),
        meetingStatus: m.status,
        attendance,
        transactions,
      };
    })
    .sort((a, b) => b.meetingDate.localeCompare(a.meetingDate));
}
