import prisma from '@/lib/prisma';
import { payerError, receiptNeedsTaxDetails, sanitizeReceiptRequest, type ReceiptIssueTo, type ReceiptPayerInput } from '@/lib/receiptRequest';
import { isGroupConferenceSlip, isGroupMembershipSlip, isMembershipSlip } from '@/lib/slipKind';
import { getPaymentSlipSnapshot } from '@/lib/services/paymentSlipSnapshot';
import { ADD_ON_MERGED_STATUS, parseSlipPayload } from '@/lib/services/registrationAddOnService';
import { getSponsorRegistrationRows, groupRowsByBill, rowsForSponsor } from '@/lib/services/sponsorRegistrationService';
import { buildSponsorPortalData } from '@/lib/services/sponsorPortalService';
import {
  BILL_RECEIPT_STATUS_LABEL,
  BOOTH_SLIP_STATUS_LABEL,
  RECEIPT_REQUEST_STATUS_LABEL,
  type BillReceiptStatus,
  type BoothSlipStatus,
  type ReceiptRequestStatus,
} from '@/lib/statusLabels';

export { RECEIPT_REQUEST_STATUS_LABEL, type ReceiptRequestStatus };

/**
 * คำขอใบเสร็จ
 * - บริษัท: เลือกบิลลงทะเบียน/สลิปค่าบูธจากหน้า /account รวมเป็นคำขอเดียว (ตาราง sponsor_receipt_requests)
 * - ผู้ลงทะเบียน: ติ๊กขอใบเสร็จตอนลงทะเบียน (payment_slips.selected_activities.receiptRequest ดู lib/receiptRequest.ts)
 * เมนูแอดมิน "คำขอใบเสร็จ" รวมทั้งสองช่องทางด้วย listAllReceiptRequests
 */

/** คำขอที่ยังมีผลอยู่ รายการในคำขอเหล่านี้ขอซ้ำไม่ได้ */
const ACTIVE_STATUSES: ReceiptRequestStatus[] = ['pending', 'issued'];

export type RequestItemKind = 'bill' | 'booth';

export interface ReceiptRequestItem {
  kind: RequestItemKind;
  /** bill = เลขที่บิล, booth = id ของสลิปค่าบูธ */
  ref: string;
  slipId: string | null;
  meetingId: string;
  meetingName: string;
  label: string;
  /** ค่าบูธไม่มียอดในระบบ = null */
  amount: number | null;
}

/** รายการที่บริษัทเลือกขอใบเสร็จได้ พร้อมเหตุผลเมื่อยังขอไม่ได้ */
export interface RequestableItem extends ReceiptRequestItem {
  key: string;
  date: Date;
  /** สถานะบิล (ตรงกับแท็บบิล) ค่าบูธใช้สถานะสลิป */
  statusKey: string;
  statusLabel: string;
  /** สถานะใบเสร็จของบิล (ค่าบูธ = null) */
  receipt: BillReceiptStatus | null;
  receiptLabel: string | null;
  /** บิลยังต้องแนบสลิปก่อนจึงจะขอใบเสร็จได้ */
  canAttachSlip: boolean;
  available: boolean;
  blockedReason: string | null;
}

export const itemKey = (i: { kind: string; ref: string }) => `${i.kind}:${i.ref}`;

/** บิลที่ขอใบเสร็จได้: ชำระแล้ว หรือแนบสลิปรอตรวจ และมียอดเงิน */
const BILL_REQUESTABLE = new Set(['paid', 'review']);

function activeItemKeys(requests: { items: unknown }[]): Set<string> {
  const keys = new Set<string>();
  for (const r of requests) itemsOf(r.items).forEach((i) => keys.add(itemKey(i)));
  return keys;
}

function itemsOf(raw: unknown): ReceiptRequestItem[] {
  return Array.isArray(raw) ? (raw as ReceiptRequestItem[]).filter((i) => i && typeof i.ref === 'string' && (i.kind === 'bill' || i.kind === 'booth')) : [];
}

/**
 * ความเชื่อมโยงของบิลหนึ่งใบในพอร์ทัลบริษัท — แท็บบิล แนบสลิป และขอใบเสร็จ ต้องอ่านจากค่านี้ชุดเดียว
 * round/title = เลขรอบในการประชุม (เรียงตามวันที่ส่ง), payment = สถานะการชำระเงินกลาง, receipt = สถานะใบเสร็จ
 */
export interface SponsorBillLink {
  billNo: string;
  slipId: string | null;
  meetingId: string;
  meetingName: string;
  round: number;
  title: string;
  billType: string;
  attendeeCount: number;
  amount: number;
  date: Date;
  /** สถานะบิล (rejected | free | paid | review | awaiting | pending | quota) และชื่อสถานะกลาง */
  statusKey: string;
  statusLabel: string;
  /** ยังต้องแนบสลิป (ชำระภายหลังที่ยังไม่แนบ / ถูกส่งกลับ) — เกณฑ์เดียวกับแท็บแนบสลิป */
  canAttachSlip: boolean;
  receipt: BillReceiptStatus;
  receiptLabel: string;
  canRequestReceipt: boolean;
  /** เหตุผลที่ยังขอใบเสร็จไม่ได้ (null = ขอได้) */
  receiptBlockedReason: string | null;
}

export async function getSponsorBillLinks(sponsor: { id: string; name: string; contact_email: string }): Promise<SponsorBillLink[]> {
  const [rows, requests, slips, printedSlips, portal] = await Promise.all([
    getSponsorRegistrationRows(),
    prisma.sponsor_receipt_requests.findMany({ where: { sponsor_id: sponsor.id, status: { in: ACTIVE_STATUSES } }, select: { items: true, status: true } }),
    getPaymentSlipSnapshot(),
    getPrintedSlips(),
    buildSponsorPortalData(sponsor.contact_email),
  ]);
  const accountRequestOf = new Map<string, ReceiptRequestStatus>();
  for (const r of requests) {
    for (const i of itemsOf(r.items)) {
      // ออกใบเสร็จแล้วสำคัญกว่ารอดำเนินการ
      if (accountRequestOf.get(itemKey(i)) !== 'issued') accountRequestOf.set(itemKey(i), r.status as ReceiptRequestStatus);
    }
  }
  const slipById = new Map(slips.map((s) => [s.slip_id, s]));
  const attachable = new Set((portal?.slips || []).filter((s) => s.requiresSlipUpload).map((s) => String(s.slip_id)));

  const bills = groupRowsByBill(rowsForSponsor(rows, sponsor));
  // เลขรอบนับตามวันที่ส่งในแต่ละการประชุม (ตรงกับแท็บบิล)
  const roundOf = new Map<string, number>();
  const byMeeting = new Map<string, typeof bills>();
  for (const b of bills) byMeeting.set(b.meetingId, [...(byMeeting.get(b.meetingId) || []), b]);
  for (const list of byMeeting.values()) {
    [...list].sort((a, b) => new Date(a.billDate).getTime() - new Date(b.billDate).getTime()).forEach((b, i) => roundOf.set(b.billNo, i + 1));
  }

  return bills.map((b) => {
    const slipId = b.attendees[0]?.slipId || null;
    const key = itemKey({ kind: 'bill', ref: b.billNo });
    const slip = slipId ? slipById.get(slipId) : undefined;
    const payload = slip ? parseSlipPayload(slip.selected_activities) : null;
    const atRegistration = sanitizeReceiptRequest(payload?.receiptRequest ?? payload?.groupPayload?.receiptRequest);

    let receipt: BillReceiptStatus;
    let blocked: string | null = null;
    const viaAccount = accountRequestOf.get(key);
    if (b.billStatus === 'quota' || !slipId || b.billStatus === 'free' || b.billAmount <= 0) {
      receipt = 'not_applicable';
      blocked = 'บิลไม่มีค่าใช้จ่าย';
    } else if (viaAccount) {
      receipt = viaAccount === 'issued' ? 'issued' : 'pending';
      blocked = 'ส่งคำขอแล้ว';
    } else if (atRegistration) {
      receipt = printedSlips[slipId] ? 'issued' : 'requested_at_registration';
      blocked = 'ขอใบเสร็จพร้อมการลงทะเบียนแล้ว';
    } else {
      receipt = 'not_requested';
      if (!BILL_REQUESTABLE.has(b.billStatus)) blocked = b.billStatus === 'rejected' ? 'บิลถูกส่งกลับ' : 'ยังไม่ได้ชำระเงิน';
    }
    const round = roundOf.get(b.billNo) || 1;
    return {
      billNo: b.billNo,
      slipId,
      meetingId: b.meetingId,
      meetingName: b.meetingName,
      round,
      title: `บิลรอบที่ ${round}`,
      billType: b.billType,
      attendeeCount: b.attendees.length,
      amount: b.billAmount,
      date: b.billDate,
      statusKey: b.billStatus,
      statusLabel: b.billStatusLabel,
      canAttachSlip: Boolean(slipId && attachable.has(slipId)),
      receipt,
      receiptLabel: BILL_RECEIPT_STATUS_LABEL[receipt],
      canRequestReceipt: !blocked,
      receiptBlockedReason: blocked,
    };
  });
}

export async function getRequestableItems(sponsor: { id: string; name: string; contact_email: string }): Promise<RequestableItem[]> {
  const [links, boothSlips, activeRequests] = await Promise.all([
    getSponsorBillLinks(sponsor),
    prisma.sponsor_booth_slips.findMany({
      where: { sponsor_id: sponsor.id },
      orderBy: { created_at: 'desc' },
      include: { meeting: { select: { meeting_name: true } } },
    }),
    prisma.sponsor_receipt_requests.findMany({ where: { sponsor_id: sponsor.id, status: { in: ACTIVE_STATUSES } }, select: { items: true } }),
  ]);
  const requested = activeItemKeys(activeRequests);

  // บิลโควต้าไม่มีการชำระเงินผ่านระบบ จึงไม่แสดงในรายการขอใบเสร็จ
  const bills: RequestableItem[] = links
    .filter((b) => b.statusKey !== 'quota' && b.slipId)
    .map((b) => ({
      key: itemKey({ kind: 'bill', ref: b.billNo }),
      kind: 'bill',
      ref: b.billNo,
      slipId: b.slipId,
      meetingId: b.meetingId,
      meetingName: b.meetingName,
      label: `${b.title} · ${b.billType} ${b.attendeeCount} คน`,
      amount: b.amount,
      date: b.date,
      statusKey: b.statusKey,
      statusLabel: b.statusLabel,
      receipt: b.receipt,
      receiptLabel: b.receiptLabel,
      canAttachSlip: b.canAttachSlip,
      available: b.canRequestReceipt,
      blockedReason: b.receiptBlockedReason,
    }));

  const booths: RequestableItem[] = boothSlips.map((s) => {
    const key = itemKey({ kind: 'booth', ref: s.id });
    const status = (s.status in BOOTH_SLIP_STATUS_LABEL ? s.status : 'pending') as BoothSlipStatus;
    const blockedReason = requested.has(key) ? 'ส่งคำขอแล้ว' : status === 'rejected' ? 'สลิปถูกส่งกลับ' : null;
    return {
      key,
      kind: 'booth',
      ref: s.id,
      slipId: null,
      meetingId: s.meeting_id,
      meetingName: s.meeting?.meeting_name || s.meeting_id,
      label: 'ค่าบูธ',
      amount: null,
      date: s.created_at,
      statusKey: status === 'approved' ? 'paid' : status === 'rejected' ? 'rejected' : 'review',
      statusLabel: BOOTH_SLIP_STATUS_LABEL[status],
      receipt: null,
      receiptLabel: null,
      canAttachSlip: false,
      available: !blockedReason,
      blockedReason,
    };
  });

  return [...bills, ...booths].sort((a, b) => b.date.getTime() - a.date.getTime());
}

/** สร้างคำขอจากรายการที่เลือก (ตรวจซ้ำกับรายการที่ขอได้จริงในขณะนั้น) */
export async function createSponsorReceiptRequest(
  sponsor: { id: string; name: string; contact_email: string },
  keys: string[],
  payer: ReceiptPayerInput
): Promise<{ ok: true; request: SponsorReceiptRequestDto } | { ok: false; message: string }> {
  const wanted = new Set(keys.map(String));
  if (wanted.size === 0) return { ok: false, message: 'กรุณาเลือกรายการที่ต้องการขอใบเสร็จ' };
  const error = payerError(payer);
  if (error) return { ok: false, message: error };

  const items = (await getRequestableItems(sponsor)).filter((i) => wanted.has(i.key));
  if (items.length !== wanted.size) return { ok: false, message: 'ไม่พบบางรายการที่เลือก กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง' };
  const blocked = items.find((i) => !i.available);
  if (blocked) return { ok: false, message: `รายการ ${blocked.label} ขอใบเสร็จไม่ได้: ${blocked.blockedReason}` };

  const stored: ReceiptRequestItem[] = items.map(({ kind, ref, slipId, meetingId, meetingName, label, amount }) => ({
    kind,
    ref,
    slipId,
    meetingId,
    meetingName,
    label,
    amount,
  }));
  // กันกดส่งซ้อน: ล็อกต่อบริษัทแล้วตรวจคำขอที่มีผลอยู่ซ้ำ คำขอที่สองจะเห็นคำขอแรก
  const row = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`receipt-request:${sponsor.id}`}))`;
    const active = await tx.sponsor_receipt_requests.findMany({ where: { sponsor_id: sponsor.id, status: { in: ACTIVE_STATUSES } }, select: { items: true } });
    const requested = activeItemKeys(active);
    if (stored.some((i) => requested.has(itemKey(i)))) return null;
    return tx.sponsor_receipt_requests.create({
      data: {
        sponsor_id: sponsor.id,
        items: stored as object[],
        total_amount: stored.reduce((s, i) => s + (i.amount || 0), 0),
        payer_name: payer.payerName,
        branch_name: payer.branchName || null,
        payer_address: payer.payerAddress,
        payer_tax_id: payer.payerTaxId,
        payer_phone: payer.payerPhone || null,
        note: payer.note || null,
      },
    });
  });
  if (!row) return { ok: false, message: 'รายการที่เลือกส่งคำขอใบเสร็จไปแล้ว กรุณาโหลดหน้าใหม่' };
  return { ok: true, request: serializeSponsorReceiptRequest(row) };
}

type SponsorRequestRow = Awaited<ReturnType<typeof prisma.sponsor_receipt_requests.findFirstOrThrow>> & {
  sponsor?: { name: string; contact_email: string } | null;
};

export function serializeSponsorReceiptRequest(r: SponsorRequestRow) {
  const status = (r.status in RECEIPT_REQUEST_STATUS_LABEL ? r.status : 'pending') as ReceiptRequestStatus;
  return {
    id: r.id,
    sponsorId: r.sponsor_id,
    sponsorName: r.sponsor?.name ?? null,
    sponsorEmail: r.sponsor?.contact_email ?? null,
    items: itemsOf(r.items),
    totalAmount: r.total_amount,
    payerName: r.payer_name,
    branchName: r.branch_name,
    payerAddress: r.payer_address,
    payerTaxId: r.payer_tax_id,
    payerPhone: r.payer_phone,
    note: r.note,
    status,
    statusLabel: RECEIPT_REQUEST_STATUS_LABEL[status],
    receiptNo: r.receipt_no,
    rejectionReason: r.rejection_reason,
    reviewedBy: r.reviewed_by,
    reviewedAt: r.reviewed_at,
    createdAt: r.created_at,
  };
}

export type SponsorReceiptRequestDto = ReturnType<typeof serializeSponsorReceiptRequest>;

/* ─── เมนูแอดมิน: รวมคำขอทุกช่องทาง ─────────────────────────────────── */

/** company = จากบัญชีบริษัท, individual / group = แจ้งพร้อมการลงทะเบียน */
export type ReceiptRequestChannel = 'company' | 'individual' | 'group';

/**
 * แอดมินพิมพ์ใบเสร็จนอกระบบ เมนูนี้มีแค่รายชื่อผู้ขอกับเครื่องหมายว่าพิมพ์แล้ว
 * - บริษัท: พิมพ์แล้ว = sponsor_receipt_requests.status 'issued' (บริษัทเห็นว่าออกใบเสร็จแล้ว)
 * - ผู้ลงทะเบียน: เก็บใน system_settings เป็น JSON { [slip_id]: { at, by } } (ไม่แตะโครงสร้างตาราง)
 */
const PRINTED_SLIPS_KEY = 'receipt_requests_printed';

interface PrintedMark {
  at: string;
  by: string;
}

export interface AdminReceiptRequest {
  /** company:<id> หรือ slip:<slip_id> */
  id: string;
  channel: ReceiptRequestChannel;
  requesterName: string;
  requesterEmail: string | null;
  meetingIds: string[];
  meetingNames: string[];
  items: { label: string; ref: string; amount: number | null }[];
  totalAmount: number;
  /** self = ในนามผู้ลงทะเบียน (ชื่อไทย/อังกฤษ สถานที่ทำงาน เบอร์), tax = ในนามบริษัทหรือในนามอื่น (ชื่อ ที่อยู่ เลขผู้เสียภาษี เบอร์) */
  payerKind: 'self' | 'tax';
  /** ออกใบเสร็จในนามผู้ขอเอง (บุคคล/บริษัทที่ลงทะเบียน) หรือในนามอื่น */
  issueTo: ReceiptIssueTo;
  payerName: string;
  payerNameEn: string | null;
  payerWorkplace: string | null;
  branchName: string | null;
  payerAddress: string | null;
  payerTaxId: string | null;
  payerPhone: string | null;
  note: string | null;
  /** บิลยังไม่ได้อนุมัติการชำระเงิน (เตือนก่อนพิมพ์) */
  paymentNote: string | null;
  /** ข้อมูลไม่ตรงกับบิลปัจจุบัน เช่น ยอดเปลี่ยนหลังขอใบเสร็จ บิลถูกส่งกลับ (ตรวจด้วย sponsorBillConsistencyService) */
  warnings: string[];
  printed: boolean;
  printedBy: string | null;
  printedAt: Date | string | null;
  createdAt: Date;
}

async function getPrintedSlips(): Promise<Record<string, PrintedMark>> {
  const row = await prisma.system_settings.findUnique({ where: { key: PRINTED_SLIPS_KEY } });
  try {
    const parsed = row?.value ? JSON.parse(row.value) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

const sameName = (a: string | null | undefined, b: string | null | undefined) =>
  Boolean(a && b) && String(a).replace(/\s+/g, '').toLowerCase() === String(b).replace(/\s+/g, '').toLowerCase();

export function toAdminCompanyRequest(dto: SponsorReceiptRequestDto): AdminReceiptRequest {
  const meetings = new Map(dto.items.map((i) => [i.meetingId, i.meetingName]));
  const printed = dto.status === 'issued';
  return {
    id: `company:${dto.id}`,
    channel: 'company',
    requesterName: dto.sponsorName || dto.payerName,
    requesterEmail: dto.sponsorEmail,
    meetingIds: [...meetings.keys()],
    meetingNames: [...meetings.values()],
    items: dto.items.map((i) => ({ label: `${i.label} · ${i.meetingName}`, ref: i.kind === 'bill' ? i.ref : 'สลิปค่าบูธ', amount: i.amount })),
    totalAmount: dto.totalAmount,
    payerKind: 'tax',
    // บัญชีบริษัทกรอกผู้รับใบเสร็จเอง: ชื่อตรงกับบริษัท = ในนามตนเอง
    issueTo: sameName(dto.payerName, dto.sponsorName) ? 'self' : 'other',
    payerName: dto.payerName,
    payerNameEn: null,
    payerWorkplace: null,
    branchName: dto.branchName,
    payerAddress: dto.payerAddress,
    payerTaxId: dto.payerTaxId,
    payerPhone: dto.payerPhone,
    note: dto.note,
    paymentNote: null,
    warnings: [],
    printed,
    printedBy: printed ? dto.reviewedBy : null,
    printedAt: printed ? dto.reviewedAt : null,
    createdAt: dto.createdAt,
  };
}

/** ติ๊กหรือเอาติ๊กพิมพ์แล้วออก ของคำขอ company:<id> หรือ slip:<slip_id> คืนคำขอที่อัปเดตแล้ว */
export async function setReceiptRequestPrinted(
  id: string,
  printed: boolean,
  admin: string
): Promise<{ ok: true; request: AdminReceiptRequest } | { ok: false; status: number; message: string }> {
  if (id.startsWith('company:')) {
    const requestId = id.slice('company:'.length);
    const exists = await prisma.sponsor_receipt_requests.findUnique({ where: { id: requestId }, select: { status: true } });
    if (!exists) return { ok: false, status: 404, message: 'ไม่พบคำขอนี้' };
    if (exists.status === 'cancelled') return { ok: false, status: 400, message: 'บริษัทยกเลิกคำขอนี้แล้ว' };
    const row = await prisma.sponsor_receipt_requests.update({
      where: { id: requestId },
      data: printed
        ? { status: 'issued', receipt_no: null, rejection_reason: null, reviewed_by: admin, reviewed_at: new Date() }
        : { status: 'pending', receipt_no: null, rejection_reason: null, reviewed_by: null, reviewed_at: null },
      include: { sponsor: { select: { name: true, contact_email: true } } },
    });
    return { ok: true, request: toAdminCompanyRequest(serializeSponsorReceiptRequest(row)) };
  }

  if (id.startsWith('slip:')) {
    const slipId = id.slice('slip:'.length);
    if (!(await prisma.payment_slips.findUnique({ where: { slip_id: slipId }, select: { slip_id: true } }))) {
      return { ok: false, status: 404, message: 'ไม่พบคำขอนี้' };
    }
    // รวม JSON ใน SQL คำสั่งเดียว กันการเขียนทับกันเมื่อติ๊กหลายรายการพร้อมกัน
    if (printed) {
      await prisma.$executeRawUnsafe(
        `INSERT INTO system_settings (key, value, description, updated_at)
         VALUES ($1, jsonb_build_object($2::text, $3::jsonb)::text, 'Printed receipt requests', NOW())
         ON CONFLICT (key) DO UPDATE
           SET value = (COALESCE(NULLIF(system_settings.value, ''), '{}')::jsonb || jsonb_build_object($2::text, $3::jsonb))::text,
               updated_at = NOW()`,
        PRINTED_SLIPS_KEY,
        slipId,
        JSON.stringify({ at: new Date().toISOString(), by: admin } satisfies PrintedMark)
      );
    } else {
      await prisma.$executeRawUnsafe(
        `UPDATE system_settings SET value = (COALESCE(NULLIF(value, ''), '{}')::jsonb - $2::text)::text, updated_at = NOW() WHERE key = $1`,
        PRINTED_SLIPS_KEY,
        slipId
      );
    }
    const request = (await listAllReceiptRequests()).find((r) => r.id === id);
    if (!request) return { ok: false, status: 404, message: 'ไม่พบคำขอนี้' };
    return { ok: true, request };
  }

  return { ok: false, status: 400, message: 'รหัสคำขอไม่ถูกต้อง' };
}

/** หมวดของคำขอใบเสร็จค่าสมัครสมาชิกในตัวกรองหน้าแอดมิน (ใช้แทนรหัสการประชุม) */
const MEMBERSHIP_RECEIPT_KEY = 'membership';
const MEMBERSHIP_RECEIPT_LABEL = 'ค่าสมัครสมาชิก';

/** คำขอใบเสร็จทุกช่องทาง ยังไม่พิมพ์ก่อน แล้วใหม่สุดก่อน (ไม่รวมคำขอที่บริษัทยกเลิก และบิลที่ถูกปฏิเสธหรือยกเลิก) */
export async function listAllReceiptRequests(): Promise<AdminReceiptRequest[]> {
  const [companyRows, slips, meetings, printedSlips] = await Promise.all([
    prisma.sponsor_receipt_requests.findMany({
      where: { status: { not: 'cancelled' } },
      orderBy: { created_at: 'desc' },
      include: { sponsor: { select: { name: true, contact_email: true } } },
    }),
    getPaymentSlipSnapshot(),
    prisma.meetings.findMany({ select: { meeting_id: true, meeting_name: true } }),
    getPrintedSlips(),
  ]);
  const meetingName = new Map(meetings.map((m) => [m.meeting_id, m.meeting_name]));

  // คำขอที่แจ้งมาพร้อมการลงทะเบียน (ไม่นับรายการเพิ่มเติมที่รวมเข้าบิลเดิมแล้ว)
  const registrantSlips = slips.flatMap((s) => {
    if (s.status === ADD_ON_MERGED_STATUS || s.status === 'rejected' || s.status === 'cancelled') return [];
    const payload = parseSlipPayload(s.selected_activities);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
    const request = sanitizeReceiptRequest(payload.receiptRequest ?? payload.groupPayload?.receiptRequest);
    return request ? [{ slip: s, payload, request }] : [];
  });

  const memberNos = [...new Set(registrantSlips.map((r) => r.slip.member_no).filter((v): v is string => Boolean(v)))];
  const members = memberNos.length
    ? await prisma.member.findMany({
        where: { member_no: { in: memberNos } },
        select: { member_no: true, fullNameTh: true, fullNameEn: true, email: true, address: true, workplace: true, mobile: true },
      })
    : [];
  const memberByNo = new Map(members.map((m) => [m.member_no, m]));

  const registrant: AdminReceiptRequest[] = registrantSlips.map(({ slip: s, payload, request }) => {
    const group = isGroupConferenceSlip({ ticket_code: s.ticket_code, payload }) || isGroupMembershipSlip({ ticket_code: s.ticket_code, payload });
    const member = s.member_no ? memberByNo.get(s.member_no) : undefined;
    const requesterName = (group && payload.companyName) || member?.fullNameTh || s.guest_name || s.guest_workplace || '-';
    const other = request.issueTo === 'other';
    const tax = receiptNeedsTaxDetails(request, group);
    const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
    const mark = printedSlips[s.slip_id];
    // บิลสมัครสมาชิกไม่ได้ผูกกับการประชุม (meeting_id เป็นแค่ค่าอ้างอิง) จึงแยกเป็นหมวดสมัครสมาชิก
    const membership = isMembershipSlip({ ticket_code: s.ticket_code, payload });
    const name = membership ? MEMBERSHIP_RECEIPT_LABEL : meetingName.get(s.meeting_id) || s.meeting_id;
    const applicant = membership && !group && payload.memberPayload && typeof payload.memberPayload === 'object' ? payload.memberPayload : null;
    return {
      id: `slip:${s.slip_id}`,
      channel: group ? 'group' : 'individual',
      requesterName,
      requesterEmail: s.guest_email || member?.email || null,
      meetingIds: [membership ? MEMBERSHIP_RECEIPT_KEY : s.meeting_id],
      meetingNames: [name],
      items: [{ label: name, ref: s.ticket_code || s.slip_id, amount: s.amount }],
      totalAmount: s.amount,
      payerKind: tax ? 'tax' : 'self',
      issueTo: request.issueTo,
      // ในนามบริษัท/ในนามอื่น: ใช้ค่าที่กรอกในคำขอ (รายการเก่าที่ยังไม่มีค่า ใช้ข้อมูลบริษัทในบิล)
      // ในนามตนเอง: ชื่อและสถานที่ทำงานจากข้อมูลผู้ลงทะเบียน
      payerName: tax ? text(request.name) || requesterName : text(payload.nameTh) || text(applicant?.full_name_th) || requesterName,
      payerNameEn: tax ? null : text(payload.nameEn) || text(applicant?.full_name_en) || member?.fullNameEn || null,
      payerWorkplace: tax ? null : text(payload.workplace) || s.guest_workplace || member?.workplace || null,
      branchName: null,
      payerAddress: tax ? text(request.address) || (group ? text(payload.taxInvoiceAddress) || text(payload.companyAddress) : null) : null,
      payerTaxId: tax ? text(request.taxId) || (group ? text(payload.taxId) : null) : null,
      payerPhone: text(request.phone) || s.guest_phone || member?.mobile || null,
      note: other ? 'ขอใบเสร็จในนามอื่น' : null,
      paymentNote: s.status === 'approved' ? null : 'บิลรอตรวจการชำระเงิน',
      warnings: [],
      printed: Boolean(mark),
      printedBy: mark?.by || null,
      printedAt: mark?.at || null,
      createdAt: s.created_at,
    };
  });

  const company = companyRows.map((r) => ({ request: toAdminCompanyRequest(serializeSponsorReceiptRequest(r)), sponsorId: r.sponsor_id, items: itemsOf(r.items) }));
  // คำขอของบริษัท: เทียบกับบิลปัจจุบัน (ยอดและสถานะต้องยังตรงกับตอนขอ) ด้วยตัวตรวจกลาง
  const sponsorIds = [...new Set(company.filter((c) => !c.request.printed).map((c) => c.sponsorId))];
  if (sponsorIds.length > 0) {
    const { checkSponsorBillConsistency } = await import('@/lib/services/sponsorBillConsistencyService');
    const issues = await checkSponsorBillConsistency({ sponsorIds });
    const byBill = new Map<string, string[]>();
    for (const i of issues) {
      const key = `${i.sponsorId}|${i.billNo}`;
      byBill.set(key, [...(byBill.get(key) || []), `${i.billNo}: ${i.message}`]);
    }
    for (const c of company) {
      if (c.request.printed) continue;
      c.request.warnings = c.items.filter((i) => i.kind === 'bill').flatMap((i) => byBill.get(`${c.sponsorId}|${i.ref}`) || []);
    }
  }

  const all = [...company.map((c) => c.request), ...registrant];
  return all.sort((a, b) => Number(a.printed) - Number(b.printed) || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}
