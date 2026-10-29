'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CalendarDays,
  ClipboardList,
  CreditCard,
  FileText,
  Home,
  KeyRound,
  LogOut,
  Receipt,
  Store,
  User,
  Users,
} from 'lucide-react';
import { TsrmLogo } from '@/components/TsrmLogo';
import { ToastNotification } from '@/components/ToastNotification';
import { useLanguage } from '@/context/LanguageContext';
import { ACCOUNT_IDLE_SECONDS } from '@/lib/accountIdle';
import type { MemberProfileData } from '@/lib/services/memberProfileService';
import { AccountLogin } from '@/components/account/AccountLogin';
import { AccountProvider, Alert, Spinner, accountRequest, AccountExpiredError, errorMessage } from '@/components/account/accountUi';
import { ChangePasswordForm } from '@/components/account/ChangePasswordForm';
import { MemberHistory } from '@/components/account/MemberHistory';
import { MemberProfileForm } from '@/components/account/MemberProfileForm';
import { SponsorAttendees } from '@/components/account/SponsorAttendees';
import { SponsorBills } from '@/components/account/SponsorBills';
import { SponsorBoothSlips } from '@/components/account/SponsorBoothSlips';
import { SponsorHistory } from '@/components/account/SponsorHistory';
import { SponsorPaymentSlips } from '@/components/account/SponsorPaymentSlips';
import { SponsorReceiptRequests } from '@/components/account/SponsorReceiptRequests';
import type { SponsorBill, SponsorInfo } from '@/components/account/sponsorTypes';

type Me =
  | { userType: 'member'; email: string; member: MemberProfileData }
  | { userType: 'sponsor'; email: string; sponsor: SponsorInfo };

type MemberTab = 'profile' | 'history' | 'password';
type SponsorTab = 'history' | 'attendees' | 'bills' | 'payment' | 'booth' | 'receipts' | 'password';

const MEMBER_MENU: { id: MemberTab; label: string; icon: React.ElementType }[] = [
  { id: 'profile', label: 'ข้อมูลส่วนตัว', icon: User },
  { id: 'history', label: 'ประวัติการเข้าประชุม', icon: CalendarDays },
  { id: 'password', label: 'เปลี่ยนรหัสผ่าน', icon: KeyRound },
];

const SPONSOR_MENU: { id: SponsorTab; label: string; icon: React.ElementType }[] = [
  { id: 'history', label: 'ประวัติการลงทะเบียน', icon: ClipboardList },
  { id: 'attendees', label: 'รายชื่อผู้ที่ลงทะเบียน', icon: Users },
  { id: 'bills', label: 'บิล', icon: Receipt },
  { id: 'payment', label: 'แนบสลิปชำระเงิน', icon: CreditCard },
  { id: 'booth', label: 'แนบสลิปค่าบูธ', icon: Store },
  { id: 'receipts', label: 'ขอใบเสร็จ', icon: FileText },
  { id: 'password', label: 'เปลี่ยนรหัสผ่าน', icon: KeyRound },
];

const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'] as const;
/** ต่ออายุ session ที่เซิร์ฟเวอร์ระหว่างใช้งาน (บริษัทถี่กว่า เพราะหมดอายุใน 5 นาที) */
const KEEPALIVE_MS = { member: 10 * 60 * 1000, sponsor: 60 * 1000 } as const;
const IDLE_MESSAGE = 'ไม่มีการใช้งานเกินกำหนด ระบบออกจากระบบให้อัตโนมัติ กรุณาเข้าสู่ระบบอีกครั้ง';

/** หน้า /account: เข้าสู่ระบบ แล้วแสดงเมนูของสมาชิกหรือบริษัท (entry 'setup' = ลิงก์ตั้งรหัสผ่าน /account/setup) */
export function AccountPortal({ entry = 'login' }: { entry?: 'login' | 'setup' }) {
  const { t } = useLanguage();
  const [me, setMe] = useState<Me | null>(null);
  const [phase, setPhase] = useState<'loading' | 'login' | 'ready'>('loading');
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<string>('');
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [bills, setBills] = useState<SponsorBill[] | null>(null);
  const [billsError, setBillsError] = useState('');
  // ตั้งค่าเมื่อเข้าสู่ระบบสำเร็จ (loadMe)
  const lastActivity = useRef(0);
  const lastKeepAlive = useRef(0);

  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const toLogin = useCallback((notice?: string) => {
    setMe(null);
    setBills(null);
    setLoginNotice(notice || null);
    setPhase('login');
  }, []);

  const loadMe = useCallback(async () => {
    try {
      const data = await accountRequest<Me>('/api/account/me');
      setMe(data);
      setTab((current) => current || (data.userType === 'member' ? 'profile' : 'history'));
      lastActivity.current = Date.now();
      lastKeepAlive.current = Date.now();
      setPhase('ready');
    } catch {
      toLogin();
    }
  }, [toLogin]);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  const logout = useCallback(
    async (notice?: string) => {
      await fetch('/api/account/logout', { method: 'POST' }).catch(() => {});
      setTab('');
      toLogin(notice);
    },
    [toLogin]
  );

  // ตัดการใช้งานเมื่อไม่มีการเคลื่อนไหวเกินกำหนด และต่ออายุ session ระหว่างที่ยังใช้งานอยู่
  const userType = me?.userType;
  useEffect(() => {
    if (phase !== 'ready' || !userType) return;
    const idleMs = ACCOUNT_IDLE_SECONDS[userType] * 1000;
    const markActive = () => {
      lastActivity.current = Date.now();
    };
    ACTIVITY_EVENTS.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }));
    const timer = setInterval(() => {
      const now = Date.now();
      if (now - lastActivity.current >= idleMs) {
        logout(IDLE_MESSAGE);
        return;
      }
      if (lastActivity.current > lastKeepAlive.current && now - lastKeepAlive.current >= KEEPALIVE_MS[userType]) {
        lastKeepAlive.current = now;
        accountRequest('/api/account/me').catch((err) => {
          if (err instanceof AccountExpiredError) toLogin(err.message);
        });
      }
    }, 10 * 1000);
    return () => {
      ACTIVITY_EVENTS.forEach((ev) => window.removeEventListener(ev, markActive));
      clearInterval(timer);
    };
  }, [phase, userType, logout, toLogin]);

  // ข้อมูลการลงทะเบียนของบริษัท ใช้ร่วมกันในเมนูประวัติ รายชื่อ และบิล
  useEffect(() => {
    if (phase !== 'ready' || userType !== 'sponsor' || bills) return;
    accountRequest<{ bills: SponsorBill[] }>('/api/account/sponsor/registrations')
      .then((data) => setBills(data.bills))
      .catch((err) => {
        if (err instanceof AccountExpiredError) toLogin(err.message);
        else setBillsError(errorMessage(err, 'โหลดข้อมูลไม่สำเร็จ'));
      });
  }, [phase, userType, bills, toLogin]);

  const contextValue = useMemo(() => ({ onExpired: (m?: string) => toLogin(m), notify }), [toLogin, notify]);

  const menu = me?.userType === 'member' ? MEMBER_MENU : SPONSOR_MENU;
  const displayName = me?.userType === 'member' ? me.member.fullNameTh : me?.sponsor.name;

  const renderSponsorData = (render: (b: SponsorBill[]) => React.ReactNode) =>
    billsError ? <Alert type="error">{billsError}</Alert> : bills ? render(bills) : <Spinner />;

  const content = () => {
    if (!me) return null;
    if (tab === 'password') return <ChangePasswordForm />;
    if (me.userType === 'member') {
      if (tab === 'history') return <MemberHistory />;
      return (
        <MemberProfileForm
          initial={me.member}
          onSaved={(member) => setMe({ ...me, member })}
          onEmailChanged={(email) => setMe({ ...me, email, member: { ...me.member, email } })}
        />
      );
    }
    if (tab === 'attendees') return renderSponsorData((b) => <SponsorAttendees bills={b} />);
    if (tab === 'bills') return renderSponsorData((b) => <SponsorBills bills={b} sponsor={me.sponsor} />);
    // แนบสลิปแล้วโหลดบิลใหม่ เพื่อให้สถานะในเมนูประวัติ รายชื่อ และบิลตรงกัน
    if (tab === 'payment') return <SponsorPaymentSlips onPaid={() => setBills(null)} />;
    if (tab === 'booth') return <SponsorBoothSlips />;
    if (tab === 'receipts') return <SponsorReceiptRequests />;
    return renderSponsorData((b) => <SponsorHistory bills={b} />);
  };

  return (
    <AccountProvider value={contextValue}>
      <div className="min-h-screen app-canvas flex flex-col">
        <header className="sticky top-0 z-50 bg-brand-500 text-white shadow-lg">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
            <Link href="/" className="flex items-center gap-3 min-w-0">
              <TsrmLogo className="w-10 h-10 sm:w-11 sm:h-11 shrink-0" />
              <span className="min-w-0">
                <span className="block text-lg font-black leading-tight">{t.brandName}</span>
                <span className="block text-xs sm:text-sm text-blue-100 leading-tight truncate">{t.associationName}</span>
              </span>
            </Link>
            {phase === 'ready' ? (
              <button
                type="button"
                onClick={() => logout()}
                className="inline-flex items-center gap-2 px-3 sm:px-4 min-h-[44px] rounded-xl glass-on-color hover:bg-white/25 font-bold text-sm cursor-pointer shrink-0"
              >
                <LogOut className="w-4 h-4" />
                ออกจากระบบ
              </button>
            ) : (
              <Link
                href="/"
                className="inline-flex items-center gap-2 px-3 sm:px-4 min-h-[44px] rounded-xl glass-on-color hover:bg-white/25 font-bold text-sm shrink-0"
              >
                <Home className="w-4 h-4" />
                หน้าหลัก
              </Link>
            )}
          </div>
        </header>

        {phase === 'loading' && <Spinner />}

        {phase === 'login' && (
          <main className="flex-1 flex items-start sm:items-center justify-center px-4 py-8 sm:py-12">
            <AccountLogin onLoggedIn={loadMe} notice={loginNotice} entry={entry} />
          </main>
        )}

        {phase === 'ready' && me && (
          <div className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 grid grid-cols-1 lg:grid-cols-[15rem_1fr] gap-5 lg:gap-8">
            <aside>
              <div className="mb-3 lg:mb-4 min-w-0">
                <div className="text-xs font-semibold text-slate-500">{me.userType === 'member' ? 'สมาชิก' : 'บริษัท'}</div>
                <div className="text-base sm:text-lg font-extrabold text-slate-900 break-words">{displayName}</div>
                <div className="text-xs text-slate-500 break-all">{me.email}</div>
              </div>
              <nav className="flex lg:flex-col gap-2 overflow-x-auto pb-1 -mx-4 px-4 lg:mx-0 lg:px-0" aria-label="เมนูบัญชี">
                {menu.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    aria-current={tab === id ? 'page' : undefined}
                    className={`inline-flex items-center gap-2 px-3.5 min-h-[44px] rounded-xl text-sm font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                      tab === id ? 'bg-brand-600 text-white shadow' : 'bg-white text-slate-700 border border-slate-200 hover:border-brand-600/40'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {label}
                  </button>
                ))}
              </nav>
            </aside>
            <main className="min-w-0">{content()}</main>
          </div>
        )}
      </div>
      <ToastNotification message={toast?.message || null} type={toast?.type} />
    </AccountProvider>
  );
}
