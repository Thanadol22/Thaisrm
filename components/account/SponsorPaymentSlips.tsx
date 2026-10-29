'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, FileText, Receipt, RotateCw, Upload } from 'lucide-react';
import { uploadImageToStorage } from '@/lib/blobUpload';
import { PaymentChannelBox, type PaymentChannel } from '@/components/account/PaymentChannelBox';
import { registrationStatusBadge, registrationStatusLabel, type RegistrationStatusKey } from '@/lib/registrationStatus';
import { Alert, Card, EmptyNote, Spinner, baht, errorMessage, formatThaiDate, primaryButtonClass, useAccount, useAccountRequest } from '@/components/account/accountUi';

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
  receiptNo: string | null;
  createdAt: string;
}

const isPdf = (name: string) => name.toLowerCase().endsWith('.pdf');

function StatusBadge({ statusKey }: { statusKey: string }) {
  const key = PORTAL_TO_REGISTRATION_STATUS[statusKey] || 'pending';
  return <span className={`px-2 py-0.5 rounded-md border text-xs font-bold ${registrationStatusBadge(key)}`}>{registrationStatusLabel(key)}</span>;
}

function BillSummary({ item }: { item: PaymentItem }) {
  return (
    <div className="space-y-1 min-w-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm sm:text-base font-bold text-slate-900">{item.title}</span>
        <StatusBadge statusKey={item.statusKey} />
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs sm:text-sm text-slate-600">
        <span>{item.meetingName}</span>
        <span>เลขที่ {item.ticketCode}</span>
        <span>{formatThaiDate(item.createdAt)}</span>
        {item.receiptNo && <span>ใบเสร็จ {item.receiptNo}</span>}
      </div>
      {item.attendeeNames.length > 0 && <div className="text-xs text-slate-500 break-words">รายชื่อ {item.attendeeNames.join(', ')}</div>}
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
        <label className="relative flex items-center gap-3 flex-1 min-w-0 p-3 rounded-xl border-2 border-dashed border-slate-300 hover:border-[#0026b3] bg-white cursor-pointer">
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="ตัวอย่างสลิป" className="w-14 h-14 rounded-lg object-cover border border-slate-200 shrink-0" />
          ) : file ? (
            <FileText className="w-8 h-8 text-rose-500 shrink-0" />
          ) : (
            <Upload className="w-8 h-8 text-slate-400 shrink-0" />
          )}
          <span className="min-w-0">
            <span className="block text-sm font-bold text-slate-700 truncate">{file ? file.name : 'เลือกไฟล์สลิป'}</span>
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
export function SponsorPaymentSlips({ onPaid }: { onPaid: () => void }) {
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

      {others.length > 0 && (
        <Card title="รายการชำระเงินอื่น" icon={Receipt}>
          <ol className="divide-y divide-slate-100">
            {others.map((item) => (
              <li key={item.slipId} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <BillSummary item={item} />
                <div className="text-sm font-bold text-slate-900 shrink-0">{baht(item.amount)}</div>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}
