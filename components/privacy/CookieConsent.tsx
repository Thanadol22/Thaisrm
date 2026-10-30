'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Analytics } from '@vercel/analytics/next';
import { Cookie, X } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { BrandButton, BrandSwitch } from '@/components/ui/brand';
import { OPEN_COOKIE_SETTINGS_EVENT, onConsentChange, openCookieSettings, parseConsent, readConsent, readConsentRaw, saveConsent } from '@/lib/privacy/consent';

const TEXT = {
  th: {
    title: 'เว็บไซต์นี้ใช้คุกกี้',
    body: 'สมาคมใช้คุกกี้ที่จำเป็นเพื่อให้การเข้าสู่ระบบ การลงทะเบียน และการชำระเงินทำงานได้ และใช้คุกกี้วิเคราะห์การใช้งานเพื่อปรับปรุงเว็บไซต์เมื่อท่านยินยอมเท่านั้น',
    policy: 'นโยบายความเป็นส่วนตัว',
    acceptAll: 'ยอมรับทั้งหมด',
    necessaryOnly: 'ใช้เฉพาะที่จำเป็น',
    settings: 'ตั้งค่าคุกกี้',
    settingsTitle: 'ตั้งค่าคุกกี้',
    settingsLead: 'เลือกประเภทคุกกี้ที่ท่านยินยอม เปลี่ยนได้ทุกเมื่อจากลิงก์ตั้งค่าคุกกี้ท้ายหน้าหรือหน้านโยบายความเป็นส่วนตัว',
    necessaryTitle: 'คุกกี้ที่จำเป็น',
    necessaryBody: 'ใช้ยืนยันการเข้าสู่ระบบ จดจำภาษาที่เลือก และป้องกันการใช้งานที่ผิดปกติ ปิดไม่ได้ เพราะระบบจะทำงานไม่ได้',
    alwaysOn: 'เปิดตลอด',
    analyticsTitle: 'คุกกี้วิเคราะห์การใช้งาน',
    analyticsBody: 'นับจำนวนผู้เข้าชมและหน้าที่เปิดแบบไม่ระบุตัวตน เพื่อปรับปรุงเว็บไซต์ให้ใช้งานง่ายขึ้น',
    save: 'บันทึกการตั้งค่า',
    close: 'ปิด',
  },
  en: {
    title: 'This website uses cookies',
    body: 'We use essential cookies so sign-in, registration and payment work, and analytics cookies to improve the website only if you agree.',
    policy: 'Privacy Policy',
    acceptAll: 'Accept all',
    necessaryOnly: 'Essential only',
    settings: 'Cookie settings',
    settingsTitle: 'Cookie settings',
    settingsLead: 'Choose which cookies you allow. You can change this any time from the cookie settings link at the bottom of the page or on the Privacy Policy page.',
    necessaryTitle: 'Essential cookies',
    necessaryBody: 'Keep you signed in, remember your language and protect against abuse. They cannot be turned off because the system would not work.',
    alwaysOn: 'Always on',
    analyticsTitle: 'Analytics cookies',
    analyticsBody: 'Count visitors and page views anonymously so we can make the website easier to use.',
    save: 'Save settings',
    close: 'Close',
  },
} as const;

// หน้าสำหรับเจ้าหน้าที่: ใช้เฉพาะคุกกี้ที่จำเป็นต่อการเข้าสู่ระบบ ไม่เก็บสถิติการใช้งาน จึงไม่ต้องขอความยินยอม
const STAFF_ONLY_PATHS = ['/admin', '/staff'];

/**
 * แถบขอความยินยอมคุกกี้ (แสดงจนกว่าจะเลือก) + หน้าต่างตั้งค่า + เปิด Vercel Analytics เมื่อยินยอมเท่านั้น
 * วางครั้งเดียวที่ app/layout.tsx
 */
export function CookieConsent() {
  const { lang } = useLanguage();
  const pathname = usePathname() || '';
  const staffOnly = STAFF_ONLY_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const text = TEXT[lang];
  // ฝั่งเซิร์ฟเวอร์ได้ undefined = ยังไม่ mount (กัน hydration mismatch)
  const raw = useSyncExternalStore(onConsentChange, readConsentRaw, () => undefined);
  const mounted = raw !== undefined;
  const consent = useMemo(() => parseConsent(raw), [raw]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [analyticsChoice, setAnalyticsChoice] = useState(false);

  useEffect(() => {
    const openSettings = () => {
      setAnalyticsChoice(readConsent()?.analytics ?? false);
      setSettingsOpen(true);
    };
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, openSettings);
    return () => window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, openSettings);
  }, []);

  const decide = (analytics: boolean) => {
    saveConsent(analytics);
    setSettingsOpen(false);
  };

  if (!mounted || staffOnly) return null;

  return (
    <>
      {/* ถอนความยินยอมภายหลัง: สคริปต์ที่โหลดแล้วยังอยู่ จึงตรวจทุกครั้งก่อนส่งข้อมูล */}
      {consent?.analytics && <Analytics beforeSend={(event) => (readConsent()?.analytics ? event : null)} />}

      {!consent &&
        !settingsOpen &&
        createPortal(
          // ต่ำกว่า Modal (z-[9999]) และ Toast (z-[10000]) ตามกฎข้อ 9 เพื่อไม่บังหน้าต่างที่ผู้ใช้กำลังตอบ
          <div
            role="region"
            aria-label={text.title}
            className="fixed inset-x-0 bottom-0 z-[9990] p-3 sm:p-4 animate-fade-in"
          >
            {/* กว้างเต็มหน้าจอโดยเว้นขอบไว้: เนื้อหาเรียงแถวเดียวบนจอกว้าง จึงบังหน้าจอน้อยลง */}
            <div className="w-full bg-white rounded-2xl border border-slate-200 shadow-2xl px-4 sm:px-5 py-3.5 sm:py-4 flex flex-col md:flex-row md:items-center gap-3 md:gap-6">
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <div className="hidden sm:flex w-10 h-10 shrink-0 items-center justify-center rounded-xl bg-brand-50">
                  <Cookie className="w-5 h-5 text-brand-600" />
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-sm sm:text-base font-extrabold text-slate-900 leading-tight">{text.title}</p>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed text-pretty">
                    {text.body}{' '}
                    <Link href="/privacy" className="font-bold text-brand-600 underline underline-offset-2">
                      {text.policy}
                    </Link>
                  </p>
                </div>
              </div>
              <div className="flex flex-col-reverse sm:flex-row gap-2 shrink-0">
                <BrandButton variant="ghost" size="md" onClick={() => {
                  setAnalyticsChoice(false);
                  setSettingsOpen(true);
                }}>
                  {text.settings}
                </BrandButton>
                <BrandButton variant="secondary" size="md" onClick={() => decide(false)}>
                  {text.necessaryOnly}
                </BrandButton>
                <BrandButton variant="cta" size="md" onClick={() => decide(true)}>
                  {text.acceptAll}
                </BrandButton>
              </div>
            </div>
          </div>,
          document.body
        )}

      {settingsOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cookie-settings-title"
          >
            <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-100">
                <div className="space-y-1">
                  <h2 id="cookie-settings-title" className="flex items-center gap-2 text-lg font-extrabold text-slate-900 leading-tight">
                    <Cookie className="w-5 h-5 text-brand-600 shrink-0" />
                    {text.settingsTitle}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed text-pretty">{text.settingsLead}</p>
                </div>
                {/* ยังไม่เคยตอบ: ปิดแล้วกลับไปที่แถบขอความยินยอม */}
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label={text.close}
                  className="p-2 -m-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-slate-200">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-extrabold text-slate-900">{text.necessaryTitle}</p>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed text-pretty">{text.necessaryBody}</p>
                  </div>
                  <div className="flex flex-col items-center gap-1 shrink-0">
                    <BrandSwitch checked locked label={text.necessaryTitle} />
                    <span className="text-[11px] font-bold text-slate-500">{text.alwaysOn}</span>
                  </div>
                </div>
                <div className="flex items-start justify-between gap-4 p-4 rounded-xl border border-slate-200">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-extrabold text-slate-900">{text.analyticsTitle}</p>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed text-pretty">{text.analyticsBody}</p>
                  </div>
                  <BrandSwitch checked={analyticsChoice} onChange={setAnalyticsChoice} label={text.analyticsTitle} />
                </div>
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-5 pb-5">
                <BrandButton variant="secondary" size="md" onClick={() => decide(analyticsChoice)}>
                  {text.save}
                </BrandButton>
                <BrandButton variant="cta" size="md" onClick={() => decide(true)}>
                  {text.acceptAll}
                </BrandButton>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

/** ลิงก์ท้ายหน้า: นโยบายความเป็นส่วนตัว และเปิดหน้าต่างตั้งค่าคุกกี้ */
export function PrivacyLinks({ className = '', linkClassName = '' }: { className?: string; linkClassName?: string }) {
  const { lang } = useLanguage();
  const text = TEXT[lang];
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1 ${className}`}>
      <Link href="/privacy" className={`underline underline-offset-2 ${linkClassName}`}>
        {text.policy}
      </Link>
      <button
        type="button"
        onClick={openCookieSettings}
        className={`underline underline-offset-2 cursor-pointer ${linkClassName}`}
      >
        {text.settings}
      </button>
    </div>
  );
}
