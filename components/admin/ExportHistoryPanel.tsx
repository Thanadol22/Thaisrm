'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, FileSpreadsheet, FileText, GitCompareArrows, History, ListChecks, Trash2 } from 'lucide-react';
import { AdminPageHeader, HeaderButton, HeaderStat, HeaderStats } from './AdminPageHeader';
import { Btn, ContextBar, EmptyState, FilterSelect, Panel, SearchInput, Segmented } from './ui';
import { AttendeeExportModal } from './AttendeeExportModal';
import { downloadExcel, printPdf, type ExportCell, type ExportTone } from '@/lib/export/tableExport';
import { programFormatOf } from '@/lib/services/attendanceFormatService';
import type { AttendeeItem, MeetingItem } from './types';
import {
  ALL_LIST,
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

/** โปรแกรมที่เลือกส่งออก (ทุกโปรแกรม / Main / WS) */
interface ProgramItem {
  key: string;
  label: string;
  prog?: ExportProgram;
}

/** รายการที่นับรอบแยกกัน = โปรแกรม + ประเภทผู้เข้าร่วม + รูปแบบ */
interface ExportList extends ProgramItem {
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
  format?: Format;
}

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

/** ตัวเลือกแบบรายการแนวตั้ง (เลือกได้ค่าเดียว) พร้อมจำนวนคน */
function OptionList<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string; count: number }[];
}) {
  return (
    <div role="radiogroup" aria-label={label}>
      <div className="text-xs font-bold text-slate-500 mb-1.5">{label}</div>
      <div className="rounded-xl border border-slate-200 overflow-hidden divide-y divide-slate-100">
        {options.map((o) => {
          const active = o.id === value;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(o.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-sm font-bold transition cursor-pointer ${
                active ? 'bg-blue-50 text-[#0026b3]' : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span
                className={`w-4 h-4 shrink-0 rounded-full border flex items-center justify-center ${
                  active ? 'border-[#0026b3]' : 'border-slate-300'
                }`}
              >
                {active && <span className="w-2 h-2 rounded-full bg-[#0026b3]" />}
              </span>
              <span className="flex-1 min-w-0 truncate">{o.label}</span>
              <span
                className={`min-w-6 px-1.5 py-px rounded-md text-[11px] font-black tabular-nums text-center ${
                  active ? 'bg-[#0026b3] text-white' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {o.count}
              </span>
            </button>
          );
        })}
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
  const [programKey, setProgramKey] = useState(ALL_LIST);
  // ประเภทผู้เข้าร่วมและรูปแบบที่เลือกส่งออก (เป็นส่วนหนึ่งของรายการ นับรอบแยกกัน)
  const [memberSel, setMemberSel] = useState<'all' | MemberGroup>('all');
  const [formatSel, setFormatSel] = useState<'all' | Format>('all');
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

  // โปรแกรม: ทุกโปรแกรม + โปรแกรมของรอบนี้ + โปรแกรมที่เคยบันทึกแต่ถูกลบไปแล้ว
  const programs = useMemo<ProgramItem[]>(() => {
    const out: ProgramItem[] = [{ key: ALL_LIST, label: ALL_LIST_LABEL }, ...programsOf(meeting).map((p) => ({ key: p.id, label: p.name, prog: p }))];
    meetingBatches.forEach((b) => {
      const key = parseListKey(listKeyOf(b)).program;
      if (!out.some((l) => l.key === key)) out.push({ key, label: (b.listLabel || key).split(' · ')[0] });
    });
    return out;
  }, [meeting, meetingBatches]);
  const program = programs.find((l) => l.key === programKey) || programs[0];
  const listFor = (pr: ProgramItem, member = memberSel, format = formatSel): ExportList => ({
    ...pr,
    member,
    format,
    key: listKeyFor({ program: pr.key, member, format }),
    label: listLabelFor(pr.label, { member, format }),
  });
  const list = listFor(program);

  const meetingAttendees = useMemo(
    () => (meeting ? attendees.filter((a) => a.meetingId === meeting.id || a.meetingTitle === meeting.titleTh) : []),
    [attendees, meeting]
  );
  /** รูปแบบการเข้าร่วมเป็นของการประชุมหลัก — โปรแกรมที่เปิดรูปแบบเดียวใช้รูปแบบของโปรแกรมนั้น */
  const formatOf = (a: AttendeeItem, prog = list.prog): Format => {
    const base: Format = a.attendanceType === 'online' ? 'online' : 'onsite';
    return prog ? programFormatOf(prog, base) : base;
  };
  /** ผู้ลงทะเบียนปัจจุบันของรายการ (ไม่นับที่ไม่ผ่านการตรวจสอบ) */
  const currentOf = (l: ExportList) =>
    meetingAttendees.filter(
      (a) =>
        paymentGroupOf(a) !== 'rejected' &&
        (!l.prog || attendeeHasProgram(a, l.prog)) &&
        (l.member === 'all' || memberGroupOf(a) === l.member) &&
        (l.format === 'all' || formatOf(a, l.prog) === l.format)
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
      if (a && list.prog && !attendeeHasProgram(a, list.prog)) note = 'ไม่ได้ลงทะเบียนโปรแกรมนี้แล้ว';
      return {
        id,
        name: a?.nameTh || snap?.name || '-',
        code: a?.code || snap?.code || '-',
        workplace: a?.workplace || '',
        status,
        note,
        memberGroup: a ? memberGroupOf(a) : undefined,
        format: a ? formatOf(a) : undefined,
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
  // จำนวนผู้ลงทะเบียนปัจจุบันของแต่ละตัวเลือก (ตามโปรแกรมและตัวเลือกอีกตัวที่เลือกอยู่)
  const memberCount = (v: 'all' | MemberGroup) => currentOf(listFor(program, v, formatSel)).length;
  const formatCount = (v: 'all' | Format) => currentOf(listFor(program, memberSel, v)).length;

  const targetLabel = targetRound ? `${list.label} รอบที่ ${targetRound.no}` : `${list.label} ผู้ลงทะเบียนปัจจุบัน`;

  /** ชื่อไฟล์: รอบการประชุม_รายการ (โปรแกรม · ประเภท · รูปแบบ)_รอบที่ดู_รอบที่เทียบ_วันที่ */
  const compareFileName = exportFileName([
    'รายชื่อผู้เข้าร่วม',
    meetingId,
    // โปรแกรมใช้ชื่อย่อ (Main, WS1) ไม่ให้ชื่อไฟล์ยาว
    list.prog ? programShortName(programsOf(meeting), list.prog) : program.label,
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
          { text: r.format ? FORMAT_TEXT[r.format] : '-' },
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
          initialFilters={{ payment: [], format: formatSel, program: list.prog ? program.key : 'all', checkIn: 'all', memberGroup: memberSel }}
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
            setProgramKey(ALL_LIST);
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
          <Panel title="เลือกรายการที่ส่งออก" icon={ListChecks} padded={false}>
            <div className="px-4 pt-4 pb-1 text-xs font-bold text-slate-500">1. เลือกโปรแกรม</div>
            <ul className="divide-y divide-slate-100">
              {programs.map((pr) => {
                const l = listFor(pr);
                const r = roundsOf(l.key);
                const last = r[r.length - 1];
                const exported = new Set(r.flatMap((b) => b.attendanceIds));
                const pending = currentOf(l).filter((a) => !exported.has(a.id)).length;
                const active = pr.key === program.key;
                // รายการอื่นของโปรแกรมนี้ที่เคยส่งออก (ประเภทผู้เข้าร่วม/รูปแบบต่างจากที่เลือก)
                const others = new Map<string, { parts: ReturnType<typeof parseListKey>; count: number }>();
                meetingBatches.forEach((b) => {
                  const key = listKeyOf(b);
                  const parts = parseListKey(key);
                  if (parts.program !== pr.key || key === l.key) return;
                  others.set(key, { parts, count: (others.get(key)?.count || 0) + 1 });
                });
                return (
                  <li key={pr.key} className={active ? 'bg-blue-50/70 border-l-4 border-[#0026b3]' : ''}>
                    <button
                      type="button"
                      onClick={() => {
                        setProgramKey(pr.key);
                        setView('all');
                      }}
                      className={`w-full text-left px-4 py-3 transition cursor-pointer ${active ? 'pl-3' : 'hover:bg-slate-50'}`}
                    >
                      <div className={`text-sm font-extrabold truncate ${active ? 'text-[#0026b3]' : 'text-slate-800'}`}>{pr.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {last ? `${r.length} รอบ · ล่าสุด ${printDateText(last.printedAt)}` : 'ยังไม่เคยส่งออก'}
                      </div>
                      {r.length > 0 && pending > 0 && (
                        <span className="inline-block mt-1 px-1.5 py-px rounded-md text-[10px] font-black bg-emerald-50 text-emerald-700">
                          ยังไม่เคยส่งออก {pending} คน
                        </span>
                      )}
                    </button>
                    {others.size > 0 && (
                      <div className={`flex flex-wrap gap-1 pb-3 ${active ? 'px-3' : 'px-4'}`}>
                        {[...others.values()].map(({ parts, count }) => (
                          <button
                            key={listKeyFor(parts)}
                            type="button"
                            onClick={() => {
                              setProgramKey(pr.key);
                              setMemberSel(parts.member);
                              setFormatSel(parts.format);
                              setView('all');
                            }}
                            className="px-1.5 py-0.5 rounded-md border border-slate-200 bg-white text-[10px] font-bold text-slate-600 hover:border-[#0026b3] hover:text-[#0026b3] cursor-pointer"
                          >
                            {listLabelFor('', parts).replace(/^ · /, '') || 'ทั้งหมด'} · {count} รอบ
                          </button>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="p-4 space-y-4 border-t border-slate-100">
              <OptionList
                label="2. ประเภทผู้เข้าร่วม"
                value={memberSel}
                onChange={setMemberSel}
                options={[
                  { id: 'all', label: 'ทั้งหมด', count: memberCount('all') },
                  { id: 'member', label: MEMBER_TEXT.member, count: memberCount('member') },
                  { id: 'non_member', label: MEMBER_TEXT.non_member, count: memberCount('non_member') },
                ]}
              />
              <OptionList
                label="3. รูปแบบการเข้าร่วม"
                value={formatSel}
                onChange={setFormatSel}
                options={[
                  { id: 'all', label: 'ทั้งหมด', count: formatCount('all') },
                  { id: 'onsite', label: FORMAT_TEXT.onsite, count: formatCount('onsite') },
                  { id: 'online', label: FORMAT_TEXT.online, count: formatCount('online') },
                ]}
              />
            </div>
          </Panel>

          <div className="space-y-5 min-w-0">
            {/* รอบที่บันทึกไว้ */}
            <Panel
              title={`รอบที่ส่งออก · ${list.label}`}
              description={`ผู้ลงทะเบียนปัจจุบัน ${current.length} คน · ไม่นับสถานะ${paymentGroupLabel('rejected')}`}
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
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${r.format === 'online' ? 'bg-violet-50 text-violet-700' : 'bg-blue-50 text-[#0026b3]'}`}>
                                {FORMAT_TEXT[r.format]}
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
