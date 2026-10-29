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
  receipt_authorized_signer: string;
  receipt_authorized_role: string;
  receipt_prepared_by: string;
  receipt_prepared_role: string;
  /** ข้อความแจ้งสถานที่รับใบเสร็จ (แสดงเมื่อผู้ลงทะเบียนติ๊กต้องการใบเสร็จ) */
  receipt_pickup_note: string;
  receipt_pickup_note_en: string;
  association_name_th: string;
  association_name_en: string;
  association_address: string;
  association_contact: string;
  association_tax_id: string;

  // Receipt Template 1: ค่าลงทะเบียน (Registration)
  receipt_tpl1_name: string;
  receipt_tpl1_title: string;
  receipt_tpl1_purpose: string;
  receipt_tpl1_amount: number;
  receipt_tpl1_details: string;

  // Receipt Template 2: ค่าสมัคร/ต่ออายุสมาชิก (Membership)
  receipt_tpl2_name: string;
  receipt_tpl2_title: string;
  receipt_tpl2_purpose: string;
  receipt_tpl2_amount: number;
  receipt_tpl2_details: string;

  // Receipt Template 3: ค่าสนับสนุน/สปอนเซอร์ (Sponsorship)
  receipt_tpl3_name: string;
  receipt_tpl3_title: string;
  receipt_tpl3_purpose: string;
  receipt_tpl3_amount: number;
  receipt_tpl3_details: string;
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  bank_name: 'Kasikorn (KBANK)',
  bank_account_no: '020-8-16398-1',
  bank_account_name: 'สมาคมเวชศาสตร์การเจริญพันธุ์ไทย',
  annual_membership_fee: 1000,
  block_membership_renewal: false,
  slip_rejection_reason: 'โปรดแนบสลิปที่มียอดเงินและรายละเอียดตรงกับรายการลงทะเบียน',
  receipt_authorized_signer: 'แพทย์หญิงพิมพกา ชวนะเวสน์',
  receipt_authorized_role: 'เหรัญญิก / ผู้รับเงิน',
  receipt_prepared_by: 'ปณตพร ภวภูตานนท์ ณ มหาสารคาม',
  receipt_prepared_role: 'ผู้จัดทำ',
  receipt_pickup_note: 'รับใบเสร็จที่เอมมี่ ณ จุดลงทะเบียน วันจัดประชุม',
  receipt_pickup_note_en: 'Collect your receipt from Emmy at the registration desk on the conference day',
  association_name_th: 'สมาคมเวชศาสตร์การเจริญพันธุ์ไทย',
  association_name_en: 'Thai Society for Reproductive Medicine',
  association_address: 'ชั้น 8 อาคารเฉลิมพระบารมี ๕๐ ปี เลขที่ 2 ซอยศูนย์วิจัย ถนนเพชรบุรีตัดใหม่ กรุงเทพฯ',
  association_contact: 'Website: https://thaisrm.com/ E-mail: tsrm.info@gmail.com',
  association_tax_id: '0-9930-00367-70-7',

  // Template 1: ค่าลงทะเบียน
  receipt_tpl1_name: 'ค่าลงทะเบียนเข้าร่วมประชุม',
  receipt_tpl1_title: 'ค่าลงทะเบียน',
  receipt_tpl1_purpose: 'ได้รับเงินค่าลงทะเบียน ประจำปี 2569',
  receipt_tpl1_amount: 3500,
  receipt_tpl1_details: 'การประชุมวิชาการ และการประชุมใหญ่สามัญประจำปี 2569\nด้านเทคโนโลยีช่วยการเจริญพันธุ์ทางการแพทย์',

  // Template 2: ค่าสมัครสมาชิก
  receipt_tpl2_name: 'ค่าสมัคร / ต่ออายุสมาชิก',
  receipt_tpl2_title: 'ค่าสมัครสมาชิก',
  receipt_tpl2_purpose: 'ได้รับเงินค่าสมัครสมาชิกสมาคมฯ ประจำปี 2569',
  receipt_tpl2_amount: 1000,
  receipt_tpl2_details: 'สมาคมเวชศาสตร์การเจริญพันธุ์ไทย',

  // Template 3: ค่าสนับสนุน / สปอนเซอร์
  receipt_tpl3_name: 'ค่าสนับสนุนการจัดงาน (สปอนเซอร์)',
  receipt_tpl3_title: 'ค่าสนับสนุนการประชุมวิชาการ และการประชุมใหญ่สามัญประจำปี 2569',
  receipt_tpl3_purpose: 'ได้รับเงินสนับสนุน ประจำปี 2569',
  receipt_tpl3_amount: 50000,
  receipt_tpl3_details: 'ด้านเทคโนโลยีช่วยการเจริญพันธุ์ทางการแพทย์',
};

/** อีเมลติดต่อสมาคมจากข้อความช่องทางติดต่อ (association_contact) */
export function contactEmailOf(contact: string | null | undefined): string {
  return String(contact ?? '').match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0] || '';
}

/** เว็บไซต์สมาคมจากข้อความช่องทางติดต่อ (association_contact) */
export function contactWebsiteOf(contact: string | null | undefined): string {
  return String(contact ?? '').match(/https?:\/\/[^\s]+/)?.[0]?.replace(/\/$/, '') || '';
}
