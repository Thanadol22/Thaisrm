import prisma from '@/lib/prisma';
import { attendeeBackdatedCharges, resolveAttendeeActivities } from '@/lib/services/sponsorCouponService';
import { ADD_ON_MERGED_STATUS, isCarriedOverActivity } from '@/lib/services/registrationAddOnService';
import { getAttendeePricingReason, type AttendeePricingKind } from '@/lib/attendeePricingReason';
import { deriveRegistrationStatus, registrationStatusLabel, type RegistrationStatusKey, type RegistrationStatusKind } from '@/lib/registrationStatus';
import { byCreatedAtDesc, getPaymentSlipSnapshot } from '@/lib/services/paymentSlipSnapshot';
import { normalizeMemberNo } from '@/lib/memberRules';
import { isGroupConferenceTicket, isGroupMembershipTicket } from '@/lib/slipKind';
import { classifyBill, REVENUE_STATUS, revenueBucketOf, revenueRegistrationLabel, type RevenueStatus } from '@/lib/revenueStatus';
import { attendeeFormatOf } from '@/lib/services/attendanceFormatService';

// ประวัติการลงทะเบียนของบริษัท แตกทุกบิลเป็นรายผู้เข้าร่วม
// ใช้ร่วมกันระหว่างหน้าประวัติการลงทะเบียนของบริษัทและการส่งอีเมลประวัติ/แจ้งค้างชำระ

export interface SponsorRegistrationRow {
  key: string;
  billNo: string;
  slipId: string | null;
  billDate: Date;
  billAmount: number;
  billCount: number;
  billStatus: string;
  billStatusLabel: string;
  /** สถานะกลางของบิล (ใช้กำหนดสีป้าย) */
  billRegStatus: RegistrationStatusKey;
  billType: string;
  company: string;
  /** อีเมลผู้ส่งบิล (ใช้จับคู่บิลกับบริษัทเหมือนหน้าพอร์ทัลบริษัท) */
  guestEmail: string;
  /** มีเฉพาะรายการที่ลงผ่านโควต้าบริษัท */
  sponsorId: string | null;
  /** บิลชำระภายหลังที่ยังไม่ได้แนบสลิป */
  isOutstanding: boolean;
  couponCode: string | null;
  meetingId: string;
  meetingName: string;
  seq: number;
  memberNo: string;
  name: string;
  /** ชื่อภาษาอังกฤษ (ว่างเมื่อไม่ได้กรอก) */
  nameEn: string;
  email: string;
  phone: string;
  programs: string;
  /** หลักสูตรรายตัวพร้อมราคาเต็ม (ไม่มีราคาเมื่อรวมแล้วไม่ตรงกับยอดก่อนหักส่วนลด) */
  programItems: { name: string; price?: number }[];
  format: string;
  isAddOn: boolean;
  isFellow: boolean;
  discount: number;
  /** ยอดก่อนหักส่วนลด */
  originalPrice: number;
  netPrice: number;
  attendanceStatus: string | null;
  ticketCode?: string | null;
  /** เหตุผลของราคา เช่น สมาชิกสถานะไม่ปกติ คิดราคาบุคคลทั่วไป (ไม่มีสำหรับการสมัครสมาชิก) */
  pricingKind?: AttendeePricingKind | null;
  pricingReason?: string | null;
}

/** คีย์สถานะบิลของหน้าบริษัท (rejected | free | paid | review | awaiting | pending) จากสถานะการเงินกลาง */
const SPONSOR_BILL_KEY: Record<RevenueStatus, string> = {
  received: 'paid',
  free: 'free',
  awaiting_payment: 'awaiting',
  pay_later_pending: 'pending',
  slip_review: 'review',
  pending: 'pending',
  rejected: 'rejected',
  cancelled: 'rejected',
  merged: 'pending',
  ledger: 'pending',
};

/** สถานะการชำระเงินของบิล ใช้เกณฑ์กลางใน lib/revenueStatus.ts (ชื่อสถานะจาก lib/registrationStatus.ts)
 * outstanding: บิลชำระภายหลังที่ยังไม่แนบสลิป (ตรงกับรายการที่พอร์ทัลบริษัทขอให้แนบสลิป) */
function billStatus(s: any, kind: RegistrationStatusKind = 'registration'): { key: string; label: string; reg: RegistrationStatusKey; outstanding: boolean } {
  const money = classifyBill(s);
  return {
    key: SPONSOR_BILL_KEY[money],
    label: revenueRegistrationLabel(money, kind),
    reg: REVENUE_STATUS[money].reg || 'pending',
    outstanding: revenueBucketOf(money) === 'outstanding',
  };
}

function parsePayload(raw: unknown): any {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return raw && typeof raw === 'object' ? raw : null;
}

/** รายชื่อในบิลกลุ่ม: บิลสมัครสมาชิกใช้ applicants บิลประชุมใช้ attendees
 * (บางบิลมีทั้งสองคีย์โดยคีย์หนึ่งเป็นรายการว่าง จึงเลือกคีย์ที่มีรายชื่อ) */
export function groupPeople(payload: any): any[] {
  const attendees = Array.isArray(payload?.attendees) ? payload.attendees : [];
  const applicants = Array.isArray(payload?.applicants) ? payload.applicants : [];
  if (payload?.type === 'membership_group_registration') return applicants.length > 0 ? applicants : attendees;
  return attendees.length > 0 ? attendees : applicants;
}

const cleanNo = normalizeMemberNo;

/** รายละเอียดผู้ลงทะเบียน 1 คนในบิลกลุ่ม: หลักสูตร ราคา ส่วนลด และเหตุผลของราคา
 * ใช้ร่วมกันระหว่างประวัติการลงทะเบียนของบริษัทและสมุดรายได้ ราคาที่บริษัทเห็นจึงตรงกับฝั่งแอดมิน */
export function describeGroupPerson(
  att: any,
  opts: {
    meetingActs: any[];
    isMembership: boolean;
    couponCode: string | null;
    /** ยอดบิล จำนวนคน และลำดับคนในบิล ใช้แบ่งค่าสมัครสมาชิกกลุ่มที่ไม่ได้เก็บราคารายคน */
    bill?: { amount: number; count: number; index: number };
  }
) {
  const { meetingActs, isMembership, couponCode, bill } = opts;
  const memberNo: string = att.memberNo || att.member_no || '';
  const email = String(att.email || att.attendee_email || '').trim().toLowerCase();
  const programItems: { name: string; price?: number }[] = isMembership
    ? []
    : [
        // การประชุมหลักที่ติดมาจากสิทธิ์เดิมไม่ใช่สิ่งที่บริษัทนี้ลงให้
        ...resolveAttendeeActivities(att, meetingActs).filter((a: any) => !isCarriedOverActivity(a)).map((a: any) => {
          const listPrice = Number(a?.price);
          return { name: String(a?.name || ''), price: Number.isFinite(listPrice) ? listPrice : undefined };
        }),
        ...attendeeBackdatedCharges(att).map((c) => ({ name: c.label, price: c.amount })),
      ].filter((x) => x.name);
  const discount = Number(att.discountTotal ?? att.discountAmount ?? 0) || 0;
  const hasOwnPrice = att.price != null || att.netPrice != null;
  // สมัครสมาชิกแบบกลุ่มเก็บยอดไว้ที่บิลอย่างเดียว ค่าสมัครทุกคนเท่ากัน จึงแบ่งยอดบิลเท่ากัน (เศษไว้ที่คนแรก) ให้ยอดรายคนรวมเท่ายอดบิล
  const netPrice = isMembership && !hasOwnPrice && bill && bill.count > 0
    ? Math.floor(bill.amount / bill.count) + (bill.index === 0 ? bill.amount - Math.floor(bill.amount / bill.count) * bill.count : 0)
    : Number(att.price ?? att.netPrice ?? 0) || 0;
  const originalPrice = Number(att.originalTotal ?? att.subtotal) || netPrice + discount;
  // ราคาแยกหลักสูตรต้องรวมได้เท่ายอดก่อนหักส่วนลด ไม่เช่นนั้นไม่แสดงราคาแยก (ข้อมูลเก่าที่คำนวณต่างกัน)
  const sumPrograms = programItems.reduce((sum, x) => sum + (x.price ?? NaN), 0);
  if (sumPrograms !== originalPrice) programItems.forEach((x) => delete x.price);
  const format = isMembership ? '' : attendeeFormatOf(att) === 'online' ? 'ออนไลน์' : 'ออนไซต์';
  const pricing = isMembership ? null : getAttendeePricingReason(att, { discount, couponCode, audience: 'sponsor' });
  return {
    memberNo,
    email,
    name: String(att.nameTh || att.fullNameTh || att.full_name_th || att.fullName || att.nameEn || att.fullNameEn || att.full_name_en || '-'),
    nameEn: String(att.nameEn || att.fullNameEn || att.full_name_en || '').trim(),
    phone: String(att.phone || att.mobile || ''),
    programItems,
    programs: programItems.map((x) => x.name),
    format,
    discount,
    originalPrice,
    netPrice,
    couponCode,
    pricing,
  };
}

export async function getSponsorRegistrationRows(): Promise<SponsorRegistrationRow[]> {
  const [snapshot, meetingRows, groupMembers, attendances] = await Promise.all([
    getPaymentSlipSnapshot(),
    prisma.meetings.findMany({ select: { meeting_id: true, meeting_name: true, activities: true } }),
    prisma.sponsor_group_members.findMany({
      include: {
        sponsor: { select: { name: true } },
        meeting: { select: { meeting_name: true } },
      },
      orderBy: { created_at: 'desc' },
    }),
    prisma.meeting_attendances.findMany({
      where: { OR: [{ sponsor_id: { not: null } }, { sponsor_company_name: { not: null } }] },
      select: { meeting_id: true, member_no: true, attendee_email: true, attendance_status: true },
    }),
  ]);

  // บิลของบริษัท/กลุ่ม (ไม่รวมรายการที่รวมเข้ารายการเดิมหรือยกเลิกแล้ว)
  const meetingById = new Map(meetingRows.map(({ meeting_id, ...m }) => [meeting_id, m]));
  const slips = snapshot
    .filter(
      (s) =>
        s.status !== ADD_ON_MERGED_STATUS &&
        s.status !== 'cancelled' &&
        (isGroupConferenceTicket(s.ticket_code) ||
          isGroupMembershipTicket(s.ticket_code) ||
          s.slip_id.startsWith('SLIP-GRP') ||
          s.slip_id.startsWith('SLIP-SPON') ||
          s.guest_workplace !== null)
    )
    .sort(byCreatedAtDesc)
    .map((s) => ({ ...s, meetings: meetingById.get(s.meeting_id) ?? null }));

  // สถานะเข้างานของแต่ละคน
  const attendanceByKey = new Map<string, string>();
  for (const a of attendances) {
    if (a.member_no) attendanceByKey.set(`${a.meeting_id}|m:${cleanNo(a.member_no)}`, a.attendance_status);
    if (a.attendee_email) attendanceByKey.set(`${a.meeting_id}|e:${a.attendee_email.trim().toLowerCase()}`, a.attendance_status);
  }
  const attendanceOf = (meetingId: string, memberNo: unknown, email: unknown) => {
    const no = cleanNo(memberNo);
    const mail = String(email ?? '').trim().toLowerCase();
    return (no && attendanceByKey.get(`${meetingId}|m:${no}`)) || (mail && attendanceByKey.get(`${meetingId}|e:${mail}`)) || null;
  };

  const rows: SponsorRegistrationRow[] = [];
  const coveredTickets = new Set<string>();
  const coveredPeople = new Set<string>();

  for (const s of slips) {
    const payload = parsePayload(s.selected_activities);
    // บันทึกแยกสำหรับผู้ดูแลระบบ (เช่น รายการ fellow ที่รวมอยู่ในบิลเดิมแล้ว) ไม่ใช่บิลจริงของบริษัท
    if (!payload || payload.adminOnly) continue;
    const people: any[] = groupPeople(payload);
    const isMembership =
      payload.type === 'membership_group_registration' ||
      (Array.isArray(payload.applicants) && payload.applicants.length > 0 && !(Array.isArray(payload.attendees) && payload.attendees.length > 0));
    if (!payload.isGroup && payload.type !== 'conference_group_registration' && !isMembership) continue;
    if (people.length === 0) continue;

    if (s.ticket_code) coveredTickets.add(s.ticket_code);
    const status = billStatus(s, isMembership ? 'membership' : 'registration');
    const company = payload.companyName || s.guest_workplace || '-';
    const meetingActs = Array.isArray(s.meetings?.activities) ? (s.meetings!.activities as any[]) : [];

    people.forEach((att: any, idx: number) => {
      if (!att || typeof att !== 'object') return;
      const person = describeGroupPerson(att, {
        meetingActs,
        isMembership,
        couponCode: payload.couponCode || payload.couponData?.code || null,
        bill: { amount: Number(s.amount) || 0, count: people.length, index: idx },
      });
      const { memberNo, email, programItems, programs, format, discount, originalPrice, netPrice, couponCode, pricing } = person;
      const no = cleanNo(memberNo);
      if (no) coveredPeople.add(`${s.meeting_id}|m:${no}`);
      if (email) coveredPeople.add(`${s.meeting_id}|e:${email}`);

      rows.push({
        key: `${s.slip_id}_${idx}`,
        billNo: s.ticket_code || s.slip_id,
        slipId: s.slip_id,
        billDate: s.created_at,
        billAmount: Number(s.amount) || 0,
        billCount: people.length,
        billStatus: status.key,
        billStatusLabel: status.label,
        billRegStatus: status.reg,
        billType: isMembership ? 'สมัครสมาชิก' : 'ลงทะเบียนประชุม',
        company,
        guestEmail: (s.guest_email || '').trim().toLowerCase(),
        sponsorId: null,
        isOutstanding: status.outstanding,
        couponCode,
        meetingId: s.meeting_id,
        meetingName: s.meetings?.meeting_name || s.meeting_id,
        seq: idx + 1,
        memberNo: memberNo || '',
        name: person.name,
        nameEn: person.nameEn,
        email,
        phone: person.phone,
        programs: programs.join(', '),
        programItems,
        format,
        isAddOn: Boolean(att.isAddOn),
        isFellow: !isMembership && Boolean(payload.isFellow || payload.priceTier === 'fellow' || att.priceTier === 'fellow'),
        discount,
        originalPrice,
        netPrice,
        // สถานะของผู้ลงทะเบียน: ยังไม่อนุมัติ = รอตรวจสอบ แม้การเข้าร่วมจะบันทึกไว้แล้ว
        attendanceStatus: isMembership
          ? null
          : deriveRegistrationStatus({ slipStatus: s.status, attendanceStatus: attendanceOf(s.meeting_id, memberNo, email) }),
        pricingKind: pricing?.kind ?? null,
        pricingReason: pricing?.reason ?? null,
      });
    });
  }

  // รายการที่ลงผ่านโควต้าบริษัทโดยไม่มีบิล
  const quotaBills = new Map<string, typeof groupMembers>();
  for (const gm of groupMembers) {
    if (gm.ticket_code && coveredTickets.has(gm.ticket_code)) continue;
    const no = cleanNo(gm.member_no);
    const mail = (gm.attendee_email || '').trim().toLowerCase();
    if ((no && coveredPeople.has(`${gm.meeting_id}|m:${no}`)) || (mail && coveredPeople.has(`${gm.meeting_id}|e:${mail}`))) continue;
    const day = new Date(gm.created_at).toISOString().slice(0, 10);
    const groupKey = `${gm.sponsor_id}|${gm.meeting_id}|${day}`;
    const list = quotaBills.get(groupKey) || [];
    list.push(gm);
    quotaBills.set(groupKey, list);
  }
  for (const [groupKey, list] of quotaBills) {
    list.forEach((gm, idx) => {
      rows.push({
        key: `sgm_${gm.id.toString()}`,
        billNo: `โควต้า-${groupKey.split('|')[2].replace(/-/g, '')}`,
        slipId: null,
        billDate: list[0].created_at,
        billAmount: 0,
        billCount: list.length,
        billStatus: 'quota',
        billStatusLabel: registrationStatusLabel('registered'),
        billRegStatus: 'registered',
        billType: 'ลงทะเบียนประชุม',
        company: gm.sponsor?.name || '-',
        guestEmail: (gm.submitted_by_email || '').trim().toLowerCase(),
        sponsorId: gm.sponsor_id,
        isOutstanding: false,
        couponCode: gm.coupon_code,
        meetingId: gm.meeting_id,
        meetingName: gm.meeting?.meeting_name || gm.meeting_id,
        seq: idx + 1,
        memberNo: gm.member_no || '',
        name: gm.attendee_name || '-',
        // รายการโควต้าไม่มีชื่ออังกฤษ หน้าบัญชีบริษัทเติมจากทะเบียนสมาชิกเมื่อมีเลขสมาชิก
        nameEn: '',
        email: (gm.attendee_email || '').toLowerCase(),
        phone: gm.attendee_phone || '',
        programs: '',
        programItems: [],
        format: 'ออนไซต์',
        isAddOn: false,
        isFellow: false,
        discount: gm.discount_amount || 0,
        originalPrice: (gm.net_price || 0) + (gm.discount_amount || 0),
        netPrice: gm.net_price || 0,
        attendanceStatus: deriveRegistrationStatus({ attendanceStatus: attendanceOf(gm.meeting_id, gm.member_no, gm.attendee_email) }),
        // ใช้เลขบัตรของแต่ละคนเป็นข้อมูลประกอบ
        ticketCode: gm.ticket_code,
      });
    });
  }

  rows.sort((a, b) => {
    const t = new Date(b.billDate).getTime() - new Date(a.billDate).getTime();
    if (t !== 0) return t;
    if (a.billNo !== b.billNo) return a.billNo < b.billNo ? -1 : 1;
    return a.seq - b.seq;
  });

  return rows;
}

/** รายการที่เป็นของบริษัทนี้ (จับคู่ด้วยโควต้า ชื่อบริษัท หรืออีเมลผู้ติดต่อ เหมือนหน้าพอร์ทัลบริษัท) */
export function rowsForSponsor(
  rows: SponsorRegistrationRow[],
  sponsor: { id: string; name: string; contact_email: string }
): SponsorRegistrationRow[] {
  const name = sponsor.name.trim().toLowerCase();
  const email = (sponsor.contact_email || '').trim().toLowerCase();
  return rows.filter((r) => {
    if (r.sponsorId) return r.sponsorId === sponsor.id;
    return r.company.trim().toLowerCase() === name || (!!email && r.guestEmail === email);
  });
}

/** รายชื่อผู้ที่บริษัทนี้ส่งลงทะเบียนประชุม (ไม่นับบิลที่ถูกปฏิเสธ/บิลสมัครสมาชิก และนับคนซ้ำในงานประชุมเดียวกันครั้งเดียว)
 * ใช้แทนการนับจาก sponsor_group_members ซึ่งไม่มีรายการที่ลงผ่านแบบฟอร์มลงทะเบียนกลุ่ม */
export function sponsorMemberHistory(
  rows: SponsorRegistrationRow[],
  sponsor: { id: string; name: string; contact_email: string }
): SponsorRegistrationRow[] {
  const seen = new Set<string>();
  return rowsForSponsor(rows, sponsor).filter((r) => {
    if (r.billStatus === 'rejected' || r.billType === 'สมัครสมาชิก') return false;
    const person = cleanNo(r.memberNo) ? `m:${cleanNo(r.memberNo)}` : r.email ? `e:${r.email}` : `k:${r.key}`;
    const key = `${r.meetingId}|${person}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export interface SponsorBillSummary {
  billNo: string;
  billDate: Date;
  billType: string;
  billStatus: string;
  billStatusLabel: string;
  billAmount: number;
  isOutstanding: boolean;
  couponCode: string | null;
  meetingId: string;
  meetingName: string;
  attendees: SponsorRegistrationRow[];
}

/** รวมรายการรายคนกลับเป็นบิล (คงลำดับเดิม) */
export function groupRowsByBill(rows: SponsorRegistrationRow[]): SponsorBillSummary[] {
  const bills = new Map<string, SponsorBillSummary>();
  for (const r of rows) {
    let bill = bills.get(r.billNo);
    if (!bill) {
      bill = {
        billNo: r.billNo,
        billDate: r.billDate,
        billType: r.billType,
        billStatus: r.billStatus,
        billStatusLabel: r.billStatusLabel,
        billAmount: r.billAmount,
        isOutstanding: r.isOutstanding,
        couponCode: r.couponCode,
        meetingId: r.meetingId,
        meetingName: r.meetingName,
        attendees: [],
      };
      bills.set(r.billNo, bill);
    }
    bill.attendees.push(r);
  }
  return [...bills.values()];
}
