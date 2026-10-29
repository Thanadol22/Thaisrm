'use client';

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Loader2,
  Mail,
  Phone,
  Search,
  Ticket,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { EmptyState, Panel } from '@/components/admin/ui';
import { PaginationControls } from '@/components/PaginationControls';
import { formatLabel } from '@/lib/services/attendanceFormatService';
import { registrationStatusBadge, registrationStatusLabel } from '@/lib/registrationStatus';
import { statusLabelTh } from '@/lib/statusLabels';
import type {
  HistoryAttendance,
  HistoryMeeting,
  HistoryPerson,
  HistoryProgram,
  HistoryTransaction,
} from '@/lib/services/registrationHistoryService';

const CHANNEL_LABEL: Record<HistoryAttendance['channel'], string> = {
  self: 'ลงทะเบียนเอง',
  group: 'ลงทะเบียนแบบกลุ่ม',
  sponsor: 'บริษัทส่งรายชื่อ',
  admin: 'แอดมินเพิ่มให้',
  none: 'ไม่มีรายการลงทะเบียนในระบบ',
};

const KIND_LABEL: Record<HistoryTransaction['kind'], string> = {
  registration: 'ลงทะเบียน',
  add_on: 'ลงทะเบียนเพิ่มเติม',
  separate: 'ลงทะเบียนแยกรายการ',
  format_change: 'ขอเปลี่ยนรูปแบบ',
};

const baht = (n: number) => `${n.toLocaleString('th-TH')} บาท`;

const formatMeetingDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function StatusBadge({ status, raw }: { status: HistoryTransaction['status']; raw?: string }) {
  if (!status) {
    const label = raw === 'merged' ? 'รวมเข้ารายการเดิมแล้ว' : statusLabelTh(raw);
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold bg-slate-100 text-slate-600 border-slate-200">
        {label}
      </span>
    );
  }
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${registrationStatusBadge(status)}`}>
      {registrationStatusLabel(status)}
    </span>
  );
}

function ProgramChips({ programs }: { programs: HistoryProgram[] }) {
  if (programs.length === 0) return <span className="text-xs text-slate-500">การประชุมหลัก</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {programs.map((p) => (
        <span key={p.id || p.name} className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-100 text-[11px] font-semibold text-brand-600">
          {p.name || p.id}
          {p.format && <span className="font-medium text-slate-500"> · {formatLabel(p.format, 'th')}</span>}
        </span>
      ))}
    </div>
  );
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-2 text-xs">
      <span className="text-slate-500 font-semibold">{label}</span>
      <div className="text-slate-800 font-medium min-w-0 break-words">{children}</div>
    </div>
  );
}

function MeetingCard({ meeting }: { meeting: HistoryMeeting }) {
  const att = meeting.attendance;
  return (
    <Panel
      icon={CalendarDays}
      title={meeting.meetingName}
      description={`${formatMeetingDate(meeting.meetingDate)} · ${statusLabelTh(meeting.meetingStatus)}`}
      actions={att ? <StatusBadge status={att.status} /> : <StatusBadge status={null} raw="ยังไม่มีสิทธิ์เข้าร่วม" />}
    >
      <div className="space-y-4">
        {att ? (
          <div className="space-y-2">
            <InfoRow label="ช่องทาง">
              {CHANNEL_LABEL[att.channel]}
              {att.companyName && <span className="text-slate-500"> · {att.companyName}</span>}
            </InfoRow>
            <InfoRow label="รูปแบบ">{att.format === 'online' ? 'ออนไลน์' : att.format === 'onsite' ? 'ที่งาน' : '-'}</InfoRow>
            <InfoRow label="หลักสูตร">
              <ProgramChips programs={att.programs} />
            </InfoRow>
            {att.couponCode && <InfoRow label="คูปอง">{att.couponCode}</InfoRow>}
            {att.netPrice !== null && <InfoRow label="ราคาสุทธิ">{baht(att.netPrice)}</InfoRow>}
            {att.ticketCode && <InfoRow label="รหัสการลงทะเบียน">{att.ticketCode}</InfoRow>}
            {(att.checkinTime || att.programCheckins.length > 0) && (
              <InfoRow label="เช็คอิน">
                <div className="space-y-0.5">
                  {att.checkinTime && <div>{att.checkinTime}</div>}
                  {att.programCheckins.map((c, i) => (
                    <div key={i} className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>
                        {c.programName} · {c.date} {c.time}
                      </span>
                    </div>
                  ))}
                </div>
              </InfoRow>
            )}
          </div>
        ) : (
          <p className="text-xs text-slate-500">มีรายการลงทะเบียน แต่ยังไม่มีสิทธิ์เข้าร่วมในรอบนี้</p>
        )}

        {meeting.transactions.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="text-xs font-bold text-slate-700">รายการลงทะเบียนและการชำระเงิน</div>
            {meeting.transactions.map((t) => (
              <div key={t.slipId} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-slate-900">{KIND_LABEL[t.kind]}</span>
                  {t.isGroup && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-700">
                      <Users className="w-3.5 h-3.5" />
                      กลุ่ม {t.groupSize} คน
                    </span>
                  )}
                  <StatusBadge status={t.status} raw={t.rawStatus} />
                  <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-slate-500">
                    <Clock className="w-3.5 h-3.5" />
                    {t.createdAt}
                  </span>
                </div>
                <ProgramChips programs={t.programs} />
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
                  <span>{t.format === 'online' ? 'ออนไลน์' : 'ที่งาน'}</span>
                  <span>
                    {t.isGroup ? 'ยอดรวมทั้งกลุ่ม ' : 'ยอดชำระ '}
                    {baht(t.amount)}
                  </span>
                  {t.companyName && <span>บริษัท {t.companyName}</span>}
                  {t.isGroup && t.submittedBy && <span>ผู้ส่งรายการ {t.submittedBy}</span>}
                  {t.ticketCode && (
                    <span className="inline-flex items-center gap-1">
                      <Ticket className="w-3.5 h-3.5" />
                      {t.ticketCode}
                    </span>
                  )}
                </div>
                {t.rejectionReason && <p className="text-[11px] text-rose-700">เหตุผลที่ไม่อนุมัติ: {t.rejectionReason}</p>}
                <div className="flex justify-end pt-1">
                  {/* เปิดแท็บใหม่ เพื่อไม่ให้ผลค้นหาประวัติในหน้านี้หายไป */}
                  <a
                    href={`/admin?tab=verify-slip&slipId=${encodeURIComponent(t.slipId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-brand-600/25 bg-white text-[11px] font-bold text-brand-600 hover:bg-blue-50 hover:border-brand-600/45 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    ดูรายการในบิล
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}

const PAGE_SIZE_OPTIONS = [5, 10, 20];

type DropdownPos = { left: number; width: number; top: number; maxHeight: number };

export function RegistrationHistoryPanel() {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<HistoryPerson[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [pos, setPos] = useState<DropdownPos | null>(null);
  const [selected, setSelected] = useState<HistoryPerson | null>(null);
  const [history, setHistory] = useState<HistoryMeeting[] | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_OPTIONS[0]);
  const searchSeq = useRef(0);
  const historySeq = useRef(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const openPerson = async (p: HistoryPerson) => {
    const seq = ++historySeq.current;
    setDropdownOpen(false);
    setSelected(p);
    setHistory(null);
    setPage(1);
    setLoadingHistory(true);
    setError(null);
    try {
      const params = p.memberNo
        ? new URLSearchParams({ memberNo: p.memberNo })
        : new URLSearchParams({ name: p.nameTh, email: p.email });
      const res = await fetch(`/api/admin/registration-history?${params}`);
      const json = await res.json();
      if (seq !== historySeq.current) return;
      if (!json.success) throw new Error(json.error);
      setHistory(json.meetings);
    } catch (e) {
      if (seq === historySeq.current) setError(e instanceof Error && e.message ? e.message : 'โหลดประวัติการลงทะเบียนไม่สำเร็จ');
    } finally {
      if (seq === historySeq.current) setLoadingHistory(false);
    }
  };

  const handleQueryChange = (value: string) => {
    setQuery(value);
    setActiveIdx(0);
    if (!value.trim()) {
      searchSeq.current++;
      setPeople(null);
      setSearching(false);
      setSearchError(null);
      setDropdownOpen(false);
    } else {
      setDropdownOpen(true);
    }
  };

  // ค้นหาอัตโนมัติเมื่อหยุดพิมพ์
  useEffect(() => {
    const q = query.trim();
    if (!q) return;
    const seq = ++searchSeq.current;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/admin/registration-history?q=${encodeURIComponent(q)}`);
        const json = await res.json();
        if (seq !== searchSeq.current) return;
        if (!json.success) throw new Error(json.error);
        setSearchError(null);
        setPeople(json.people);
      } catch {
        if (seq === searchSeq.current) {
          setPeople([]);
          setSearchError('ค้นหาไม่สำเร็จ กรุณาลองใหม่');
        }
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [query]);

  // วางรายการผลค้นหาใต้ช่องค้นหา (ผ่าน portal เพื่อไม่ให้ถูกส่วนอื่นของหน้าบัง)
  const place = () => {
    const r = boxRef.current?.getBoundingClientRect();
    if (!r) return;
    const top = r.bottom + 6;
    setPos({ left: r.left, width: r.width, top, maxHeight: Math.max(160, Math.min(420, window.innerHeight - top - 12)) });
  };

  useLayoutEffect(() => {
    if (dropdownOpen) place();
  }, [dropdownOpen]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!popRef.current?.contains(t) && !boxRef.current?.contains(t)) setDropdownOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [dropdownOpen]);

  useEffect(() => {
    if (dropdownOpen) listRef.current?.querySelector<HTMLElement>(`[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, dropdownOpen]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const list = people || [];
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!dropdownOpen) setDropdownOpen(true);
      setActiveIdx((i) => Math.min(list.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (list[activeIdx]) openPerson(list[activeIdx]);
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
    }
  };

  const totalPages = history ? Math.max(1, Math.ceil(history.length / pageSize)) : 1;
  const currentPage = Math.min(page, totalPages);
  const pagedHistory = history?.slice((currentPage - 1) * pageSize, currentPage * pageSize) || [];

  const renderDropdownBody = () => {
    if (searchError) return <div className="px-4 py-3 text-xs text-rose-700">{searchError}</div>;
    if (!people) {
      return (
        <div className="flex items-center gap-2 px-4 py-3 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          กำลังค้นหา...
        </div>
      );
    }
    if (people.length === 0) {
      return <div className="px-4 py-3 text-xs text-slate-500">{searching ? 'กำลังค้นหา...' : 'ไม่พบบุคคลที่ตรงกับคำค้น'}</div>;
    }
    return (
      <ul ref={listRef} id="registration-history-results" role="listbox" className="overflow-y-auto py-1 min-h-0">
        {people.map((p, i) => {
          const isSel = selected?.key === p.key;
          return (
            <li
              key={p.key}
              data-idx={i}
              role="option"
              aria-selected={isSel}
              onMouseEnter={() => setActiveIdx(i)}
              onClick={() => openPerson(p)}
              className={`flex items-center gap-3 px-4 py-2.5 cursor-pointer ${i === activeIdx ? 'bg-blue-50' : ''}`}
            >
              <span className="w-14 shrink-0 text-xs font-black tabular-nums text-brand-600">{p.memberNo || '-'}</span>
              <span className="flex-1 min-w-0">
                <span className={`block text-sm truncate ${isSel ? 'font-black text-brand-600' : 'font-bold text-slate-900'}`}>
                  {p.nameTh}
                  {p.nameEn && <span className="ml-2 font-medium text-slate-500">{p.nameEn}</span>}
                </span>
                <span className="block text-[11px] text-slate-500 truncate">
                  {[p.memberNo ? null : 'บุคคลทั่วไป', p.email, p.workplace].filter(Boolean).join(' · ') || '-'}
                </span>
              </span>
              {isSel && <Check className="w-4 h-4 shrink-0 text-brand-600" />}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="space-y-5">
      <AdminPageHeader
        tab="registration-history"
        description="ค้นด้วยเลขสมาชิกหรือชื่อ-นามสกุล เพื่อดูว่าแต่ละรอบการประชุมลงทะเบียนอะไรไว้ ผ่านช่องทางใด และสถานะเป็นอย่างไร"
      />

      <div className="bg-gradient-to-br from-white to-blue-50/60 border border-blue-100 rounded-2xl shadow-sm p-4 sm:p-6">
        <label htmlFor="registration-history-search" className="block text-sm font-bold text-slate-800 mb-1">
          ค้นหาบุคคล
        </label>
        <p className="text-xs text-slate-500 mb-3">พิมพ์อย่างน้อยบางส่วนของเลขสมาชิกหรือชื่อ แล้วเลือกจากรายการที่แสดง</p>
        <div ref={boxRef} className="relative w-full max-w-3xl">
          <Search className="w-5 h-5 text-brand-600 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            id="registration-history-search"
            type="text"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            onFocus={() => {
              if (query.trim()) setDropdownOpen(true);
            }}
            onKeyDown={onKeyDown}
            placeholder="เลขสมาชิก หรือ ชื่อ-นามสกุล"
            role="combobox"
            aria-controls="registration-history-results"
            aria-expanded={dropdownOpen}
            aria-autocomplete="list"
            className="w-full h-14 pl-12 pr-12 text-base bg-white border-2 border-brand-600/25 rounded-2xl text-slate-900 placeholder:text-slate-400 shadow-sm hover:border-brand-600/45 focus:outline-none focus:ring-4 focus:ring-brand-600/15 focus:border-brand-600 transition"
          />
          {searching ? (
            <Loader2 className="w-5 h-5 text-brand-600 absolute right-4 top-1/2 -translate-y-1/2 animate-spin" />
          ) : (
            query && (
              <button
                type="button"
                onClick={() => {
                  handleQueryChange('');
                  inputRef.current?.focus();
                }}
                aria-label="ล้างคำค้นหา"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )
          )}
        </div>
      </div>

      {/* เปิดได้หลังผู้ใช้พิมพ์เท่านั้น จึงไม่ถูกเรนเดอร์ฝั่งเซิร์ฟเวอร์ */}
      {dropdownOpen &&
        pos &&
        createPortal(
          <div
            ref={popRef}
            style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, maxHeight: pos.maxHeight }}
            className="z-[9999] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
          >
            {people && people.length > 0 && (
              <div className="px-4 py-2 border-b border-slate-100 text-[11px] font-bold text-slate-500 shrink-0">
                พบ {people.length} คน
              </div>
            )}
            {renderDropdownBody()}
          </div>,
          document.body
        )}

      {!selected ? (
        <Panel>
          <EmptyState icon={History} title="ค้นหาแล้วเลือกบุคคลเพื่อดูประวัติการลงทะเบียน" />
        </Panel>
      ) : (
        <>
          <Panel icon={UserRound} title={selected.nameTh} description={selected.nameEn || undefined}>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2 text-xs text-slate-700">
              <div className="flex items-center gap-2">
                <Ticket className="w-4 h-4 text-slate-400" />
                {selected.memberNo ? `เลขสมาชิก ${selected.memberNo}` : 'บุคคลทั่วไป'}
                {selected.membershipStatus && <span className="text-slate-500">· {statusLabelTh(selected.membershipStatus)}</span>}
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="truncate">{selected.email || '-'}</span>
              </div>
              <div className="flex items-center gap-2">
                <Phone className="w-4 h-4 text-slate-400" />
                {selected.phone || '-'}
              </div>
              <div className="flex items-center gap-2 min-w-0">
                <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="truncate" title={selected.workplace}>
                  {selected.workplace || '-'}
                </span>
              </div>
            </div>
          </Panel>

          {loadingHistory ? (
            <Panel>
              <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin" />
                กำลังโหลดประวัติ...
              </div>
            </Panel>
          ) : error ? (
            <Panel>
              <EmptyState icon={History} title={error} />
            </Panel>
          ) : history && history.length === 0 ? (
            <Panel>
              <EmptyState icon={History} title="ยังไม่เคยลงทะเบียนการประชุม" />
            </Panel>
          ) : (
            history && (
              <div className="space-y-4">
                {pagedHistory.map((m) => (
                  <MeetingCard key={m.meetingId} meeting={m} />
                ))}
                <PaginationControls
                  currentPage={currentPage}
                  totalItems={history.length}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  onPageSizeChange={setPageSize}
                  pageSizeOptions={PAGE_SIZE_OPTIONS}
                  itemLabel="รอบการประชุม"
                />
              </div>
            )
          )}
        </>
      )}
    </div>
  );
}
