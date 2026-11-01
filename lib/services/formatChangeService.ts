/**
 * รูปแบบการเข้าร่วมของผู้ลงทะเบียน 1 คนในงานประชุม (ฝั่งเซิร์ฟเวอร์)
 *
 * คนเดียวอาจมีหลายรายการในงานเดียว (รายบุคคล + รายการกลุ่ม, ลงแยกภายหลัง, หลายบริษัท)
 * หน้ารายชื่อ บัตรเข้างาน และประวัติการลงทะเบียนเลือกอ่านคนละรายการได้
 * การเปลี่ยนรูปแบบจึงต้องปรับทุกรายการของคนนั้นพร้อมกัน ไม่ใช่รายการเดียว
 */

import prisma from '@/lib/prisma';
import { normalizeMemberNo } from '@/lib/memberRules';
import { configuredProgramFormat, isMainProgram } from '@/lib/registrationRules';
import { applyAttendanceFormat, type AttendanceFormat } from '@/lib/services/attendanceFormatService';
import { extractAttendanceType, extractAttendeePrograms } from '@/lib/services/attendeeProgramService';
import { isAddOnPayload, parseSlipPayload } from '@/lib/services/registrationAddOnService';

export type FormatPerson = { memberNo?: string | null; email?: string | null };

export interface PersonRegistration {
  slip: any;
  payload: any;
  /** ตำแหน่งของคนนี้ในรายการกลุ่ม (null = รายการรายบุคคล) */
  attendeeIndexes: number[] | null;
}

const NON_REGISTRATION_TYPES = new Set(['format_change', 'membership_registration', 'membership_group_registration']);

function isRegistrationPayload(payload: any): boolean {
  if (!payload) return false;
  if (Array.isArray(payload)) return true;
  if (typeof payload !== 'object') return false;
  if (payload.isFormatChange || isAddOnPayload(payload) || Array.isArray(payload.applicants)) return false;
  // สมัครสมาชิกพร้อมลงทะเบียนประชุม เก็บรูปแบบไว้ใน memberPayload
  if (payload.type === 'membership_registration') return Boolean(payload.memberPayload?.attendanceType);
  return !NON_REGISTRATION_TYPES.has(payload.type);
}

function isGroupPayload(payload: any): boolean {
  return Boolean(
    payload &&
      !Array.isArray(payload) &&
      (payload.isGroup || payload.type === 'conference_group_registration') &&
      Array.isArray(payload.attendees)
  );
}

/** รายการลงทะเบียนทั้งหมดของคนนี้ในงานประชุม (รอตรวจสอบหรืออนุมัติแล้ว) */
export async function findPersonRegistrations(meetingId: string, person: FormatPerson): Promise<PersonRegistration[]> {
  const key = normalizeMemberNo(person.memberNo);
  let email = String(person.email ?? '').trim().toLowerCase();
  if (!key && !email) return [];
  if (key && !email) {
    // สมาชิกที่บริษัทส่งชื่อมาโดยไม่ระบุเลขสมาชิก จับคู่ด้วยอีเมลในทะเบียนสมาชิก
    const member = await prisma.member.findFirst({
      where: { member_no: { in: [String(person.memberNo).trim(), key, key.padStart(4, '0')] } },
      select: { email: true },
    });
    email = String(member?.email ?? '').trim().toLowerCase();
  }

  const slips = await prisma.payment_slips.findMany({
    where: { meeting_id: meetingId, status: { in: ['pending', 'approved'] } },
    orderBy: { created_at: 'asc' },
  });

  const samePerson = (no: unknown, mail: unknown) => {
    const n = normalizeMemberNo(no);
    if (key) return n === key || (!n && !!email && String(mail ?? '').trim().toLowerCase() === email);
    return !n && !!email && String(mail ?? '').trim().toLowerCase() === email;
  };

  const result: PersonRegistration[] = [];
  for (const slip of slips) {
    const payload = parseSlipPayload(slip.selected_activities);
    if (!isRegistrationPayload(payload)) continue;

    if (isGroupPayload(payload)) {
      const indexes = (payload.attendees as any[])
        .map((att, idx) => ({ att, idx }))
        .filter(({ att }) => att && typeof att === 'object' && samePerson(att.memberNo || att.member_no, att.email || att.attendee_email))
        .map(({ idx }) => idx);
      if (indexes.length > 0) result.push({ slip, payload, attendeeIndexes: indexes });
      continue;
    }

    const slipNo = slip.member_no || (!Array.isArray(payload) ? payload.memberNo : null);
    const slipMail = slip.guest_email || (!Array.isArray(payload) ? payload.email : null);
    if (samePerson(slipNo, slipMail)) result.push({ slip, payload, attendeeIndexes: null });
  }
  return result;
}

/**
 * รูปแบบปัจจุบันของคนนี้จากทุกรายการ — กฎเดียวกับหน้ารายชื่อและบัตรเข้างาน (ดู chosenFormatOf)
 */
export function personFormatOf(regs: PersonRegistration[], person: FormatPerson, meetingActivities: unknown): AttendanceFormat {
  const entries = regs.map((r) => {
    const match = { memberNo: person.memberNo, email: person.email || r.slip.guest_email };
    return {
      programs: extractAttendeePrograms(r.slip.selected_activities, match),
      format: extractAttendanceType(r.slip.selected_activities, match),
    };
  });
  return chosenFormatOf(entries, meetingActivities, entries[0]?.format ?? 'onsite');
}

/**
 * รูปแบบที่ผู้ลงทะเบียนเลือก จากหลายรายการของคนเดียวกัน
 * รูปแบบที่เลือกใช้กับหลักสูตรที่เปิดทั้งสองแบบ (การประชุมหลัก) จึงดูเฉพาะรายการที่มีหลักสูตรแบบนั้น
 * (รายการที่ลงเฉพาะเวิร์กช็อปที่งานเท่านั้นบันทึกเป็นที่งานเสมอ ถ้านำมาใช้ การประชุมหลักจะแสดงผิดรูปแบบ)
 * ไม่มีรายการหลักสูตร = ลงการประชุมหลัก; มีรายการใดเป็นที่งาน ถือว่าที่งาน ตรงกับการออกบัตรเข้างาน
 */
export function chosenFormatOf(
  entries: Array<{ programs: Array<{ id: string; name?: string }>; format: AttendanceFormat }>,
  meetingActivities: unknown,
  fallback: AttendanceFormat
): AttendanceFormat {
  const defs = Array.isArray(meetingActivities) ? meetingActivities : [];
  const selectable = (p: { id: string; name?: string }) => {
    const def = defs.find((d: any) => String(d?.id) === p.id || (!!p.name && d?.name === p.name));
    return def ? configuredProgramFormat(def) === 'both' : isMainProgram(p);
  };
  const relevant = entries.filter((e) => e.programs.length === 0 || e.programs.some(selectable));
  if (relevant.length === 0) return fallback;
  return relevant.some((e) => e.format === 'onsite') ? 'onsite' : 'online';
}

/**
 * ปรับรูปแบบการเข้าร่วมของคนนี้ในทุกรายการของงานประชุม (หลักสูตรที่เปิดรูปแบบเดียวคงรูปแบบเดิม)
 * คืนรายการที่มีการเปลี่ยนแปลงจริง — เรียกซ้ำได้ (รายการที่ตรงแล้วจะไม่ถูกบันทึกซ้ำ)
 */
export async function applyFormatToPerson(
  meetingId: string,
  person: FormatPerson,
  format: AttendanceFormat,
  regs?: PersonRegistration[]
): Promise<PersonRegistration[]> {
  const list = regs ?? (await findPersonRegistrations(meetingId, person));
  if (list.length === 0) return [];

  const meeting = await prisma.meetings.findUnique({ where: { meeting_id: meetingId }, select: { activities: true } });
  const meetingActivities = Array.isArray(meeting?.activities) ? (meeting!.activities as any[]) : [];

  const changed: PersonRegistration[] = [];
  for (const reg of list) {
    let next = reg.payload;
    if (reg.attendeeIndexes) {
      for (const idx of reg.attendeeIndexes) next = applyAttendanceFormat(next, format, meetingActivities, idx);
    } else {
      next = applyAttendanceFormat(next, format, meetingActivities, null);
    }
    // เทียบโดยไม่นับเวลาที่เปลี่ยนรูปแบบ (บันทึกใหม่ทุกครั้งที่เรียก)
    const strip = (v: any) => JSON.stringify(v, (k, val) => (k === 'formatUpdatedAt' ? undefined : val));
    if (strip(next) === strip(reg.payload)) continue;
    await prisma.payment_slips.update({ where: { slip_id: reg.slip.slip_id }, data: { selected_activities: next } });
    changed.push({ ...reg, payload: next });
  }
  return changed;
}
