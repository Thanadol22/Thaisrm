'use client';

import React, { createContext, useCallback, useContext } from 'react';
import { Loader2 } from 'lucide-react';
import {
  BrandAlert,
  BrandCard,
  BrandFilterBar,
  BrandFilterField,
  BrandPagination,
  BrandSearchInput,
  BrandSelect,
  brandButtonVariants,
  brandInputClass,
  usePagedList,
} from '@/components/ui/brand';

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

/* ─── รายการยาว ─────────────────────────────────────────────────────── */

export { usePagedList };
export const FilterBar = BrandFilterBar;
export const FilterField = BrandFilterField;
export const Select = BrandSelect;
export const SearchInput = BrandSearchInput;
export const Pagination = BrandPagination;

/** แสดงแถบตัวกรองเมื่อรายการมีตั้งแต่จำนวนนี้ (รายการน้อยไม่ต้องรกหน้าจอ) */
export const SHOW_FILTERS_FROM = 4;

/** ตัวเลือกจากข้อมูลจริงพร้อมจำนวน เช่น สถานะที่มีในรายการ (เรียงตามที่พบก่อน) */
export function countOptions<T>(items: T[], keyOf: (item: T) => string, labelOf: (item: T) => string) {
  const map = new Map<string, { label: string; count: number }>();
  for (const item of items) {
    const key = keyOf(item);
    const cur = map.get(key);
    map.set(key, { label: cur?.label || labelOf(item), count: (cur?.count || 0) + 1 });
  }
  return [...map].map(([key, v]) => ({ key, ...v }));
}

/** ค้นหาแบบไม่สนตัวพิมพ์เล็กใหญ่ ในข้อความหลายช่อง */
export const matchesQuery = (query: string, ...values: unknown[]) => {
  const q = query.trim().toLowerCase();
  return !q || values.some((v) => String(v ?? '').toLowerCase().includes(q));
};

/** จำนวนตัวกรองที่ต่างจากค่าเริ่มต้น (ไม่นับช่องค้นหา query) */
export const activeFilterCount = (filters: Record<string, unknown>, defaults: Record<string, unknown>) =>
  Object.keys(defaults).filter((k) => k !== 'query' && filters[k] !== defaults[k]).length;

/* ─── ชื่อบุคคลสองภาษา ─────────────────────────────────────────────── */

type Named = { name: string; nameEn?: string | null };

/** เรียงตามชื่ออังกฤษ A ถึง Z (ไม่มีชื่ออังกฤษใช้ชื่อไทย ซึ่งจะอยู่ท้ายรายการ) */
export const compareEnglishName = (a: Named, b: Named) =>
  (a.nameEn || a.name).localeCompare(b.nameEn || b.name, 'en', { sensitivity: 'base' }) || a.name.localeCompare(b.name, 'th');

/** เรียงตามชื่อไทย ก ถึง ฮ */
export const compareThaiName = (a: Named, b: Named) => a.name.localeCompare(b.name, 'th');

/** ชื่อไทยตัวหนา ชื่ออังกฤษบรรทัดล่าง (ไม่แสดงซ้ำเมื่อชื่อไทยเป็นชื่ออังกฤษอยู่แล้ว) */
export function PersonName({ name, nameEn, size = 'md' }: Named & { size?: 'sm' | 'md' }) {
  const en = (nameEn || '').trim();
  const showEn = en && en.toLowerCase() !== name.trim().toLowerCase();
  return (
    <span className="block min-w-0">
      <span className={`block font-bold text-slate-900 break-words leading-snug ${size === 'sm' ? 'text-sm' : 'text-sm sm:text-base'}`}>{name}</span>
      {showEn && <span className={`block text-slate-600 break-words leading-snug ${size === 'sm' ? 'text-xs' : 'text-xs sm:text-sm'}`}>{en}</span>}
    </span>
  );
}

export const resultText = (shown: number, total: number, unit = 'รายการ') =>
  shown === total ? `ทั้งหมด ${total.toLocaleString('th-TH')} ${unit}` : `พบ ${shown.toLocaleString('th-TH')} จาก ${total.toLocaleString('th-TH')} ${unit}`;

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
