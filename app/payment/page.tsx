'use client';

import React, { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PaymentFlow, RegistrationPaymentData } from '@/components/views/PaymentFlow';
import {
  clearSponsorActivity,
  getSponsorLastActivity,
  isSponsorActivityFresh,
  markSponsorActivity,
} from '@/lib/sponsorSessionActivity';
import { clearMembershipSignupDraft } from '@/lib/membershipSignupDraft';
import { MaintenanceClosedPage } from '@/components/MaintenanceBanner';
import { PUBLIC_EDITING_CLOSED } from '@/lib/publicEditing';

function PaymentContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Router determines the payment type: 'registration' vs 'membership'
  const typeParam = searchParams.get('type');
  const paymentType: 'registration' | 'membership' = 
    typeParam === 'registration' || typeParam === 'conference' ? 'registration' : 'membership';

  // Load conference registration / membership payload saved by the previous step
  const [regData, setRegData] = useState<RegistrationPaymentData | null>(null);
  const [membershipRegData, setMembershipRegData] = useState<any>(null);
  // อ่านข้อมูลจาก localStorage เสร็จแล้วหรือยัง ก่อนหน้านั้นห้ามแสดงยอด เพราะยอดสำรองคือค่าสมัครสมาชิก (เคยขึ้น 1,000 บาทชั่วขณะ)
  const [savedDataLoaded, setSavedDataLoaded] = useState(false);

  React.useEffect(() => {
    if (paymentType === 'registration') {
      try {
        const saved = localStorage.getItem('conference_registration');
        if (saved) {
          const parsed = JSON.parse(saved);
          setRegData(parsed);
        }
      } catch (err) {
        console.error('Failed to parse conference_registration from localStorage', err);
      }
    } else {
      try {
        const saved = localStorage.getItem('membership_registration');
        if (saved) {
          const parsed = JSON.parse(saved);
          setMembershipRegData(parsed);
        }
      } catch (err) {
        console.error('Failed to parse membership_registration from localStorage', err);
      }
    }
    setSavedDataLoaded(true);
  }, [paymentType]);

  // ลงทะเบียนผ่านฟอร์มเฉพาะ: ย้อนกลับ/ปิดหน้าสำเร็จแล้วกลับไปที่ลิงก์ฟอร์มเดิม
  const specialFormSlug: string | undefined = (regData as any)?.specialForm?.slug;
  // ใบสมัครสมาชิก: ย้อนกลับแล้วกู้ข้อมูลที่กรอกไว้จากร่าง (sessionStorage)
  const backToFormPath = paymentType !== 'registration'
    ? '/signup?restore=1'
    : specialFormSlug
      ? `/forms/${specialFormSlug}?restore=1`
      : '/login?tab=conference&restore=1';

  // ส่งรายการสำเร็จแล้ว: หยุดนับเวลา session บริษัท
  const [submitted, setSubmitted] = useState(false);
  const hasSponsorSession = paymentType === 'registration' && !!(regData as { sponsorSession?: unknown } | null)?.sponsorSession;

  // ตัวแทนบริษัท: นับการไม่ใช้งาน 5 นาทีต่อเนื่องจากหน้าลงทะเบียน ครบเวลาแล้วกลับไปหน้าลงทะเบียน
  // (หน้าลงทะเบียนจะแจ้งหมดเวลาและให้ยืนยันตัวตนใหม่ โดยเก็บรายชื่อที่กรอกไว้)
  React.useEffect(() => {
    if (!hasSponsorSession || submitted) return;

    let terminated = false;
    const expire = () => {
      if (terminated) return;
      terminated = true;
      clearSponsorActivity();
      router.push(backToFormPath);
    };
    const check = () => {
      if (!terminated && !isSponsorActivityFresh()) expire();
    };
    check();
    if (terminated) return;

    let lastMark = getSponsorLastActivity() ?? 0;
    const onActivity = () => {
      if (terminated) return;
      const now = Date.now();
      if (now - lastMark < 1000) return;
      lastMark = now;
      markSponsorActivity(now);
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    events.forEach((evt) => window.addEventListener(evt, onActivity, { passive: true }));
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    const interval = setInterval(check, 1000);
    return () => {
      events.forEach((evt) => window.removeEventListener(evt, onActivity));
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      clearInterval(interval);
    };
  }, [hasSponsorSession, submitted, backToFormPath, router]);

  const handleSubmitted = () => {
    setSubmitted(true);
    if (hasSponsorSession) clearSponsorActivity();
    // Clean up draft localStorage
    try {
      if (paymentType === 'registration') {
        localStorage.removeItem('conference_registration');
      } else {
        localStorage.removeItem('membership_registration');
        clearMembershipSignupDraft();
        localStorage.removeItem('tsrm_user');
        localStorage.removeItem('thaisrm_user');
      }
    } catch (e) {}
  };

  return (
    <div className="min-h-screen app-canvas text-slate-900 flex flex-col items-center justify-start selection:bg-blossom-300 selection:text-slate-900 font-sans">
      <main className="w-full min-h-screen app-canvas shadow-2xl flex flex-col justify-between relative border-x border-slate-200/80 overflow-hidden transition-all duration-300">
        {!savedDataLoaded ? (
          <div className="flex-1 flex items-center justify-center p-4">
            <div className="w-8 h-8 border-4 border-brand-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
        <PaymentFlow
          paymentType={paymentType}
          regData={regData}
          membershipRegData={membershipRegData}
          onNavigateBack={() => router.push(backToFormPath)}
          onSubmitted={handleSubmitted}
          onSuccessClose={() => router.push(specialFormSlug ? `/forms/${specialFormSlug}` : '/login')}
          onMissingMembershipData={() => router.push('/signup')}
        />
        )}
      </main>
    </div>
  );
}


export default function PaymentPage() {
  // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนส่งรายการชำระเงินเองไม่ได้
  if (PUBLIC_EDITING_CLOSED) return <MaintenanceClosedPage />;

  return (
    <Suspense
      fallback={
        <div className="min-h-screen app-canvas flex items-center justify-center p-4">
          <div className="w-8 h-8 border-4 border-brand-600 border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <PaymentContent />
    </Suspense>
  );
}
