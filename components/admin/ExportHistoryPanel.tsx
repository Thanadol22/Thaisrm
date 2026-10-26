'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, GitCompareArrows, History, Trash2 } from 'lucide-react';
import { AdminPageHeader, HeaderStat, HeaderStats } from './AdminPageHeader';
import { Btn, EmptyState, Panel } from './ui';
import { AttendeeExportModal } from './AttendeeExportModal';
import type { ExportSelections } from './ExportDialog';
import { downloadExcel, printPdf, TONE_HEX, type ExportCell, type ExportTone } from '@/lib/export/tableExport';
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
  firstRoundOf,
  listFromSelection,
  listKeyOf,
  listLabelFor,
  memberGroupOf,
  paymentGroupLabel,
  parseListKey,
  paymentGroupOf,
  printDateText,
  printDateTimeText,
  programIdsOf,
  programShortName,
  programsOf,
  roundGroupsOf,
  roundGroupText,
  roundGroupTone,
  roundLegend,
  selectionForList,
  type ExportProgram,
  type Format,
  type MemberGroup,
  type PrintBatchInfo,
  type PrintBatchMap,
  type SelectedList,
} from './exportHistory';

/* ─── เมนูส่งออกรายชื่อ: ใช้ตัวกรองชุดเดียวกับหน้าต่างส่งออก แสดงในหน้า
 * ตัวกรอง (รอบการประชุม โปรแกรม ประเภทผู้เข้าร่วม รูปแบบ) กำหนดรายการที่นับรอบแยกกัน
 * ด้านล่างแสดงรอบที่ส่งออกของรายการนั้น และเทียบรายชื่อแต่ละรอบ ─── */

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
  /** รอบแรกที่ส่งออกในรายการนี้ (null = ยังไม่เคยส่งออก) */
  firstRound: number | null;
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

const thaiCollator = new Intl.Collator('th', { sensitivity: 'base', numeric: true });

export interface ExportHistoryPanelProps {
  attendees: AttendeeItem[];
  meetings: MeetingItem[];
  /** แจ้งรอบที่เลือกส่งออก ('all' = ทุกรอบ) ให้หน้าหลักโหลดรายชื่อของรอบนั้น */
  onRequestAttendees?: (meetingId: string) => void;
}

export function ExportHistoryPanel({ attendees, meetings, onRequestAttendees }: ExportHistoryPanelProps) {
  const [batches, setBatches] = useState<PrintBatchMap | null>(null);
  const [loadError, setLoadError] = useState('');
  // ค่าที่เลือกในตัวกรองส่งออก (ยังไม่เลือก = รอบการประชุมที่กำลังจัด)
  const [pickedSel, setPickedSel] = useState<ExportSelections | null>(null);
  // ค่าที่เลือกในส่วนเทียบรายชื่อ (ผูกกับรายการ เปลี่ยนรายการแล้วกลับไปค่าเริ่มต้น)
  const [compareSel, setCompareSel] = useState<{ listKey: string; target: Target; base: Base } | null>(null);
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

  const defaultMeeting = defaultMeetingOf(meetings);
  const exportSel: ExportSelections = pickedSel ?? { meeting: defaultMeeting ? [defaultMeeting.id] : [] };
  const changeExportSel = (next: ExportSelections) => {
    setPickedSel(next);
  };

  // โหลดรายชื่อของรอบที่เลือกในตัวกรอง (ไม่เลือกรอบ = ทุกรอบ)
  const selectedMeetingKey = (exportSel.meeting || []).join('|');
  useEffect(() => {
    if (meetings.length === 0) return;
    const ids = selectedMeetingKey ? selectedMeetingKey.split('|') : ['all'];
    ids.forEach((id) => onRequestAttendees?.(id));
  }, [meetings.length, selectedMeetingKey, onRequestAttendees]);

  // รายการจากตัวกรอง (ต้องเลือกรอบการประชุมเดียว) — ใช้ค่าว่างระหว่างยังไม่เลือก เพื่อให้โค้ดด้านล่างทำงานได้เสมอ
  const selected: SelectedList | null = listFromSelection(meetings, exportSel);
  const meeting = selected?.meeting;
  const meetingId = meeting?.id || '';
  const list = selected || { key: '', label: '', progs: [] as ExportProgram[], member: 'all' as const, format: 'all' as const };
  const meetingPrograms = programsOf(meeting);
  const meetingBatches = batches && meetingId ? batches[meetingId] || [] : [];
  const meetingAttendees = meeting ? attendees.filter((a) => a.meetingId === meeting.id || a.meetingTitle === meeting.titleTh) : [];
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
  const current = meetingAttendees.filter(
    (a) =>
      paymentGroupOf(a) !== 'rejected' &&
      (list.progs.length === 0 || list.progs.some((p) => attendeeHasProgram(a, p))) &&
      (list.member === 'all' || memberGroupOf(a) === list.member) &&
      (list.format === 'all' ||
        (list.progs.length
          ? list.progs.some((p) => attendeeHasProgram(a, p) && formatOf(a, p) === list.format)
          : formatOf(a) === list.format))
  );
  const roundsOf = (key: string) => meetingBatches.filter((b) => listKeyOf(b) === key).sort((x, y) => x.no - y.no);
  const rounds = roundsOf(list.key);
  const byId = useMemo(() => new Map(attendees.map((a) => [a.id, a])), [attendees]);

  // เทียบระหว่างรอบ: ค่าเริ่มต้นรอบล่าสุดเทียบกับรอบก่อนหน้า
  const latest = rounds[rounds.length - 1];
  const sel =
    compareSel && compareSel.listKey === list.key
      ? compareSel
      : { listKey: list.key, target: (latest ? latest.no : 'current') as Target, base: (rounds.length > 1 ? rounds[rounds.length - 2].no : 'none') as Base };
  const targetRound = sel.target === 'current' ? undefined : rounds.find((b) => b.no === sel.target);
  const baseRound = sel.base === 'none' ? undefined : rounds.find((b) => b.no === sel.base && b !== targetRound);
  const setSel = (patch: Partial<{ target: Target; base: Base }>) => setCompareSel({ ...sel, ...patch });

  const firstRound = firstRoundOf(rounds);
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
        firstRound: firstRound.get(id) ?? null,
        note,
        memberGroup: a ? memberGroupOf(a) : undefined,
        format: a ? rowFormatOf(a, list.progs) : undefined,
      };
    };
    const rows = [
      ...targetIds.map((id) => make(id, !baseSet || baseSet.has(id) ? 'kept' : 'added')),
      ...(baseRound ? baseRound.attendanceIds.filter((id) => !targetSet.has(id)).map((id) => make(id, 'removed')) : []),
    ];
    // เรียงตามชื่อ ก-ฮ รายชื่อที่หายไปอยู่ท้ายสุด
    return rows.sort(
      (x, y) => Number(x.status === 'removed') - Number(y.status === 'removed') || thaiCollator.compare(x.name.trim(), y.name.trim())
    );
  })();
  // รายชื่อที่มีหลายรอบปนกัน ไฮไลท์แยกสีตามรอบที่ส่งออกครั้งแรก รายชื่อที่หายไปสีแดง
  const listedRows = compareRows.filter((r) => r.status !== 'removed');
  const roundGroups = roundGroupsOf(listedRows.map((r) => r.id), firstRound);
  const byRound = roundGroups.length > 1;
  const rowToneOf = (r: CompareRow): ExportTone | undefined =>
    r.status === 'removed' ? 'red' : byRound ? roundGroupTone(r.firstRound) : STATUS_TONE[r.status];

  const counts = { added: 0, kept: 0, removed: 0 };
  compareRows.forEach((r) => counts[r.status]++);
  const exportedInList = new Set(rounds.flatMap((b) => b.attendanceIds));
  const pendingCount = rounds.length ? current.filter((a) => !exportedInList.has(a.id)).length : 0;

  // รายชื่อที่เปลี่ยนรายการหลังส่งออก (เช่น เปลี่ยนรูปแบบ ออนไลน์ ↔ ออนไซต์, เปลี่ยนหลักสูตร, เปลี่ยนเป็นสมาชิก)
  // รายชื่อที่พิมพ์ไปแล้วจึงไม่ตรงกับการลงทะเบียน: ย้ายเข้า = ยังไม่อยู่ในไฟล์ของรายการนี้, ย้ายออก = ยังค้างอยู่ในไฟล์เดิม
  const currentIds = new Set(current.map((a) => a.id));
  const otherListsOf = (id: string) =>
    [...new Set(meetingBatches.filter((b) => listKeyOf(b) !== list.key && b.attendanceIds.includes(id)).map((b) => b.listLabel || listKeyOf(b)))];
  const leaveReason = (a: AttendeeItem | undefined) => {
    if (!a) return 'ไม่พบการลงทะเบียนในระบบแล้ว';
    if (paymentGroupOf(a) === 'rejected') return paymentGroupLabel('rejected');
    if (list.progs.length && !list.progs.some((p) => attendeeHasProgram(a, p))) return 'ไม่ได้ลงทะเบียนโปรแกรมนี้แล้ว';
    if (list.member !== 'all' && memberGroupOf(a) !== list.member) return `เปลี่ยนเป็น${MEMBER_TEXT[memberGroupOf(a)]}`;
    if (list.format !== 'all') {
      const f = list.progs.find((p) => attendeeHasProgram(a, p));
      return `เปลี่ยนเป็น${FORMAT_TEXT[formatOf(a, f)]}`;
    }
    return 'ไม่อยู่ในรายการนี้แล้ว';
  };
  const movedOut = rounds.length
    ? [...exportedInList]
        .filter((id) => !currentIds.has(id))
        .map((id) => {
          const a = byId.get(id);
          const snap = rounds.flatMap((b) => b.people || []).find((p) => p.id === id);
          return { id, name: a?.nameTh || snap?.name || '-', code: a?.code || snap?.code || '', note: leaveReason(a) };
        })
    : [];
  const movedIn = rounds.length
    ? current
        .filter((a) => !exportedInList.has(a.id))
        .map((a) => {
          const from = otherListsOf(a.id);
          return { id: a.id, name: a.nameTh, code: a.code, note: from.length ? `เคยอยู่ใน ${from.join(', ')}` : 'ลงทะเบียนหลังส่งออก' };
        })
    : [];

  /** รายการที่เคยส่งออกในรอบการประชุมนี้ (กดเพื่อเลือกตัวกรองของรายการนั้น) */
  const savedLists = [...new Set(meetingBatches.map(listKeyOf))].map((key) => {
    const r = roundsOf(key);
    return { key, label: r[r.length - 1]?.listLabel || key, count: r.length, last: r[r.length - 1] };
  });

  /** แถบซ้าย: รายการที่เคยส่งออก + รายการที่เลือกอยู่ (ถ้ายังไม่เคยส่งออก) จัดกลุ่มตามโปรแกรม เรียงตามลำดับโปรแกรมในงาน */
  const listGroups = (() => {
    const entries =
      !list.key || savedLists.some((l) => l.key === list.key)
        ? savedLists
        : [...savedLists, { key: list.key, label: list.label, count: 0, last: undefined }];
    const programOrder = (part: string) => {
      const ids = programIdsOf(part);
      if (!ids.length) return -1;
      const i = meetingPrograms.findIndex((p) => p.id === ids[0]);
      return i < 0 ? meetingPrograms.length : i;
    };
    type Item = { key: string; sub: string; count: number; last?: PrintBatchInfo };
    const groups = new Map<string, { program: string; label: string; order: number; items: Item[] }>();
    for (const l of entries) {
      const parts = parseListKey(l.key);
      const ids = programIdsOf(parts.program);
      const names = ids.map((id) => meetingPrograms.find((p) => p.id === id)?.name);
      const label = !ids.length ? ALL_LIST_LABEL : names.every(Boolean) ? names.join(' + ') : l.label.split(' · ')[0];
      const g = groups.get(parts.program) || { program: parts.program, label, order: programOrder(parts.program), items: [] };
      g.items.push({ key: l.key, sub: listLabelFor('', parts) || 'ทุกประเภทและทุกรูปแบบ', count: l.count, last: l.last });
      groups.set(parts.program, g);
    }
    // ทั้งหมดก่อน แล้วสมาชิก บุคคลทั่วไป / ออนไซต์ ออนไลน์
    const subOrder = (key: string) => {
      const { member, format } = parseListKey(key);
      return (member === 'all' ? 0 : member === 'member' ? 1 : 2) * 3 + (format === 'all' ? 0 : format === 'onsite' ? 1 : 2);
    };
    return [...groups.values()]
      .sort((a, b) => a.order - b.order || thaiCollator.compare(a.label, b.label))
      .map((g) => ({ ...g, items: g.items.sort((a, b) => subOrder(a.key) - subOrder(b.key)) }));
  })();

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
        { label: 'รอบที่ส่งออก', width: 14, align: 'center' as const },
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
          ...(byRound ? [`ไฮไลท์ตามรอบที่ส่งออกครั้งแรก: ${roundLegend(roundGroups)}`] : []),
          ...(baseRound
            ? [
                byRound
                  ? `เทียบกับรอบที่ ${baseRound.no} (${printDateText(baseRound.printedAt)}): รายชื่อใหม่ ${counts.added} คน · สีแดง = ไม่อยู่ในรายชื่อแล้ว ${counts.removed} คน`
                  : `เทียบกับรอบที่ ${baseRound.no} (${printDateText(baseRound.printedAt)}): ไฮไลท์สีเขียว = รายชื่อใหม่ ${counts.added} คน · สีแดง = ไม่อยู่ในรายชื่อแล้ว ${counts.removed} คน`,
              ]
            : []),
        ],
        columns: cols,
        rows: compareRows.map((r, i): ExportCell[] => [
          { text: String(i + 1), num: i + 1 },
          { text: r.code },
          { text: r.name },
          { text: r.workplace || '-' },
          r.status === 'removed'
            ? { text: '-' }
            : { text: roundGroupText(r.firstRound), tone: roundGroupTone(r.firstRound) },
          { text: r.memberGroup ? MEMBER_TEXT[r.memberGroup] : '-' },
          { text: r.format ? ROW_FORMAT_TEXT[r.format] : '-' },
          ...(baseRound ? [{ text: STATUS_TEXT[r.status], tone: STATUS_TONE[r.status] || ('slate' as const) }] : []),
          { text: r.note },
        ]),
        rowTones: baseRound || byRound ? compareRows.map(rowToneOf) : undefined,
        stats: [
          ...(byRound ? roundGroups.map((g) => ({ label: roundGroupText(g.no), value: g.count, tone: roundGroupTone(g.no) })) : []),
          ...(baseRound
          ? [
              { label: 'รายชื่อใหม่', value: counts.added, tone: 'green' as const },
              { label: 'รายชื่อเดิม', value: counts.kept, tone: 'slate' as const },
              { label: 'ไม่อยู่ในรายชื่อแล้ว', value: counts.removed, tone: 'red' as const },
            ]
          : []),
        ],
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

  // ประวัติและการเทียบ แสดงในคอลัมน์หลักใต้ตัวอย่างข้อมูล
  const historySection =
    loadError || !batches ? null : !selected ? (
      <Panel>
        <EmptyState icon={History} title="เลือกรอบการประชุมเดียว" description="เพื่อดูรอบที่ส่งออกและเทียบรายชื่อของรายการที่เลือก" />
      </Panel>
    ) : (
      <>
            {/* รอบที่บันทึกไว้: ซ้าย = รายการที่เคยส่งออก จัดกลุ่มตามโปรแกรม, ขวา = รอบของรายการที่เลือก */}
            <Panel
              title="ประวัติการส่งออก"
              description={`${meeting?.titleTh || meetingId} · ${savedLists.length} รายการ · ${meetingBatches.length} รอบ`}
              icon={History}
              padded={false}
            >
              <div className="grid md:grid-cols-[minmax(240px,300px)_1fr] md:divide-x divide-slate-100">
                <nav aria-label="รายการที่เคยส่งออก" className="border-b md:border-b-0 border-slate-100 bg-slate-50/50">
                  {listGroups.length === 0 ? (
                    <p className="px-4 sm:px-5 py-4 text-xs text-slate-500">ยังไม่เคยส่งออกรายการใดในรอบการประชุมนี้</p>
                  ) : (
                    <div className="max-h-72 md:max-h-[520px] overflow-y-auto py-2">
                      {listGroups.map((g) => (
                        <div key={g.program} className="py-1.5">
                          <div className="px-4 sm:px-5 pb-1 text-[11px] font-black text-slate-500 truncate" title={g.label}>
                            {g.label}
                          </div>
                          {g.items.map((l) => {
                            const active = l.key === list.key;
                            return (
                              <button
                                key={l.key}
                                type="button"
                                aria-current={active ? 'true' : undefined}
                                onClick={() => changeExportSel({ ...exportSel, ...selectionForList(meetingId, l.key) })}
                                className={`w-full flex items-center gap-2 pl-4 sm:pl-5 pr-3 py-2 text-left border-l-[3px] transition cursor-pointer ${
                                  active ? 'border-[#0026b3] bg-white' : 'border-transparent hover:bg-white/70'
                                }`}
                              >
                                <div className="flex-1 min-w-0">
                                  <div className={`text-xs font-bold truncate ${active ? 'text-[#0026b3]' : 'text-slate-800'}`}>{l.sub}</div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {l.last ? `ล่าสุด ${printDateText(l.last.printedAt)}` : 'ยังไม่เคยส่งออก'}
                                  </div>
                                </div>
                                <span
                                  className={`shrink-0 px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                                    l.count ? (active ? 'bg-[#0026b3] text-white' : 'bg-slate-200/70 text-slate-600') : 'bg-amber-50 text-amber-700'
                                  }`}
                                >
                                  {l.count ? `${l.count} รอบ` : 'ใหม่'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  )}
                </nav>

                <div className="min-w-0">
                  <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100">
                    <div className="text-sm font-black text-slate-900">{list.label}</div>
                    <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {[
                        { label: 'ผู้ลงทะเบียนปัจจุบัน', value: `${current.length} คน` },
                        { label: 'รอบที่ส่งออก', value: `${rounds.length} รอบ` },
                        { label: 'ยังไม่เคยส่งออก', value: rounds.length ? `${pendingCount} คน` : '-', warn: pendingCount > 0 },
                        { label: 'ส่งออกล่าสุด', value: latest ? printDateText(latest.printedAt) : '-' },
                      ].map((c) => (
                        <div key={c.label} className={`rounded-xl px-3 py-2 ${c.warn ? 'bg-amber-50' : 'bg-slate-50'}`}>
                          <div className="text-[11px] font-bold text-slate-500">{c.label}</div>
                          <div className={`text-sm font-black tabular-nums ${c.warn ? 'text-amber-700' : 'text-slate-800'}`}>{c.value}</div>
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 text-[11px] text-slate-400">ไม่นับสถานะ{paymentGroupLabel('rejected')}</p>
                    {(movedIn.length > 0 || movedOut.length > 0) && (
                      <div className="mt-3 grid sm:grid-cols-2 gap-2">
                        {[
                          {
                            title: `ยังไม่อยู่ในไฟล์ที่ส่งออก ${movedIn.length} คน`,
                            hint: 'ส่งออกรอบใหม่ โดยเลือก "ยังไม่เคยส่งออก" เพื่อเพิ่มรายชื่อเหล่านี้',
                            rows: movedIn,
                            cls: 'bg-amber-50 text-amber-800',
                          },
                          {
                            title: `อยู่ในไฟล์ที่ส่งออกแล้ว แต่ไม่อยู่ในรายการนี้แล้ว ${movedOut.length} คน`,
                            hint: 'ขีดชื่อออกจากเอกสารที่พิมพ์ไว้',
                            rows: movedOut,
                            cls: 'bg-rose-50 text-rose-800',
                          },
                        ]
                          .filter((g) => g.rows.length > 0)
                          .map((g) => (
                            <div key={g.title} className={`rounded-xl px-3 py-2 ${g.cls}`}>
                              <div className="text-xs font-black">{g.title}</div>
                              <div className="text-[11px] opacity-80">{g.hint}</div>
                              <ul className="mt-1.5 max-h-40 overflow-y-auto space-y-0.5 text-[11px]">
                                {g.rows.map((r) => (
                                  <li key={r.id}>
                                    <span className="font-bold">{r.name}</span>
                                    {r.code && <span className="opacity-70"> · {r.code}</span>}
                                    <span className="opacity-80"> · {r.note}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                  {rounds.length === 0 ? (
                    <EmptyState
                      icon={History}
                      title="ยังไม่เคยส่งออกรายการนี้"
                      description="กด Excel หรือ PDF ด้านบน ระบบจะบันทึกเป็นรอบที่ 1 ให้อัตโนมัติ"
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
                                {d && (
                                  <Btn
                                    size="sm"
                                    variant={viewing ? 'soft' : 'ghost'}
                                    icon={GitCompareArrows}
                                    onClick={() => setSel({ target: b.no, base: rounds[rounds.indexOf(b) - 1].no })}
                                  >
                                    เทียบรอบก่อน
                                  </Btn>
                                )}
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
                </div>
              </div>
            </Panel>

            {/* เทียบรายชื่อระหว่างรอบ */}
            <Panel
              title="เทียบรายชื่อระหว่างรอบ"
              description="เลือกสองรอบที่ส่งออก แล้วดาวน์โหลดไฟล์เทียบ: แถวสีเขียวคือรายชื่อใหม่ แถวสีแดงคือรายชื่อที่หายไปจากรอบก่อน"
              icon={GitCompareArrows}
              padded={false}
              actions={
                rounds.length > 1 ? (
                  <>
                    <Btn icon={FileText} onClick={() => download('pdf')} loading={busy === 'pdf'} disabled={Boolean(busy) || !baseRound}>
                      PDF
                    </Btn>
                    <Btn variant="success" icon={FileSpreadsheet} onClick={() => download('excel')} loading={busy === 'excel'} disabled={Boolean(busy) || !baseRound}>
                      Excel
                    </Btn>
                  </>
                ) : undefined
              }
            >
              {rounds.length < 2 ? (
                <EmptyState
                  icon={GitCompareArrows}
                  title="ต้องมีอย่างน้อย 2 รอบจึงจะเทียบได้"
                  description={rounds.length ? 'ส่งออกรายการนี้อีกครั้งเพื่อเทียบกับรอบที่ 1' : 'ยังไม่เคยส่งออกรายการนี้'}
                />
              ) : (
                <div className="p-4 sm:p-5 space-y-4">
                  <div className="grid sm:grid-cols-[1fr_auto_1fr] items-end gap-3">
                    <label className="block">
                      <span className="block text-xs font-bold text-slate-500 mb-1.5">รอบที่</span>
                      <select
                        value={String(targetRound?.no ?? '')}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          const prev = rounds[rounds.findIndex((b) => b.no === v) - 1] || rounds.find((b) => b.no !== v);
                          setSel({ target: v, base: prev ? prev.no : 'none' });
                        }}
                        className={roundSelectCls}
                      >
                        {[...rounds].reverse().map((b) => (
                          <option key={b.no} value={b.no}>
                            รอบที่ {b.no} · {printDateText(b.printedAt)} · {b.attendanceIds.length} คน
                          </option>
                        ))}
                      </select>
                    </label>
                    <span className="hidden sm:block pb-2.5 text-xs font-bold text-slate-400">เทียบกับ</span>
                    <label className="block">
                      <span className="block text-xs font-bold text-slate-500 mb-1.5 sm:invisible">เทียบกับรอบที่</span>
                      <select
                        value={String(baseRound?.no ?? '')}
                        onChange={(e) => setSel({ base: Number(e.target.value) })}
                        className={roundSelectCls}
                      >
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
                  {baseRound && (
                    <div className="flex flex-wrap gap-2 text-xs font-bold">
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700">รายชื่อใหม่ {counts.added} คน</span>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600">รายชื่อเดิม {counts.kept} คน</span>
                      <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700">หายไปจากรอบที่ {baseRound.no} {counts.removed} คน</span>
                    </div>
                  )}
                  {byRound && (
                    <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                      <span className="text-slate-500">ไฮไลท์ในไฟล์</span>
                      {roundGroups.map((g) => {
                        const [fg, bg] = TONE_HEX[roundGroupTone(g.no)];
                        return (
                          <span key={g.no ?? 'new'} className="px-2.5 py-1 rounded-lg" style={{ color: `#${fg}`, background: `#${bg}` }}>
                            {roundGroupText(g.no)} {g.count} คน
                          </span>
                        );
                      })}
                    </div>
                  )}
                  <p className="text-[11px] text-slate-500 break-all">
                    ชื่อไฟล์: <span className="font-semibold text-slate-700">{compareFileName}</span>
                  </p>
                  {error && <p className="text-xs font-semibold text-rose-600">{error}</p>}
                </div>
              )}
            </Panel>
      </>
    );

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <AdminPageHeader
        tab="export-history"
        description="เลือกตัวกรองแล้วส่งออกเป็น Excel หรือ PDF ระบบเก็บประวัติแยกตามรายการ และเทียบรายชื่อใหม่กับรายชื่อเดิมของแต่ละรอบ"
      >
        <HeaderStats>
          <HeaderStat label="รายการที่เคยส่งออก" value={listsWithRounds} hint="รายการ" />
          <HeaderStat label="รอบที่บันทึกไว้" value={meetingBatches.length} hint="รอบ" />
          <HeaderStat label="ส่งออกล่าสุด" value={lastExport ? printDateText(lastExport.printedAt) : '-'} hint={lastExport?.listLabel} />
          <HeaderStat label="ผู้ลงทะเบียนรอบนี้" value={meetingAttendees.length} hint="คน" />
        </HeaderStats>
      </AdminPageHeader>

      {loadError && (
        <Panel>
          <EmptyState icon={History} title={loadError} description="ยังส่งออกได้ แต่บันทึกประวัติและเทียบรายชื่อไม่ได้" action={<Btn onClick={load}>ลองใหม่</Btn>} />
        </Panel>
      )}

      {/* ตัวกรองและปุ่มส่งออก (ชุดเดียวกับหน้าต่างส่งออก) */}
      <AttendeeExportModal
        inline
        onClose={() => undefined}
        attendees={attendees}
        meetings={meetings}
        initialMeetingId={defaultMeeting?.id || 'all'}
        initialFilters={{ payment: [], format: 'all', program: 'all', checkIn: 'all' }}
        search=""
        matchesSearch={() => true}
        hasProgram={attendeeHasProgram}
        paymentGroup={paymentGroupOf}
        paymentLabel={paymentGroupLabel}
        selection={exportSel}
        onSelectionChange={changeExportSel}
        batches={loadError ? undefined : batches}
        onHistoryChange={setBatches}
        after={historySection}
      />

    </div>
  );
}
