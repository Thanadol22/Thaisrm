/**
 * คำขอใบเสร็จรับเงินที่ผู้ลงทะเบียนแจ้งมาพร้อมการลงทะเบียน (เก็บใน payment_slips.selected_activities.receiptRequest)
 * - self  = ออกในนามผู้ลงทะเบียนเอง (แบบกลุ่ม = ในนามบริษัทที่ลงทะเบียน)
 * - other = ออกในนามอื่น ต้องมีชื่อ ที่อยู่ เลขประจำตัวผู้เสียภาษี และเบอร์โทรศัพท์
 */

export type ReceiptIssueTo = 'self' | 'other';

export interface ReceiptRequest {
  wanted: boolean;
  issueTo: ReceiptIssueTo;
  name: string;
  address: string;
  taxId: string;
  phone: string;
}

export const EMPTY_RECEIPT_REQUEST: ReceiptRequest = {
  wanted: false,
  issueTo: 'self',
  name: '',
  address: '',
  taxId: '',
  phone: '',
};

const clip = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);

/** เลขประจำตัวผู้เสียภาษีเก็บเป็นตัวเลขล้วน 13 หลัก */
export const normalizeTaxId = (value: unknown) => String(value ?? '').replace(/\D/g, '').slice(0, 13);

/** ข้อความผิดพลาดของคำขอใบเสร็จ (null = ถูกต้อง) */
export function receiptRequestError(req: ReceiptRequest, lang: string): string | null {
  if (!req.wanted || req.issueTo === 'self') return null;
  const th = lang === 'th';
  if (!req.name.trim()) return th ? 'กรุณากรอกชื่อที่ต้องการออกใบเสร็จ' : 'Please enter the name for the receipt';
  if (!req.address.trim()) return th ? 'กรุณากรอกที่อยู่สำหรับออกใบเสร็จ' : 'Please enter the receipt address';
  if (normalizeTaxId(req.taxId).length !== 13)
    return th ? 'เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก' : 'Tax ID must be 13 digits';
  if (req.phone.replace(/\D/g, '').length < 9)
    return th ? 'กรุณากรอกเบอร์โทรศัพท์สำหรับออกใบเสร็จ' : 'Please enter a phone number for the receipt';
  return null;
}

/** ค่าที่บันทึกลงรายการ (ไม่ต้องการใบเสร็จ = null) — ใช้ทั้งหน้าเว็บและเซิร์ฟเวอร์ */
export function sanitizeReceiptRequest(raw: unknown): ReceiptRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!r.wanted) return null;
  const issueTo: ReceiptIssueTo = r.issueTo === 'other' ? 'other' : 'self';
  if (issueTo === 'self') return { ...EMPTY_RECEIPT_REQUEST, wanted: true };
  return {
    wanted: true,
    issueTo,
    name: clip(r.name, 255),
    address: clip(r.address, 500),
    taxId: normalizeTaxId(r.taxId),
    phone: clip(r.phone, 30),
  };
}
