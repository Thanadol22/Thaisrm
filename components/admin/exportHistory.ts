import { registrationStatusLabel } from '@/lib/registrationStatus';
import { programFormatOf } from '@/lib/services/attendanceFormatService';
import { assignListNumbers, printedPlaceOf } from '@/lib/attendeeListOrder';
import type { ExportTone } from '@/lib/export/tableExport';
import type { AttendeeItem, MeetingItem } from './types';
import { isMainProgram } from '@/lib/registrationRules';

/* ─── ประวัติการส่งออกรายชื่อ (ใช้ร่วมกันระหว่างหน้าต่างส่งออกและเมนูส่งออกรายชื่อ) ─── */

/** รอบการส่งออกที่บันทึกไว้ (ลำดับรอบนับแยกตามรายการ: ทุกโปรแกรม / แต่ละโปรแกรม) */
export interface PrintBatchInfo {
  no: number;
  listKey?: string;
  listLabel?: string;
  printedAt: string;
  printedBy: string;
  kind?: string;
  attendanceIds: string[];
  /** no = ลำดับในไฟล์ที่ส่งออก (รอบเก่าที่บันทึกก่อนเก็บลำดับไม่มี) */
  people?: { id: string; name: string; code: string; no?: number }[];
}

/** { meetingId: PrintBatchInfo[] } */
export type PrintBatchMap = Record<string, PrintBatchInfo[]>;

export const ALL_LIST = 'all';
export const ALL_LIST_LABEL = 'ทุกโปรแกรม';
export const listKeyOf = (b: PrintBatchInfo) => b.listKey || ALL_LIST;

export type MemberGroup = 'member' | 'non_member';
export type Format = 'onsite' | 'online';
export const MEMBER_TEXT: Record<MemberGroup, string> = { member: 'สมาชิก', non_member: 'บุคคลทั่วไป' };
export const FORMAT_TEXT: Record<Format, string> = { onsite: 'ออนไซต์', online: 'ออนไลน์' };
export const memberGroupOf = (a: AttendeeItem): MemberGroup => (a.memberType === 'บุคคลทั่วไป' ? 'non_member' : 'member');

/** รายการที่นับรอบแยกกัน = โปรแกรม + ประเภทผู้เข้าร่วม + รูปแบบ ('all' = ไม่แยก) */
export interface ListParts {
  program: string;
  member: 'all' | MemberGroup;
  format: 'all' | Format;
}

/** ส่วนโปรแกรมของรายการ: หลายโปรแกรมคั่นด้วย + (เรียงรหัส ให้ได้รหัสเดิมไม่ว่าเลือกลำดับไหน) */
export const programPartFor = (programIds: string[]) => (programIds.length ? [...programIds].sort().join('+') : ALL_LIST);
export const programIdsOf = (programPart: string) => (!programPart || programPart === ALL_LIST ? [] : programPart.split('+'));

/** รหัสรายการ เช่น 'main|m:member|f:onsite' (ไม่เลือกประเภท/รูปแบบ = รหัสโปรแกรมอย่างเดียว เข้ากับรอบที่บันทึกก่อนหน้า) */
export const listKeyFor = ({ program, member, format }: ListParts) =>
  [program || ALL_LIST, member !== 'all' && `m:${member}`, format !== 'all' && `f:${format}`].filter(Boolean).join('|');

export const parseListKey = (key: string): ListParts => {
  const [program, ...rest] = (key || ALL_LIST).split('|');
  const m = rest.find((p) => p.startsWith('m:'))?.slice(2);
  const f = rest.find((p) => p.startsWith('f:'))?.slice(2);
  return {
    program: program || ALL_LIST,
    member: m === 'member' || m === 'non_member' ? m : 'all',
    format: f === 'onsite' || f === 'online' ? f : 'all',
  };
};

export const listLabelFor = (programLabel: string, { member, format }: Pick<ListParts, 'member' | 'format'>) =>
  [programLabel, member !== 'all' && MEMBER_TEXT[member], format !== 'all' && FORMAT_TEXT[format]].filter(Boolean).join(' · ');
export const KIND_TEXT: Record<string, string> = { excel: 'Excel', pdf: 'PDF' };

/* ─── ไฮไลท์แยกสีตามรอบที่ส่งออกครั้งแรก (ใช้ทั้งไฟล์ส่งออกและไฟล์เทียบรายชื่อ) ─── */
/** สีของแต่ละรอบ วนซ้ำเมื่อเกิน — สีเขียวใช้กับรายชื่อใหม่ สีแดงใช้กับรายชื่อที่หายไป */
const ROUND_TONES: ExportTone[] = ['blue', 'violet', 'teal', 'amber', 'slate'];
export const NEW_TONE: ExportTone = 'green';
export const roundTone = (no: number): ExportTone => ROUND_TONES[(no - 1) % ROUND_TONES.length];
export const TONE_NAME: Record<ExportTone, string> = {
  blue: 'สีฟ้า',
  violet: 'สีม่วง',
  teal: 'สีเขียวอมฟ้า',
  amber: 'สีเหลือง',
  slate: 'สีเทา',
  green: 'สีเขียว',
  red: 'สีแดง',
};

/** รอบแรกที่แต่ละคนถูกส่งออก จากรอบของรายการเดียวกัน */
export function firstRoundOf(rounds: PrintBatchInfo[]): Map<string, number> {
  const out = new Map<string, number>();
  [...rounds].sort((x, y) => x.no - y.no).forEach((b) => b.attendanceIds.forEach((id) => out.has(id) || out.set(id, b.no)));
  return out;
}

/** จำนวนคนแยกตามรอบแรกที่ส่งออก (null = รายชื่อใหม่ที่ยังไม่เคยส่งออก) เรียงรอบเก่าก่อน รายชื่อใหม่ท้ายสุด */
export function roundGroupsOf(ids: string[], first: Map<string, number>): { no: number | null; count: number }[] {
  const counts = new Map<number | null, number>();
  ids.forEach((id) => {
    const no = first.get(id) ?? null;
    counts.set(no, (counts.get(no) || 0) + 1);
  });
  return [...counts.entries()]
    .map(([no, count]) => ({ no, count }))
    .sort((x, y) => (x.no ?? Infinity) - (y.no ?? Infinity));
}

export const roundGroupTone = (no: number | null) => (no === null ? NEW_TONE : roundTone(no));
export const roundGroupText = (no: number | null) => (no === null ? 'รายชื่อใหม่' : `รอบที่ ${no}`);
/** คำอธิบายสีไฮไลท์ เช่น "สีฟ้า = รอบที่ 1 (65 คน) · สีเขียว = รายชื่อใหม่ (5 คน)" */
export const roundLegend = (groups: { no: number | null; count: number }[]) =>
  groups.map((g) => `${TONE_NAME[roundGroupTone(g.no)]} = ${roundGroupText(g.no)} ${g.count} คน`).join(' · ');

export const printDateText = (iso: string) =>
  new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' });
export const printDateTimeText = (iso: string) =>
  new Date(iso).toLocaleString('th-TH', {
    day: 'numeric',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Bangkok',
  });

/**
 * ชื่อไฟล์ส่งออก (ไม่รวมนามสกุล): ส่วนต่าง ๆ คั่นด้วย _ ต่อท้ายวันที่ส่งออก
 * เช่น รายชื่อผู้เข้าร่วม_TSRM2026_Main_สมาชิก_ออนไซต์_รอบที่3_2026-10-09
 */
export function exportFileName(parts: (string | false | null | undefined)[]) {
  const date = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
  return [...parts, date]
    .filter((p): p is string => Boolean(p && p.trim()))
    // ตัดอักขระที่ใช้ในชื่อไฟล์ไม่ได้ และช่องว่าง เป็นขีดเดียว
    .map((p) => p.trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, ''))
    .join('_')
    .slice(0, 180);
}

export async function fetchPrintBatches(): Promise<PrintBatchMap> {
  const res = await fetch('/api/admin/print-batches');
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error || 'โหลดประวัติการส่งออกไม่สำเร็จ');
  return json.batches || {};
}

export async function deletePrintBatch(meetingId: string, listKey: string, no: number): Promise<PrintBatchMap> {
  const params = new URLSearchParams({ meetingId, listKey, no: String(no) });
  const res = await fetch(`/api/admin/print-batches?${params}`, { method: 'DELETE' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error || 'ลบรอบไม่สำเร็จ');
  return json.batches || {};
}

/* ─── ข้อมูลผู้ลงทะเบียนที่ใช้ร่วมกัน ─── */

export interface ExportProgram {
  id: string;
  name: string;
  type?: string;
  format?: string;
}

type Activity = { id?: string | number; name?: string; type?: string; format?: string } | null;

/** โปรแกรมของรอบการประชุม */
export const programsOf = (m?: MeetingItem): ExportProgram[] =>
  m && Array.isArray(m.activities)
    ? (m.activities as Activity[])
        .filter((act): act is NonNullable<Activity> => Boolean(act && act.id))
        .map((act) => ({ id: String(act.id), name: String(act.name || act.id), type: act.type, format: act.format }))
    : [];


/**
 * ชื่อย่อโปรแกรมสำหรับชื่อไฟล์: การประชุมหลัก = Main, ชื่อขึ้นต้น WS/Workshop + เลข ใช้เลขนั้น
 * นอกนั้นใช้ลำดับของโปรแกรมย่อยในงาน (WS1, WS2, …)
 */
export function programShortName(programs: ExportProgram[], prog: ExportProgram) {
  if (isMainProgram(prog)) return 'Main';
  const named = prog.name.match(/^\s*(?:ws|workshop)\s*[-.#]?\s*(\d+)/i);
  if (named) return `WS${named[1]}`;
  const index = programs.filter((p) => !isMainProgram(p)).findIndex((p) => p.id === prog.id);
  return index >= 0 ? `WS${index + 1}` : prog.name;
}

/** รายการที่นับรอบแยกกัน = รอบการประชุม + โปรแกรม (หลายโปรแกรมได้) + ประเภทผู้เข้าร่วม + รูปแบบ */
export interface SelectedList {
  meeting: MeetingItem;
  key: string;
  label: string;
  /** ว่าง = ทุกโปรแกรม */
  progs: ExportProgram[];
  member: 'all' | MemberGroup;
  format: 'all' | Format;
}

/** รายการจากตัวกรองที่เลือกในหน้าต่างส่งออก (ต้องเลือกรอบการประชุมเดียว) — เลือกครบทุกตัวเลือก = ทั้งหมด */
export function listFromSelection(meetings: MeetingItem[], sel: Record<string, string[]>): SelectedList | null {
  const meeting = sel.meeting?.length === 1 ? meetings.find((m) => m.id === sel.meeting[0]) : undefined;
  if (!meeting) return null;
  const progs = programsOf(meeting).filter((p) => sel.program?.includes(p.id));
  const m = sel.memberGroup?.length === 1 ? sel.memberGroup[0] : undefined;
  const f = sel.format?.length === 1 ? sel.format[0] : undefined;
  const parts: ListParts = {
    program: programPartFor(progs.map((p) => p.id)),
    member: m === 'member' || m === 'non_member' ? m : 'all',
    format: f === 'onsite' || f === 'online' ? f : 'all',
  };
  const programLabel = progs.length ? progs.map((p) => p.name).join(' + ') : ALL_LIST_LABEL;
  return { meeting, key: listKeyFor(parts), label: listLabelFor(programLabel, parts), progs, member: parts.member, format: parts.format };
}

/** ค่าที่เลือกในหน้าต่างส่งออกของรายการที่บันทึกไว้ (ใช้กดเลือกรายการที่เคยส่งออก) */
export function selectionForList(meetingId: string, key: string): Record<string, string[]> {
  const parts = parseListKey(key);
  return {
    meeting: [meetingId],
    program: programIdsOf(parts.program),
    memberGroup: parts.member === 'all' ? [] : [parts.member],
    format: parts.format === 'all' ? [] : [parts.format],
  };
}

/** ผู้ที่ไม่มีข้อมูลโปรแกรมในสลิป ถือว่าลงทะเบียนเฉพาะการประชุมหลัก */
export const attendeeHasProgram = (a: AttendeeItem, prog: { id: string; name: string; type?: string }) => {
  if (!a.programs || a.programs.length === 0) return isMainProgram(prog);
  return a.programs.some((p) => p.id === prog.id || (!!p.name && p.name === prog.name));
};

/** เช็คอินโปรแกรมนี้แล้วหรือไม่ — นับจากบัตรของโปรแกรมนั้นที่สแกนแล้วเท่านั้น (checkInStatus เป็นสถานะรวมทั้งรายการ) */
export const attendeeCheckedInProgram = (a: AttendeeItem, prog: { id: string }) =>
  !!a.programCheckins?.some((c) => c.programId === prog.id);

export type PaymentGroup = 'paid' | 'pending' | 'rejected';

// paymentStatus ของผู้เข้าร่วมมาจากสถานะสลิป: paid = อนุมัติแล้ว, pending = ยังไม่อนุมัติ
export const paymentGroupOf = (a: AttendeeItem): PaymentGroup =>
  a.paymentStatus === 'paid' ? 'paid' : a.paymentStatus === 'rejected' ? 'rejected' : 'pending';

// ชื่อสถานะดึงจากสถานะกลาง (lib/registrationStatus.ts)
export const paymentGroupLabel = (g: PaymentGroup) =>
  registrationStatusLabel(g === 'paid' ? 'registered' : g === 'rejected' ? 'rejected' : 'pending');

/** รอบการประชุมที่เลือกเริ่มต้น: กำลังจัด > ใกล้ถึง > รอบแรก */
export const defaultMeetingOf = (meetings: MeetingItem[]) =>
  meetings.find((m) => m.status === 'ongoing') || meetings.find((m) => m.status === 'upcoming') || meetings[0];

/**
 * รอบล่าสุด: รอบที่ยังไม่จบ (กำลังจัดหรือใกล้ถึง) ที่วันประชุมใหม่สุด ถ้าจบหมดแล้วใช้รอบที่วันประชุมใหม่สุด
 * ตรงกับรอบที่หน้าลงทะเบียนสาธารณะเปิดรับ (getLatestActiveMeeting ใน lib/services/meetingService.ts)
 */
export const latestMeetingOf = (meetings: MeetingItem[]) => {
  const open = meetings.filter((m) => m.status !== 'completed');
  return [...(open.length > 0 ? open : meetings)].sort((a, b) => (b.meetingDate || '').localeCompare(a.meetingDate || ''))[0];
};

/* ─── ลำดับรายชื่อของแต่ละรายการ (หน้าตรวจสอบ ไฟล์ส่งออก และประวัติการส่งออกใช้ชุดเดียวกัน) ─── */

/** รูปแบบการเข้าร่วมเป็นของการประชุมหลัก — โปรแกรมที่เปิดรูปแบบเดียวใช้รูปแบบของโปรแกรมนั้น */
export const attendeeFormatOf = (a: AttendeeItem, prog?: ExportProgram): Format => {
  const base: Format = a.attendanceType === 'online' ? 'online' : 'onsite';
  return prog ? programFormatOf(prog, base) : base;
};

/** ผู้ลงทะเบียนปัจจุบันของรายการ (ไม่นับที่ไม่ผ่านการตรวจสอบ) */
export function listMembersOf(
  meetingAttendees: AttendeeItem[],
  list: { progs: ExportProgram[]; member: 'all' | MemberGroup; format: 'all' | Format }
) {
  return meetingAttendees.filter(
    (a) =>
      paymentGroupOf(a) !== 'rejected' &&
      (list.progs.length === 0 || list.progs.some((p) => attendeeHasProgram(a, p))) &&
      (list.member === 'all' || memberGroupOf(a) === list.member) &&
      (list.format === 'all' ||
        (list.progs.length
          ? list.progs.some((p) => attendeeHasProgram(a, p) && attendeeFormatOf(a, p) === list.format)
          : attendeeFormatOf(a) === list.format))
  );
}

/** ลำดับของทุกคนในรายการ: เลขที่ส่งออกแล้วคงเดิม คนที่ยังไม่เคยส่งออกต่อท้ายตามลำดับชื่อ */
export function listNumbersFor(
  meetingAttendees: AttendeeItem[],
  list: { key: string; progs: ExportProgram[]; member: 'all' | MemberGroup; format: 'all' | Format },
  meetingBatches: PrintBatchInfo[]
) {
  return assignListNumbers(
    listMembersOf(meetingAttendees, list),
    meetingBatches.filter((b) => listKeyOf(b) === list.key)
  );
}

export interface AttendeeListPlace {
  no: number;
  /** รหัสรายการ เช่น 'main|m:member|f:onsite' */
  key: string;
  label: string;
  /** false = ยังไม่เคยส่งออก (เลขอาจเปลี่ยนจนกว่าจะส่งออก) */
  printed: boolean;
}

/**
 * ลำดับของแต่ละคนในรายการของแต่ละโปรแกรม — คีย์ 'attendanceId|programId'
 * ส่งออกแล้ว = เลขในรายชื่อที่ส่งออก (ตรงกับหน้าสแกน) ยังไม่ส่งออก = เลขที่จะได้ในรายการล่าสุดที่คนนี้อยู่
 * (ยังไม่มีรายการของโปรแกรมนี้ = รายการแยกประเภทผู้เข้าร่วมและรูปแบบ)
 */
export function buildListPlaces(meetingAttendees: AttendeeItem[], programs: ExportProgram[], meetingBatches: PrintBatchInfo[]) {
  const out = new Map<string, AttendeeListPlace>();
  const numbersByKey = new Map<string, Map<string, number>>();
  const lastPrinted = new Map<string, string>();
  meetingBatches.forEach((b) => {
    const key = listKeyOf(b);
    if ((lastPrinted.get(key) || '') < b.printedAt) lastPrinted.set(key, b.printedAt);
  });
  for (const prog of programs) {
    const savedKeys = [...lastPrinted.keys()]
      .filter((key) => parseListKey(key).program === prog.id)
      .sort((x, y) => (lastPrinted.get(x)! < lastPrinted.get(y)! ? 1 : -1));
    for (const a of meetingAttendees) {
      if (!attendeeHasProgram(a, prog)) continue;
      const printed = printedPlaceOf(meetingBatches, a.id, prog.id);
      if (printed) {
        out.set(`${a.id}|${prog.id}`, { no: printed.no, key: printed.listKey, label: printed.listLabel, printed: true });
        continue;
      }
      if (paymentGroupOf(a) === 'rejected') continue;
      const member = memberGroupOf(a);
      const format = attendeeFormatOf(a, prog);
      const fits = (p: ListParts) => (p.member === 'all' || p.member === member) && (p.format === 'all' || p.format === format);
      const key = savedKeys.find((k) => fits(parseListKey(k))) || listKeyFor({ program: prog.id, member, format });
      const parts = parseListKey(key);
      if (!numbersByKey.has(key)) {
        numbersByKey.set(key, listNumbersFor(meetingAttendees, { key, progs: [prog], member: parts.member, format: parts.format }, meetingBatches));
      }
      const no = numbersByKey.get(key)!.get(a.id);
      if (no) out.set(`${a.id}|${prog.id}`, { no, key, label: listLabelFor(prog.name, parts), printed: false });
    }
  }
  return out;
}
