'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, ClipboardList, Users } from 'lucide-react';
import {
  Card,
  EmptyNote,
  FilterBar,
  FilterField,
  Pagination,
  PersonName,
  SHOW_FILTERS_FROM,
  SearchInput,
  Select,
  baht,
  activeFilterCount,
  countOptions,
  formatThaiDate,
  matchesQuery,
  resultText,
  usePagedList,
} from '@/components/account/accountUi';
import { meetingsOf, type SponsorBill } from '@/components/account/sponsorTypes';
import { BillReceiptBadge, BillStatusBadge } from '@/components/account/BillBadges';

const time = (b: SponsorBill) => new Date(b.billDate).getTime();

const SORTS = {
  newest: { label: 'ส่งรายชื่อล่าสุดก่อน', compare: (a: SponsorBill, b: SponsorBill) => time(b) - time(a) },
  oldest: { label: 'ส่งรายชื่อเก่าสุดก่อน', compare: (a: SponsorBill, b: SponsorBill) => time(a) - time(b) },
  amount_desc: { label: 'ยอดเงินมากไปน้อย', compare: (a: SponsorBill, b: SponsorBill) => b.billAmount - a.billAmount || time(b) - time(a) },
  amount_asc: { label: 'ยอดเงินน้อยไปมาก', compare: (a: SponsorBill, b: SponsorBill) => a.billAmount - b.billAmount || time(b) - time(a) },
  meeting_asc: {
    label: 'ชื่อการประชุม A ถึง Z',
    compare: (a: SponsorBill, b: SponsorBill) => a.meetingName.localeCompare(b.meetingName, 'th') || time(b) - time(a),
  },
  people_desc: { label: 'จำนวนคนมากไปน้อย', compare: (a: SponsorBill, b: SponsorBill) => b.attendees.length - a.attendees.length || time(b) - time(a) },
} as const;
type SortKey = keyof typeof SORTS;

const DEFAULT_FILTERS = { query: '', meetingId: 'all', status: 'all', sort: 'newest' as SortKey };

/** ประวัติการลงทะเบียนแบบกลุ่มของบริษัท: หนึ่งแถวต่อหนึ่งรอบที่ส่งรายชื่อ ค้นหา กรอง เรียง และแบ่งหน้า */
export function SponsorHistory({ bills }: { bills: SponsorBill[] }) {
  const [openBill, setOpenBill] = useState<string | null>(null);
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const set = <K extends keyof typeof DEFAULT_FILTERS>(key: K, value: (typeof DEFAULT_FILTERS)[K]) => setFilters((f) => ({ ...f, [key]: value }));

  const meetings = useMemo(() => meetingsOf(bills), [bills]);
  const statusOptions = useMemo(() => countOptions(bills, (b) => b.billStatus, (b) => b.billStatusLabel), [bills]);
  // ลำดับที่ส่งรายชื่อ (รายการแรก = 1) คงเดิมไม่ว่าจะกรองหรือเรียงแบบใด
  const seqOf = useMemo(() => new Map([...bills].sort((a, b) => time(a) - time(b)).map((b, i) => [b.billNo, i + 1])), [bills]);
  const visible = useMemo(
    () =>
      bills
        .filter(
          (b) =>
            matchesQuery(filters.query, b.billNo, b.couponCode, b.meetingName, ...b.attendees.flatMap((a) => [a.name, a.nameEn, a.memberNo])) &&
            (filters.meetingId === 'all' || b.meetingId === filters.meetingId) &&
            (filters.status === 'all' || b.billStatus === filters.status)
        )
        .sort(SORTS[filters.sort].compare),
    [bills, filters]
  );
  const { anchorRef: listRef, ...pager } = usePagedList(visible, { pageSize: 10, resetKey: JSON.stringify(filters) });
  const isFiltered = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);

  return (
    <Card title="ประวัติการลงทะเบียน" icon={ClipboardList}>
      {bills.length === 0 ? (
        <EmptyNote>บริษัทยังไม่มีประวัติการลงทะเบียน</EmptyNote>
      ) : (
        <div className="space-y-4">
          {bills.length >= SHOW_FILTERS_FROM && (
            <FilterBar
              resultText={resultText(visible.length, bills.length)}
              onReset={isFiltered ? () => setFilters(DEFAULT_FILTERS) : undefined}
              activeCount={activeFilterCount(filters, DEFAULT_FILTERS)}
              pinned={
                <FilterField label="ค้นหา">
                  <SearchInput value={filters.query} onChange={(e) => set('query', e.target.value)} placeholder="ชื่อ เลขสมาชิก หรือเลขที่บิล" />
                </FilterField>
              }
            >
              {meetings.length > 1 && (
                <FilterField label="การประชุม">
                  <Select value={filters.meetingId} onChange={(e) => set('meetingId', e.target.value)}>
                    <option value="all">ทุกการประชุม</option>
                    {meetings.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </Select>
                </FilterField>
              )}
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
          {visible.length === 0 ? (
            <EmptyNote>ไม่พบรายการตามตัวกรอง</EmptyNote>
          ) : (
            <ol ref={listRef} className="space-y-3 scroll-mt-24">
              {pager.pageItems.map((bill) => {
                const open = openBill === bill.billNo;
                return (
                  <li key={bill.billNo} className="rounded-xl border border-slate-200 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setOpenBill(open ? null : bill.billNo)}
                      className="w-full text-left p-3.5 sm:p-4 flex items-start gap-3 hover:bg-slate-50 cursor-pointer"
                      aria-expanded={open}
                    >
                      <span className="w-8 h-8 rounded-full bg-blue-50 text-brand-600 text-sm font-black flex items-center justify-center shrink-0">
                        {seqOf.get(bill.billNo)}
                      </span>
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm sm:text-base font-bold text-slate-900">{bill.meetingName}</span>
                          <BillStatusBadge status={bill.billStatus} label={bill.billStatusLabel} />
                          <BillReceiptBadge status={bill.receipt} label={bill.receiptLabel} />
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs sm:text-sm text-slate-600">
                          <span>{formatThaiDate(bill.billDate, true)}</span>
                          <span>{bill.billType}</span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3.5 h-3.5" />
                            {bill.attendees.length} คน
                          </span>
                          <span className="font-semibold text-slate-800">{baht(bill.billAmount)}</span>
                          {bill.couponCode && <span>คูปอง {bill.couponCode}</span>}
                        </div>
                        <div className="text-xs text-slate-500">เลขที่บิล {bill.billNo}</div>
                      </div>
                      <ChevronDown className={`w-5 h-5 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
                    </button>
                    {open && (
                      <ul className="border-t border-slate-100 bg-slate-50/60 divide-y divide-slate-100">
                        {bill.attendees.map((a) => (
                          <li key={a.key} className="px-4 py-2.5 text-sm flex items-start gap-2">
                            <span className="w-6 text-right font-semibold text-slate-400 shrink-0">{a.seq}.</span>
                            <div className="min-w-0 space-y-0.5">
                              <PersonName name={a.name} nameEn={a.nameEn} size="sm" />
                              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600">
                                {a.memberNo && <span>เลขสมาชิก {a.memberNo}</span>}
                                <span>{a.programs || 'การประชุมหลัก'}</span>
                              </div>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
          <Pagination {...pager} />
        </div>
      )}
    </Card>
  );
}
