import prisma from '@/lib/prisma';

/**
 * ยอดชำระขั้นต่ำของการลงทะเบียนเข้าประชุม คำนวณฝั่งเซิร์ฟเวอร์ (ไม่เชื่อราคาจากหน้าเว็บ)
 * สูตรเดียวกับหน้าชำระเงิน (components/views/PaymentFlow.tsx):
 * - ราคาและประเภทกิจกรรมอ่านจาก meetings.activities / pricing_tiers / base_price
 * - สถานะสมาชิกตรวจจากฐานข้อมูล ออนไลน์ได้เฉพาะสมาชิกสถานะปกติ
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

const isMain = (a: any) => a?.type === 'main' || a?.id === 'main';
const formatOf = (a: any) => a?.format || (a?.type === 'workshop' ? 'onsite' : 'both');

async function isActiveMember(rawNo: unknown, cache: Map<string, boolean>): Promise<boolean> {
  const no = String(rawNo || '').trim();
  if (!no) return false;
  if (cache.has(no)) return cache.get(no)!;
  const member = await prisma.member.findFirst({
    where: { OR: [{ member_no: no }, { member_no: no.padStart(4, '0') }, { member_no: no.replace(/^0+/, '') }] },
    select: { membership_status: true },
  });
  const status = String(member?.membership_status || '').toLowerCase().trim();
  const active = Boolean(member) && (status === '' || status === 'active');
  cache.set(no, active);
  return active;
}

/** ราคากิจกรรมเดียวตามสูตรหน้าชำระเงิน */
function activityPrice(act: any, meeting: any, isMem: boolean, attendType: 'onsite' | 'online'): number {
  const tiers = (meeting?.pricing_tiers as any)?.participant;
  const basePrice = meeting?.base_price ?? 0;
  if (isMain(act)) {
    if (attendType === 'online') {
      return isMem
        ? (tiers?.onlineMember ?? basePrice ?? 3500)
        : (tiers?.onlineNonMember ?? tiers?.onsiteNonMember ?? (basePrice ? basePrice + 1000 : 4500));
    }
    return isMem
      ? (tiers?.onsiteMember ?? basePrice ?? 3500)
      : (tiers?.onsiteNonMember ?? (basePrice ? basePrice + 1000 : 4500));
  }
  const memberPrice = typeof act?.memberPrice === 'number' ? act.memberPrice : 0;
  const nonMemberPrice = typeof act?.nonMemberPrice === 'number' ? act.nonMemberPrice : memberPrice;
  return isMem ? memberPrice : nonMemberPrice;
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

/** ยอดขั้นต่ำที่ต้องชำระของผู้ลงทะเบียนทุกคนรวมกัน */
export async function computeMinimumRegistrationTotal(params: {
  meeting: any;
  attendees: PricingAttendee[];
  coupon?: PricingCoupon;
}): Promise<number> {
  const { meeting, attendees } = params;
  const coupon = params.coupon || null;
  const couponType = String(coupon?.discount_type || '').toLowerCase();
  let freeLeft = couponType === 'free' ? Math.max(0, (coupon?.max_uses ?? 0) - (coupon?.used_count ?? 0)) : 0;
  let fixedPool = couponType === 'fixed' ? Math.max(0, Number(coupon?.discount_value) || 0) : 0;
  const memberCache = new Map<string, boolean>();

  let total = 0;
  for (const att of attendees) {
    const isMem = await isActiveMember(att.memberNo, memberCache);
    const acts = resolveMeetingActivities(att.activities, meeting).filter((a) => a.type !== 'unknown');

    const hasOnsiteOnly = acts.some((a) => formatOf(a) === 'onsite');
    const hasOnlineCapableMain = acts.some((a) => isMain(a) && formatOf(a) !== 'onsite');
    const onlineEligible = isMem && (!hasOnsiteOnly || hasOnlineCapableMain);
    const attendType: 'onsite' | 'online' = att.attendanceType === 'online' && onlineEligible ? 'online' : 'onsite';

    const prices = acts.map((a) => ({ main: isMain(a), price: Number(activityPrice(a, meeting, isMem, attendType)) || 0 }));
    const original = prices.reduce((sum, p) => sum + p.price, 0);
    const mainTotal = prices.filter((p) => p.main).reduce((sum, p) => sum + p.price, 0);

    let discount = 0;
    const addOnUsesCoupon = Boolean(att.isAddOn) && isMem && prices.some((p) => p.main);
    if (coupon && isMem && (!att.isAddOn || addOnUsesCoupon)) {
      if (freeLeft > 0) {
        discount = mainTotal;
        freeLeft -= 1;
      } else if (fixedPool > 0) {
        discount = Math.min(original, fixedPool);
        fixedPool -= discount;
      }
    }
    total += Math.max(0, original - discount);
  }
  return total;
}
