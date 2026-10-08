'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  CalendarDays,
  CheckCircle2,
  Clock,
  History,
  Loader2,
  Mail,
  Phone,
  Search,
  Ticket,
  UserRound,
  Users,
} from 'lucide-react';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import { EmptyState, Panel, SearchInput, Toolbar } from '@/components/admin/ui';
import { registrationStatusBadge, registrationStatusLabel } from '@/lib/registrationStatus';
import { statusLabelTh } from '@/lib/statusLabels';
import type {
  HistoryAttendance,
  HistoryMeeting,
  HistoryPerson,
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

function ProgramChips({ programs }: { programs: { id: string; name: string }[] }) {
  if (programs.length === 0) return <span className="text-xs text-slate-500">การประชุมหลัก</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {programs.map((p) => (
        <span key={p.id || p.name} className="px-2 py-0.5 rounded-md bg-blue-50 border border-blue-100 text-[11px] font-semibold text-[#0026b3]">
          {p.name || p.id}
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
              </div>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}

export function RegistrationHistoryPanel() {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<HistoryPerson[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<HistoryPerson | null>(null);
  const [history, setHistory] = useState<HistoryMeeting[] | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchSeq = useRef(0);
  const historySeq = useRef(0);

  const openPerson = async (p: HistoryPerson) => {
    const seq = ++historySeq.current;
    setSelected(p);
    setHistory(null);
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
    if (!value.trim()) {
      searchSeq.current++;
      setPeople(null);
      setSearching(false);
      setSearchError(null);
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
        // พบคนเดียว เปิดประวัติให้ทันที
        if (json.people.length === 1) openPerson(json.people[0]);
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

  return (
    <div className="space-y-5">
      <AdminPageHeader
        tab="registration-history"
        description="ค้นด้วยเลขสมาชิกหรือชื่อ-นามสกุล เพื่อดูว่าแต่ละรอบการประชุมลงทะเบียนอะไรไว้ ผ่านช่องทางใด และสถานะเป็นอย่างไร"
      />

      <Toolbar>
        <SearchInput value={query} onChange={handleQueryChange} placeholder="เลขสมาชิก หรือ ชื่อ-นามสกุล" className="lg:max-w-xl" />
        {searching && (
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            กำลังค้นหา...
          </span>
        )}
      </Toolbar>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] gap-5 items-start">
        <Panel title="ผลการค้นหา" icon={Search} padded={false}>
          {people === null ? (
            <EmptyState icon={Search} title="พิมพ์เลขสมาชิกหรือชื่อเพื่อค้นหา" />
          ) : searchError ? (
            <EmptyState icon={Search} title={searchError} />
          ) : people.length === 0 && !searching ? (
            <EmptyState icon={UserRound} title="ไม่พบบุคคลที่ตรงกับคำค้น" />
          ) : (
            <ul className="divide-y divide-slate-100 max-h-[70vh] overflow-y-auto">
              {people.map((p) => {
                const active = selected?.key === p.key;
                return (
                  <li key={p.key}>
                    <button
                      type="button"
                      onClick={() => openPerson(p)}
                      className={`w-full text-left px-4 py-3 transition cursor-pointer ${active ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-sm font-bold truncate ${active ? 'text-[#0026b3]' : 'text-slate-900'}`}>{p.nameTh}</span>
                        <span className="text-[11px] font-black text-slate-500 shrink-0 tabular-nums">
                          {p.memberNo || 'บุคคลทั่วไป'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">{p.email || p.workplace || '-'}</div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>

        <div className="space-y-4 min-w-0">
          {!selected ? (
            <Panel>
              <EmptyState icon={History} title="เลือกบุคคลเพื่อดูประวัติการลงทะเบียน" />
            </Panel>
          ) : (
            <>
              <Panel icon={UserRound} title={selected.nameTh} description={selected.nameEn || undefined}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700">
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
                    <span className="truncate">{selected.workplace || '-'}</span>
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
                history?.map((m) => <MeetingCard key={m.meetingId} meeting={m} />)
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
