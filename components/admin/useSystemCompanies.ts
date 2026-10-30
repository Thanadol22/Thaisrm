'use client';

import { useEffect, useState } from 'react';

/** บริษัทสปอนเซอร์ในระบบ (ตาราง sponsors) เรียงตามระดับแล้วตามชื่อ ตามลำดับเดียวกับหน้าจัดการบริษัท */
export type SystemCompany = { id: string; name: string; tier: string | null; isActive: boolean };

// โหลดครั้งเดียวต่อการเปิดหน้า ทุกตัวเลือกบริษัทใช้ผลเดียวกัน
let cache: Promise<SystemCompany[]> | null = null;

function loadCompanies(): Promise<SystemCompany[]> {
  if (!cache) {
    cache = fetch('/api/sponsors', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) =>
        (data?.sponsors || [])
          .filter((s: { id?: string; name?: string }) => s.id && s.name)
          .map((s: { id: string; name: string; tier?: string | null; is_active?: boolean }) => ({
            id: s.id,
            name: s.name.trim(),
            tier: s.tier ?? null,
            isActive: s.is_active !== false,
          }))
      )
      .catch(() => {
        cache = null;
        return [];
      });
  }
  return cache;
}

/** ให้ตัวเลือกบริษัทโหลดรายชื่อใหม่ครั้งถัดไป (เรียกหลังเพิ่ม แก้ หรือลบบริษัท) */
export function invalidateSystemCompanies() {
  cache = null;
}

/** รายชื่อบริษัททั้งหมดในระบบ สำหรับตัวเลือกบริษัทของทุกหน้า */
export function useSystemCompanies(enabled = true): SystemCompany[] {
  const [companies, setCompanies] = useState<SystemCompany[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    loadCompanies().then((list) => {
      if (alive) setCompanies(list);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return companies;
}

/** เทียบชื่อบริษัทแบบไม่สนช่องว่างและตัวพิมพ์ */
export const companyKey = (name: string | null | undefined) => (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
