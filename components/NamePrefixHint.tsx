'use client';

import { Info } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';

/** ข้อความใต้ช่องกรอกชื่อ-นามสกุล บอกว่าไม่ต้องใส่คำนำหน้าชื่อ */
export default function NamePrefixHint({
  script,
  className = 'text-slate-500',
}: {
  /** ช่องนี้กรอกชื่อภาษาไทยหรือภาษาอังกฤษ ใช้เลือกตัวอย่างคำนำหน้า */
  script: 'th' | 'en';
  className?: string;
}) {
  const { lang } = useLanguage();
  const examples = script === 'th' ? 'นาย นาง นางสาว ดร. พญ. นพ.' : 'Mr. Mrs. Ms. Miss Dr.';
  const text =
    lang === 'th'
      ? `ไม่ต้องใส่คำนำหน้าชื่อ เช่น ${examples}`
      : `Do not include a title, e.g. ${examples}`;

  return (
    <p className={`mt-1 flex items-start gap-1 text-[11px] font-medium leading-snug ${className}`}>
      <Info className="w-3 h-3 mt-px shrink-0" />
      <span>{text}</span>
    </p>
  );
}
