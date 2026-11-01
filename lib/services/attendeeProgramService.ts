import { isAddOnPayload, isSeparateFromPriorPayload, parseSlipPayload } from '@/lib/services/registrationAddOnService';
import { isMainProgram } from '@/lib/registrationRules';
import { attendeeFormatOf } from '@/lib/services/attendanceFormatService';

/**
 * ข้อมูลการลงทะเบียนรายบุคคลจาก payment_slips.selected_activities
 * (หลักสูตรที่เลือก รูปแบบการเข้าร่วม อีเมล) — ใช้ร่วมกันระหว่างหน้ารายชื่อผู้ลงทะเบียนและระบบบัตรเข้างาน
 * เพื่อให้ทุกหน้าคำนวณสิทธิ์ของผู้เข้าร่วมแต่ละคนตรงกัน
 */

export type AttendeeProgram = { id: string; name: string };

export type AttendeeMatch = { memberNo?: string | null; email?: string | null; phone?: string | null };

export function parseActivities(rawActivities: any): any {
  if (typeof rawActivities !== 'string') return rawActivities || null;
  try {
    return JSON.parse(rawActivities);
  } catch {
    return null;
  }
}

export function isGroupActivities(parsed: any): boolean {
  return Boolean(
    parsed &&
      !Array.isArray(parsed) &&
      (parsed.isGroup || parsed.type === 'conference_group_registration') &&
      Array.isArray(parsed.attendees)
  );
}

// หา attendee ในสลิปกลุ่มที่ตรงกับ member_no / email / phone
export function findGroupPerson(parsed: any, match: AttendeeMatch): any | null {
  const cleanNo = match.memberNo ? String(match.memberNo).trim().replace(/^0+/, '') : '';
  const cleanEmail = match.email?.trim().toLowerCase() || '';
  const cleanPhone = match.phone?.trim() || '';
  return (
    parsed.attendees.find((g: any) => {
      const gNo = String(g?.memberNo || g?.member_no || '').trim().replace(/^0+/, '');
      const gEmail = String(g?.email || g?.attendee_email || '').trim().toLowerCase();
      const gPhone = String(g?.phone || g?.mobile || g?.attendee_phone || '').trim();
      return (cleanNo && gNo === cleanNo) || (cleanEmail && gEmail === cleanEmail) || (cleanPhone && gPhone === cleanPhone);
    }) || null
  );
}

const toPrograms = (list: any[]): AttendeeProgram[] =>
  list
    .map((a: any) =>
      typeof a === 'string'
        ? { id: a, name: '' }
        : { id: String(a?.id ?? ''), name: String(a?.name ?? '') }
    )
    .filter((p) => p.id || p.name);

/** หลักสูตรของผู้เข้าร่วม 1 คนในรายการกลุ่ม */
export function groupPersonPrograms(person: any): AttendeeProgram[] {
  for (const list of [person?.activities, person?.selectedActivities, person?.selectedProgramIds, person?.selectedPrograms]) {
    if (Array.isArray(list) && list.length > 0) return toPrograms(list);
  }
  return [];
}

/** รูปแบบการเข้าร่วมของผู้เข้าร่วม 1 คนในรายการกลุ่ม */
export function groupPersonFormat(person: any): 'onsite' | 'online' {
  // กฎกลางเดียวกับตอนบันทึก/แก้รูปแบบ (attendanceFormatService)
  return attendeeFormatOf(person);
}

/**
 * ชื่อภาษาอังกฤษที่กรอกในฟอร์มลงทะเบียน จาก selected_activities ของสลิป
 * ใช้กับบุคคลทั่วไป ซึ่งไม่มีทะเบียนสมาชิกและ meeting_attendances ไม่มีคอลัมน์ชื่อภาษาอังกฤษ
 */
export function extractAttendeeNameEn(rawActivities: any, match: AttendeeMatch): string {
  const parsed = parseActivities(rawActivities);
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') return '';
  const nameOf = (o: any) => String(o?.nameEn || o?.fullNameEn || o?.full_name_en || '').trim();
  if (isGroupActivities(parsed)) return nameOf(findGroupPerson(parsed, match));
  return nameOf(parsed) || nameOf(parsed.memberPayload) || nameOf(parsed.attendees?.[0]);
}

/**
 * ชื่อภาษาอังกฤษของผู้เข้าร่วมจากสลิป: ดูสลิปที่จับคู่ได้ก่อน
 * สลิปนั้นอาจเป็นรายการลงเพิ่มที่ไม่มีชื่อ จึงหาต่อจากสลิปอื่นในรอบเดียวกันที่มีคนนี้อยู่
 */
export function findAttendeeNameEn(
  matchingSlip: { selected_activities: unknown } | null | undefined,
  meetingSlips: Array<{ selected_activities: unknown; guest_email?: string | null; guest_phone?: string | null }>,
  match: AttendeeMatch
): string {
  const email = String(match.email || '').trim().toLowerCase();
  const phone = String(match.phone || '').trim();
  for (const s of [matchingSlip, ...meetingSlips]) {
    if (!s) continue;
    const parsed = parseActivities(s.selected_activities);
    const guest = s as { guest_email?: string | null; guest_phone?: string | null };
    const isOwn =
      s === matchingSlip ||
      (isGroupActivities(parsed)
        ? Boolean(findGroupPerson(parsed, match))
        : (!!email && guest.guest_email?.trim().toLowerCase() === email) || (!!phone && guest.guest_phone?.trim() === phone));
    const nameEn = isOwn ? extractAttendeeNameEn(s.selected_activities, match) : '';
    if (nameEn) return nameEn;
  }
  return '';
}

/**
 * รูปแบบการเข้าร่วม (ออนไซต์ / ออนไลน์) จาก selected_activities ของสลิป
 * ไม่มีข้อมูลถือว่าเป็นออนไซต์ ตามค่าเริ่มต้นของฟอร์มลงทะเบียน
 */
export function extractAttendanceType(rawActivities: any, match: AttendeeMatch): 'onsite' | 'online' {
  const parsed = parseActivities(rawActivities);
  if (!parsed) return 'onsite';
  const isOnline = (v: any) => String(v || '').toLowerCase() === 'online';

  if (Array.isArray(parsed)) return parsed.some((a: any) => isOnline(a?.format)) ? 'online' : 'onsite';
  if (typeof parsed !== 'object') return 'onsite';

  if (isGroupActivities(parsed)) {
    const person = findGroupPerson(parsed, match);
    return person ? groupPersonFormat(person) : 'onsite';
  }

  return isOnline(parsed.attendanceType) ||
    isOnline(parsed.format) ||
    isOnline(parsed.targetFormat) ||
    isOnline(parsed.memberPayload?.attendanceType)
    ? 'online'
    : 'onsite';
}

/**
 * ดึงรายการโปรแกรมที่ผู้เข้าร่วมเลือกจาก selected_activities ของสลิป
 * - สลิปรายบุคคล: ใช้ activities ระดับบนสุด
 * - สลิปกลุ่ม: หา attendee ที่ตรงกับ member_no / email / phone แล้วใช้ activities ของคนนั้น
 */
export function extractAttendeePrograms(rawActivities: any, match: AttendeeMatch): AttendeeProgram[] {
  const parsed = parseActivities(rawActivities);
  if (!parsed) return [];

  if (Array.isArray(parsed)) return toPrograms(parsed);
  if (typeof parsed !== 'object') return [];

  if (isGroupActivities(parsed)) {
    const person = findGroupPerson(parsed, match);
    return person ? groupPersonPrograms(person) : [];
  }

  const list = Array.isArray(parsed.activities)
    ? parsed.activities
    : Array.isArray(parsed.selectedActivities)
      ? parsed.selectedActivities
      : [];
  return toPrograms(list);
}

/** อีเมลที่ผู้เข้าร่วมกรอกไว้ในรายการลงทะเบียน (ใช้เมื่อไม่มีอีเมลในทะเบียนสมาชิก/สิทธิ์เข้าร่วม) */
export function extractSlipEmail(rawActivities: any, match: AttendeeMatch): string {
  const parsed = parseActivities(rawActivities);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return '';
  if (isGroupActivities(parsed)) {
    const person = findGroupPerson(parsed, match);
    return String(person?.email || person?.attendee_email || '').trim();
  }
  return String(parsed.email || parsed.memberPayload?.email || '').trim();
}

/**
 * ผู้เข้าร่วมลงทะเบียนหลักสูตรนี้หรือไม่ — ผู้ที่ไม่มีข้อมูลหลักสูตรในสลิป ถือว่าลงทะเบียนเฉพาะการประชุมหลัก
 * (ตรงกับหน้าตรวจสอบรายชื่อผู้ลงทะเบียน)
 */
export function attendeeHasProgram(
  programs: AttendeeProgram[],
  prog: { id: string; name: string; type?: string }
): boolean {
  if (!programs || programs.length === 0) return isMainProgram(prog);
  return programs.some((p) => p.id === prog.id || (!!p.name && p.name === prog.name));
}

/**
 * รายการลงทะเบียนหลักของผู้เข้าร่วม — ไม่รวมรายการลงทะเบียนเพิ่มเติม / คำขอเปลี่ยนรูปแบบ
 * (อนุมัติแล้วจะรวมเข้ารายการเดิม) ถ้าไม่กรองออก สลิปที่ใหม่กว่าจะถูกจับคู่แทนและไม่มีรายการกิจกรรม
 */
export function filterPrimarySlips<T extends { selected_activities: unknown }>(slips: T[]): T[] {
  return slips.filter((s) => {
    const payload = parseSlipPayload(s.selected_activities);
    // รายการที่ลงแยกจากรายการเดิมไม่ใช่รายการหลักของคนนั้น: หลักสูตรรวมผ่านดัชนีรายการที่อนุมัติแล้ว
    // (ยังรอตรวจสอบ = ยังไม่ได้สิทธิ์กิจกรรมใหม่)
    return (
      !isAddOnPayload(payload) &&
      !isSeparateFromPriorPayload(payload) &&
      !payload?.isFormatChange &&
      payload?.type !== 'format_change'
    );
  });
}

/** รหัสรายการของการลงทะเบียนที่แอดมินเพิ่มให้ (POST /api/admin/attendees) */
export const adminRegistrationTicketCode = (attendanceId: bigint | number | string) => `TSRM-REG-${attendanceId}`;

type MatchableAttendance = {
  attendance_id?: bigint | number | string | null;
  meeting_id: string;
  member_no?: string | null;
  attendee_email?: string | null;
  attendee_phone?: string | null;
  members?: { email?: string | null; mobile?: string | null } | null;
};

/**
 * จับคู่สิทธิ์เข้าร่วม (meeting_attendances) กับรายการลงทะเบียน (payment_slips)
 * จากเลขสมาชิก อีเมล เบอร์โทร รายชื่อในรายการกลุ่ม และตาราง sponsor_group_members
 * slips ควรเรียงจากใหม่ไปเก่า และผ่าน filterPrimarySlips แล้ว
 */
export function buildSlipMatcher(slips: any[], sponsorGroupMembers: any[]) {
  const slipMapByTicketCode = new Map<string, any>();
  const slipMapByMember = new Map<string, any>();
  const slipMapByEmail = new Map<string, any>();
  const slipMapByPhone = new Map<string, any>();

  slips.forEach((s: any) => {
    if (s.ticket_code && !slipMapByTicketCode.has(s.ticket_code)) {
      slipMapByTicketCode.set(s.ticket_code, s);
    }

    const registerMemberKey = (mNo: string) => {
      if (!mNo) return;
      const cleanNo = String(mNo).trim();
      const paddedNo = cleanNo.padStart(4, '0');
      if (!slipMapByMember.has(`${s.meeting_id}_${cleanNo}`)) {
        slipMapByMember.set(`${s.meeting_id}_${cleanNo}`, s);
      }
      if (!slipMapByMember.has(`${s.meeting_id}_${paddedNo}`)) {
        slipMapByMember.set(`${s.meeting_id}_${paddedNo}`, s);
      }
    };

    const registerEmailKey = (em: string) => {
      if (!em) return;
      const cleanEm = em.trim().toLowerCase();
      if (!slipMapByEmail.has(`${s.meeting_id}_${cleanEm}`)) {
        slipMapByEmail.set(`${s.meeting_id}_${cleanEm}`, s);
      }
    };

    const registerPhoneKey = (ph: string) => {
      if (!ph) return;
      const cleanPh = ph.trim();
      if (!slipMapByPhone.has(`${s.meeting_id}_${cleanPh}`)) {
        slipMapByPhone.set(`${s.meeting_id}_${cleanPh}`, s);
      }
    };

    // 1. Map top-level slip fields
    if (s.member_no) registerMemberKey(s.member_no);
    if (s.guest_email) registerEmailKey(s.guest_email);
    if (s.guest_phone) registerPhoneKey(s.guest_phone);

    // 2. Map all group attendees from selected_activities
    const actObj = parseActivities(s.selected_activities);
    if (actObj && typeof actObj === 'object') {
      const attendees = actObj.attendees || actObj.applicants || [];
      if (Array.isArray(attendees)) {
        attendees.forEach((att: any) => {
          // ผู้ที่ลงเพิ่มซึ่งมีรายการเดิมอยู่แล้ว ใช้รายการเดิมเป็นรายการหลัก (กิจกรรมถูกรวมไว้ที่รายการเดิม)
          // รวมถึงผู้ที่สิทธิ์เดิมไม่มีรายการชำระเงิน: หลักสูตรรวมผ่านดัชนีรายการที่อนุมัติแล้ว
          if (att.isAddOn) return;
          if (att.memberNo) registerMemberKey(att.memberNo);
          if (att.member_no) registerMemberKey(att.member_no);
          if (att.email) registerEmailKey(att.email);
          if (att.attendee_email) registerEmailKey(att.attendee_email);
          if (att.phone) registerPhoneKey(att.phone);
          if (att.mobile) registerPhoneKey(att.mobile);
          if (att.attendee_phone) registerPhoneKey(att.attendee_phone);
        });
      }
    }
  });

  // 3. Map from sponsor_group_members table
  sponsorGroupMembers.forEach((sgm: any) => {
    const s = sgm.ticket_code ? slipMapByTicketCode.get(sgm.ticket_code) : null;
    if (s) {
      if (sgm.member_no) {
        const cleanNo = String(sgm.member_no).trim();
        const paddedNo = cleanNo.padStart(4, '0');
        if (!slipMapByMember.has(`${s.meeting_id}_${cleanNo}`)) {
          slipMapByMember.set(`${s.meeting_id}_${cleanNo}`, s);
        }
        if (!slipMapByMember.has(`${s.meeting_id}_${paddedNo}`)) {
          slipMapByMember.set(`${s.meeting_id}_${paddedNo}`, s);
        }
      }
      if (sgm.attendee_email) {
        const cleanEm = sgm.attendee_email.trim().toLowerCase();
        if (!slipMapByEmail.has(`${s.meeting_id}_${cleanEm}`)) {
          slipMapByEmail.set(`${s.meeting_id}_${cleanEm}`, s);
        }
      }
    }
  });

  return (att: MatchableAttendance): any | null => {
    const mem = att.members;
    // ผู้ที่แอดมินลงทะเบียนให้: รายการผูกกับสิทธิ์เข้าร่วมด้วยรหัสโดยตรง (อีเมล/เบอร์โทรอาจไม่ได้กรอก)
    let matchingSlip: any =
      att.attendance_id != null ? slipMapByTicketCode.get(adminRegistrationTicketCode(att.attendance_id)) || null : null;
    if (!matchingSlip && att.member_no) {
      const cleanNo = String(att.member_no).trim();
      const paddedNo = cleanNo.padStart(4, '0');
      matchingSlip = slipMapByMember.get(`${att.meeting_id}_${cleanNo}`) || slipMapByMember.get(`${att.meeting_id}_${paddedNo}`);
    }
    if (!matchingSlip && att.attendee_email) {
      matchingSlip = slipMapByEmail.get(`${att.meeting_id}_${att.attendee_email.toLowerCase().trim()}`);
    }
    if (!matchingSlip && att.attendee_phone) {
      matchingSlip = slipMapByPhone.get(`${att.meeting_id}_${att.attendee_phone.trim()}`);
    }
    if (!matchingSlip && mem?.email) {
      matchingSlip = slipMapByEmail.get(`${att.meeting_id}_${mem.email.toLowerCase().trim()}`);
    }
    if (!matchingSlip && mem?.mobile) {
      matchingSlip = slipMapByPhone.get(`${att.meeting_id}_${mem.mobile.trim()}`);
    }

    // If matched via sponsor_group_members
    if (!matchingSlip) {
      const matchedSgm = sponsorGroupMembers.find((sg: any) =>
        (att.member_no && String(sg.member_no).trim() === String(att.member_no).trim()) ||
        (att.attendee_email && sg.attendee_email?.trim()?.toLowerCase() === att.attendee_email.trim().toLowerCase())
      );
      if (matchedSgm?.ticket_code) {
        matchingSlip = slipMapByTicketCode.get(matchedSgm.ticket_code);
      }
    }
    return matchingSlip;
  };
}
