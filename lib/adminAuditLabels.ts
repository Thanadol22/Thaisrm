/** ชื่อการกระทำและประเภทรายการในบันทึกการใช้งานแอดมิน (ใช้ร่วมกันทั้งฝั่งเซิร์ฟเวอร์และหน้าจอ) */

export const ADMIN_AUDIT_ACTIONS = {
  login: 'เข้าสู่ระบบ',
  login_failed: 'เข้าสู่ระบบไม่สำเร็จ',
  logout: 'ออกจากระบบ',
  create: 'เพิ่ม',
  update: 'แก้ไข',
  delete: 'ลบ',
  approve: 'อนุมัติ',
  reject: 'ปฏิเสธ',
  reset: 'คืนสถานะรอตรวจ',
  cancel: 'ยกเลิก',
  checkin: 'เช็คอิน',
  undo_checkin: 'ยกเลิกเช็คอิน',
  send: 'ส่ง',
  import: 'นำเข้า',
} as const;

export const ADMIN_AUDIT_TARGETS = {
  session: 'การเข้าใช้ระบบ',
  member: 'สมาชิก',
  member_status: 'สถานะสมาชิก',
  meeting: 'การประชุม',
  attendee: 'ผู้เข้าร่วม',
  registration: 'การลงทะเบียน',
  group_registration: 'การลงทะเบียนกลุ่ม',
  slip: 'การชำระเงิน',
  booth_slip: 'สลิปค่าบูธ',
  receipt_request: 'คำขอใบเสร็จ',
  sponsor: 'บริษัท',
  sponsor_tier: 'ระดับบริษัท',
  sponsor_temp_code: 'รหัสชั่วคราวบริษัท',
  coupon: 'คูปอง',
  coupon_usage: 'การใช้คูปอง',
  fellow: 'รายชื่อ Fellow',
  special_form: 'ฟอร์มพิเศษ',
  program_image: 'รูปกำหนดการ',
  replay_video: 'วิดีโอย้อนหลัง',
  print_batch: 'รอบพิมพ์',
  event_pass: 'บัตรเข้างาน',
  email: 'อีเมล',
  settings: 'การตั้งค่าระบบ',
} as const;

export type AdminAuditAction = keyof typeof ADMIN_AUDIT_ACTIONS;
export type AdminAuditTarget = keyof typeof ADMIN_AUDIT_TARGETS;

export function auditActionLabel(action: string): string {
  return ADMIN_AUDIT_ACTIONS[action as AdminAuditAction] ?? action;
}

export function auditTargetLabel(target: string): string {
  return ADMIN_AUDIT_TARGETS[target as AdminAuditTarget] ?? target;
}
