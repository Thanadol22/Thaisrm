'use client';

import React, { createContext, useCallback, useContext } from 'react';
import { Loader2 } from 'lucide-react';
import { BrandAlert, BrandCard, brandButtonVariants, brandInputClass } from '@/components/ui/brand';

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

// ส่วนประกอบหน้าจอใช้ชุดดีไซน์กลางจาก components/ui/brand.tsx (ชื่อเดิมคงไว้ให้หน้า /account ที่เรียกใช้อยู่)
export const inputClass = brandInputClass;

export const primaryButtonClass = brandButtonVariants({ variant: 'cta', size: 'lg' });

export const secondaryButtonClass = brandButtonVariants({ variant: 'secondary', size: 'md' });

export const Card = BrandCard;

export const Alert = BrandAlert;

export function Spinner({ label = 'กำลังโหลดข้อมูล...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
      <Loader2 className="w-5 h-5 animate-spin text-brand-600" />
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
