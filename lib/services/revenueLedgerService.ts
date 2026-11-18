import prisma from '@/lib/prisma';
import { getPaymentSlipSnapshot } from '@/lib/services/paymentSlipSnapshot';
import { aggregateMeetingSlips, buildGroupAddOnIndex, type ProgramRevenueKind } from '@/lib/services/programRevenueService';
import { companyOfSlip, createSponsorMatcher } from '@/lib/services/companyRevenueService';
import { describeGroupPerson, groupPeople } from '@/lib/services/sponsorRegistrationService';
import { isCarriedOverActivity, parseSlipPayload, slipActivityList } from '@/lib/services/registrationAddOnService';
import { getAttendeePricingReason } from '@/lib/attendeePricingReason';
import { slipTransferText, slipTransferView } from '@/lib/slipTransfer';
import {
  classifyBill,
  REVENUE_CATEGORY,
  REVENUE_PRICE_KIND,
  revenueBucketOf,
  revenueCategoryOf,
  revenueRegistrationLabel,
  type RevenueBucket,
  type RevenueCategory,
  type RevenuePriceKind,
  type RevenueStatus,
} from '@/lib/revenueStatus';

/**
 * สมุดรายได้กลาง: บิลทุกใบของทุกช่องทาง (รายบุคคล กลุ่มบริษัท สมัครสมาชิก ค่าเปลี่ยนรูปแบบ) ในรูปแบบเดียวกัน
 * พร้อมสถานะการเงิน ประเภทรายได้ บริษัท การแจกยอดลงหลักสูตร และเหตุผลของราคารายคน
 * ทุกหน้า (สมุดรายได้ รายงานรายได้ ยอดรวมรายบริษัท พอร์ทัลบริษัท) ใช้เกณฑ์ชุดเดียวกันจาก lib/revenueStatus.ts
 *
 * ไม่รวม: รายการเพิ่มเติมที่รวมยอดเข้ารายการเดิมแล้ว และบันทึกแยกของผู้ดูแลระบบ (ยอดอยู่ในบิลอื่น ไม่นับซ้ำ)
 */

export interface RevenueLedgerPerson {
  name: string;
  memberNo: string;
  programs: string;
  originalPrice: number;
  discount: number;
  netPrice: number;
  priceKind: RevenuePriceKind;
  priceLabel: string;
  /** ประโยคอธิบายเหตุผลของราคา */
  priceReason: string;
}

export interface RevenueLedgerLine {
  name: string;
  kind: ProgramRevenueKind;
  people: number;
  amount: number;
}

export interface RevenueLedgerEntry {
  slipId: string;
  ticketCode: string | null;
  meetingId: string;
  meetingName: string;
  createdAt: string;
  reviewedAt: string | null;
  transferDate: string | null;
  /** วันเวลาโอนแบบ ISO (null = ไม่มีหรืออ่านไม่ได้) */
  transferAt: string | null;
  category: RevenueCategory;
  categoryLabel: string;
  channel: 'individual' | 'company';
  status: RevenueStatus;
  /** ชื่อสถานะแบบเดียวกับที่บริษัทและผู้ลงทะเบียนเห็น */
  statusLabel: string;
  bucket: RevenueBucket;
  amount: number;
  payerName: string;
  payerEmail: string;
  companyId: string | null;
  companyName: string | null;
  couponCode: string | null;
  people: number;
  lines: RevenueLedgerLine[];
  persons: RevenueLedgerPerson[];
  /** เหตุผลที่ไม่อนุมัติ หรือเหตุผลการยกเลิก */
  note: string | null;
  cancelledFromStatus: string | null;
}

const num = (v: unknown) => Number(v) || 0;
const text = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** เหตุผลราคาของผู้ลงทะเบียนประชุม (สมาชิก/บุคคลทั่วไป/สถานะไม่ปกติ/คูปอง + fellow/ฟอร์มเฉพาะ) */
function registrationPriceReason(att: any, payload: any, discount: number, couponCode: string | null) {
  const base = getAttendeePricingReason(att, { discount, couponCode, audience: 'admin' });
  const fellow = Boolean(payload?.isFellow || payload?.priceTier === 'fellow' || att?.isFellow || att?.priceTier === 'fellow');
  const special = payload?.priceTier === 'special' || att?.priceTier === 'special';
  if (base.kind !== 'expired' && (fellow || special)) {
    const kind: RevenuePriceKind = fellow ? 'fellow' : 'special';
    return { priceKind: kind, priceLabel: REVENUE_PRICE_KIND[kind], priceReason: `${REVENUE_PRICE_KIND[kind]} · ${base.reason}` };
  }
  // ส่วนลดที่ไม่ได้มาจากคูปอง (เช่น แอดมินปรับราคา) แสดงยอดไว้ในเหตุผลด้วย
  const extra = base.kind !== 'coupon' && discount > 0 ? ` · ส่วนลด ฿${discount.toLocaleString('th-TH')}` : '';
  return { priceKind: base.kind as RevenuePriceKind, priceLabel: REVENUE_PRICE_KIND[base.kind as RevenuePriceKind], priceReason: base.reason + extra };
}

function fixedPriceReason(kind: RevenuePriceKind, reason?: string) {
  return { priceKind: kind, priceLabel: REVENUE_PRICE_KIND[kind], priceReason: reason || REVENUE_PRICE_KIND[kind] };
}

export async function getRevenueLedger(): Promise<RevenueLedgerEntry[]> {
  const [snapshot, meetings, sponsors] = await Promise.all([
    getPaymentSlipSnapshot(),
    prisma.meetings.findMany({ select: { meeting_id: true, meeting_name: true, activities: true, pricing_tiers: true, base_price: true } }),
    prisma.sponsors.findMany({ select: { id: true, name: true, tier: true, contact_email: true } }),
  ]);
  const meetingById = new Map(meetings.map((m) => [m.meeting_id, m]));
  const matchSponsor = createSponsorMatcher(sponsors);
  const addOnIndex = buildGroupAddOnIndex(snapshot);
  // ชื่อผู้ชำระของบิลเดิม (บิลค่าเปลี่ยนรูปแบบไม่ได้บันทึกชื่อไว้ในตัวเอง)
  const nameBySlip = new Map(snapshot.map((x) => [x.slip_id, text(x.guest_name)]));

  const entries: RevenueLedgerEntry[] = [];
  for (const s of snapshot) {
    const payload = parseSlipPayload(s.selected_activities);
    const obj = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null;
    const status = classifyBill({ ...s, adminOnly: Boolean(obj?.adminOnly) });
    if (revenueBucketOf(status) === 'hidden') continue;
    const m = meetingById.get(s.meeting_id);
    const meetingActs = Array.isArray(m?.activities) ? (m!.activities as any[]) : [];
    const category = revenueCategoryOf({ ticket_code: s.ticket_code, payload });
    const isCompany = REVENUE_CATEGORY[category].channel === 'company';
    const isMembership = REVENUE_CATEGORY[category].group === 'membership';
    const amount = num(s.amount);
    const couponCode: string | null = obj?.couponCode || obj?.couponData?.code || null;

    // บริษัท: เฉพาะบิลในนามบริษัท (เกณฑ์เดียวกับยอดรวมรายบริษัทและพอร์ทัลบริษัท)
    const companyName = isCompany ? companyOfSlip(s) || text(obj?.companyName || s.guest_workplace) || null : null;
    const sponsor = companyName ? matchSponsor(companyName, s.guest_email) : undefined;

    // รายคนพร้อมเหตุผลของราคา
    let persons: RevenueLedgerPerson[] = [];
    if (isCompany) {
      const people = groupPeople(obj).filter((att: any) => att && typeof att === 'object');
      persons = people
        .map((att: any, index: number) => {
          const p = describeGroupPerson(att, { meetingActs, isMembership, couponCode, bill: { amount, count: people.length, index } });
          const reason = isMembership
            ? fixedPriceReason(att?.renewMemberNo ? 'renewal' : 'membership')
            : p.netPrice === 0 && p.discount === 0
              ? fixedPriceReason('free')
              : registrationPriceReason(att, obj, p.discount, couponCode);
          return {
            name: p.name,
            memberNo: p.memberNo,
            programs: p.programs.join(', '),
            originalPrice: p.originalPrice,
            discount: p.discount,
            netPrice: p.netPrice,
            ...reason,
          };
        });
    } else {
      const att = { ...(Array.isArray(obj?.attendees) ? obj.attendees[0] : null), ...(obj || {}), isMember: s.is_member, memberNo: s.member_no || obj?.memberNo || '' };
      const items = slipActivityList(payload).filter((it: any) => it && typeof it === 'object' && !isCarriedOverActivity(it));
      const listTotal = items.reduce((sum: number, it: any) => sum + num(it?.originalPrice ?? it?.price), 0);
      const discount = num(obj?.discountTotal ?? obj?.discountAmount);
      const reason =
        category === 'membership'
          ? fixedPriceReason(obj?.renewMemberNo ? 'renewal' : 'membership')
          : category === 'format_change'
            ? fixedPriceReason('format_change')
            : amount === 0
              ? fixedPriceReason('free')
              : registrationPriceReason(att, obj, discount, couponCode);
      persons = [
        {
          name: text(s.guest_name || obj?.nameTh || obj?.attendees?.[0]?.nameTh || nameBySlip.get(obj?.originalSlipId)) || '-',
          memberNo: text(s.member_no || obj?.memberNo),
          programs: items.map((it: any) => text(it?.name)).filter(Boolean).join(', '),
          originalPrice: listTotal > 0 ? listTotal : amount + discount,
          discount,
          netPrice: amount,
          ...reason,
        },
      ];
    }

    // แจกยอดของบิลนี้ลงหลักสูตร (ตัวเดียวกับรายงานรายได้ ยอดทุกบรรทัดรวมเท่ายอดบิล)
    const lines: RevenueLedgerLine[] = m
      ? aggregateMeetingSlips(m, [s], addOnIndex)
          .rows.filter((r) => r.approvedRevenue + r.pendingRevenue !== 0 || r.approvedPeople + r.pendingPeople > 0)
          .map((r) => ({ name: r.name, kind: r.kind, people: r.approvedPeople + r.pendingPeople, amount: r.approvedRevenue + r.pendingRevenue }))
      : [];

    entries.push({
      slipId: s.slip_id,
      ticketCode: s.ticket_code,
      meetingId: s.meeting_id,
      meetingName: m?.meeting_name || s.meeting_id,
      createdAt: s.created_at.toISOString(),
      reviewedAt: s.reviewed_at ? s.reviewed_at.toISOString() : null,
      transferDate: slipTransferText(s),
      transferAt: slipTransferView(s).transferAt,
      category,
      categoryLabel: REVENUE_CATEGORY[category].th,
      channel: REVENUE_CATEGORY[category].channel,
      status,
      statusLabel: revenueRegistrationLabel(status, isMembership ? 'membership' : category === 'format_change' ? 'payment' : 'registration'),
      bucket: revenueBucketOf(status),
      amount,
      payerName: text(isCompany ? obj?.groupContact?.name || obj?.groupContact?.nameTh || s.guest_name : persons[0]?.name) || '-',
      payerEmail: text(s.guest_email).toLowerCase(),
      companyId: sponsor?.id || null,
      companyName: sponsor?.name || companyName,
      couponCode,
      people: isCompany ? persons.length : 1,
      lines,
      persons,
      note:
        status === 'rejected'
          ? text(s.rejection_reason) || null
          : status === 'cancelled'
            ? text(obj?.cancelReason) || null
            : null,
      cancelledFromStatus: status === 'cancelled' ? obj?.cancelledFromStatus || 'rejected' : null,
    });
  }

  return entries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
