import prisma from '@/lib/prisma';
import { getRevenueLedger } from '@/lib/services/revenueLedgerService';
import { buildSponsorPortalData } from '@/lib/services/sponsorPortalService';
import { getSponsorBillLinks } from '@/lib/services/sponsorReceiptRequestService';
import { getSponsorRegistrationRows, groupRowsByBill, rowsForSponsor } from '@/lib/services/sponsorRegistrationService';

/**
 * ตรวจว่าบิลของบริษัทตรงกันทุกระบบ: พอร์ทัลบริษัท (บิล / แนบสลิป / ขอใบเสร็จ) กับฝั่งแอดมิน (สลิป / สมุดรายได้ / คำขอใบเสร็จ)
 * เทียบ เลขที่บิล ยอดเงิน และสถานะ — ใช้ทั้งสคริปต์ตรวจและหน้าแอดมิน
 */

export type BillIssueKind =
  | 'missing_in_payment_tab'
  | 'missing_in_bill_tab'
  | 'amount_mismatch'
  | 'attendee_sum_mismatch'
  | 'status_mismatch'
  | 'receipt_amount_changed'
  | 'receipt_bill_unpaid';

export interface BillIssue {
  kind: BillIssueKind;
  sponsorId: string;
  sponsorName: string;
  billNo: string;
  meetingId: string;
  message: string;
}

const baht = (n: number) => `฿${n.toLocaleString('th-TH')}`;

export async function checkSponsorBillConsistency(options: { sponsorIds?: string[] } = {}): Promise<BillIssue[]> {
  const [sponsors, rows, ledger, slips, requests] = await Promise.all([
    prisma.sponsors.findMany({
      where: options.sponsorIds ? { id: { in: options.sponsorIds } } : undefined,
      select: { id: true, name: true, contact_email: true, is_active: true },
    }),
    getSponsorRegistrationRows(),
    getRevenueLedger(),
    prisma.payment_slips.findMany({ select: { slip_id: true, ticket_code: true, amount: true, status: true } }),
    prisma.sponsor_receipt_requests.findMany({ where: { status: { in: ['pending', 'issued'] } }, select: { sponsor_id: true, items: true, status: true } }),
  ]);
  const slipById = new Map(slips.map((s) => [s.slip_id, s]));
  const ledgerById = new Map(ledger.map((e) => [e.slipId, e]));
  const issues: BillIssue[] = [];

  for (const sponsor of sponsors) {
    const push = (kind: BillIssueKind, billNo: string, meetingId: string, message: string) =>
      issues.push({ kind, sponsorId: sponsor.id, sponsorName: sponsor.name, billNo, meetingId, message });

    const bills = groupRowsByBill(rowsForSponsor(rows, sponsor));
    const links = await getSponsorBillLinks(sponsor);
    const linkByNo = new Map(links.map((l) => [l.billNo, l]));
    // พอร์ทัลแสดงเฉพาะบริษัทที่เปิดใช้งาน
    const portal = sponsor.is_active ? await buildSponsorPortalData(sponsor.contact_email) : null;
    const portalSlipIds = new Set((portal?.slips || []).filter((s) => s.amount > 0).map((s) => String(s.slip_id)));
    const billSlipIds = new Set(links.map((l) => l.slipId).filter(Boolean) as string[]);

    for (const b of bills) {
      const link = linkByNo.get(b.billNo);
      const slipId = link?.slipId;
      if (!slipId) continue; // บิลโควต้า ไม่มีรายการชำระเงิน
      const slip = slipById.get(slipId);
      const entry = ledgerById.get(slipId);

      // เลขที่บิลและยอดเงิน: แท็บบิล = สลิปในระบบแอดมิน = สมุดรายได้
      if (slip && slip.amount !== b.billAmount) {
        push('amount_mismatch', b.billNo, b.meetingId, `ยอดบิลในพอร์ทัล ${baht(b.billAmount)} ไม่ตรงกับยอดในระบบตรวจสลิป ${baht(slip.amount)}`);
      }
      if (entry && entry.amount !== b.billAmount) {
        push('amount_mismatch', b.billNo, b.meetingId, `ยอดบิลในพอร์ทัล ${baht(b.billAmount)} ไม่ตรงกับสมุดรายได้ ${baht(entry.amount)}`);
      }
      const attendeeSum = b.attendees.reduce((s, a) => s + (a.netPrice || 0), 0);
      if (b.attendees.length > 0 && attendeeSum !== b.billAmount && b.billType !== 'สมัครสมาชิก') {
        push('attendee_sum_mismatch', b.billNo, b.meetingId, `ยอดรวมรายคน ${baht(attendeeSum)} ไม่เท่ากับยอดบิล ${baht(b.billAmount)}`);
      }

      // สถานะ: ชื่อสถานะที่บริษัทเห็น = ชื่อสถานะในสมุดรายได้
      if (entry && entry.statusLabel !== b.billStatusLabel) {
        push('status_mismatch', b.billNo, b.meetingId, `สถานะในพอร์ทัล "${b.billStatusLabel}" ไม่ตรงกับสมุดรายได้ "${entry.statusLabel}"`);
      }

      // แท็บบิลกับแท็บแนบสลิปต้องเห็นบิลชุดเดียวกัน (ไม่นับบิลไม่มีค่าใช้จ่าย บิลยกเลิก/รวมแล้ว และบริษัทที่ปิดใช้งาน)
      if (portal && b.billAmount > 0 && slip && slip.status !== 'cancelled' && slip.status !== 'merged' && !portalSlipIds.has(slipId)) {
        push('missing_in_payment_tab', b.billNo, b.meetingId, 'มีในแท็บบิลแต่ไม่มีในแท็บแนบสลิปชำระเงิน');
      }
    }
    for (const s of portal?.slips || []) {
      if (s.amount > 0 && !billSlipIds.has(String(s.slip_id))) {
        push('missing_in_bill_tab', String(s.ticket_code || s.slip_id), String(s.meeting_id || ''), 'มีในแท็บแนบสลิปชำระเงินแต่ไม่มีในแท็บบิล');
      }
    }

    // คำขอใบเสร็จที่ยังมีผล: ยอดที่ขอต้องยังตรงกับบิล และบิลต้องยังชำระแล้ว/รอตรวจ
    for (const r of requests.filter((x) => x.sponsor_id === sponsor.id)) {
      const items = Array.isArray(r.items) ? (r.items as { kind?: string; ref?: string; amount?: number | null }[]) : [];
      for (const i of items) {
        if (i.kind !== 'bill' || !i.ref) continue;
        const link = linkByNo.get(i.ref);
        if (!link) {
          push('receipt_bill_unpaid', i.ref, '', 'คำขอใบเสร็จอ้างถึงบิลที่ไม่พบในบัญชีบริษัทแล้ว');
          continue;
        }
        if (typeof i.amount === 'number' && i.amount !== link.amount) {
          push('receipt_amount_changed', i.ref, link.meetingId, `ยอดตอนขอใบเสร็จ ${baht(i.amount)} ไม่ตรงกับยอดบิลปัจจุบัน ${baht(link.amount)}`);
        }
        if (!['paid', 'review'].includes(link.statusKey)) {
          push('receipt_bill_unpaid', i.ref, link.meetingId, `ขอใบเสร็จแล้ว แต่บิลอยู่ในสถานะ "${link.statusLabel}"`);
        }
      }
    }
  }
  return issues;
}
