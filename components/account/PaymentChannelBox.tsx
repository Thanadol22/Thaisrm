'use client';

import React, { useState } from 'react';
import { Check, Copy, Landmark } from 'lucide-react';

/** บัญชีรับเงินของสมาคม (ตั้งค่าในหน้าแอดมิน ส่งมาจาก API ของหน้า /account) */
export interface PaymentChannel {
  bankName: string;
  accountName: string;
  accountNo: string;
}

/** กล่องช่องทางการชำระเงิน ใช้ในหน้าแนบสลิปชำระเงินและแนบสลิปค่าบูธ */
export function PaymentChannelBox({ bank, note }: { bank: PaymentChannel; note?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(bank.accountNo.replace(/[^\d]/g, ''));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4 space-y-3">
      <div className="flex items-center gap-2 text-sm font-extrabold text-brand-600">
        <Landmark className="w-5 h-5" />
        ช่องทางการชำระเงิน
      </div>
      <dl className="grid grid-cols-1 sm:grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
        <dt className="font-semibold text-slate-500">ธนาคาร</dt>
        <dd className="font-bold text-slate-900">{bank.bankName}</dd>
        <dt className="font-semibold text-slate-500">ชื่อบัญชี</dt>
        <dd className="font-bold text-slate-900 break-words">{bank.accountName}</dd>
        <dt className="font-semibold text-slate-500 sm:self-center">เลขที่บัญชี</dt>
        <dd className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xl font-black tracking-wider text-slate-900">{bank.accountNo}</span>
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1 px-3 min-h-[36px] rounded-lg border border-blue-200 bg-white text-xs font-bold text-brand-600 hover:bg-blue-50 cursor-pointer"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? 'คัดลอกแล้ว' : 'คัดลอกเลขบัญชี'}
          </button>
        </dd>
      </dl>
      {note && <p className="text-xs text-slate-600">{note}</p>}
    </div>
  );
}
