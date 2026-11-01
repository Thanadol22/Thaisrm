'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Clock, History, Ticket, Users } from 'lucide-react';
import { formatLabel } from '@/lib/services/attendanceFormatService';
import { registrationStatusBadge, registrationStatusLabel } from '@/lib/registrationStatus';
import type { HistoryAttendance, HistoryMeeting, HistoryProgram, HistoryTransaction } from '@/lib/services/registrationHistoryService';
import {
  Alert,
  Card,
  EmptyNote,
  FilterBar,
  FilterField,
  Pagination,
  SHOW_FILTERS_FROM,
  SearchInput,
  Select,
  Spinner,
  baht,
  activeFilterCount,
  countOptions,
  errorMessage,
  matchesQuery,
  resultText,
  useAccountRequest,
  usePagedList,
} from '@/components/account/accountUi';

const CHANNEL_LABEL: Record<HistoryAttendance['channel'], string> = {
  self: 'ลงทะเบียนเอง',
  group: 'ลงทะเบียนแบบกลุ่ม',
  sponsor: 'บริษัทส่งรายชื่อ',
  admin: 'เจ้าหน้าที่ลงทะเบียนให้',
  none: '-',
};

const KIND_LABEL: Record<HistoryTransaction['kind'], string> = {
  registration: 'ลงทะเบียน',
  add_on: 'ลงทะเบียนเพิ่มเติม',
  separate: 'ลงทะเบียนแยกรายการ',
  format_change: 'ขอเปลี่ยนรูปแบบ',
};

const formatMeetingDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function StatusBadge({ status }: { status: HistoryTransaction['status'] }) {
  if (!status) return null;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-xs font-bold ${registrationStatusBadge(status)}`}>
      {registrationStatusLabel(status)}
    </span>
  );
}

function ProgramList({ programs }: { programs: HistoryProgram[] }) {
  if (programs.length === 0) return <span className="text-sm text-slate-600">การประชุมหลัก</span>;
  return (
    <ul className="space-y-1">
      {programs.map((p) => (
        <li key={p.id || p.name} className="flex flex-wrap items-baseline gap-x-2 text-sm text-slate-900">
          <span className="font-semibold">{p.name || p.id}</span>
          {p.format && <span className="text-xs text-slate-500">{formatLabel(p.format, 'th')}</span>}
        </li>
      ))}
    </ul>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[9rem_1fr] gap-0.5 sm:gap-3">
      <dt className="text-xs sm:text-sm font-semibold text-brand-600">{label}</dt>
      <dd className="text-sm font-medium text-slate-900 min-w-0 break-words">{children}</dd>
    </div>
  );
}

function MeetingCard({ meeting }: { meeting: HistoryMeeting }) {
  const att = meeting.attendance;
  const transactions = meeting.transactions;

  return (
    <Card
      title={meeting.meetingName}
      icon={CalendarDays}
      actions={att ? <StatusBadge status={att.status} /> : undefined}
    >
      <div className="space-y-4">
        <div className="text-sm text-slate-500">{formatMeetingDate(meeting.meetingDate)}</div>
        {att ? (
          <dl className="space-y-2.5">
            <Row label="หลักสูตรที่ลง">
              <ProgramList programs={att.programs} />
            </Row>
            <Row label="รูปแบบ">{att.format ? formatLabel(att.format, 'th') : '-'}</Row>
            <Row label="ช่องทาง">
              {CHANNEL_LABEL[att.channel]}
              {att.companyName && <span className="text-slate-500"> โดย {att.companyName}</span>}
            </Row>
            {att.ticketCode && <Row label="รหัสการลงทะเบียน">{att.ticketCode}</Row>}
            {att.netPrice !== null && <Row label="ค่าลงทะเบียน">{baht(att.netPrice)}</Row>}
            <Row label="การเช็คอิน">
              {att.checkinTime || att.programCheckins.length > 0 ? (
                <div className="space-y-1">
                  {att.programCheckins.map((c, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        {c.programName} {c.date} {c.time}
                      </span>
                    </div>
                  ))}
                  {att.programCheckins.length === 0 && att.checkinTime && (
                    <div className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{att.checkinTime}</span>
                    </div>
                  )}
                </div>
              ) : (
                <span className="text-slate-500">ยังไม่มีการเช็คอิน</span>
              )}
            </Row>
          </dl>
        ) : (
          <p className="text-sm text-slate-600">มีรายการลงทะเบียน แต่ยังไม่ได้รับสิทธิ์เข้าร่วมในการประชุมนี้</p>
        )}

        {transactions.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="text-sm font-bold text-slate-700">รายการลงทะเบียนและการชำระเงิน</div>
            {transactions.map((t) => (
              <div key={t.slipId} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">{KIND_LABEL[t.kind]}</span>
                  {t.isGroup && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700">
                      <Users className="w-3.5 h-3.5" />
                      กลุ่ม {t.groupSize} คน
                    </span>
                  )}
                  <StatusBadge status={t.status} />
                  <span className="ml-auto inline-flex items-center gap-1 text-xs text-slate-500">
                    <Clock className="w-3.5 h-3.5" />
                    {t.createdAt}
                  </span>
                </div>
                <ProgramList programs={t.programs} />
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span>{formatLabel(t.format, 'th')}</span>
                  <span>
                    {t.isGroup ? 'ยอดรวมทั้งกลุ่ม ' : 'ยอดชำระ '}
                    {baht(t.amount)}
                  </span>
                  {t.companyName && <span>บริษัท {t.companyName}</span>}
                  {t.ticketCode && (
                    <span className="inline-flex items-center gap-1">
                      <Ticket className="w-3.5 h-3.5" />
                      {t.ticketCode}
                    </span>
                  )}
                </div>
                {t.rejectionReason && <p className="text-xs text-rose-700">เหตุผลที่ส่งกลับ: {t.rejectionReason}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}

const NO_ATTENDANCE = 'none';
const statusKeyOf = (m: HistoryMeeting) => m.attendance?.status || NO_ATTENDANCE;
const statusLabelOf = (m: HistoryMeeting) => (m.attendance?.status ? registrationStatusLabel(m.attendance.status) : 'ยังไม่ได้รับสิทธิ์เข้าร่วม');
const buddhistYearOf = (m: HistoryMeeting) => String(new Date(`${m.meetingDate}T00:00:00Z`).getUTCFullYear() + 543);

const SORTS = {
  newest: { label: 'การประชุมล่าสุดก่อน', compare: (a: HistoryMeeting, b: HistoryMeeting) => b.meetingDate.localeCompare(a.meetingDate) },
  oldest: { label: 'การประชุมเก่าสุดก่อน', compare: (a: HistoryMeeting, b: HistoryMeeting) => a.meetingDate.localeCompare(b.meetingDate) },
  name_asc: { label: 'ชื่อการประชุม A ถึง Z', compare: (a: HistoryMeeting, b: HistoryMeeting) => a.meetingName.localeCompare(b.meetingName, 'th') },
  name_desc: { label: 'ชื่อการประชุม Z ถึง A', compare: (a: HistoryMeeting, b: HistoryMeeting) => b.meetingName.localeCompare(a.meetingName, 'th') },
} as const;
type SortKey = keyof typeof SORTS;

const DEFAULT_FILTERS = { query: '', year: 'all', status: 'all', sort: 'newest' as SortKey };

/** ประวัติการเข้าประชุมของสมาชิก แยกตามการประชุม: ค้นหา กรองปีและสถานะ เรียงตามวันประชุม แบ่งหน้า */
export function MemberHistory() {
  const request = useAccountRequest();
  const [meetings, setMeetings] = useState<HistoryMeeting[] | null>(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const set = <K extends keyof typeof DEFAULT_FILTERS>(key: K, value: (typeof DEFAULT_FILTERS)[K]) => setFilters((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    let cancelled = false;
    request<{ meetings: HistoryMeeting[] }>('/api/account/member/history')
      .then((data) => !cancelled && setMeetings(data.meetings))
      .catch((err) => !cancelled && setError(errorMessage(err, 'โหลดประวัติไม่สำเร็จ')));
    return () => {
      cancelled = true;
    };
  }, [request]);

  const all = useMemo(() => meetings || [], [meetings]);
  const years = useMemo(() => [...new Set(all.map(buddhistYearOf))].sort((a, b) => Number(b) - Number(a)), [all]);
  const statusOptions = useMemo(() => countOptions(all, statusKeyOf, statusLabelOf), [all]);

  const visible = useMemo(
    () =>
      all
        .filter(
          (m) =>
            matchesQuery(filters.query, m.meetingName, m.attendance?.ticketCode, ...m.transactions.map((t) => t.ticketCode)) &&
            (filters.year === 'all' || buddhistYearOf(m) === filters.year) &&
            (filters.status === 'all' || statusKeyOf(m) === filters.status)
        )
        .sort(SORTS[filters.sort].compare),
    [all, filters]
  );
  const { anchorRef: listRef, ...pager } = usePagedList(visible, { pageSize: 5, resetKey: JSON.stringify(filters) });

  if (error) return <Alert type="error">{error}</Alert>;
  if (!meetings) return <Spinner />;

  const isFiltered = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-slate-600 text-sm">
        <History className="w-4 h-4" />
        <span>เข้าร่วมทั้งหมด {meetings.filter((m) => m.attendance).length} การประชุม</span>
      </div>
      {meetings.length >= SHOW_FILTERS_FROM && (
        <FilterBar
          resultText={resultText(visible.length, meetings.length, 'การประชุม')}
          onReset={isFiltered ? () => setFilters(DEFAULT_FILTERS) : undefined}
          activeCount={activeFilterCount(filters, DEFAULT_FILTERS)}
          pinned={
            <FilterField label="ค้นหา">
              <SearchInput value={filters.query} onChange={(e) => set('query', e.target.value)} placeholder="ชื่อการประชุม หรือรหัส" />
            </FilterField>
          }
        >
          <FilterField label="ปี">
            <Select value={filters.year} onChange={(e) => set('year', e.target.value)}>
              <option value="all">ทุกปี</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  พ.ศ. {y}
                </option>
              ))}
            </Select>
          </FilterField>
          <FilterField label="สถานะ">
            <Select value={filters.status} onChange={(e) => set('status', e.target.value)}>
              <option value="all">ทุกสถานะ</option>
              {statusOptions.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label} ({o.count})
                </option>
              ))}
            </Select>
          </FilterField>
          <FilterField label="เรียงตาม">
            <Select value={filters.sort} onChange={(e) => set('sort', e.target.value as SortKey)}>
              {Object.entries(SORTS).map(([key, o]) => (
                <option key={key} value={key}>
                  {o.label}
                </option>
              ))}
            </Select>
          </FilterField>
        </FilterBar>
      )}
      <div ref={listRef} className="scroll-mt-24 space-y-4">
        {meetings.length === 0 ? (
          <EmptyNote>ยังไม่มีประวัติการลงทะเบียนเข้าประชุม</EmptyNote>
        ) : visible.length === 0 ? (
          <EmptyNote>ไม่พบการประชุมตามตัวกรอง</EmptyNote>
        ) : (
          pager.pageItems.map((m) => <MeetingCard key={m.meetingId} meeting={m} />)
        )}
      </div>
      <Pagination {...pager} itemLabel="การประชุม" pageSizeOptions={[5, 10, 20]} />
    </div>
  );
}
