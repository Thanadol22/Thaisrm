'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { History, Trash2 } from 'lucide-react';
import { ExportDialog, type ExportColumn, type ExportFilter, type ExportSelections } from './ExportDialog';
import type { ExportChart, ExportSummaryTable, ExportTone } from '@/lib/export/tableExport';
import { programFormatOf } from '@/lib/services/attendanceFormatService';
import { assignListNumbers, attendeeNameEn, attendeeNameTh, compareListNames, sortByListNumbers } from '@/lib/attendeeListOrder';
import { AttendeeItem, MeetingItem } from './types';
import {
  ALL_LIST_LABEL,
  KIND_TEXT,
  deletePrintBatch,
  exportFileName,
  fetchPrintBatches,
  firstRoundOf,
  MEMBER_TEXT,
  listFromSelection,
  listKeyOf,
  memberGroupOf,
  printDateText,
  printDateTimeText,
  programShortName,
  programsOf,
  roundGroupsOf,
  roundGroupText,
  roundGroupTone,
  roundLegend,
  type ExportProgram,
  type MemberGroup,
  type PaymentGroup,
  type PrintBatchInfo,
  type PrintBatchMap,
} from './exportHistory';
import { CHECKIN_STATUS_LABEL } from '@/lib/statusLabels';

export type { ExportProgram };

/* ─── ส่งออกรายชื่อผู้เข้าร่วมประชุม (หน้าตรวจสอบผู้เข้าร่วม) ─────────────────────
 * เลือกรอบการประชุมได้ในหน้าต่าง โปรแกรมแสดงเมื่อเลือกรอบเดียว (โปรแกรมเป็นของแต่ละรอบ)
 */

type Format = 'onsite' | 'online';
type RowFormat = Format | 'mixed';

export interface AttendeeExportFilters {
  /** ว่าง = ทุกสถานะ */
  payment: PaymentGroup[];
  format: 'all' | Format;
  program: string;
  /** เลือกหลายโปรแกรม (ใช้แทน program) */
  programs?: string[];
  checkIn: 'all' | 'checked_in' | 'not_checked_in';
  memberGroup?: 'all' | MemberGroup;
}

export interface AttendeeExportModalProps {
  onClose: () => void;
  /** ผู้ลงทะเบียนทุกรอบ */
  attendees: AttendeeItem[];
  meetings: MeetingItem[];
  /** รอบที่เลือกอยู่ในหน้า ('all' = ทุกรอบ) */
  initialMeetingId: string;
  initialFilters: AttendeeExportFilters;
  search: string;
  matchesSearch: (a: AttendeeItem) => boolean;
  hasProgram: (a: AttendeeItem, prog: ExportProgram) => boolean;
  paymentGroup: (a: AttendeeItem) => PaymentGroup;
  paymentLabel: (g: PaymentGroup) => string;
  /** แจ้งเมื่อประวัติการส่งออกเปลี่ยน (บันทึกรอบใหม่ / ลบรอบ) */
  onHistoryChange?: (batches: PrintBatchMap) => void;
  /** แสดงในหน้า (เมนูส่งออกรายชื่อ) — ซ่อนรายการรอบในหน้าต่าง เพราะหน้าแสดงตารางรอบเอง */
  inline?: boolean;
  /** ค่าที่เลือก (ควบคุมจากหน้า) */
  selection?: ExportSelections;
  onSelectionChange?: (sel: ExportSelections) => void;
  /** ประวัติการส่งออกจากหน้า (ส่งมา = ไม่โหลดเอง) null = กำลังโหลด */
  batches?: PrintBatchMap | null;
  batchesError?: string;
  /** แสดงในหน้า: เนื้อหาต่อท้ายคอลัมน์หลัก ใต้ตัวอย่างข้อมูล */
  after?: React.ReactNode;
}

const FORMAT_TEXT: Record<RowFormat, string> = { onsite: 'ออนไซต์', online: 'ออนไลน์', mixed: 'ออนไลน์และออนไซต์' };
const FORMAT_TONE: Record<RowFormat, ExportTone> = { onsite: 'blue', online: 'violet', mixed: 'teal' };
const PAYMENT_TONE: Record<PaymentGroup, ExportTone> = { paid: 'green', pending: 'amber', rejected: 'red' };
const CHECKIN_TEXT = { checked_in: CHECKIN_STATUS_LABEL.checked_in, not_checked_in: CHECKIN_STATUS_LABEL.not_checked_in } as const;

/** เช็คอินแล้วหรือไม่ — เลือกโปรแกรมแล้วนับจากบัตรที่เจ้าหน้าที่สแกนของโปรแกรมนั้นเท่านั้น */
const checkedInFor = (a: AttendeeItem, prog?: ExportProgram) =>
  prog ? !!a.programCheckins?.some((c) => c.programId === prog.id) : a.checkInStatus === 'checked_in';

/** เรียงชื่อตามพจนานุกรมไทย (สระหน้า เ แ โ ใ ไ เรียงตามพยัญชนะ) */
const thaiCollator = new Intl.Collator('th', { sensitivity: 'base', numeric: true });

/** รายการที่เลือกอยู่: รอบการประชุมเดียว + โปรแกรม (ไม่เลือก = ทุกโปรแกรม) */
type ExportList = { meetingId: string; key: string; label: string };
/** เทียบกับรอบล่าสุดของรายการ / ไม่เทียบ / รอบที่ระบุ */
type CompareChoice = 'latest' | 'none' | number;

const scanText =(a: AttendeeItem, prog: ExportProgram | undefined, withName: boolean) =>
  (a.programCheckins || [])
    .filter((c) => !prog || c.programId === prog.id)
    .map((c) => [withName ? c.programName : '', c.date, c.time].filter(Boolean).join(' '))
    .join(', ');

export function AttendeeExportModal({
  onClose,
  attendees,
  meetings,
  initialMeetingId,
  initialFilters,
  search,
  matchesSearch,
  hasProgram,
  paymentGroup,
  paymentLabel,
  onHistoryChange,
  inline = false,
  selection,
  onSelectionChange,
  batches: sharedBatches,
  batchesError = '',
  after,
}: AttendeeExportModalProps) {
  // ประวัติการส่งออกทุกงาน: { meetingId: PrintBatch[] } — หน้าส่งมาให้ หรือโหลดเอง
  const shared = sharedBatches !== undefined;
  const [ownBatches, setPrintBatches] = useState<PrintBatchMap | null>(null);
  const [ownLoadError, setPrintLoadError] = useState('');
  const printBatches = shared ? sharedBatches : ownBatches;
  const printLoadError = shared ? batchesError : ownLoadError;
  const [record, setRecord] = useState(true);
  const [compareChoice, setCompareChoice] = useState<CompareChoice>('latest');
  const [deleting, setDeleting] = useState('');
  const [historyError, setHistoryError] = useState('');
  useEffect(() => {
    if (shared) return;
    let active = true;
    fetchPrintBatches()
      .then((batches) => active && setPrintBatches(batches))
      .catch((err) => active && setPrintLoadError(err instanceof Error ? err.message : 'โหลดประวัติการส่งออกไม่สำเร็จ'));
    return () => {
      active = false;
    };
  }, [shared]);
  /** รอบแรกที่แต่ละรายชื่อถูกส่งออก แยกตามรายการ ('งาน|รายการ') และรวมทุกรายการ ('*') */
  const firstPrintOf = useMemo(() => {
    const out = new Map<string, Map<string, PrintBatchInfo>>();
    const put = (key: string, id: string, b: PrintBatchInfo) => {
      if (!out.has(key)) out.set(key, new Map());
      const map = out.get(key)!;
      const cur = map.get(id);
      if (!cur || b.printedAt < cur.printedAt) map.set(id, b);
    };
    Object.entries(printBatches || {}).forEach(([meetingId, list]) =>
      list.forEach((b) =>
        b.attendanceIds.forEach((id) => {
          put(`${meetingId}|${listKeyOf(b)}`, id, b);
          put('*', id, b);
        })
      )
    );
    return out;
  }, [printBatches]);
  // รายชื่อของแต่ละรอบเป็น Set (ใช้ซ้ำทุกแถวตอนเทียบ)
  const idSets = useMemo(
    () => new Map(Object.values(printBatches || {}).flatMap((list) => list.map((b) => [b, new Set(b.attendanceIds)] as const))),
    [printBatches]
  );

  const meetingOf = (a: AttendeeItem) => meetings.find((m) => a.meetingId === m.id || a.meetingTitle === m.titleTh);
  const meetingIdOf = (a: AttendeeItem) => meetingOf(a)?.id || a.meetingId;
  /** รอบที่เลือก (เลือกรอบเดียวเท่านั้นจึงมีโปรแกรมให้เลือก) */
  const selectedMeeting = (sel: ExportSelections) =>
    sel.meeting?.length === 1 ? meetings.find((m) => m.id === sel.meeting[0]) : undefined;
  /** โปรแกรมที่เลือก (เลือกได้หลายโปรแกรม) */
  const selectedPrograms = (sel: ExportSelections) => programsOf(selectedMeeting(sel)).filter((p) => sel.program?.includes(p.id));
  /** เลือกโปรแกรมเดียว = ใช้รูปแบบและการเช็คอินของโปรแกรมนั้น */
  const programOf = (sel: ExportSelections) => {
    const progs = selectedPrograms(sel);
    return progs.length === 1 ? progs[0] : undefined;
  };

  /* ─── ประวัติการส่งออกและการเทียบรายชื่อ (ใช้ได้เมื่อเลือกรอบการประชุมเดียว) ─── */
  // ประเภทผู้เข้าร่วมและรูปแบบที่เลือก แยกเป็นรายการของตัวเอง (นับรอบแยกกัน)
  const listOf = (sel: ExportSelections): ExportList | null => {
    const list = printBatches ? listFromSelection(meetings, sel) : null;
    return list && { meetingId: list.meeting.id, key: list.key, label: list.label };
  };
  const batchesOf = (list: ExportList | null) =>
    list
      ? (printBatches?.[list.meetingId] || []).filter((b) => listKeyOf(b) === list.key).sort((x, y) => x.no - y.no)
      : [];
  const firstPrintIn = (sel: ExportSelections) => {
    const list = listOf(sel);
    return firstPrintOf.get(list ? `${list.meetingId}|${list.key}` : '*');
  };
  const idsOf = (b: PrintBatchInfo) => idSets.get(b) || new Set(b.attendanceIds);
  /** รอบที่ใช้เทียบรายชื่อ */
  const compareBase = (sel: ExportSelections) => {
    const list = batchesOf(listOf(sel));
    if (compareChoice === 'none' || list.length === 0) return undefined;
    return (compareChoice !== 'latest' && list.find((b) => b.no === compareChoice)) || list[list.length - 1];
  };
  const compareOf = (rows: AttendeeItem[], sel: ExportSelections) => {
    const base = compareBase(sel);
    if (!base) return null;
    const baseIds = idsOf(base);
    const rowIds = new Set(rows.map((a) => a.id));
    const added = rows.filter((a) => !baseIds.has(a.id)).length;
    return { base, baseIds, added, kept: rows.length - added, removed: base.attendanceIds.filter((id) => !rowIds.has(id)) };
  };
  /** การส่งออกครั้งนี้จะบันทึกเป็นรอบใหม่หรือไม่ (รายชื่อเหมือนรอบล่าสุดทุกคนไม่บันทึกซ้ำ) */
  const recordPlan = (rows: AttendeeItem[], sel: ExportSelections) => {
    const list = listOf(sel);
    if (!record || !list || rows.length === 0) return null;
    const batches = batchesOf(list);
    const latest = batches[batches.length - 1];
    const same = Boolean(latest && idsOf(latest).size === rows.length && rows.every((a) => idsOf(latest).has(a.id)));
    return { list, same, latest, nextNo: batches.reduce((m, b) => Math.max(m, b.no), 0) + 1 };
  };

  /** รอบแรกที่แต่ละคนถูกส่งออกในรายการที่เลือก */
  const firstRoundIn = (sel: ExportSelections) => {
    const list = listOf(sel);
    return list ? firstRoundOf(batchesOf(list)) : new Map<string, number>();
  };
  /**
   * ลำดับในรายการที่เลือก (ชุดเดียวกับหน้าตรวจสอบและหน้าสแกน): คนที่ส่งออกแล้วคงเลขเดิม
   * คนที่ยังไม่เคยส่งออกต่อท้าย เรียงชื่อภาษาอังกฤษ A-Z แล้วชื่อไทย ก-ฮ (รอบแรก 65 คน รอบถัดไปเริ่มที่ 66)
   * ไม่ได้เลือกรอบการประชุมเดียว = ไม่มีรายการ ใช้ 1, 2, 3 ตามปกติ
   */
  const listNumbersIn = (rows: AttendeeItem[], sel: ExportSelections) => {
    const list = listOf(sel);
    return list ? assignListNumbers(rows, batchesOf(list)) : null;
  };
  const rowNumbers = (rows: AttendeeItem[], sel: ExportSelections) => {
    const nos = listNumbersIn(rows, sel);
    return rows.map((a, i) => nos?.get(a.id) ?? i + 1);
  };
  /** รายชื่อที่มีหลายรอบปนกัน: ไฮไลท์แยกสีตามรอบที่ส่งออกครั้งแรก (null = มีรอบเดียว ไม่ต้องแยกสี) */
  const roundsIn = (rows: AttendeeItem[], sel: ExportSelections) => {
    const first = firstRoundIn(sel);
    const groups = roundGroupsOf(rows.map((a) => a.id), first);
    return first.size && groups.length > 1 ? { first, groups } : null;
  };

  // รูปแบบการเข้าร่วมเป็นของการประชุมหลัก — โปรแกรมที่เปิดรูปแบบเดียวใช้รูปแบบของโปรแกรมนั้น
  const baseFormat = (a: AttendeeItem): Format => (a.attendanceType === 'online' ? 'online' : 'onsite');
  const formatOf = (a: AttendeeItem, prog?: ExportProgram): Format => (prog ? programFormatOf(prog, baseFormat(a)) : baseFormat(a));
  /** หลักสูตรเดิมที่ย้ายไปลงรายการอื่นแล้ว (คงชื่อไว้ในรายชื่อเดิมพร้อมหมายเหตุ) */
  const movedFrom = (a: AttendeeItem, prog: ExportProgram) =>
    a.movedPrograms?.find((m) => (!!m.id && m.id === prog.id) || (!!m.name && m.name === prog.name));
  /** อยู่ในรายชื่อของหลักสูตรนี้: ลงทะเบียนอยู่ หรือย้ายออกไปแล้วแต่คงลำดับเดิมไว้ */
  const listedIn = (a: AttendeeItem, prog: ExportProgram) => hasProgram(a, prog) || Boolean(movedFrom(a, prog));
  const movedNote = (a: AttendeeItem, sel: ExportSelections) => {
    const picked = selectedPrograms(sel);
    const moved = (a.movedPrograms || []).filter(
      (m) => picked.length === 0 || picked.some((p) => (!!m.id && m.id === p.id) || (!!m.name && m.name === p.name))
    );
    if (moved.length === 0) return '';
    return picked.length === 1 ? moved[0].note : moved.map((m) => `${m.name}: ${m.note}`).join(', ');
  };
  const attendeePrograms = (a: AttendeeItem) => programsOf(meetingOf(a)).filter((p) => hasProgram(a, p));
  const rowFormat = (a: AttendeeItem, prog?: ExportProgram): RowFormat => {
    if (prog) return formatOf(a, prog);
    const formats = new Set(attendeePrograms(a).map((p) => formatOf(a, p)));
    if (formats.size > 1) return 'mixed';
    return formats.size === 1 ? [...formats][0] : baseFormat(a);
  };
  const programNames = (a: AttendeeItem) => {
    const names = attendeePrograms(a).map((p) => p.name);
    return names.length ? names : (a.programs || []).map((p) => p.name || p.id).filter(Boolean);
  };

  const filters: ExportFilter<AttendeeItem>[] = [
    {
      id: 'meeting',
      display: 'dropdown',
      label: 'รอบการประชุม',
      multi: true,
      allLabel: 'ทุกรอบ',
      options: meetings.map((m) => ({ value: m.id, label: m.titleTh })),
      resets: ['program'],
      test: (a, v) => meetingIdOf(a) === v,
    },
    {
      id: 'payment',
      label: 'สถานะการลงทะเบียน',
      multi: true,
      allLabel: 'ทุกสถานะ',
      options: (['paid', 'pending', 'rejected'] as const).map((g) => ({ value: g, label: paymentLabel(g) })),
      test: (a, v) => paymentGroup(a) === v,
    },
    {
      id: 'format',
      label: 'รูปแบบการเข้าร่วม',
      multi: true,
      allLabel: 'ทุกรูปแบบ',
      options: [
        { value: 'onsite', label: 'ออนไซต์' },
        { value: 'online', label: 'ออนไลน์' },
      ],
      // กรองตามรูปแบบของโปรแกรมที่เลือก (Main ออนไลน์ไม่ทำให้ WS ออนไซต์ถูกนับเป็นออนไลน์)
      // เลือกหลายโปรแกรม: ตรงเมื่อมีโปรแกรมที่เลือกซึ่งลงทะเบียนไว้ในรูปแบบนั้น
      test: (a, v, sel) => {
        const progs = selectedPrograms(sel);
        if (progs.length > 1) return progs.some((p) => listedIn(a, p) && formatOf(a, p) === v);
        return formatOf(a, programOf(sel)) === v;
      },
    },
    {
      id: 'program',
      label: 'โปรแกรม',
      multi: true,
      allLabel: 'ทุกโปรแกรม',
      options: (sel) => programsOf(selectedMeeting(sel)).map((p) => ({ value: p.id, label: p.name })),
      test: (a, v, sel) => {
        const prog = programsOf(selectedMeeting(sel)).find((p) => p.id === v);
        return prog ? listedIn(a, prog) : false;
      },
    },
    {
      id: 'memberGroup',
      label: 'ประเภทผู้เข้าร่วม',
      multi: true,
      allLabel: 'ทั้งหมด',
      options: (['member', 'non_member'] as const).map((g) => ({ value: g, label: MEMBER_TEXT[g] })),
      test: (a, v) => memberGroupOf(a) === v,
    },
    {
      id: 'checkIn',
      label: 'การเช็คอิน',
      options: [
        { value: 'checked_in', label: CHECKIN_TEXT.checked_in },
        { value: 'not_checked_in', label: CHECKIN_TEXT.not_checked_in },
      ],
      // เลือกโปรแกรมแล้ว: เช็คอินแล้ว = สแกนบัตรของโปรแกรมนั้นแล้ว
      test: (a, v, sel) => checkedInFor(a, programOf(sel)) === (v === 'checked_in'),
    },
    {
      id: 'printed',
      label: 'การส่งออกรายชื่อ',
      allLabel: 'ทั้งหมด',
      options: [
        { value: 'not_printed', label: 'ยังไม่เคยส่งออก' },
        { value: 'printed', label: 'ส่งออกแล้ว' },
      ],
      // เลือกรอบเดียวแล้วนับเฉพาะรายการนี้ (Main และ WS แต่ละตัวนับแยกกัน)
      test: (a, v, sel) => Boolean(firstPrintIn(sel)?.has(a.id)) === (v === 'printed'),
    },
  ];

  const text = (v?: string | null) => ({ text: v || '-' });
  const baseColumns: ExportColumn<AttendeeItem>[] = [
    { key: 'no', label: 'ลำดับ', width: 7, align: 'center', locked: true, cell: (_, _i, _sel, no) => ({ text: String(no), num: no }) },
    { key: 'code', label: 'รหัสสมาชิก', width: 13, cell: (a) => text(a.code) },
    { key: 'nameTh', label: 'ชื่อ-นามสกุล', width: 30, locked: true, cell: (a) => text(attendeeNameTh(a)) },
    { key: 'nameEn', label: 'ชื่อภาษาอังกฤษ', width: 28, cell: (a) => text(attendeeNameEn(a)) },
    { key: 'id4', label: 'เลขท้าย 4 หลัก', width: 12, align: 'center', defaultOn: false, cell: (a) => text(a.id4Digits) },
    { key: 'workplace', label: 'สถานที่ทำงาน', width: 32, wrap: true, cell: (a) => text(a.workplace) },
    { key: 'position', label: 'ตำแหน่ง', width: 20, defaultOn: false, cell: (a) => text(a.position) },
    {
      key: 'memberGroup',
      label: 'สมาชิก/บุคคลทั่วไป',
      width: 16,
      align: 'center',
      cell: (a) => {
        const g = memberGroupOf(a);
        return { text: MEMBER_TEXT[g], tone: g === 'member' ? 'blue' : 'slate' };
      },
    },
    { key: 'memberType', label: 'ประเภทสมาชิก', width: 16, defaultOn: false, cell: (a) => text(a.memberType) },
    { key: 'email', label: 'อีเมล', width: 30, cell: (a) => text(a.email) },
    { key: 'phone', label: 'โทรศัพท์', width: 15, defaultOn: false, cell: (a) => text(a.phone) },
    { key: 'meeting', label: 'รอบการประชุม', width: 30, wrap: true, cell: (a) => text(meetingOf(a)?.titleTh || a.meetingTitle) },
    { key: 'ticketType', label: 'ประเภทบัตร', width: 18, defaultOn: false, cell: (a) => text(a.ticketType) },
    { key: 'ticketCode', label: 'รหัสการลงทะเบียน', width: 18, defaultOn: false, cell: (a) => text(a.ticketCode) },
    {
      key: 'programs',
      label: 'โปรแกรมที่ลงทะเบียน',
      width: 40,
      wrap: true,
      cell: (a, _, sel) => {
        const prog = programOf(sel);
        return text((prog ? [prog.name] : programNames(a)).join(', '));
      },
    },
    {
      key: 'format',
      label: 'รูปแบบการเข้าร่วม',
      width: 17,
      align: 'center',
      cell: (a, _, sel) => {
        const f = rowFormat(a, programOf(sel));
        return { text: FORMAT_TEXT[f], tone: FORMAT_TONE[f] };
      },
    },
    {
      key: 'payment',
      label: 'สถานะการลงทะเบียน',
      width: 18,
      align: 'center',
      cell: (a) => {
        const g = paymentGroup(a);
        return { text: paymentLabel(g), tone: PAYMENT_TONE[g] };
      },
    },
    {
      key: 'amount',
      label: 'ยอดชำระ',
      width: 12,
      align: 'right',
      numFmt: '#,##0',
      defaultOn: false,
      cell: (a) =>
        a.isFree ? { text: 'ฟรี' } : typeof a.amount === 'number' ? { text: a.amount.toLocaleString('th-TH'), num: a.amount } : { text: '-' },
    },
    {
      key: 'note',
      label: 'หมายเหตุ',
      width: 30,
      wrap: true,
      cell: (a, _, sel) => {
        const note = movedNote(a, sel);
        return note ? { text: note, tone: 'amber' } : { text: '' };
      },
    },
    { key: 'registeredDate', label: 'วันที่ลงทะเบียน', width: 18, defaultOn: false, cell: (a) => text(a.registeredDate) },
    {
      key: 'checkIn',
      label: 'สถานะเช็คอิน',
      width: 15,
      align: 'center',
      defaultOn: false,
      cell: (a, _, sel) => {
        const done = checkedInFor(a, programOf(sel));
        return { text: done ? CHECKIN_TEXT.checked_in : CHECKIN_TEXT.not_checked_in, tone: done ? 'green' : 'slate' };
      },
    },
    {
      key: 'checkInTime',
      label: 'เวลาเช็คอิน',
      width: 18,
      defaultOn: false,
      cell: (a, _, sel) => {
        const prog = programOf(sel);
        return text(prog ? scanText(a, prog, false) : a.checkInTime);
      },
    },
    {
      key: 'scannedPrograms',
      label: 'โปรแกรมที่สแกนเข้างาน',
      width: 40,
      wrap: true,
      defaultOn: false,
      cell: (a, _, sel) => text(scanText(a, programOf(sel), true)),
    },
    {
      key: 'printBatch',
      label: 'ส่งออกครั้งแรก',
      width: 22,
      align: 'center',
      defaultOn: false,
      cell: (a, _, sel) => {
        const b = firstPrintIn(sel)?.get(a.id);
        if (!b) return { text: 'ยังไม่เคยส่งออก', tone: 'amber' };
        const label = listOf(sel) ? '' : `${b.listLabel || ALL_LIST_LABEL} `;
        return { text: `${label}รอบที่ ${b.no} (${printDateText(b.printedAt)})`, tone: 'slate' };
      },
    },
  ];

  // เทียบรอบแล้วเพิ่มคอลัมน์ผลการเทียบให้อัตโนมัติ
  const columns = (sel: ExportSelections): ExportColumn<AttendeeItem>[] => {
    const first = firstRoundIn(sel);
    // รายการที่เคยส่งออกแล้ว: บอกรอบที่ส่งออกครั้งแรกของแต่ละคน (สีเดียวกับไฮไลท์ของแถว)
    const roundColumn: ExportColumn<AttendeeItem>[] = first.size
      ? [
          {
            key: 'round',
            label: 'รอบที่ส่งออก',
            width: 14,
            align: 'center',
            auto: true,
            cell: (a) => {
              const no = first.get(a.id) ?? null;
              return { text: roundGroupText(no), tone: roundGroupTone(no) };
            },
          },
        ]
      : [];
    const base = compareBase(sel);
    if (!base) return [...baseColumns, ...roundColumn];
    const ids = idsOf(base);
    return [
      ...baseColumns,
      ...roundColumn,
      {
        key: 'compare',
        label: `เทียบรอบที่ ${base.no}`,
        width: 16,
        align: 'center',
        auto: true,
        cell: (a) => (ids.has(a.id) ? { text: 'รายชื่อเดิม', tone: 'slate' } : { text: 'รายชื่อใหม่', tone: 'green' }),
      },
    ];
  };

  const stats = (rows: AttendeeItem[], sel: ExportSelections) => {
    const prog = programOf(sel);
    const count = (fn: (a: AttendeeItem) => boolean) => rows.filter(fn).length;
    const mixed = count((a) => rowFormat(a, prog) === 'mixed');
    const rejected = count((a) => paymentGroup(a) === 'rejected');
    const moved = count((a) => Boolean(movedNote(a, sel)));
    return [
      { label: paymentLabel('paid'), value: count((a) => paymentGroup(a) === 'paid'), tone: 'green' as const },
      { label: paymentLabel('pending'), value: count((a) => paymentGroup(a) === 'pending'), tone: 'amber' as const },
      ...(rejected ? [{ label: paymentLabel('rejected'), value: rejected, tone: 'red' as const }] : []),
      { label: 'ออนไซต์', value: count((a) => rowFormat(a, prog) === 'onsite'), tone: 'blue' as const },
      { label: 'ออนไลน์', value: count((a) => rowFormat(a, prog) === 'online'), tone: 'violet' as const },
      ...(mixed ? [{ label: 'ออนไลน์และออนไซต์', value: mixed, tone: 'teal' as const }] : []),
      { label: MEMBER_TEXT.member, value: count((a) => memberGroupOf(a) === 'member'), tone: 'blue' as const },
      { label: MEMBER_TEXT.non_member, value: count((a) => memberGroupOf(a) === 'non_member'), tone: 'slate' as const },
      { label: CHECKIN_TEXT.checked_in, value: count((a) => checkedInFor(a, prog)), tone: 'green' as const },
      ...(moved ? [{ label: 'ย้ายไปลงรายการอื่น', value: moved, tone: 'amber' as const }] : []),
      ...(roundsIn(rows, sel)?.groups.map((g) => ({ label: roundGroupText(g.no), value: g.count, tone: roundGroupTone(g.no) })) || []),
      ...compareStats(rows, sel),
    ];
  };

  const compareStats = (rows: AttendeeItem[], sel: ExportSelections) => {
    const cmp = compareOf(rows, sel);
    if (!cmp) return [];
    return [
      { label: `ใหม่จากรอบที่ ${cmp.base.no}`, value: cmp.added, tone: 'green' as const },
      { label: `เดิมจากรอบที่ ${cmp.base.no}`, value: cmp.kept, tone: 'slate' as const },
      ...(cmp.removed.length ? [{ label: 'ไม่อยู่ในรายชื่อนี้แล้ว', value: cmp.removed.length, tone: 'red' as const }] : []),
    ];
  };

  /** รายชื่อที่อยู่ในรอบที่เทียบ แต่ไม่อยู่ในไฟล์นี้ */
  const removedTable = (rows: AttendeeItem[], sel: ExportSelections): ExportSummaryTable[] => {
    const cmp = compareOf(rows, sel);
    if (!cmp || cmp.removed.length === 0) return [];
    const prog = programOf(sel);
    const snapshot = new Map((cmp.base.people || []).map((p) => [p.id, p]));
    return [
      {
        title: `รายชื่อที่อยู่ในรอบที่ ${cmp.base.no} แต่ไม่อยู่ในรายชื่อนี้`,
        headers: ['ชื่อ-นามสกุล', 'รหัสสมาชิก', 'สถานะปัจจุบัน'],
        rows: cmp.removed.map((id) => {
          const a = attendees.find((x) => x.id === id);
          const p = snapshot.get(id);
          const status = !a
            ? 'ไม่พบการลงทะเบียนในระบบแล้ว'
            : prog && !listedIn(a, prog)
              ? 'ไม่ได้ลงทะเบียนโปรแกรมนี้แล้ว'
              : `${paymentLabel(paymentGroup(a))} · ไม่ตรงกับตัวกรองที่เลือก`;
          return [(a && attendeeNameTh(a)) || p?.name || '-', a?.code || p?.code || '-', status];
        }),
      },
    ];
  };

  /** แยกตามโปรแกรมเมื่อเลือกรอบเดียว ไม่เช่นนั้นแยกตามรอบการประชุม */
  const breakdown = (rows: AttendeeItem[], sel: ExportSelections) => {
    const meeting = selectedMeeting(sel);
    const format = sel.format?.length === 1 ? sel.format[0] : undefined;
    if (meeting) {
      const picked = selectedPrograms(sel);
      const list = picked.length ? picked : programsOf(meeting);
      return {
        kind: 'program' as const,
        groups: list.map((p) => ({
          name: p.name,
          rows: rows.filter((a) => listedIn(a, p) && (!format || formatOf(a, p) === format)),
          fmt: (a: AttendeeItem) => formatOf(a, p),
          checkedIn: (a: AttendeeItem) => checkedInFor(a, p),
        })),
      };
    }
    const ids = new Set(rows.map(meetingIdOf));
    return {
      kind: 'meeting' as const,
      groups: meetings
        .filter((m) => ids.has(m.id))
        .map((m) => ({
          name: m.titleTh,
          rows: rows.filter((a) => meetingIdOf(a) === m.id),
          fmt: (a: AttendeeItem) => rowFormat(a),
          checkedIn: (a: AttendeeItem) => checkedInFor(a),
        })),
    };
  };

  const tables = (rows: AttendeeItem[], sel: ExportSelections): ExportSummaryTable[] => {
    const { kind, groups } = breakdown(rows, sel);
    if (groups.length === 0) return removedTable(rows, sel);
    return [
      {
        title: kind === 'program' ? 'แยกตามโปรแกรม' : 'แยกตามรอบการประชุม',
        headers: [
          kind === 'program' ? 'โปรแกรม' : 'รอบการประชุม',
          'ทั้งหมด',
          'ออนไซต์',
          'ออนไลน์',
          MEMBER_TEXT.member,
          MEMBER_TEXT.non_member,
          paymentLabel('paid'),
          paymentLabel('pending'),
          CHECKIN_TEXT.checked_in,
        ],
        rows: groups.map((g) => [
          g.name,
          g.rows.length,
          g.rows.filter((a) => g.fmt(a) === 'onsite').length,
          g.rows.filter((a) => g.fmt(a) === 'online').length,
          g.rows.filter((a) => memberGroupOf(a) === 'member').length,
          g.rows.filter((a) => memberGroupOf(a) === 'non_member').length,
          g.rows.filter((a) => paymentGroup(a) === 'paid').length,
          g.rows.filter((a) => paymentGroup(a) === 'pending').length,
          g.rows.filter(g.checkedIn).length,
        ]),
      },
      {
        title: 'ผู้ที่เช็คอินแล้ว แยกตามประเภทผู้เข้าร่วม',
        headers: [kind === 'program' ? 'โปรแกรม' : 'รอบการประชุม', CHECKIN_TEXT.checked_in, MEMBER_TEXT.member, MEMBER_TEXT.non_member, 'ออนไซต์', 'ออนไลน์'],
        rows: groups.map((g) => {
          const done = g.rows.filter(g.checkedIn);
          return [
            g.name,
            done.length,
            done.filter((a) => memberGroupOf(a) === 'member').length,
            done.filter((a) => memberGroupOf(a) === 'non_member').length,
            done.filter((a) => g.fmt(a) === 'onsite').length,
            done.filter((a) => g.fmt(a) === 'online').length,
          ];
        }),
      },
      ...removedTable(rows, sel),
    ];
  };

  const charts = (rows: AttendeeItem[], sel: ExportSelections) => {
    const prog = programOf(sel);
    const count = (fn: (a: AttendeeItem) => boolean) => rows.filter(fn).length;
    const result: ExportChart[] = [
      {
        title: 'สถานะการลงทะเบียน',
        unit: 'คน',
        bars: (['paid', 'pending', 'rejected'] as const)
          .map((g) => ({ label: paymentLabel(g), value: count((a) => paymentGroup(a) === g), tone: PAYMENT_TONE[g] }))
          .filter((b) => b.value > 0 || b.tone !== 'red'),
      },
      {
        title: 'รูปแบบการเข้าร่วม',
        unit: 'คน',
        bars: (['onsite', 'online', 'mixed'] as const)
          .map((f) => ({ label: FORMAT_TEXT[f], value: count((a) => rowFormat(a, prog) === f), tone: FORMAT_TONE[f] }))
          .filter((b) => b.value > 0 || b.tone !== 'teal'),
      },
      {
        title: 'การเช็คอิน',
        unit: 'คน',
        bars: [
          { label: CHECKIN_TEXT.checked_in, value: count((a) => checkedInFor(a, prog)), tone: 'green' as const },
          { label: CHECKIN_TEXT.not_checked_in, value: count((a) => !checkedInFor(a, prog)), tone: 'slate' as const },
        ],
      },
      {
        title: 'ประเภทผู้เข้าร่วม',
        unit: 'คน',
        bars: (['member', 'non_member'] as const).map((g) => ({
          label: MEMBER_TEXT[g],
          value: count((a) => memberGroupOf(a) === g),
          tone: g === 'member' ? ('blue' as const) : ('slate' as const),
        })),
      },
    ];
    const { kind, groups } = breakdown(rows, sel);
    if (!prog && groups.length > 1) {
      result.push({
        title: kind === 'program' ? 'ผู้ลงทะเบียนแยกตามโปรแกรม' : 'ผู้ลงทะเบียนแยกตามรอบการประชุม',
        unit: 'คน',
        bars: groups.map((g) => ({ label: g.name, value: g.rows.length })),
      });
    }
    return result;
  };

  const initialMeetingOk = meetings.some((m) => m.id === initialMeetingId);
  const initial: ExportSelections = {
    meeting: initialMeetingOk ? [initialMeetingId] : [],
    payment: initialFilters.payment,
    format: initialFilters.format === 'all' ? [] : [initialFilters.format],
    program: !initialMeetingOk
      ? []
      : initialFilters.programs || (initialFilters.program !== 'all' ? [initialFilters.program] : []),
    checkIn: initialFilters.checkIn === 'all' ? [] : [initialFilters.checkIn],
    memberGroup: !initialFilters.memberGroup || initialFilters.memberGroup === 'all' ? [] : [initialFilters.memberGroup],
  };

  const applyBatches = (batches: PrintBatchMap) => {
    setPrintBatches(batches);
    onHistoryChange?.(batches);
  };

  const saveBatch = async (kind: 'excel' | 'pdf', rows: AttendeeItem[], sel: ExportSelections) => {
    const plan = recordPlan(rows, sel);
    if (!plan) return;
    if (plan.same && plan.latest) return `รายชื่อเหมือน${plan.list.label} รอบที่ ${plan.latest.no} ทุกคน จึงไม่บันทึกรอบใหม่`;
    const nos = rowNumbers(rows, sel);
    const res = await fetch('/api/admin/print-batches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        meetingId: plan.list.meetingId,
        listKey: plan.list.key,
        listLabel: plan.list.label,
        kind,
        people: rows.map((a, i) => ({ id: a.id, name: attendeeNameTh(a), code: a.code, no: nos[i] })),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(`ส่งออกแล้ว แต่${json.error || 'บันทึกประวัติการส่งออกไม่สำเร็จ'}`);
    // คงรอบที่เทียบไว้ ไฟล์ถัดไปของรอบเดียวกัน (เช่น PDF ต่อจาก Excel) จึงไฮไลท์ตรงกัน
    if (compareChoice === 'latest') setCompareChoice(compareBase(sel)?.no ?? 'none');
    applyBatches(json.batches || {});
    return `บันทึกประวัติแล้ว: ${plan.list.label} รอบที่ ${json.saved.no} จำนวน ${json.saved.count} คน`;
  };

  const removeBatch = async (list: ExportList, b: PrintBatchInfo) => {
    if (!window.confirm(`ลบประวัติ${list.label} รอบที่ ${b.no} (${b.attendanceIds.length} คน)?\nไฟล์ที่ส่งออกไปแล้วไม่ได้รับผลกระทบ`)) return;
    setDeleting(`${list.key}|${b.no}`);
    setHistoryError('');
    try {
      applyBatches(await deletePrintBatch(list.meetingId, list.key, b.no));
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'ลบรอบไม่สำเร็จ');
    } finally {
      setDeleting('');
    }
  };

  /** ชื่อไฟล์: รอบการประชุม_รายการ (โปรแกรม · ประเภท · รูปแบบ)_ตัวเลือกอื่น_รอบที่ส่งออก_รอบที่เทียบ_วันที่ */
  const fileName = (rows: AttendeeItem[], sel: ExportSelections) => {
    const meeting = selectedMeeting(sel);
    const labelsOf = (id: string) => {
      const f = filters.find((x) => x.id === id);
      const opts = f ? (typeof f.options === 'function' ? f.options(sel) : f.options) : [];
      return (sel[id] || []).map((v) => opts.find((o) => o.value === v)?.label || v);
    };
    const list = listOf(sel);
    const plan = recordPlan(rows, sel);
    const cmp = compareOf(rows, sel);
    const meetingPart = meeting ? meeting.id : sel.meeting?.length ? sel.meeting.join('+') : 'ทุกรอบการประชุม';
    // โปรแกรมใช้ชื่อย่อ (Main, WS1) ไม่ให้ชื่อไฟล์ยาว
    const progs = selectedPrograms(sel);
    const programPart = progs.length ? progs.map((p) => programShortName(programsOf(meeting), p)).join('+') : list && ALL_LIST_LABEL;
    return exportFileName([
      'รายชื่อผู้เข้าร่วม',
      meetingPart,
      programPart,
      ...labelsOf('memberGroup'),
      ...labelsOf('format'),
      labelsOf('payment').join('+'),
      ...labelsOf('checkIn'),
      ...labelsOf('printed'),
      plan && `รอบที่${plan.same && plan.latest ? plan.latest.no : plan.nextNo}`,
      cmp && `เทียบรอบที่${cmp.base.no}`,
    ]);
  };

  const notes = (rows: AttendeeItem[], sel: ExportSelections) => {
    const out: string[] = [];
    const plan = recordPlan(rows, sel);
    if (plan) out.push(`${plan.list.label} รอบที่ ${plan.same && plan.latest ? plan.latest.no : plan.nextNo}`);
    const rounds = roundsIn(rows, sel);
    if (rounds) out.push(`ไฮไลท์ตามรอบที่ส่งออกครั้งแรก: ${roundLegend(rounds.groups)}`);
    const cmp = compareOf(rows, sel);
    if (cmp) {
      out.push(
        rounds
          ? `เทียบกับรอบที่ ${cmp.base.no} (${printDateText(cmp.base.printedAt)}): รายชื่อใหม่ ${cmp.added} คน · รายชื่อเดิม ${cmp.kept} คน`
          : `เทียบกับรอบที่ ${cmp.base.no} (${printDateText(cmp.base.printedAt)}): ไฮไลท์สีเขียว = รายชื่อใหม่ ${cmp.added} คน · รายชื่อเดิม ${cmp.kept} คน`
      );
    }
    return out;
  };

  const historyPanel = ({ rows, sel, busy }: { rows: AttendeeItem[]; sel: ExportSelections; busy: boolean }) => {
    if (printLoadError || !printBatches) return null;
    const list = listOf(sel);
    const header = (
      <div className="flex items-center gap-1.5 text-xs font-black text-slate-800">
        <History className="w-3.5 h-3.5 text-brand-600" /> ประวัติการส่งออก
        {list && <span className="font-bold text-brand-600 truncate">· {list.label}</span>}
      </div>
    );
    if (!list) {
      return (
        <div className="rounded-xl border border-slate-200 px-4 py-3 space-y-1">
          {header}
          <p className="text-[11px] text-slate-500 leading-snug">เลือกรอบการประชุมเดียวเพื่อบันทึกประวัติและเทียบรายชื่อแต่ละรอบ</p>
        </div>
      );
    }

    const batches = batchesOf(list);
    const plan = recordPlan(rows, sel);
    const cmp = compareOf(rows, sel);
    const others = new Map<string, { label: string; count: number }>();
    (printBatches[list.meetingId] || [])
      .filter((b) => listKeyOf(b) !== list.key)
      .forEach((b) => {
        const cur = others.get(listKeyOf(b));
        others.set(listKeyOf(b), { label: b.listLabel || ALL_LIST_LABEL, count: (cur?.count || 0) + 1 });
      });

    return (
      <div className="rounded-xl border border-slate-200 px-4 py-3 space-y-3">
        {header}

        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={record}
            disabled={busy}
            onChange={(e) => setRecord(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-brand-600"
          />
          <span className="text-xs font-bold text-slate-800 leading-snug">
            บันทึกเป็นรอบที่ {plan?.nextNo ?? batches.reduce((m, b) => Math.max(m, b.no), 0) + 1} เมื่อกด PDF หรือ Excel
            {plan?.same && plan.latest && (
              <span className="block text-[11px] font-semibold text-amber-700 mt-0.5">
                รายชื่อเหมือนรอบที่ {plan.latest.no} ทุกคน จะไม่บันทึกซ้ำ
              </span>
            )}
          </span>
        </label>

        {batches.length === 0 ? (
          <p className="text-[11px] text-slate-500">ยังไม่มีรอบที่บันทึกไว้ของรายการนี้</p>
        ) : (
          <>
            <div>
              <div className="text-[11px] font-bold text-slate-500 mb-1.5">เทียบรายชื่อกับ</div>
              <div className="relative">
                <select
                  value={String(compareChoice)}
                  disabled={busy}
                  onChange={(e) => {
                    const v = e.target.value;
                    setCompareChoice(v === 'latest' || v === 'none' ? v : Number(v));
                  }}
                  aria-label="เทียบรายชื่อกับ"
                  className="w-full h-9 appearance-none pl-3 pr-8 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-800 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-brand-600/15 focus:border-brand-600 cursor-pointer"
                >
                  <option value="latest">รอบล่าสุด · รอบที่ {batches[batches.length - 1].no}</option>
                  {[...batches].reverse().map((b) => (
                    <option key={b.no} value={b.no}>
                      รอบที่ {b.no} · {printDateTimeText(b.printedAt)} · {b.attendanceIds.length} คน
                    </option>
                  ))}
                  <option value="none">ไม่เทียบ</option>
                </select>
              </div>
              {cmp && (
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-bold">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700">ใหม่ {cmp.added}</span>
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">เดิม {cmp.kept}</span>
                  {cmp.removed.length > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-rose-50 text-rose-700">ไม่อยู่ในรายชื่อนี้แล้ว {cmp.removed.length}</span>
                  )}
                </div>
              )}
              {cmp && (
                <p className="mt-1.5 text-[11px] text-slate-500 leading-snug">
                  ในไฟล์ เรียงตามชื่อ แต่ละรอบไฮไลท์คนละสี รายชื่อใหม่สีเขียว มีคอลัมน์รอบที่ส่งออกและผลการเทียบ และรายชื่อที่หายไปอยู่ในแผ่นงานสรุป
                </p>
              )}
            </div>

            {!inline && (
            <div>
              <div className="text-[11px] font-bold text-slate-500 mb-1.5">รอบที่บันทึกไว้</div>
              <ul className="max-h-44 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-100">
                {[...batches].reverse().map((b) => {
                  const isBase = cmp?.base === b;
                  return (
                    <li key={b.no} className={`flex items-center gap-2 px-2.5 py-1.5 ${isBase ? 'bg-blue-50/60' : ''}`}>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-black text-slate-800">
                          รอบที่ {b.no}
                          <span className="font-bold text-slate-500"> · {b.attendanceIds.length} คน</span>
                          {isBase && <span className="ml-1 text-[10px] font-bold text-brand-600">กำลังเทียบ</span>}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {printDateTimeText(b.printedAt)} · {b.printedBy}
                          {b.kind && KIND_TEXT[b.kind] ? ` · ${KIND_TEXT[b.kind]}` : ''}
                        </div>
                      </div>
                      {!isBase && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setCompareChoice(b.no)}
                          className="shrink-0 text-[11px] font-bold text-brand-600 hover:underline cursor-pointer disabled:opacity-40"
                        >
                          เทียบ
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy || Boolean(deleting)}
                        onClick={() => removeBatch(list, b)}
                        aria-label={`ลบรอบที่ ${b.no}`}
                        className="shrink-0 p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-40"
                      >
                        {deleting === `${list.key}|${b.no}` ? (
                          <span className="block w-3.5 h-3.5 rounded-full border-2 border-rose-500 border-t-transparent animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
            )}
          </>
        )}

        {!inline && others.size > 0 && (
          <p className="text-[11px] text-slate-500 leading-snug">
            รายการอื่นในงานนี้: {[...others.values()].map((o) => `${o.label} ${o.count} รอบ`).join(' · ')}
            <span className="block text-slate-400">เลือกโปรแกรม ประเภทผู้เข้าร่วม และรูปแบบด้านบนเพื่อดูประวัติของรายการนั้น</span>
          </p>
        )}
        {historyError && <p className="text-[11px] font-semibold text-rose-600">{historyError}</p>}
      </div>
    );
  };

  return (
    <ExportDialog
      onClose={onClose}
      title="รายชื่อผู้เข้าร่วมประชุม"
      subtitle={printLoadError ? `${printLoadError} จึงบันทึกประวัติและเทียบรายชื่อไม่ได้` : undefined}
      // รอประวัติการส่งออกก่อน เพื่อไม่ให้ตัวกรอง "ยังไม่เคยส่งออก" นับทุกคนระหว่างโหลด
      rows={printBatches || printLoadError ? attendees : null}
      rowKey={(a) => a.id}
      filters={printLoadError ? filters.filter((f) => f.id !== 'printed') : filters}
      initial={initial}
      search={{ text: search, match: matchesSearch }}
      columns={printLoadError ? baseColumns.filter((c) => c.key !== 'printBatch') : columns}
      rowTone={(a, sel, rows) => {
        const rounds = roundsIn(rows, sel);
        if (rounds) return roundGroupTone(rounds.first.get(a.id) ?? null);
        const base = compareBase(sel);
        return base && !idsOf(base).has(a.id) ? 'green' : undefined;
      }}
      rowNumbers={rowNumbers}
      notes={notes}
      panel={historyPanel}
      onExported={printLoadError ? undefined : saveBatch}
      sorts={[
        {
          id: 'list',
          label: 'ตามลำดับรายชื่อ',
          arrange: (rows, sel) => {
            const nos = listNumbersIn(rows, sel);
            return nos ? sortByListNumbers(rows, nos) : [...rows].sort(compareListNames);
          },
        },
        {
          id: 'name',
          label: 'ตามชื่อ ก-ฮ',
          compare: (x, y) => thaiCollator.compare(attendeeNameTh(x), attendeeNameTh(y)) || thaiCollator.compare(attendeeNameEn(x), attendeeNameEn(y)),
        },
        { id: 'registered', label: 'ตามลำดับการลงทะเบียน' },
        { id: 'code', label: 'ตามรหัสสมาชิก', compare: (x, y) => (x.code || '').localeCompare(y.code || '', 'th', { numeric: true }) },
      ]}
      stats={stats}
      tables={tables}
      charts={charts}
      fileSlug="attendees"
      fileName={fileName}
      sheetName="รายชื่อผู้เข้าร่วม"
      unit="คน"
      inline={inline}
      after={after}
      groups={[
        {
          title: 'เลือกรายการที่ส่งออก',
          description: 'แต่ละรายการนับรอบที่ส่งออกแยกกัน',
          ids: ['meeting', 'program', 'memberGroup', 'format'],
        },
        {
          title: 'กรองรายชื่อเพิ่มเติม',
          description: 'ไม่มีผลกับการนับรอบ',
          ids: ['payment', 'checkIn', 'printed'],
        },
      ]}
      selection={selection}
      onSelectionChange={onSelectionChange}
    />
  );
}
