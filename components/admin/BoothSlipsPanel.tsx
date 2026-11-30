'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, ExternalLink, RotateCcw, Store, Undo2, X, XCircle } from 'lucide-react';
import { Btn, CompanySelect, EmptyState, Panel, Segmented, SortSelect } from '@/components/admin/ui';
import { BrandPagination, usePagedList } from '@/components/ui/brand';
import { sortNameAsc, sortNewest, sortOldest, timeOf, useListSort } from '@/lib/listSort';
import type { BoothSlipDto } from '@/lib/services/boothSlipService';
import { BOOTH_SLIP_STATUS_LABEL } from '@/lib/statusLabels';

const BOOTH_SORTS = [
  sortNewest<BoothSlipDto>((s) => timeOf(s.createdAt)),
  sortOldest<BoothSlipDto>((s) => timeOf(s.createdAt)),
  sortNameAsc<BoothSlipDto>((s) => s.sponsorName, 'ชื่อบริษัท ก–ฮ'),
];

const STATUS_TONE: Record<BoothSlipDto['status'], string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
};

const formatDateTime = (value: string | Date | null) =>
  value
    ? new Date(value).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '-';

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

const isPdf = (url: string) => url.split('?')[0].toLowerCase().endsWith('.pdf');

/** ใส่เหตุผลก่อนส่งสลิปกลับให้บริษัท */
function RejectDialog({ slip, onClose, onConfirm }: { slip: BoothSlipDto; onClose: () => void; onConfirm: (reason: string) => Promise<void> }) {
  const [mounted, setMounted] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">ส่งสลิปกลับให้แก้ไข</h3>
            <p className="text-xs text-slate-500">{slip.sponsorName}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label="ปิด">
            <X className="w-5 h-5" />
          </button>
        </div>
        <label className="block space-y-1.5">
          <span className="text-sm font-bold text-slate-700">เหตุผล</span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="เช่น ยอดเงินไม่ตรง หรือ รูปสลิปไม่ชัด"
            className="w-full text-sm p-3 rounded-xl border border-slate-300 outline-none focus:border-brand-600 focus:ring-2 focus:ring-blue-100"
          />
        </label>
        <div className="flex justify-end gap-2">
          <Btn onClick={onClose}>ยกเลิก</Btn>
          <Btn
            variant="danger"
            icon={XCircle}
            loading={saving}
            disabled={!reason.trim()}
            onClick={async () => {
              setSaving(true);
              await onConfirm(reason.trim());
              setSaving(false);
            }}
          >
            ส่งกลับ
          </Btn>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** สลิปค่าบูธที่บริษัทส่งจากหน้า /account: แอดมินตรวจแล้วอนุมัติหรือส่งกลับ */
export function BoothSlipsPanel({ onNotification, onChanged }: { onNotification?: (msg: string) => void; onChanged?: () => void }) {
  const [slips, setSlips] = useState<BoothSlipDto[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | BoothSlipDto['status']>('pending');
  const [company, setCompany] = useState('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<BoothSlipDto | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const res = await fetch('/api/admin/booth-slips', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message);
      setSlips(data.slips);
    } catch (err) {
      setError(errorMessage(err, 'โหลดรายการสลิปค่าบูธไม่สำเร็จ'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const review = async (slip: BoothSlipDto, action: 'approve' | 'reject' | 'reset', reason = '') => {
    setBusyId(slip.id);
    try {
      const res = await fetch(`/api/admin/booth-slips/${encodeURIComponent(slip.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message);
      setSlips((prev) => (prev || []).map((s) => (s.id === slip.id ? data.slip : s)));
      onChanged?.();
      onNotification?.(action === 'approve' ? 'อนุมัติสลิปค่าบูธแล้ว' : action === 'reject' ? 'ส่งสลิปกลับให้บริษัทแล้ว' : 'ยกเลิกผลการตรวจแล้ว');
    } catch (err) {
      onNotification?.(errorMessage(err, 'บันทึกผลการตรวจไม่สำเร็จ'));
    } finally {
      setBusyId(null);
      setRejecting(null);
    }
  };

  // บริษัทที่เลือก (รหัสบริษัทในระบบ) ตัวเลขทุกแท็บนับเฉพาะบริษัทนั้น
  const companySlips = useMemo(
    () => (slips || []).filter((s) => company === 'all' || s.sponsorId === company),
    [slips, company]
  );

  const counts = useMemo(() => {
    const c = { all: 0, pending: 0, approved: 0, rejected: 0 };
    companySlips.forEach((s) => {
      c.all += 1;
      c[s.status] += 1;
    });
    return c;
  }, [companySlips]);

  const { sort, sortProps } = useListSort('booth-slips', BOOTH_SORTS);
  const visible = sort(companySlips.filter((s) => filter === 'all' || s.status === filter));
  const { anchorRef: listRef, ...pager } = usePagedList(visible, {
    pageSize: 10,
    resetKey: JSON.stringify([filter, company, sortProps.value]),
  });

  return (
    <Panel
      icon={Store}
      title="สลิปค่าบูธ"
      description="สลิปที่บริษัทส่งจากหน้าบัญชีบริษัท"
      actions={
        <Btn icon={RotateCcw} size="sm" onClick={load}>
          โหลดใหม่
        </Btn>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { id: 'pending', label: BOOTH_SLIP_STATUS_LABEL.pending, count: counts.pending },
              { id: 'approved', label: BOOTH_SLIP_STATUS_LABEL.approved, count: counts.approved },
              { id: 'rejected', label: BOOTH_SLIP_STATUS_LABEL.rejected, count: counts.rejected },
              { id: 'all', label: 'ทั้งหมด', count: counts.all },
            ]}
          />
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <CompanySelect value={company} onChange={setCompany} allLabel="ทุกบริษัท" />
            <SortSelect {...sortProps} />
          </div>
        </div>
        {error && <p className="text-sm text-rose-600 font-semibold">{error}</p>}
        {!slips && !error ? (
          <p className="text-sm text-slate-500 py-6 text-center">กำลังโหลด...</p>
        ) : visible.length === 0 ? (
          <EmptyState icon={Store} title="ไม่มีรายการ" />
        ) : (
          <>
          <ol ref={listRef} className="space-y-3">
            {pager.pageItems.map((s, idx) => (
              <li key={s.id} className="flex flex-col sm:flex-row gap-3 p-3 rounded-xl border border-slate-200">
                <span className="text-sm font-bold text-slate-400 sm:w-6 sm:text-right">{pager.offset + idx + 1}.</span>
                <a href={s.slipUrl} target="_blank" rel="noopener noreferrer" className="shrink-0">
                  {isPdf(s.slipUrl) ? (
                    <span className="w-20 h-20 rounded-lg border border-rose-200 bg-rose-50 flex items-center justify-center text-xs font-black text-rose-700">PDF</span>
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.slipUrl} alt="สลิปค่าบูธ" className="w-20 h-20 rounded-lg border border-slate-200 object-cover" />
                  )}
                </a>
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{s.sponsorName}</span>
                    <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${STATUS_TONE[s.status]}`}>{s.statusLabel}</span>
                  </div>
                  <div className="text-xs text-slate-600">{s.meetingName}</div>
                  <div className="text-xs text-slate-500">
                    ส่งเมื่อ {formatDateTime(s.createdAt)}
                    {s.sponsorEmail && <span> · {s.sponsorEmail}</span>}
                  </div>
                  {s.reviewedAt && (
                    <div className="text-xs text-slate-500">
                      ตรวจโดย {s.reviewedBy} เมื่อ {formatDateTime(s.reviewedAt)}
                    </div>
                  )}
                  {s.rejectionReason && <div className="text-xs text-rose-700">เหตุผล: {s.rejectionReason}</div>}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0 sm:self-center">
                  <a
                    href={s.slipUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs rounded-lg font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    เปิดสลิป
                  </a>
                  {s.status === 'pending' ? (
                    <>
                      <Btn size="sm" variant="success" icon={CheckCircle2} loading={busyId === s.id} onClick={() => review(s, 'approve')}>
                        อนุมัติ
                      </Btn>
                      <Btn size="sm" variant="danger" icon={XCircle} disabled={busyId === s.id} onClick={() => setRejecting(s)}>
                        ส่งกลับ
                      </Btn>
                    </>
                  ) : (
                    <Btn size="sm" variant="ghost" icon={Undo2} loading={busyId === s.id} onClick={() => review(s, 'reset')}>
                      ยกเลิกผลการตรวจ
                    </Btn>
                  )}
                </div>
              </li>
            ))}
          </ol>
          <BrandPagination {...pager} itemLabel="สลิป" />
          </>
        )}
      </div>
      {rejecting && <RejectDialog slip={rejecting} onClose={() => setRejecting(null)} onConfirm={(reason) => review(rejecting, 'reject', reason)} />}
    </Panel>
  );
}
