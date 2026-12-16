'use client';

import React from 'react';
import Link from 'next/link';
import { Wrench } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { BrandPage, brandButtonVariants } from '@/components/ui/brand';
import { PUBLIC_EDITING_CLOSED } from '@/lib/publicEditing';

// สวิตช์กลางช่วงปิดปรับปรุง: true = ขึ้นป้ายด้านบนหน้า login และปิดฟอร์มลงทะเบียนกับสมัครสมาชิกจากหน้าสาธารณะ
// (แอดมินยังทำรายการแทนได้จากเมนูแอดมิน)
export const SYSTEM_MAINTENANCE = false;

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
            {PUBLIC_EDITING_CLOSED
              ? lang === 'th' ? 'ปิดปรับปรุงระบบชั่วคราว' : 'System Temporarily Under Maintenance'
              : lang === 'th' ? 'ปิดระบบลงทะเบียนชั่วคราว' : 'Registration Temporarily Closed'}
          </p>
          <p className="mt-1 text-base text-amber-800 leading-relaxed">
            {PUBLIC_EDITING_CLOSED
              ? lang === 'th'
                ? 'ขณะนี้ปิดการลงทะเบียน สมัครสมาชิก แก้ไขข้อมูล แนบสลิป และดูวิดีโอย้อนหลังชั่วคราว ขออภัยในความไม่สะดวก'
                : 'Registration, membership applications, data updates, slip uploads and replays are temporarily closed. We apologize for the inconvenience.'
              : lang === 'th'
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
export function MaintenanceClosedNotice({ variant = 'public' }: { variant?: 'public' | 'company' | 'conference' | 'system' }) {
  const { lang } = useLanguage();

  if (variant === 'system') {
    return (
      <div
        role="status"
        className="bg-white border border-amber-200 rounded-2xl sm:rounded-3xl p-6 sm:p-10 text-center space-y-3 sm:space-y-4 shadow-sm max-w-xl mx-auto w-full"
      >
        <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
          <Wrench className="w-7 h-7" />
        </div>
        <h3 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight text-balance">
          {lang === 'th' ? 'ปิดปรับปรุงระบบชั่วคราว' : 'System Temporarily Under Maintenance'}
        </h3>
        <p className="text-base text-slate-600 leading-relaxed text-pretty">
          {lang === 'th'
            ? 'ขณะนี้ยังไม่เปิดให้ลงทะเบียน สมัครสมาชิก แก้ไขข้อมูล แนบสลิป หรือดูวิดีโอย้อนหลัง จะเปิดอีกครั้งเมื่อปรับปรุงเสร็จ หากต้องการความช่วยเหลือกรุณาติดต่อสมาคมฯ'
            : 'Registration, membership applications, data updates, slip uploads and replays are not available right now. They will reopen once maintenance is complete. Please contact the association if you need help.'}
        </p>
      </div>
    );
  }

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
          {PUBLIC_EDITING_CLOSED
            ? lang === 'th'
              ? 'ระบบกำลังปิดปรับปรุง จะเปิดให้ลงทะเบียนงานประชุมอีกครั้งเมื่อปรับปรุงเสร็จ กรุณาติดตามประกาศจากทางสมาคมฯ'
              : 'The system is under maintenance. Conference registration will reopen once maintenance is complete. Please follow the association’s announcements.'
            : lang === 'th'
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

/**
 * หน้าเต็มแจ้งปิดปรับปรุง ใช้แทนหน้าฝั่งผู้ลงทะเบียนที่บันทึกหรือแก้ไขข้อมูล ช่วง PUBLIC_EDITING_CLOSED
 */
export function MaintenanceClosedPage() {
  const { lang } = useLanguage();

  return (
    <BrandPage className="min-h-screen flex items-center justify-center px-4 py-16">
      <div className="w-full max-w-xl space-y-6">
        <MaintenanceClosedNotice variant="system" />
        <div className="flex justify-center">
          <Link href="/login" className={brandButtonVariants({ variant: 'cta' })}>
            {lang === 'th' ? 'กลับหน้าหลัก' : 'Back to Home'}
          </Link>
        </div>
      </div>
    </BrandPage>
  );
}
