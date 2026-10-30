'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Laptop } from 'lucide-react';
import { PaginationControls } from '@/components/PaginationControls';
import { formatThaiDate, type DailyProgramInfo } from '@/lib/services/dailyCheckinService';
import { programFormatOf } from '@/lib/services/attendanceFormatService';
import { attendeeNameEn, attendeeNameTh, attendeeSubName, compareListNames } from '@/lib/attendeeListOrder';
import { matchesAttendeeSearch } from '@/lib/attendeeSearch';
import { compareValues, sortCustom, sortNameAsc, useListSort, type SortOption } from '@/lib/listSort';
import { ExportDialog, type ExportColumn } from './ExportDialog';
import { attendeeHasProgram } from './exportHistory';
import { Btn, EmptyState, Segmented, SearchInput, SortSelect, Toolbar } from './ui';
import type { AttendeeItem } from './types';

interface ProgramDef {
  id: string;
  name: string;
  type?: string;
  format?: string;
}

interface OnlineAttendeesPanelProps {
  /** รอบการประชุมที่เลือก ('all' = ยังไม่ได้เลือกรอบ) */
  meetingId: string;
  meetingName: string;
  /** รายชื่อผู้เข้าร่วมของรอบนี้ (ชุดเดียวกับหน้าผู้เข้าร่วม) */
  attendees: AttendeeItem[];
  /** หลักสูตรของรอบนี้ */
  programs: ProgramDef[];
}

const sameProgram = (p: ProgramDef, dp: DailyProgramInfo) =>
  dp.id === p.id || dp.activityId === p.id || (!!p.name && dp.programName === p.name);

// ลำดับเริ่มต้นเรียงชื่อภาษาอังกฤษ A-Z ตามระบบรายชื่อกลาง
const ONLINE_SORTS: SortOption<AttendeeItem>[] = [
  sortCustom<AttendeeItem>('name-en', 'ชื่อ A–Z', compareListNames),
  sortNameAsc<AttendeeItem>((a) => attendeeNameTh(a)),
  sortCustom<AttendeeItem>('code', 'เลขสมาชิก', (x, y) => compareValues(x.memberNo || x.code, y.memberNo || y.code)),
];

/** รายชื่อผู้ลงทะเบียนออนไลน์ที่ชำระเงินหรือได้รับอนุมัติแล้ว แยกตามวัน — ตารางและไฟล์ส่งออกใช้รายชื่อและลำดับชุดเดียวกัน */
export function OnlineAttendeesPanel({ meetingId, meetingName, attendees, programs }: OnlineAttendeesPanelProps) {
  const [dailyPrograms, setDailyPrograms] = useState<DailyProgramInfo[]>([]);
  const [day, setDay] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const { sort, sortProps } = useListSort('online-attendees', ONLINE_SORTS);

  // วันที่ของแต่ละหลักสูตร (ใช้แยกรายชื่อรายวัน) — หน้าหลักใส่ key ตามรอบ เปลี่ยนรอบแล้วเริ่มใหม่ทั้งหมด
  useEffect(() => {
    if (!meetingId || meetingId === 'all') return;
    let active = true;
    fetch(`/api/meetings/${encodeURIComponent(meetingId)}/daily-programs`)
      .then((res) => res.json())
      .then((json) => {
        if (active && json.success && Array.isArray(json.data?.programs)) setDailyPrograms(json.data.programs);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [meetingId]);

  // หลักสูตรที่คนนี้เข้าร่วมแบบออนไลน์ (เวิร์กช็อปที่จัดที่งานอย่างเดียวยังเป็นออนไซต์)
  const onlineProgramsOf = (a: AttendeeItem) =>
    programs.filter((p) => attendeeHasProgram(a, p) && programFormatOf(p, a.attendanceType) === 'online');

  const onlineRows = useMemo(
    () =>
      attendees.filter(
        (a) =>
          a.paymentStatus === 'paid' &&
          (programs.length > 0 ? onlineProgramsOf(a).length > 0 : a.attendanceType === 'online')
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [attendees, programs]
  );

  const programDates = (p: ProgramDef) => dailyPrograms.filter((dp) => sameProgram(p, dp)).map((dp) => dp.date);
  const onlineDates = useMemo(
    () => [...new Set(programs.filter((p) => configuredOnline(p)).flatMap(programDates))].sort(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [programs, dailyPrograms]
  );
  const activeDay = onlineDates.includes(day) ? day : 'all';

  // หลักสูตรออนไลน์ที่แสดงในแถว: เลือกวันแล้วแสดงเฉพาะหลักสูตรของวันนั้น
  const programsShown = (a: AttendeeItem) =>
    onlineProgramsOf(a).filter((p) => activeDay === 'all' || programDates(p).includes(activeDay));

  const dayRows = useMemo(
    () => (activeDay === 'all' ? onlineRows : onlineRows.filter((a) => programsShown(a).length > 0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onlineRows, activeDay, dailyPrograms]
  );
  // ลำดับที่เห็นในตาราง = ลำดับในไฟล์ส่งออก
  const sortedRows = useMemo(() => sort(dayRows), [dayRows, sort]);
  const matchesSearch = (a: AttendeeItem) => matchesAttendeeSearch(a, search);
  const filtered = useMemo(() => sortedRows.filter(matchesSearch), [sortedRows, search]); // eslint-disable-line react-hooks/exhaustive-deps

  // เปลี่ยนคำค้น วัน หรือการเรียง กลับไปหน้าแรก
  const resetPage = <A,>(fn: (v: A) => void) => (v: A) => {
    fn(v);
    setPage(1);
  };

  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const programText = (a: AttendeeItem) => programsShown(a).map((p) => p.name).join(', ');
  const dayText = activeDay === 'all' ? '' : formatThaiDate(activeDay) || activeDay;

  const exportColumns: ExportColumn<AttendeeItem>[] = [
    { key: 'no', label: 'ลำดับ', width: 7, align: 'center', locked: true, cell: (_, i) => ({ text: String(i + 1), num: i + 1 }) },
    { key: 'nameTh', label: 'ชื่อ-นามสกุล', width: 30, locked: true, cell: (a) => ({ text: attendeeNameTh(a) || '-' }) },
    { key: 'nameEn', label: 'ชื่อภาษาอังกฤษ', width: 28, cell: (a) => ({ text: attendeeNameEn(a) || '-' }) },
    { key: 'code', label: 'รหัสสมาชิก', width: 13, cell: (a) => ({ text: a.code || '-' }) },
    { key: 'email', label: 'อีเมล', width: 32, cell: (a) => ({ text: a.email || '-' }) },
    { key: 'phone', label: 'โทรศัพท์', width: 15, defaultOn: false, cell: (a) => ({ text: a.phone || '-' }) },
    { key: 'workplace', label: 'สถานที่ทำงาน', width: 32, wrap: true, defaultOn: false, cell: (a) => ({ text: a.workplace || '-' }) },
    { key: 'programs', label: 'รายการ', width: 44, wrap: true, cell: (a) => ({ text: programText(a) || '-' }) },
  ];

  if (meetingId === 'all') {
    return (
      <div className="bg-white rounded-2xl shadow-xs border border-slate-200/80">
        <EmptyState icon={Laptop} title="เลือกรอบการประชุม" description="รายชื่อผู้ลงทะเบียนออนไลน์แสดงทีละรอบการประชุม" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Toolbar
        search={<SearchInput value={search} onChange={resetPage(setSearch)} placeholder="ค้นหาชื่อ เลขสมาชิก อีเมล หรือเบอร์โทร" />}
        sort={<SortSelect {...sortProps} onChange={resetPage(sortProps.onChange)} />}
        actions={
          <Btn icon={FileSpreadsheet} onClick={() => setIsExportOpen(true)} disabled={dayRows.length === 0}>
            ส่งออกข้อมูล
          </Btn>
        }
        filters={
          onlineDates.length > 1 ? (
            <Segmented
              value={activeDay}
              onChange={resetPage(setDay)}
              options={[
                { id: 'all', label: 'ทุกวัน', count: onlineRows.length },
                ...onlineDates.map((d) => ({
                  id: d,
                  label: formatThaiDate(d, true) || d,
                  count: onlineRows.filter((a) => onlineProgramsOf(a).some((p) => programDates(p).includes(d))).length,
                })),
              ]}
            />
          ) : undefined
        }
      />

      <div className="bg-white rounded-2xl shadow-xs border border-slate-200/80 overflow-hidden">
        <div className="flex items-center gap-2.5 px-5 py-4 border-b border-slate-100">
          <div className="p-2 rounded-xl bg-brand-50 text-brand-600 shrink-0">
            <Laptop className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-black text-slate-900 text-balance">
              ผู้ลงทะเบียนออนไลน์ {dayRows.length.toLocaleString()} คน{dayText && ` · วันที่ ${dayText}`}
            </h2>
            <p className="text-xs text-slate-500 text-pretty">แสดงเฉพาะผู้ที่ชำระเงินหรือได้รับการอนุมัติสิทธิ์แล้ว</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left border-collapse text-sm">
            <thead className="bg-slate-50 text-xs font-black text-slate-600 border-b border-slate-200">
              <tr>
                <th className="px-4 py-2.5 w-14 text-center whitespace-nowrap">ลำดับ</th>
                <th className="px-4 py-2.5 whitespace-nowrap min-w-[220px]">ชื่อ-นามสกุล</th>
                <th className="px-4 py-2.5 whitespace-nowrap">รหัสสมาชิก</th>
                <th className="px-4 py-2.5 whitespace-nowrap min-w-[180px]">อีเมล</th>
                <th className="px-4 py-2.5 whitespace-nowrap min-w-[180px]">รายการ</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState icon={Laptop} title="ไม่พบผู้ลงทะเบียนออนไลน์" />
                  </td>
                </tr>
              ) : (
                pageRows.map((a, i) => (
                  <tr key={a.id} className="border-t border-slate-100 hover:bg-slate-50/60 align-top">
                    <td className="px-4 py-2.5 text-center text-slate-500">{(page - 1) * pageSize + i + 1}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-slate-900 leading-snug">{attendeeNameTh(a)}</div>
                      {attendeeSubName(a) && <div className="text-xs font-semibold text-slate-500">{attendeeSubName(a)}</div>}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs font-bold text-slate-600 whitespace-nowrap">{a.code || '-'}</td>
                    <td className="px-4 py-2.5 text-slate-600 break-all">{a.email || '-'}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {programsShown(a).length === 0 ? (
                          <span className="text-slate-400">-</span>
                        ) : (
                          programsShown(a).map((p) => (
                            <span key={p.id} className="px-2 py-0.5 rounded-lg bg-brand-50 text-brand-600 text-xs font-bold">
                              {p.name}
                            </span>
                          ))
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <PaginationControls
        currentPage={page}
        totalItems={filtered.length}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={resetPage(setPageSize)}
        itemLabel="คน"
      />

      {isExportOpen && (
        <ExportDialog
          onClose={() => setIsExportOpen(false)}
          title="รายชื่อผู้ลงทะเบียนออนไลน์"
          subtitle={[meetingName, dayText && `วันที่ ${dayText}`].filter(Boolean).join(' · ')}
          rows={sortedRows}
          rowKey={(a) => a.id}
          search={{ text: search, match: matchesSearch }}
          columns={exportColumns}
          fileSlug={`online_attendees_${meetingId}_${activeDay}`}
          sheetName="ผู้ลงทะเบียนออนไลน์"
          unit="คน"
        />
      )}
    </div>
  );
}

/** หลักสูตรที่เปิดให้เข้าร่วมออนไลน์ได้ */
function configuredOnline(p: ProgramDef): boolean {
  return programFormatOf(p, 'online') === 'online';
}
