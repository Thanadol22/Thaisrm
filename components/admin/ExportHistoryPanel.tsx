'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, FileSpreadsheet, FileText, GitCompareArrows, History, ListChecks, Trash2 } from 'lucide-react';
import { AdminPageHeader, HeaderButton, HeaderStat, HeaderStats } from './AdminPageHeader';
import { Btn, ContextBar, EmptyState, FilterSelect, Panel, SearchInput, Segmented } from './ui';
import { AttendeeExportModal } from './AttendeeExportModal';
import { downloadExcel, printPdf, type ExportCell, type ExportTone } from '@/lib/export/tableExport';
import { programFormatOf } from '@/lib/services/attendanceFormatService';
import type { AttendeeItem, MeetingItem } from './types';
import {
  ALL_LIST_LABEL,
  FORMAT_TEXT,
  KIND_TEXT,
  MEMBER_TEXT,
  attendeeHasProgram,
  defaultMeetingOf,
  deletePrintBatch,
  exportFileName,
  fetchPrintBatches,
  listKeyFor,
  listKeyOf,
  listLabelFor,
  memberGroupOf,
  parseListKey,
  paymentGroupLabel,
  programIdsOf,
  programPartFor,
  paymentGroupOf,
  printDateText,
  printDateTimeText,
  programShortName,
  programsOf,
  type ExportProgram,
  type Format,
  type MemberGroup,
  type PrintBatchInfo,
  type PrintBatchMap,
} from './exportHistory';

/* ─── เมนูส่งออกรายชื่อ: ส่งออก เก็บประวัติแยกตามรายการ (ทุกโปรแกรม / Main / WS) และเทียบรายชื่อแต่ละรอบ ─── */

/** รายการที่นับรอบแยกกัน = โปรแกรม (เลือกได้หลายโปรแกรม) + ประเภทผู้เข้าร่วม + รูปแบบ */
interface ExportList {
  key: string;
  label: string;
  /** ว่าง = ทุกโปรแกรม */
  progs: ExportProgram[];
  member: 'all' | MemberGroup;
  format: 'all' | Format;
}

type CompareStatus = 'added' | 'kept' | 'removed';
/** รายชื่อที่ดู: ผู้ลงทะเบียนปัจจุบัน หรือรอบที่บันทึกไว้ */
type Target = 'current' | number;
/** เทียบกับ: ไม่เทียบ หรือรอบที่บันทึกไว้ */
type Base = 'none' | number;

interface CompareRow {
  id: string;
  name: string;
  code: string;
  workplace: string;
  status: CompareStatus;
  note: string;
  /** ไม่พบการลงทะเบียนในระบบแล้ว = ไม่ทราบ */
  memberGroup?: MemberGroup;
  format?: RowFormat;
}

/** เลือกหลายโปรแกรมแล้วลงทะเบียนต่างรูปแบบกัน = ผสม */
type RowFormat = Format | 'mixed';
const ROW_FORMAT_TEXT: Record<RowFormat, string> = { ...FORMAT_TEXT, mixed: 'ออนไลน์และออนไซต์' };

const STATUS_TEXT: Record<CompareStatus, string> = { added: 'รายชื่อใหม่', kept: 'รายชื่อเดิม', removed: 'ไม่อยู่ในรายชื่อแล้ว' };
const STATUS_TONE: Record<CompareStatus, ExportTone | undefined> = { added: 'green', kept: undefined, removed: 'red' };
const STATUS_ROW: Record<CompareStatus, string> = { added: 'bg-emerald-50', kept: 'bg-white', removed: 'bg-rose-50' };
const STATUS_PILL: Record<CompareStatus, string> = {
  added: 'bg-emerald-100 text-emerald-800',
  kept: 'bg-slate-100 text-slate-600',
  removed: 'bg-rose-100 text-rose-700',
};
const STATUS_ORDER: Record<CompareStatus, number> = { added: 0, kept: 1, removed: 2 };

const thaiCollator = new Intl.Collator('th', { sensitivity: 'base', numeric: true });

/** ตัวเลือกแบบรายการแนวตั้ง เลือกได้หลายข้อ (ไม่เลือก หรือเลือกครบทุกข้อ = ทั้งหมด) พร้อมจำนวนคน */
function CheckList<T extends string>({
  label,
  allLabel,
  allCount,
  values,
  onChange,
  options,
}: {
  label: string;
  allLabel: string;
  allCount: number;
  values: T[];
  onChange: (v: T[]) => void;
  options: { id: T; label: string; count: number }[];
}) {
  const toggle = (id: T) => {
    const next = values.includes(id) ? values.filter((v) => v !== id) : [...values, id];
    onChange(next.length === options.length ? [] : next);
  };
  const row = (key: string, text: string, count: number, active: boolean, onClick: () => void, round: boolean) => (
    <button
      key={key}
      type="button"
      role="checkbox"
      aria-checked={active}
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-sm font-bold transition cursor-pointer ${
        active ? 'bg-blue-50 text-[#0026b3]' : 'bg-white text-slate-700 hover:bg-slate-50'
      }`}
    >
      <span
        className={`w-4 h-4 shrink-0 border flex items-center justify-center ${round ? 'rounded-full' : 'rounded'} ${
          active ? 'bg-[#0026b3] border-[#0026b3] text-white' : 'border-slate-300 bg-white'
        }`}
      >
        {active && <Check className="w-3 h-3" />}
      </span>
      <span className="flex-1 min-w-0 truncate" title={text}>
        {text}
      </span>
      <span
        className={`min-w-6 px-1.5 py-px rounded-md text-[11px] font-black tabular-nums text-center ${
          active ? 'bg-[#0026b3] text-white' : 'bg-slate-100 text-slate-600'
        }`}
      >
        {count}
      </span>
    </button>
  );
  return (
    <div role="group" aria-label={label}>
      <div className="text-xs font-bold text-slate-500 mb-1.5">
        {label}
        <span className="font-medium text-slate-400"> · เลือกได้หลายข้อ</span>
      </div>
      <div className="rounded-xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
        {row('__all', allLabel, allCount, values.length === 0, () => onChange([]), true)}
        {options.map((o) => row(o.id, o.label, o.count, values.includes(o.id), () => toggle(o.id), false))}
      </div>
    </div>
  );
}

export interface ExportHistoryPanelProps {
  attendees: AttendeeItem[];
  meetings: MeetingItem[];
}

export function ExportHistoryPanel({ attendees, meetings }: ExportHistoryPanelProps) {
  const [batches, setBatches] = useState<PrintBatchMap | null>(null);
  const [loadError, setLoadError] = useState('');
  const [pickedMeetingId, setPickedMeetingId] = useState('');
  // โปรแกรม ประเภทผู้เข้าร่วม และรูปแบบที่เลือกส่งออก (รวมกันเป็นรายการ นับรอบแยกกัน) — ว่าง = ทั้งหมด
  const [programSel, setProgramSel] = useState<string[]>([]);
  const [memberSel, setMemberSel] = useState<MemberGroup[]>([]);
  const [formatSel, setFormatSel] = useState<Format[]>([]);
  // ค่าที่เลือกในส่วนเทียบรายชื่อ (ผูกกับรายการ เปลี่ยนรายการแล้วกลับไปค่าเริ่มต้น)
  const [compareSel, setCompareSel] = useState<{ listKey: string; target: Target; base: Base } | null>(null);
  const [view, setView] = useState<'all' | CompareStatus>('all');
  const [search, setSearch] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [deleting, setDeleting] = useState('');
  const [busy, setBusy] = useState<'excel' | 'pdf' | null>(null);
  const [error, setError] = useState('');

  const load = () =>
    fetchPrintBatches()
      .then((b) => {
        setBatches(b);
        setLoadError('');
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'โหลดประวัติการส่งออกไม่สำเร็จ'));

  useEffect(() => {
    let active = true;
    fetchPrintBatches()
      .then((b) => active && setBatches(b))
      .catch((err) => active && setLoadError(err instanceof Error ? err.message : 'โหลดประวัติการส่งออกไม่สำเร็จ'));
    return () => {
      active = false;
    };
  }, []);

  const meeting = meetings.find((m) => m.id === pickedMeetingId) || defaultMeetingOf(meetings);
  const meetingId = meeting?.id || '';
  const meetingBatches = useMemo(() => (batches && meetingId ? batches[meetingId] || [] : []), [batches, meetingId]);

  const meetingPrograms = useMemo(() => programsOf(meeting), [meeting]);
  const listFor = (programIds: string[], members: MemberGroup[], formats: Format[]): ExportList => {
    const progs = meetingPrograms.filter((p) => programIds.includes(p.id));
    const member: 'all' | MemberGroup = members.length === 1 ? members[0] : 'all';
    const format: 'all' | Format = formats.length === 1 ? formats[0] : 'all';
    const parts = { program: programPartFor(progs.map((p) => p.id)), member, format };
    const programLabel = progs.length ? progs.map((p) => p.name).join(' + ') : ALL_LIST_LABEL;
    return { key: listKeyFor(parts), label: listLabelFor(programLabel, parts), progs, member, format };
  };
  const list = listFor(programSel, memberSel, formatSel);

  const meetingAttendees = useMemo(
    () => (meeting ? attendees.filter((a) => a.meetingId === meeting.id || a.meetingTitle === meeting.titleTh) : []),
    [attendees, meeting]
  );
  /** รูปแบบการเข้าร่วมเป็นของการประชุมหลัก — โปรแกรมที่เปิดรูปแบบเดียวใช้รูปแบบของโปรแกรมนั้น */
  const formatOf = (a: AttendeeItem, prog?: ExportProgram): Format => {
    const base: Format = a.attendanceType === 'online' ? 'online' : 'onsite';
    return prog ? programFormatOf(prog, base) : base;
  };
  /** รูปแบบของผู้ลงทะเบียนในโปรแกรมที่เลือก (ลงหลายโปรแกรมต่างรูปแบบกัน = ผสม) */
  const rowFormatOf = (a: AttendeeItem, progs: ExportProgram[]): RowFormat => {
    const formats = new Set(progs.filter((p) => attendeeHasProgram(a, p)).map((p) => formatOf(a, p)));
    if (formats.size > 1) return 'mixed';
    return formats.size === 1 ? [...formats][0] : formatOf(a);
  };
  /** ผู้ลงทะเบียนปัจจุบันของรายการ (ไม่นับที่ไม่ผ่านการตรวจสอบ) */
  const currentOf = (l: ExportList) =>
    meetingAttendees.filter(
      (a) =>
        paymentGroupOf(a) !== 'rejected' &&
        (l.progs.length === 0 || l.progs.some((p) => attendeeHasProgram(a, p))) &&
        (l.member === 'all' || memberGroupOf(a) === l.member) &&
        (l.format === 'all' ||
          (l.progs.length
            ? l.progs.some((p) => attendeeHasProgram(a, p) && formatOf(a, p) === l.format)
            : formatOf(a) === l.format))
    );
  const roundsOf = (key: string) => meetingBatches.filter((b) => listKeyOf(b) === key).sort((x, y) => x.no - y.no);

  const rounds = roundsOf(list.key);
  const current = currentOf(list);
  const byId = useMemo(() => new Map(attendees.map((a) => [a.id, a])), [attendees]);

  // ค่าเริ่มต้นของการเทียบ: รอบล่าสุดเทียบกับรอบก่อนหน้า (ยังไม่มีรอบ = ผู้ลงทะเบียนปัจจุบัน)
  const latest = rounds[rounds.length - 1];
  const sel =
    compareSel && compareSel.listKey === list.key
      ? compareSel
      : { listKey: list.key, target: (latest ? latest.no : 'current') as Target, base: (rounds.length > 1 ? rounds[rounds.length - 2].no : 'none') as Base };
  const targetRound = sel.target === 'current' ? undefined : rounds.find((b) => b.no === sel.target);
  const baseRound = sel.base === 'none' ? undefined : rounds.find((b) => b.no === sel.base && b !== targetRound);
  const setSel = (patch: Partial<{ target: Target; base: Base }>) => setCompareSel({ ...sel, ...patch });

  const compareRows = ((): CompareRow[] => {
    const snapshot = new Map<string, { name: string; code: string }>();
    [targetRound, baseRound].forEach((b) => b?.people?.forEach((p) => snapshot.set(p.id, p)));
    const targetIds = targetRound ? targetRound.attendanceIds : current.map((a) => a.id);
    const targetSet = new Set(targetIds);
    const baseSet = baseRound ? new Set(baseRound.attendanceIds) : null;
    const make = (id: string, status: CompareStatus): CompareRow => {
      const a = byId.get(id);
      const snap = snapshot.get(id);
      let note = a ? paymentGroupLabel(paymentGroupOf(a)) : 'ไม่พบการลงทะเบียนในระบบแล้ว';
      if (a && list.progs.length && !list.progs.some((p) => attendeeHasProgram(a, p))) note = 'ไม่ได้ลงทะเบียนโปรแกรมนี้แล้ว';
      return {
        id,
        name: a?.nameTh || snap?.name || '-',
        code: a?.code || snap?.code || '-',
        workplace: a?.workplace || '',
        status,
        note,
        memberGroup: a ? memberGroupOf(a) : undefined,
        format: a ? rowFormatOf(a, list.progs) : undefined,
      };
    };
    const rows = [
      ...targetIds.map((id) => make(id, !baseSet || baseSet.has(id) ? 'kept' : 'added')),
      ...(baseRound ? baseRound.attendanceIds.filter((id) => !targetSet.has(id)).map((id) => make(id, 'removed')) : []),
    ];
    return rows.sort((x, y) => STATUS_ORDER[x.status] - STATUS_ORDER[y.status] || thaiCollator.compare(x.name.trim(), y.name.trim()));
  })();

  const counts = { added: 0, kept: 0, removed: 0 };
  compareRows.forEach((r) => counts[r.status]++);
  const q = search.trim().toLowerCase();
  const shownRows = compareRows.filter(
    (r) => (view === 'all' || r.status === view) && (!q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q))
  );
  // จำนวนผู้ลงทะเบียนปัจจุบันของแต่ละตัวเลือก (ตามตัวเลือกของหัวข้ออื่นที่เลือกอยู่)
  const programCount = (ids: string[]) => currentOf(listFor(ids, memberSel, formatSel)).length;
  const memberCount = (v: MemberGroup[]) => currentOf(listFor(programSel, v, formatSel)).length;
  const formatCount = (v: Format[]) => currentOf(listFor(programSel, memberSel, v)).length;
  const exportedInList = new Set(rounds.flatMap((b) => b.attendanceIds));
  const pendingCount = rounds.length ? current.filter((a) => !exportedInList.has(a.id)).length : 0;

  /** รายการที่เคยส่งออกในรอบการประชุมนี้ (กดเพื่อเลือกตัวเลือกของรายการนั้น) */
  const savedLists = [...new Set(meetingBatches.map(listKeyOf))].map((key) => {
    const r = roundsOf(key);
    return { key, label: r[r.length - 1]?.listLabel || key, count: r.length, last: r[r.length - 1] };
  });
  const pickList = (key: string) => {
    const parts = parseListKey(key);
    setProgramSel(programIdsOf(parts.program).filter((id) => meetingPrograms.some((p) => p.id === id)));
    setMemberSel(parts.member === 'all' ? [] : [parts.member]);
    setFormatSel(parts.format === 'all' ? [] : [parts.format]);
    setView('all');
  };

  const targetLabel = targetRound ? `${list.label} รอบที่ ${targetRound.no}` : `${list.label} ผู้ลงทะเบียนปัจจุบัน`;

  /** ชื่อไฟล์: รอบการประชุม_รายการ (โปรแกรม · ประเภท · รูปแบบ)_รอบที่ดู_รอบที่เทียบ_วันที่ */
  const compareFileName = exportFileName([
    'รายชื่อผู้เข้าร่วม',
    meetingId,
    // โปรแกรมใช้ชื่อย่อ (Main, WS1) ไม่ให้ชื่อไฟล์ยาว
    list.progs.length ? list.progs.map((p) => programShortName(meetingPrograms, p)).join('+') : ALL_LIST_LABEL,
    list.member !== 'all' && MEMBER_TEXT[list.member],
    list.format !== 'all' && FORMAT_TEXT[list.format],
    targetRound ? `รอบที่${targetRound.no}` : 'ผู้ลงทะเบียนปัจจุบัน',
    baseRound && `เทียบรอบที่${baseRound.no}`,
  ]);

  const download = async (kind: 'excel' | 'pdf') => {
    if (compareRows.length === 0) return;
    setBusy(kind);
    setError('');
    try {
      const cols = [
        { label: 'ลำดับ', width: 7, align: 'center' as const },
        { label: 'รหัสสมาชิก', width: 13 },
        { label: 'ชื่อ-นามสกุล', width: 30 },
        { label: 'สถานที่ทำงาน', width: 32, wrap: true },
        { label: 'ประเภทผู้เข้าร่วม', width: 15, align: 'center' as const },
        { label: 'รูปแบบการเข้าร่วม', width: 15, align: 'center' as const },
        ...(baseRound ? [{ label: `เทียบรอบที่ ${baseRound.no}`, width: 20, align: 'center' as const }] : []),
        { label: 'สถานะปัจจุบัน', width: 24 },
      ];
      const doc = {
        title: 'รายชื่อผู้เข้าร่วมประชุม',
        subtitle: meeting?.titleTh,
        filters: [
          `รายการ: ${targetLabel}`,
          ...(targetRound ? [`ส่งออกเมื่อ ${printDateTimeText(targetRound.printedAt)} โดย ${targetRound.printedBy}`] : []),
          ...(baseRound
            ? [`เทียบกับรอบที่ ${baseRound.no} (${printDateText(baseRound.printedAt)}): ไฮไลท์สีเขียว = รายชื่อใหม่ ${counts.added} คน · สีแดง = ไม่อยู่ในรายชื่อแล้ว ${counts.removed} คน`]
            : []),
        ],
        columns: cols,
        rows: compareRows.map((r, i): ExportCell[] => [
          { text: String(i + 1), num: i + 1 },
          { text: r.code },
          { text: r.name },
          { text: r.workplace || '-' },
          { text: r.memberGroup ? MEMBER_TEXT[r.memberGroup] : '-' },
          { text: r.format ? ROW_FORMAT_TEXT[r.format] : '-' },
          ...(baseRound ? [{ text: STATUS_TEXT[r.status], tone: STATUS_TONE[r.status] || ('slate' as const) }] : []),
          { text: r.note },
        ]),
        rowTones: baseRound ? compareRows.map((r) => STATUS_TONE[r.status]) : undefined,
        stats: baseRound
          ? [
              { label: 'รายชื่อใหม่', value: counts.added, tone: 'green' as const },
              { label: 'รายชื่อเดิม', value: counts.kept, tone: 'slate' as const },
              { label: 'ไม่อยู่ในรายชื่อแล้ว', value: counts.removed, tone: 'red' as const },
            ]
          : [],
        tables: [],
        fileName: compareFileName,
        sheetName: 'รายชื่อ',
      };
      if (kind === 'excel') await downloadExcel(doc);
      else await printPdf(doc);
    } catch (err) {
      console.error('Export compare failed', err);
      setError(kind === 'excel' ? 'สร้างไฟล์ Excel ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' : 'เปิดหน้าพิมพ์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setBusy(null);
    }
  };

  const removeRound = async (b: PrintBatchInfo) => {
    if (!meetingId) return;
    if (!window.confirm(`ลบประวัติ${list.label} รอบที่ ${b.no} (${b.attendanceIds.length} คน)?\nไฟล์ที่ส่งออกไปแล้วไม่ได้รับผลกระทบ`)) return;
    setDeleting(String(b.no));
    setError('');
    try {
      setBatches(await deletePrintBatch(meetingId, list.key, b.no));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ลบรอบไม่สำเร็จ');
    } finally {
      setDeleting('');
    }
  };

  /** จำนวนที่เพิ่ม/หายไปเทียบกับรอบก่อนหน้า */
  const diffWithPrev = (b: PrintBatchInfo, i: number) => {
    const prev = rounds[i - 1];
    if (!prev) return null;
    const prevSet = new Set(prev.attendanceIds);
    const curSet = new Set(b.attendanceIds);
    return {
      added: b.attendanceIds.filter((id) => !prevSet.has(id)).length,
      removed: prev.attendanceIds.filter((id) => !curSet.has(id)).length,
    };
  };

  const lastExport = meetingBatches.reduce<PrintBatchInfo | undefined>((m, b) => (!m || b.printedAt > m.printedAt ? b : m), undefined);
  const listsWithRounds = new Set(meetingBatches.map(listKeyOf)).size;
  const roundSelectCls =
    'w-full h-10 appearance-none pl-3.5 pr-9 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-bold text-slate-700 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#0026b3]/20 focus:border-[#0026b3] cursor-pointer';

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <AdminPageHeader
        tab="export-history"
        description="ส่งออกรายชื่อผู้เข้าร่วมเป็น Excel หรือ PDF ระบบเก็บประวัติแยกตามรายการ และเทียบรายชื่อใหม่กับรายชื่อเดิมของแต่ละรอบ"
        actions={
          <HeaderButton variant="primary" icon={FileSpreadsheet} onClick={() => setExportOpen(true)} disabled={!meeting}>
            ส่งออกรายชื่อ
          </HeaderButton>
        }
      >
        <HeaderStats>
          <HeaderStat label="รายการที่เคยส่งออก" value={listsWithRounds} hint="รายการ" />
          <HeaderStat label="รอบที่บันทึกไว้" value={meetingBatches.length} hint="รอบ" />
          <HeaderStat label="ส่งออกล่าสุด" value={lastExport ? printDateText(lastExport.printedAt) : '-'} hint={lastExport?.listLabel} />
          <HeaderStat label="ผู้ลงทะเบียนรอบนี้" value={meetingAttendees.length} hint="คน" />
        </HeaderStats>
      </AdminPageHeader>

      {exportOpen && meeting && (
        <AttendeeExportModal
          onClose={() => {
            setExportOpen(false);
            load();
          }}
          attendees={attendees}
          meetings={meetings}
          initialMeetingId={meeting.id}
          initialFilters={{
            payment: [],
            format: list.format,
            program: 'all',
            programs: list.progs.map((p) => p.id),
            checkIn: 'all',
            memberGroup: list.member,
          }}
          search=""
          matchesSearch={() => true}
          hasProgram={attendeeHasProgram}
          paymentGroup={paymentGroupOf}
          paymentLabel={paymentGroupLabel}
          onHistoryChange={setBatches}
        />
      )}

      <ContextBar icon={CalendarDays} label={meeting ? meeting.titleTh : 'ยังไม่มีรอบการประชุม'} description="เลือกรอบการประชุมที่ต้องการดูประวัติการส่งออก">
        <FilterSelect
          value={meetingId}
          onChange={(v) => {
            setPickedMeetingId(v);
            setProgramSel([]);
            setView('all');
          }}
          options={meetings.map((m) => ({ value: m.id, label: m.titleTh }))}
          icon={CalendarDays}
          label="รอบการประชุม"
        />
      </ContextBar>

      {loadError ? (
        <Panel>
          <EmptyState icon={History} title={loadError} action={<Btn onClick={load}>ลองใหม่</Btn>} />
        </Panel>
      ) : !batches ? (
        <Panel>
          <div className="py-12 flex flex-col items-center gap-3 text-slate-500">
            <span className="w-8 h-8 rounded-full border-3 border-[#0026b3] border-t-transparent animate-spin" />
            <span className="text-sm font-bold">กำลังโหลดประวัติการส่งออก...</span>
          </div>
        </Panel>
      ) : !meeting ? (
        <Panel>
          <EmptyState icon={CalendarDays} title="ยังไม่มีรอบการประชุม" />
        </Panel>
      ) : (
        <div className="grid lg:grid-cols-[280px_1fr] gap-5 items-start">
          {/* รายการ */}
          <Panel title="เลือกรายการที่ส่งออก" icon={ListChecks}>
            <div className="space-y-4">
              <CheckList
                label="1. โปรแกรม"
                allLabel={ALL_LIST_LABEL}
                allCount={programCount([])}
                values={programSel}
                onChange={(v) => {
                  setProgramSel(v);
                  setView('all');
                }}
                options={meetingPrograms.map((p) => ({ id: p.id, label: p.name, count: programCount([p.id]) }))}
              />
              <CheckList
                label="2. ประเภทผู้เข้าร่วม"
                allLabel="ทั้งหมด"
                allCount={memberCount([])}
                values={memberSel}
                onChange={(v) => {
                  setMemberSel(v);
                  setView('all');
                }}
                options={[
                  { id: 'member', label: MEMBER_TEXT.member, count: memberCount(['member']) },
                  { id: 'non_member', label: MEMBER_TEXT.non_member, count: memberCount(['non_member']) },
                ]}
              />
              <CheckList
                label="3. รูปแบบการเข้าร่วม"
                allLabel="ทั้งหมด"
                allCount={formatCount([])}
                values={formatSel}
                onChange={(v) => {
                  setFormatSel(v);
                  setView('all');
                }}
                options={[
                  { id: 'onsite', label: FORMAT_TEXT.onsite, count: formatCount(['onsite']) },
                  { id: 'online', label: FORMAT_TEXT.online, count: formatCount(['online']) },
                ]}
              />

              {savedLists.length > 0 && (
                <div>
                  <div className="text-xs font-bold text-slate-500 mb-1.5">รายการที่เคยส่งออก</div>
                  <div className="space-y-1">
                    {savedLists.map((l) => {
                      const active = l.key === list.key;
                      return (
                        <button
                          key={l.key}
                          type="button"
                          onClick={() => pickList(l.key)}
                          className={`w-full text-left px-3 py-2 rounded-lg border transition cursor-pointer ${
                            active ? 'border-[#0026b3] bg-blue-50/70' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <div className={`text-xs font-extrabold truncate ${active ? 'text-[#0026b3]' : 'text-slate-800'}`} title={l.label}>
                            {l.label}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {l.count} รอบ{l.last ? ` · ล่าสุด ${printDateText(l.last.printedAt)}` : ''}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </Panel>

          <div className="space-y-5 min-w-0">
            {/* รอบที่บันทึกไว้ */}
            <Panel
              title={`รอบที่ส่งออก · ${list.label}`}
              description={`ผู้ลงทะเบียนปัจจุบัน ${current.length} คน${pendingCount ? ` · ยังไม่เคยส่งออก ${pendingCount} คน` : ''} · ไม่นับสถานะ${paymentGroupLabel('rejected')}`}
              icon={History}
              padded={false}
              actions={
                <Btn variant="primary" icon={FileSpreadsheet} onClick={() => setExportOpen(true)}>
                  ส่งออกรอบที่ {rounds.reduce((m, b) => Math.max(m, b.no), 0) + 1}
                </Btn>
              }
            >
              {rounds.length === 0 ? (
                <EmptyState
                  icon={History}
                  title="ยังไม่เคยส่งออกรายการนี้"
                  description="กดส่งออกรายชื่อ แล้วกด Excel หรือ PDF ระบบจะบันทึกเป็นรอบที่ 1 ให้อัตโนมัติ"
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-slate-50 text-slate-500 text-[11px] font-bold">
                        <th className="px-4 py-2.5 text-left">รอบ</th>
                        <th className="px-3 py-2.5 text-left">วันเวลา</th>
                        <th className="px-3 py-2.5 text-left">ผู้ส่งออก</th>
                        <th className="px-3 py-2.5 text-center">ไฟล์</th>
                        <th className="px-3 py-2.5 text-right">จำนวน</th>
                        <th className="px-3 py-2.5 text-center">เทียบรอบก่อน</th>
                        <th className="px-4 py-2.5" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {[...rounds].reverse().map((b) => {
                        const d = diffWithPrev(b, rounds.indexOf(b));
                        const viewing = targetRound === b;
                        return (
                          <tr key={b.no} className={viewing ? 'bg-blue-50/50' : ''}>
                            <td className="px-4 py-2.5 font-black text-slate-800 whitespace-nowrap">รอบที่ {b.no}</td>
                            <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{printDateTimeText(b.printedAt)}</td>
                            <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">{b.printedBy}</td>
                            <td className="px-3 py-2.5 text-center text-slate-500">{(b.kind && KIND_TEXT[b.kind]) || '-'}</td>
                            <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-800">{b.attendanceIds.length}</td>
                            <td className="px-3 py-2.5 text-center whitespace-nowrap text-[11px] font-bold">
                              {d ? (
                                <>
                                  <span className="text-emerald-700">+{d.added}</span>
                                  <span className="text-slate-300"> / </span>
                                  <span className="text-rose-600">−{d.removed}</span>
                                </>
                              ) : (
                                <span className="text-slate-400">รอบแรก</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center justify-end gap-1">
                                <Btn
                                  size="sm"
                                  variant={viewing ? 'soft' : 'ghost'}
                                  icon={GitCompareArrows}
                                  onClick={() => {
                                    const prev = rounds[rounds.indexOf(b) - 1];
                                    setSel({ target: b.no, base: prev ? prev.no : 'none' });
                                    setView('all');
                                  }}
                                >
                                  ดูรายชื่อ
                                </Btn>
                                <button
                                  type="button"
                                  onClick={() => removeRound(b)}
                                  disabled={Boolean(deleting)}
                                  aria-label={`ลบรอบที่ ${b.no}`}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-40"
                                >
                                  {deleting === String(b.no) ? (
                                    <span className="block w-4 h-4 rounded-full border-2 border-rose-500 border-t-transparent animate-spin" />
                                  ) : (
                                    <Trash2 className="w-4 h-4" />
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            {/* เทียบรายชื่อ */}
            <Panel
              title="เทียบรายชื่อ"
              description="แถวสีเขียวคือรายชื่อใหม่ แถวสีแดงคือรายชื่อที่มีในรอบที่เทียบแต่ไม่อยู่ในรายชื่อนี้แล้ว"
              icon={GitCompareArrows}
              padded={false}
              actions={
                <>
                  <Btn icon={FileText} onClick={() => download('pdf')} loading={busy === 'pdf'} disabled={Boolean(busy) || compareRows.length === 0}>
                    PDF
                  </Btn>
                  <Btn variant="success" icon={FileSpreadsheet} onClick={() => download('excel')} loading={busy === 'excel'} disabled={Boolean(busy) || compareRows.length === 0}>
                    Excel
                  </Btn>
                </>
              }
            >
              <div className="p-4 sm:p-5 space-y-4 border-b border-slate-100">
                <div className="grid sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="block text-xs font-bold text-slate-500 mb-1.5">รายชื่อ</span>
                    <select
                      value={String(targetRound ? targetRound.no : 'current')}
                      onChange={(e) => {
                        const v = e.target.value === 'current' ? 'current' : Number(e.target.value);
                        const prev = typeof v === 'number' ? rounds[rounds.findIndex((b) => b.no === v) - 1] : latest;
                        setSel({ target: v, base: prev ? prev.no : 'none' });
                      }}
                      className={roundSelectCls}
                    >
                      <option value="current">ผู้ลงทะเบียนปัจจุบัน · {current.length} คน</option>
                      {[...rounds].reverse().map((b) => (
                        <option key={b.no} value={b.no}>
                          รอบที่ {b.no} · {printDateText(b.printedAt)} · {b.attendanceIds.length} คน
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="block text-xs font-bold text-slate-500 mb-1.5">เทียบกับ</span>
                    <select
                      value={String(baseRound ? baseRound.no : 'none')}
                      onChange={(e) => setSel({ base: e.target.value === 'none' ? 'none' : Number(e.target.value) })}
                      className={roundSelectCls}
                    >
                      <option value="none">ไม่เทียบ</option>
                      {[...rounds]
                        .reverse()
                        .filter((b) => b !== targetRound)
                        .map((b) => (
                          <option key={b.no} value={b.no}>
                            รอบที่ {b.no} · {printDateText(b.printedAt)} · {b.attendanceIds.length} คน
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  {baseRound ? (
                    <Segmented
                      value={view}
                      onChange={setView}
                      options={[
                        { id: 'all', label: 'ทั้งหมด', count: compareRows.length },
                        { id: 'added', label: 'รายชื่อใหม่', count: counts.added },
                        { id: 'kept', label: 'รายชื่อเดิม', count: counts.kept },
                        { id: 'removed', label: 'ไม่อยู่แล้ว', count: counts.removed },
                      ]}
                    />
                  ) : (
                    <span className="text-xs font-bold text-slate-500">{compareRows.length} คน</span>
                  )}
                  <SearchInput value={search} onChange={setSearch} placeholder="ค้นหาชื่อหรือรหัสสมาชิก" className="sm:ml-auto sm:w-64" />
                </div>
                <p className="text-[11px] text-slate-500 break-all">
                  ชื่อไฟล์: <span className="font-semibold text-slate-700">{compareFileName}</span>
                </p>
                {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
              </div>

              {shownRows.length === 0 ? (
                <EmptyState icon={ListChecks} title="ไม่มีรายชื่อตามที่เลือก" />
              ) : (
                <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-[#0026b3] text-white text-[11px] font-bold">
                        <th className="px-3 py-2.5 text-center w-12">ลำดับ</th>
                        <th className="px-3 py-2.5 text-left">รหัสสมาชิก</th>
                        <th className="px-3 py-2.5 text-left">ชื่อ-นามสกุล</th>
                        <th className="px-3 py-2.5 text-left">สถานที่ทำงาน</th>
                        <th className="px-3 py-2.5 text-center">ประเภท</th>
                        <th className="px-3 py-2.5 text-center">รูปแบบ</th>
                        {baseRound && <th className="px-3 py-2.5 text-center">เทียบรอบที่ {baseRound.no}</th>}
                        <th className="px-3 py-2.5 text-left">สถานะปัจจุบัน</th>
                      </tr>
                    </thead>
                    <tbody>
                      {shownRows.map((r, i) => (
                        <tr key={`${r.status}-${r.id}`} className={`border-b border-slate-100 ${baseRound ? STATUS_ROW[r.status] : ''}`}>
                          <td className="px-3 py-2 text-center text-slate-500 tabular-nums">{i + 1}</td>
                          <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{r.code}</td>
                          <td className="px-3 py-2 font-bold text-slate-800 whitespace-nowrap">{r.name}</td>
                          <td className="px-3 py-2 text-slate-600 min-w-[180px]">{r.workplace || '-'}</td>
                          <td className="px-3 py-2 text-center text-slate-600 whitespace-nowrap">{r.memberGroup ? MEMBER_TEXT[r.memberGroup] : '-'}</td>
                          <td className="px-3 py-2 text-center whitespace-nowrap">
                            {r.format ? (
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${r.format === 'online' ? 'bg-violet-50 text-violet-700' : r.format === 'mixed' ? 'bg-teal-50 text-teal-700' : 'bg-blue-50 text-[#0026b3]'}`}>
                                {ROW_FORMAT_TEXT[r.format]}
                              </span>
                            ) : (
                              '-'
                            )}
                          </td>
                          {baseRound && (
                            <td className="px-3 py-2 text-center">
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap ${STATUS_PILL[r.status]}`}>
                                {STATUS_TEXT[r.status]}
                              </span>
                            </td>
                          )}
                          <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{r.note}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
