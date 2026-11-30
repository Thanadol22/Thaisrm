'use client';

import React from 'react';
import { MapPin, Receipt } from 'lucide-react';
import { brandInputClass } from '@/components/ui/brand';
import { normalizeTaxId, receiptNeedsTaxDetails, type ReceiptRequest } from '@/lib/receiptRequest';

/**
 * กล่องขอใบเสร็จรับเงิน ใช้ร่วมกันระหว่างหน้าลงทะเบียนงานประชุมและหน้าสมัครสมาชิก
 * กฎข้อมูลที่ต้องกรอกอยู่ที่ lib/receiptRequest.ts
 * - รายบุคคล ในนามตนเอง: แสดงชื่อและสถานที่ทำงานจากข้อมูลผู้สมัคร กรอกเพิ่มแค่เบอร์โทรศัพท์
 * - แบบกลุ่ม (ในนามบริษัท) หรือในนามอื่น: กรอกชื่อ ที่อยู่ เลขประจำตัวผู้เสียภาษี และเบอร์โทรศัพท์
 */
export function ReceiptRequestFields({
  value,
  onChange,
  isGroup,
  lang,
  pickupNote,
  companyName,
  self,
}: {
  value: ReceiptRequest;
  onChange: (patch: Partial<ReceiptRequest>) => void;
  isGroup: boolean;
  lang: string;
  /** ข้อความแจ้งการรับใบเสร็จจากหน้าตั้งค่าระบบ */
  pickupNote: string;
  /** ชื่อบริษัทที่เติมให้ก่อนเมื่อออกในนามบริษัท (แบบกลุ่ม) */
  companyName?: string | null;
  /** ข้อมูลผู้สมัครที่ใช้ออกใบเสร็จในนามตนเอง */
  self: { nameTh?: string | null; nameEn?: string | null; workplace?: string | null };
}) {
  const th = lang === 'th';
  const prefillCompany = (issueTo: ReceiptRequest['issueTo']) =>
    isGroup && issueTo === 'self' && !value.name.trim() && companyName ? { name: companyName } : {};

  const issueOptions = [
    { value: 'self' as const, th: isGroup ? 'ออกในนามบริษัท' : 'ออกในนามตนเอง', en: isGroup ? 'Issue to the company' : 'Issue to myself' },
    { value: 'other' as const, th: 'ออกในนามอื่น', en: 'Issue to another name' },
  ];

  const phoneField = (
    <div className="space-y-1">
      <label className="text-xs font-bold text-slate-600 block">
        {th ? 'เบอร์โทรศัพท์' : 'Phone number'}&nbsp;<span className="text-rose-500">*</span>
      </label>
      <input
        type="tel"
        inputMode="tel"
        value={value.phone}
        onChange={(e) => onChange({ phone: e.target.value })}
        maxLength={30}
        className={brandInputClass}
      />
    </div>
  );

  return (
    <div
      className={`rounded-xl sm:rounded-2xl border transition-all ${
        value.wanted ? 'bg-sky-50 border-sky-500 ring-1 ring-sky-500/30' : 'bg-sky-50 border-sky-300 hover:border-sky-400'
      }`}
    >
      <label className="flex items-center gap-3 p-3 sm:p-4 cursor-pointer">
        <input
          type="checkbox"
          checked={value.wanted}
          onChange={(e) => onChange({ wanted: e.target.checked, ...(e.target.checked ? prefillCompany(value.issueTo) : {}) })}
          className="w-5 h-5 accent-sky-600 shrink-0"
        />
        <Receipt className="w-4 h-4 text-sky-600 shrink-0" />
        <span className="text-sm font-extrabold text-sky-900 leading-snug">{th ? 'ต้องการใบเสร็จรับเงิน' : 'I need an official receipt'}</span>
      </label>

      {value.wanted && (
        <div className="px-3 sm:px-4 pb-3 sm:pb-4 pt-2.5 border-t border-sky-200 space-y-3">
          {pickupNote && (
            <p className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-white border border-sky-200 text-[13px] font-semibold text-sky-900 leading-relaxed text-pretty">
              <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-sky-600" />
              <span>{pickupNote}</span>
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 sm:gap-3">
            {issueOptions.map((opt) => {
              const active = value.issueTo === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange({ issueTo: opt.value, ...prefillCompany(opt.value) })}
                  className={`py-2 px-3 sm:px-4 rounded-xl border text-sm font-bold transition-all flex items-center justify-center gap-2 min-h-[42px] cursor-pointer active:scale-95 ${
                    active
                      ? 'bg-white border-sky-500 text-sky-700 shadow-2xs ring-1 ring-sky-500/30 font-black'
                      : 'bg-white border-slate-200 hover:border-slate-300 text-slate-600 font-medium'
                  }`}
                >
                  <span className="text-center leading-snug text-balance">{th ? opt.th : opt.en}</span>
                </button>
              );
            })}
          </div>

          {!receiptNeedsTaxDetails(value, isGroup) ? (
            <div className="space-y-2.5">
              {/* ในนามตนเอง: ชื่อและสถานที่ทำงานใช้ข้อมูลผู้สมัครด้านบน */}
              <dl className="grid grid-cols-1 sm:grid-cols-[9rem_1fr] gap-x-3 gap-y-1 px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-[13px]">
                <dt className="font-bold text-slate-500">{th ? 'ชื่อ-นามสกุลภาษาไทย' : 'Name in Thai'}</dt>
                <dd className="font-semibold text-slate-900 break-words">{self.nameTh?.trim() || '-'}</dd>
                <dt className="font-bold text-slate-500">{th ? 'ชื่อ-นามสกุลภาษาอังกฤษ' : 'Name in English'}</dt>
                <dd className="font-semibold text-slate-900 break-words">{self.nameEn?.trim() || '-'}</dd>
                <dt className="font-bold text-slate-500">{th ? 'สถานที่ทำงาน' : 'Workplace'}</dt>
                <dd className="font-semibold text-slate-900 break-words">{self.workplace?.trim() || '-'}</dd>
              </dl>
              {phoneField}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-bold text-slate-600 block">
                  {isGroup && value.issueTo === 'self' ? (th ? 'ชื่อบริษัท' : 'Company name') : th ? 'ชื่อบุคคลหรือบริษัท' : 'Name or company'}
                  &nbsp;<span className="text-rose-500">*</span>
                </label>
                <input type="text" value={value.name} onChange={(e) => onChange({ name: e.target.value })} maxLength={255} className={brandInputClass} />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-bold text-slate-600 block">
                  {th ? 'ที่อยู่' : 'Address'}&nbsp;<span className="text-rose-500">*</span>
                </label>
                <textarea
                  value={value.address}
                  onChange={(e) => onChange({ address: e.target.value })}
                  maxLength={500}
                  rows={2}
                  className={`${brandInputClass} resize-none leading-relaxed`}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600 block">
                  {th ? 'เลขประจำตัวผู้เสียภาษี' : 'Tax ID'}&nbsp;<span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={value.taxId}
                  onChange={(e) => onChange({ taxId: normalizeTaxId(e.target.value) })}
                  placeholder={th ? 'ตัวเลข 13 หลัก' : '13 digits'}
                  className={brandInputClass}
                />
              </div>
              {phoneField}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
