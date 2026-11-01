/**
 * คำขอใบเสร็จรับเงินที่ผู้ลงทะเบียนแจ้งมาพร้อมการลงทะเบียน (เก็บใน payment_slips.selected_activities.receiptRequest)
 * - self  = ออกในนามผู้ลงทะเบียนเอง (แบบกลุ่ม = ในนามบริษัทที่ลงทะเบียน)
 * - other = ออกในนามอื่น
 *
 * ข้อมูลที่ต้องมี (กฎกลาง ใช้ทั้งหน้าเว็บ เซิร์ฟเวอร์ และหน้าแอดมิน):
 * - ในนามตนเอง (รายบุคคล): ชื่อ-นามสกุลไทยและอังกฤษ และสถานที่ทำงานจากข้อมูลผู้ลงทะเบียน + เบอร์โทรศัพท์
 * - ในนามบริษัท (แบบกลุ่ม) หรือในนามอื่น: ชื่อ ที่อยู่ เลขประจำตัวผู้เสียภาษี และเบอร์โทรศัพท์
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

/** ต้องกรอกชื่อ ที่อยู่ และเลขประจำตัวผู้เสียภาษี: ในนามอื่น หรือในนามบริษัท (ลงทะเบียนแบบกลุ่ม) */
export function receiptNeedsTaxDetails(req: Pick<ReceiptRequest, 'issueTo'>, isGroup: boolean): boolean {
  return req.issueTo === 'other' || isGroup;
}

const hasPhone = (phone: string) => phone.replace(/\D/g, '').length >= 9;

/** ข้อความผิดพลาดของคำขอใบเสร็จ (null = ถูกต้อง) */
export function receiptRequestError(req: ReceiptRequest, lang: string, opts: { isGroup?: boolean } = {}): string | null {
  if (!req.wanted) return null;
  const th = lang === 'th';
  if (!receiptNeedsTaxDetails(req, Boolean(opts.isGroup))) {
    // ในนามตนเอง: ชื่อและสถานที่ทำงานใช้ข้อมูลผู้ลงทะเบียน (ฟอร์มบังคับไว้แล้ว) เหลือเบอร์โทรศัพท์
    return hasPhone(req.phone) ? null : th ? 'กรุณากรอกเบอร์โทรศัพท์สำหรับออกใบเสร็จ' : 'Please enter a phone number for the receipt';
  }
  if (!req.name.trim())
    return th
      ? opts.isGroup && req.issueTo === 'self' ? 'กรุณากรอกชื่อบริษัทที่ต้องการออกใบเสร็จ' : 'กรุณากรอกชื่อที่ต้องการออกใบเสร็จ'
      : 'Please enter the name for the receipt';
  if (!req.address.trim()) return th ? 'กรุณากรอกที่อยู่สำหรับออกใบเสร็จ' : 'Please enter the receipt address';
  if (normalizeTaxId(req.taxId).length !== 13)
    return th ? 'เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก' : 'Tax ID must be 13 digits';
  if (!hasPhone(req.phone))
    return th ? 'กรุณากรอกเบอร์โทรศัพท์สำหรับออกใบเสร็จ' : 'Please enter a phone number for the receipt';
  return null;
}

/** ค่าที่บันทึกลงรายการ (ไม่ต้องการใบเสร็จ = null) — ใช้ทั้งหน้าเว็บและเซิร์ฟเวอร์ */
export function sanitizeReceiptRequest(raw: unknown): ReceiptRequest | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!r.wanted) return null;
  const issueTo: ReceiptIssueTo = r.issueTo === 'other' ? 'other' : 'self';
  // ในนามตนเอง/บริษัทเก็บทุกช่องที่กรอกด้วย (เบอร์โทรศัพท์ และข้อมูลภาษีของบริษัท)
  return {
    wanted: true,
    issueTo,
    name: clip(r.name, 255),
    address: clip(r.address, 500),
    taxId: normalizeTaxId(r.taxId),
    phone: clip(r.phone, 30),
  };
}

/* ─── คำขอใบเสร็จจากบัญชีบริษัท (หน้า /account) ─────────────────────── */

/** ผู้รับใบเสร็จที่บริษัทกรอกตอนขอใบเสร็จ */
export interface ReceiptPayerInput {
  payerName: string;
  branchName: string;
  payerAddress: string;
  payerTaxId: string;
  payerPhone: string;
  note: string;
}

export function sanitizePayer(raw: Record<string, unknown>): ReceiptPayerInput {
  return {
    payerName: clip(raw.payerName, 255),
    branchName: clip(raw.branchName, 255),
    payerAddress: clip(raw.payerAddress, 500),
    payerTaxId: normalizeTaxId(raw.payerTaxId),
    payerPhone: clip(raw.payerPhone, 50),
    note: clip(raw.note, 500),
  };
}

/** ข้อความผิดพลาดของผู้รับใบเสร็จ (null = ถูกต้อง) ใช้ทั้งหน้าเว็บและเซิร์ฟเวอร์ */
export function payerError(p: ReceiptPayerInput): string | null {
  if (!p.payerName) return 'กรุณากรอกชื่อที่ต้องการออกใบเสร็จ';
  if (!p.payerAddress) return 'กรุณากรอกที่อยู่สำหรับออกใบเสร็จ';
  if (p.payerTaxId.length !== 13) return 'เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก';
  if (!hasPhone(p.payerPhone)) return 'กรุณากรอกเบอร์โทรศัพท์สำหรับออกใบเสร็จ';
  return null;
}
