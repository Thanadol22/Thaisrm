'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Ban, Banknote, Building2, CalendarDays, CheckCircle2, Clock, FileSpreadsheet, Layers, ListChecks, RotateCcw, RotateCw, Tag, Wallet } from 'lucide-react';
import { AdminPageHeader, HeaderButton } from './AdminPageHeader';
import { Btn, EmptyState, FilterSelect, StatCard, StatGrid, Toolbar } from './ui';
import { RevenueBucketModal } from './RevenueBucketModal';
import { ExportDialog, type ExportColumn, type ExportFilter, type ExportSelections } from './ExportDialog';
import type { ExportSummaryTable, ExportTone } from '@/lib/export/tableExport';
import {
  REVENUE_BUCKET,
  REVENUE_CATEGORY,
  REVENUE_CATEGORY_KEYS,
  REVENUE_PRICE_KIND,
  REVENUE_PRICE_KIND_KEYS,
  REVENUE_STATUS,
  type RevenueBucket,
  type RevenueStatus,
} from '@/lib/revenueStatus';
import type { RevenueLedgerEntry, RevenueLedgerPerson } from '@/lib/services/revenueLedgerService';

/* ─── สมุดรายได้: สรุปรายได้ของทุกช่องทางในที่เดียว (รายละเอียดรายบิลรายคนอยู่ในไฟล์ส่งออก) ───
 * สถานะ ประเภท และเหตุผลของราคามาจากเกณฑ์กลาง lib/revenueStatus.ts
 * ชุดเดียวกับรายงานรายได้ ยอดรวมรายบริษัท และพอร์ทัลบริษัท ตัวเลขทุกหน้าจึงตรงกัน
 */

const MONEY_BUCKETS = ['received', 'outstanding', 'review', 'void'] as const;
type MoneyBucket = (typeof MONEY_BUCKETS)[number];
const LEDGER_STATUSES = (Object.keys(REVENUE_STATUS) as RevenueStatus[]).filter((s) => REVENUE_STATUS[s].bucket !== 'hidden');

const BUCKET_CARD: Record<MoneyBucket, { icon: React.ElementType; tone: 'green' | 'amber' | 'rose' | 'slate' }> = {
  received: { icon: CheckCircle2, tone: 'green' },
  outstanding: { icon: Wallet, tone: 'rose' },
  review: { icon: Clock, tone: 'amber' },
  void: { icon: Ban, tone: 'slate' },
};
const BUCKET_EXPORT_TONE: Record<RevenueBucket, ExportTone> = { received: 'green', outstanding: 'violet', review: 'amber', void: 'slate', hidden: 'slate' };

const baht = (n: number) => `฿${n.toLocaleString('th-TH')}`;
const dateTime = (iso: string) => new Date(iso).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' });

type Money = Record<MoneyBucket, number>;
const zeroMoney = (): Money => ({ received: 0, outstanding: 0, review: 0, void: 0 });
const moneyOf = (list: { bucket: RevenueBucket; amount: number }[]) => {
  const m = zeroMoney();
  list.forEach((e) => {
    if (e.bucket !== 'hidden') m[e.bucket] += e.amount;
  });
  return m;
};
/** ยอดลงทะเบียนที่มีผล (ไม่นับบิลไม่อนุมัติและยกเลิก) */
const activeTotal = (m: Money) => m.received + m.outstanding + m.review;

/** แถวรายคนสำหรับไฟล์ส่งออก (ยอดสุทธิรายคนรวมกันเท่ายอดบิล) */
interface PersonRow {
  key: string;
  entry: RevenueLedgerEntry;
  person: RevenueLedgerPerson;
  seq: number;
}

export function RevenueLedgerPanel() {
  const [data, setData] = useState<RevenueLedgerEntry[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [meetingId, setMeetingId] = useState('all');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('all');
  const [companyId, setCompanyId] = useState('all');
  const [priceKind, setPriceKind] = useState('all');
  const [isExportOpen, setIsExportOpen] = useState(false);
  /** การ์ดที่เปิดดูรายการบิลจริง */
  const [openCard, setOpenCard] = useState<'all' | MoneyBucket | null>(null);

  const fetchLedger = async (): Promise<{ data?: RevenueLedgerEntry[]; error?: string }> => {
    try {
      const json = await (await fetch('/api/admin/revenue/ledger')).json();
      return json.success && Array.isArray(json.data) ? { data: json.data } : { error: json.error || 'โหลดสมุดรายได้ไม่สำเร็จ' };
    } catch {
      return { error: 'โหลดสมุดรายได้ไม่สำเร็จ' };
    }
  };
  const applyResult = (r: { data?: RevenueLedgerEntry[]; error?: string }) => {
    if (r.data) setData(r.data);
    setError(r.error || '');
  };

  const load = () => {
    setLoading(true);
    fetchLedger()
      .then(applyResult)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let alive = true;
    fetchLedger().then((r) => alive && applyResult(r));
    return () => {
      alive = false;
    };
  }, []);

  const entries = useMemo(() => data || [], [data]);

  const meetingOptions = useMemo(() => {
    const map = new Map<string, string>();
    entries.forEach((e) => map.set(e.meetingId, e.meetingName));
    return [...map].map(([value, label]) => ({ value, label }));
  }, [entries]);

  const companyOptions = useMemo(() => {
    const map = new Map<string, string>();
    entries.forEach((e) => e.companyName && map.set(e.companyId || `name:${e.companyName}`, e.companyName));
    return [...map].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'th'));
  }, [entries]);

  const companyKey = (e: RevenueLedgerEntry) => (e.companyName ? e.companyId || `name:${e.companyName}` : '');

  // ตัวกรองทุกตัวยกเว้นกลุ่มยอดเงิน (การ์ดสรุปแสดงยอดของทุกกลุ่มตามตัวกรองอื่น)
  const scoped = useMemo(() => {
    return entries.filter((e) => {
      if (meetingId !== 'all' && e.meetingId !== meetingId) return false;
      if (category !== 'all' && e.category !== category) return false;
      if (status !== 'all' && e.status !== status) return false;
      if (companyId !== 'all' && companyKey(e) !== companyId) return false;
      if (priceKind !== 'all' && !e.persons.some((p) => p.priceKind === priceKind)) return false;
      return true;
    });
  }, [entries, meetingId, category, status, companyId, priceKind]);

  const money = useMemo(() => moneyOf(scoped), [scoped]);
  const countOf = (b: MoneyBucket) => scoped.filter((e) => e.bucket === b).length;
  const peopleActive = useMemo(() => scoped.filter((e) => e.bucket !== 'void').reduce((s, e) => s + e.people, 0), [scoped]);

  // สรุปตามประเภทรายได้
  const byCategory = useMemo(
    () =>
      REVENUE_CATEGORY_KEYS.map((k) => {
        const list = scoped.filter((e) => e.category === k);
        return { key: k, label: REVENUE_CATEGORY[k].th, bills: list.filter((e) => e.bucket !== 'void').length, money: moneyOf(list) };
      }).filter((r) => r.bills > 0 || r.money.void > 0),
    [scoped]
  );

  const hasFilters = meetingId !== 'all' || category !== 'all' || status !== 'all' || companyId !== 'all' || priceKind !== 'all';
  const resetFilters = () => {
    setMeetingId('all');
    setCategory('all');
    setStatus('all');
    setCompanyId('all');
    setPriceKind('all');
  };

  const th = 'py-2.5 px-3 text-[11px] font-bold text-slate-500 whitespace-nowrap';

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <AdminPageHeader
        tab="revenue-ledger"
        description="สรุปรายได้จากทุกช่องทางในที่เดียว แยกประเภท สถานะการเงิน และเหตุผลของราคา ใช้เกณฑ์เดียวกับรายงานทุกหน้าและพอร์ทัลบริษัท ส่งออกรายละเอียดรายคนได้"
        actions={
          <>
            <HeaderButton icon={FileSpreadsheet} onClick={() => setIsExportOpen(true)} disabled={!data}>
              ส่งออกข้อมูล
            </HeaderButton>
            <HeaderButton icon={RotateCw} onClick={load} disabled={loading} title="รีเฟรชข้อมูล">
              รีเฟรช
            </HeaderButton>
          </>
        }
      />

      {isExportOpen && (
        <LedgerExportDialog
          onClose={() => setIsExportOpen(false)}
          entries={entries}
          meetingOptions={meetingOptions}
          companyOptions={companyOptions}
          companyKey={companyKey}
          initial={{
            meeting: meetingId === 'all' ? [] : [meetingId],
            category: category === 'all' ? [] : [category],
            company: companyId === 'all' ? [] : [companyId],
          }}
        />
      )}

      {openCard && (
        <RevenueBucketModal
          title={openCard === 'all' ? 'ยอดลงทะเบียนทั้งหมด' : REVENUE_BUCKET[openCard].th}
          hint={openCard === 'all' ? 'ไม่รวมบิลไม่อนุมัติและยกเลิก' : REVENUE_BUCKET[openCard].hint}
          entries={scoped.filter((e) => (openCard === 'all' ? e.bucket !== 'void' : e.bucket === openCard))}
          onClose={() => setOpenCard(null)}
        />
      )}

      <StatGrid cols={5}>
        <StatCard
          label="ยอดลงทะเบียนทั้งหมด"
          value={baht(activeTotal(money))}
          hint={`${scoped.filter((e) => e.bucket !== 'void').length.toLocaleString()} บิล · ${peopleActive.toLocaleString()} คน`}
          icon={Banknote}
          tone="blue"
          active
          onClick={() => setOpenCard('all')}
        />
        {MONEY_BUCKETS.map((b) => (
          <StatCard
            key={b}
            label={REVENUE_BUCKET[b].th}
            value={baht(money[b])}
            hint={`${countOf(b).toLocaleString()} บิล · ${REVENUE_BUCKET[b].hint}`}
            icon={BUCKET_CARD[b].icon}
            tone={BUCKET_CARD[b].tone}
            onClick={() => setOpenCard(b)}
          />
        ))}
      </StatGrid>

      <Toolbar
        actions={
          hasFilters && (
            <Btn variant="ghost" icon={RotateCcw} onClick={resetFilters}>
              ล้างตัวกรอง
            </Btn>
          )
        }
        filters={
          <>
            <FilterSelect value={meetingId} onChange={setMeetingId} icon={CalendarDays} label="รอบประชุม" options={[{ value: 'all', label: 'ทุกรอบประชุม' }, ...meetingOptions]} />
            <FilterSelect
              value={category}
              onChange={setCategory}
              icon={Layers}
              label="ประเภทรายได้"
              options={[{ value: 'all', label: 'ทุกประเภท' }, ...REVENUE_CATEGORY_KEYS.map((k) => ({ value: k, label: REVENUE_CATEGORY[k].th }))]}
            />
            <FilterSelect
              value={status}
              onChange={setStatus}
              icon={ListChecks}
              label="สถานะ"
              options={[{ value: 'all', label: 'ทุกสถานะ' }, ...LEDGER_STATUSES.map((s) => ({ value: s, label: REVENUE_STATUS[s].th }))]}
            />
            <FilterSelect value={companyId} onChange={setCompanyId} icon={Building2} label="บริษัท" options={[{ value: 'all', label: 'ทุกบริษัทและรายบุคคล' }, ...companyOptions]} />
            <FilterSelect
              value={priceKind}
              onChange={setPriceKind}
              icon={Tag}
              label="เหตุผลของราคา"
              options={[{ value: 'all', label: 'ทุกเหตุผลของราคา' }, ...REVENUE_PRICE_KIND_KEYS.map((k) => ({ value: k, label: REVENUE_PRICE_KIND[k] }))]}
            />
          </>
        }
      />

      {(error || !data) && (
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs">
          <EmptyState icon={Layers} title={error ? 'โหลดข้อมูลไม่สำเร็จ' : 'กำลังโหลดสมุดรายได้...'} description={error || undefined} />
        </div>
      )}

      {/* ─── สรุปตามประเภทรายได้ ─── */}
      {byCategory.length > 0 && (
        <div className="bg-white border border-slate-200/90 rounded-2xl shadow-xs overflow-hidden">
          <div className="px-4 sm:px-5 py-3 border-b border-slate-100 flex items-center gap-2">
            <Layers className="w-4 h-4 text-brand-600" />
            <h3 className="text-sm font-extrabold text-slate-900">สรุปตามประเภทรายได้</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b border-slate-200">
                <tr>
                  <th className={th}>ประเภท</th>
                  <th className={`${th} text-center`}>บิล</th>
                  {MONEY_BUCKETS.map((b) => (
                    <th key={b} className={`${th} text-right`}>{REVENUE_BUCKET[b].th}</th>
                  ))}
                  <th className={`${th} text-right`}>ยอดลงทะเบียน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {byCategory.map((r) => (
                  <tr key={r.key} className="hover:bg-slate-50/60 cursor-pointer" onClick={() => setCategory(category === r.key ? 'all' : r.key)}>
                    <td className="py-2.5 px-3 font-semibold text-slate-800">{r.label}</td>
                    <td className="py-2.5 px-3 text-center tabular-nums text-slate-600">{r.bills}</td>
                    {MONEY_BUCKETS.map((b) => (
                      <td key={b} className={`py-2.5 px-3 text-right tabular-nums ${r.money[b] ? (b === 'void' ? 'text-slate-500 line-through' : 'font-bold text-slate-800') : 'text-slate-300'}`}>
                        {r.money[b] ? baht(r.money[b]) : '-'}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-right tabular-nums font-black text-slate-900">{baht(activeTotal(r.money))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-brand-50/60 border-t-2 border-brand-200 font-black">
                  <td className="py-3 px-3 text-slate-900">รวม</td>
                  <td className="py-3 px-3 text-center tabular-nums">{byCategory.reduce((s, r) => s + r.bills, 0)}</td>
                  {MONEY_BUCKETS.map((b) => (
                    <td key={b} className="py-3 px-3 text-right tabular-nums">{baht(money[b])}</td>
                  ))}
                  <td className="py-3 px-3 text-right tabular-nums text-brand-700">{baht(activeTotal(money))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      <p className="text-[11px] text-slate-500 text-pretty">
        รับเงินแล้ว = อนุมัติและมีสลิปโอนจริง · ค้างชำระ = ชำระภายหลังที่ยังไม่แนบสลิป · รอตรวจสอบ = ยังไม่อนุมัติหรือแนบสลิปแล้วรอตรวจยอด ·
        บิลไม่อนุมัติและยกเลิกไม่นับเป็นรายได้ · รายการลงเพิ่มที่รวมยอดเข้าบิลเดิมแล้วไม่แสดงซ้ำ · กดการ์ดเพื่อดูรายการบิล
      </p>
    </div>
  );
}

/* ─── ส่งออกสมุดรายได้: แถวละ 1 คน (ยอดสุทธิรายคนรวมกันเท่ายอดบิล) ใช้เทียบยอดกับบริษัท ─── */

function LedgerExportDialog({
  onClose,
  entries,
  meetingOptions,
  companyOptions,
  companyKey,
  initial,
}: {
  onClose: () => void;
  entries: RevenueLedgerEntry[];
  meetingOptions: { value: string; label: string }[];
  companyOptions: { value: string; label: string }[];
  companyKey: (e: RevenueLedgerEntry) => string;
  initial: ExportSelections;
}) {
  const rows: PersonRow[] = useMemo(
    () => entries.flatMap((entry) => entry.persons.map((person, i) => ({ key: `${entry.slipId}_${i}`, entry, person, seq: i + 1 }))),
    [entries]
  );

  const filters: ExportFilter<PersonRow>[] = [
    { id: 'meeting', label: 'รอบประชุม', display: 'dropdown', multi: true, allLabel: 'ทุกรอบ', options: meetingOptions, test: (r, v) => r.entry.meetingId === v },
    {
      id: 'bucket',
      label: 'สถานะการเงิน',
      multi: true,
      allLabel: 'ทุกสถานะ',
      options: MONEY_BUCKETS.map((b) => ({ value: b, label: REVENUE_BUCKET[b].th })),
      test: (r, v) => r.entry.bucket === v,
    },
    {
      id: 'category',
      label: 'ประเภทรายได้',
      multi: true,
      allLabel: 'ทุกประเภท',
      options: REVENUE_CATEGORY_KEYS.map((k) => ({ value: k, label: REVENUE_CATEGORY[k].th })),
      test: (r, v) => r.entry.category === v,
    },
    { id: 'company', label: 'บริษัท', display: 'dropdown', multi: true, allLabel: 'ทุกบริษัทและรายบุคคล', options: companyOptions, test: (r, v) => companyKey(r.entry) === v },
    {
      id: 'price',
      label: 'เหตุผลของราคา',
      display: 'dropdown',
      multi: true,
      allLabel: 'ทุกเหตุผล',
      options: REVENUE_PRICE_KIND_KEYS.map((k) => ({ value: k, label: REVENUE_PRICE_KIND[k] })),
      test: (r, v) => r.person.priceKind === v,
    },
  ];

  const text = (v?: string | null) => ({ text: v || '-' });
  const amountCell = (n: number) => ({ text: n.toLocaleString('th-TH'), num: n });
  const columns: ExportColumn<PersonRow>[] = [
    { key: 'no', label: 'ลำดับ', width: 7, align: 'center', locked: true, cell: (_, i) => ({ text: String(i + 1), num: i + 1 }) },
    { key: 'date', label: 'วันที่ส่งบิล', width: 16, cell: (r) => text(dateTime(r.entry.createdAt)) },
    { key: 'bill', label: 'เลขบิล', width: 18, locked: true, cell: (r) => text(r.entry.ticketCode || r.entry.slipId) },
    { key: 'meeting', label: 'การประชุม', width: 24, wrap: true, cell: (r) => text(r.entry.meetingName) },
    { key: 'category', label: 'ประเภทรายได้', width: 20, cell: (r) => text(r.entry.categoryLabel) },
    { key: 'company', label: 'บริษัท', width: 24, wrap: true, cell: (r) => text(r.entry.companyName) },
    { key: 'payer', label: 'ผู้ส่งบิล', width: 22, defaultOn: false, cell: (r) => text(r.entry.payerName) },
    { key: 'seq', label: 'ลำดับในบิล', width: 9, align: 'center', defaultOn: false, cell: (r) => ({ text: String(r.seq), num: r.seq }) },
    { key: 'name', label: 'ชื่อผู้ลงทะเบียน', width: 26, locked: true, cell: (r) => text(r.person.name) },
    { key: 'memberNo', label: 'เลขสมาชิก', width: 12, cell: (r) => text(r.person.memberNo) },
    { key: 'programs', label: 'รายการ', width: 34, wrap: true, cell: (r) => text(r.person.programs) },
    { key: 'original', label: 'ราคา บาท', width: 12, align: 'right', numFmt: '#,##0', cell: (r) => amountCell(r.person.originalPrice) },
    { key: 'discount', label: 'ส่วนลด บาท', width: 12, align: 'right', numFmt: '#,##0', cell: (r) => amountCell(r.person.discount) },
    { key: 'net', label: 'สุทธิ บาท', width: 12, align: 'right', numFmt: '#,##0', locked: true, cell: (r) => amountCell(r.person.netPrice) },
    { key: 'priceKind', label: 'เหตุผลของราคา', width: 26, wrap: true, cell: (r) => text(r.person.priceLabel) },
    { key: 'priceReason', label: 'รายละเอียดเหตุผล', width: 40, wrap: true, defaultOn: false, cell: (r) => text(r.person.priceReason) },
    { key: 'billAmount', label: 'ยอดบิล บาท', width: 13, align: 'right', numFmt: '#,##0', defaultOn: false, cell: (r) => amountCell(r.entry.amount) },
    {
      key: 'bucket',
      label: 'สถานะการเงิน',
      width: 16,
      align: 'center',
      locked: true,
      cell: (r) => ({ text: REVENUE_BUCKET[r.entry.bucket].th, tone: BUCKET_EXPORT_TONE[r.entry.bucket] }),
    },
    { key: 'status', label: 'สถานะบิล', width: 22, cell: (r) => text(REVENUE_STATUS[r.entry.status].th) },
    { key: 'coupon', label: 'คูปอง', width: 14, defaultOn: false, cell: (r) => text(r.entry.couponCode) },
    { key: 'note', label: 'หมายเหตุ', width: 30, wrap: true, defaultOn: false, cell: (r) => text(r.entry.note) },
  ];

  const sumBucket = (list: PersonRow[], b: MoneyBucket) => list.filter((r) => r.entry.bucket === b).reduce((s, r) => s + r.person.netPrice, 0);
  const stats = (list: PersonRow[]) => [
    ...MONEY_BUCKETS.map((b) => ({ label: `${REVENUE_BUCKET[b].th} บาท`, value: sumBucket(list, b), tone: BUCKET_EXPORT_TONE[b] })),
    { label: 'จำนวนบิล', value: new Set(list.map((r) => r.entry.slipId)).size },
  ];

  const tables = (list: PersonRow[]): ExportSummaryTable[] => {
    const byCat = REVENUE_CATEGORY_KEYS.map((k) => {
      const rs = list.filter((r) => r.entry.category === k);
      return [REVENUE_CATEGORY[k].th, ...MONEY_BUCKETS.map((b) => sumBucket(rs, b))];
    }).filter((r) => r.slice(1).some((v) => Number(v) > 0));
    const byPrice = REVENUE_PRICE_KIND_KEYS.map((k) => {
      const rs = list.filter((r) => r.person.priceKind === k && r.entry.bucket !== 'void');
      return [REVENUE_PRICE_KIND[k], rs.length, rs.reduce((s, r) => s + r.person.netPrice, 0)];
    }).filter((r) => Number(r[1]) > 0);
    const headers = ['ประเภทรายได้', ...MONEY_BUCKETS.map((b) => REVENUE_BUCKET[b].th)];
    return [
      { title: 'สรุปตามประเภทรายได้', headers, rows: byCat, total: ['รวม', ...MONEY_BUCKETS.map((b) => sumBucket(list, b))] },
      { title: 'สรุปตามเหตุผลของราคา ไม่นับบิลไม่อนุมัติและยกเลิก', headers: ['เหตุผลของราคา', 'คน', 'ยอดสุทธิ บาท'], rows: byPrice },
    ];
  };

  return (
    <ExportDialog
      onClose={onClose}
      title="สมุดรายได้"
      subtitle="แถวละ 1 คน ยอดสุทธิรายคนรวมกันเท่ายอดบิล"
      rows={rows}
      rowKey={(r) => r.key}
      filters={filters}
      initial={initial}
      columns={columns}
      sorts={[
        { id: 'newest', label: 'ล่าสุดก่อน', compare: (a, b) => b.entry.createdAt.localeCompare(a.entry.createdAt) || a.seq - b.seq },
        { id: 'oldest', label: 'เก่าสุดก่อน', compare: (a, b) => a.entry.createdAt.localeCompare(b.entry.createdAt) || a.seq - b.seq },
        { id: 'company', label: 'ตามบริษัท', compare: (a, b) => (a.entry.companyName || 'ฮ').localeCompare(b.entry.companyName || 'ฮ', 'th') || a.entry.createdAt.localeCompare(b.entry.createdAt) || a.seq - b.seq },
      ]}
      stats={stats}
      tables={tables}
      fileSlug="revenue_ledger"
      sheetName="สมุดรายได้"
      unit="คน"
    />
  );
}
