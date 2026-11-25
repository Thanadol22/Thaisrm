/** รับเฉพาะไฟล์ที่อัปโหลดผ่านระบบ: Vercel Blob (เว็บจริง) หรือโฟลเดอร์ในเครื่อง (dev) */
export function isUploadedSlipUrl(raw: unknown): boolean {
  const value = String(raw ?? '').trim();
  if (/^\/uploads\/slips\/[\w.-]+$/.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.endsWith('.blob.vercel-storage.com') && url.pathname.startsWith('/slips/');
  } catch {
    return false;
  }
}

export const SLIP_URL_INVALID_MESSAGE = 'ไฟล์สลิปไม่ถูกต้อง กรุณาแนบสลิปใหม่อีกครั้ง';

/**
 * ค่าสลิปที่ผู้ลงทะเบียนส่งมาได้: ไฟล์ที่อัปโหลดผ่านระบบ หรือค่าแทนตามวิธีชำระที่เลือก
 * ค่าภายในอื่น (เช่น สลิปที่แอดมินแนบรอตรวจ) และลิงก์ภายนอกรับจากหน้าเว็บไม่ได้
 */
export function isAcceptableSubmittedSlip(raw: unknown, mode: { isPayLater?: boolean; isFree?: boolean }): boolean {
  const value = String(raw ?? '').trim();
  if (!value) return true; // ความจำเป็นต้องแนบสลิปตรวจแยกในแต่ละ route
  if (isUploadedSlipUrl(value)) return true;
  if (mode.isPayLater && value === 'PAY_LATER') return true;
  return Boolean(mode.isFree) && /^(SPONSORED:|COUPON_SPONSORED:|FREE_REGISTRATION$)/.test(value);
}
