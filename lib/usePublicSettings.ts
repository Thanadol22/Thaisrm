'use client';

import { useEffect, useState } from 'react';
import { DEFAULT_SYSTEM_SETTINGS } from '@/lib/systemSettingsDefaults';

/** การตั้งค่าที่เปิดให้หน้าเว็บสาธารณะอ่านได้ (ตรงกับ /api/settings/public) */
export interface PublicSettings {
  bank_name: string;
  bank_account_no: string;
  bank_account_name: string;
  annual_membership_fee: number;
  block_membership_renewal: boolean;
  association_name_th: string;
  association_name_en: string;
  association_address: string;
  association_contact: string;
  membership_contact_email: string;
  association_tax_id: string;
  receipt_pickup_note: string;
  receipt_pickup_note_en: string;
}

const pick = (s: typeof DEFAULT_SYSTEM_SETTINGS): PublicSettings => ({
  bank_name: s.bank_name,
  bank_account_no: s.bank_account_no,
  bank_account_name: s.bank_account_name,
  annual_membership_fee: s.annual_membership_fee,
  block_membership_renewal: s.block_membership_renewal,
  association_name_th: s.association_name_th,
  association_name_en: s.association_name_en,
  association_address: s.association_address,
  association_contact: s.association_contact,
  membership_contact_email: s.membership_contact_email,
  association_tax_id: s.association_tax_id,
  receipt_pickup_note: s.receipt_pickup_note,
  receipt_pickup_note_en: s.receipt_pickup_note_en,
});

let cached: PublicSettings | null = null;
let inflight: Promise<PublicSettings> | null = null;

/** โหลดการตั้งค่าครั้งเดียวต่อหน้า ทุกส่วนประกอบที่เรียกใช้ได้ค่าชุดเดียวกัน */
export function loadPublicSettings(): Promise<PublicSettings> {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = fetch('/api/settings/public')
      .then((res) => res.json())
      .then((json) => {
        cached = { ...pick(DEFAULT_SYSTEM_SETTINGS), ...(json?.success && json.data ? json.data : {}) };
        return cached!;
      })
      .catch(() => pick(DEFAULT_SYSTEM_SETTINGS))
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/**
 * การตั้งค่าระบบสำหรับหน้าเว็บ (บัญชีธนาคาร อีเมลขอใบเสร็จ ข้อความรับใบเสร็จ ฯลฯ)
 * ระหว่างโหลดใช้ค่าเริ่มต้นชุดกลาง (lib/systemSettingsDefaults.ts) ห้ามเขียนค่าเหล่านี้ซ้ำในหน้า
 */
export function usePublicSettings(): PublicSettings {
  const [settings, setSettings] = useState<PublicSettings>(() => cached || pick(DEFAULT_SYSTEM_SETTINGS));
  useEffect(() => {
    let alive = true;
    loadPublicSettings().then((s) => {
      if (alive) setSettings(s);
    });
    return () => {
      alive = false;
    };
  }, []);
  return settings;
}
