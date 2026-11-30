'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, Building2, CalendarDays, CheckCircle2, Clock, Layers, Receipt, RotateCw } from 'lucide-react';
import { AdminPageHeader, HeaderButton } from '@/components/admin/AdminPageHeader';
import { CompanySelect, EmptyState, FilterSelect, Segmented, SortSelect, StatCard, StatGrid, Toolbar, SearchInput } from '@/components/admin/ui';
import { BrandPagination, usePagedList } from '@/components/ui/brand';
import { sortAmountDesc, sortCountDesc, sortCustom, sortNameAsc, useListSort } from '@/lib/listSort';
import type { CompanyBill, CompanyRevenue, CompanyRevenueItem } from '@/lib/services/companyRevenueService';
import { REVENUE_BUCKET, revenueBucketBadge } from '@/lib/revenueStatus';

type Money = { received: number; payLater: number; review: number; total: number };

interface ItemRow extends Money {
  key: string;
  name: string;
  meetingName: string;
  kind: CompanyRevenueItem['kind'];
  people: number;
}

interface CompanyRow extends Money {
  id: string;
  name: string;
  tier: string | null;
  bills: number;
  people: number;
  meetingCount: number;
  items: ItemRow[];
  billRows: BillRow[];
  quotaPeople: number;
}

const COMPANY_SORTS = [
  // ลำดับจากระบบ: ระดับสปอนเซอร์ แล้วชื่อบริษัท
  sortCustom<CompanyRow>('tier', 'ระดับสปอนเซอร์', () => 0),
  sortAmountDesc<CompanyRow>((r) => r.total),
  sortCountDesc<CompanyRow>((r) => r.people),
  sortAmountDesc<CompanyRow>((r) => r.payLater, 'ค้างชำระมากสุด', 'paylater-desc'),
  sortNameAsc<CompanyRow>((r) => r.name),
];

interface BillRow extends CompanyBill {
  meetingName: string;
}

type ViewMode = 'bill' | 'program';

const BILL_STATE: Record<CompanyBill['state'], { label: string; cls: string }> = {
  received: { label: REVENUE_BUCKET.received.th, cls: revenueBucketBadge('received') },
  payLater: { label: REVENUE_BUCKET.outstanding.th, cls: revenueBucketBadge('outstanding') },
  review: { label: REVENUE_BUCKET.review.th, cls: revenueBucketBadge('review') },
};

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' });

const KIND_LABEL: Record<CompanyRevenueItem['kind'], string> = {
  main: 'Main Program',
  workshop: 'Workshop',
  membership: 'สมาชิก',
  format_change: 'ค่าธรรมเนียม',
  adjustment: 'ส่วนต่าง',
  unassigned: 'ไม่ระบุ',
  quota: 'โควต้า',
};

const KIND_TONE: Record<CompanyRevenueItem['kind'], string> = {
  main: 'bg-blue-100 text-brand-600',
  workshop: 'bg-emerald-100 text-emerald-800',
  membership: 'bg-violet-100 text-violet-800',
  format_change: 'bg-slate-100 text-slate-600',
  adjustment: 'bg-amber-100 text-amber-800',
  unassigned: 'bg-slate-100 text-slate-600',
  quota: 'bg-sky-100 text-sky-800',
};

const baht = (n: number) => `฿${n.toLocaleString('th-TH')}`;
const zero = (): Money => ({ received: 0, payLater: 0, review: 0, total: 0 });
const add = (a: Money, b: Money) => {
  a.received += b.received;
  a.payLater += b.payLater;
  a.review += b.review;
  a.total += b.total;
};

function MoneyCell({ value, tone }: { value: number; tone: 'received' | 'payLater' | 'review' | 'total' }) {
  if (value === 0) return <span className="text-slate-300">-</span>;
  const cls =
    tone === 'payLater' ? 'text-rose-700' : tone === 'review' ? 'text-amber-700' : tone === 'total' ? 'text-slate-900 font-black' : 'text-emerald-700';
  return <span className={`tabular-nums font-bold ${cls}`}>{baht(value)}</span>;
}

export function CompanyRevenuePanel() {
  const [data, setData] = useState<CompanyRevenue[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [meetingId, setMeetingId] = useState('all');
  const [companyId, setCompanyId] = useState('all');
  const [search, setSearch] = useState('');
  const [view, setView] = useState<ViewMode>('bill');

  const load = async () => {
    try {
      setLoading(true);
      setError('');
      const res = await fetch('/api/admin/sponsors/revenue');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) setData(json.data);
      else setError(json.error || 'โหลดข้อมูลไม่สำเร็จ');
    } catch {
      setError('โหลดข้อมูลไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const meetingOptions = useMemo(() => {
    const map = new Map<string, string>();
    data.forEach((c) => c.meetings.forEach((m) => map.set(m.meetingId, m.meetingName)));
    return [...map].map(([value, label]) => ({ value, label }));
  }, [data]);

  const { sort, sortProps } = useListSort('company-revenue', COMPANY_SORTS);

  const rows = useMemo<CompanyRow[]>(() => {
    const q = search.trim().toLowerCase();
    return sort(data
      .filter((c) => (companyId === 'all' || c.id === companyId) && (!q || c.name.toLowerCase().includes(q)))
      .map((c) => {
        const meetings = c.meetings.filter((m) => meetingId === 'all' || m.meetingId === meetingId);
        const row: CompanyRow = {
          id: c.id, name: c.name, tier: c.tier, bills: 0, people: 0, meetingCount: meetings.length, items: [], billRows: [], quotaPeople: 0, ...zero(),
        };
        meetings.forEach((m) => {
          row.bills += m.bills;
          row.people += m.people;
          add(row, m);
          m.items.forEach((i) => row.items.push({ ...i, key: `${m.meetingId}_${i.key}`, meetingName: m.meetingName }));
          (m.billList || []).forEach((b) => row.billRows.push({ ...b, meetingName: m.meetingName }));
          row.quotaPeople += m.items.find((i) => i.kind === 'quota')?.people || 0;
        });
        return row;
      })
      .filter((r) => r.meetingCount > 0));
  }, [data, meetingId, companyId, search, sort]);

  const totals = useMemo(() => {
    const t = { ...zero(), bills: 0, people: 0 };
    rows.forEach((r) => {
      add(t, r);
      t.bills += r.bills;
      t.people += r.people;
    });
    return t;
  }, [rows]);

  // แบ่งหน้าตามบริษัท 10 บริษัทต่อหน้า แถวรวมด้านล่างยังรวมทุกบริษัทตามตัวกรอง
  const { anchorRef: listRef, ...pager } = usePagedList(rows, {
    pageSize: 10,
    resetKey: JSON.stringify([meetingId, companyId, search, sortProps.value]),
  });

  const showMeetingName = meetingId === 'all' && meetingOptions.length > 1;
  const th = 'py-2.5 px-3 text-[11px] font-bold text-slate-500 whitespace-nowrap';

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <AdminPageHeader
        tab="company-revenue"
        description="ยอดเงินของแต่ละบริษัท แยกตามรอบประชุมและรายการที่ลงทะเบียน ใช้เกณฑ์เดียวกับสมุดรายได้และพอร์ทัลบริษัท"
        actions={
          <HeaderButton icon={RotateCw} onClick={load} disabled={loading} title="รีเฟรชข้อมูล">
            รีเฟรช
          </HeaderButton>
        }
      />

      <StatGrid cols={4}>
        <StatCard label="ยอดรวมทั้งหมด" value={baht(totals.total)} hint={`${rows.length} บริษัท · ${totals.bills} บิล · ${totals.people} คน`} icon={Banknote} tone="blue" active />
        <StatCard label={REVENUE_BUCKET.received.th} value={baht(totals.received)} hint={REVENUE_BUCKET.received.hint} icon={CheckCircle2} tone="green" />
        <StatCard label={REVENUE_BUCKET.outstanding.th} value={baht(totals.payLater)} hint={REVENUE_BUCKET.outstanding.hint} icon={Receipt} tone="rose" />
        <StatCard label={REVENUE_BUCKET.review.th} value={baht(totals.review)} hint={REVENUE_BUCKET.review.hint} icon={Clock} tone="amber" />
      </StatGrid>

      <Toolbar
        search={<SearchInput value={search} onChange={setSearch} placeholder="ค้นหาชื่อบริษัท..." />}
        sort={<SortSelect {...sortProps} />}
        actions={
          <Segmented<ViewMode>
            value={view}
            onChange={setView}
            options={[
              { id: 'bill', label: 'ตามบิล', icon: Receipt },
              { id: 'program', label: 'ตามหลักสูตร', icon: Layers },
            ]}
          />
        }
        filters={
          <>
            <FilterSelect
              value={meetingId}
              onChange={setMeetingId}
              icon={CalendarDays}
              label="รอบประชุม"
              options={[{ value: 'all', label: 'ทุกรอบประชุม' }, ...meetingOptions]}
            />
            <CompanySelect
              value={companyId}
              onChange={setCompanyId}
              allLabel="ทุกบริษัท"
              options={data.map((c) => ({ value: c.id, label: c.name }))}
            />
          </>
        }
      />

      <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
        {error ? (
          <EmptyState icon={Building2} title="โหลดข้อมูลไม่สำเร็จ" description={error} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Building2} title={loading ? 'กำลังคำนวณยอด...' : 'ไม่พบยอดของบริษัทตามตัวกรอง'} />
        ) : (
          <>
          <div ref={listRef} className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className={th}>{view === 'bill' ? 'บริษัท / บิล' : 'บริษัท / รายการที่ลงทะเบียน'}</th>
                  <th className={`${th} text-center`}>ผู้ลงทะเบียน</th>
                  <th className={`${th} text-right`}>{REVENUE_BUCKET.received.th}</th>
                  <th className={`${th} text-right`}>{REVENUE_BUCKET.outstanding.th}</th>
                  <th className={`${th} text-right`}>{REVENUE_BUCKET.review.th}</th>
                  <th className={`${th} text-right`}>ยอดรวม</th>
                </tr>
              </thead>
              {pager.pageItems.map((r) => (
                <tbody key={r.id} className="border-b border-slate-200">
                  <tr className="bg-slate-50/70">
                    <td className="py-3 px-3">
                      <div className="font-extrabold text-slate-900 flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-brand-600 shrink-0" />
                        {r.name}
                        {r.tier && <span className="text-[10px] font-bold text-slate-500 bg-white border border-slate-200 px-1.5 py-0.5 rounded">{r.tier}</span>}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 pl-6">
                        {r.bills} บิล{meetingId === 'all' ? ` · ${r.meetingCount} รอบประชุม` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center font-bold text-slate-900 tabular-nums">{r.people} คน</td>
                    <td className="py-3 px-3 text-right"><MoneyCell value={r.received} tone="received" /></td>
                    <td className="py-3 px-3 text-right"><MoneyCell value={r.payLater} tone="payLater" /></td>
                    <td className="py-3 px-3 text-right"><MoneyCell value={r.review} tone="review" /></td>
                    <td className="py-3 px-3 text-right"><MoneyCell value={r.total} tone="total" /></td>
                  </tr>
                  {view === 'bill' && r.billRows.map((b) => (
                    <tr key={b.slipId} className="hover:bg-blue-50/30">
                      <td className="py-2.5 px-3 pl-9">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-[11px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                            {b.ticketCode || b.slipId.slice(0, 8)}
                          </span>
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${BILL_STATE[b.state].cls}`}>{BILL_STATE[b.state].label}</span>
                          <span className="text-[11px] text-slate-400">{shortDate(b.createdAt)}</span>
                        </div>
                        {b.lines.length > 0 && (
                          <div className="text-[11px] text-slate-500 mt-1">{b.lines.map((l) => `${l.name} ${l.people} คน`).join(' · ')}</div>
                        )}
                        {showMeetingName && <div className="text-[11px] text-slate-400 mt-0.5">{b.meetingName}</div>}
                      </td>
                      <td className="py-2.5 px-3 text-center text-slate-600 tabular-nums">{b.people} คน</td>
                      <td className="py-2.5 px-3 text-right"><MoneyCell value={b.state === 'received' ? b.amount : 0} tone="received" /></td>
                      <td className="py-2.5 px-3 text-right"><MoneyCell value={b.state === 'payLater' ? b.amount : 0} tone="payLater" /></td>
                      <td className="py-2.5 px-3 text-right"><MoneyCell value={b.state === 'review' ? b.amount : 0} tone="review" /></td>
                      <td className="py-2.5 px-3 text-right text-slate-700 tabular-nums">{b.amount ? baht(b.amount) : '-'}</td>
                    </tr>
                  ))}
                  {view === 'bill' && r.quotaPeople > 0 && (
                    <tr>
                      <td className="py-2 px-3 pl-9">
                        <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${KIND_TONE.quota}`}>{KIND_LABEL.quota}</span>
                        <span className="font-semibold text-slate-800 ml-2">ใช้โควต้าบริษัท ไม่มีบิล</span>
                      </td>
                      <td className="py-2 px-3 text-center text-slate-600 tabular-nums">{r.quotaPeople} คน</td>
                      <td colSpan={4} className="py-2 px-3 text-right text-slate-300">-</td>
                    </tr>
                  )}
                  {view === 'program' && r.items.map((i) => (
                    <tr key={i.key} className="hover:bg-blue-50/30">
                      <td className="py-2 px-3 pl-9">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${KIND_TONE[i.kind]}`}>{KIND_LABEL[i.kind]}</span>
                          <span className="font-semibold text-slate-800">{i.name}</span>
                        </div>
                        {showMeetingName && <div className="text-[11px] text-slate-400 mt-0.5">{i.meetingName}</div>}
                      </td>
                      <td className="py-2 px-3 text-center text-slate-600 tabular-nums">{i.people} คน</td>
                      <td className="py-2 px-3 text-right"><MoneyCell value={i.received} tone="received" /></td>
                      <td className="py-2 px-3 text-right"><MoneyCell value={i.payLater} tone="payLater" /></td>
                      <td className="py-2 px-3 text-right"><MoneyCell value={i.review} tone="review" /></td>
                      <td className="py-2 px-3 text-right text-slate-700 tabular-nums">{i.total ? baht(i.total) : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
              <tfoot>
                <tr className="bg-gradient-to-r from-blue-50/80 to-indigo-50/80 border-t-2 border-brand-600/30 font-black">
                  <td className="py-3.5 px-3 text-slate-900">รวมทุกบริษัท ({rows.length} บริษัท)</td>
                  <td className="py-3.5 px-3 text-center text-slate-900 tabular-nums">{totals.people} คน</td>
                  <td className="py-3.5 px-3 text-right"><MoneyCell value={totals.received} tone="received" /></td>
                  <td className="py-3.5 px-3 text-right"><MoneyCell value={totals.payLater} tone="payLater" /></td>
                  <td className="py-3.5 px-3 text-right"><MoneyCell value={totals.review} tone="review" /></td>
                  <td className="py-3.5 px-3 text-right text-base text-brand-600 tabular-nums">{baht(totals.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          <BrandPagination {...pager} itemLabel="บริษัท" className="rounded-none border-0 border-t border-slate-100 bg-slate-50/70 px-4 sm:px-6 py-4" />
          </>
        )}
      </div>
      <p className="text-[11px] text-slate-500">
        {view === 'bill'
          ? 'แสดงยอดเต็มของแต่ละบิล ตรงกับหน้าตรวจสอบการชำระเงิน จำนวนคนของบริษัทนับคนไม่ซ้ำ คนเดียวลงหลายหลักสูตรนับครั้งเดียว'
          : 'บิลกลุ่มที่ไม่ได้บันทึกราคารายคน ระบบแบ่งยอดบิลจริงลงแต่ละหลักสูตรตามสัดส่วนราคาตั้ง ยอดในแต่ละหลักสูตรจึงอาจไม่ตรงกับบิลใดบิลหนึ่ง แต่ยอดรวมของบริษัทตรงกับยอดบิลทุกบาท'}
      </p>
    </div>
  );
}
