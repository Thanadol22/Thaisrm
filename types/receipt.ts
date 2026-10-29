import type { ReceiptRequest } from '@/lib/receiptRequest';
import { DEFAULT_SYSTEM_SETTINGS } from '@/lib/systemSettingsDefaults';
export interface ReceiptItemLine {
  id: string;
  itemNumber: number;
  title: string;
  subDetails: string[]; // e.g. ["ด้านเทคโนโลยีช่วยการเจริญพันธุ์ทางการแพทย์", "จัดขึ้นวันที่ 10-12 มีนาคม 2569", "โรงแรมอีสติน แกรนด์ พญาไท กรุงเทพฯ"]
  amount: number;
}

export interface ReceiptData {
  id: string;
  receiptNo: string; // e.g. "2569/02-108"
  receiptDate: string; // e.g. "18 กันยายน 2569"
  
  // Header details (Association info)
  associationNameTh?: string;
  associationNameEn?: string;
  associationAddress?: string;
  associationContact?: string;
  associationTaxId?: string;

  // Purpose prefix
  purposeText: string; // e.g. "ได้รับเงินสนับสนุน ประจำปี 2569" or "ได้รับเงินค่าลงทะเบียน ประจำปี 2569"
  payerType: 'individual' | 'company';
  payerName: string; // e.g. "ชื่อบริษัท / หน่วยงาน" or "ชื่อ-นามสกุล"
  branchName?: string; // e.g. "สำนักงานใหญ่"
  payerAddressLine1: string; // e.g. "เลขที่ 88 อาคารเดอะปาร์ค ชั้นที่ 7 ฝั่งอีสต์วิง ห้องเลขที่ 07-101 ถนนรัชดาภิเษก แขวงคลองเตย เขตคลองเตย"
  payerAddressLine2: string; // e.g. "กรุงเทพมหานคร 10110"
  payerPhone?: string; // e.g. "+662-257-2500"
  payerTaxId?: string; // e.g. "0105563092355"
  
  // Items & Amount
  items: ReceiptItemLine[];
  totalAmount: number;
  thaiBahtTextOverride?: string;

  // Signatures
  payerSignerName?: string; // ( ......................................................................... )
  payerSignerRole?: string; // "ผู้จ่ายเงิน"
  payerSignedDate?: string;

  authorizedSignerName: string; // "แพทย์หญิงพิมพกา ชวนะเวสน์"
  authorizedSignerRole?: string; // "" or "เหรัญญิก / ผู้รับเงิน"
  authorizedSignedDate?: string;

  preparedByName: string; // "ปณตพร ภวภูตานนท์ ณ มหาสารคาม"
  preparedByRole?: string; // "ผู้จัดทำ"
  preparedBySignedDate?: string;

  // Metadata
  meetingId?: string;
  attendeeId?: string;
  slipId?: string;
  createdAt: string;
  status: 'issued' | 'draft' | 'cancelled';

  /** สถานะการชำระเงินของบิลที่ผูกไว้ (คำนวณตอนโหลด ไม่ได้เก็บในตาราง) */
  paymentState?: ReceiptPaymentState;
  /** ยอดของบิลที่ผูกไว้ ใช้เตือนเมื่อไม่ตรงกับยอดใบเสร็จ */
  slipAmount?: number;
  /** ใบเสร็จรายคนของผู้ลงทะเบียนในบิลกลุ่มบริษัท (ยอดเป็นส่วนหนึ่งของใบเสร็จบริษัท) */
  isGroupAttendee?: boolean;
  /** คำขอใบเสร็จที่ผู้ลงทะเบียนแจ้งไว้ในบิลที่ผูกไว้ (คำนวณตอนโหลด ไม่ได้เก็บในตาราง) */
  receiptRequest?: ReceiptRequest | null;
}

/** attendee_id ของใบเสร็จรายคนในบิลกลุ่ม: grp:<slip_id>:<เลขสมาชิกหรืออีเมล> */
export const GROUP_ATTENDEE_RECEIPT_PREFIX = 'grp:';

export function groupAttendeeReceiptKey(slipId: string, person: { memberNo?: unknown; email?: unknown; id?: unknown }, index: number): string {
  const who = String(person.memberNo || '').trim() || String(person.email || '').trim().toLowerCase() || `row-${person.id ?? index}`;
  const key = `${GROUP_ATTENDEE_RECEIPT_PREFIX}${slipId}:${who}`;
  // attendee_id เป็น VARCHAR(50) อีเมลยาวจึงย่อเป็นค่าแฮช
  return key.length <= 50 ? key : `${GROUP_ATTENDEE_RECEIPT_PREFIX}${slipId}:h${fnv1a(who)}`;
}

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

/** received = รับเงินแล้ว, payLater = ชำระภายหลังยังไม่แนบสลิป, review = รอตรวจ, rejected = บิลถูกปฏิเสธหรือยกเลิก, none = ไม่ได้ผูกกับบิล */
export type ReceiptPaymentState = 'received' | 'payLater' | 'review' | 'rejected' | 'none';

/** ข้อมูลสมาคมสำรองบนใบเสร็จ (มาจากค่าเริ่มต้นชุดกลางของหน้าตั้งค่า) */
export const DEFAULT_ASSOCIATION_INFO = {
  nameTh: DEFAULT_SYSTEM_SETTINGS.association_name_th,
  nameEn: DEFAULT_SYSTEM_SETTINGS.association_name_en.toUpperCase(),
  address: DEFAULT_SYSTEM_SETTINGS.association_address,
  contact: DEFAULT_SYSTEM_SETTINGS.association_contact,
  taxId: DEFAULT_SYSTEM_SETTINGS.association_tax_id,
};


