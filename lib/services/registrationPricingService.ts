import prisma from '@/lib/prisma';
import { isActiveMembershipStatus, memberNoWhere } from '@/lib/memberRules';
import {
  applyCouponToAttendee,
  createCouponPool,
  effectiveProgramFormat,
  isMainProgram,
  programPrice,
  resolveAttendanceType,
} from '@/lib/registrationRules';

/**
 * ยอดชำระขั้นต่ำของการลงทะเบียนเข้าประชุม คำนวณฝั่งเซิร์ฟเวอร์ (ไม่เชื่อราคาจากหน้าเว็บ)
 * ใช้กฎกลางชุดเดียวกับหน้าชำระเงิน (lib/registrationRules.ts):
 * - ราคาและประเภทกิจกรรมอ่านจาก meetings.activities / pricing_tiers / base_price
 * - สถานะสมาชิกตรวจจากฐานข้อมูล ออนไลน์ได้เฉพาะสมาชิกสถานะปกติ
 * - ราคา fellow ไม่มีในการลงทะเบียนของผู้ลงทะเบียนเอง (แอดมินลงทะเบียนให้เท่านั้น)
 * - คูปอง (เฉพาะแบบกลุ่ม มีแบบฟรีและลดเป็นจำนวนเงิน) ให้ส่วนลดเฉพาะสมาชิกสถานะปกติ ตามลำดับผู้ลงทะเบียน
 * ใช้ตรวจว่ายอดที่ส่งมาไม่ต่ำกว่ายอดที่ถูกต้อง (กันการแก้ยอดเป็น 0 เพื่อให้อนุมัติอัตโนมัติ)
 */

type PricingCoupon = { discount_type: string; discount_value: number; max_uses: number; used_count: number } | null;

export type PricingAttendee = {
  memberNo?: string | null;
  attendanceType?: string | null;
  /** กิจกรรมที่ขอลง (ใช้เฉพาะ id อ้างอิงกับข้อมูลงานประชุม) */
  activities: any[];
  /** ลงเพิ่มจากรายการเดิม (คูปองใช้ได้เฉพาะเมื่อลงการประชุมหลักเพิ่ม) */
  isAddOn?: boolean;
};

async function isActiveMember(rawNo: unknown, cache: Map<string, boolean>): Promise<boolean> {
  const no = String(rawNo || '').trim();
  if (!no) return false;
  if (cache.has(no)) return cache.get(no)!;
  const member = await prisma.member.findFirst({ where: memberNoWhere(no), select: { membership_status: true } });
  const active = Boolean(member) && isActiveMembershipStatus(member?.membership_status);
  cache.set(no, active);
  return active;
}

/** อ้างอิงกิจกรรมที่ขอลงกับข้อมูลงานประชุม (ไม่ใช้ราคา/ประเภทที่ส่งมาจากหน้าเว็บ) */
function resolveMeetingActivities(requested: any[], meeting: any): any[] {
  const meetingActs: any[] = Array.isArray(meeting?.activities) ? meeting.activities : [];
  const list = Array.isArray(requested) && requested.length > 0 ? requested : [{ id: 'main', type: 'main' }];
  return list.map((a) => {
    const found = meetingActs.find((m) => String(m?.id) === String(a?.id));
    if (found) return found;
    // ไม่ระบุกิจกรรม / รหัส main: คิดเป็นการประชุมหลักเสมอ (ระบบส่วนอื่นถือว่าเป็นการประชุมหลัก) / รายการที่ไม่มีในงาน: ไม่มีราคา
    if (String(a?.id) === 'main') return { id: 'main', type: 'main' };
    return { id: a?.id, type: 'unknown' };
  });
}

/** ราคาเต็มและส่วนลดคูปองของผู้ลงทะเบียนแต่ละคน คำนวณฝั่งเซิร์ฟเวอร์ */
export async function computeRegistrationPrices(params: {
  meeting: any;
  attendees: PricingAttendee[];
  coupon?: PricingCoupon;
}): Promise<Array<{ original: number; discount: number; net: number }>> {
  const { meeting, attendees } = params;
  const coupon = params.coupon || null;
  const pool = createCouponPool(coupon?.discount_type, {
    freeSeats: coupon ? (coupon.max_uses ?? 0) - (coupon.used_count ?? 0) : 0,
    fixedValue: coupon?.discount_value,
  });
  const memberCache = new Map<string, boolean>();

  const prices: Array<{ original: number; discount: number; net: number }> = [];
  for (const att of attendees) {
    const isMem = await isActiveMember(att.memberNo, memberCache);
    const acts = resolveMeetingActivities(att.activities, meeting).filter((a) => a.type !== 'unknown');
    const attendType = resolveAttendanceType(att.attendanceType, acts, isMem);

    const items = acts.map((a) => ({
      main: isMainProgram(a),
      price: programPrice(a, meeting, isMem, effectiveProgramFormat(a, attendType)),
    }));
    const original = items.reduce((sum, i) => sum + i.price, 0);
    const { discount } = applyCouponToAttendee(pool, items, { isActiveMember: isMem, isAddOn: att.isAddOn });
    prices.push({ original, discount, net: Math.max(0, original - discount) });
  }
  return prices;
}

/** ยอดขั้นต่ำที่ต้องชำระของผู้ลงทะเบียนทุกคนรวมกัน */
export async function computeMinimumRegistrationTotal(params: {
  meeting: any;
  attendees: PricingAttendee[];
  coupon?: PricingCoupon;
}): Promise<number> {
  const prices = await computeRegistrationPrices(params);
  return prices.reduce((sum, p) => sum + p.net, 0);
}
