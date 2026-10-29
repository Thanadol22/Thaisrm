'use client';

import { useCallback, useMemo, useState } from 'react';

/**
 * การจัดเรียงรายการกลางของทุกหน้า: ตัวเลือกมาตรฐานชื่อเดียวกันทุกหน้า (ใหม่สุดก่อน ชื่อ ก–ฮ ยอดเงินมากสุด ...)
 * หน้าเลือกตัวเลือกที่ใช้ได้ แล้วเรียกผ่าน useListSort ซึ่งจำการเลือกของแต่ละหน้าไว้ในเครื่อง
 * ห้ามเขียน .sort() สำหรับตัวเลือกการจัดเรียงซ้ำในหน้า ให้เพิ่มตัวเลือกที่นี่แทน
 */

export type SortValue = string | number | Date | null | undefined;

export interface SortOption<T> {
  id: string;
  label: string;
  /** เทียบสองรายการ (ค่าว่างอยู่ท้ายเสมอ) */
  compare: (a: T, b: T) => number;
}

const THAI_COLLATOR = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });

function toComparable(v: SortValue): number | string | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime();
  return v;
}

/** เทียบค่าเดียว: ข้อความเรียงตามภาษาไทย ตัวเลขและวันที่เรียงตามค่า ค่าว่างอยู่ท้ายทั้งสองทิศ */
export function compareValues(a: SortValue, b: SortValue, desc = false): number {
  const x = toComparable(a);
  const y = toComparable(b);
  if (x === null && y === null) return 0;
  if (x === null) return 1;
  if (y === null) return -1;
  const diff = typeof x === 'string' || typeof y === 'string' ? THAI_COLLATOR.compare(String(x), String(y)) : x - y;
  return desc ? -diff : diff;
}

const by =
  <T>(get: (item: T) => SortValue, desc: boolean) =>
  (a: T, b: T) =>
    compareValues(get(a), get(b), desc);

/** วันที่เป็นข้อความหรือ Date → เวลา (ใช้กับ createdAt ที่มาจาก API) */
export const timeOf = (v: string | number | Date | null | undefined): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? null : t;
};

/* ─── ตัวเลือกมาตรฐาน (ใช้ซ้ำแบบเดียวกันในหน้าเดียว ให้ส่ง id อื่น) ──────────────── */

export const sortNewest = <T>(get: (item: T) => SortValue, label = 'ใหม่สุดก่อน', id = 'newest'): SortOption<T> => ({ id, label, compare: by(get, true) });
export const sortOldest = <T>(get: (item: T) => SortValue, label = 'เก่าสุดก่อน', id = 'oldest'): SortOption<T> => ({ id, label, compare: by(get, false) });
export const sortNameAsc = <T>(get: (item: T) => SortValue, label = 'ชื่อ ก–ฮ', id = 'name-asc'): SortOption<T> => ({ id, label, compare: by(get, false) });
export const sortNameDesc = <T>(get: (item: T) => SortValue, label = 'ชื่อ ฮ–ก', id = 'name-desc'): SortOption<T> => ({ id, label, compare: by(get, true) });
export const sortAmountDesc = <T>(get: (item: T) => SortValue, label = 'ยอดเงินมากสุด', id = 'amount-desc'): SortOption<T> => ({ id, label, compare: by(get, true) });
export const sortAmountAsc = <T>(get: (item: T) => SortValue, label = 'ยอดเงินน้อยสุด', id = 'amount-asc'): SortOption<T> => ({ id, label, compare: by(get, false) });
export const sortCountDesc = <T>(get: (item: T) => SortValue, label = 'จำนวนคนมากสุด', id = 'count-desc'): SortOption<T> => ({ id, label, compare: by(get, true) });

/** ตัวเลือกเฉพาะหน้า เช่น ลำดับเดิมของระบบ */
export const sortCustom = <T>(id: string, label: string, compare: (a: T, b: T) => number): SortOption<T> => ({ id, label, compare });

/** เรียงรายการตามตัวเลือก (ไม่แก้ array เดิม) — ค่าเท่ากันคงลำดับเดิม */
export function sortList<T>(items: readonly T[], option: SortOption<T> | undefined): T[] {
  if (!option) return [...items];
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => option.compare(a.item, b.item) || a.index - b.index)
    .map((x) => x.item);
}

const STORAGE_PREFIX = 'admin_sort:';

/**
 * ตัวเลือกการจัดเรียงของหน้า: ตัวแรกเป็นค่าเริ่มต้น จำการเลือกไว้ต่อหน้า (pageKey)
 * คืน sort(items) สำหรับเรียงรายการ และ sortProps สำหรับส่งให้ SortSelect
 */
export function useListSort<T>(pageKey: string, options: SortOption<T>[]) {
  // หน้าแอดมินเรนเดอร์ฝั่งเครื่องผู้ใช้หลังตรวจสิทธิ์แล้ว อ่านค่าที่จำไว้ได้ตั้งแต่แรก
  const [sortId, setSortIdState] = useState<string>(() => {
    try {
      const saved = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_PREFIX + pageKey) : null;
      if (saved && options.some((o) => o.id === saved)) return saved;
    } catch {
      /* ไม่มี localStorage ใช้ค่าเริ่มต้น */
    }
    return options[0]?.id ?? '';
  });

  const setSortId = useCallback(
    (id: string) => {
      setSortIdState(id);
      try {
        localStorage.setItem(STORAGE_PREFIX + pageKey, id);
      } catch {
        /* เก็บไม่ได้ก็ใช้ได้เฉพาะรอบนี้ */
      }
    },
    [pageKey]
  );

  const option = options.find((o) => o.id === sortId) ?? options[0];
  const sort = useCallback((items: readonly T[]) => sortList(items, option), [option]);
  const sortProps = useMemo(
    () => ({ value: option?.id ?? '', onChange: setSortId, options: options.map((o) => ({ value: o.id, label: o.label })) }),
    [option, setSortId, options]
  );

  return { sortId: option?.id ?? '', setSortId, option, sort, sortProps };
}
