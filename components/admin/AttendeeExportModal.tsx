'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { ExportDialog, type ExportColumn, type ExportFilter, type ExportSelections } from './ExportDialog';
import type { ExportChart, ExportSummaryTable, ExportTone } from '@/lib/export/tableExport';
import { programFormatOf } from '@/lib/services/attendanceFormatService';
import { AttendeeItem, MeetingItem } from './types';

/* ─── ส่งออกรายชื่อผู้เข้าร่วมประชุม (หน้าตรวจสอบผู้เข้าร่วม) ─────────────────────
 * เลือกรอบการประชุมได้ในหน้าต่าง โปรแกรมแสดงเมื่อเลือกรอบเดียว (โปรแกรมเป็นของแต่ละรอบ)
 */

type PaymentGroup = 'paid' | 'pending' | 'rejected';
type Format = 'onsite' | 'online';
type RowFormat = Format | 'mixed';

export interface ExportProgram {
  id: string;
  name: string;
  type?: string;
  format?: string;
}

export interface AttendeeExportFilters {
  /** ว่าง = ทุกสถานะ */
  payment: PaymentGroup[];
  format: 'all' | Format;
  program: string;
  checkIn: 'all' | 'checked_in' | 'not_checked_in';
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
}

const FORMAT_TEXT: Record<RowFormat, string> = { onsite: 'ออนไซต์', online: 'ออนไลน์', mixed: 'ออนไลน์และออนไซต์' };
const FORMAT_TONE: Record<RowFormat, ExportTone> = { onsite: 'blue', online: 'violet', mixed: 'teal' };
const PAYMENT_TONE: Record<PaymentGroup, ExportTone> = { paid: 'green', pending: 'amber', rejected: 'red' };
const CHECKIN_TEXT = { checked_in: 'เช็คอินแล้ว', not_checked_in: 'ยังไม่เข้าร่วม' } as const;

type MemberGroup = 'member' | 'non_member';
const MEMBER_TEXT: Record<MemberGroup, string> = { member: 'สมาชิก', non_member: 'บุคคลทั่วไป' };
const memberGroupOf = (a: AttendeeItem): MemberGroup => (a.memberType === 'บุคคลทั่วไป' ? 'non_member' : 'member');

/** เช็คอินแล้วหรือไม่ — เลือกโปรแกรมแล้วนับจากบัตรที่เจ้าหน้าที่สแกนของโปรแกรมนั้นเท่านั้น */
const checkedInFor = (a: AttendeeItem, prog?: ExportProgram) =>
  prog ? !!a.programCheckins?.some((c) => c.programId === prog.id) : a.checkInStatus === 'checked_in';

/** เรียงชื่อตามพจนานุกรมไทย (สระหน้า เ แ โ ใ ไ เรียงตามพยัญชนะ) */
const thaiCollator = new Intl.Collator('th', { sensitivity: 'base', numeric: true });

interface PrintBatchInfo {
  no: number;
  printedAt: string;
  printedBy: string;
  attendanceIds: string[];
}

const printDateText = (iso: string) =>
  new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' });

const scanText =(a: AttendeeItem, prog: ExportProgram | undefined, withName: boolean) =>
  (a.programCheckins || [])
    .filter((c) => !prog || c.programId === prog.id)
    .map((c) => [withName ? c.programName : '', c.date, c.time].filter(Boolean).join(' '))
    .join(', ');

type Activity = { id?: string | number; name?: string; type?: string; format?: string } | null;

const programsOf = (m?: MeetingItem): ExportProgram[] =>
  m && Array.isArray(m.activities)
    ? (m.activities as Activity[])
        .filter((act): act is NonNullable<Activity> => Boolean(act && act.id))
        .map((act) => ({ id: String(act.id), name: String(act.name || act.id), type: act.type, format: act.format }))
    : [];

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
}: AttendeeExportModalProps) {
  // ประวัติรอบพิมพ์ทุกงาน: { meetingId: PrintBatch[] }
  const [printBatches, setPrintBatches] = useState<Record<string, PrintBatchInfo[]> | null>(null);
  const [printLoadError, setPrintLoadError] = useState('');
  useEffect(() => {
    let active = true;
    fetch('/api/admin/print-batches')
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.success) setPrintBatches(json.batches || {});
        else setPrintLoadError(json.error || 'โหลดประวัติการพิมพ์ไม่สำเร็จ');
      })
      .catch(() => active && setPrintLoadError('โหลดประวัติการพิมพ์ไม่สำเร็จ'));
    return () => {
      active = false;
    };
  }, []);
  /** รอบพิมพ์แรกของแต่ละรายชื่อ */
  const firstPrintOf = useMemo(() => {
    const map = new Map<string, PrintBatchInfo>();
    Object.values(printBatches || {}).forEach((list) =>
      [...list].sort((x, y) => x.no - y.no).forEach((b) => b.attendanceIds.forEach((id) => !map.has(id) && map.set(id, b)))
    );
    return map;
  }, [printBatches]);
  const printText = (a: AttendeeItem) => {
    const b = firstPrintOf.get(a.id);
    return b ? `รอบที่ ${b.no} (${printDateText(b.printedAt)})` : 'ยังไม่เคยพิมพ์';
  };

  const meetingOf = (a: AttendeeItem) => meetings.find((m) => a.meetingId === m.id || a.meetingTitle === m.titleTh);
  const meetingIdOf = (a: AttendeeItem) => meetingOf(a)?.id || a.meetingId;
  /** รอบที่เลือก (เลือกรอบเดียวเท่านั้นจึงมีโปรแกรมให้เลือก) */
  const selectedMeeting = (sel: ExportSelections) =>
    sel.meeting?.length === 1 ? meetings.find((m) => m.id === sel.meeting[0]) : undefined;
  const programOf = (sel: ExportSelections) => programsOf(selectedMeeting(sel)).find((p) => p.id === sel.program?.[0]);

  // รูปแบบการเข้าร่วมเป็นของการประชุมหลัก — โปรแกรมที่เปิดรูปแบบเดียวใช้รูปแบบของโปรแกรมนั้น
  const baseFormat = (a: AttendeeItem): Format => (a.attendanceType === 'online' ? 'online' : 'onsite');
  const formatOf = (a: AttendeeItem, prog?: ExportProgram): Format => (prog ? programFormatOf(prog, baseFormat(a)) : baseFormat(a));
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
      allLabel: 'ทุกรูปแบบ',
      options: [
        { value: 'onsite', label: 'ออนไซต์' },
        { value: 'online', label: 'ออนไลน์' },
      ],
      // กรองตามรูปแบบของโปรแกรมที่เลือก (Main ออนไลน์ไม่ทำให้ WS ออนไซต์ถูกนับเป็นออนไลน์)
      test: (a, v, sel) => formatOf(a, programOf(sel)) === v,
    },
    {
      id: 'program',
      label: 'โปรแกรม',
      allLabel: 'ทุกโปรแกรม',
      options: (sel) => programsOf(selectedMeeting(sel)).map((p) => ({ value: p.id, label: p.name })),
      test: (a, v, sel) => {
        const prog = programsOf(selectedMeeting(sel)).find((p) => p.id === v);
        return prog ? hasProgram(a, prog) : false;
      },
    },
    {
      id: 'memberGroup',
      label: 'ประเภทผู้เข้าร่วม',
      allLabel: 'ทั้งหมด',
      options: (['member', 'non_member'] as const).map((g) => ({ value: g, label: MEMBER_TEXT[g] })),
      test: (a, v) => memberGroupOf(a) === v,
    },
    {
      id: 'checkIn',
      label: 'การเช็คอิน',
      options: [
        { value: 'checked_in', label: 'เช็คอินแล้ว' },
        { value: 'not_checked_in', label: 'ยังไม่เข้าร่วม' },
      ],
      // เลือกโปรแกรมแล้ว: เช็คอินแล้ว = สแกนบัตรของโปรแกรมนั้นแล้ว
      test: (a, v, sel) => checkedInFor(a, programOf(sel)) === (v === 'checked_in'),
    },
    {
      id: 'printed',
      label: 'การพิมพ์รายชื่อ',
      allLabel: 'ทั้งหมด',
      options: [
        { value: 'not_printed', label: 'ยังไม่เคยพิมพ์' },
        { value: 'printed', label: 'พิมพ์แล้ว' },
      ],
      test: (a, v) => firstPrintOf.has(a.id) === (v === 'printed'),
    },
  ];

  const text = (v?: string | null) => ({ text: v || '-' });
  const columns: ExportColumn<AttendeeItem>[] = [
    { key: 'no', label: 'ลำดับ', width: 7, align: 'center', locked: true, cell: (_, i) => ({ text: String(i + 1), num: i + 1 }) },
    { key: 'code', label: 'รหัสสมาชิก', width: 13, cell: (a) => text(a.code) },
    { key: 'nameTh', label: 'ชื่อ-นามสกุล', width: 30, locked: true, cell: (a) => text(a.nameTh) },
    { key: 'nameEn', label: 'ชื่อภาษาอังกฤษ', width: 28, defaultOn: false, cell: (a) => text(a.nameEn) },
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
    { key: 'phone', label: 'โทรศัพท์', width: 15, cell: (a) => text(a.phone) },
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
    { key: 'registeredDate', label: 'วันที่ลงทะเบียน', width: 18, defaultOn: false, cell: (a) => text(a.registeredDate) },
    {
      key: 'checkIn',
      label: 'สถานะเช็คอิน',
      width: 15,
      align: 'center',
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
      cell: (a, _, sel) => text(scanText(a, programOf(sel), true)),
    },
    {
      key: 'printBatch',
      label: 'รอบที่พิมพ์',
      width: 20,
      align: 'center',
      defaultOn: false,
      cell: (a) => ({ text: printText(a), tone: firstPrintOf.has(a.id) ? 'slate' : 'amber' }),
    },
  ];

  const stats = (rows: AttendeeItem[], sel: ExportSelections) => {
    const prog = programOf(sel);
    const count = (fn: (a: AttendeeItem) => boolean) => rows.filter(fn).length;
    const mixed = count((a) => rowFormat(a, prog) === 'mixed');
    const rejected = count((a) => paymentGroup(a) === 'rejected');
    return [
      { label: paymentLabel('paid'), value: count((a) => paymentGroup(a) === 'paid'), tone: 'green' as const },
      { label: paymentLabel('pending'), value: count((a) => paymentGroup(a) === 'pending'), tone: 'amber' as const },
      ...(rejected ? [{ label: paymentLabel('rejected'), value: rejected, tone: 'red' as const }] : []),
      { label: 'ออนไซต์', value: count((a) => rowFormat(a, prog) === 'onsite'), tone: 'blue' as const },
      { label: 'ออนไลน์', value: count((a) => rowFormat(a, prog) === 'online'), tone: 'violet' as const },
      ...(mixed ? [{ label: 'ออนไลน์และออนไซต์', value: mixed, tone: 'teal' as const }] : []),
      { label: MEMBER_TEXT.member, value: count((a) => memberGroupOf(a) === 'member'), tone: 'blue' as const },
      { label: MEMBER_TEXT.non_member, value: count((a) => memberGroupOf(a) === 'non_member'), tone: 'slate' as const },
      { label: 'เช็คอินแล้ว', value: count((a) => checkedInFor(a, prog)), tone: 'green' as const },
    ];
  };

  /** แยกตามโปรแกรมเมื่อเลือกรอบเดียว ไม่เช่นนั้นแยกตามรอบการประชุม */
  const breakdown = (rows: AttendeeItem[], sel: ExportSelections) => {
    const meeting = selectedMeeting(sel);
    const format = sel.format?.[0];
    if (meeting) {
      const prog = programOf(sel);
      const list = prog ? [prog] : programsOf(meeting);
      return {
        kind: 'program' as const,
        groups: list.map((p) => ({
          name: p.name,
          rows: rows.filter((a) => hasProgram(a, p) && (!format || formatOf(a, p) === format)),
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
    if (groups.length === 0) return [];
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
          'เช็คอินแล้ว',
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
        headers: [kind === 'program' ? 'โปรแกรม' : 'รอบการประชุม', 'เช็คอินแล้ว', MEMBER_TEXT.member, MEMBER_TEXT.non_member, 'ออนไซต์', 'ออนไลน์'],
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
          { label: 'เช็คอินแล้ว', value: count((a) => checkedInFor(a, prog)), tone: 'green' as const },
          { label: 'ยังไม่เข้าร่วม', value: count((a) => !checkedInFor(a, prog)), tone: 'slate' as const },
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
    program: initialMeetingOk && initialFilters.program !== 'all' ? [initialFilters.program] : [],
    checkIn: initialFilters.checkIn === 'all' ? [] : [initialFilters.checkIn],
  };

  return (
    <ExportDialog
      onClose={onClose}
      title="รายชื่อผู้เข้าร่วมประชุม"
      subtitle={printLoadError ? `${printLoadError} จึงกรองตามประวัติการพิมพ์ไม่ได้` : undefined}
      // รอประวัติการพิมพ์ก่อน เพื่อไม่ให้ตัวกรอง "ยังไม่เคยพิมพ์" นับทุกคนระหว่างโหลด
      rows={printBatches || printLoadError ? attendees : null}
      rowKey={(a) => a.id}
      filters={printLoadError ? filters.filter((f) => f.id !== 'printed') : filters}
      initial={initial}
      search={{ text: search, match: matchesSearch }}
      columns={printLoadError ? columns.filter((c) => c.key !== 'printBatch') : columns}
      sorts={[
        {
          id: 'name',
          label: 'ตามชื่อ ก-ฮ',
          compare: (x, y) => thaiCollator.compare(x.nameTh.trim(), y.nameTh.trim()) || thaiCollator.compare(x.nameEn, y.nameEn),
        },
        { id: 'registered', label: 'ตามลำดับการลงทะเบียน' },
        { id: 'code', label: 'ตามรหัสสมาชิก', compare: (x, y) => (x.code || '').localeCompare(y.code || '', 'th', { numeric: true }) },
      ]}
      stats={stats}
      tables={tables}
      charts={charts}
      fileSlug="attendees"
      sheetName="รายชื่อผู้เข้าร่วม"
      unit="คน"
      action={
        printLoadError
          ? undefined
          : {
              label: 'บันทึกเป็นรอบพิมพ์',
              icon: Printer,
              confirm: (rows) => {
                const repeat = rows.filter((a) => firstPrintOf.has(a.id)).length;
                return (
                  `บันทึกรายชื่อ ${rows.length} คนนี้เป็นรอบพิมพ์ใหม่?` +
                  (repeat ? `\nมี ${repeat} คนที่เคยพิมพ์ไปแล้ว ระบบจะบันทึกซ้ำในรอบนี้ด้วย` : '') +
                  '\nครั้งหน้าเลือก "ยังไม่เคยพิมพ์" เพื่อดึงเฉพาะคนที่ลงทะเบียนเพิ่มหลังจากนี้'
                );
              },
              run: async (rows) => {
                const res = await fetch('/api/admin/print-batches', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ attendanceIds: rows.map((a) => a.id) }),
                });
                const json = await res.json().catch(() => ({}));
                if (!res.ok || !json.success) throw new Error(json.error || 'บันทึกรอบพิมพ์ไม่สำเร็จ');
                setPrintBatches(json.batches || {});
                const saved = (json.saved || []) as Array<{ no: number; count: number }>;
                return `บันทึกแล้ว: ${saved.map((s) => `รอบที่ ${s.no} จำนวน ${s.count} คน`).join(', ')}`;
              },
            }
      }
    />
  );
}
