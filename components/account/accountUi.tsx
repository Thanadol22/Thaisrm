'use client';

import React, { createContext, useCallback, useContext } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';

/* ─── การเรียก API ของหน้า /account ─────────────────────────────────── */

export class AccountExpiredError extends Error {}

/** success = false จากเซิร์ฟเวอร์ (data คือคำตอบทั้งก้อน) */
export class AccountRequestError extends Error {
  constructor(message: string, public data: Record<string, unknown>) {
    super(message);
  }
}

export const errorMessage = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback);

/** คำตอบ JSON ของ API (ชนิดของแต่ละช่องขึ้นกับ API ที่เรียก) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ApiData = Record<string, any>;

interface AccountContextValue {
  /** session หมดอายุ: กลับไปหน้าเข้าสู่ระบบ */
  onExpired: (message?: string) => void;
  notify: (message: string, type?: 'success' | 'error') => void;
}

const AccountContext = createContext<AccountContextValue>({ onExpired: () => {}, notify: () => {} });

export const AccountProvider = AccountContext.Provider;
export const useAccount = () => useContext(AccountContext);

/** fetch JSON: success = false โยน Error พร้อมข้อความจากเซิร์ฟเวอร์, 401 ที่หมดอายุโยน AccountExpiredError */
export async function accountRequest<T = ApiData>(url: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(url, {
    method: init?.method || (init?.body !== undefined ? 'POST' : 'GET'),
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  const data: ApiData = await res.json().catch(() => ({}));
  if (res.status === 401 && data.expired) throw new AccountExpiredError(data.message);
  if (!res.ok || data.success === false) {
    throw new AccountRequestError(data.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง', data);
  }
  return data as T;
}

/** accountRequest ที่ส่งกลับหน้าเข้าสู่ระบบเองเมื่อ session หมดอายุ */
export function useAccountRequest() {
  const { onExpired } = useAccount();
  return useCallback(
    async <T = ApiData,>(url: string, init?: { method?: string; body?: unknown }): Promise<T> => {
      try {
        return await accountRequest<T>(url, init);
      } catch (err) {
        if (err instanceof AccountExpiredError) onExpired(err.message);
        throw err;
      }
    },
    [onExpired]
  );
}

/* ─── ส่วนประกอบหน้าจอ ─────────────────────────────────────────────── */

export const inputClass =
  'w-full text-sm sm:text-base py-2.5 px-3.5 rounded-xl border border-slate-300 bg-white outline-none transition focus:border-[#0026b3] focus:ring-2 focus:ring-blue-100 font-medium text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100';

export const primaryButtonClass =
  'inline-flex items-center justify-center gap-2 px-5 min-h-[46px] rounded-xl bg-[#0026b3] hover:bg-[#001c8c] text-white text-sm sm:text-base font-bold shadow-md transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';

export const secondaryButtonClass =
  'inline-flex items-center justify-center gap-2 px-4 min-h-[42px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-bold transition active:scale-[0.98] disabled:opacity-50 cursor-pointer';

export function Card({ title, icon: Icon, actions, children, className = '' }: {
  title?: string;
  icon?: React.ElementType;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`bg-white rounded-2xl border border-slate-200 shadow-sm ${className}`}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-100">
          {title && (
            <h2 className="flex items-center gap-2 text-base sm:text-lg font-extrabold text-slate-900">
              {Icon && <Icon className="w-5 h-5 text-[#0026b3] shrink-0" />}
              <span>{title}</span>
            </h2>
          )}
          {actions}
        </header>
      )}
      <div className="p-4 sm:p-5">{children}</div>
    </section>
  );
}

export function Alert({ type, children }: { type: 'error' | 'success' | 'info'; children: React.ReactNode }) {
  const tone =
    type === 'error'
      ? 'bg-rose-50 border-rose-200 text-rose-800'
      : type === 'success'
        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
        : 'bg-blue-50 border-blue-200 text-blue-900';
  const Icon = type === 'success' ? CheckCircle2 : AlertCircle;
  return (
    <div className={`flex items-start gap-2 p-3 rounded-xl border text-sm ${tone}`} role={type === 'error' ? 'alert' : 'status'}>
      <Icon className="w-4 h-4 shrink-0 mt-0.5" />
      <div className="min-w-0 leading-relaxed">{children}</div>
    </div>
  );
}

export function Spinner({ label = 'กำลังโหลดข้อมูล...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
      <Loader2 className="w-5 h-5 animate-spin text-[#0026b3]" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">{children}</div>;
}

export const baht = (n: number) => `${Number(n || 0).toLocaleString('th-TH')} บาท`;

export function formatThaiDate(value: string | Date | null | undefined, withTime = false): string {
  if (!value) return '-';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}
