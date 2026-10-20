/**
 * สลิปที่รออนุมัติการชำระเงิน (ยังไม่นับเป็นชำระแล้ว) เก็บใน payment_slips.slip_url
 * ด้วย prefix "TEMP_" ซึ่งทุกจุดที่ตรวจว่ามีสลิปจริงถือว่ายังไม่มีสลิป สถานะจึงคงเดิม
 * เมื่อกดอนุมัติ ระบบจะตัด prefix ออก ทำให้กลายเป็นสลิปจริง = ชำระเงินเรียบร้อย
 *   - TEMP_ADMIN_SLIP:   แอดมินแนบไว้ล่วงหน้า
 *   - TEMP_SPONSOR_SLIP: บริษัทแนบในเมนูบริษัท หลังอนุมัติสิทธิ์แล้ว (รายการชำระภายหลัง)
 */
export const ADMIN_ATTACHED_SLIP_PREFIX = 'TEMP_ADMIN_SLIP:';
export const SPONSOR_ATTACHED_SLIP_PREFIX = 'TEMP_SPONSOR_SLIP:';

export function toAdminAttachedSlipUrl(url: string): string {
  return `${ADMIN_ATTACHED_SLIP_PREFIX}${url}`;
}

export function toSponsorAttachedSlipUrl(url: string): string {
  return `${SPONSOR_ATTACHED_SLIP_PREFIX}${url}`;
}

/** คืน URL สลิปที่รออนุมัติการชำระเงิน (แอดมินหรือบริษัทแนบ) หรือ null ถ้าไม่ใช่ */
export function getAdminAttachedSlipUrl(slipUrl?: string | null): string | null {
  if (!slipUrl) return null;
  for (const prefix of [ADMIN_ATTACHED_SLIP_PREFIX, SPONSOR_ATTACHED_SLIP_PREFIX]) {
    if (slipUrl.startsWith(prefix)) return slipUrl.slice(prefix.length) || null;
  }
  return null;
}

/** สลิปที่บริษัทแนบไว้และยังรออนุมัติการชำระเงิน */
export function isSponsorAttachedSlipUrl(slipUrl?: string | null): boolean {
  return Boolean(slipUrl?.startsWith(SPONSOR_ATTACHED_SLIP_PREFIX));
}
