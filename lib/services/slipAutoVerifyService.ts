import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getPublicBaseUrl } from '@/lib/email';
import { getSystemSettings } from '@/lib/services/settingsService';
import { isSponsorAttachedSlipUrl, getAdminAttachedSlipUrl } from '@/lib/adminAttachedSlip';
import { isEasySlipConfigured, loadSlipImageAsBase64, verifyBankSlipBase64 } from '@/lib/services/easySlipService';
import { reviewSlip } from '@/lib/services/slipReviewService';

/**
 * ตรวจสลิปอัตโนมัติด้วย EasySlip แล้วอนุมัติทันทีเมื่อผ่านทุกเงื่อนไข
 * - เงินเข้าบัญชีสมาคม (บัญชีที่ลงทะเบียนไว้ในหน้า EasySlip)
 * - ยอดในสลิปไม่น้อยกว่ายอดที่ต้องชำระ
 * - วันที่โอนไม่เก่ากว่าวันที่ส่งรายการเกิน TRANSFER_MAX_AGE_DAYS วัน
 * - เลขอ้างอิงรายการโอนยังไม่เคยใช้กับรายการอื่น (payment_slips.slip_trans_ref)
 * ไม่ผ่านหรือตรวจไม่ได้: รายการคงสถานะเดิมให้แอดมินตรวจเอง และเก็บเหตุผลไว้ใน auto_verify
 * ฟังก์ชันนี้ไม่ throw ออกไป เพื่อไม่ให้การลงทะเบียนที่บันทึกแล้วล้มเหลว
 */

export const AUTO_VERIFY_REVIEWER = 'SYSTEM:EASYSLIP';
const TRANSFER_MAX_AGE_DAYS = 7;
// เผื่อเวลาเครื่องธนาคารกับเซิร์ฟเวอร์ไม่ตรงกัน
const CLOCK_SKEW_MS = 10 * 60 * 1000;

export type AutoVerifyStatus = 'approved' | 'failed' | 'error' | 'skipped';
export type AutoVerifyOutcome = { status: AutoVerifyStatus; reason: string };

type AutoVerifyRecord = {
  status: AutoVerifyStatus | 'checking';
  reason: string;
  code?: string;
  checkedAt: string;
  expectedAmount?: number;
  amountInSlip?: number;
  transRef?: string;
  transferredAt?: string;
  senderName?: string;
  senderBank?: string;
  receiverName?: string;
  accountMatched?: boolean;
  duplicateAtEasySlip?: boolean;
};

const baht = (n: number) => `${n.toLocaleString('th-TH', { maximumFractionDigits: 2 })} บาท`;

const EASYSLIP_FAILURE_REASONS: Record<string, string> = {
  SLIP_NOT_FOUND: 'ไม่พบ QR ในรูปสลิป หรือธนาคารไม่พบรายการนี้',
  SLIP_PENDING: 'สลิปธนาคารกรุงเทพที่เพิ่งโอนยังตรวจไม่ได้ ต้องรอสักครู่',
  UNSUPPORTED_FILE: 'ตรวจอัตโนมัติได้เฉพาะไฟล์รูป ไม่รองรับ PDF',
  IMAGE_SIZE_TOO_LARGE: 'รูปสลิปใหญ่เกิน 4 MB',
  INVALID_IMAGE_FORMAT: 'ไฟล์สลิปไม่ใช่รูปที่ตรวจได้',
};

async function saveRecord(slipId: string, record: AutoVerifyRecord) {
  await prisma.payment_slips.update({
    where: { slip_id: slipId },
    data: { auto_verify: record as unknown as Prisma.InputJsonValue },
  });
}

async function finish(slipId: string, record: Omit<AutoVerifyRecord, 'checkedAt'>): Promise<AutoVerifyOutcome> {
  const status = record.status === 'checking' ? 'error' : record.status;
  try {
    await saveRecord(slipId, { ...record, status, checkedAt: new Date().toISOString() });
  } catch (err) {
    console.error(`[AutoVerify] save result failed slip=${slipId}:`, err);
  }
  console.log(`[AutoVerify] slip=${slipId} status=${status} reason=${record.reason}`);
  return { status, reason: record.reason };
}

/**
 * ยอดขั้นต่ำของใบสมัครสมาชิก = ค่าสมาชิกที่ตั้งไว้ × จำนวนผู้สมัคร
 * ยอดของใบสมัครมาจากหน้าเว็บ (ไม่ได้คำนวณที่เซิร์ฟเวอร์) จึงต้องเทียบก่อน ไม่ให้แก้ยอดต่ำแล้วผ่านอัตโนมัติ
 * ไม่ใช่ใบสมัครสมาชิก: คืน 0 (ยอดลงทะเบียนประชุมตรวจกับราคาที่เซิร์ฟเวอร์ตั้งแต่ตอนส่งรายการแล้ว)
 * เงื่อนไขเดียวกับการแยกประเภทใน slipReviewService
 */
async function membershipMinimumAmount(slip: { ticket_code: string | null; meeting_id: string; selected_activities: unknown }) {
  let payload: any = slip.selected_activities;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { payload = null; }
  }
  const isGroupMembership =
    slip.ticket_code?.startsWith('MEMGRP') ||
    payload?.type === 'membership_group_registration' ||
    (payload?.isGroup && Array.isArray(payload?.applicants) && payload.applicants.length > 0);
  const isMembership =
    isGroupMembership ||
    slip.ticket_code?.startsWith('MEM-') ||
    slip.meeting_id === 'membership' ||
    payload?.type === 'membership_registration';
  if (!isMembership) return 0;

  const applicantCount = isGroupMembership && Array.isArray(payload?.applicants) ? Math.max(1, payload.applicants.length) : 1;
  const { annual_membership_fee } = await getSystemSettings();
  return (Number(annual_membership_fee) || 0) * applicantCount;
}

/** หา URL รูปสลิปที่ตรวจได้: รายการรอตรวจสอบที่แนบสลิปจริง หรือสลิปที่บริษัทแนบหลังอนุมัติสิทธิ์ (ชำระภายหลัง) */
function resolveVerifiableSlipUrl(slip: { status: string; slip_url: string }): string | null {
  const url = slip.slip_url || '';
  if (slip.status === 'pending' && (url.startsWith('https://') || url.startsWith('/uploads/'))) return url;
  if (slip.status === 'approved' && isSponsorAttachedSlipUrl(url)) return getAdminAttachedSlipUrl(url);
  return null;
}

export async function autoVerifySlip(slipId: string): Promise<AutoVerifyOutcome> {
  if (!isEasySlipConfigured()) return { status: 'skipped', reason: 'ยังไม่ได้ตั้งค่า EasySlip' };

  try {
    const slip = await prisma.payment_slips.findUnique({
      where: { slip_id: slipId },
      select: {
        slip_id: true,
        status: true,
        amount: true,
        slip_url: true,
        created_at: true,
        ticket_code: true,
        meeting_id: true,
        selected_activities: true,
      },
    });
    if (!slip) return { status: 'skipped', reason: 'ไม่พบรายการ' };

    const imageUrl = resolveVerifiableSlipUrl(slip);
    const expectedAmount = Number(slip.amount) || 0;
    if (!imageUrl || expectedAmount <= 0) return { status: 'skipped', reason: 'รายการนี้ไม่มีสลิปที่ต้องตรวจ' };
    const minimumAmount = await membershipMinimumAmount(slip);
    if (expectedAmount < minimumAmount) {
      return { status: 'skipped', reason: `ยอดของใบสมัคร ${baht(expectedAmount)} ต่ำกว่าค่าสมาชิก ${baht(minimumAmount)} ให้เจ้าหน้าที่ตรวจเอง` };
    }

    // จองการตรวจ: กันการเรียกซ้ำพร้อมกันกับรายการเดียวกัน (ส่งสลิปใหม่จะล้าง auto_verify ก่อนเรียก)
    const claimed = await prisma.payment_slips.updateMany({
      where: { slip_id: slipId, status: slip.status, auto_verify: { equals: Prisma.DbNull } },
      data: {
        auto_verify: { status: 'checking', reason: 'กำลังตรวจสลิป', checkedAt: new Date().toISOString() } as Prisma.InputJsonValue,
      },
    });
    if (claimed.count === 0) return { status: 'skipped', reason: 'รายการนี้ถูกตรวจไปแล้ว' };

    const image = await loadSlipImageAsBase64(imageUrl);
    if (!image.ok) {
      const knownFailure = EASYSLIP_FAILURE_REASONS[image.code];
      return finish(slipId, {
        status: knownFailure ? 'failed' : 'error',
        code: image.code,
        reason: knownFailure || `โหลดรูปสลิปไม่สำเร็จ: ${image.message}`,
        expectedAmount,
      });
    }

    const verified = await verifyBankSlipBase64(image.data, {
      matchAmount: expectedAmount,
      matchAccount: true,
      checkDuplicate: true,
      remark: slip.ticket_code || slipId,
    });
    if (!verified.ok) {
      const knownFailure = EASYSLIP_FAILURE_REASONS[verified.code];
      return finish(slipId, {
        status: knownFailure ? 'failed' : 'error',
        code: verified.code,
        reason: knownFailure || `ตรวจกับ EasySlip ไม่สำเร็จ: ${verified.message}`,
        expectedAmount,
      });
    }

    const data = verified.data;
    const raw = data.rawSlip;
    const amountInSlip = Number(data.amountInSlip ?? raw?.amount?.amount ?? 0);
    const transferredAt = raw?.date ? new Date(raw.date) : null;
    const details: Omit<AutoVerifyRecord, 'status' | 'reason' | 'checkedAt'> = {
      expectedAmount,
      amountInSlip,
      transRef: raw?.transRef,
      transferredAt: raw?.date,
      senderName: raw?.sender?.account?.name?.th || raw?.sender?.account?.name?.en,
      senderBank: raw?.sender?.bank?.short || raw?.sender?.bank?.name,
      receiverName: raw?.receiver?.account?.name?.th || raw?.receiver?.account?.name?.en,
      accountMatched: Boolean(data.matchedAccount),
      duplicateAtEasySlip: Boolean(data.isDuplicate),
    };

    if (!raw?.transRef) {
      return finish(slipId, { ...details, status: 'error', reason: 'EasySlip ไม่ส่งเลขอ้างอิงรายการกลับมา' });
    }
    if (!data.matchedAccount) {
      return finish(slipId, { ...details, status: 'failed', reason: 'บัญชีผู้รับในสลิปไม่ใช่บัญชีของสมาคม' });
    }
    if (amountInSlip < expectedAmount) {
      return finish(slipId, {
        ...details,
        status: 'failed',
        reason: `ยอดในสลิป ${baht(amountInSlip)} น้อยกว่ายอดที่ต้องชำระ ${baht(expectedAmount)}`,
      });
    }
    const earliest = slip.created_at.getTime() - TRANSFER_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
    if (!transferredAt || Number.isNaN(transferredAt.getTime())) {
      return finish(slipId, { ...details, status: 'failed', reason: 'อ่านวันเวลาที่โอนจากสลิปไม่ได้' });
    }
    if (transferredAt.getTime() < earliest || transferredAt.getTime() > Date.now() + CLOCK_SKEW_MS) {
      return finish(slipId, {
        ...details,
        status: 'failed',
        reason: `วันที่โอนไม่อยู่ในช่วงของรายการนี้ ต้องโอนไม่เกิน ${TRANSFER_MAX_AGE_DAYS} วันก่อนลงทะเบียน`,
      });
    }

    // กันสลิปซ้ำ: เลขอ้างอิงรายการโอนผูกได้กับรายการเดียว (unique)
    const usedBy = await prisma.payment_slips.findFirst({
      where: { slip_trans_ref: raw.transRef, NOT: { slip_id: slipId } },
      select: { slip_id: true, ticket_code: true },
    });
    if (usedBy) {
      return finish(slipId, {
        ...details,
        status: 'failed',
        reason: `สลิปนี้ถูกใช้กับรายการ ${usedBy.ticket_code || usedBy.slip_id} แล้ว`,
      });
    }
    try {
      await prisma.payment_slips.update({ where: { slip_id: slipId }, data: { slip_trans_ref: raw.transRef } });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return finish(slipId, { ...details, status: 'failed', reason: 'สลิปนี้ถูกใช้กับรายการอื่นแล้ว' });
      }
      throw err;
    }

    // ผ่านทุกเงื่อนไข: อนุมัติด้วยขั้นตอนเดียวกับแอดมิน (สิทธิ์ผู้เข้าร่วม ใบเสร็จ อีเมลบัตรเข้างาน)
    const res = await reviewSlip(
      { slipId, action: 'approve', reviewer: AUTO_VERIFY_REVIEWER },
      { username: AUTO_VERIFY_REVIEWER, origin: getPublicBaseUrl() }
    );
    const body: any = await res.json().catch(() => null);
    if (!res.ok || !body?.success) {
      return finish(slipId, {
        ...details,
        status: 'error',
        reason: `สลิปถูกต้อง แต่อนุมัติอัตโนมัติไม่สำเร็จ: ${body?.error || res.status}`,
      });
    }
    return finish(slipId, { ...details, status: 'approved', reason: 'สลิปถูกต้อง อนุมัติอัตโนมัติแล้ว' });
  } catch (err: any) {
    console.error(`[AutoVerify] unexpected error slip=${slipId}:`, err);
    return finish(slipId, { status: 'error', reason: `เกิดข้อผิดพลาดระหว่างตรวจสลิป: ${err?.message || err}` });
  }
}
