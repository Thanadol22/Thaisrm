'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileText, RotateCw, Send, XCircle } from 'lucide-react';
import { BrandButton } from '@/components/ui/brand';
import { normalizeTaxId, payerError, type ReceiptPayerInput } from '@/lib/receiptRequest';
import type { RequestableItem, SponsorReceiptRequestDto } from '@/lib/services/sponsorReceiptRequestService';
import { Alert, Card, EmptyNote, Spinner, baht, errorMessage, formatThaiDate, inputClass, primaryButtonClass, useAccount, useAccountRequest } from '@/components/account/accountUi';

const STATUS_TONE: Record<SponsorReceiptRequestDto['status'], string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  issued: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-300',
};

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
export function SponsorReceiptRequests() {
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

  const available = useMemo(() => (items || []).filter((i) => i.available), [items]);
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
                  {selected.size === available.length ? 'ล้างที่เลือก' : 'เลือกทั้งหมด'}
                </button>
              )}
            </div>
            {items.length === 0 ? (
              <EmptyNote>ยังไม่มีบิลหรือสลิปค่าบูธที่ขอใบเสร็จได้</EmptyNote>
            ) : (
              <ul className="space-y-2">
                {items.map((i) => (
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
                          <span className="text-xs text-slate-500">{i.statusLabel}</span>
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
                      <span className="text-sm font-bold text-slate-900 tabular-nums shrink-0">{i.amount === null ? '-' : baht(i.amount)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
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
                <Field label="เบอร์โทรศัพท์">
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
          <ol className="space-y-2">
            {requests.map((r, idx) => (
              <li key={r.id} className="p-3 rounded-xl border border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-400">{requests.length - idx}.</span>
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
        )}
      </Card>
    </div>
  );
}
