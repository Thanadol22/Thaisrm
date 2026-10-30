import type { SlipItem } from './types';
import { classifyBill, revenueBucketOf, revenueCategoryFromFlags, type RevenueCategory, type RevenueStatus } from '@/lib/revenueStatus';

/* ─── สถานะการเงินของบิล ใช้ร่วมกันระหว่างหน้ารายงานรายได้และไฟล์ส่งออก ─────────
 * เกณฑ์กลางอยู่ที่ lib/revenueStatus.ts (ชุดเดียวกับฝั่ง server สมุดรายได้ และพอร์ทัลบริษัท)
 */

const billInput = (s: SlipItem, status: string = s.status) => ({
  status,
  amount: s.amount,
  slipUrl: s.slipUrl,
  bank: s.bank,
  adminOnly: s.isAdminLedger,
});

/** สถานะการเงินกลางของบิล */
export const slipRevenueStatus = (s: SlipItem): RevenueStatus => classifyBill(billInput(s));

/** ประเภทรายได้กลางของบิล */
export const slipRevenueCategory = (s: SlipItem): RevenueCategory => revenueCategoryFromFlags(s);

/** สถานะก่อนแอดมินยกเลิกบิล (รายการที่ยกเลิกก่อนมีบันทึกนี้ ยกเลิกได้เฉพาะรายการที่ถูกปฏิเสธ) */
export const cancelledFromStatus = (s: SlipItem) => s.cancelInfo?.fromStatus || 'rejected';

/** บิลชำระภายหลังที่ยังไม่แนบสลิป (บิลที่ยกเลิกแล้วดูจากสถานะก่อนยกเลิก) */
export const isUnpaidPayLater = (s: SlipItem) =>
  revenueBucketOf(classifyBill(billInput(s, s.status === 'cancelled' ? cancelledFromStatus(s) : s.status))) === 'outstanding';

/** บิลที่ยกเลิกหลังอนุมัติและได้รับเงินแล้ว (อาจต้องคืนเงินภายนอกระบบ) */
export const wasPaidBeforeCancel = (s: SlipItem) =>
  s.status === 'cancelled' && classifyBill(billInput(s, cancelledFromStatus(s))) === 'received' && (s.amount || 0) > 0;

/** ข้อความสถานะก่อนยกเลิก */
export function cancelledFromText(s: SlipItem): string {
  const from = cancelledFromStatus(s);
  if (from === 'approved') return isUnpaidPayLater(s) ? 'อนุมัติแล้ว ยังไม่ชำระ' : 'อนุมัติแล้ว รับเงินแล้ว';
  if (from === 'pending') return 'รอตรวจสอบ';
  return 'ถูกปฏิเสธ';
}
