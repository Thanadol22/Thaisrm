import { after } from 'next/server';
import type { payment_slips } from '@prisma/client';
import prisma from '@/lib/prisma';
import { sendSponsorSlipReceivedEmail } from '@/lib/email';
import { toSponsorAttachedSlipUrl } from '@/lib/adminAttachedSlip';

/**
 * แนบสลิปให้บิลของบริษัท (ชำระภายหลัง หรือบิลที่ถูกส่งกลับให้แก้ไข)
 * ใช้ร่วมกันระหว่างหน้าต่างพอร์ทัลบริษัทเดิมและหน้า /account
 */

const NO_SLIP_URLS = new Set(['PAY_LATER', 'pay_later_pending', '/placeholder-slip.png', 'GROUP_REGISTRATION', 'GROUP_MEMBERSHIP']);

/** บิลของบริษัทนี้ (เกณฑ์เดียวกับรายการที่แสดงในพอร์ทัลบริษัท) */
export function findSponsorBill(
  sponsor: { id: string; name: string; contact_email: string },
  sessionEmail: string,
  target: { slipId?: string | null; ticketCode?: string | null }
) {
  if (!target.slipId && !target.ticketCode) return Promise.resolve(null);
  return prisma.payment_slips.findFirst({
    where: {
      AND: [
        {
          OR: [
            ...(target.slipId ? [{ slip_id: target.slipId }] : []),
            ...(target.ticketCode ? [{ ticket_code: target.ticketCode }] : []),
          ],
        },
        {
          OR: [
            { guest_email: { equals: sessionEmail, mode: 'insensitive' } },
            { guest_email: { equals: sponsor.contact_email, mode: 'insensitive' } },
            { guest_workplace: { equals: sponsor.name, mode: 'insensitive' } },
            { selected_activities: { path: ['sponsorId'], equals: sponsor.id } },
          ],
        },
      ],
    },
  });
}

export const CANCELLED_BILL_MESSAGE =
  'รายการนี้ถูกยกเลิกโดยเจ้าหน้าที่แล้ว ไม่สามารถส่งสลิปได้ หากต้องการเข้าร่วมกรุณาลงทะเบียนใหม่';

/** บันทึกสลิปลงบิลเดิม (ไม่แก้ยอดเงินหรือข้อมูลอื่นของบิล) */
export async function attachSlipToBill(bill: payment_slips, slipUrl: string): Promise<payment_slips> {
  const currentUrl = bill.slip_url || '';
  const hasPaidSlip = Boolean(currentUrl) && !NO_SLIP_URLS.has(currentUrl) && !currentUrl.startsWith('TEMP_');

  if (bill.status === 'approved' && !hasPaidSlip) {
    // อนุมัติสิทธิ์แล้ว รอชำระเงิน: คงสิทธิ์ผู้เข้าร่วมไว้ เก็บสลิปเป็นสลิปที่รออนุมัติการชำระเงิน
    // แอดมินตรวจยอดแล้วกดอนุมัติ (ชำระเรียบร้อย) หรือไม่อนุมัติ (กลับเป็นรอชำระเงิน ให้แนบใหม่)
    return prisma.payment_slips.update({
      where: { id: bill.id },
      data: { slip_url: toSponsorAttachedSlipUrl(slipUrl), rejection_reason: null, updated_at: new Date() },
    });
  }
  // ยังไม่อนุมัติ หรือถูกส่งกลับ: เก็บสลิปใหม่แล้วกลับไปรอตรวจสอบ
  return prisma.payment_slips.update({
    where: { id: bill.id },
    data: { slip_url: slipUrl, status: 'pending', rejection_reason: null, updated_at: new Date() },
  });
}

/** แจ้งรับสลิปไปยังอีเมลบริษัท (ส่งหลังตอบกลับหน้าเว็บแล้ว) */
export function notifySlipReceived(params: { to: string; sponsorId: string; bill: payment_slips; fallbackCompanyName?: string }) {
  const { to, sponsorId, bill, fallbackCompanyName } = params;
  after(async () => {
    try {
      const [sponsor, meeting] = await Promise.all([
        prisma.sponsors.findUnique({ where: { id: sponsorId }, select: { name: true, contact_name: true } }),
        prisma.meetings.findUnique({ where: { meeting_id: bill.meeting_id }, select: { meeting_name: true } }),
      ]);
      await sendSponsorSlipReceivedEmail({
        to,
        companyName: sponsor?.name || fallbackCompanyName || 'บริษัท',
        contactName: sponsor?.contact_name,
        meetingName: meeting?.meeting_name || 'การประชุมวิชาการ',
        ticketCode: bill.ticket_code,
        amount: Number(bill.amount) || null,
      });
    } catch (mailErr) {
      console.error('[SponsorSlipAttach] Failed to send slip received email:', mailErr);
    }
  });
}
