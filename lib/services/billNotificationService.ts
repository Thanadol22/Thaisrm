import prisma from '@/lib/prisma';
import { getPublicBaseUrl, sendBillUpdateEmail, type EmailSendResult } from '@/lib/email';
import { getRevenueLedger, type RevenueLedgerEntry } from '@/lib/services/revenueLedgerService';
import { REVENUE_CATEGORY } from '@/lib/revenueStatus';
import type { BillUpdateBill, BillUpdateResult } from '@/lib/emailTemplates/billUpdateTemplate';

/**
 * อีเมลแจ้งผลการตรวจบิลถึงเจ้าของรายการ (บริษัท หรือผู้ลงทะเบียนรายบุคคล) พร้อมบิลรวมปัจจุบันในงานประชุมเดียวกัน
 * ข้อมูลบิล สถานะ และเหตุผลของราคามาจากสมุดรายได้กลาง (revenueLedgerService) ตัวเดียวกับหน้ารายได้และพอร์ทัลบริษัท
 *
 * ใช้กับบิลลงทะเบียนประชุมเท่านั้น (รายบุคคล กลุ่มบริษัท ลงเพิ่มเติม)
 * บิลสมัครสมาชิกและค่าเปลี่ยนรูปแบบคืนค่า null ให้ผู้เรียกส่งอีเมลแบบเดิม
 */

const lower = (v: unknown) => String(v ?? '').trim().toLowerCase();

function toBill(e: RevenueLedgerEntry): BillUpdateBill {
  return {
    id: e.slipId,
    billNo: e.ticketCode || e.slipId,
    statusLabel: e.statusLabel,
    bucket: e.bucket,
    amount: e.amount,
    couponCode: e.couponCode,
    persons: e.persons.map((p) => ({
      name: p.name,
      memberNo: p.memberNo,
      programs: p.programs,
      netPrice: p.netPrice,
      discount: p.discount,
      priceLabel: p.priceLabel,
    })),
  };
}

/** บิลของเจ้าของรายการเดียวกันในงานประชุมเดียวกัน (ไม่รวมบิลที่ยกเลิก) */
function ownerBills(ledger: RevenueLedgerEntry[], focus: RevenueLedgerEntry): RevenueLedgerEntry[] {
  const memberNo = lower(focus.persons[0]?.memberNo);
  return ledger.filter((e) => {
    if (e.meetingId !== focus.meetingId || e.status === 'cancelled' || e.bucket === 'hidden') return false;
    if (REVENUE_CATEGORY[e.category].group === 'membership' || e.channel !== focus.channel) return false;
    if (e.slipId === focus.slipId) return true;
    if (focus.channel === 'company') {
      return focus.companyId ? e.companyId === focus.companyId : !!focus.companyName && lower(e.companyName) === lower(focus.companyName);
    }
    return (!!memberNo && lower(e.persons[0]?.memberNo) === memberNo) || (!!focus.payerEmail && e.payerEmail === focus.payerEmail);
  });
}

export interface BillResultEmailParams {
  slipId: string;
  result: BillUpdateResult;
  /** ผู้รับที่ผู้เรียกหาไว้แล้ว (บริษัท: ใช้อีเมลผู้ติดต่อบริษัทเมื่อไม่ระบุ) */
  to?: string | null;
  recipientName?: string | null;
  reason?: string | null;
  actionUrl?: string | null;
  actionLabel?: string | null;
}

/**
 * ประกอบเนื้อหาอีเมลแจ้งผลบิล (ยังไม่ส่ง)
 * คืน null เมื่อไม่ใช่บิลลงทะเบียนประชุม หรือหาบิลในสมุดรายได้ไม่พบ
 */
export async function buildBillResultEmail(params: BillResultEmailParams) {
  const ledger = await getRevenueLedger();
  const focus = ledger.find((e) => e.slipId === params.slipId);
  if (!focus || focus.bucket === 'hidden' || REVENUE_CATEGORY[focus.category].group !== 'registration') return null;

  const isCorporate = focus.channel === 'company';
  let to = String(params.to || '').trim();
  if (isCorporate && focus.companyId && !to) {
    const sponsor = await prisma.sponsors.findUnique({ where: { id: focus.companyId }, select: { contact_email: true } });
    to = String(sponsor?.contact_email || '').trim();
  }

  // บริษัทแนบสลิปใหม่ได้ในเมนูบริษัท
  const companyLogin = isCorporate && params.result === 'payment_rejected' && !params.actionUrl;
  const siblings = ownerBills(ledger, focus).filter((e) => e.slipId !== focus.slipId);

  return {
    to,
    result: params.result,
    recipientName: (isCorporate ? focus.companyName : null) || params.recipientName || focus.payerName,
    isCorporate,
    meetingName: focus.meetingName,
    bill: toBill(focus),
    otherBills: siblings.map(toBill),
    reason: params.reason ?? focus.note,
    actionUrl: companyLogin ? `${getPublicBaseUrl()}/login` : params.actionUrl,
    actionLabel: companyLogin ? 'เข้าสู่ระบบเพื่อแนบสลิปใหม่' : params.actionLabel,
  };
}

/**
 * ส่งอีเมลแจ้งผลบิล + บิลรวมปัจจุบัน
 * คืน null เมื่อใช้กับบิลนี้ไม่ได้ (ผู้เรียกควรส่งอีเมลแบบเดิมแทน)
 */
export async function sendBillResultEmail(params: BillResultEmailParams): Promise<EmailSendResult | null> {
  const email = await buildBillResultEmail(params);
  if (!email) return null;
  if (!email.to.includes('@')) {
    console.warn(`[Bill Email] No recipient for slip ${params.slipId}`);
    return { success: false, error: 'ไม่พบอีเมลผู้รับ' };
  }
  return sendBillUpdateEmail(email);
}
