'use client';

import React, { useState } from 'react';
import { ChevronDown, ClipboardList, Users } from 'lucide-react';
import { Card, EmptyNote, baht, formatThaiDate } from '@/components/account/accountUi';
import { BILL_STATUS_TONE, type SponsorBill } from '@/components/account/sponsorTypes';

/** ประวัติการลงทะเบียนแบบกลุ่มของบริษัท: หนึ่งแถวต่อหนึ่งรอบที่ส่งรายชื่อ (ล่าสุดก่อน) */
export function SponsorHistory({ bills }: { bills: SponsorBill[] }) {
  const [openBill, setOpenBill] = useState<string | null>(null);
  const sorted = [...bills].sort((a, b) => new Date(b.billDate).getTime() - new Date(a.billDate).getTime());

  return (
    <Card title="ประวัติการลงทะเบียน" icon={ClipboardList}>
      {sorted.length === 0 ? (
        <EmptyNote>บริษัทยังไม่มีประวัติการลงทะเบียน</EmptyNote>
      ) : (
        <ol className="space-y-3">
          {sorted.map((bill, idx) => {
            const open = openBill === bill.billNo;
            return (
              <li key={bill.billNo} className="rounded-xl border border-slate-200 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenBill(open ? null : bill.billNo)}
                  className="w-full text-left p-3.5 sm:p-4 flex items-start gap-3 hover:bg-slate-50 cursor-pointer"
                  aria-expanded={open}
                >
                  <span className="w-8 h-8 rounded-full bg-blue-50 text-brand-600 text-sm font-black flex items-center justify-center shrink-0">
                    {sorted.length - idx}
                  </span>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm sm:text-base font-bold text-slate-900">{bill.meetingName}</span>
                      <span className={`px-2 py-0.5 rounded-md border text-xs font-bold ${BILL_STATUS_TONE[bill.billStatus] || BILL_STATUS_TONE.pending}`}>
                        {bill.billStatusLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs sm:text-sm text-slate-600">
                      <span>{formatThaiDate(bill.billDate, true)}</span>
                      <span>{bill.billType}</span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {bill.attendees.length} คน
                      </span>
                      <span className="font-semibold text-slate-800">{baht(bill.billAmount)}</span>
                      {bill.couponCode && <span>คูปอง {bill.couponCode}</span>}
                    </div>
                    <div className="text-xs text-slate-500">เลขที่บิล {bill.billNo}</div>
                  </div>
                  <ChevronDown className={`w-5 h-5 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && (
                  <ul className="border-t border-slate-100 bg-slate-50/60 divide-y divide-slate-100">
                    {bill.attendees.map((a) => (
                      <li key={a.key} className="px-4 py-2.5 text-sm flex flex-wrap gap-x-3 gap-y-0.5">
                        <span className="font-semibold text-slate-900">
                          {a.seq}. {a.name}
                        </span>
                        {a.memberNo && <span className="text-slate-500">เลขสมาชิก {a.memberNo}</span>}
                        <span className="text-slate-600">{a.programs || 'การประชุมหลัก'}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}
