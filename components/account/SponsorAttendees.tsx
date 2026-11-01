'use client';

import React, { useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Clock, Users, XCircle } from 'lucide-react';
import { registrationStatusBadge, registrationStatusLabel } from '@/lib/registrationStatus';
import type { CheckinSlotStatus } from '@/lib/services/sponsorCheckinService';
import {
  Card,
  activeFilterCount,
  compareEnglishName,
  compareThaiName,
  EmptyNote,
  FilterBar,
  FilterField,
  Pagination,
  PersonName,
  SHOW_FILTERS_FROM,
  SearchInput,
  Select,
  formatThaiDate,
  matchesQuery,
  resultText,
  usePagedList,
} from '@/components/account/accountUi';
import { meetingsOf, type SponsorBill, type SponsorBillAttendee } from '@/components/account/sponsorTypes';

const SLOT_STYLE: Record<CheckinSlotStatus, { Icon: React.ElementType; icon: string; text: string; suffix: string }> = {
  checked: { Icon: CheckCircle2, icon: 'text-emerald-600', text: 'text-slate-800', suffix: '' },
  missed: { Icon: XCircle, icon: 'text-rose-500', text: 'text-slate-500', suffix: 'ไม่ได้เช็คอิน' },
  upcoming: { Icon: Clock, icon: 'text-slate-400', text: 'text-slate-500', suffix: 'ยังไม่ถึงวันงาน' },
};

/** หัวข้อซ้าย ข้อมูลขวา แบบเดียวกับหน้าประวัติของสมาชิก (มือถือเรียงบนลงล่าง) */
function LabeledRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[7rem_1fr] gap-0.5 sm:gap-3">
      <span className="text-xs sm:text-sm font-semibold text-slate-500">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** การเช็คอินรายหลักสูตรรายวัน บรรทัดละรายการ แสดงทุกวันที่ต้องเช็คอินตามหลักสูตรที่ลง รวมวันที่ไม่ได้เช็คอิน */
function CheckinDetail({ checkin }: { checkin: SponsorBillAttendee['checkin'] }) {
  const slots = checkin?.slots || [];
  return (
    <>
      {slots.length > 0 ? (
        <ul className="space-y-1 text-sm">
          {slots.map((s, i) => {
            const style = SLOT_STYLE[s.status];
            return (
              <li key={i} className={`flex items-start gap-1.5 ${style.text}`}>
                <style.Icon className={`w-4 h-4 shrink-0 mt-0.5 ${style.icon}`} />
                <span className="min-w-0 break-words">
                  {s.programName} {s.date} {s.status === 'checked' ? s.time : <span className="font-semibold whitespace-nowrap">{style.suffix}</span>}
                </span>
              </li>
            );
          })}
        </ul>
      ) : checkin?.legacyCheckinTime ? (
        <span className="flex items-start gap-1.5 text-sm text-slate-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          เช็คอินแล้ว {checkin.legacyCheckinTime}
        </span>
      ) : (
        <span className="text-sm text-slate-500">ไม่ต้องเช็คอินหน้างาน</span>
      )}
    </>
  );
}

const hasCheckedIn = (c: SponsorBillAttendee['checkin']) => Boolean(c && (c.checkedCount > 0 || c.legacyCheckinTime));

type Entry = SponsorBillAttendee & { bill: SponsorBill };

/** คนเดียวกัน: เลขสมาชิก หรืออีเมลเมื่อไม่ใช่สมาชิก (ไม่มีทั้งคู่ใช้ชื่อ) */
const personKey = (r: Entry) => {
  const no = String(r.memberNo || '').trim().replace(/^0+/, '');
  if (no) return `m:${no}`;
  const mail = String(r.email || '').trim().toLowerCase();
  return mail ? `e:${mail}` : `n:${r.name.trim()}`;
};

type Person = { key: string; name: string; nameEn: string; memberNo: string; lastDate: number };
type CheckinFilter = 'all' | 'checked' | 'not_checked';

const SORTS = {
  recent: { label: 'ลงทะเบียนล่าสุดก่อน', compare: (a: Person, b: Person) => b.lastDate - a.lastDate || a.name.localeCompare(b.name, 'th') },
  name_en_asc: { label: 'ชื่ออังกฤษ A ถึง Z', compare: compareEnglishName },
  name_en_desc: { label: 'ชื่ออังกฤษ Z ถึง A', compare: (a: Person, b: Person) => compareEnglishName(b, a) },
  name_th_asc: { label: 'ชื่อไทย ก ถึง ฮ', compare: compareThaiName },
  member_no: {
    label: 'เลขสมาชิกน้อยไปมาก',
    // ไม่ใช่สมาชิกอยู่ท้ายรายการ
    compare: (a: Person, b: Person) => (Number(a.memberNo) || Infinity) - (Number(b.memberNo) || Infinity) || a.name.localeCompare(b.name, 'th'),
  },
} as const;
type SortKey = keyof typeof SORTS;

const DEFAULT_FILTERS = { query: '', meetingId: 'all', checkin: 'all' as CheckinFilter, sort: 'recent' as SortKey };

/**
 * รายชื่อทุกคนที่บริษัทส่งลงทะเบียน (ไม่รวมบิลที่ถูกส่งกลับ)
 * ชื่อแต่ละคนแสดงครั้งเดียว ใต้ชื่อแยกตามการประชุมที่ลง: หลักสูตรที่ลงและการเช็คอินของงานนั้น
 */
export function SponsorAttendees({ bills }: { bills: SponsorBill[] }) {
  const meetings = useMemo(() => meetingsOf(bills), [bills]);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const set = <K extends keyof typeof DEFAULT_FILTERS>(key: K, value: (typeof DEFAULT_FILTERS)[K]) => setFilters((f) => ({ ...f, [key]: value }));
  const { meetingId, query, checkin: checkinFilter } = filters;

  const entries = useMemo(
    () =>
      bills
        .filter((b) => b.billStatus !== 'rejected' && b.billType !== 'สมัครสมาชิก' && (meetingId === 'all' || b.meetingId === meetingId))
        .flatMap((b) => b.attendees.map((a): Entry => ({ ...a, bill: b }))),
    [bills, meetingId]
  );

  const people = useMemo(() => {
    const meetingOrder = new Map(meetings.map((m, i) => [m.id, i]));
    const byPerson = new Map<string, Entry[]>();
    for (const e of entries) {
      if (checkinFilter !== 'all' && (checkinFilter === 'checked') !== hasCheckedIn(e.checkin)) continue;
      const key = personKey(e);
      byPerson.set(key, [...(byPerson.get(key) || []), e]);
    }
    return [...byPerson.entries()]
      .map(([key, list]) => {
        // งานล่าสุดก่อน และในงานเดียวกันใช้บิลล่าสุดก่อน
        const sorted = [...list].sort(
          (a, b) =>
            (meetingOrder.get(a.bill.meetingId) ?? 0) - (meetingOrder.get(b.bill.meetingId) ?? 0) ||
            new Date(b.bill.billDate).getTime() - new Date(a.bill.billDate).getTime()
        );
        const latest = sorted[0];
        return {
          key,
          name: latest.name,
          nameEn: sorted.find((e) => e.nameEn)?.nameEn || '',
          memberNo: sorted.find((e) => e.memberNo)?.memberNo || '',
          email: sorted.find((e) => e.email)?.email || '',
          phone: sorted.find((e) => e.phone)?.phone || '',
          entries: sorted,
          lastDate: Math.max(...sorted.map((e) => new Date(e.bill.billDate).getTime())),
        };
      })
      .filter((p) => matchesQuery(query, p.name, p.nameEn, p.memberNo, p.email, p.phone))
      .sort(SORTS[filters.sort].compare);
  }, [entries, meetings, query, checkinFilter, filters.sort]);
  const totalPeople = useMemo(() => new Set(bills.filter((b) => b.billStatus !== 'rejected' && b.billType !== 'สมัครสมาชิก').flatMap((b) => b.attendees.map((a) => personKey({ ...a, bill: b })))).size, [bills]);
  const { anchorRef: listRef, ...pager } = usePagedList(people, { pageSize: 10, resetKey: JSON.stringify(filters) });
  const isFiltered = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);

  return (
    <Card title="รายชื่อผู้ที่ลงทะเบียน" icon={Users}>
      <div className="space-y-4">
        {totalPeople >= SHOW_FILTERS_FROM && (
          <FilterBar
            resultText={resultText(people.length, totalPeople, 'คน')}
            onReset={isFiltered ? () => setFilters(DEFAULT_FILTERS) : undefined}
            activeCount={activeFilterCount(filters, DEFAULT_FILTERS)}
            pinned={
              <FilterField label="ค้นหา">
                <SearchInput value={query} onChange={(e) => set('query', e.target.value)} placeholder="ชื่อ เลขสมาชิก อีเมล โทร" />
              </FilterField>
            }
          >
            {meetings.length > 1 && (
              <FilterField label="การประชุม">
                <Select value={meetingId} onChange={(e) => set('meetingId', e.target.value)}>
                  <option value="all">ทุกการประชุม</option>
                  {meetings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </Select>
              </FilterField>
            )}
            <FilterField label="การเช็คอิน">
              <Select value={checkinFilter} onChange={(e) => set('checkin', e.target.value as CheckinFilter)}>
                <option value="all">ทุกสถานะเช็คอิน</option>
                <option value="checked">เช็คอินแล้ว</option>
                <option value="not_checked">ยังไม่เช็คอิน</option>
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

        {people.length === 0 ? (
          <EmptyNote>{totalPeople === 0 ? 'บริษัทยังไม่มีผู้ลงทะเบียน' : 'ไม่พบรายชื่อตามตัวกรอง'}</EmptyNote>
        ) : (
          <ol ref={listRef} className="divide-y divide-slate-100 border border-slate-200 rounded-xl scroll-mt-24">
            {pager.pageItems.map((p, idx) => (
              <li key={p.key} className="p-3 sm:p-4 flex gap-3">
                <span className="w-7 text-right text-sm font-bold text-slate-400 shrink-0">{pager.offset + idx + 1}.</span>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="space-y-1">
                    <PersonName name={p.name} nameEn={p.nameEn} />
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
                      {p.memberNo && <span>เลขสมาชิก {p.memberNo}</span>}
                      {p.email && <span className="break-all">{p.email}</span>}
                      {p.phone && <span>{p.phone}</span>}
                    </div>
                  </div>
                  {p.entries.map((e) => (
                    <div key={`${e.bill.billNo}-${e.key}`} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <CalendarDays className="w-4 h-4 text-brand-600 shrink-0" />
                        <span className="text-sm font-bold text-slate-900">{e.bill.meetingName}</span>
                        {e.attendanceStatus && (
                          <span className={`px-2 py-0.5 rounded-md border text-xs font-bold ${registrationStatusBadge(e.attendanceStatus)}`}>
                            {registrationStatusLabel(e.attendanceStatus)}
                          </span>
                        )}
                        <span className="ml-auto text-xs text-slate-500">ส่งรายชื่อ {formatThaiDate(e.bill.billDate)}</span>
                      </div>
                      <LabeledRow label="หลักสูตรที่ลง">
                        <span className="text-sm text-slate-800">{e.programs || 'การประชุมหลัก'}</span>
                      </LabeledRow>
                      <LabeledRow label="การเช็คอิน">
                        <CheckinDetail checkin={e.checkin} />
                      </LabeledRow>
                    </div>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        )}
        <Pagination {...pager} itemLabel="คน" />
      </div>
    </Card>
  );
}
