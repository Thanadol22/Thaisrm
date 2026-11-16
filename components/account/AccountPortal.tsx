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
import type { SponsorBill, SponsorInfo, SponsorTab } from '@/components/account/sponsorTypes';

type Me =
  | { userType: 'member'; email: string; member: MemberProfileData }
  | { userType: 'sponsor'; email: string; sponsor: SponsorInfo };

type MemberTab = 'profile' | 'history' | 'password';

// "|" คือจุดที่ยอมให้ขึ้นบรรทัดใหม่บนจอแคบ ไม่ให้ตัดกลางคำ เช่น "ลง|ทะเบียน"
const MEMBER_MENU: { id: MemberTab; label: string; icon: React.ElementType }[] = [
  { id: 'profile', label: 'ข้อมูลส่วนตัว', icon: User },
  { id: 'history', label: 'ประวัติการ|เข้าประชุม', icon: CalendarDays },
  { id: 'password', label: 'เปลี่ยน|รหัสผ่าน', icon: KeyRound },
];

const SPONSOR_MENU: { id: SponsorTab; label: string; icon: React.ElementType }[] = [
  { id: 'history', label: 'ประวัติการ|ลงทะเบียน', icon: ClipboardList },
  { id: 'attendees', label: 'รายชื่อผู้ที่|ลงทะเบียน', icon: Users },
  { id: 'bills', label: 'บิล', icon: Receipt },
  { id: 'payment', label: 'แนบสลิป|ชำระเงิน', icon: CreditCard },
  { id: 'booth', label: 'แนบสลิป|ค่าบูธ', icon: Store },
  { id: 'receipts', label: 'ขอใบเสร็จ', icon: FileText },
  { id: 'password', label: 'เปลี่ยน|รหัสผ่าน', icon: KeyRound },
];

const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'] as const;
/** ต่ออายุ session ที่เซิร์ฟเวอร์ระหว่างใช้งาน (บริษัทถี่กว่า เพราะหมดอายุใน 5 นาที) */
const KEEPALIVE_MS = { member: 10 * 60 * 1000, sponsor: 60 * 1000 } as const;
const IDLE_MESSAGE = 'ไม่มีการใช้งานเกินกำหนด ระบบออกจากระบบให้อัตโนมัติ กรุณาเข้าสู่ระบบอีกครั้ง';
/** เวลาใช้งานล่าสุดที่ทุกแท็บใช้ร่วมกัน: แท็บที่เปิดค้างไว้เฉย ๆ ต้องไม่ตัด session ของแท็บที่ยังใช้งานอยู่ */
const ACTIVITY_STORAGE_KEY = 'tsrm_account_last_activity';
/** แจ้งแท็บอื่นเมื่อเข้าหรือออกจากระบบ ให้ทุกแท็บแสดงสถานะเดียวกัน */
const SYNC_CHANNEL = 'tsrm_account_session';

function readSharedActivity(): number {
  try {
    return Number(localStorage.getItem(ACTIVITY_STORAGE_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeSharedActivity(at: number) {
  try {
    localStorage.setItem(ACTIVITY_STORAGE_KEY, String(at));
  } catch {}
}

/**
 * รหัสของแท็บนี้: BroadcastChannel ส่งข้อความถึงทุกตัวรับที่ชื่อช่องเดียวกัน รวมตัวรับในแท็บที่ส่งเอง
 * ถ้าไม่กรองออก แท็บที่ออกเพราะไม่ใช้งานจะรับข้อความของตัวเองแล้วล้างข้อความแจ้งทิ้ง
 */
const TAB_ID = Math.random().toString(36).slice(2);

type SyncMessage = { type: 'login' | 'logout'; from: string };

function broadcast(type: SyncMessage['type']) {
  try {
    const channel = new BroadcastChannel(SYNC_CHANNEL);
    channel.postMessage({ type, from: TAB_ID } satisfies SyncMessage);
    channel.close();
  } catch {}
}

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
      writeSharedActivity(lastActivity.current);
      setPhase('ready');
    } catch {
      setTab('');
      toLogin();
    }
  }, [toLogin]);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  /** เข้าสู่ระบบจากหน้านี้สำเร็จ: โหลดเมนู แล้วให้แท็บอื่นที่เปิดหน้าบัญชีอยู่เข้าตามด้วย */
  const onLoggedIn = useCallback(async () => {
    await loadMe();
    broadcast('login');
  }, [loadMe]);

  const logout = useCallback(
    async (notice?: string) => {
      await fetch('/api/account/logout', { method: 'POST' }).catch(() => {});
      setTab('');
      toLogin(notice);
      broadcast('logout');
    },
    [toLogin]
  );

  // ซิงก์สถานะกับแท็บอื่น: ออกจากระบบที่แท็บหนึ่ง ทุกแท็บต้องกลับไปหน้าเข้าสู่ระบบทันที
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(SYNC_CHANNEL);
    channel.onmessage = (e: MessageEvent<SyncMessage>) => {
      if (e.data?.from === TAB_ID) return;
      if (e.data?.type === 'logout') {
        setTab('');
        toLogin();
      } else if (e.data?.type === 'login') {
        loadMe();
      }
    };
    return () => channel.close();
  }, [loadMe, toLogin]);

  // ตัดการใช้งานเมื่อไม่มีการเคลื่อนไหวเกินกำหนด และต่ออายุ session ระหว่างที่ยังใช้งานอยู่
  const userType = me?.userType;
  useEffect(() => {
    if (phase !== 'ready' || !userType) return;
    const idleMs = ACCOUNT_IDLE_SECONDS[userType] * 1000;
    // ใช้งานล่าสุดจากแท็บใดก็ได้ (บันทึกลง localStorage ไม่เกินทุก 5 วินาที)
    const lastActive = () => Math.max(lastActivity.current, readSharedActivity());
    const markActive = () => {
      const now = Date.now();
      if (now - lastActivity.current >= 5000) writeSharedActivity(now);
      lastActivity.current = now;
    };
    const verify = () =>
      accountRequest('/api/account/me').catch((err) => {
        if (err instanceof AccountExpiredError) {
          setTab('');
          toLogin(err.message);
        }
      });
    const check = () => {
      const now = Date.now();
      if (now - lastActive() >= idleMs) {
        logout(IDLE_MESSAGE);
        return;
      }
      if (lastActivity.current > lastKeepAlive.current && now - lastKeepAlive.current >= KEEPALIVE_MS[userType]) {
        lastKeepAlive.current = now;
        verify();
      }
    };
    // กดย้อนกลับ/ไปข้างหน้าแล้วเบราว์เซอร์คืนหน้าจากหน่วยความจำ (bfcache) หรือกลับมาที่แท็บนี้:
    // ตรวจเวลาไม่ใช้งานและตรวจ session กับเซิร์ฟเวอร์ทันที ไม่รอรอบตัวจับเวลา
    const recheck = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastActive() >= idleMs) {
        logout(IDLE_MESSAGE);
        return;
      }
      verify();
    };
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) recheck();
    };
    ACTIVITY_EVENTS.forEach((ev) => window.addEventListener(ev, markActive, { passive: true }));
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', recheck);
    const timer = setInterval(check, 10 * 1000);
    return () => {
      ACTIVITY_EVENTS.forEach((ev) => window.removeEventListener(ev, markActive));
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', recheck);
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

  // ปุ่มในแท็บบิล/แนบสลิป/ขอใบเสร็จ พาไปแท็บที่เกี่ยวข้องของบิลเดียวกัน
  const goToTab = (next: SponsorTab) => {
    setTab(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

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
    if (tab === 'bills') return renderSponsorData((b) => <SponsorBills bills={b} sponsor={me.sponsor} onNavigate={goToTab} />);
    // แนบสลิปหรือขอใบเสร็จแล้วโหลดบิลใหม่ เพื่อให้สถานะในเมนูประวัติ รายชื่อ และบิลตรงกัน
    if (tab === 'payment') return <SponsorPaymentSlips onPaid={() => setBills(null)} onNavigate={goToTab} />;
    if (tab === 'booth') return <SponsorBoothSlips />;
    if (tab === 'receipts') return <SponsorReceiptRequests onChanged={() => setBills(null)} onNavigate={goToTab} />;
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
                <span className="block text-xs sm:text-sm text-blue-100 leading-tight text-balance">{t.associationName}</span>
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
            <AccountLogin onLoggedIn={onLoggedIn} notice={loginNotice} entry={entry} />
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
              <nav className="grid grid-cols-2 sm:flex sm:flex-wrap lg:flex-col gap-2" aria-label="เมนูบัญชี">
                {menu.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    aria-current={tab === id ? 'page' : undefined}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 min-h-[44px] rounded-xl text-sm font-bold text-left leading-snug transition cursor-pointer ${
                      tab === id ? 'bg-brand-600 text-white shadow' : 'bg-white text-slate-700 border border-slate-200 hover:border-brand-600/40'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{label.split('|').map((part) => <span key={part} className="inline-block">{part}</span>)}</span>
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
