'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, FileText, RotateCw, Store, Upload } from 'lucide-react';
import { uploadImageToStorage } from '@/lib/blobUpload';
import type { BoothSlipDto } from '@/lib/services/boothSlipService';
import { PaymentChannelBox, type PaymentChannel } from '@/components/account/PaymentChannelBox';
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
  activeFilterCount,
  countOptions,
  errorMessage,
  formatThaiDate,
  primaryButtonClass,
  resultText,
  useAccount,
  useAccountRequest,
  usePagedList,
} from '@/components/account/accountUi';

const STATUS_TONE: Record<BoothSlipDto['status'], string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  rejected: 'bg-rose-50 text-rose-800 border-rose-200',
};

const isPdf = (name: string) => name.split('?')[0].toLowerCase().endsWith('.pdf');

const time = (s: BoothSlipDto) => new Date(s.createdAt).getTime();
const SORTS = {
  newest: { label: 'ส่งล่าสุดก่อน', compare: (a: BoothSlipDto, b: BoothSlipDto) => time(b) - time(a) },
  oldest: { label: 'ส่งเก่าสุดก่อน', compare: (a: BoothSlipDto, b: BoothSlipDto) => time(a) - time(b) },
  meeting_asc: {
    label: 'ชื่อการประชุม A ถึง Z',
    compare: (a: BoothSlipDto, b: BoothSlipDto) => a.meetingName.localeCompare(b.meetingName, 'th') || time(b) - time(a),
  },
} as const;
type SortKey = keyof typeof SORTS;
const DEFAULT_FILTERS = { status: 'all', sort: 'newest' as SortKey };

/** สลิปค่าบูธที่ส่งแล้ว: กรองสถานะ เรียงตามวันที่ส่ง และแบ่งหน้า (เลขลำดับนับตามวันที่ส่ง คงเดิมเมื่อกรอง) */
function SentBoothSlips({ slips }: { slips: BoothSlipDto[] }) {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const statusOptions = useMemo(() => countOptions(slips, (s) => s.status, (s) => s.statusLabel), [slips]);
  const seqOf = useMemo(() => new Map([...slips].sort((a, b) => time(a) - time(b)).map((s, i) => [s.id, i + 1])), [slips]);
  const visible = useMemo(
    () =>
      slips
        .filter((s) => filters.status === 'all' || s.status === filters.status)
        .sort(SORTS[filters.sort].compare),
    [slips, filters]
  );
  const { anchorRef: listRef, ...pager } = usePagedList(visible, { pageSize: 10, resetKey: JSON.stringify(filters) });
  const isFiltered = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);

  if (slips.length === 0) return <EmptyNote>ยังไม่มีสลิปค่าบูธ</EmptyNote>;

  return (
    <div className="space-y-4">
      {slips.length >= SHOW_FILTERS_FROM && (
        <FilterBar
          resultText={resultText(visible.length, slips.length)}
          onReset={isFiltered ? () => setFilters(DEFAULT_FILTERS) : undefined}
          activeCount={activeFilterCount(filters, DEFAULT_FILTERS)}
        >
          <FilterField label="สถานะ">
            <Select value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
              <option value="all">ทุกสถานะ</option>
              {statusOptions.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label} ({o.count})
                </option>
              ))}
            </Select>
          </FilterField>
          <FilterField label="เรียงตาม">
            <Select value={filters.sort} onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value as SortKey }))}>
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
        <EmptyNote>ไม่พบสลิปตามตัวกรอง</EmptyNote>
      ) : (
        <ol ref={listRef} className="space-y-2 scroll-mt-24">
          {pager.pageItems.map((s) => (
            <li key={s.id} className="flex flex-wrap items-start gap-3 p-3 rounded-xl border border-slate-200">
              <span className="w-7 text-right text-sm font-bold text-slate-400 shrink-0">{seqOf.get(s.id)}.</span>
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 rounded-md border text-xs font-bold ${STATUS_TONE[s.status]}`}>{s.statusLabel}</span>
                  <span className="text-sm text-slate-700">{s.meetingName}</span>
                </div>
                <div className="text-xs text-slate-500">ส่งเมื่อ {formatThaiDate(s.createdAt, true)}</div>
                {s.status === 'rejected' && s.rejectionReason && <p className="text-sm text-rose-700">เหตุผล: {s.rejectionReason} กรุณาส่งสลิปใหม่</p>}
              </div>
              <a href={s.slipUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-bold text-brand-600 hover:underline">
                <Eye className="w-4 h-4" />
                ดูสลิป
              </a>
            </li>
          ))}
        </ol>
      )}
      <Pagination {...pager} itemLabel="สลิป" />
    </div>
  );
}

/** อัปโหลดสลิปค่าบูธ: ฟอร์มมีแค่ไฟล์สลิป ด้านล่างเป็นรายการที่เคยส่งพร้อมสถานะ */
export function SponsorBoothSlips() {
  const request = useAccountRequest();
  const { notify } = useAccount();
  const [slips, setSlips] = useState<BoothSlipDto[] | null>(null);
  const [meeting, setMeeting] = useState<{ meeting_id: string; meeting_name: string } | null>(null);
  const [bank, setBank] = useState<PaymentChannel | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await request('/api/account/sponsor/booth-slips');
      setSlips(data.slips);
      setMeeting(data.meeting);
      setBank(data.bank);
    } catch (err) {
      setError(errorMessage(err, 'โหลดรายการไม่สำเร็จ'));
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!file || isPdf(file.name)) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return setError('กรุณาเลือกไฟล์สลิป');
    if (file.size > 10 * 1024 * 1024) return setError('ขนาดไฟล์เกิน 10MB');
    setSubmitting(true);
    setError('');
    try {
      const uploaded = await uploadImageToStorage(file, 'slips');
      const data = await request('/api/account/sponsor/booth-slips', { body: { slipUrl: uploaded.url } });
      setSlips((prev) => [data.slip, ...(prev || [])]);
      setFile(null);
      notify(data.message || 'ส่งสลิปค่าบูธเรียบร้อยแล้ว');
    } catch (err) {
      setError(errorMessage(err, 'ส่งสลิปไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card title="แนบสลิปค่าบูธ" icon={Store}>
        <form onSubmit={submit} className="space-y-4">
          {meeting && <p className="text-sm text-slate-600">การประชุม {meeting.meeting_name}</p>}
          {bank && <PaymentChannelBox bank={bank} note="โอนค่าบูธเข้าบัญชีนี้ แล้วแนบสลิปด้านล่าง" />}
          {error && <Alert type="error">{error}</Alert>}
          <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-2xl border-2 border-dashed border-slate-300 hover:border-brand-600 bg-slate-50 cursor-pointer text-center relative">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="ตัวอย่างสลิป" className="max-h-64 rounded-xl border border-slate-200 object-contain" />
            ) : file ? (
              <FileText className="w-10 h-10 text-rose-500" />
            ) : (
              <Upload className="w-10 h-10 text-slate-400" />
            )}
            <span className="text-sm font-bold text-slate-700 break-all">{file ? file.name : 'แตะเพื่อเลือกไฟล์สลิป'}</span>
            <span className="text-xs text-slate-500">ไฟล์ JPG, PNG หรือ PDF ขนาดไม่เกิน 10MB</span>
            <input
              type="file"
              accept="image/*,application/pdf,.pdf"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setError('');
                e.target.value = '';
              }}
              className="absolute inset-0 opacity-0 cursor-pointer"
            />
          </label>
          <button type="submit" disabled={submitting || !file} className={`${primaryButtonClass} w-full`}>
            {submitting ? <RotateCw className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
            {submitting ? 'กำลังส่ง...' : 'ส่งสลิป'}
          </button>
        </form>
      </Card>

      <Card title="สลิปค่าบูธที่ส่งแล้ว">
        {!slips ? <Spinner /> : <SentBoothSlips slips={slips} />}
      </Card>
    </div>
  );
}
