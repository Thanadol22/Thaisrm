/**
 * ตัวนับการไม่ใช้งานของตัวแทนบริษัท (5 นาที) ที่ใช้ร่วมกันทั้งรอบการลงทะเบียน
 * หน้าลงทะเบียน → หน้าสรุปชำระเงิน → ย้อนกลับมาแก้ไข นับต่อเนื่องจากเวลาที่ใช้งานล่าสุดค่าเดียวกัน
 * เก็บใน sessionStorage: ปิดแท็บหรือเปิดแท็บใหม่ต้องยืนยันตัวตนใหม่เสมอ
 */
export const SPONSOR_INACTIVITY_SECONDS = 300;

const STORAGE_KEY = 'sponsor_session_last_activity';

export function markSponsorActivity(at: number = Date.now()): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, String(at));
  } catch {}
}

export function getSponsorLastActivity(): number | null {
  try {
    const value = Number(sessionStorage.getItem(STORAGE_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function clearSponsorActivity(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {}
}

/** ยังใช้งานอยู่ภายใน 5 นาทีล่าสุดหรือไม่ (ไม่มีบันทึก = หมดอายุ) */
export function isSponsorActivityFresh(now: number = Date.now()): boolean {
  const last = getSponsorLastActivity();
  return last !== null && now - last < SPONSOR_INACTIVITY_SECONDS * 1000;
}
