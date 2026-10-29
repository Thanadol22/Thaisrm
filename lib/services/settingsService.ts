import prisma from '@/lib/prisma';

import { DEFAULT_SYSTEM_SETTINGS, type SystemSettings } from '@/lib/systemSettingsDefaults';

export { DEFAULT_SYSTEM_SETTINGS };
export type { SystemSettings };

export const SYSTEM_SETTING_KEYS = Object.keys(DEFAULT_SYSTEM_SETTINGS);

interface SettingRow {
  key: string;
  value: string;
  description?: string | null;
  updated_at?: Date;
}

let settingsCache: { data: SystemSettings; timestamp: number } | null = null;
const SETTINGS_CACHE_TTL_MS = 60000; // 60 seconds

export function invalidateSettingsCache() {
  settingsCache = null;
}

/**
 * Fetch all system settings merged with defaults (cached in-memory for 60s)
 */
export async function getSystemSettings(forceFresh = false): Promise<SystemSettings> {
  const now = Date.now();
  if (!forceFresh && settingsCache && now - settingsCache.timestamp < SETTINGS_CACHE_TTL_MS) {
    return settingsCache.data;
  }

  const result: SystemSettings = { ...DEFAULT_SYSTEM_SETTINGS };

  try {
    // ดึงเฉพาะคีย์การตั้งค่า ตาราง system_settings เก็บข้อมูลอื่นปนอยู่ด้วย (บันทึกอีเมล รอบพิมพ์รายชื่อ)
    const rows = await prisma.$queryRawUnsafe<SettingRow[]>(
      'SELECT key, value FROM system_settings WHERE key = ANY($1::text[])',
      SYSTEM_SETTING_KEYS
    );

    if (Array.isArray(rows)) {
      for (const row of rows) {
        if (!row.key || row.value === undefined || row.value === null) continue;
        if (
          row.key === 'annual_membership_fee' ||
          row.key === 'receipt_tpl1_amount' ||
          row.key === 'receipt_tpl2_amount' ||
          row.key === 'receipt_tpl3_amount'
        ) {
          const num = Number(row.value);
          if (!isNaN(num) && num >= 0) {
            (result as any)[row.key] = num;
          }
        } else if (row.key === 'block_membership_renewal') {
          result.block_membership_renewal = String(row.value).trim().toLowerCase() === 'true';
        } else if (row.key in result) {
          (result as any)[row.key] = row.value;
        }
      }
    }
  } catch (error) {
    console.warn('Could not read from system_settings table, using defaults:', error);
  }

  settingsCache = { data: result, timestamp: now };
  return result;
}

/**
 * Update system settings in DB
 */
export async function updateSystemSettings(
  partial: Partial<SystemSettings>
): Promise<{ success: boolean; settings: SystemSettings; error?: string }> {
  try {
    const keys = Object.keys(partial) as (keyof SystemSettings)[];

    for (const k of keys) {
      const val = partial[k];
      if (val === undefined) continue;
      const strVal = String(val).trim();

      await prisma.$executeRawUnsafe(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        k,
        strVal
      );
    }

    invalidateSettingsCache();
    const updated = await getSystemSettings(true);
    return { success: true, settings: updated };
  } catch (error: any) {
    console.error('Error updating system settings:', error);
    return {
      success: false,
      settings: await getSystemSettings(),
      error: error?.message || 'Failed to update system settings',
    };
  }
}

/** บัญชีรับเงินของสมาคม สำหรับแสดงช่องทางการชำระเงินในหน้า /account */
export async function getPaymentChannel() {
  const s = await getSystemSettings();
  return { bankName: s.bank_name, accountName: s.bank_account_name, accountNo: s.bank_account_no };
}
