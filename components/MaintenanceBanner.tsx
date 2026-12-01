'use client';

import React from 'react';
import { Wrench } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';

// สวิตช์กลางช่วงปิดปรับปรุง: true = ขึ้นป้ายด้านบนหน้า login และปิดฟอร์มลงทะเบียนกับสมัครสมาชิกจากหน้าสาธารณะ
// (แอดมินยังทำรายการแทนได้จากเมนูแอดมิน)
export const SYSTEM_MAINTENANCE = true;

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
            {lang === 'th' ? 'ปิดระบบลงทะเบียนชั่วคราว' : 'Registration Temporarily Closed'}
          </p>
          <p className="mt-1 text-base text-amber-800 leading-relaxed">
            {lang === 'th'
              ? 'ขณะนี้ปิดเฉพาะการลงทะเบียนงานประชุม ส่วนอื่นของระบบยังใช้งานได้ตามปกติ ขออภัยในความไม่สะดวก'
              : 'Only conference registration is temporarily closed. Other parts of the system remain available. We apologize for the inconvenience.'}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * การ์ดแจ้งปิดรับลงทะเบียนและสมัครสมาชิกชั่วคราว แสดงแทนฟอร์มในหน้า login ช่วงปิดปรับปรุง
 */
export function MaintenanceClosedNotice({ variant = 'public' }: { variant?: 'public' | 'company' | 'conference' }) {
  const { lang } = useLanguage();

  if (variant === 'conference') {
    return (
      <div
        role="status"
        className="bg-white border border-amber-200 rounded-2xl sm:rounded-3xl p-6 sm:p-10 text-center space-y-3 sm:space-y-4 shadow-sm max-w-xl mx-auto w-full"
      >
        <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
          <Wrench className="w-7 h-7" />
        </div>
        <h3 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight text-balance">
          {lang === 'th' ? 'ปิดรับลงทะเบียนงานประชุมชั่วคราว' : 'Conference Registration Temporarily Closed'}
        </h3>
        <p className="text-base text-slate-600 leading-relaxed text-pretty">
          {lang === 'th'
            ? 'ระบบกำลังปิดปรับปรุง จะเปิดให้ลงทะเบียนงานประชุมอีกครั้งเมื่อปรับปรุงเสร็จ ส่วนการสมัครสมาชิกและต่ออายุสมาชิกใช้งานได้ที่แท็บสมัครสมาชิก'
            : 'The system is under maintenance. Conference registration will reopen once maintenance is complete. Membership applications and renewals are available in the membership tab.'}
        </p>
      </div>
    );
  }

  if (variant === 'company') {
    return (
      <div
        role="status"
        className="bg-white border border-amber-200 rounded-2xl sm:rounded-3xl p-6 sm:p-10 text-center space-y-3 sm:space-y-4 shadow-sm max-w-xl mx-auto w-full"
      >
        <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
          <Wrench className="w-7 h-7" />
        </div>
        <h3 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight text-balance">
          {lang === 'th' ? 'ปิดรับลงทะเบียนกลุ่มบริษัทชั่วคราว' : 'Company Group Registration Temporarily Closed'}
        </h3>
        <p className="text-base text-slate-600 leading-relaxed text-pretty">
          {lang === 'th'
            ? 'ระบบกำลังปิดปรับปรุง จะเปิดให้บริษัทส่งรายชื่ออีกครั้งเมื่อปรับปรุงเสร็จ กรุณาติดตามประกาศหรือติดต่อสมาคมฯ'
            : 'The system is under maintenance. Company group registration will reopen once maintenance is complete. Please follow the association’s announcements or contact the association.'}
        </p>
      </div>
    );
  }

  return (
    <div
      role="status"
      className="bg-white border border-amber-200 rounded-2xl sm:rounded-3xl p-6 sm:p-10 text-center space-y-3 sm:space-y-4 shadow-sm max-w-xl mx-auto w-full"
    >
      <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
        <Wrench className="w-7 h-7" />
      </div>
      <h3 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight text-balance">
        {lang === 'th' ? 'ปิดรับลงทะเบียนและสมัครสมาชิกชั่วคราว' : 'Registration and Membership Temporarily Closed'}
      </h3>
      <p className="text-base text-slate-600 leading-relaxed text-pretty">
        {lang === 'th'
          ? 'ระบบกำลังปิดปรับปรุง จะเปิดให้ลงทะเบียนและสมัครสมาชิกอีกครั้งเมื่อปรับปรุงเสร็จ กรุณาติดตามประกาศจากทางสมาคมฯ'
          : 'The system is under maintenance. Registration and membership applications will reopen once maintenance is complete. Please follow the association’s announcements.'}
      </p>
    </div>
  );
}
