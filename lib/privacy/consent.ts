/**
 * ความยินยอมการใช้คุกกี้ (พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562)
 * - คุกกี้ที่จำเป็น (เข้าสู่ระบบ ภาษา ความปลอดภัย) ใช้ได้เสมอ ไม่ต้องขอความยินยอม
 * - คุกกี้วิเคราะห์การใช้งาน (Vercel Analytics) เปิดเมื่อผู้ใช้ยินยอมเท่านั้น
 * เก็บคำตอบใน localStorage ของเบราว์เซอร์ ถ้าเปลี่ยนนโยบาย ให้เพิ่ม CONSENT_VERSION เพื่อถามใหม่
 */

export const CONSENT_VERSION = 1;
const STORAGE_KEY = 'tsrm_cookie_consent';
/** เปิดหน้าต่างตั้งค่าคุกกี้จากที่ใดก็ได้ (ลิงก์ท้ายหน้า หน้านโยบาย) */
export const OPEN_COOKIE_SETTINGS_EVENT = 'tsrm:open-cookie-settings';
const CHANGE_EVENT = 'tsrm:cookie-consent-changed';

export interface CookieConsent {
  version: number;
  analytics: boolean;
  /** เวลาที่ตอบ (ISO) */
  decidedAt: string;
}

/** ค่าดิบใน localStorage (ใช้กับ useSyncExternalStore: เปรียบเทียบเป็นสตริงได้) */
export function readConsentRaw(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function parseConsent(raw: string | null | undefined): CookieConsent | null {
  try {
    const value = JSON.parse(raw || 'null');
    if (value?.version !== CONSENT_VERSION || typeof value.analytics !== 'boolean') return null;
    return value as CookieConsent;
  } catch {
    return null;
  }
}

export const readConsent = (): CookieConsent | null => parseConsent(readConsentRaw());

export function saveConsent(analytics: boolean): CookieConsent {
  const consent: CookieConsent = { version: CONSENT_VERSION, analytics, decidedAt: new Date().toISOString() };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(consent));
  } catch {}
  window.dispatchEvent(new Event(CHANGE_EVENT));
  return consent;
}

/** แจ้งเมื่อคำตอบเปลี่ยน (ทั้งในแท็บนี้และแท็บอื่น) */
export function onConsentChange(listener: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) listener();
  };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function openCookieSettings() {
  window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT));
}
