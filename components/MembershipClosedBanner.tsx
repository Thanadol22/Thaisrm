'use client';

import React from 'react';
import { UserX } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { PUBLIC_EDITING_CLOSED } from '@/lib/publicEditing';

// เปิด/ปิดการรับสมัครสมาชิกจากหน้าสาธารณะ (แอดมินยังทำรายการแทนได้)
// ช่วงปิดปรับปรุง (PUBLIC_EDITING_CLOSED) ปิดการสมัครและต่ออายุไปด้วย
export const MEMBERSHIP_SIGNUP_CLOSED = PUBLIC_EDITING_CLOSED;

/**
 * ป้ายแจ้งปิดรับสมัครสมาชิก แสดงแทนฟอร์มสมัครสมาชิก
 */
export function MembershipClosedBanner() {
  const { lang } = useLanguage();

  return (
    <div
      role="status"
      className="bg-gradient-to-b from-amber-50/90 to-orange-50/40 border border-amber-200/80 rounded-2xl sm:rounded-3xl p-5 sm:p-8 text-center space-y-3 sm:space-y-4"
    >
      <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto shadow-xs">
        <UserX className="w-6 h-6 sm:w-7 sm:h-7" />
      </div>
      <div className="space-y-1.5 max-w-md mx-auto">
        <h3 className="text-lg sm:text-xl font-black text-slate-900">
          {lang === 'th' ? 'ปิดรับสมัครสมาชิกชั่วคราว' : 'Membership Applications Temporarily Closed'}
        </h3>
        <p className="text-base text-slate-600 leading-relaxed">
          {lang === 'th'
            ? 'ขณะนี้สมาคมฯ ปิดรับสมัครสมาชิกใหม่ชั่วคราว กรุณาติดตามประกาศเปิดรับสมัครรอบถัดไปจากทางสมาคมฯ'
            : 'The association is not accepting new membership applications at this time. Please follow our announcements for the next application period.'}
        </p>
      </div>
    </div>
  );
}
