/**
 * การตั้งค่าระบบ (ตาราง system_settings) — ค่าเริ่มต้นชุดเดียวของทั้งระบบ
 * ใช้ได้ทั้งหน้าเว็บและเซิร์ฟเวอร์ ค่าที่แอดมินบันทึกในหน้าตั้งค่าจะแทนค่าเหล่านี้
 * ห้ามเขียนค่าเหล่านี้ซ้ำในหน้าอื่น ให้อ่านจาก getSystemSettings() / usePublicSettings()
 */

export interface SystemSettings {
  bank_name: string;
  bank_account_no: string;
  bank_account_name: string;
  annual_membership_fee: number;
  /** ปิดรับการต่ออายุ: สมาชิกสถานะไม่ปกติทุกคนต่ออายุไม่ได้ เปิดรับเฉพาะผู้สมัครใหม่ */
  block_membership_renewal: boolean;
  slip_rejection_reason: string;
  /** ข้อความแจ้งสถานที่รับใบเสร็จ (แสดงเมื่อผู้ลงทะเบียนติ๊กต้องการใบเสร็จ) */
  receipt_pickup_note: string;
  receipt_pickup_note_en: string;
  association_name_th: string;
  association_name_en: string;
  association_address: string;
  association_contact: string;
  /** อีเมลรับเรื่องสมาชิก (ส่งใบสมัคร สอบถามข้อมูลสมาชิก) แยกจากอีเมลส่วนกลางใน association_contact */
  membership_contact_email: string;
  association_tax_id: string;
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  bank_name: 'Kasikorn (KBANK)',
  bank_account_no: '020-8-16398-1',
  bank_account_name: 'สมาคมเวชศาสตร์การเจริญพันธุ์ไทย',
  annual_membership_fee: 1000,
  block_membership_renewal: false,
  slip_rejection_reason: 'โปรดแนบสลิปที่มียอดเงินและรายละเอียดตรงกับรายการลงทะเบียน',
  receipt_pickup_note: 'รับใบเสร็จที่เอมมี่ ณ จุดลงทะเบียน วันจัดประชุม',
  receipt_pickup_note_en: 'Collect your receipt from Emmy at the registration desk on the conference day',
  association_name_th: 'สมาคมเวชศาสตร์การเจริญพันธุ์ไทย',
  association_name_en: 'Thai Society for Reproductive Medicine',
  association_address: 'ชั้น 8 อาคารเฉลิมพระบารมี ๕๐ ปี เลขที่ 2 ซอยศูนย์วิจัย ถนนเพชรบุรีตัดใหม่ กรุงเทพฯ',
  association_contact: 'Website: https://thaisrm.com/ E-mail: tsrmcongress@gmail.com',
  membership_contact_email: 'members.tsrm@gmail.com',
  association_tax_id: '0-9930-00367-70-7',
};

/** อีเมลติดต่อสมาคมจากข้อความช่องทางติดต่อ (association_contact) */
export function contactEmailOf(contact: string | null | undefined): string {
  return String(contact ?? '').match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0] || '';
}

/** เว็บไซต์สมาคมจากข้อความช่องทางติดต่อ (association_contact) */
export function contactWebsiteOf(contact: string | null | undefined): string {
  return String(contact ?? '').match(/https?:\/\/[^\s]+/)?.[0]?.replace(/\/$/, '') || '';
}
