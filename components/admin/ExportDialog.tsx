'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, FileSpreadsheet, FileText, Check, ChevronDown, RotateCcw, Search, BarChart3, Eye } from 'lucide-react';
import { Btn } from './ui';
import {
  downloadExcel,
  printPdf,
  TONE_HEX,
  type ExportCell,
  type ExportChart,
  type ExportStat,
  type ExportSummaryTable,
  type ExportTone,
} from '@/lib/export/tableExport';

/* ─── หน้าต่างส่งออกข้อมูลมาตรฐานของทั้งระบบ (Excel / PDF) ───────────────────────
 * ตัวกรองทุกตัวนับจำนวนตามตัวกรองอื่นที่เลือกอยู่ จึงเห็นได้ทันทีว่าแต่ละตัวเลือกได้กี่รายการ
 */

/** ค่าที่เลือกของแต่ละตัวกรอง (ว่าง = ทั้งหมด) */
export type ExportSelections = Record<string, string[]>;

export type ExportOption = { value: string; label: string };

/** ตัวเลือกระดับหน้า (เปลี่ยนแล้วหน้าโหลดข้อมูลชุดใหม่ให้) เช่น รอบการประชุมของหน้าที่โหลดข้อมูลทีละรอบ */
export interface ExportScope {
  id: string;
  label: string;
  value: string;
  options: ExportOption[];
  onChange: (value: string) => void;
}

const optionsOf = <T,>(f: ExportFilter<T>, sel: ExportSelections) => (typeof f.options === 'function' ? f.options(sel) : f.options);

export interface ExportFilter<T> {
  id: string;
  label: string;
  /** เลือกได้หลายค่าพร้อมกัน */
  multi?: boolean;
  allLabel?: string;
  /** ตัวเลือก (ส่งเป็นฟังก์ชันได้ เมื่อตัวเลือกขึ้นกับตัวกรองอื่น เช่น โปรแกรมของรอบที่เลือก) */
  options: ExportOption[] | ((sel: ExportSelections) => ExportOption[]);
  /** แสดงเป็นดรอปดาวน์ (ตัวเลือกเกิน 6 รายการเป็นดรอปดาวน์อัตโนมัติ) */
  display?: 'chips' | 'dropdown';
  /** ตัวกรองที่ต้องล้างค่าเมื่อเปลี่ยนตัวกรองนี้ */
  resets?: string[];
  /** แถวนี้ตรงกับค่าที่เลือกหรือไม่ (ได้รับค่าที่เลือกของตัวกรองอื่นด้วย สำหรับตัวกรองที่ขึ้นต่อกัน) */
  test: (row: T, value: string, sel: ExportSelections) => boolean;
}

export interface ExportColumn<T> {
  key: string;
  label: string;
  width: number;
  align?: 'center' | 'right';
  wrap?: boolean;
  numFmt?: string;
  /** แสดงตั้งแต่เริ่ม (ค่าเริ่มต้น: แสดง) */
  defaultOn?: boolean;
  /** บังคับมีเสมอ */
  locked?: boolean;
  /** ใส่ในไฟล์อัตโนมัติเมื่อส่งคอลัมน์นี้มา (ไม่แสดงในตัวเลือกคอลัมน์) */
  auto?: boolean;
  /** no = ลำดับที่แสดงของแถว (ค่าเริ่มต้น index + 1 หรือค่าจาก rowNumbers) */
  cell: (row: T, index: number, sel: ExportSelections, no: number) => ExportCell;
}

export interface ExportSort<T> {
  id: string;
  label: string;
  compare?: (a: T, b: T) => number;
  /** จัดเรียงทั้งชุดตามตัวกรองที่เลือก (ใช้แทน compare เมื่อลำดับขึ้นกับรายการที่เลือก) */
  arrange?: (rows: T[], sel: ExportSelections) => T[];
}

export interface ExportDialogProps<T> {
  onClose: () => void;
  /** หัวรายงานในไฟล์ เช่น "รายชื่อผู้เข้าร่วมประชุม" */
  title: string;
  subtitle?: string;
  /** null = กำลังโหลด */
  rows: T[] | null;
  loadError?: string;
  rowKey: (row: T, index: number) => string;
  filters?: ExportFilter<T>[];
  scopes?: ExportScope[];
  initial?: ExportSelections;
  /** คำค้นหาที่ใช้อยู่ในหน้า (เลือกได้ว่าจะใช้ตอนส่งออกหรือไม่) */
  search?: { text: string; match: (row: T) => boolean };
  /** ส่งเป็นฟังก์ชันได้ เมื่อคอลัมน์ขึ้นกับตัวกรองที่เลือก */
  columns: ExportColumn<T>[] | ((sel: ExportSelections) => ExportColumn<T>[]);
  sorts?: ExportSort<T>[];
  stats?: (rows: T[], sel: ExportSelections) => ExportStat[];
  tables?: (rows: T[], sel: ExportSelections) => ExportSummaryTable[];
  /** กราฟสรุปที่แนบในไฟล์ได้ */
  charts?: (rows: T[], sel: ExportSelections) => ExportChart[];
  fileSlug: string;
  /** ตั้งชื่อไฟล์เอง (ไม่รวมนามสกุล) แทนชื่อที่สร้างจาก fileSlug และแสดงชื่อไฟล์ในหน้าต่าง */
  fileName?: (rows: T[], sel: ExportSelections) => string;
  sheetName: string;
  /** หน่วยนับ เช่น คน, โครงการ */
  unit?: string;
  /** สีพื้นทั้งแถวในไฟล์และหน้าพรีวิว (เช่น ไฮไลท์รายชื่อใหม่) */
  rowTone?: (row: T, sel: ExportSelections, rows: T[]) => ExportTone | undefined;
  /** ลำดับของแต่ละแถว (ไม่ส่ง = 1, 2, 3, ...) เช่น รันต่อจากรอบที่ส่งออกก่อนหน้า */
  rowNumbers?: (rows: T[], sel: ExportSelections) => number[];
  /** ข้อความเพิ่มในหัวรายงาน ต่อจากตัวกรอง */
  notes?: (rows: T[], sel: ExportSelections) => string[];
  /** ส่วนเพิ่มเติมในหน้าต่าง ใต้ตัวกรอง */
  panel?: (ctx: { rows: T[]; sel: ExportSelections; busy: boolean }) => React.ReactNode;
  /** ทำงานหลังส่งออกสำเร็จ (เช่น บันทึกประวัติการส่งออก) คืนข้อความแจ้งผล */
  onExported?: (kind: 'excel' | 'pdf', rows: T[], sel: ExportSelections) => Promise<string | void>;
  /** แสดงในหน้า (ไม่เป็นป๊อปอัป) เช่น เมนูส่งออกรายชื่อ */
  inline?: boolean;
  /** แสดงในหน้า: จัดตัวกรองเป็นกลุ่มตามขั้นตอน (ตัวกรองที่ไม่อยู่ในกลุ่มไปอยู่ "ตัวกรองอื่น") */
  groups?: { title: string; description?: string; ids: string[] }[];
  /** แสดงในหน้า: เนื้อหาต่อท้ายคอลัมน์หลัก ใต้ตัวอย่างข้อมูล */
  after?: React.ReactNode;
  /** ค่าที่เลือก (ควบคุมจากภายนอก) */
  selection?: ExportSelections;
  onSelectionChange?: (sel: ExportSelections) => void;
}

const TONE_CLASS: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-700',
  red: 'bg-rose-50 text-rose-700',
  blue: 'bg-blue-50 text-[#0026b3]',
  violet: 'bg-violet-50 text-violet-700',
  teal: 'bg-teal-50 text-teal-700',
  slate: 'bg-slate-100 text-slate-700',
};

type DropdownOption = ExportOption & { count: number };

/** ดรอปดาวน์ตัวกรอง: เลือกได้ค่าเดียวหรือหลายค่า พร้อมจำนวนของแต่ละตัวเลือก */
function FilterDropdown({
  label,
  allLabel,
  allCount,
  options,
  values,
  multi,
  onPick,
}: {
  label: string;
  allLabel: string;
  allCount: number;
  options: DropdownOption[];
  values: string[];
  multi?: boolean;
  onPick: (value: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), setOpen(false));
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const picked = options.filter((o) => values.includes(o.value));
  const summary =
    picked.length === 0 ? allLabel : picked.length === 1 ? picked[0].label : `เลือก ${picked.length} รายการ`;
  const count = picked.length === 0 ? allCount : picked.reduce((t, o) => t + o.count, 0);

  const choose = (value: string | null) => {
    onPick(value);
    if (!multi || value === null) setOpen(false);
  };

  const row = (key: string, text: string, n: number, active: boolean, disabled: boolean, value: string | null) => (
    <button
      key={key}
      type="button"
      role="option"
      aria-selected={active}
      disabled={disabled}
      onClick={() => choose(value)}
      className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-bold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
        active ? 'bg-blue-50 text-[#0026b3]' : 'text-slate-700 hover:bg-slate-50'
      }`}
    >
      <span
        className={`w-4 h-4 shrink-0 flex items-center justify-center border ${multi && value !== null ? 'rounded' : 'rounded-full'} ${
          active ? 'bg-[#0026b3] border-[#0026b3] text-white' : 'border-slate-300 bg-white'
        }`}
      >
        {active && <Check className="w-3 h-3" />}
      </span>
      <span className="flex-1 min-w-0 truncate" title={text}>{text}</span>
      <span className="shrink-0 tabular-nums text-[11px] text-slate-500">{n.toLocaleString('th-TH')}</span>
    </button>
  );

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        className={`w-full h-10 flex items-center gap-2 pl-3.5 pr-3 rounded-xl border bg-white text-sm font-bold text-slate-800 transition cursor-pointer ${
          open ? 'border-[#0026b3] ring-2 ring-[#0026b3]/15' : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        <span className="flex-1 min-w-0 truncate text-left">{summary}</span>
        <span className="shrink-0 min-w-5 px-1.5 py-px rounded-md text-[10px] font-black tabular-nums bg-slate-100 text-slate-600">
          {count.toLocaleString('th-TH')}
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="listbox" aria-multiselectable={multi} className="absolute z-20 left-0 right-0 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl py-1">
          {row('__all', allLabel, allCount, values.length === 0, false, null)}
          <div className="my-1 border-t border-slate-100" />
          {options.map((o) => row(o.value, o.label, o.count, values.includes(o.value), o.count === 0 && !values.includes(o.value), o.value))}
        </div>
      )}
    </div>
  );
}

const passes = <T,>(row: T, filters: ExportFilter<T>[], sel: ExportSelections, skip?: string) =>
  filters.every((f) => {
    if (f.id === skip) return true;
    const values = sel[f.id] || [];
    return values.length === 0 || values.some((v) => f.test(row, v, sel));
  });

export function ExportDialog<T>({
  onClose,
  title,
  subtitle,
  rows: sourceRows,
  loadError,
  rowKey,
  filters: allFilters = [],
  scopes = [],
  initial = {},
  search,
  columns: columnsProp,
  sorts = [],
  stats,
  tables,
  charts,
  fileSlug,
  fileName,
  sheetName,
  unit = 'รายการ',
  rowTone,
  rowNumbers,
  notes,
  panel,
  onExported,
  inline = false,
  groups = [],
  after,
  selection,
  onSelectionChange,
}: ExportDialogProps<T>) {
  const [withCharts, setWithCharts] = useState(true);
  const [mounted, setMounted] = useState(false);
  const [ownSel, setOwnSel] = useState<ExportSelections>(initial);
  // ส่ง selection มา = หน้าที่ใช้เป็นผู้เก็บค่าที่เลือก (ใช้ค่าเดียวกับส่วนอื่นของหน้าได้)
  const sel = selection ?? ownSel;
  const setSel = (next: ExportSelections | ((s: ExportSelections) => ExportSelections)) => {
    const value = typeof next === 'function' ? next(sel) : next;
    if (!selection) setOwnSel(value);
    onSelectionChange?.(value);
  };
  const [useSearch, setUseSearch] = useState(() => Boolean(search?.text.trim()));
  const columnsOf = (s: ExportSelections) => (typeof columnsProp === 'function' ? columnsProp(s) : columnsProp);
  const columns = columnsOf(sel);
  const [colKeys, setColKeys] = useState<string[]>(() =>
    columnsOf(initial).filter((c) => c.locked || c.defaultOn !== false).map((c) => c.key)
  );
  const [sortId, setSortId] = useState(sorts[0]?.id || '');
  const [showOptions, setShowOptions] = useState(false);
  const [busy, setBusy] = useState<'excel' | 'pdf' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showPreview, setShowPreview] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    // Esc ปิดหน้าพรีวิวก่อน แล้วจึงปิดหน้าต่างส่งออก
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy) return;
      if (showPreview) setShowPreview(false);
      else if (!inline) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose, showPreview, inline]);

  // ซ่อนตัวกรองที่ไม่มีตัวเลือก และตัวกรองแบบปุ่มที่มีตัวเลือกเดียว (ดรอปดาวน์แสดงไว้ให้เห็นว่าอยู่รอบไหน)
  const filters = useMemo(
    () =>
      allFilters.filter((f) => {
        const n = optionsOf(f, sel).length;
        return n > 1 || (n === 1 && f.display === 'dropdown');
      }),
    [allFilters, sel]
  );
  const searchActive = Boolean(useSearch && search?.text.trim());

  const base = useMemo(
    () => (sourceRows || []).filter((r) => !searchActive || search!.match(r)),
    [sourceRows, searchActive, search]
  );

  const rows = useMemo(() => {
    const list = base.filter((r) => passes(r, filters, sel));
    const sort = sorts.find((s) => s.id === sortId);
    if (sort?.arrange) return sort.arrange(list, sel);
    return sort?.compare ? [...list].sort(sort.compare) : list;
  }, [base, filters, sel, sorts, sortId]);

  // จำนวนของแต่ละตัวเลือก: แทนค่าตัวกรองนั้นด้วยตัวเลือก แล้วนับตามตัวกรองอื่นที่เลือกอยู่
  const facets = useMemo(() => {
    const out: Record<string, Record<string, number>> = {};
    filters.forEach((f) => {
      const others = base.filter((r) => passes(r, filters, sel, f.id));
      out[f.id] = { __all: others.length };
      optionsOf(f, sel).forEach((o) => {
        const s2 = { ...sel, [f.id]: [o.value] };
        out[f.id][o.value] = base.filter((r) => passes(r, filters, s2, f.id) && f.test(r, o.value, s2)).length;
      });
    });
    return out;
  }, [base, filters, sel]);

  const selectedColumns = columns.filter((c) => c.auto || colKeys.includes(c.key));
  const rowNos = useMemo(() => rowNumbers?.(rows, sel), [rowNumbers, rows, sel]);
  const cellOf = (c: ExportColumn<T>, r: T, i: number) => c.cell(r, i, sel, rowNos?.[i] ?? i + 1);
  const tones = useMemo(() => (rowTone ? rows.map((r) => rowTone(r, sel, rows)) : []), [rowTone, rows, sel]);
  // ไม่มีแถวไฮไลท์ = ใช้แถวสลับสีตามปกติ
  const rowTones = tones.some(Boolean) ? tones : undefined;
  const statList = useMemo(() => (stats ? stats(rows, sel) : []), [stats, rows, sel]);
  const chartTitles = useMemo(() => (charts ? charts(rows, sel).map((c) => c.title) : []), [charts, rows, sel]);

  const filterSummary = () => {
    const parts = scopes
      .map((sc) => `${sc.label}: ${sc.options.find((o) => o.value === sc.value)?.label || sc.value}`)
      .concat(
        filters.map((f) => {
          const values = sel[f.id] || [];
          const text = values.length
            ? optionsOf(f, sel).filter((o) => values.includes(o.value)).map((o) => o.label).join(', ')
            : f.allLabel || 'ทั้งหมด';
          return `${f.label}: ${text}`;
        })
      );
    if (searchActive) parts.push(`คำค้นหา: "${search!.text.trim()}"`);
    return notes ? [...parts, ...notes(rows, sel)] : parts;
  };

  const docFileName = () => {
    if (fileName) return fileName(rows, sel);
    const slug = [fileSlug, ...scopes.map((sc) => sc.value), ...filters.flatMap((f) => (sel[f.id]?.length === 1 ? [sel[f.id][0]] : []))]
      .join('_')
      .replace(/[^\p{L}\p{N}_-]+/gu, '-')
      .toLowerCase();
    return `${slug}_${new Date().toISOString().slice(0, 10)}`;
  };

  const buildDoc = () => {
    return {
      title,
      subtitle,
      filters: filterSummary(),
      columns: selectedColumns.map(({ label, width, align, wrap, numFmt }) => ({ label, width, align, wrap, numFmt })),
      rows: rows.map((r, i) => selectedColumns.map((c) => cellOf(c, r, i))),
      rowTones,
      stats: statList,
      tables: tables ? tables(rows, sel) : [],
      charts: charts && withCharts ? charts(rows, sel) : [],
      fileName: docFileName(),
      sheetName,
    };
  };

  const run = async (kind: 'excel' | 'pdf') => {
    if (rows.length === 0) return;
    setBusy(kind);
    setError('');
    setNotice('');
    try {
      if (kind === 'excel') await downloadExcel(buildDoc());
      else await printPdf(buildDoc());
    } catch (err) {
      console.error('Export failed', err);
      setError(kind === 'excel' ? 'สร้างไฟล์ Excel ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' : 'เปิดหน้าพิมพ์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      setBusy(null);
      return;
    }
    try {
      const msg = onExported ? await onExported(kind, rows, sel) : undefined;
      if (msg) setNotice(msg);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'ส่งออกแล้ว แต่ทำงานต่อไม่สำเร็จ');
    } finally {
      setBusy(null);
    }
  };

  if (!mounted) return null;

  const pick = (f: ExportFilter<T>, value: string | null) =>
    setSel((s) => {
      const cleared = Object.fromEntries((f.resets || []).map((id) => [id, [] as string[]]));
      if (value === null) return { ...s, ...cleared, [f.id]: [] };
      if (!f.multi) return { ...s, ...cleared, [f.id]: [value] };
      const cur = s[f.id] || [];
      const next = cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value];
      // เลือกครบทุกตัวเลือกเท่ากับทั้งหมด
      return { ...s, ...cleared, [f.id]: next.length === optionsOf(f, s).length ? [] : next };
    });

  const chipCls = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
      active
        ? 'bg-[#0026b3] border-[#0026b3] text-white shadow-sm'
        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300 hover:bg-slate-50'
    }`;
  const countBadge = (n: number, active: boolean) => (
    <span className={`min-w-5 px-1.5 py-px rounded-md text-[10px] font-black tabular-nums ${active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
      {n}
    </span>
  );

  const loading = sourceRows === null && !loadError;
  const hasSelection = Object.values(sel).some((v) => v.length > 0) || searchActive;
  const previewCols = selectedColumns.slice(0, 5);
  const disabledExport = rows.length === 0 || Boolean(busy) || loading;

  const rowBg = (idx: number) => {
    const tone = rowTones?.[idx];
    if (tone) return { style: { background: `#${TONE_HEX[tone][1]}` }, className: '' };
    return { style: undefined, className: !rowTones && idx % 2 ? 'bg-slate-50' : 'bg-white' };
  };

  const renderCell = (v: ExportCell) =>
    v.tone ? (
      <span className="px-1.5 py-0.5 rounded-full font-bold" style={{ color: `#${TONE_HEX[v.tone][0]}`, background: `#${TONE_HEX[v.tone][1]}` }}>
        {v.text}
      </span>
    ) : (
      v.text
    );

  const exportButtons = (
    <>
      <Btn variant="secondary" icon={FileText} onClick={() => run('pdf')} loading={busy === 'pdf'} disabled={disabledExport}>
        PDF
      </Btn>
      <Btn variant="success" icon={FileSpreadsheet} onClick={() => run('excel')} loading={busy === 'excel'} disabled={disabledExport}>
        Excel
      </Btn>
    </>
  );

  const statusLine = <div className={`text-xs font-semibold min-h-4 ${error ? 'text-rose-600' : 'text-emerald-700'}`}>{error || notice}</div>;

  // หน้าพรีวิว: ทุกแถวและทุกคอลัมน์ที่เลือก ตามลำดับที่จะอยู่ในไฟล์
  const previewModal = showPreview
    ? createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in"
          onMouseDown={(e) => e.target === e.currentTarget && !busy && setShowPreview(false)}
        >
          <div className="w-full max-w-6xl h-[92vh] flex flex-col bg-white rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-start justify-between gap-3 px-5 sm:px-6 py-4 bg-gradient-to-r from-[#0026b3] to-[#1d4ed8] text-white">
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-black">พรีวิว{title}</h3>
                <p className="text-xs text-blue-100 mt-0.5">
                  {rows.length.toLocaleString('th-TH')} {unit}
                  {filterSummary().length > 0 && ` · ${filterSummary().join(' · ')}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                disabled={Boolean(busy)}
                aria-label="ปิดพรีวิว"
                className="p-1.5 rounded-lg text-blue-100 hover:text-white hover:bg-white/15 cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-auto">
              {rows.length === 0 ? (
                <div className="px-3 py-16 text-center text-sm font-semibold text-slate-400">ไม่มีข้อมูลตามที่เลือก</div>
              ) : (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-[#0026b3] text-white">
                      {selectedColumns.map((c) => (
                        <th key={c.key} className="px-2.5 py-2 text-left font-bold whitespace-nowrap">{c.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, idx) => (
                      <tr key={rowKey(r, idx)} {...rowBg(idx)}>
                        {selectedColumns.map((c) => (
                          <td
                            key={c.key}
                            className={`px-2.5 py-1.5 align-top text-slate-700 ${c.wrap ? 'min-w-[180px]' : 'whitespace-nowrap'} ${
                              c.align === 'center' ? 'text-center' : c.align === 'right' ? 'text-right tabular-nums' : ''
                            }`}
                          >
                            {renderCell(cellOf(c, r, idx))}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-white">
              {statusLine}
              <div className="flex flex-wrap gap-2 justify-end">
                <Btn variant="ghost" onClick={() => setShowPreview(false)} disabled={Boolean(busy)}>กลับไปเลือก</Btn>
                {exportButtons}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )
    : null;

  const resetSelection = () => {
    setSel({});
    setUseSearch(false);
  };

  /** ตัวกรองหนึ่งตัว: ปุ่มตัวเลือก หรือดรอปดาวน์เมื่อตัวเลือกเยอะ */
  const isDropdown = (f: ExportFilter<T>) => f.display === 'dropdown' || (f.display !== 'chips' && optionsOf(f, sel).length > 6);
  const renderFilter = (f: ExportFilter<T>, className = '') => {
    const values = sel[f.id] || [];
    const opts = optionsOf(f, sel);
    const header = (
      <div className="text-xs font-bold text-slate-500 mb-1.5">
        {f.label}
        {f.multi && <span className="font-medium text-slate-400"> · เลือกได้หลายข้อ</span>}
      </div>
    );
    if (isDropdown(f)) {
      return (
        <div key={f.id} className={className}>
          {header}
          <FilterDropdown
            label={f.label}
            allLabel={f.allLabel || 'ทั้งหมด'}
            allCount={facets[f.id]?.__all ?? 0}
            options={opts.map((o) => ({ ...o, count: facets[f.id]?.[o.value] ?? 0 }))}
            values={values}
            multi={f.multi}
            onPick={(v) => pick(f, v)}
          />
        </div>
      );
    }
    return (
      <div key={f.id} className={className}>
        {header}
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={chipCls(values.length === 0)} onClick={() => pick(f, null)}>
            {f.allLabel || 'ทั้งหมด'} {countBadge(facets[f.id]?.__all ?? 0, values.length === 0)}
          </button>
          {opts.map((o) => {
            const active = values.includes(o.value);
            const n = facets[f.id]?.[o.value] ?? 0;
            return (
              <button
                key={o.value}
                type="button"
                title={o.label}
                className={`${chipCls(active)} max-w-full`}
                disabled={n === 0 && !active}
                onClick={() => pick(f, o.value)}
              >
                {active && f.multi && <Check className="w-3 h-3 shrink-0" />}
                <span className="truncate max-w-[240px]">{o.label}</span> {countBadge(n, active)}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const scopeBlocks = scopes.map((sc) => (
    <div key={sc.id}>
      <div className="text-xs font-bold text-slate-500 mb-1.5">{sc.label}</div>
      <div className="relative">
        <select
          value={sc.value}
          disabled={Boolean(busy)}
          onChange={(e) => sc.onChange(e.target.value)}
          aria-label={sc.label}
          className="w-full h-10 appearance-none pl-3.5 pr-9 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-800 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0026b3]/15 focus:border-[#0026b3] cursor-pointer"
        >
          {sc.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      </div>
    </div>
  ));

  const searchToggle = search?.text.trim() ? (
    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
      <input type="checkbox" checked={useSearch} onChange={(e) => setUseSearch(e.target.checked)} className="w-4 h-4 accent-[#0026b3]" />
      <Search className="w-3.5 h-3.5 text-slate-400" />
      เฉพาะผลการค้นหา “{search.text.trim()}”
    </label>
  ) : null;

  const chartsToggle = charts ? (
    <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3 cursor-pointer">
      <input type="checkbox" checked={withCharts} onChange={(e) => setWithCharts(e.target.checked)} className="mt-0.5 w-4 h-4 accent-[#0026b3]" />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <BarChart3 className="w-3.5 h-3.5 text-[#0026b3]" /> แนบกราฟสรุป
        </span>
        <span className="block text-[11px] text-slate-500 mt-0.5 leading-snug">{chartTitles.join(' · ')}</span>
      </span>
    </label>
  ) : null;

  /* ตัวเลือกเพิ่มเติม (ซ่อนไว้ก่อน) */
  const columnOptions = (
    <div className="rounded-xl border border-slate-200">
      <button
        type="button"
        onClick={() => setShowOptions((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-4 py-3 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
      >
        <span className="text-left">
          ปรับคอลัมน์{sorts.length > 1 ? 'และการเรียงลำดับ' : ''}
          <span className="font-medium text-slate-400"> · {selectedColumns.length} คอลัมน์</span>
        </span>
        <ChevronDown className={`w-4 h-4 transition ${showOptions ? 'rotate-180' : ''}`} />
      </button>
      {showOptions && (
        <div className="px-4 pb-4 space-y-4 border-t border-slate-100 pt-3">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold text-slate-500">คอลัมน์ในไฟล์</span>
              <div className="flex gap-2 text-[11px] font-bold">
                <button type="button" onClick={() => setColKeys(columns.map((c) => c.key))} className="text-slate-500 hover:text-[#0026b3] cursor-pointer">ทั้งหมด</button>
                <span className="text-slate-300">·</span>
                <button
                  type="button"
                  onClick={() => setColKeys(columns.filter((c) => c.locked || c.defaultOn !== false).map((c) => c.key))}
                  className="text-slate-500 hover:text-[#0026b3] cursor-pointer"
                >
                  ค่าเริ่มต้น
                </button>
              </div>
            </div>
            <div className={`grid grid-cols-2 gap-x-3 gap-y-1.5 ${inline ? '' : 'sm:grid-cols-3'}`}>
              {columns.filter((c) => !c.auto).map((c) => (
                <label key={c.key} className={`flex items-center gap-2 text-xs font-semibold ${c.locked ? 'text-slate-400' : 'text-slate-700 cursor-pointer'}`}>
                  <input
                    type="checkbox"
                    checked={colKeys.includes(c.key)}
                    disabled={c.locked}
                    onChange={() => setColKeys((k) => (k.includes(c.key) ? k.filter((x) => x !== c.key) : [...k, c.key]))}
                    className="w-3.5 h-3.5 accent-[#0026b3]"
                  />
                  <span className="truncate">{c.label}</span>
                </label>
              ))}
            </div>
          </div>
          {sorts.length > 1 && (
            <div>
              <div className="text-[11px] font-bold text-slate-500 mb-2">เรียงลำดับ</div>
              <div className="flex flex-wrap gap-1.5">
                {sorts.map((s) => (
                  <button key={s.id} type="button" className={chipCls(sortId === s.id)} onClick={() => setSortId(s.id)}>
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  const countCard = (
    <div className="rounded-xl bg-white border border-slate-200 p-4">
      <div className="text-[11px] font-bold text-slate-500">จำนวนที่จะส่งออก</div>
      <div className="mt-1 flex items-baseline gap-1.5">
        <span className="text-3xl font-black text-[#0026b3] tabular-nums">{rows.length.toLocaleString('th-TH')}</span>
        <span className="text-sm font-bold text-slate-500">
          {unit} จาก {(sourceRows || []).length.toLocaleString('th-TH')}
        </span>
      </div>
      {statList.length > 0 && (
        <div className="mt-3 grid grid-cols-2 gap-1.5 text-[11px] font-bold">
          {statList.map((s) => (
            <div key={s.label} className={`rounded-lg px-2.5 py-1.5 ${TONE_CLASS[s.tone || 'blue']}`}>
              <div className="text-sm font-black tabular-nums leading-tight">
                {typeof s.value === 'number' ? s.value.toLocaleString('th-TH') : s.value}
              </div>
              <div className="text-[10px] font-bold leading-snug opacity-90">{s.label}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const sampleCard = (
    <div className="rounded-xl bg-white border border-slate-200 overflow-hidden">
      <div className="px-3 py-2 text-[11px] font-bold text-slate-500 border-b border-slate-100">ตัวอย่าง {Math.min(5, rows.length)} แถวแรก</div>
      {rows.length === 0 ? (
        <div className="px-3 py-8 text-center text-xs font-semibold text-slate-400">ไม่มีข้อมูลตามที่เลือก</div>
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
              {rows.slice(0, 5).map((r, idx) => (
                <tr key={rowKey(r, idx)} {...rowBg(idx)}>
                  {previewCols.map((c) => (
                    <td key={c.key} className="px-2 py-1.5 whitespace-nowrap max-w-[150px] truncate text-slate-700">
                      {renderCell(cellOf(c, r, idx))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  const fileNameCard =
    fileName && rows.length > 0 ? (
      <div className="rounded-xl bg-white border border-slate-200 px-3 py-2.5">
        <div className="text-[11px] font-bold text-slate-500">ชื่อไฟล์</div>
        <div className="mt-0.5 text-xs font-semibold text-slate-800 break-all">{docFileName()}</div>
      </div>
    ) : null;

  const pdfHint = <p className="text-[11px] leading-relaxed text-slate-500">กด PDF แล้วเลือกปลายทางเป็น “บันทึกเป็น PDF” ในหน้าพิมพ์</p>;

  const loadingBlock = (
    <div className="flex-1 py-16 flex flex-col items-center gap-3 text-slate-500">
      <span className="w-8 h-8 rounded-full border-3 border-[#0026b3] border-t-transparent animate-spin" />
      <span className="text-sm font-bold">กำลังเตรียมข้อมูล...</span>
    </div>
  );
  const errorBlock = <div className="flex-1 py-16 text-center text-sm font-bold text-rose-600">{loadError}</div>;

  /* ─── แสดงในหน้า: ตัวกรองเป็นแถบด้านข้าง (ดรอปดาวน์ทั้งหมด ไม่ให้ยาว) ตัวอย่างข้อมูลอยู่ด้านบนของพื้นที่หลัก ─── */
  const grouped = new Set(groups.flatMap((g) => g.ids));
  const sections = [
    ...groups.map((g) => ({ ...g, list: g.ids.map((id) => filters.find((f) => f.id === id)).filter((f): f is ExportFilter<T> => Boolean(f)) })),
    { title: 'ตัวกรองอื่น', description: undefined as string | undefined, ids: [] as string[], list: filters.filter((f) => !grouped.has(f.id)) },
  ].filter((g) => g.list.length > 0);
  const PREVIEW_LIMIT = 200;
  const sideTitle = (no: number, text: string, hint?: string) => (
    <div className="flex items-start gap-2 mb-2.5">
      <span className="w-5 h-5 shrink-0 rounded-md bg-[#0026b3] text-white text-[10px] font-black flex items-center justify-center">{no}</span>
      <div className="min-w-0">
        <div className="text-xs font-extrabold text-slate-900 leading-5">{text}</div>
        {hint && <div className="text-[10px] text-slate-500 leading-snug">{hint}</div>}
      </div>
    </div>
  );
  const compactFilter = (f: ExportFilter<T>) => {
    const values = sel[f.id] || [];
    return (
      <div key={f.id}>
        <div className="text-[11px] font-bold text-slate-500 mb-1">{f.label}</div>
        <FilterDropdown
          label={f.label}
          allLabel={f.allLabel || 'ทั้งหมด'}
          allCount={facets[f.id]?.__all ?? 0}
          options={optionsOf(f, sel).map((o) => ({ ...o, count: facets[f.id]?.[o.value] ?? 0 }))}
          values={values}
          multi={f.multi}
          onPick={(v) => pick(f, v)}
        />
      </div>
    );
  };

  const inlineLayout = (
    <div className="grid lg:grid-cols-[300px_1fr] gap-5 items-start">
      {/* ตัวกรอง */}
      <aside className="bg-white border border-slate-200/90 rounded-2xl shadow-xs lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-100">
          <span className="text-sm font-black text-slate-800">ตัวกรอง</span>
          {hasSelection && (
            <button
              type="button"
              onClick={resetSelection}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-[#0026b3] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> ล้างตัวกรอง
            </button>
          )}
        </div>
        {loading || loadError ? null : (
          <div className="divide-y divide-slate-100">
            {scopeBlocks.length > 0 && <div className="p-4 space-y-3">{scopeBlocks}</div>}
            {sections.map((g, i) => (
              <div key={g.title} className="p-4">
                {sideTitle(i + 1, g.title, g.description)}
                <div className="space-y-2.5">{g.list.map(compactFilter)}</div>
              </div>
            ))}
            <div className="p-4 space-y-3">
              {sideTitle(sections.length + 1, 'ตัวเลือกไฟล์')}
              {searchToggle}
              {panel?.({ rows, sel, busy: Boolean(busy) })}
              {chartsToggle}
              {columnOptions}
            </div>
          </div>
        )}
      </aside>

      {/* ตัวอย่างข้อมูลและปุ่มส่งออก */}
      <div className="space-y-4 min-w-0">
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold text-slate-500">จำนวนที่จะส่งออก</div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-3xl font-black text-[#0026b3] tabular-nums">{rows.length.toLocaleString('th-TH')}</span>
                <span className="text-sm font-bold text-slate-500">
                  {unit} จาก {(sourceRows || []).length.toLocaleString('th-TH')}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Btn variant="ghost" icon={Eye} onClick={() => setShowPreview(true)} disabled={disabledExport}>
                เต็มจอ
              </Btn>
              {exportButtons}
            </div>
          </div>
          {statList.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {statList.map((s) => (
                <span key={s.label} className={`inline-flex items-baseline gap-1 rounded-lg px-2 py-1 text-[11px] font-bold ${TONE_CLASS[s.tone || 'blue']}`}>
                  <span className="font-black tabular-nums">{typeof s.value === 'number' ? s.value.toLocaleString('th-TH') : s.value}</span>
                  {s.label}
                </span>
              ))}
            </div>
          )}
          {fileName && rows.length > 0 && (
            <div className="text-[11px] text-slate-500 break-all">
              ชื่อไฟล์: <span className="font-semibold text-slate-700">{docFileName()}</span>
            </div>
          )}
          {statusLine}
        </div>

        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-100">
            <span className="text-xs font-black text-slate-800">ตัวอย่างข้อมูล</span>
            <span className="text-[11px] text-slate-500">
              {rows.length > PREVIEW_LIMIT ? `แสดง ${PREVIEW_LIMIT} แถวแรก · กดเต็มจอเพื่อดูทั้งหมด` : `${rows.length} แถว`}
            </span>
          </div>
          {loading ? (
            loadingBlock
          ) : loadError ? (
            errorBlock
          ) : rows.length === 0 ? (
            <div className="px-3 py-16 text-center text-sm font-semibold text-slate-400">ไม่มีข้อมูลตามที่เลือก</div>
          ) : (
            <div className="overflow-auto max-h-[560px]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-[#0026b3] text-white">
                    {selectedColumns.map((c) => (
                      <th key={c.key} className="px-2.5 py-2 text-left font-bold whitespace-nowrap">{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, PREVIEW_LIMIT).map((r, idx) => (
                    <tr key={rowKey(r, idx)} {...rowBg(idx)}>
                      {selectedColumns.map((c) => (
                        <td
                          key={c.key}
                          className={`px-2.5 py-1.5 align-top text-slate-700 ${c.wrap ? 'min-w-[180px]' : 'whitespace-nowrap'} ${
                            c.align === 'center' ? 'text-center' : c.align === 'right' ? 'text-right tabular-nums' : ''
                          }`}
                        >
                          {renderCell(cellOf(c, r, idx))}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {pdfHint}
        {after}
      </div>
    </div>
  );

  const card = (
    <div className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-white rounded-2xl shadow-2xl overflow-hidden">
      {/* หัว */}
      <div className="flex items-start justify-between gap-3 px-5 sm:px-6 py-4 bg-gradient-to-r from-[#0026b3] to-[#1d4ed8] text-white">
        <div className="min-w-0">
          <h3 className="text-base sm:text-lg font-black">ส่งออก{title}</h3>
          {subtitle && <p className="text-xs text-blue-100 mt-0.5 truncate">{subtitle}</p>}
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

      {loading ? (
        loadingBlock
      ) : loadError ? (
        errorBlock
      ) : (
        <div className="flex-1 overflow-y-auto grid md:grid-cols-[1fr_320px]">
          {/* เลือกข้อมูล */}
          <div className="p-5 sm:p-6 space-y-5 md:border-r border-slate-200">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-black text-slate-800">เลือกข้อมูลที่ต้องการ</h4>
              {hasSelection && (
                <button
                  type="button"
                  onClick={resetSelection}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-[#0026b3] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> เลือกทั้งหมด
                </button>
              )}
            </div>

            {scopeBlocks}

            {filters.length === 0 && scopes.length === 0 && !search?.text.trim() && (
              <p className="text-xs text-slate-500">ส่งออกข้อมูลทั้งหมดในหน้านี้</p>
            )}

            {filters.map((f) => renderFilter(f))}
            {searchToggle}
            {panel?.({ rows, sel, busy: Boolean(busy) })}
            {chartsToggle}
            {columnOptions}
          </div>

          {/* สรุปและตัวอย่าง */}
          <div className="p-5 sm:p-6 space-y-4 bg-slate-50/70">
            {countCard}
            {sampleCard}
            {fileNameCard}
            {pdfHint}
          </div>
        </div>
      )}

      {/* ปุ่มส่งออก */}
      <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2.5 px-5 sm:px-6 py-3.5 border-t border-slate-200 bg-white">
        {statusLine}
        <div className="flex flex-wrap gap-2 justify-end">
          <Btn variant="ghost" onClick={onClose} disabled={Boolean(busy)}>ยกเลิก</Btn>
          <Btn variant="secondary" icon={Eye} onClick={() => setShowPreview(true)} disabled={disabledExport}>
            พรีวิว
          </Btn>
          {exportButtons}
        </div>
      </div>
    </div>
  );

  const mainDialog = inline
    ? inlineLayout
    : createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in"
          onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
        >
          {card}
        </div>,
        document.body
      );

  // หน้าพรีวิวเรนเดอร์ทีหลังจึงอยู่ทับหน้าต่างส่งออก
  return (
    <>
      {mainDialog}
      {previewModal}
    </>
  );
}
