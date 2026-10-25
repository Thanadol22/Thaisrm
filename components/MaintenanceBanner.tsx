'use client';

import React from 'react';
import { Wrench } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';

/**
 * ป้ายแจ้งระบบปิดปรับปรุง แสดงที่ด้านบนของฟอร์มในหน้า login
 */
export function MaintenanceBanner() {
  const { lang } = useLanguage();

  return (
    <div role="status" className="w-full bg-amber-50 border-b border-amber-200 px-4 sm:px-8 lg:px-12 py-4 sm:py-5">
      <div className="flex items-start gap-3 sm:gap-4">
        <span className="flex items-center justify-center w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-amber-100 text-amber-600 shrink-0">
          <Wrench className="w-6 h-6" />
        </span>
        <div className="min-w-0">
          <p className="text-lg sm:text-xl font-black text-amber-900 leading-tight">
            {lang === 'th' ? 'ระบบปิดปรับปรุงชั่วคราว' : 'System Under Maintenance'}
          </p>
          <p className="mt-1 text-base text-amber-800 leading-relaxed">
            {lang === 'th'
              ? 'ขณะนี้ระบบอยู่ระหว่างการปรับปรุง ขออภัยในความไม่สะดวก'
              : 'The system is currently under maintenance. We apologize for the inconvenience.'}
          </p>
        </div>
      </div>
    </div>
  );
}
