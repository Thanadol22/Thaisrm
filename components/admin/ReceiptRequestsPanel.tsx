'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Building2, CalendarDays, CheckCircle2, Clock, ExternalLink, FileClock, Layers, RotateCw, Undo2, X, XCircle } from 'lucide-react';
import type { AdminTab } from '@/components/AdminNavbar';
import { AdminPageHeader, HeaderButton } from '@/components/admin/AdminPageHeader';
import { Btn, EmptyState, Field, FilterSelect, SearchInput, Segmented, StatCard, StatGrid, Toolbar, ToolbarGroup, inputCls } from '@/components/admin/ui';
import type { AdminReceiptRequest, ReceiptRequestChannel } from '@/lib/services/sponsorReceiptRequestService';

const STATUS_TONE: Record<AdminReceiptRequest['status'], string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  issued: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-300',
};

const CHANNEL_LABEL: Record<ReceiptRequestChannel, string> = {
  company: 'บัญชีบริษัท',
  individual: 'ลงทะเบียนรายบุคคล',
  group: 'ลงทะเบียนแบบกลุ่ม',
};

const CHANNEL_TONE: Record<ReceiptRequestChannel, string> = {
  company: 'bg-brand-50 text-brand-700 border-brand-200',
  individual: 'bg-slate-50 text-slate-600 border-slate-200',
  group: 'bg-violet-50 text-violet-700 border-violet-200',
};

type StatusFilter = 'all' | AdminReceiptRequest['status'];

const baht = (n: number) => `${Number(n || 0).toLocaleString('th-TH')} บาท`;

const formatDateTime = (value: string | Date | null) =>
  value
    ? new Date(value).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '-';

const errorMessage = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** หน้าต่างบันทึกผล: ออกใบเสร็จแล้ว (เลขที่ใบเสร็จ) หรือปฏิเสธ (เหตุผล) */
function ResultDialog({
  request,
  mode,
  onClose,
  onConfirm,
}: {
  request: AdminReceiptRequest;
  mode: 'issue' | 'reject';
  onClose: () => void;
  onConfirm: (value: string) => Promise<void>;
}) {
  const [mounted, setMounted] = useState(false);
  const [value, setValue] = useState(mode === 'issue' ? request.linkedReceiptNos.join(', ') : '');
  const [saving, setSaving] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">{mode === 'issue' ? 'บันทึกว่าออกใบเสร็จแล้ว' : 'ปฏิเสธคำขอใบเสร็จ'}</h3>
            <p className="text-xs text-slate-500">{request.requesterName}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer" aria-label="ปิด">
            <X className="w-5 h-5" />
          </button>
        </div>
        {mode === 'issue' ? (
          <Field label="เลขที่ใบเสร็จ" required hint={request.linkedReceiptNos.length > 0 ? 'เติมจากใบเสร็จที่ระบบออกให้บิลในคำขอแล้ว แก้ไขได้' : 'หลายใบคั่นด้วยเครื่องหมายจุลภาค'}>
            <input value={value} onChange={(e) => setValue(e.target.value)} maxLength={255} className={inputCls} />
          </Field>
        ) : (
          <Field label="เหตุผล" required>
            <textarea
              value={value}
              onChange={(e) => setValue(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder="เช่น ยังไม่ได้รับยอดค่าบูธ หรือ ข้อมูลผู้เสียภาษีไม่ถูกต้อง"
              className={inputCls}
            />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Btn onClick={onClose}>ยกเลิก</Btn>
          <Btn
            variant={mode === 'issue' ? 'success' : 'danger'}
            icon={mode === 'issue' ? CheckCircle2 : XCircle}
            loading={saving}
            disabled={!value.trim()}
            onClick={async () => {
              setSaving(true);
              await onConfirm(value.trim());
              setSaving(false);
            }}
          >
            {mode === 'issue' ? 'บันทึก' : 'ปฏิเสธ'}
          </Btn>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** คำขอใบเสร็จทุกช่องทาง: บัญชีบริษัท (แอดมินบันทึกผลได้) และที่ผู้ลงทะเบียนแจ้งพร้อมการลงทะเบียน (สถานะตามบิลและใบเสร็จในระบบ) */
export function ReceiptRequestsPanel({ onNavigateTab, onNotification }: { onNavigateTab?: (tab: AdminTab) => void; onNotification?: (msg: string) => void }) {
  const [requests, setRequests] = useState<AdminReceiptRequest[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [channel, setChannel] = useState<'all' | ReceiptRequestChannel>('all');
  const [meetingId, setMeetingId] = useState('all');
  const [status, setStatus] = useState<StatusFilter>('pending');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ request: AdminReceiptRequest; mode: 'issue' | 'reject' } | null>(null);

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

  const review = async (r: AdminReceiptRequest, action: 'issue' | 'reject' | 'reset', value = '') => {
    setBusyId(r.id);
    try {
      const res = await fetch(`/api/admin/receipt-requests/${encodeURIComponent(r.id.replace(/^company:/, ''))}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, receiptNo: action === 'issue' ? value : undefined, reason: action === 'reject' ? value : undefined }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message);
      setRequests((prev) => (prev || []).map((x) => (x.id === r.id ? data.request : x)));
      onNotification?.(action === 'issue' ? 'บันทึกว่าออกใบเสร็จแล้ว' : action === 'reject' ? 'ปฏิเสธคำขอแล้ว' : 'ยกเลิกผลแล้ว');
    } catch (err) {
      onNotification?.(errorMessage(err, 'บันทึกผลไม่สำเร็จ'));
    } finally {
      setBusyId(null);
      setDialog(null);
    }
  };

  const all = useMemo(() => requests || [], [requests]);

  const meetingOptions = useMemo(() => {
    const map = new Map<string, string>();
    all.forEach((r) => r.meetingIds.forEach((id, i) => map.set(id, r.meetingNames[i] || id)));
    return [...map].map(([value, label]) => ({ value, label }));
  }, [all]);

  // ตัวกรองช่องทาง การประชุม และคำค้น ใช้ก่อนนับสถานะ เพื่อให้ตัวเลขในแท็บสถานะตรงกับที่กรองอยู่
  const scoped = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((r) => {
      if (channel !== 'all' && r.channel !== channel) return false;
      if (meetingId !== 'all' && !r.meetingIds.includes(meetingId)) return false;
      if (!q) return true;
      return [r.requesterName, r.requesterEmail, r.payerName, r.payerTaxId, r.payerPhone, ...r.receiptNos, ...r.items.map((i) => i.ref)]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [all, channel, meetingId, search]);

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = { all: 0, pending: 0, issued: 0, rejected: 0, cancelled: 0 };
    scoped.forEach((r) => {
      c.all += 1;
      c[r.status] += 1;
    });
    return c;
  }, [scoped]);

  const visible = scoped.filter((r) => status === 'all' || r.status === status);
  const pendingCompany = all.filter((r) => r.channel === 'company' && r.status === 'pending').length;

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <AdminPageHeader
        tab="receipt-requests"
        description="คำขอใบเสร็จจากบัญชีบริษัท และที่ผู้ลงทะเบียนแจ้งไว้ตอนลงทะเบียน"
        actions={
          <HeaderButton icon={RotateCw} onClick={load} disabled={loading} title="รีเฟรชข้อมูล">
            รีเฟรช
          </HeaderButton>
        }
      />

      <StatGrid cols={4}>
        <StatCard label="คำขอทั้งหมด" value={all.length} icon={Layers} tone="blue" active={status === 'all'} onClick={() => setStatus('all')} />
        <StatCard
          label="รอดำเนินการ"
          value={all.filter((r) => r.status === 'pending').length}
          hint={`จากบัญชีบริษัท ${pendingCompany} รายการ`}
          icon={Clock}
          tone="amber"
          active={status === 'pending'}
          onClick={() => setStatus('pending')}
        />
        <StatCard label="ออกใบเสร็จแล้ว" value={all.filter((r) => r.status === 'issued').length} icon={CheckCircle2} tone="green" active={status === 'issued'} onClick={() => setStatus('issued')} />
        <StatCard label="ปฏิเสธ" value={all.filter((r) => r.status === 'rejected').length} icon={XCircle} tone="rose" active={status === 'rejected'} onClick={() => setStatus('rejected')} />
      </StatGrid>

      <Toolbar
        bottom={
          <Segmented
            value={status}
            onChange={setStatus}
            options={[
              { id: 'pending', label: 'รอดำเนินการ', count: counts.pending },
              { id: 'issued', label: 'ออกใบเสร็จแล้ว', count: counts.issued },
              { id: 'rejected', label: 'ปฏิเสธ', count: counts.rejected },
              { id: 'cancelled', label: 'บริษัทยกเลิก', count: counts.cancelled },
              { id: 'all', label: 'ทั้งหมด', count: counts.all },
            ]}
          />
        }
      >
        <SearchInput value={search} onChange={setSearch} placeholder="ค้นหาชื่อ อีเมล เลขผู้เสียภาษี เลขที่บิล หรือเลขที่ใบเสร็จ" />
        <ToolbarGroup>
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
            className="sm:max-w-xs"
            options={[{ value: 'all', label: 'ทุกการประชุม' }, ...meetingOptions]}
          />
        </ToolbarGroup>
      </Toolbar>

      {error && <p className="text-sm text-rose-600 font-semibold">{error}</p>}

      {!requests && !error ? (
        <p className="text-sm text-slate-500 py-6 text-center">กำลังโหลด...</p>
      ) : visible.length === 0 ? (
        <div className="bg-white border border-slate-200/90 rounded-2xl">
          <EmptyState icon={FileClock} title="ไม่มีคำขอในเงื่อนไขนี้" />
        </div>
      ) : (
        <ol className="space-y-3">
          {visible.map((r, idx) => (
            <li key={r.id} className="bg-white border border-slate-200/90 rounded-2xl shadow-xs p-4 flex flex-col lg:flex-row gap-4">
              <span className="text-sm font-bold text-slate-400 lg:w-6 lg:text-right">{idx + 1}.</span>
              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">{r.requesterName}</span>
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${CHANNEL_TONE[r.channel]}`}>{CHANNEL_LABEL[r.channel]}</span>
                  <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${STATUS_TONE[r.status]}`}>{r.statusLabel}</span>
                  {r.statusDetail && <span className="text-[11px] text-slate-500">{r.statusDetail}</span>}
                </div>
                <div className="text-xs text-slate-500">
                  ส่งเมื่อ {formatDateTime(r.createdAt)}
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
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700 space-y-0.5">
                  <p>
                    <strong>ออกในนาม:</strong> {r.payerName}
                    {r.branchName ? ` (${r.branchName})` : ''}
                  </p>
                  {r.payerAddress && (
                    <p className="break-words">
                      <strong>ที่อยู่:</strong> {r.payerAddress}
                    </p>
                  )}
                  {r.payerTaxId && (
                    <p>
                      <strong>เลขประจำตัวผู้เสียภาษี:</strong> {r.payerTaxId}
                    </p>
                  )}
                  {r.payerPhone && (
                    <p>
                      <strong>เบอร์โทรศัพท์:</strong> {r.payerPhone}
                    </p>
                  )}
                  {r.note && (
                    <p className="break-words">
                      <strong>หมายเหตุ:</strong> {r.note}
                    </p>
                  )}
                </div>
                {r.receiptNos.length > 0 && <p className="text-sm font-bold text-emerald-700">เลขที่ใบเสร็จ {r.receiptNos.join(', ')}</p>}
                {r.channel === 'company' && r.status === 'pending' && r.linkedReceiptNos.length > 0 && (
                  <p className="text-xs text-slate-500">ใบเสร็จในระบบของบิลในคำขอ: {r.linkedReceiptNos.join(', ')}</p>
                )}
                {r.rejectionReason && <p className="text-xs text-rose-700">เหตุผล: {r.rejectionReason}</p>}
                {r.reviewedAt && (
                  <p className="text-xs text-slate-500">
                    บันทึกโดย {r.reviewedBy} เมื่อ {formatDateTime(r.reviewedAt)}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap lg:flex-col gap-2 shrink-0 lg:w-40">
                <span className="text-base font-black text-slate-900 lg:text-right">{baht(r.totalAmount)}</span>
                {r.editable && r.status === 'pending' && (
                  <>
                    <Btn size="sm" variant="success" icon={CheckCircle2} disabled={busyId === r.id} onClick={() => setDialog({ request: r, mode: 'issue' })}>
                      ออกใบเสร็จแล้ว
                    </Btn>
                    <Btn size="sm" variant="danger" icon={XCircle} disabled={busyId === r.id} onClick={() => setDialog({ request: r, mode: 'reject' })}>
                      ปฏิเสธ
                    </Btn>
                  </>
                )}
                {r.editable && (r.status === 'issued' || r.status === 'rejected') && (
                  <Btn size="sm" variant="ghost" icon={Undo2} loading={busyId === r.id} onClick={() => review(r, 'reset')}>
                    ยกเลิกผล
                  </Btn>
                )}
                {onNavigateTab && (
                  <Btn size="sm" icon={ExternalLink} onClick={() => onNavigateTab('receipts')}>
                    ไปหน้าออกใบเสร็จ
                  </Btn>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {dialog && (
        <ResultDialog
          request={dialog.request}
          mode={dialog.mode}
          onClose={() => setDialog(null)}
          onConfirm={(value) => review(dialog.request, dialog.mode, value)}
        />
      )}
    </div>
  );
}
