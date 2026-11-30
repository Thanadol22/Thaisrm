'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, CalendarDays, FileSpreadsheet, Filter, RotateCw, Users } from 'lucide-react';
import { Btn, CompanySelect, EmptyState, FilterSelect, IconBtn, SearchInput, SortSelect, Toolbar } from '@/components/admin/ui';
import { compareValues, sortAmountDesc, sortNameAsc, sortNewest, sortOldest, timeOf, useListSort, type SortOption } from '@/lib/listSort';
import { ExportDialog, type ExportColumn, type ExportFilter, type ExportSelections } from '@/components/admin/ExportDialog';
import type { ExportTone } from '@/lib/export/tableExport';
import { statusLabelTh } from '@/lib/statusLabels';
import { normalizeRegistrationStatus, registrationStatusBadge, REGISTRATION_STATUS, type RegistrationStatusKey, type RegistrationStatusTone } from '@/lib/registrationStatus';
import { BrandPagination, usePagedList } from '@/components/ui/brand';
import { countUniquePeople } from '@/lib/uniquePeople';
import { getPricingTone, PRICING_KIND_LABEL_TH, PRICING_TONE_CLASSES, type AttendeePricingKind } from '@/lib/attendeePricingReason';

interface RegistrationRow {
  key: string;
  billNo: string;
  slipId: string | null;
  billDate: string;
  billAmount: number;
  billCount: number;
  billStatus: string;
  billStatusLabel: string;
  billRegStatus: RegistrationStatusKey;
  billType: string;
  company: string;
  couponCode: string | null;
  meetingId: string;
  meetingName: string;
  seq: number;
  memberNo: string;
  name: string;
  email: string;
  phone: string;
  programs: string;
  format: string;
  isAddOn: boolean;
  isFellow: boolean;
  discount: number;
  netPrice: number;
  attendanceStatus: string | null;
  pricingKind?: AttendeePricingKind | null;
  pricingReason?: string | null;
}

const fmtMoney = (n: number) => n.toLocaleString('th-TH');
const fmtDate = (d: string) =>
  new Date(d).toLocaleString('th-TH', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });

// คอลัมน์ระดับบิล (รวมเซลล์ตามจำนวนผู้เข้าร่วมในบิล)
const BILL_COLS = ['เลขที่บิล', 'วันที่', 'บริษัท', 'งานประชุม', 'ประเภท', 'คูปอง', 'ยอดบิล', 'สถานะบิล'];
const PERSON_COLS = ['ลำดับ', 'เลขสมาชิก', 'ชื่อ-นามสกุล', 'อีเมล', 'โทรศัพท์', 'หลักสูตร', 'รูปแบบ', 'ส่วนลด', 'ยอดสุทธิ', 'เหตุผลของราคา', 'สถานะเข้างาน'];

const th = 'sticky top-0 z-10 bg-slate-100 border border-slate-300 px-2 py-1.5 text-[11px] font-bold text-slate-600 whitespace-nowrap text-left';
const td = 'border border-slate-200 px-2 py-1 align-top whitespace-nowrap';
/** ช่องข้อความยาว (หลักสูตร): ตัดบรรทัดได้ ไม่ล้นไปทับคอลัมน์ข้างเคียง */
const tdWrap = 'border border-slate-200 px-2 py-1 align-top whitespace-normal min-w-[260px] max-w-[360px]';

const TIER_WEIGHT: Record<string, number> = { Platinum: 1, Gold: 2, Silver: 3 };

/** sponsors: รายชื่อบริษัทตามลำดับในหน้าบริษัท ใช้เรียงตัวเลือกบริษัทตามเทียร์แล้วตามลำดับบริษัท */
/** เรียงตามค่าระดับบิล แล้วเลขที่บิล แถวของบิลเดียวกันจึงอยู่ติดกัน (รวมเซลล์ได้) */
const keepBillTogether = (o: SortOption<RegistrationRow>): SortOption<RegistrationRow> => ({
  ...o,
  compare: (a, b) => o.compare(a, b) || compareValues(a.billNo, b.billNo),
});

const REGISTRATION_SORTS = [
  sortNewest<RegistrationRow>((r) => timeOf(r.billDate)),
  sortOldest<RegistrationRow>((r) => timeOf(r.billDate)),
  sortNameAsc<RegistrationRow>((r) => r.company, 'ชื่อบริษัท ก–ฮ'),
  sortAmountDesc<RegistrationRow>((r) => r.billAmount, 'ยอดบิลมากสุด'),
].map(keepBillTogether);

export default function SponsorRegistrationsSheet({ sponsors = [] }: { sponsors?: { name: string; tier: string }[] }) {
  const [rows, setRows] = useState<RegistrationRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [company, setCompany] = useState('all');
  const [meeting, setMeeting] = useState('all');
  const [status, setStatus] = useState('all');
  const [isExportOpen, setIsExportOpen] = useState(false);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/sponsors/registrations');
      const json = await res.json();
      setRows(json.success && Array.isArray(json.data) ? json.data : []);
    } catch (err) {
      console.error('Failed to load sponsor registrations:', err);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRows();
  }, [fetchRows]);

  // ตรวจว่าบิลของบริษัทตรงกันทุกระบบ (พอร์ทัลบริษัท / ตรวจสลิป / สมุดรายได้ / คำขอใบเสร็จ)
  const [billIssues, setBillIssues] = useState<{ kind: string; sponsorName: string; billNo: string; message: string }[]>([]);
  useEffect(() => {
    fetch('/api/admin/sponsors/bill-check')
      .then((res) => res.json())
      .then((json) => setBillIssues(json.success && Array.isArray(json.issues) ? json.issues : []))
      .catch((err) => console.error('Failed to check sponsor bills:', err));
  }, []);

  const companyOptions = useMemo(() => {
    const order = new Map<string, { tier: number; index: number }>();
    sponsors.forEach((sp, index) => order.set(sp.name.toLowerCase().trim(), { tier: TIER_WEIGHT[sp.tier] ?? 4, index }));
    const rank = (name: string) => order.get(name.toLowerCase().trim()) ?? { tier: 4, index: 999 };
    return [...new Set(rows.map((r) => r.company))].sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      return ra.tier - rb.tier || ra.index - rb.index || a.localeCompare(b, 'th');
    });
  }, [rows, sponsors]);

  // เริ่มต้นที่บริษัทแรกตามลำดับเทียร์ (ยังเลือกทุกบริษัทได้จากตัวเลือก)
  const [companyInitialized, setCompanyInitialized] = useState(false);
  useEffect(() => {
    if (companyInitialized || companyOptions.length === 0 || sponsors.length === 0) return;
    setCompany(companyOptions[0]);
    setCompanyInitialized(true);
  }, [companyInitialized, companyOptions, sponsors.length]);
  const meetingOptions = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((r) => map.set(r.meetingId, r.meetingName));
    return [...map.entries()];
  }, [rows]);
  const statusOptions = useMemo(() => {
    const map = new Map<string, string>();
    rows.forEach((r) => map.set(r.billStatus, r.billStatusLabel.startsWith('ฟรี') ? 'ฟรี' : r.billStatusLabel));
    return [...map.entries()];
  }, [rows]);

  const matchesSearch = useCallback(
    (r: RegistrationRow) => {
      const s = search.trim().toLowerCase();
      if (!s) return true;
      return [r.billNo, r.company, r.memberNo, r.name, r.email, r.phone, r.couponCode, r.meetingName]
        .some((v) => v && v.toLowerCase().includes(s));
    },
    [search]
  );

  const { sort, sortProps } = useListSort('sponsor-registrations', REGISTRATION_SORTS);

  const filtered = useMemo(
    () =>
      sort(rows.filter((r) => {
        if (company !== 'all' && r.company !== company) return false;
        if (meeting !== 'all' && r.meetingId !== meeting) return false;
        if (status !== 'all' && r.billStatus !== status) return false;
        return matchesSearch(r);
      })),
    [rows, company, meeting, status, matchesSearch, sort]
  );

  // จำนวนแถวที่ต่อเนื่องของบิลเดียวกัน สำหรับรวมเซลล์คอลัมน์ระดับบิล
  const spans = useMemo(() => {
    const result: number[] = new Array(filtered.length).fill(0);
    for (let i = 0; i < filtered.length; ) {
      let j = i + 1;
      while (j < filtered.length && filtered[j].billNo === filtered[i].billNo) j++;
      result[i] = j - i;
      i = j;
    }
    return result;
  }, [filtered]);

  // แบ่งหน้าตามบิล (10 บิลต่อหน้า) ไม่ตัดคนในบิลเดียวกันไปคนละหน้า ลำดับแถวยังนับต่อเนื่องทั้งรายการ
  const billGroups = useMemo(
    () => filtered.flatMap((_, i) => (spans[i] > 0 ? [{ start: i, rows: filtered.slice(i, i + spans[i]) }] : [])),
    [filtered, spans]
  );
  const { anchorRef: sheetRef, ...pager } = usePagedList(billGroups, {
    pageSize: 10,
    resetKey: JSON.stringify([company, meeting, status, search, sortProps.value]),
  });
  const pageRows = pager.pageItems.flatMap((g) => g.rows.map((r, k) => ({ r, i: g.start + k })));

  const totals = useMemo(() => {
    const bills = new Map<string, number>();
    let net = 0;
    let discount = 0;
    filtered.forEach((r) => {
      bills.set(r.billNo, r.billAmount);
      net += r.netPrice;
      discount += r.discount;
    });
    return {
      bills: bills.size,
      billAmount: [...bills.values()].reduce((a, b) => a + b, 0),
      net,
      discount,
      companies: new Set(filtered.map((r) => r.company)).size,
      // คนเดียวกันที่อยู่หลายบิล (เช่น บิลลงเพิ่มหลักสูตร) นับครั้งเดียว
      people: countUniquePeople(filtered),
    };
  }, [filtered]);

  return (
    <div className="space-y-4">
      {billIssues.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 space-y-1" role="alert">
          <p className="font-bold">พบบิลบริษัทที่ข้อมูลไม่ตรงกัน {billIssues.length} รายการ กรุณาตรวจก่อนอนุมัติหรือออกใบเสร็จ</p>
          <ul className="list-disc pl-5 space-y-0.5 text-xs">
            {billIssues.map((i, n) => (
              <li key={`${i.kind}-${i.billNo}-${n}`} className="break-words">
                {i.sponsorName} · {i.billNo}: {i.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {isExportOpen && (
        <SponsorRegistrationsExport
          onClose={() => setIsExportOpen(false)}
          rows={rows}
          companies={companyOptions}
          meetings={meetingOptions}
          statuses={statusOptions}
          initial={{
            company: company === 'all' ? [] : [company],
            meeting: meeting === 'all' ? [] : [meeting],
            status: status === 'all' ? [] : [status],
          }}
          search={{ text: search, match: matchesSearch }}
        />
      )}
      <Toolbar
        search={
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="ค้นหาเลขที่บิล, บริษัท, ชื่อ, เลขสมาชิก หรืออีเมล..."
          />
        }
        sort={<SortSelect {...sortProps} />}
        actions={
          <>
            <Btn icon={FileSpreadsheet} variant="secondary" onClick={() => setIsExportOpen(true)} disabled={rows.length === 0}>
              ส่งออกข้อมูล
            </Btn>
            <IconBtn
              icon={RotateCw}
              label="รีเฟรชข้อมูล"
              tone="blue"
              onClick={fetchRows}
              className={`w-10 h-10 rounded-xl ${loading ? '[&_svg]:animate-spin' : ''}`}
            />
          </>
        }
        filters={
          <>
            <CompanySelect
              value={company}
              onChange={setCompany}
              allLabel="ทุกบริษัท"
              options={companyOptions.map((c) => ({ value: c, label: c }))}
            />
            <FilterSelect
              value={meeting}
              onChange={setMeeting}
              icon={CalendarDays}
              label="งานประชุม"
              options={[{ value: 'all', label: 'ทุกงานประชุม' }, ...meetingOptions.map(([id, name]) => ({ value: id, label: name }))]}
            />
            <FilterSelect
              value={status}
              onChange={setStatus}
              icon={Filter}
              label="สถานะบิล"
              options={[{ value: 'all', label: 'ทุกสถานะ' }, ...statusOptions.map(([k, l]) => ({ value: k, label: l }))]}
            />
          </>
        }
      />

      <div className="bg-white border border-slate-300 rounded-xl overflow-hidden shadow-xs">
        {/* แถบสรุปแบบแถบสถานะของสเปรดชีต */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-3 py-2 bg-slate-50 border-b border-slate-300 text-[11px] text-slate-600 font-semibold">
          <span className="inline-flex items-center gap-1.5 text-emerald-700">
            <FileSpreadsheet className="w-3.5 h-3.5" />
            ประวัติการลงทะเบียนของบริษัท
          </span>
          <span>{totals.bills.toLocaleString('th-TH')} บิล</span>
          <span>{totals.people.toLocaleString('th-TH')} ท่าน</span>
          <span>{totals.companies.toLocaleString('th-TH')} บริษัท</span>
          <span className="sm:ml-auto">ยอดบิลรวม {fmtMoney(totals.billAmount)} บาท</span>
        </div>

        {loading && rows.length === 0 ? (
          <div className="py-16 text-center text-xs text-slate-500 flex items-center justify-center gap-2.5">
            <RotateCw className="w-5 h-5 animate-spin text-blue-600" />
            <span>กำลังโหลดประวัติการลงทะเบียน...</span>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState icon={Users} title="ไม่พบประวัติการลงทะเบียนตามเงื่อนไขที่ค้นหา" />
        ) : (
          <>
          <div ref={sheetRef} className="overflow-auto max-h-[70vh]">
            <table className="border-collapse text-[12px] text-slate-800 min-w-full">
              <thead>
                <tr>
                  <th className={`${th} left-0 z-20 w-10 text-center bg-slate-200`}></th>
                  {BILL_COLS.map((c) => (
                    <th key={c} className={`${th} ${c === 'ยอดบิล' ? 'text-right' : ''}`}>{c}</th>
                  ))}
                  {PERSON_COLS.map((c) => (
                    <th key={c} className={`${th} ${c === 'ส่วนลด' || c === 'ยอดสุทธิ' ? 'text-right' : ''} ${c === 'ลำดับ' ? 'text-center' : ''}`}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pageRows.map(({ r, i }, n) => {
                  const span = spans[i];
                  const isBillStart = span > 0;
                  const billBg = isBillStart ? 'bg-white' : '';
                  return (
                    <tr key={r.key} className={`hover:bg-blue-50/60 ${isBillStart && n > 0 ? 'border-t-2 border-t-slate-300' : ''}`}>
                      <td className="sticky left-0 bg-slate-100 border border-slate-300 px-2 py-1 text-center text-[10px] font-semibold text-slate-400 tabular-nums">
                        {i + 1}
                      </td>
                      {isBillStart && (
                        <>
                          <td rowSpan={span} className={`${td} ${billBg} font-mono font-bold text-brand-600`}>{r.billNo}</td>
                          <td rowSpan={span} className={`${td} ${billBg} text-slate-600 tabular-nums`}>{fmtDate(r.billDate)}</td>
                          <td rowSpan={span} className={`${td} ${billBg} font-semibold max-w-[220px] truncate`} title={r.company}>{r.company}</td>
                          <td rowSpan={span} className={`${td} ${billBg} max-w-[200px] truncate`} title={r.meetingName}>{r.meetingName}</td>
                          <td rowSpan={span} className={`${td} ${billBg}`}>{r.billType}</td>
                          <td rowSpan={span} className={`${td} ${billBg} font-mono text-purple-700`}>{r.couponCode || '-'}</td>
                          <td rowSpan={span} className={`${td} ${billBg} text-right font-bold tabular-nums`}>{fmtMoney(r.billAmount)}</td>
                          <td rowSpan={span} className={`${td} ${billBg}`}>
                            <span className={`px-1.5 py-0.5 rounded border text-[11px] font-bold ${registrationStatusBadge(r.billRegStatus || 'pending')}`}>
                              {r.billStatusLabel}
                            </span>
                          </td>
                        </>
                      )}
                      <td className={`${td} text-center tabular-nums text-slate-500`}>{r.seq}</td>
                      <td className={`${td} font-mono font-bold text-blue-600`}>{r.memberNo || '-'}</td>
                      <td className={`${td} font-semibold`}>
                        {r.name}
                      </td>
                      <td className={`${td} text-slate-600`}>{r.email || '-'}</td>
                      <td className={`${td} text-slate-600 tabular-nums`}>{r.phone || '-'}</td>
                      <td className={tdWrap} title={r.isFellow ? `${r.programs} - ราคา fellow` : r.programs}>
                        <div className="flex items-start gap-1.5">
                          {r.isFellow && (
                            <span className="shrink-0 px-1.5 py-px rounded bg-lime-50 text-lime-800 border border-lime-200 text-[10px] font-bold whitespace-nowrap">
                              ราคา fellow
                            </span>
                          )}
                          <span className="min-w-0 break-words">{r.programs || '-'}</span>
                        </div>
                      </td>
                      <td className={td}>{r.format || '-'}</td>
                      <td className={`${td} text-right tabular-nums text-slate-600`}>{r.discount ? fmtMoney(r.discount) : '-'}</td>
                      <td className={`${td} text-right tabular-nums font-semibold`}>{fmtMoney(r.netPrice)}</td>
                      <td className={td} title={r.pricingReason || undefined}>
                        {r.pricingKind ? (
                          <span className={`px-1.5 py-0.5 rounded border text-[11px] font-bold whitespace-nowrap ${PRICING_TONE_CLASSES[getPricingTone(r.pricingKind)].badge}`}>
                            {PRICING_KIND_LABEL_TH[r.pricingKind]}
                          </span>
                        ) : '-'}
                      </td>
                      <td className={td}>
                        {(() => {
                          const key = normalizeRegistrationStatus(r.attendanceStatus);
                          if (!key) return '-';
                          return (
                            <span className={`px-1.5 py-0.5 rounded border text-[11px] font-bold whitespace-nowrap ${registrationStatusBadge(key)}`}>
                              {statusLabelTh(key)}
                            </span>
                          );
                        })()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-100 font-bold text-slate-700">
                  <td className="sticky left-0 bg-slate-200 border border-slate-300 px-2 py-1.5"></td>
                  <td colSpan={6} className="border border-slate-300 px-2 py-1.5">
                    รวม {totals.bills.toLocaleString('th-TH')} บิล
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{fmtMoney(totals.billAmount)}</td>
                  <td colSpan={8} className="border border-slate-300 px-2 py-1.5">
                    {totals.people.toLocaleString('th-TH')} ท่าน
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{fmtMoney(totals.discount)}</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">{fmtMoney(totals.net)}</td>
                  <td className="border border-slate-300 px-2 py-1.5"></td>
                  <td className="border border-slate-300 px-2 py-1.5"></td>
                </tr>
              </tfoot>
            </table>
          </div>
          <BrandPagination {...pager} itemLabel="บิล" className="rounded-none border-0 border-t border-slate-200 px-4 sm:px-6 py-4" />
          </>
        )}
      </div>
    </div>
  );
}

/* ─── ส่งออกประวัติการลงทะเบียนของบริษัท ─────────────────────────────────── */

const REG_TONE: Record<RegistrationStatusTone, ExportTone> = {
  amber: 'amber',
  sky: 'blue',
  emerald: 'green',
  orange: 'amber',
  teal: 'teal',
  rose: 'red',
  slate: 'slate',
};
const regTone = (key?: RegistrationStatusKey | null): ExportTone => REG_TONE[REGISTRATION_STATUS[key || 'pending']?.tone || 'slate'];

function SponsorRegistrationsExport({
  onClose,
  rows,
  companies,
  meetings,
  statuses,
  initial,
  search,
}: {
  onClose: () => void;
  rows: RegistrationRow[];
  companies: string[];
  meetings: [string, string][];
  statuses: [string, string][];
  initial: ExportSelections;
  search: { text: string; match: (r: RegistrationRow) => boolean };
}) {
  const formats = [...new Set(rows.map((r) => r.format).filter(Boolean))];
  const filters: ExportFilter<RegistrationRow>[] = [
    { id: 'company', label: 'บริษัท', display: 'dropdown', allLabel: 'ทุกบริษัท', options: companies.map((c) => ({ value: c, label: c })), test: (r, v) => r.company === v },
    { id: 'meeting', label: 'รอบการประชุม', display: 'dropdown', multi: true, allLabel: 'ทุกรอบ', options: meetings.map(([id, name]) => ({ value: id, label: name })), test: (r, v) => r.meetingId === v },
    { id: 'status', label: 'สถานะบิล', multi: true, allLabel: 'ทุกสถานะ', options: statuses.map(([k, l]) => ({ value: k, label: l })), test: (r, v) => r.billStatus === v },
    { id: 'format', label: 'รูปแบบการเข้าร่วม', allLabel: 'ทุกรูปแบบ', options: formats.map((f) => ({ value: f, label: f })), test: (r, v) => r.format === v },
  ];

  const text = (v?: string | null) => ({ text: v || '-' });
  const money = (n: number) => ({ text: fmtMoney(n || 0), num: n || 0 });
  const columns: ExportColumn<RegistrationRow>[] = [
    { key: 'no', label: 'ลำดับ', width: 7, align: 'center', locked: true, cell: (_, i) => ({ text: String(i + 1), num: i + 1 }) },
    { key: 'billNo', label: 'เลขที่บิล', width: 16, cell: (r) => text(r.billNo) },
    { key: 'billDate', label: 'วันที่', width: 18, cell: (r) => text(r.billDate ? fmtDate(r.billDate) : '') },
    { key: 'company', label: 'บริษัท', width: 26, wrap: true, cell: (r) => text(r.company) },
    { key: 'meeting', label: 'งานประชุม', width: 30, wrap: true, defaultOn: false, cell: (r) => text(r.meetingName) },
    { key: 'billType', label: 'ประเภท', width: 14, defaultOn: false, cell: (r) => text(r.billType) },
    { key: 'coupon', label: 'คูปอง', width: 14, defaultOn: false, cell: (r) => text(r.couponCode) },
    { key: 'billAmount', label: 'ยอดบิล', width: 13, align: 'right', numFmt: '#,##0', defaultOn: false, cell: (r) => money(r.billAmount) },
    { key: 'billStatus', label: 'สถานะบิล', width: 20, align: 'center', cell: (r) => ({ text: r.billStatusLabel || '-', tone: regTone(r.billRegStatus) }) },
    { key: 'memberNo', label: 'เลขสมาชิก', width: 12, cell: (r) => text(r.memberNo) },
    { key: 'name', label: 'ชื่อ-นามสกุล', width: 28, locked: true, cell: (r) => text(r.name) },
    { key: 'email', label: 'อีเมล', width: 28, cell: (r) => text(r.email) },
    { key: 'phone', label: 'โทรศัพท์', width: 15, cell: (r) => text(r.phone) },
    { key: 'programs', label: 'หลักสูตร', width: 40, wrap: true, cell: (r) => text(r.isFellow ? `${r.programs} - ราคา fellow` : r.programs) },
    { key: 'format', label: 'รูปแบบ', width: 14, align: 'center', cell: (r) => text(r.format) },
    { key: 'discount', label: 'ส่วนลด', width: 12, align: 'right', numFmt: '#,##0', defaultOn: false, cell: (r) => money(r.discount) },
    { key: 'netPrice', label: 'ยอดสุทธิ', width: 12, align: 'right', numFmt: '#,##0', cell: (r) => money(r.netPrice) },
    { key: 'pricing', label: 'เหตุผลของราคา', width: 20, defaultOn: false, cell: (r) => text(r.pricingKind ? PRICING_KIND_LABEL_TH[r.pricingKind] : '') },
    {
      key: 'attendance',
      label: 'สถานะเข้างาน',
      width: 18,
      align: 'center',
      cell: (r) => {
        if (!r.attendanceStatus) return { text: '-' };
        const key = normalizeRegistrationStatus(r.attendanceStatus);
        return { text: statusLabelTh(r.attendanceStatus), tone: key ? regTone(key) : undefined };
      },
    },
  ];

  const stats = (list: RegistrationRow[]) => {
    const bills = new Set(list.map((r) => r.billNo));
    return [
      { label: 'จำนวนบิล', value: bills.size, tone: 'blue' as const },
      { label: 'บริษัท', value: new Set(list.map((r) => r.company)).size, tone: 'violet' as const },
      { label: 'ยอดสุทธิ บาท', value: list.reduce((s, r) => s + r.netPrice, 0), tone: 'green' as const },
      { label: 'ส่วนลดรวม บาท', value: list.reduce((s, r) => s + r.discount, 0), tone: 'amber' as const },
    ];
  };

  const tables = (list: RegistrationRow[]) => {
    const byCompany = new Map<string, { bills: Set<string>; rows: RegistrationRow[]; net: number }>();
    list.forEach((r) => {
      const c = byCompany.get(r.company) || { bills: new Set<string>(), rows: [], net: 0 };
      c.bills.add(r.billNo);
      c.rows.push(r);
      c.net += r.netPrice;
      byCompany.set(r.company, c);
    });
    const data = [...byCompany.entries()].map(([name, c]) => [name, c.bills.size, countUniquePeople(c.rows), c.net]);
    return [
      {
        title: 'แยกตามบริษัท',
        headers: ['บริษัท', 'จำนวนบิล', 'ผู้เข้าร่วม คน', 'ยอดสุทธิ บาท'],
        rows: data,
        total: ['รวม', new Set(list.map((r) => r.billNo)).size, [...byCompany.values()].reduce((t, c) => t + countUniquePeople(c.rows), 0), list.reduce((s, r) => s + r.netPrice, 0)],
      },
    ];
  };

  return (
    <ExportDialog
      onClose={onClose}
      title="ประวัติการลงทะเบียนของบริษัท"
      rows={rows}
      rowKey={(r) => r.key}
      filters={filters}
      initial={initial}
      search={search}
      columns={columns}
      stats={stats}
      tables={tables}
      charts={(list) => {
        const companies = [...new Set(list.map((r) => r.company))];
        return [
          { title: 'ผู้เข้าร่วมแยกตามบริษัท', unit: 'คน', bars: companies.map((c) => ({ label: c, value: countUniquePeople(list.filter((r) => r.company === c)) })) },
          { title: 'ยอดสุทธิแยกตามบริษัท', unit: 'บาท', bars: companies.map((c) => ({ label: c, value: list.filter((r) => r.company === c).reduce((t, r) => t + r.netPrice, 0), tone: 'teal' as const })) },
        ];
      }}
      fileSlug="sponsor_registrations"
      sheetName="ประวัติลงทะเบียนบริษัท"
      unit="คน"
    />
  );
}
