'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CreditCard, FileText, Receipt, RotateCw, Upload } from 'lucide-react';
import { uploadImageToStorage } from '@/lib/blobUpload';
import { PaymentChannelBox, type PaymentChannel } from '@/components/account/PaymentChannelBox';
import { registrationStatusBadge, registrationStatusLabel, type RegistrationStatusKey } from '@/lib/registrationStatus';
import type { BillReceiptStatus } from '@/lib/statusLabels';
import { BrandButton } from '@/components/ui/brand';
import { BillReceiptBadge, BillStatusBadge } from '@/components/account/BillBadges';
import type { SponsorTab } from '@/components/account/sponsorTypes';
import {
  Alert,
  Card,
  EmptyNote,
  FilterBar,
  FilterField,
  Pagination,
  PersonName,
  SHOW_FILTERS_FROM,
  SearchInput,
  Select,
  Spinner,
  baht,
  activeFilterCount,
  countOptions,
  errorMessage,
  formatThaiDate,
  matchesQuery,
  primaryButtonClass,
  resultText,
  useAccount,
  useAccountRequest,
  usePagedList,
} from '@/components/account/accountUi';

/** สถานะของพอร์ทัลบริษัท → สถานะกลาง (ตรงกับ lib/services/sponsorPortalService) */
const PORTAL_TO_REGISTRATION_STATUS: Record<string, RegistrationStatusKey> = {
  confirmed: 'registered',
  approved_awaiting_payment: 'registered_awaiting_payment',
  pending_payment_review: 'pending_payment_review',
  awaiting_payment: 'pending_pay_later',
  pending_review: 'pending',
  rejected: 'rejected',
};

interface PaymentItem {
  /** ชื่อรอบ สถานะบิล และใบเสร็จ จากระบบกลาง (ตรงกับแท็บบิลและขอใบเสร็จ) */
  billTitle: string;
  billType: string;
  billStatus: string;
  billStatusLabel: string;
  receipt: BillReceiptStatus;
  receiptLabel: string;
  canRequestReceipt: boolean;
  slipId: string;
  ticketCode: string;
  meetingName: string;
  title: string;
  amount: number;
  itemStatus: string;
  statusKey: string;
  requiresSlipUpload: boolean;
  rejectionReason: string | null;
  attendeeNames: string[];
  attendees: { name: string; nameEn: string }[];
  createdAt: string;
}

const isPdf = (name: string) => name.toLowerCase().endsWith('.pdf');

const statusLabelOf = (item: PaymentItem) => item.billStatusLabel || registrationStatusLabel(PORTAL_TO_REGISTRATION_STATUS[item.statusKey] || 'pending');
const time = (item: PaymentItem) => new Date(item.createdAt).getTime();
const SORTS = {
  newest: { label: 'ล่าสุดก่อน', compare: (a: PaymentItem, b: PaymentItem) => time(b) - time(a) },
  oldest: { label: 'เก่าสุดก่อน', compare: (a: PaymentItem, b: PaymentItem) => time(a) - time(b) },
  amount_desc: { label: 'ยอดเงินมากไปน้อย', compare: (a: PaymentItem, b: PaymentItem) => b.amount - a.amount || time(b) - time(a) },
  amount_asc: { label: 'ยอดเงินน้อยไปมาก', compare: (a: PaymentItem, b: PaymentItem) => a.amount - b.amount || time(b) - time(a) },
  meeting_asc: {
    label: 'ชื่อการประชุม A ถึง Z',
    compare: (a: PaymentItem, b: PaymentItem) => a.meetingName.localeCompare(b.meetingName, 'th') || time(b) - time(a),
  },
} as const;
type SortKey = keyof typeof SORTS;
const DEFAULT_FILTERS = { query: '', status: 'all', sort: 'newest' as SortKey };

/** รายการที่ไม่ต้องแนบสลิปแล้ว (ชำระแล้ว รอตรวจ ฟรี ฯลฯ): ค้นหา กรองสถานะ เรียง และแบ่งหน้า */
function OtherPayments({ items, onNavigate }: { items: PaymentItem[]; onNavigate: (tab: SponsorTab) => void }) {
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const set = <K extends keyof typeof DEFAULT_FILTERS>(key: K, value: (typeof DEFAULT_FILTERS)[K]) => setFilters((f) => ({ ...f, [key]: value }));
  const statusOptions = useMemo(() => countOptions(items, (i) => i.statusKey, statusLabelOf), [items]);
  const visible = useMemo(
    () =>
      items
        .filter(
          (i) =>
            matchesQuery(filters.query, i.title, i.ticketCode, i.meetingName, ...i.attendees.flatMap((a) => [a.name, a.nameEn])) &&
            (filters.status === 'all' || i.statusKey === filters.status)
        )
        .sort(SORTS[filters.sort].compare),
    [items, filters]
  );
  const { anchorRef: listRef, ...pager } = usePagedList(visible, { pageSize: 10, resetKey: JSON.stringify(filters) });
  const isFiltered = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);

  return (
    <Card title="รายการชำระเงินอื่น" icon={Receipt}>
      <div className="space-y-4">
        {items.length >= SHOW_FILTERS_FROM && (
          <FilterBar
            resultText={resultText(visible.length, items.length)}
            onReset={isFiltered ? () => setFilters(DEFAULT_FILTERS) : undefined}
            activeCount={activeFilterCount(filters, DEFAULT_FILTERS)}
            pinned={
              <FilterField label="ค้นหา">
                <SearchInput value={filters.query} onChange={(e) => set('query', e.target.value)} placeholder="ชื่อผู้ลงทะเบียน หรือเลขที่บิล" />
              </FilterField>
            }
          >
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
          <ol ref={listRef} className="divide-y divide-slate-100 scroll-mt-24">
            {pager.pageItems.map((item) => (
              <li key={item.slipId} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <BillSummary item={item} />
                <div className="flex sm:flex-col items-center sm:items-end gap-2 shrink-0">
                  <div className="text-sm font-bold text-slate-900">{baht(item.amount)}</div>
                  {item.canRequestReceipt && (
                    <BrandButton variant="secondary" size="sm" icon={FileText} onClick={() => onNavigate('receipts')}>
                      ขอใบเสร็จ
                    </BrandButton>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
        <Pagination {...pager} />
      </div>
    </Card>
  );
}

function StatusBadge({ statusKey }: { statusKey: string }) {
  const key = PORTAL_TO_REGISTRATION_STATUS[statusKey] || 'pending';
  return <span className={`px-2 py-0.5 rounded-md border text-xs font-bold ${registrationStatusBadge(key)}`}>{registrationStatusLabel(key)}</span>;
}

function BillSummary({ item }: { item: PaymentItem }) {
  return (
    <div className="space-y-1 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm sm:text-base font-bold text-slate-900">{item.billTitle || item.title}</span>
        {item.billStatusLabel ? <BillStatusBadge status={item.billStatus} label={item.billStatusLabel} /> : <StatusBadge statusKey={item.statusKey} />}
        <BillReceiptBadge status={item.receipt} label={item.receiptLabel} />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs sm:text-sm text-slate-600">
        {item.billTitle && <span>{item.billType || item.title}</span>}
        <span>{item.meetingName}</span>
        <span>เลขที่ {item.ticketCode}</span>
        <span>{formatThaiDate(item.createdAt)}</span>
      </div>
      {item.attendees.length > 0 && (
        <div className="pt-1 space-y-1">
          <div className="text-xs font-semibold text-slate-500">รายชื่อ {item.attendees.length} คน</div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
            {item.attendees.map((a, i) => (
              <li key={i} className="flex items-start gap-1.5">
                <span className="w-5 text-right text-xs text-slate-400 shrink-0 pt-0.5">{i + 1}.</span>
                <PersonName name={a.name} nameEn={a.nameEn} size="sm" />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** แนบสลิปบิลหนึ่งใบ: เลือกไฟล์แล้วส่ง (ยอดเงินและข้อมูลอื่นใช้ตามบิลเดิม) */
function AttachForm({ item, onSubmit }: { item: PaymentItem; onSubmit: (item: PaymentItem, file: File) => Promise<void> }) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!file || isPdf(file.name)) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const submit = async () => {
    if (!file) return setError('กรุณาเลือกไฟล์สลิป');
    if (file.size > 10 * 1024 * 1024) return setError('ขนาดไฟล์เกิน 10MB');
    setSubmitting(true);
    setError('');
    try {
      await onSubmit(item, file);
    } catch (err) {
      setError(errorMessage(err, 'แนบสลิปไม่สำเร็จ กรุณาลองใหม่อีกครั้ง'));
      setSubmitting(false);
    }
  };

  return (
    <li className="rounded-xl border border-orange-200 bg-orange-50/40 p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
        <BillSummary item={item} />
        <div className="sm:text-right shrink-0">
          <div className="text-xs text-slate-500">ยอดที่ต้องชำระ</div>
          <div className="text-lg font-black text-slate-900">{baht(item.amount)}</div>
        </div>
      </div>
      {item.rejectionReason && <Alert type="error">เหตุผลที่ส่งกลับ: {item.rejectionReason}</Alert>}
      {error && <Alert type="error">{error}</Alert>}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <label className="relative flex items-center gap-3 flex-1 min-w-0 p-3 rounded-xl border-2 border-dashed border-slate-300 hover:border-brand-600 bg-white cursor-pointer">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="ตัวอย่างสลิป" className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0" />
          ) : file ? (
            <FileText className="w-8 h-8 text-rose-500 shrink-0" />
          ) : (
            <Upload className="w-8 h-8 text-slate-400 shrink-0" />
          )}
          <span className="min-w-0">
            <span className="block text-sm font-bold text-slate-700 break-all">{file ? file.name : 'เลือกไฟล์สลิป'}</span>
            <span className="block text-xs text-slate-500">JPG, PNG หรือ PDF ไม่เกิน 10MB</span>
          </span>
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
        <button type="button" onClick={submit} disabled={submitting || !file} className={`${primaryButtonClass} shrink-0`}>
          {submitting ? <RotateCw className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
          {submitting ? 'กำลังส่ง...' : 'ส่งสลิป'}
        </button>
      </div>
    </li>
  );
}

/** แนบสลิปสำหรับบิลชำระภายหลัง และบิลที่ถูกส่งกลับให้แก้ไข (หลักการเดียวกับพอร์ทัลบริษัทเดิม) */
export function SponsorPaymentSlips({ onPaid, onNavigate }: { onPaid: () => void; onNavigate: (tab: SponsorTab) => void }) {
  const request = useAccountRequest();
  const { notify } = useAccount();
  const [items, setItems] = useState<PaymentItem[] | null>(null);
  const [bank, setBank] = useState<PaymentChannel | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await request<{ items: PaymentItem[]; bank: PaymentChannel }>('/api/account/sponsor/payment-slips');
      setItems(data.items);
      setBank(data.bank);
    } catch (err) {
      setError(errorMessage(err, 'โหลดรายการชำระเงินไม่สำเร็จ'));
    }
  }, [request]);

  useEffect(() => {
    load();
  }, [load]);

  const attach = async (item: PaymentItem, file: File) => {
    const uploaded = await uploadImageToStorage(file, 'slips');
    const data = await request<{ items: PaymentItem[]; message: string }>('/api/account/sponsor/payment-slips', {
      body: { slipId: item.slipId, slipUrl: uploaded.url },
    });
    setItems(data.items);
    notify(data.message);
    onPaid();
  };

  if (error) return <Alert type="error">{error}</Alert>;
  if (!items) return <Spinner />;

  const pending = items.filter((i) => i.requiresSlipUpload);
  const others = items.filter((i) => !i.requiresSlipUpload);
  const outstanding = pending.reduce((sum, i) => sum + i.amount, 0);

  return (
    <div className="space-y-4">
      <Card title="แนบสลิปชำระเงิน" icon={CreditCard}>
        {pending.length === 0 ? (
          <EmptyNote>ไม่มีรายการที่ต้องแนบสลิป</EmptyNote>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-slate-700">
              มี {pending.length} รายการที่ต้องแนบสลิป ยอดรวม <span className="font-bold">{baht(outstanding)}</span> แนบสลิปแยกตามแต่ละรายการ
            </p>
            {bank && <PaymentChannelBox bank={bank} note="โอนตามยอดของแต่ละรายการ แล้วแนบสลิปในรายการนั้น" />}
            <ol className="space-y-3">
              {pending.map((item) => (
                <AttachForm key={item.slipId} item={item} onSubmit={attach} />
              ))}
            </ol>
          </div>
        )}
      </Card>

      {others.length > 0 && <OtherPayments items={others} onNavigate={onNavigate} />}
    </div>
  );
}
