'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, FileSpreadsheet, FileText, Filter, Columns3, ListOrdered, RotateCcw, Check, Search } from 'lucide-react';
import { Btn } from './ui';
import { AttendeeItem } from './types';

/* ─── ส่งออกรายชื่อผู้เข้าร่วม (Excel / PDF) พร้อมตัวกรองที่นับจำนวนสัมพันธ์กัน ───────── */

type PaymentGroup = 'paid' | 'pending' | 'rejected';
type Format = 'onsite' | 'online';
type RowFormat = Format | 'mixed';
type CheckIn = 'all' | 'checked_in' | 'not_checked_in';
type SortKey = 'registered' | 'name' | 'code';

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
  checkIn: CheckIn;
}

export interface AttendeeExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** ผู้ลงทะเบียนของรอบที่เลือก */
  attendees: AttendeeItem[];
  programs: ExportProgram[];
  initialFilters: AttendeeExportFilters;
  /** คำค้นหาที่ใช้อยู่ในหน้า (เลือกได้ว่าจะใช้ตอนส่งออกหรือไม่) */
  search: string;
  matchesSearch: (a: AttendeeItem) => boolean;
  meetingLabel: string;
  meetingDetail?: string;
  fileSlug: string;
  hasProgram: (a: AttendeeItem, prog: ExportProgram) => boolean;
  /** รูปแบบที่ใช้กรอง: มีโปรแกรมใช้รูปแบบของโปรแกรมนั้น ไม่มีใช้รูปแบบของการประชุมหลัก */
  formatOf: (a: AttendeeItem, prog?: ExportProgram) => Format;
  /** รูปแบบที่แสดงในแถว (ไม่กรองโปรแกรมและรูปแบบต่างกันแสดงว่าผสม) */
  rowFormat: (a: AttendeeItem, prog?: ExportProgram) => RowFormat;
  paymentGroup: (a: AttendeeItem) => PaymentGroup;
  paymentLabel: (g: PaymentGroup) => string;
  programNames: (a: AttendeeItem) => string[];
}

const PAYMENT_ORDER: PaymentGroup[] = ['paid', 'pending', 'rejected'];
const FORMAT_TEXT: Record<RowFormat, string> = { onsite: 'ออนไซต์', online: 'ออนไลน์', mixed: 'ออนไลน์และออนไซต์' };
const CHECKIN_TEXT = { checked_in: 'เช็คอินแล้ว', not_checked_in: 'ยังไม่เข้าร่วม' } as const;

// สีที่ใช้ร่วมกันทั้ง Excel และ PDF (ตัวอักษร, พื้น)
const BRAND = '0026B3';
const TONE = {
  paid: ['1E7B4A', 'E6F6EC'],
  pending: ['9A6700', 'FFF4D6'],
  rejected: ['B42318', 'FDE8E7'],
  onsite: ['0026B3', 'E8EEFC'],
  online: ['6D28D9', 'F1EBFE'],
  mixed: ['0F766E', 'E2F5F2'],
  checked_in: ['1E7B4A', 'E6F6EC'],
  not_checked_in: ['64748B', 'F1F5F9'],
} as const;
type ToneKey = keyof typeof TONE;

type ColumnKey =
  | 'no'
  | 'code'
  | 'nameTh'
  | 'nameEn'
  | 'id4'
  | 'email'
  | 'phone'
  | 'workplace'
  | 'position'
  | 'memberType'
  | 'ticketType'
  | 'ticketCode'
  | 'programs'
  | 'format'
  | 'payment'
  | 'amount'
  | 'registeredDate'
  | 'checkIn'
  | 'checkInTime';

interface ColumnDef {
  key: ColumnKey;
  label: string;
  width: number;
  group: 'ข้อมูลผู้เข้าร่วม' | 'การติดต่อ' | 'การลงทะเบียน';
  locked?: boolean;
  align?: 'center' | 'right';
}

const COLUMNS: ColumnDef[] = [
  { key: 'no', label: 'ลำดับ', width: 7, group: 'ข้อมูลผู้เข้าร่วม', locked: true, align: 'center' },
  { key: 'code', label: 'รหัสสมาชิก', width: 13, group: 'ข้อมูลผู้เข้าร่วม' },
  { key: 'nameTh', label: 'ชื่อ-นามสกุล', width: 30, group: 'ข้อมูลผู้เข้าร่วม', locked: true },
  { key: 'nameEn', label: 'ชื่อภาษาอังกฤษ', width: 28, group: 'ข้อมูลผู้เข้าร่วม' },
  { key: 'id4', label: 'เลขท้าย 4 หลัก', width: 12, group: 'ข้อมูลผู้เข้าร่วม', align: 'center' },
  { key: 'workplace', label: 'สถานที่ทำงาน', width: 32, group: 'ข้อมูลผู้เข้าร่วม' },
  { key: 'position', label: 'ตำแหน่ง', width: 20, group: 'ข้อมูลผู้เข้าร่วม' },
  { key: 'memberType', label: 'ประเภทสมาชิก', width: 16, group: 'ข้อมูลผู้เข้าร่วม' },
  { key: 'email', label: 'อีเมล', width: 30, group: 'การติดต่อ' },
  { key: 'phone', label: 'โทรศัพท์', width: 15, group: 'การติดต่อ' },
  { key: 'ticketType', label: 'ประเภทบัตร', width: 18, group: 'การลงทะเบียน' },
  { key: 'ticketCode', label: 'รหัสการลงทะเบียน', width: 18, group: 'การลงทะเบียน' },
  { key: 'programs', label: 'โปรแกรมที่ลงทะเบียน', width: 40, group: 'การลงทะเบียน' },
  { key: 'format', label: 'รูปแบบการเข้าร่วม', width: 17, group: 'การลงทะเบียน', align: 'center' },
  { key: 'payment', label: 'สถานะการลงทะเบียน', width: 18, group: 'การลงทะเบียน', align: 'center' },
  { key: 'amount', label: 'ยอดชำระ', width: 12, group: 'การลงทะเบียน', align: 'right' },
  { key: 'registeredDate', label: 'วันที่ลงทะเบียน', width: 18, group: 'การลงทะเบียน' },
  { key: 'checkIn', label: 'สถานะเช็คอิน', width: 15, group: 'การลงทะเบียน', align: 'center' },
  { key: 'checkInTime', label: 'เวลาเช็คอิน', width: 18, group: 'การลงทะเบียน' },
];

const DEFAULT_COLUMNS: ColumnKey[] = ['no', 'code', 'nameTh', 'workplace', 'email', 'phone', 'programs', 'format', 'payment', 'checkIn'];
const COLUMN_GROUPS = ['ข้อมูลผู้เข้าร่วม', 'การติดต่อ', 'การลงทะเบียน'] as const;

const SORT_OPTIONS: { id: SortKey; label: string }[] = [
  { id: 'registered', label: 'ตามลำดับการลงทะเบียน' },
  { id: 'name', label: 'ตามชื่อ ก-ฮ' },
  { id: 'code', label: 'ตามรหัสสมาชิก' },
];

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function Section({ icon: Icon, title, children, aside }: { icon: React.ElementType; title: string; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h4 className="flex items-center gap-1.5 text-xs font-black text-slate-500 tracking-wide">
          <Icon className="w-3.5 h-3.5 text-[#0026b3]" /> {title}
        </h4>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-[11px] font-bold text-slate-500 mb-1.5">{children}</div>;
}

type CellValue = { text: string; tone?: ToneKey; num?: number };

export function AttendeeExportModal({
  isOpen,
  onClose,
  attendees,
  programs,
  initialFilters,
  search,
  matchesSearch,
  meetingLabel,
  meetingDetail,
  fileSlug,
  hasProgram,
  formatOf,
  rowFormat,
  paymentGroup,
  paymentLabel,
  programNames,
}: AttendeeExportModalProps) {
  const [mounted, setMounted] = useState(false);
  const [filters, setFilters] = useState<AttendeeExportFilters>(initialFilters);
  const [useSearch, setUseSearch] = useState(() => Boolean(search.trim()));
  const [columns, setColumns] = useState<ColumnKey[]>(DEFAULT_COLUMNS);
  const [sortKey, setSortKey] = useState<SortKey>('registered');
  const [busy, setBusy] = useState<'excel' | 'pdf' | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, busy, onClose]);

  const program = programs.find((p) => p.id === filters.program);

  type FilterKey = 'payment' | 'format' | 'program' | 'checkIn';
  const matches = (a: AttendeeItem, skip?: FilterKey) => {
    if (useSearch && search.trim() && !matchesSearch(a)) return false;
    if (skip !== 'program' && program && !hasProgram(a, program)) return false;
    // รูปแบบอ้างอิงโปรแกรมที่เลือก — ตอนนับตัวเลือกโปรแกรมใช้รูปแบบของแต่ละโปรแกรมแทน
    if (skip !== 'format' && skip !== 'program' && filters.format !== 'all' && formatOf(a, program) !== filters.format) return false;
    if (skip !== 'payment' && filters.payment.length > 0 && !filters.payment.includes(paymentGroup(a))) return false;
    if (skip !== 'checkIn' && filters.checkIn !== 'all' && a.checkInStatus !== filters.checkIn) return false;
    return true;
  };

  // จำนวนของแต่ละตัวเลือก นับตามตัวกรองอื่นที่เลือกอยู่ เพื่อให้ตัวกรองสัมพันธ์กัน
  const facets = useMemo(() => {
    const byPayment = attendees.filter((a) => matches(a, 'payment'));
    const byFormat = attendees.filter((a) => matches(a, 'format'));
    const byCheckIn = attendees.filter((a) => matches(a, 'checkIn'));
    const byProgram = attendees.filter((a) => matches(a, 'program'));
    const progCount = (prog: ExportProgram) =>
      byProgram.filter(
        (a) => hasProgram(a, prog) && (filters.format === 'all' || formatOf(a, prog) === filters.format)
      ).length;
    return {
      payment: {
        all: byPayment.length,
        paid: byPayment.filter((a) => paymentGroup(a) === 'paid').length,
        pending: byPayment.filter((a) => paymentGroup(a) === 'pending').length,
        rejected: byPayment.filter((a) => paymentGroup(a) === 'rejected').length,
      },
      format: {
        all: byFormat.length,
        onsite: byFormat.filter((a) => formatOf(a, program) === 'onsite').length,
        online: byFormat.filter((a) => formatOf(a, program) === 'online').length,
      },
      checkIn: {
        all: byCheckIn.length,
        checked_in: byCheckIn.filter((a) => a.checkInStatus === 'checked_in').length,
        not_checked_in: byCheckIn.filter((a) => a.checkInStatus !== 'checked_in').length,
      },
      programAll: byProgram.filter((a) => filters.format === 'all' || formatOf(a) === filters.format).length,
      programs: programs.map((p) => ({ ...p, count: progCount(p) })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attendees, programs, filters, useSearch, search]);

  const rows = useMemo(() => {
    const list = attendees.filter((a) => matches(a));
    if (sortKey === 'name') return [...list].sort((x, y) => x.nameTh.localeCompare(y.nameTh, 'th'));
    if (sortKey === 'code') return [...list].sort((x, y) => (x.code || '').localeCompare(y.code || '', 'th', { numeric: true }));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attendees, filters, useSearch, search, sortKey]);

  const selectedColumns = COLUMNS.filter((c) => columns.includes(c.key));

  const cellOf = (a: AttendeeItem, idx: number, key: ColumnKey): CellValue => {
    switch (key) {
      case 'no':
        return { text: String(idx + 1), num: idx + 1 };
      case 'code':
        return { text: a.code || '-' };
      case 'nameTh':
        return { text: a.nameTh || '-' };
      case 'nameEn':
        return { text: a.nameEn || '-' };
      case 'id4':
        return { text: a.id4Digits || '-' };
      case 'email':
        return { text: a.email || '-' };
      case 'phone':
        return { text: a.phone || '-' };
      case 'workplace':
        return { text: a.workplace || '-' };
      case 'position':
        return { text: a.position || '-' };
      case 'memberType':
        return { text: a.memberType || '-' };
      case 'ticketType':
        return { text: a.ticketType || '-' };
      case 'ticketCode':
        return { text: a.ticketCode || '-' };
      case 'programs':
        return { text: (program ? [program.name] : programNames(a)).join(', ') || '-' };
      case 'format': {
        const f = rowFormat(a, program);
        return { text: FORMAT_TEXT[f], tone: f };
      }
      case 'payment': {
        const g = paymentGroup(a);
        return { text: paymentLabel(g), tone: g };
      }
      case 'amount':
        if (a.isFree) return { text: 'ฟรี' };
        return typeof a.amount === 'number'
          ? { text: a.amount.toLocaleString('th-TH'), num: a.amount }
          : { text: '-' };
      case 'registeredDate':
        return { text: a.registeredDate || '-' };
      case 'checkIn':
        return { text: CHECKIN_TEXT[a.checkInStatus], tone: a.checkInStatus };
      case 'checkInTime':
        return { text: a.checkInTime || '-' };
    }
  };

  /* ─── สรุปของรายชื่อที่จะส่งออก ─── */
  const summary = useMemo(() => {
    const pay = { paid: 0, pending: 0, rejected: 0 };
    const fmt = { onsite: 0, online: 0, mixed: 0 };
    let checkedIn = 0;
    rows.forEach((a) => {
      pay[paymentGroup(a)] += 1;
      fmt[rowFormat(a, program)] += 1;
      if (a.checkInStatus === 'checked_in') checkedIn += 1;
    });
    const byProgram = (program ? [program] : programs).map((p) => {
      const list = rows.filter(
        (a) => hasProgram(a, p) && (filters.format === 'all' || formatOf(a, p) === filters.format)
      );
      return {
        name: p.name,
        total: list.length,
        onsite: list.filter((a) => formatOf(a, p) === 'onsite').length,
        online: list.filter((a) => formatOf(a, p) === 'online').length,
        paid: list.filter((a) => paymentGroup(a) === 'paid').length,
        pending: list.filter((a) => paymentGroup(a) === 'pending').length,
        rejected: list.filter((a) => paymentGroup(a) === 'rejected').length,
        checkedIn: list.filter((a) => a.checkInStatus === 'checked_in').length,
      };
    });
    return { pay, fmt, checkedIn, byProgram };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, program, programs, filters.format]);

  const filterSummary = () => {
    const parts = [
      `สถานะ: ${filters.payment.length ? PAYMENT_ORDER.filter((g) => filters.payment.includes(g)).map(paymentLabel).join(', ') : 'ทุกสถานะ'}`,
      `รูปแบบ: ${filters.format === 'all' ? 'ทุกรูปแบบ' : FORMAT_TEXT[filters.format]}`,
      `โปรแกรม: ${program ? program.name : 'ทุกโปรแกรม'}`,
      `เช็คอิน: ${filters.checkIn === 'all' ? 'ทั้งหมด' : CHECKIN_TEXT[filters.checkIn]}`,
    ];
    if (useSearch && search.trim()) parts.push(`คำค้นหา: "${search.trim()}"`);
    return parts;
  };

  const exportedAt = () =>
    new Date().toLocaleString('th-TH', { dateStyle: 'long', timeStyle: 'short' });
  const fileName = (ext: string) => {
    const parts = [fileSlug];
    if (program) parts.push(program.id.toLowerCase());
    if (filters.format !== 'all') parts.push(filters.format);
    if (filters.payment.length === 1) parts.push(filters.payment[0]);
    if (filters.checkIn !== 'all') parts.push(filters.checkIn);
    parts.push(new Date().toISOString().slice(0, 10));
    return `${parts.join('_')}.${ext}`;
  };

  /* ─── Excel ─── */
  const handleExcel = async () => {
    if (rows.length === 0) return;
    setBusy('excel');
    setError('');
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      wb.creator = 'TSRM';
      wb.created = new Date();
      const font = { name: 'Tahoma', size: 10 };
      const thin = { style: 'thin' as const, color: { argb: 'FFD5DCE8' } };
      const border = { top: thin, left: thin, bottom: thin, right: thin };
      const fill = (hex: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: `FF${hex}` } });

      // แผ่นงานรายชื่อ
      const ws = wb.addWorksheet('รายชื่อผู้เข้าร่วม', {
        pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
        headerFooter: { oddFooter: '&Lหน้า &P / &N&R&D' },
      });
      const nCols = selectedColumns.length;
      ws.columns = selectedColumns.map((c) => ({ width: c.width }));

      const titleRows: [string, Partial<{ size: number; bold: boolean; color: string }>][] = [
        ['รายชื่อผู้เข้าร่วมประชุม', { size: 15, bold: true, color: BRAND }],
        [[meetingLabel, meetingDetail].filter(Boolean).join(' · '), { size: 11, bold: true, color: '1E293B' }],
        [filterSummary().join('   |   '), { size: 10, color: '475569' }],
        [`ทั้งหมด ${rows.length.toLocaleString('th-TH')} คน · ส่งออกเมื่อ ${exportedAt()}`, { size: 10, color: '64748B' }],
      ];
      titleRows.forEach(([text, f], i) => {
        const r = ws.getRow(i + 1);
        r.getCell(1).value = text;
        r.getCell(1).font = { ...font, size: f.size, bold: f.bold, color: { argb: `FF${f.color}` } };
        r.getCell(1).alignment = { vertical: 'middle' };
        r.height = i === 0 ? 26 : 18;
        ws.mergeCells(i + 1, 1, i + 1, Math.max(1, nCols));
      });
      const headerRowNo = titleRows.length + 2;

      const header = ws.getRow(headerRowNo);
      selectedColumns.forEach((c, i) => {
        const cell = header.getCell(i + 1);
        cell.value = c.label;
        cell.font = { ...font, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = fill(BRAND);
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = { top: { style: 'thin', color: { argb: `FF${BRAND}` } }, bottom: { style: 'thin', color: { argb: `FF${BRAND}` } }, left: { style: 'thin', color: { argb: 'FF3355CC' } }, right: { style: 'thin', color: { argb: 'FF3355CC' } } };
      });
      header.height = 28;

      rows.forEach((a, idx) => {
        const r = ws.getRow(headerRowNo + 1 + idx);
        const zebra = idx % 2 === 1;
        selectedColumns.forEach((c, i) => {
          const v = cellOf(a, idx, c.key);
          const cell = r.getCell(i + 1);
          cell.value = typeof v.num === 'number' ? v.num : v.text;
          if (c.key === 'amount' && typeof v.num === 'number') cell.numFmt = '#,##0';
          cell.font = { ...font, bold: Boolean(v.tone), color: { argb: v.tone ? `FF${TONE[v.tone][0]}` : 'FF1E293B' } };
          cell.alignment = { vertical: 'middle', horizontal: c.align || 'left', wrapText: c.key === 'programs' || c.key === 'workplace' };
          cell.border = border;
          if (v.tone) cell.fill = fill(TONE[v.tone][1]);
          else if (zebra) cell.fill = fill('F6F8FC');
        });
        r.height = 20;
      });

      ws.views = [{ state: 'frozen', ySplit: headerRowNo, xSplit: 0, showGridLines: false }];
      ws.autoFilter = { from: { row: headerRowNo, column: 1 }, to: { row: headerRowNo + rows.length, column: nCols } };
      ws.pageSetup.printTitlesRow = `${headerRowNo}:${headerRowNo}`;

      // แผ่นงานสรุป
      const ss = wb.addWorksheet('สรุป', { views: [{ showGridLines: false }] });
      const sumCols = ['โปรแกรม', 'ทั้งหมด', 'ออนไซต์', 'ออนไลน์', paymentLabel('paid'), paymentLabel('pending'), paymentLabel('rejected'), 'เช็คอินแล้ว'];
      ss.columns = sumCols.map((_, i) => ({ width: i === 0 ? 46 : 15 }));
      ss.getCell('A1').value = 'สรุปรายชื่อที่ส่งออก';
      ss.getCell('A1').font = { ...font, size: 15, bold: true, color: { argb: `FF${BRAND}` } };
      ss.getCell('A2').value = [meetingLabel, ...filterSummary()].join('   |   ');
      ss.getCell('A2').font = { ...font, color: { argb: 'FF475569' } };
      ss.mergeCells(1, 1, 1, sumCols.length);
      ss.mergeCells(2, 1, 2, sumCols.length);

      const kpis: [string, number, ToneKey | null][] = [
        ['ผู้เข้าร่วมทั้งหมด', rows.length, null],
        [paymentLabel('paid'), summary.pay.paid, 'paid'],
        [paymentLabel('pending'), summary.pay.pending, 'pending'],
        [paymentLabel('rejected'), summary.pay.rejected, 'rejected'],
        ['ออนไซต์', summary.fmt.onsite, 'onsite'],
        ['ออนไลน์', summary.fmt.online, 'online'],
        ...(summary.fmt.mixed ? [['ออนไลน์และออนไซต์', summary.fmt.mixed, 'mixed'] as [string, number, ToneKey]] : []),
        ['เช็คอินแล้ว', summary.checkedIn, 'checked_in'],
      ];
      kpis.forEach(([label, value, tone], i) => {
        const r = ss.getRow(4 + i);
        r.getCell(1).value = label;
        r.getCell(2).value = value;
        r.getCell(1).font = { ...font, bold: true, color: { argb: tone ? `FF${TONE[tone][0]}` : `FF${BRAND}` } };
        r.getCell(2).font = { ...font, bold: true, size: 11, color: { argb: tone ? `FF${TONE[tone][0]}` : `FF${BRAND}` } };
        r.getCell(2).alignment = { horizontal: 'center' };
        [1, 2].forEach((c) => {
          r.getCell(c).fill = fill(tone ? TONE[tone][1] : 'E8EEFC');
          r.getCell(c).border = border;
        });
        r.height = 20;
      });

      if (summary.byProgram.length > 0) {
        const start = 4 + kpis.length + 2;
        const h = ss.getRow(start);
        sumCols.forEach((label, i) => {
          const cell = h.getCell(i + 1);
          cell.value = label;
          cell.font = { ...font, bold: true, color: { argb: 'FFFFFFFF' } };
          cell.fill = fill(BRAND);
          cell.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center', wrapText: true };
          cell.border = border;
        });
        h.height = 26;
        summary.byProgram.forEach((p, idx) => {
          const r = ss.getRow(start + 1 + idx);
          const values = [p.name, p.total, p.onsite, p.online, p.paid, p.pending, p.rejected, p.checkedIn];
          values.forEach((v, i) => {
            const cell = r.getCell(i + 1);
            cell.value = v;
            cell.font = { ...font, bold: i <= 1, color: { argb: 'FF1E293B' } };
            cell.alignment = { vertical: 'middle', horizontal: i === 0 ? 'left' : 'center', wrapText: i === 0 };
            cell.border = border;
            if (idx % 2 === 1) cell.fill = fill('F6F8FC');
          });
          r.height = 20;
        });
      }

      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName('xlsx');
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      console.error('Excel export failed', err);
      setError('สร้างไฟล์ Excel ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setBusy(null);
    }
  };

  /* ─── PDF (พิมพ์ผ่านเบราว์เซอร์ แล้วเลือกบันทึกเป็น PDF) ─── */
  const handlePdf = () => {
    if (rows.length === 0) return;
    setBusy('pdf');
    setError('');
    const pill = (v: CellValue) =>
      v.tone
        ? `<span class="pill" style="color:#${TONE[v.tone][0]};background:#${TONE[v.tone][1]}">${escapeHtml(v.text)}</span>`
        : escapeHtml(v.text);
    const bodyRows = rows
      .map(
        (a, idx) =>
          `<tr>${selectedColumns
            .map((c) => `<td class="${c.align || ''}">${pill(cellOf(a, idx, c.key))}</td>`)
            .join('')}</tr>`
      )
      .join('');
    const stat = (label: string, value: number, tone?: ToneKey) =>
      `<div class="stat" style="${tone ? `color:#${TONE[tone][0]};background:#${TONE[tone][1]}` : ''}"><b>${value.toLocaleString('th-TH')}</b><span>${escapeHtml(label)}</span></div>`;
    const stats = [
      stat('ทั้งหมด', rows.length),
      stat(paymentLabel('paid'), summary.pay.paid, 'paid'),
      stat(paymentLabel('pending'), summary.pay.pending, 'pending'),
      summary.pay.rejected ? stat(paymentLabel('rejected'), summary.pay.rejected, 'rejected') : '',
      stat('ออนไซต์', summary.fmt.onsite, 'onsite'),
      stat('ออนไลน์', summary.fmt.online, 'online'),
      summary.fmt.mixed ? stat('ออนไลน์และออนไซต์', summary.fmt.mixed, 'mixed') : '',
      stat('เช็คอินแล้ว', summary.checkedIn, 'checked_in'),
    ].join('');
    const programTable =
      summary.byProgram.length > 1
        ? `<table class="sum"><thead><tr><th>โปรแกรม</th><th class="center">ทั้งหมด</th><th class="center">ออนไซต์</th><th class="center">ออนไลน์</th><th class="center">${escapeHtml(paymentLabel('paid'))}</th><th class="center">${escapeHtml(paymentLabel('pending'))}</th><th class="center">เช็คอินแล้ว</th></tr></thead><tbody>${summary.byProgram
            .map(
              (p) =>
                `<tr><td>${escapeHtml(p.name)}</td><td class="center"><b>${p.total}</b></td><td class="center">${p.onsite}</td><td class="center">${p.online}</td><td class="center">${p.paid}</td><td class="center">${p.pending}</td><td class="center">${p.checkedIn}</td></tr>`
            )
            .join('')}</tbody></table>`
        : '';
    const dense = selectedColumns.length > 9;
    const title = fileName('pdf').replace(/\.pdf$/, '');
    const html = `<!doctype html><html lang="th"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  @page { size: A4 landscape; margin: 10mm 10mm 12mm; @bottom-right { content: "หน้า " counter(page) " / " counter(pages); font: 9px 'Sarabun', sans-serif; color: #64748b; } }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: 'Sarabun', sans-serif; font-size: ${dense ? 10 : 11}px; color: #1e293b; margin: 0; }
  .head { border-left: 5px solid #${BRAND}; padding: 2px 0 2px 12px; margin-bottom: 10px; }
  .head h1 { font-size: 19px; margin: 0; color: #${BRAND}; }
  .head .meeting { font-size: 13px; font-weight: 700; margin-top: 2px; }
  .head .meta { color: #64748b; font-size: 10.5px; margin-top: 2px; }
  .chips { display: flex; flex-wrap: wrap; gap: 5px; margin: 8px 0 10px; }
  .chip { border: 1px solid #cbd5e1; background: #f8fafc; color: #334155; border-radius: 999px; padding: 2px 9px; font-size: 10px; font-weight: 600; }
  .stats { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .stat { min-width: 92px; border-radius: 8px; padding: 6px 10px; background: #e8eefc; color: #${BRAND}; }
  .stat b { display: block; font-size: 16px; line-height: 1.1; }
  .stat span { font-size: 10px; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #${BRAND}; color: #fff; font-weight: 700; padding: 6px 7px; text-align: left; border: 1px solid #${BRAND}; white-space: nowrap; }
  td { padding: 5px 7px; border: 1px solid #e2e8f0; vertical-align: top; word-break: break-word; }
  tbody tr:nth-child(even) td { background: #f6f8fc; }
  .center { text-align: center; } .right { text-align: right; }
  th.center, th.right { text-align: center; }
  .pill { display: inline-block; border-radius: 999px; padding: 1px 8px; font-weight: 700; white-space: nowrap; }
  tr { page-break-inside: avoid; }
  thead { display: table-header-group; }
  table.sum { width: auto; min-width: 60%; margin-bottom: 14px; font-size: 10.5px; }
  table.sum th { background: #334155; border-color: #334155; }
</style></head><body>
<div class="head"><h1>รายชื่อผู้เข้าร่วมประชุม</h1>
<div class="meeting">${escapeHtml([meetingLabel, meetingDetail].filter(Boolean).join(' · '))}</div>
<div class="meta">ส่งออกเมื่อ ${escapeHtml(exportedAt())}</div></div>
<div class="chips">${filterSummary().map((t) => `<span class="chip">${escapeHtml(t)}</span>`).join('')}</div>
<div class="stats">${stats}</div>
${programTable}
<table><thead><tr>${selectedColumns.map((c) => `<th class="${c.align || ''}">${escapeHtml(c.label)}</th>`).join('')}</tr></thead>
<tbody>${bodyRows}</tbody></table></body></html>`;

    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;top:-10000px;left:-10000px;width:297mm;height:210mm;border:0;opacity:0;';
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      setBusy(null);
      setError('เปิดหน้าพิมพ์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    // รอฟอนต์โหลดก่อนสั่งพิมพ์ (ผู้ใช้เลือก "บันทึกเป็น PDF")
    const fontsReady = (doc as Document & { fonts?: FontFaceSet }).fonts?.ready ?? Promise.resolve();
    Promise.race([fontsReady, new Promise((r) => setTimeout(r, 1500))]).then(() => {
      setTimeout(() => {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        setBusy(null);
        setTimeout(() => iframe.remove(), 60000);
      }, 200);
    });
  };

  if (!isOpen || !mounted) return null;

  const setPayment = (g: PaymentGroup) =>
    setFilters((f) => {
      const next = f.payment.includes(g) ? f.payment.filter((x) => x !== g) : [...f.payment, g];
      // เลือกครบทุกสถานะเท่ากับทุกสถานะ
      return { ...f, payment: next.length === PAYMENT_ORDER.length ? [] : next };
    });

  const toggleColumn = (key: ColumnKey) =>
    setColumns((cols) => (cols.includes(key) ? cols.filter((k) => k !== key) : [...cols, key]));

  const resetFilters = () => {
    setFilters({ payment: [], format: 'all', program: 'all', checkIn: 'all' });
    setUseSearch(false);
  };

  const chip = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
      active
        ? 'bg-[#0026b3] border-[#0026b3] text-white shadow-sm'
        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
    }`;
  const count = (n: number, active: boolean) => (
    <span className={`min-w-5 px-1.5 py-px rounded-md text-[10px] font-black tabular-nums ${active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
      {n}
    </span>
  );

  const previewCols = selectedColumns.slice(0, 6);

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col bg-white rounded-2xl shadow-2xl overflow-hidden">
        {/* หัว */}
        <div className="flex items-start justify-between gap-3 px-5 sm:px-6 py-4 border-b border-slate-200 bg-gradient-to-r from-[#0026b3] to-[#1d4ed8] text-white">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-black">ส่งออกรายชื่อผู้เข้าร่วม</h3>
            <p className="text-xs text-blue-100 mt-0.5 truncate">{[meetingLabel, meetingDetail].filter(Boolean).join(' · ')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(busy)}
            aria-label="ปิด"
            className="p-1.5 rounded-lg text-blue-100 hover:text-white hover:bg-white/15 cursor-pointer disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto grid lg:grid-cols-[1fr_380px]">
          {/* ตัวกรองและคอลัมน์ */}
          <div className="p-5 sm:p-6 space-y-6 lg:border-r border-slate-200">
            <Section
              icon={Filter}
              title="เลือกข้อมูลที่จะส่งออก"
              aside={
                <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-[#0026b3] cursor-pointer">
                  <RotateCcw className="w-3 h-3" /> ล้างตัวกรอง
                </button>
              }
            >
              <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                <div>
                  <Label>สถานะการลงทะเบียน · เลือกได้หลายสถานะ</Label>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" className={chip(filters.payment.length === 0)} onClick={() => setFilters((f) => ({ ...f, payment: [] }))}>
                      ทุกสถานะ {count(facets.payment.all, filters.payment.length === 0)}
                    </button>
                    {PAYMENT_ORDER.map((g) => {
                      const active = filters.payment.includes(g);
                      const n = facets.payment[g];
                      return (
                        <button key={g} type="button" className={chip(active)} disabled={n === 0 && !active} onClick={() => setPayment(g)}>
                          {active && <Check className="w-3 h-3" />}
                          {paymentLabel(g)} {count(n, active)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <Label>รูปแบบการเข้าร่วม{program ? ` · ของ${program.name}` : ''}</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {(['all', 'onsite', 'online'] as const).map((f) => {
                      const active = filters.format === f;
                      const n = facets.format[f];
                      return (
                        <button key={f} type="button" className={chip(active)} disabled={n === 0 && !active} onClick={() => setFilters((x) => ({ ...x, format: f }))}>
                          {f === 'all' ? 'ทุกรูปแบบ' : FORMAT_TEXT[f]} {count(n, active)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {programs.length > 0 && (
                  <div>
                    <Label>โปรแกรม</Label>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" className={chip(filters.program === 'all')} onClick={() => setFilters((x) => ({ ...x, program: 'all' }))}>
                        ทุกโปรแกรม {count(facets.programAll, filters.program === 'all')}
                      </button>
                      {facets.programs.map((p) => {
                        const active = filters.program === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            title={p.name}
                            className={`${chip(active)} max-w-full`}
                            disabled={p.count === 0 && !active}
                            onClick={() => setFilters((x) => ({ ...x, program: p.id }))}
                          >
                            <span className="truncate max-w-[220px]">{p.name}</span> {count(p.count, active)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div>
                  <Label>การเช็คอิน</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {(['all', 'checked_in', 'not_checked_in'] as const).map((c) => {
                      const active = filters.checkIn === c;
                      const n = facets.checkIn[c];
                      return (
                        <button key={c} type="button" className={chip(active)} disabled={n === 0 && !active} onClick={() => setFilters((x) => ({ ...x, checkIn: c }))}>
                          {c === 'all' ? 'ทั้งหมด' : CHECKIN_TEXT[c]} {count(n, active)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {search.trim() && (
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={useSearch} onChange={(e) => setUseSearch(e.target.checked)} className="w-4 h-4 accent-[#0026b3]" />
                    <Search className="w-3.5 h-3.5 text-slate-400" />
                    ใช้คำค้นหาปัจจุบัน “{search.trim()}”
                  </label>
                )}
              </div>
            </Section>

            <Section
              icon={Columns3}
              title={`คอลัมน์ในไฟล์ · ${selectedColumns.length} คอลัมน์`}
              aside={
                <div className="flex gap-2 text-[11px] font-bold">
                  <button type="button" onClick={() => setColumns(COLUMNS.map((c) => c.key))} className="text-slate-500 hover:text-[#0026b3] cursor-pointer">เลือกทั้งหมด</button>
                  <span className="text-slate-300">·</span>
                  <button type="button" onClick={() => setColumns(DEFAULT_COLUMNS)} className="text-slate-500 hover:text-[#0026b3] cursor-pointer">ค่าเริ่มต้น</button>
                </div>
              }
            >
              <div className="grid sm:grid-cols-3 gap-3">
                {COLUMN_GROUPS.map((group) => (
                  <div key={group} className="rounded-xl border border-slate-200 p-3">
                    <div className="text-[11px] font-black text-slate-400 mb-2">{group}</div>
                    <div className="space-y-1.5">
                      {COLUMNS.filter((c) => c.group === group).map((c) => (
                        <label key={c.key} className={`flex items-center gap-2 text-xs font-semibold ${c.locked ? 'text-slate-400' : 'text-slate-700 cursor-pointer'}`}>
                          <input
                            type="checkbox"
                            checked={columns.includes(c.key)}
                            disabled={c.locked}
                            onChange={() => toggleColumn(c.key)}
                            className="w-3.5 h-3.5 accent-[#0026b3]"
                          />
                          {c.label}
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Section>

            <Section icon={ListOrdered} title="การเรียงลำดับ">
              <div className="flex flex-wrap gap-1.5">
                {SORT_OPTIONS.map((s) => (
                  <button key={s.id} type="button" className={chip(sortKey === s.id)} onClick={() => setSortKey(s.id)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </Section>
          </div>

          {/* สรุปและตัวอย่าง */}
          <div className="p-5 sm:p-6 space-y-4 bg-slate-50/70">
            <div className="rounded-xl bg-white border border-slate-200 p-4">
              <div className="text-[11px] font-bold text-slate-500">จำนวนที่จะส่งออก</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="text-3xl font-black text-[#0026b3] tabular-nums">{rows.length.toLocaleString('th-TH')}</span>
                <span className="text-sm font-bold text-slate-500">จาก {attendees.length.toLocaleString('th-TH')} คน</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px] font-bold">
                {[
                  { label: paymentLabel('paid'), n: summary.pay.paid, cls: 'bg-emerald-50 text-emerald-700' },
                  { label: paymentLabel('pending'), n: summary.pay.pending, cls: 'bg-amber-50 text-amber-700' },
                  { label: 'ออนไซต์', n: summary.fmt.onsite, cls: 'bg-blue-50 text-[#0026b3]' },
                  { label: 'ออนไลน์', n: summary.fmt.online, cls: 'bg-violet-50 text-violet-700' },
                  ...(summary.fmt.mixed ? [{ label: 'ออนไลน์และออนไซต์', n: summary.fmt.mixed, cls: 'bg-teal-50 text-teal-700' }] : []),
                  ...(summary.pay.rejected ? [{ label: paymentLabel('rejected'), n: summary.pay.rejected, cls: 'bg-rose-50 text-rose-700' }] : []),
                  { label: 'เช็คอินแล้ว', n: summary.checkedIn, cls: 'bg-slate-100 text-slate-700' },
                ].map((s) => (
                  <div key={s.label} className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 ${s.cls}`}>
                    <span className="truncate">{s.label}</span>
                    <span className="tabular-nums">{s.n}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
              <div className="px-3 py-2 text-[11px] font-bold text-slate-500 border-b border-slate-100">
                ตัวอย่าง {Math.min(5, rows.length)} แถวแรก
              </div>
              {rows.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs font-semibold text-slate-400">ไม่มีรายชื่อตามตัวกรองที่เลือก</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px]">
                    <thead>
                      <tr className="bg-[#0026b3] text-white">
                        {previewCols.map((c) => (
                          <th key={c.key} className="px-2 py-1.5 text-left font-bold whitespace-nowrap">{c.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 5).map((a, idx) => (
                        <tr key={a.id} className={idx % 2 ? 'bg-slate-50' : ''}>
                          {previewCols.map((c) => {
                            const v = cellOf(a, idx, c.key);
                            return (
                              <td key={c.key} className="px-2 py-1.5 whitespace-nowrap max-w-[160px] truncate text-slate-700">
                                {v.tone ? (
                                  <span className="px-1.5 py-0.5 rounded-full font-bold" style={{ color: `#${TONE[v.tone][0]}`, background: `#${TONE[v.tone][1]}` }}>
                                    {v.text}
                                  </span>
                                ) : (
                                  v.text
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {selectedColumns.length > previewCols.length && (
                <div className="px-3 py-1.5 text-[10px] text-slate-400 border-t border-slate-100">
                  และอีก {selectedColumns.length - previewCols.length} คอลัมน์ในไฟล์
                </div>
              )}
            </div>

            <p className="text-[11px] leading-relaxed text-slate-500">
              ไฟล์ Excel มีแผ่นงานรายชื่อและแผ่นงานสรุปแยกตามโปรแกรม ส่วน PDF จะเปิดหน้าพิมพ์ ให้เลือกปลายทางเป็น “บันทึกเป็น PDF”
            </p>
          </div>
        </div>

        {/* ปุ่มส่งออก */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-white">
          <div className="text-xs font-semibold text-rose-600 min-h-4">{error}</div>
          <div className="flex flex-wrap gap-2 justify-end">
            <Btn variant="ghost" onClick={onClose} disabled={Boolean(busy)}>ยกเลิก</Btn>
            <Btn variant="secondary" icon={FileText} onClick={handlePdf} loading={busy === 'pdf'} disabled={rows.length === 0 || Boolean(busy)}>
              ส่งออก PDF
            </Btn>
            <Btn variant="success" icon={FileSpreadsheet} onClick={handleExcel} loading={busy === 'excel'} disabled={rows.length === 0 || Boolean(busy)}>
              ส่งออก Excel · {rows.length} คน
            </Btn>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
