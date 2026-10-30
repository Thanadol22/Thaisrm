import type { SlipItem } from './types';

/* ─── สถานะการเงินของบิล ใช้ร่วมกันระหว่างหน้ารายงานรายได้และไฟล์ส่งออก ───────── */

// เกณฑ์เดียวกับการคำนวณรายได้ฝั่ง server (programRevenueService)
const NO_SLIP_URLS = new Set(['PAY_LATER', 'pay_later_pending', '/placeholder-slip.png', 'GROUP_REGISTRATION', 'GROUP_MEMBERSHIP']);

/** บิลชำระภายหลังที่ยังไม่แนบสลิป */
export const isUnpaidPayLater = (s: SlipItem) => {
  const url = s.slipUrl || '';
  const hasActualSlip = Boolean(url) && !NO_SLIP_URLS.has(url) && !url.startsWith('TEMP_');
  const payLater =
    url === 'PAY_LATER' ||
    url === 'pay_later_pending' ||
    (typeof s.bank === 'string' && (s.bank.includes('ชำระเงินภายหลัง') || s.bank.toLowerCase().includes('pay later')));
  return payLater && !hasActualSlip && Number(s.amount) > 0;
};

/** สถานะก่อนแอดมินยกเลิกบิล (รายการที่ยกเลิกก่อนมีบันทึกนี้ ยกเลิกได้เฉพาะรายการที่ถูกปฏิเสธ) */
export const cancelledFromStatus = (s: SlipItem) => s.cancelInfo?.fromStatus || 'rejected';

/** บิลที่ยกเลิกหลังอนุมัติและได้รับเงินแล้ว (อาจต้องคืนเงินภายนอกระบบ) */
export const wasPaidBeforeCancel = (s: SlipItem) =>
  s.status === 'cancelled' && cancelledFromStatus(s) === 'approved' && !isUnpaidPayLater(s) && (s.amount || 0) > 0;

/** ข้อความสถานะก่อนยกเลิก */
export function cancelledFromText(s: SlipItem): string {
  const from = cancelledFromStatus(s);
  if (from === 'approved') return isUnpaidPayLater(s) ? 'อนุมัติแล้ว ยังไม่ชำระ' : 'อนุมัติแล้ว รับเงินแล้ว';
  if (from === 'pending') return 'รอตรวจสอบ';
  return 'ถูกปฏิเสธ';
}
