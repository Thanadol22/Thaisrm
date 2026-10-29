'use client';

import { useLanguage } from '@/context/LanguageContext';

const LABEL = {
  self: {
    th: 'ข้าพเจ้าได้อ่านและยินยอมให้สมาคมเก็บ ใช้ และเปิดเผยข้อมูลส่วนบุคคลข้างต้นเพื่อการลงทะเบียน การชำระเงิน และการเข้าร่วมประชุม ตาม',
    en: 'I have read and agree to the association collecting, using and disclosing the personal data above for registration, payment and attendance, as described in the',
  },
  onBehalf: {
    th: 'ข้าพเจ้ายืนยันว่าได้รับความยินยอมจากผู้ลงทะเบียนทุกคนในการส่งข้อมูลส่วนบุคคลให้สมาคมเพื่อการลงทะเบียน การชำระเงิน และการเข้าร่วมประชุม ตาม',
    en: 'I confirm that every attendee has agreed to their personal data being submitted to the association for registration, payment and attendance, as described in the',
  },
} as const;

export const PRIVACY_CONSENT_REQUIRED = {
  th: 'กรุณาอ่านและติ๊กยินยอมนโยบายความเป็นส่วนตัวก่อนดำเนินการต่อ',
  en: 'Please read and accept the Privacy Policy before continuing.',
} as const;

/**
 * ช่องติ๊กยินยอมนโยบายความเป็นส่วนตัวก่อนส่งข้อมูลส่วนบุคคล
 * onBehalf = ผู้กรอกส่งข้อมูลของคนอื่น (บริษัทลงทะเบียนแบบกลุ่ม)
 * label = ข้อความแทนค่าเริ่มต้น (ต่อท้ายด้วยลิงก์นโยบายเสมอ)
 */
export function PrivacyConsentCheckbox({
  checked,
  onChange,
  onBehalf = false,
  label,
  tone = 'light',
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  onBehalf?: boolean;
  label?: string;
  /** dark = วางบนพื้นเข้ม */
  tone?: 'light' | 'dark';
}) {
  const { lang } = useLanguage();
  const text = label ?? LABEL[onBehalf ? 'onBehalf' : 'self'][lang];
  const policy = lang === 'th' ? 'นโยบายความเป็นส่วนตัว' : 'Privacy Policy';
  const dark = tone === 'dark';
  return (
    <label
      className={`flex items-start gap-2.5 sm:gap-3 cursor-pointer rounded-2xl p-3.5 sm:p-4 border ${
        dark ? 'bg-slate-900 border-slate-700' : 'bg-white border-slate-200 shadow-2xs'
      }`}
    >
      <input
        type="checkbox"
        name="privacy_consent"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 text-brand-600 focus:ring-brand-600 rounded border-slate-300 mt-0.5 shrink-0 cursor-pointer"
      />
      <span className={`text-xs sm:text-sm font-medium leading-relaxed text-pretty ${dark ? 'text-slate-300' : 'text-slate-700'}`}>
        {text}{' '}
        {/* เปิดแท็บใหม่ ข้อมูลที่กรอกไว้จะไม่หาย */}
        <a
          href="/privacy"
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="font-bold text-brand-600 underline underline-offset-2"
        >
          {policy}
        </a>
        &nbsp;<span className="text-red-500">*</span>
      </span>
    </label>
  );
}
