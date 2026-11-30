'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, CalendarDays, CheckCircle2, Clock, FileClock, Layers, RotateCw } from 'lucide-react';
import { AdminPageHeader, HeaderButton } from '@/components/admin/AdminPageHeader';
import { EmptyState, FilterSelect, SearchInput, Segmented, SortSelect, StatCard, StatGrid, Toolbar } from '@/components/admin/ui';
import { BrandBadge, BrandPagination, usePagedList } from '@/components/ui/brand';
import { sortAmountDesc, sortNameAsc, sortNewest, sortOldest, timeOf, useListSort } from '@/lib/listSort';
import type { AdminReceiptRequest, ReceiptRequestChannel } from '@/lib/services/sponsorReceiptRequestService';

const CHANNEL_LABEL: Record<ReceiptRequestChannel, string> = {
  company: 'บัญชีบริษัท',
  individual: 'ลงทะเบียนรายบุคคล',
  group: 'ลงทะเบียนแบบกลุ่ม',
};

/** ออกในนามตนเอง = ชมพู, ในนามอื่น = ฟ้า (ช่องทางเป็นป้ายเทา ไม่แย่งสี) */
const ISSUE_TO_BADGE: Record<AdminReceiptRequest['issueTo'], { label: string; tone: 'brand' | 'sky' }> = {
  self: { label: 'ขอในนามตนเอง', tone: 'brand' },
  other: { label: 'ขอในนามอื่น', tone: 'sky' },
};

type PrintFilter = 'unprinted' | 'printed' | 'all';

const REQUEST_SORTS = [
  sortNewest<AdminReceiptRequest>((r) => timeOf(r.createdAt)),
  sortOldest<AdminReceiptRequest>((r) => timeOf(r.createdAt)),
  sortNameAsc<AdminReceiptRequest>((r) => r.requesterName),
  sortAmountDesc<AdminReceiptRequest>((r) => r.totalAmount),
];

const baht = (n: number) => `${Number(n || 0).toLocaleString('th-TH')} บาท`;

const formatDateTime = (value: string | Date | null) =>
  value
    ? new Date(value).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '-';

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** รายชื่อผู้ขอใบเสร็จทุกช่องทาง แอดมินพิมพ์ใบเสร็จนอกระบบ แล้วติ๊กว่าพิมพ์แล้วกันพิมพ์ซ้ำ */
/** ข้อมูลผู้รับใบเสร็จหนึ่งบรรทัด ช่องที่ยังไม่มีข้อมูลแสดงเป็นสีเหลือง (รายการก่อนบังคับกรอกครบ) */
function PayerLine({ label, value }: { label: string; value: string | null }) {
  return (
    <p className="break-words">
      <strong>{label}:</strong>{' '}
      {value ? value : <span className="font-semibold text-amber-700">ไม่ได้ระบุ</span>}
    </p>
  );
}

export function ReceiptRequestsPanel({
  onNotification,
  onUnprintedCountChange,
}: {
  onNotification?: (msg: string) => void;
  /** จำนวนที่ยังไม่พิมพ์ล่าสุด ให้ตัวเลขบนเมนูตรงกับหน้านี้ทันทีหลังโหลดหรือติ๊ก */
  onUnprintedCountChange?: (count: number) => void;
}) {
  const [requests, setRequests] = useState<AdminReceiptRequest[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [channel, setChannel] = useState<'all' | ReceiptRequestChannel>('all');
  const [meetingId, setMeetingId] = useState('all');
  const [printFilter, setPrintFilter] = useState<PrintFilter>('unprinted');
  const [busyId, setBusyId] = useState<string | null>(null);
  const { sort, sortProps } = useListSort('receipt-requests', REQUEST_SORTS);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/receipt-requests', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message);
      setRequests(data.requests);
    } catch (err) {
      setError(errorMessage(err, 'โหลดคำขอใบเสร็จไม่สำเร็จ'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const togglePrinted = async (r: AdminReceiptRequest) => {
    setBusyId(r.id);
    try {
      const res = await fetch(`/api/admin/receipt-requests/${encodeURIComponent(r.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ printed: !r.printed }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message);
      setRequests((prev) => (prev || []).map((x) => (x.id === r.id ? data.request : x)));
      onNotification?.(r.printed ? 'เอาเครื่องหมายพิมพ์แล้วออก' : 'บันทึกว่าพิมพ์แล้ว');
    } catch (err) {
      onNotification?.(errorMessage(err, 'บันทึกไม่สำเร็จ'));
    } finally {
      setBusyId(null);
    }
  };

  const all = useMemo(() => requests || [], [requests]);

  useEffect(() => {
    if (requests) onUnprintedCountChange?.(requests.filter((r) => !r.printed).length);
  }, [requests, onUnprintedCountChange]);

  const meetingOptions = useMemo(() => {
    const map = new Map<string, string>();
    all.forEach((r) => r.meetingIds.forEach((id, i) => map.set(id, r.meetingNames[i] || id)));
    return [...map].map(([value, label]) => ({ value, label }));
  }, [all]);

  // ตัวกรองช่องทาง การประชุม และคำค้น ใช้ก่อนนับ เพื่อให้ตัวเลขในแท็บตรงกับที่กรองอยู่
  const scoped = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((r) => {
      if (channel !== 'all' && r.channel !== channel) return false;
      if (meetingId !== 'all' && !r.meetingIds.includes(meetingId)) return false;
      if (!q) return true;
      return [r.requesterName, r.requesterEmail, r.payerName, r.payerTaxId, r.payerPhone, ...r.items.map((i) => i.ref)]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [all, channel, meetingId, search]);

  const counts = useMemo(
    () => ({ all: scoped.length, printed: scoped.filter((r) => r.printed).length, unprinted: scoped.filter((r) => !r.printed).length }),
    [scoped]
  );

  const visible = sort(scoped.filter((r) => printFilter === 'all' || r.printed === (printFilter === 'printed')));
  // แบ่งหน้า 10 คำขอ เปลี่ยนตัวกรอง/การเรียงแล้วกลับหน้า 1 (ติ๊กพิมพ์แล้วไม่ย้อนหน้า)
  const { anchorRef: listRef, ...pager } = usePagedList(visible, {
    pageSize: 10,
    resetKey: JSON.stringify([printFilter, channel, meetingId, search, sortProps.value]),
  });

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <AdminPageHeader
        tab="receipt-requests"
        description="รายชื่อผู้ขอใบเสร็จจากบัญชีบริษัท และที่ผู้ลงทะเบียนแจ้งไว้ตอนลงทะเบียน พิมพ์แล้วให้ติ๊กไว้กันพิมพ์ซ้ำ"
        actions={
          <HeaderButton icon={RotateCw} onClick={load} disabled={loading} title="รีเฟรชข้อมูล">
            รีเฟรช
          </HeaderButton>
        }
      />

      <StatGrid cols={3}>
        <StatCard label="คำขอทั้งหมด" value={all.length} icon={Layers} tone="blue" active={printFilter === 'all'} onClick={() => setPrintFilter('all')} />
        <StatCard
          label="ยังไม่พิมพ์"
          value={all.filter((r) => !r.printed).length}
          icon={Clock}
          tone="amber"
          active={printFilter === 'unprinted'}
          onClick={() => setPrintFilter('unprinted')}
        />
        <StatCard
          label="พิมพ์แล้ว"
          value={all.filter((r) => r.printed).length}
          icon={CheckCircle2}
          tone="green"
          active={printFilter === 'printed'}
          onClick={() => setPrintFilter('printed')}
        />
      </StatGrid>

      <Toolbar
        search={<SearchInput value={search} onChange={setSearch} placeholder="ค้นหาชื่อ อีเมล เลขผู้เสียภาษี หรือเลขที่บิล" />}
        sort={<SortSelect {...sortProps} />}
        filters={
          <>
            <Segmented
              value={printFilter}
              onChange={setPrintFilter}
              options={[
                { id: 'unprinted', label: 'ยังไม่พิมพ์', count: counts.unprinted },
                { id: 'printed', label: 'พิมพ์แล้ว', count: counts.printed },
                { id: 'all', label: 'ทั้งหมด', count: counts.all },
              ]}
            />
            <FilterSelect
              value={channel}
              onChange={(v) => setChannel(v as typeof channel)}
              icon={Building2}
              label="ช่องทาง"
              options={[
                { value: 'all', label: 'ทุกช่องทาง' },
                ...(Object.keys(CHANNEL_LABEL) as ReceiptRequestChannel[]).map((c) => ({ value: c, label: CHANNEL_LABEL[c] })),
              ]}
            />
            <FilterSelect
              value={meetingId}
              onChange={setMeetingId}
              icon={CalendarDays}
              label="การประชุม"
              options={[{ value: 'all', label: 'ทุกการประชุม' }, ...meetingOptions]}
            />
          </>
        }
      />

      {error && <p className="text-sm text-rose-600 font-semibold">{error}</p>}

      {!requests && !error ? (
        <p className="text-sm text-slate-500 py-6 text-center">กำลังโหลด...</p>
      ) : visible.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl">
          <EmptyState icon={FileClock} title="ไม่มีคำขอในเงื่อนไขนี้" />
        </div>
      ) : (
        <>
        <ol ref={listRef} className="space-y-3">
          {pager.pageItems.map((r, idx) => (
            <li
              key={r.id}
              className={`bg-white border rounded-2xl shadow-xs p-4 flex flex-col lg:flex-row gap-4 ${r.printed ? 'border-emerald-200' : 'border-slate-200/90'}`}
            >
              <span className="text-sm font-bold text-slate-400 lg:w-6 lg:text-right">{pager.offset + idx + 1}.</span>
              <div className="flex-1 min-w-0 space-y-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{r.payerKind === 'self' ? r.payerName : r.requesterName}</span>
                    {ISSUE_TO_BADGE[r.issueTo] && (
                      <BrandBadge tone={ISSUE_TO_BADGE[r.issueTo].tone}>{ISSUE_TO_BADGE[r.issueTo].label}</BrandBadge>
                    )}
                    <BrandBadge tone="neutral">{CHANNEL_LABEL[r.channel]}</BrandBadge>
                    {r.paymentNote && <BrandBadge tone="warning">{r.paymentNote}</BrandBadge>}
                  </div>
                  {/* ในนามตนเอง: ชื่ออังกฤษอยู่ใต้ชื่อไทยของผู้ขอ */}
                  {r.payerKind === 'self' && (
                    <div className="text-sm font-semibold text-slate-700 break-words">
                      {r.payerNameEn || <span className="text-xs text-amber-700">ไม่ได้ระบุชื่อภาษาอังกฤษ</span>}
                    </div>
                  )}
                </div>
                <div className="text-xs text-slate-500">
                  ขอเมื่อ {formatDateTime(r.createdAt)}
                  {r.requesterEmail && <span> · {r.requesterEmail}</span>}
                </div>
                <ul className="text-sm text-slate-700 space-y-0.5">
                  {r.items.map((i, n) => (
                    <li key={`${i.ref}-${n}`} className="flex flex-wrap gap-x-2">
                      <span className="break-words">{i.label}</span>
                      <span className="text-xs text-slate-500 self-center">{i.ref}</span>
                      <span className="ml-auto font-semibold tabular-nums">{i.amount === null ? 'ค่าบูธตามสลิป' : baht(i.amount)}</span>
                    </li>
                  ))}
                </ul>
                {r.warnings?.length > 0 && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-1" role="alert">
                    <p className="font-bold">ตรวจบิลก่อนออกใบเสร็จ: ข้อมูลไม่ตรงกับบิลปัจจุบัน</p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {r.warnings.map((w) => (
                        <li key={w} className="break-words">{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-0.5">
                  {r.payerKind === 'self' ? (
                    <PayerLine label="สถานที่ทำงาน" value={r.payerWorkplace} />
                  ) : (
                    <>
                      <PayerLine label="ออกในนาม" value={r.payerName ? `${r.payerName}${r.branchName ? ` สาขา ${r.branchName}` : ''}` : null} />
                      <PayerLine label="ที่อยู่" value={r.payerAddress} />
                      <PayerLine label="เลขประจำตัวผู้เสียภาษี" value={r.payerTaxId} />
                    </>
                  )}
                  <PayerLine label="เบอร์โทรศัพท์" value={r.payerPhone} />
                  {r.note && (
                    <p className="break-words">
                      <strong>หมายเหตุ:</strong> {r.note}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-start lg:flex-col gap-2 shrink-0 lg:w-44">
                <span className="text-base font-black text-slate-900 lg:self-end">{baht(r.totalAmount)}</span>
                <label
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-sm font-bold cursor-pointer select-none lg:self-stretch ${
                    r.printed ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  } ${busyId === r.id ? 'opacity-60 pointer-events-none' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={r.printed}
                    disabled={busyId === r.id}
                    onChange={() => togglePrinted(r)}
                    className="w-4 h-4 accent-emerald-600 cursor-pointer"
                  />
                  พิมพ์แล้ว
                </label>
                {r.printed && r.printedAt && (
                  <p className="text-[11px] text-slate-500 lg:text-right leading-tight">
                    {r.printedBy ? `${r.printedBy} · ` : ''}
                    {formatDateTime(r.printedAt)}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
        <BrandPagination {...pager} itemLabel="คำขอ" />
        </>
      )}
    </div>
  );
}
