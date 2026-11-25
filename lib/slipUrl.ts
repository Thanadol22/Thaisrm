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

/**
 * รูปและเอกสารของสมาชิกที่หน้าสาธารณะส่งมาได้: ไฟล์ที่อัปโหลดผ่านระบบ หรือ Google Drive (ข้อมูลเดิมก่อนมีระบบ)
 * ลิงก์อื่นรับไม่ได้ เพราะแอดมินและเจ้าหน้าที่สแกนบัตรเปิดดู
 */
export function isMemberDocUrl(raw: unknown): boolean {
  const value = String(raw ?? '').trim();
  if (/^\/uploads\/(avatars|documents|photos|docs|uploads)\/[\w.-]+$/.test(value)) return true;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    if (url.hostname === 'drive.google.com') return true;
    return url.hostname.endsWith('.blob.vercel-storage.com') && /^\/(avatars|documents)\//.test(url.pathname);
  } catch {
    return false;
  }
}

/** ช่องไฟล์ของสมาชิกในตาราง members และในใบสมัคร (photo_path) */
export const MEMBER_DOC_FIELDS = ['photo_url', 'photo_path', 'degree_cert_doc', 'work_cert_doc', 'fellow_proof_doc', 'medical_proof_doc'] as const;

export const MEMBER_DOC_INVALID_MESSAGE = 'ไฟล์รูปหรือเอกสารไม่ถูกต้อง กรุณาอัปโหลดใหม่อีกครั้ง';

/** มีช่องไฟล์ที่ส่งลิงก์นอกระบบมาหรือไม่ (ค่าว่างและค่าเดิมในทะเบียนผ่าน) */
export function hasInvalidMemberDoc(input: Record<string, unknown>, current: Record<string, unknown> = {}): boolean {
  return MEMBER_DOC_FIELDS.some((key) => {
    const value = String(input[key] ?? '').trim();
    return Boolean(value) && value !== String(current[key] ?? '').trim() && !isMemberDocUrl(value);
  });
}
