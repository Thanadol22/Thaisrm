'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CreditCard, FileText, RotateCw, Send, XCircle } from 'lucide-react';
import { BrandButton } from '@/components/ui/brand';
import { BillStatusBadge } from '@/components/account/BillBadges';
import type { SponsorTab } from '@/components/account/sponsorTypes';
import { normalizeTaxId, payerError, type ReceiptPayerInput } from '@/lib/receiptRequest';
import type { RequestableItem, SponsorReceiptRequestDto } from '@/lib/services/sponsorReceiptRequestService';
import {
  Alert,
  Card,
  EmptyNote,
  FilterBar,
  FilterField,
  Pagination,
  SHOW_FILTERS_FROM,
  Select,
  Spinner,
  baht,
  activeFilterCount,
  countOptions,
  errorMessage,
  formatThaiDate,
  inputClass,
  primaryButtonClass,
  resultText,
  useAccount,
  useAccountRequest,
  usePagedList,
} from '@/components/account/accountUi';

const STATUS_TONE: Record<SponsorReceiptRequestDto['status'], string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  issued: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-300',
};

const itemTime = (i: RequestableItem) => new Date(i.date).getTime();
const requestTime = (r: SponsorReceiptRequestDto) => new Date(r.createdAt).getTime();

const ITEM_SORTS = {
  newest: { label: 'ล่าสุดก่อน', compare: (a: RequestableItem, b: RequestableItem) => itemTime(b) - itemTime(a) },
  oldest: { label: 'เก่าสุดก่อน', compare: (a: RequestableItem, b: RequestableItem) => itemTime(a) - itemTime(b) },
  amount_desc: {
    label: 'ยอดเงินมากไปน้อย',
    compare: (a: RequestableItem, b: RequestableItem) => (b.amount ?? -1) - (a.amount ?? -1) || itemTime(b) - itemTime(a),
  },
  name_asc: {
    label: 'ชื่อการประชุม A ถึง Z',
    compare: (a: RequestableItem, b: RequestableItem) =>
      a.meetingName.localeCompare(b.meetingName, 'th') || a.label.localeCompare(b.label, 'th') || itemTime(b) - itemTime(a),
  },
} as const;
const DEFAULT_ITEM_FILTERS = { kind: 'all', availability: 'available', sort: 'newest' as keyof typeof ITEM_SORTS };

const REQUEST_SORTS = {
  newest: { label: 'ส่งล่าสุดก่อน', compare: (a: SponsorReceiptRequestDto, b: SponsorReceiptRequestDto) => requestTime(b) - requestTime(a) },
  oldest: { label: 'ส่งเก่าสุดก่อน', compare: (a: SponsorReceiptRequestDto, b: SponsorReceiptRequestDto) => requestTime(a) - requestTime(b) },
  amount_desc: {
    label: 'ยอดเงินมากไปน้อย',
    compare: (a: SponsorReceiptRequestDto, b: SponsorReceiptRequestDto) => b.totalAmount - a.totalAmount || requestTime(b) - requestTime(a),
  },
  payer_asc: {
    label: 'ชื่อที่ออกใบเสร็จ A ถึง Z',
    compare: (a: SponsorReceiptRequestDto, b: SponsorReceiptRequestDto) => a.payerName.localeCompare(b.payerName, 'th') || requestTime(b) - requestTime(a),
  },
} as const;
const DEFAULT_REQUEST_FILTERS = { status: 'all', sort: 'newest' as keyof typeof REQUEST_SORTS };

const EMPTY_PAYER: ReceiptPayerInput = { payerName: '', branchName: '', payerAddress: '', payerTaxId: '', payerPhone: '', note: '' };

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-sm font-bold text-slate-700">
        {label}
        {required && <span className="text-rose-500">&nbsp;*</span>}
      </span>
      {children}
    </label>
  );
}

/** ขอใบเสร็จ: เลือกบิลลงทะเบียน/สลิปค่าบูธ กรอกผู้รับใบเสร็จ แล้วส่งคำขอไปเมนูคำขอใบเสร็จของแอดมิน */
export function SponsorReceiptRequests({ onChanged, onNavigate }: { onChanged: () => void; onNavigate: (tab: SponsorTab) => void }) {
  const request = useAccountRequest();
  const { notify } = useAccount();
  const [items, setItems] = useState<RequestableItem[] | null>(null);
  const [requests, setRequests] = useState<SponsorReceiptRequestDto[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [payer, setPayer] = useState<ReceiptPayerInput>(EMPTY_PAYER);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await request('/api/account/sponsor/receipt-requests');
      setItems(data.items);
      setRequests(data.requests);
      setPayer((prev) => (prev.payerName ? prev : { ...EMPTY_PAYER, ...data.defaults }));
      setSelected(new Set());
    } catch (err) {
      setLoadError(errorMessage(err, 'โหลดข้อมูลไม่สำเร็จ'));
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const [itemFilters, setItemFilters] = useState(DEFAULT_ITEM_FILTERS);
  const [requestFilters, setRequestFilters] = useState(DEFAULT_REQUEST_FILTERS);

  const available = useMemo(() => (items || []).filter((i) => i.available), [items]);
  const visibleItems = useMemo(
    () =>
      (items || [])
        .filter(
          (i) =>
            (itemFilters.kind === 'all' || i.kind === itemFilters.kind) &&
            (itemFilters.availability === 'all' || i.available === (itemFilters.availability === 'available'))
        )
        .sort(ITEM_SORTS[itemFilters.sort].compare),
    [items, itemFilters]
  );
  const { anchorRef: itemListRef, ...itemPager } = usePagedList(visibleItems, { pageSize: 10, resetKey: JSON.stringify(itemFilters) });
  const itemsFiltered = JSON.stringify(itemFilters) !== JSON.stringify(DEFAULT_ITEM_FILTERS);

  const requestStatusOptions = useMemo(() => countOptions(requests, (r) => r.status, (r) => r.statusLabel), [requests]);
  // ลำดับคำขอนับตามวันที่ส่ง คงเดิมเมื่อกรองหรือเรียง
  const requestSeqOf = useMemo(
    () => new Map([...requests].sort((a, b) => requestTime(a) - requestTime(b)).map((r, i) => [r.id, i + 1])),
    [requests]
  );
  const visibleRequests = useMemo(
    () =>
      requests
        .filter((r) => requestFilters.status === 'all' || r.status === requestFilters.status)
        .sort(REQUEST_SORTS[requestFilters.sort].compare),
    [requests, requestFilters]
  );
  const { anchorRef: requestListRef, ...requestPager } = usePagedList(visibleRequests, { pageSize: 5, resetKey: JSON.stringify(requestFilters) });
  const requestsFiltered = JSON.stringify(requestFilters) !== JSON.stringify(DEFAULT_REQUEST_FILTERS);
  const selectedItems = available.filter((i) => selected.has(i.key));
  const selectedTotal = selectedItems.reduce((s, i) => s + (i.amount || 0), 0);
  const hasBooth = selectedItems.some((i) => i.kind === 'booth');

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const set = (field: keyof ReceiptPayerInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setPayer((p) => ({ ...p, [field]: field === 'payerTaxId' ? normalizeTaxId(e.target.value) : e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selected.size === 0) return setError('กรุณาเลือกรายการที่ต้องการขอใบเสร็จ');
    const trimmed = Object.fromEntries(Object.entries(payer).map(([k, v]) => [k, v.trim()])) as unknown as ReceiptPayerInput;
    const invalid = payerError(trimmed);
    if (invalid) return setError(invalid);
    setSubmitting(true);
    setError('');
    try {
      const data = await request('/api/account/sponsor/receipt-requests', { body: { keys: [...selected], ...trimmed } });
      notify(data.message || 'ส่งคำขอใบเสร็จเรียบร้อยแล้ว');
      setPayer((p) => ({ ...p, note: '' }));
      await load();
      onChanged();
    } catch (err) {
      setError(errorMessage(err, 'ส่งคำขอไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'));
    } finally {
      setSubmitting(false);
    }
  };

  const cancel = async (r: SponsorReceiptRequestDto) => {
    if (!window.confirm('ยืนยันยกเลิกคำขอใบเสร็จนี้?')) return;
    setCancellingId(r.id);
    try {
      const data = await request(`/api/account/sponsor/receipt-requests/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
      notify(data.message || 'ยกเลิกคำขอแล้ว');
      await load();
      onChanged();
    } catch (err) {
      notify(errorMessage(err, 'ยกเลิกคำขอไม่สำเร็จ'), 'error');
    } finally {
      setCancellingId(null);
    }
  };

  if (loadError) return <Alert type="error">{loadError}</Alert>;
  if (!items) return <Spinner />;

  return (
    <div className="space-y-4">
      <Card title="ขอใบเสร็จ" icon={FileText}>
        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-700">เลือกรายการที่ต้องการขอใบเสร็จ</h3>
              {available.length > 1 && (
                <button
                  type="button"
                  onClick={() => setSelected(selected.size === available.length ? new Set() : new Set(available.map((i) => i.key)))}
                  className="text-sm font-bold text-brand-600 hover:underline cursor-pointer"
                >
                  {selected.size === available.length ? 'ล้างที่เลือก' : `เลือกทั้งหมดที่ขอได้ (${available.length})`}
                </button>
              )}
            </div>
            {items.length >= SHOW_FILTERS_FROM && (
              <FilterBar
                resultText={resultText(visibleItems.length, items.length)}
                onReset={itemsFiltered ? () => setItemFilters(DEFAULT_ITEM_FILTERS) : undefined}
                activeCount={activeFilterCount(itemFilters, DEFAULT_ITEM_FILTERS)}
              >
                <FilterField label="ประเภท">
                  <Select value={itemFilters.kind} onChange={(e) => setItemFilters((f) => ({ ...f, kind: e.target.value }))}>
                    <option value="all">ทุกประเภท</option>
                    <option value="bill">ค่าลงทะเบียน</option>
                    <option value="booth">ค่าบูธ</option>
                  </Select>
                </FilterField>
                <FilterField label="การขอใบเสร็จ">
                  <Select value={itemFilters.availability} onChange={(e) => setItemFilters((f) => ({ ...f, availability: e.target.value }))}>
                    <option value="available">ขอได้ ({available.length})</option>
                    <option value="blocked">ส่งคำขอแล้วหรือยังขอไม่ได้ ({items.length - available.length})</option>
                    <option value="all">ทั้งหมด ({items.length})</option>
                  </Select>
                </FilterField>
                <FilterField label="เรียงตาม">
                  <Select
                    value={itemFilters.sort}
                    onChange={(e) => setItemFilters((f) => ({ ...f, sort: e.target.value as keyof typeof ITEM_SORTS }))}
                  >
                    {Object.entries(ITEM_SORTS).map(([key, o]) => (
                      <option key={key} value={key}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </FilterField>
              </FilterBar>
            )}
            {items.length === 0 ? (
              <EmptyNote>ยังไม่มีบิลหรือสลิปค่าบูธที่ขอใบเสร็จได้</EmptyNote>
            ) : visibleItems.length === 0 ? (
              <EmptyNote>{items.length >= SHOW_FILTERS_FROM && itemsFiltered ? 'ไม่พบรายการตามตัวกรอง' : 'ไม่มีรายการที่ขอใบเสร็จได้ในขณะนี้'}</EmptyNote>
            ) : (
              <div ref={itemListRef} className="scroll-mt-24">
                <ul className="space-y-2">
                  {itemPager.pageItems.map((i) => (
                    <li key={i.key}>
                      <label
                        className={`flex items-start gap-3 p-3 rounded-xl border transition ${
                          !i.available
                            ? 'border-slate-200 bg-slate-50 opacity-70 cursor-not-allowed'
                            : selected.has(i.key)
                              ? 'border-brand-600 bg-brand-50 cursor-pointer'
                              : 'border-slate-200 hover:border-brand-600/40 cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={selected.has(i.key)}
                          disabled={!i.available}
                          onChange={() => toggle(i.key)}
                          className="mt-1 w-4 h-4 accent-brand-600 shrink-0"
                        />
                        <span className="flex-1 min-w-0 space-y-0.5">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="font-bold text-slate-900 text-balance">{i.label}</span>
                            <BillStatusBadge status={i.statusKey} label={i.statusLabel} />
                            {i.blockedReason && (
                              <span className="px-2 py-0.5 rounded-md border border-slate-300 bg-white text-xs font-bold text-slate-600">{i.blockedReason}</span>
                            )}
                          </span>
                          <span className="block text-sm text-slate-600 break-words">{i.meetingName}</span>
                          <span className="block text-xs text-slate-500">
                            {i.kind === 'bill' ? `เลขที่ ${i.ref} · ` : ''}
                            {formatThaiDate(i.date)}
                          </span>
                        </span>
                        <span className="flex flex-col items-end gap-2 shrink-0">
                          <span className="text-sm font-bold text-slate-900 tabular-nums">{i.amount === null ? '-' : baht(i.amount)}</span>
                          {i.canAttachSlip && (
                            <BrandButton
                              variant="cta"
                              size="sm"
                              icon={CreditCard}
                              onClick={(e) => {
                                e.preventDefault();
                                onNavigate('payment');
                              }}
                            >
                              แนบสลิปก่อน
                            </BrandButton>
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Pagination {...itemPager} />
          </div>

          {available.length > 0 && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="ชื่อที่ออกใบเสร็จ" required>
                  <input value={payer.payerName} onChange={set('payerName')} maxLength={255} className={inputClass} />
                </Field>
                <Field label="สำนักงานใหญ่หรือสาขา">
                  <input value={payer.branchName} onChange={set('branchName')} maxLength={255} placeholder="เช่น สำนักงานใหญ่" className={inputClass} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="ที่อยู่" required>
                    <textarea value={payer.payerAddress} onChange={set('payerAddress')} rows={3} maxLength={500} className={inputClass} />
                  </Field>
                </div>
                <Field label="เลขประจำตัวผู้เสียภาษี" required>
                  <input value={payer.payerTaxId} onChange={set('payerTaxId')} inputMode="numeric" placeholder="ตัวเลข 13 หลัก" className={inputClass} />
                </Field>
                <Field label="เบอร์โทรศัพท์" required>
                  <input value={payer.payerPhone} onChange={set('payerPhone')} maxLength={50} inputMode="tel" className={inputClass} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="หมายเหตุถึงเจ้าหน้าที่">
                    <textarea value={payer.note} onChange={set('note')} rows={2} maxLength={500} placeholder="เช่น ขอแยกใบเสร็จรายบิล" className={inputClass} />
                  </Field>
                </div>
              </div>

              {selectedItems.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                  เลือก {selectedItems.length} รายการ ยอดรวม <span className="font-black text-slate-900">{baht(selectedTotal)}</span>
                  {hasBooth && <span className="block text-xs text-slate-500 mt-1">ค่าบูธเจ้าหน้าที่จะตรวจยอดจากสลิปที่แนบไว้</span>}
                </div>
              )}

              {error && <Alert type="error">{error}</Alert>}
              <button type="submit" disabled={submitting || selected.size === 0} className={`${primaryButtonClass} w-full`}>
                {submitting ? <RotateCw className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                {submitting ? 'กำลังส่ง...' : 'ส่งคำขอใบเสร็จ'}
              </button>
            </>
          )}
        </form>
      </Card>

      <Card title="คำขอที่ส่งแล้ว">
        {requests.length === 0 ? (
          <EmptyNote>ยังไม่มีคำขอใบเสร็จ</EmptyNote>
        ) : (
          <div className="space-y-4">
            {requests.length >= SHOW_FILTERS_FROM && (
              <FilterBar
                resultText={resultText(visibleRequests.length, requests.length, 'คำขอ')}
                onReset={requestsFiltered ? () => setRequestFilters(DEFAULT_REQUEST_FILTERS) : undefined}
                activeCount={activeFilterCount(requestFilters, DEFAULT_REQUEST_FILTERS)}
              >
                <FilterField label="สถานะ">
                  <Select value={requestFilters.status} onChange={(e) => setRequestFilters((f) => ({ ...f, status: e.target.value }))}>
                    <option value="all">ทุกสถานะ</option>
                    {requestStatusOptions.map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label} ({o.count})
                      </option>
                    ))}
                  </Select>
                </FilterField>
                <FilterField label="เรียงตาม">
                  <Select
                    value={requestFilters.sort}
                    onChange={(e) => setRequestFilters((f) => ({ ...f, sort: e.target.value as keyof typeof REQUEST_SORTS }))}
                  >
                    {Object.entries(REQUEST_SORTS).map(([key, o]) => (
                      <option key={key} value={key}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                </FilterField>
              </FilterBar>
            )}
            {visibleRequests.length === 0 ? (
              <EmptyNote>ไม่พบคำขอตามตัวกรอง</EmptyNote>
            ) : (
              <div ref={requestListRef} className="scroll-mt-24">
                <ol className="space-y-2">
                  {requestPager.pageItems.map((r) => (
                    <li key={r.id} className="p-3 rounded-xl border border-slate-200 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-400">{requestSeqOf.get(r.id)}.</span>
                        <span className={`px-2 py-0.5 rounded-md border text-xs font-bold ${STATUS_TONE[r.status]}`}>{r.statusLabel}</span>
                        <span className="text-xs text-slate-500">ส่งเมื่อ {formatThaiDate(r.createdAt, true)}</span>
                        <span className="ml-auto text-sm font-black text-slate-900">{baht(r.totalAmount)}</span>
                      </div>
                      <ul className="text-sm text-slate-700 space-y-0.5">
                        {r.items.map((i) => (
                          <li key={`${i.kind}:${i.ref}`} className="break-words">
                            {i.label} · {i.meetingName}
                            {i.kind === 'bill' && <span className="text-xs text-slate-500"> เลขที่ {i.ref}</span>}
                          </li>
                        ))}
                      </ul>
                      <div className="text-xs text-slate-500 break-words">
                        ออกในนาม {r.payerName}
                        {r.branchName ? ` (${r.branchName})` : ''} · เลขประจำตัวผู้เสียภาษี {r.payerTaxId}
                      </div>
                      {r.status === 'issued' && r.receiptNo && <p className="text-sm font-bold text-emerald-700">เลขที่ใบเสร็จ {r.receiptNo}</p>}
                      {r.status === 'rejected' && r.rejectionReason && <p className="text-sm text-rose-700">เหตุผล: {r.rejectionReason}</p>}
                      {r.status === 'pending' && (
                        <BrandButton variant="danger" size="sm" icon={XCircle} disabled={cancellingId === r.id} onClick={() => cancel(r)}>
                          {cancellingId === r.id ? 'กำลังยกเลิก...' : 'ยกเลิกคำขอ'}
                        </BrandButton>
                      )}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <Pagination {...requestPager} itemLabel="คำขอ" pageSizeOptions={[5, 10, 20]} />
          </div>
        )}
      </Card>
    </div>
  );
}
