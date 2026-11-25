// กันปลอมคำขอลงทะเบียน (B46–B49): กิจกรรมปลอม คูปองไม่ถูกตัดสิทธิ์ คูปองของบริษัทอื่น ชื่อไม่ตรงเลขสมาชิก
// ข้อมูลสมมติทั้งหมด ฐาน Local และอ่าน OTP จาก SMTP sink ไม่ใช้บัญชีแอดมิน
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { latestOtpFor } from '../helpers/mailbox';

const BASE = 'http://localhost:3000';
const run = Date.now().toString(36);
const MEETING = `TSRMTEST-${run}`.slice(0, 30).toUpperCase();
const MAIN = { id: 'act-main', name: 'Main Guard', type: 'main', format: 'both', date: '1 มกราคม 2570' };
const WORKSHOP = { id: 'act-ws', name: 'Workshop Guard', type: 'workshop', format: 'onsite', date: '2 มกราคม 2570', memberPrice: 500, nonMemberPrice: 700, priceTiers: { participant: { onsiteMember: 500, onsiteNonMember: 700 } } };
const MAIN_PRICE = 4000;
let memberSeq = 0;
// IP ของชุดนี้แยกจากเทสต์อื่น เพื่อไม่ให้ติดตัวจำกัดจำนวนคำขอ
const ip = `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

type Member = { no: string; nameTh: string; nameEn: string; email: string };
type Company = { id: string; name: string; email: string; token: string };

async function post(path: string, body: unknown, token?: string) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': ip, 'x-forwarded-for': ip, ...(token ? { 'x-session-token': token } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

async function member(): Promise<Member> {
  memberSeq += 1;
  const no = `T${run.slice(-5)}${memberSeq}`.toUpperCase();
  const m = { no, nameTh: `ทดสอบ การ์ด${run}${memberSeq}`, nameEn: `Tsrmtest Guard${run}${memberSeq}`, email: `tsrmtest.guard.${run}.${memberSeq}@gmail.com` };
  await prisma.member.create({
    data: { member_no: no, fullNameTh: m.nameTh, fullNameEn: m.nameEn, email: m.email, workplace: 'โรงพยาบาลทดสอบ', position: '6 Nurse', job_category: '6 Nurse', membership_status: 'Active' },
  });
  return m;
}

async function company(tag: string, coupon?: { max: number }): Promise<Company & { coupon: string }> {
  const c = { name: `บริษัท ทดสอบการ์ด ${run}${tag} จำกัด`, email: `tsrmtest.guard.${run}.${tag}@example.test` };
  const created = await prisma.sponsors.create({ data: { name: c.name, contact_email: c.email, contact_name: 'ทดสอบ', tier: 'Silver' }, select: { id: true } });
  const code = `TSRMTEST-${run}-${tag}`.toUpperCase();
  if (coupon) {
    await prisma.coupons.create({
      data: { code, company_name: c.name, meeting_id: MEETING, discount_type: 'free', discount_value: 0, applicable_type: 'event', max_uses: coupon.max, remarks: JSON.stringify({ programs: ['การประชุมหลัก'], allPrograms: false }) },
    });
  }
  const since = Date.now();
  expect((await post('/api/sponsors/auth/request-otp', { email: c.email })).status).toBe(200);
  let otp: string | null = null;
  for (let i = 0; i < 40 && !otp; i++) {
    await new Promise((r) => setTimeout(r, 250));
    otp = latestOtpFor(c.email, since);
  }
  const verified = await post('/api/sponsors/auth/verify-otp', { email: c.email, otp, otpCode: otp, code: otp });
  expect(verified.json.success, JSON.stringify(verified.json)).toBe(true);
  return { id: created.id, ...c, coupon: code, token: verified.json.sessionData.sessionToken };
}

const attendee = (m: Member, acts: unknown[] = [MAIN], extra: Record<string, unknown> = {}) => ({
  nameTh: m.nameTh, nameEn: m.nameEn, email: m.email, memberNo: m.no, isMember: true, workplace: 'โรงพยาบาลทดสอบ',
  position: '6 Nurse', positionCode: '6 Nurse', attendanceType: 'onsite', selectedActivities: acts,
  selectedProgramIds: acts.map((a) => (a as { id: string }).id), ...extra,
});
const group = (c: Company | null, attendees: unknown[], extra: Record<string, unknown> = {}) =>
  post(`/api/meetings/${MEETING}/register`, {
    isGroup: true, companyName: c?.name, sponsorId: c?.id, groupContact: { coordinatorEmail: c?.email }, attendees, ...extra,
  }, c?.token);
const guest = (email: string, activities: unknown[], amount: number, extra: Record<string, unknown> = {}) =>
  post(`/api/meetings/${MEETING}/register`, {
    isMember: false, guestName: 'ทดสอบ บุคคลทั่วไป', guestNameEn: 'Tsrmtest Guest', guestEmail: email, guestWorkplace: 'โรงพยาบาลทดสอบ', amount,
    selectedActivities: { activities, nameTh: 'ทดสอบ บุคคลทั่วไป', nameEn: 'Tsrmtest Guest', email, position: '6 Nurse', positionCode: '6 Nurse', attendanceType: 'onsite' }, ...extra,
  });
const couponUsed = async (code: string) => (await prisma.coupons.findUnique({ where: { code } }))!.used_count;

beforeAll(async () => {
  await prisma.meetings.create({
    data: {
      meeting_id: MEETING, meeting_name: 'งานทดสอบการ์ด', meeting_date: new Date('2027-01-01T00:00:00Z'), status: 'upcoming', base_price: MAIN_PRICE,
      activities: [MAIN, WORKSHOP], pricing_tiers: { participant: { onsiteMember: MAIN_PRICE, onlineMember: MAIN_PRICE, onsiteNonMember: 5000 } },
    } as never,
  });
});

afterAll(async () => {
  const like = { startsWith: `tsrmtest.guard.${run}.` };
  await prisma.meeting_daily_checkins.deleteMany({ where: { meeting_id: MEETING } });
  await prisma.meeting_attendances.deleteMany({ where: { meeting_id: MEETING } });
  await prisma.meetings.deleteMany({ where: { meeting_id: MEETING } });
  await prisma.member.deleteMany({ where: { email: like } });
  await prisma.sponsors.deleteMany({ where: { contact_email: like } });
  await prisma.$disconnect();
});

describe('กิจกรรมปลอม (B49)', () => {
  it('รายบุคคล: id ที่ไม่มีในงาน ยอด 0 ถูกปฏิเสธ ไม่มีบิล', async () => {
    const email = `tsrmtest.guard.${run}.fake@gmail.com`;
    const r = await guest(email, [{ ...MAIN, id: 'fake-1' }], 0);
    expect([r.status, r.json.code]).toEqual([400, 'UNKNOWN_ACTIVITY']);
    expect(await prisma.payment_slips.count({ where: { guest_email: email } })).toBe(0);
  });

  it('รายบุคคล: id เวิร์กช็อปแต่ปลอมชื่อและชนิดเป็นการประชุมหลัก เก็บเป็นเวิร์กช็อป', async () => {
    const email = `tsrmtest.guard.${run}.rename@gmail.com`;
    const r = await guest(email, [{ ...MAIN, id: WORKSHOP.id }], 700, { slipUrl: '/uploads/slips/tsrmtest-none.png' });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const slip = await prisma.payment_slips.findFirst({ where: { guest_email: email } });
    expect((slip!.selected_activities as any).activities[0]).toMatchObject({ id: WORKSHOP.id, name: WORKSHOP.name, type: 'workshop' });
  });

  it('รายบุคคล: รายการคนละชุดใน activities กับ selectedActivities ใช้ชุดที่คิดราคาทั้งคู่', async () => {
    const email = `tsrmtest.guard.${run}.two@gmail.com`;
    const r = await post(`/api/meetings/${MEETING}/register`, {
      isMember: false, guestName: 'ทดสอบ บุคคลทั่วไป', guestNameEn: 'Tsrmtest Guest', guestEmail: email, guestWorkplace: 'x', amount: 700, slipUrl: '/uploads/slips/tsrmtest-none.png',
      selectedActivities: { activities: [WORKSHOP], selectedActivities: [MAIN], nameTh: 'ทดสอบ', email, position: '6 Nurse', positionCode: '6 Nurse' },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const slip = await prisma.payment_slips.findFirst({ where: { guest_email: email } });
    expect((slip!.selected_activities as any).selectedActivities.map((a: any) => a.id)).toEqual([WORKSHOP.id]);
  });

  it('รายบุคคลปกติยังลงทะเบียนได้ และยอดต่ำกว่าราคาถูกปฏิเสธ', async () => {
    const email = `tsrmtest.guard.${run}.ok@gmail.com`;
    expect((await guest(email, [MAIN], 4999, { slipUrl: '/uploads/slips/tsrmtest-none.png' })).json.code).toBe('PRICE_MISMATCH');
    expect((await guest(email, [MAIN], 5000, { slipUrl: '/uploads/slips/tsrmtest-none.png' })).status).toBe(200);
  });

  it('กลุ่ม: ช่อง activities ว่างแต่ selectedActivities เป็นหลัก และ id เป็นเวิร์กช็อป คิดราคาตามที่บันทึก', async () => {
    const c = await company('mix');
    const m = await member();
    const r = await group(c, [attendee(m, [MAIN], { activities: [], selectedProgramIds: [WORKSHOP.id] })], { amount: 500, slipUrl: '/uploads/slips/tsrmtest-none.png' });
    expect(r.json.code).toBe('PRICE_MISMATCH');
  });
});

describe('คูปองแบบกลุ่ม (B48)', () => {
  it('ไม่มีโทเค็นบริษัท ใช้คูปองไม่ได้', async () => {
    const c = await company('a', { max: 2 });
    const m = await member();
    const r = await group({ ...c, token: '' }, [attendee(m)], { amount: 0, couponCode: c.coupon });
    expect(r.status).toBe(401);
    expect(await couponUsed(c.coupon)).toBe(0);
  });

  it('ไม่มีคูปองก็ต้องยืนยันตัวตน และชื่อบริษัทใช้ของบริษัทที่ยืนยันแล้ว (B54)', async () => {
    const c = await company('z');
    const m = await member();
    const bill = { amount: MAIN_PRICE, isPayLater: true, slipUrl: 'PAY_LATER' };
    expect((await group({ ...c, token: '' }, [attendee(m)], bill)).status).toBe(401);
    expect((await group({ ...c, id: 'someone-else' }, [attendee(m)], bill)).status).toBe(401);
    const ok = await group(c, [attendee(m)], { ...bill, companyName: 'บริษัท อื่น จำกัด' });
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    const slip = await prisma.payment_slips.findFirst({ where: { slip_id: ok.json.data.slipId } });
    expect((slip!.selected_activities as any).companyName).toBe(c.name);
  });

  it('บริษัทอื่นใช้คูปองไม่ได้', async () => {
    const owner = await company('b', { max: 2 });
    const other = await company('c');
    const r = await group(other, [attendee(await member())], { amount: 0, couponCode: owner.coupon });
    expect([r.status, r.json.code]).toEqual([403, 'COUPON_NOT_OWNED']);
    expect(await couponUsed(owner.coupon)).toBe(0);
  });

  it('ส่งส่วนลดเป็น 0 แต่ยอด 0 คูปองยังถูกตัดสิทธิ์', async () => {
    const c = await company('d', { max: 1 });
    const m = await member();
    const r = await group(c, [attendee(m)], { amount: 0, originalAmount: MAIN_PRICE, couponCode: c.coupon });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(await couponUsed(c.coupon)).toBe(1);
    const again = await group(c, [attendee(await member())], { amount: 0, couponCode: c.coupon });
    expect(again.status).toBe(400);
  });

  it('ใช้คูปองตามปกติ 2 คน 1 สิทธิ์: คนแรกฟรี คนที่สองจ่ายเต็ม ตัดสิทธิ์ 1', async () => {
    const c = await company('e', { max: 1 });
    const r = await group(c, [attendee(await member(), [MAIN], { discountTotal: MAIN_PRICE, netPrice: 0, price: 0 }), attendee(await member(), [MAIN], { discountTotal: 0, netPrice: MAIN_PRICE, price: MAIN_PRICE })], {
      amount: MAIN_PRICE, originalAmount: 2 * MAIN_PRICE, couponCode: c.coupon, isPayLater: true, slipUrl: 'PAY_LATER',
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(await couponUsed(c.coupon)).toBe(1);
  });
});

describe('คนเดียวกันซ้ำในกลุ่ม (B46)', () => {
  it('ถูกปฏิเสธ', async () => {
    const c = await company('f');
    const m = await member();
    const r = await group(c, [attendee(m), attendee(m)], { amount: 2 * MAIN_PRICE, isPayLater: true, slipUrl: 'PAY_LATER' });
    expect([r.status, r.json.code]).toEqual([400, 'DUPLICATE_REGISTRATION']);
  });
});

describe('ไฟล์สลิป (B50)', () => {
  it.each(['https://evil.example/slip.png', 'javascript:alert(1)', 'TEMP_ADMIN_ATTACHED:/x.png', 'PAY_LATER', 'SPONSORED:x', '/uploads/../x'])(
    'ลงทะเบียนมีค่าใช้จ่ายด้วยสลิป %s ถูกปฏิเสธ',
    async (slipUrl) => {
      const r = await guest(`tsrmtest.guard.${run}.slip@gmail.com`, [MAIN], 5000, { slipUrl });
      expect([r.status, r.json.code]).toEqual([400, 'SLIP_URL_INVALID']);
    }
  );
  it('สมัครสมาชิกและเปลี่ยนรูปแบบด้วยลิงก์ภายนอกถูกปฏิเสธ', async () => {
    expect((await post('/api/members/register-slip', { slipUrl: 'https://evil.example/a.png', memberPayload: {} })).json.code).toBe('SLIP_URL_INVALID');
    expect((await post(`/api/meetings/${MEETING}/change-format`, { originalFormat: 'onsite', targetFormat: 'online', slipUrl: 'https://evil.example/a.png' })).json.code).toBe('SLIP_URL_INVALID');
  });
});

describe('พอร์ทัลลงทะเบียนสมาชิกของบริษัท (B47)', () => {
  const portal = (c: Company, members: unknown[], couponCode?: string) =>
    post('/api/sponsors/portal/submit-group', { sponsorId: c.id, meetingId: MEETING, members, couponCode, submittedByEmail: c.email }, c.token);
  const row = (m: Member, fullName = m.nameTh) => ({ memberNo: m.no, fullName, email: m.email, position: '6 Nurse' });
  const quota = (c: Company, seats: number) =>
    prisma.sponsor_quotas.create({ data: { sponsor_id: c.id, meeting_id: MEETING, quota_seats: seats, used_seats: 0 } });

  it('ชื่อไม่ตรงเลขสมาชิกถูกปฏิเสธ และที่นั่งที่จองไว้ถูกคืน', async () => {
    const c = await company('g');
    await quota(c, 2);
    const r = await portal(c, [row(await member(), 'คนอื่น ชื่อไม่ตรง')]);
    expect(r.status).toBe(400);
    expect((await prisma.sponsor_quotas.findFirst({ where: { sponsor_id: c.id } }))!.used_seats).toBe(0);
  });

  it('คูปองของบริษัทอื่น และคูปองเกินสิทธิ์ ถูกปฏิเสธ', async () => {
    const owner = await company('h', { max: 1 });
    const other = await company('i');
    expect((await portal(other, [row(await member())], owner.coupon)).json.code).toBe('COUPON_INVALID');
    expect((await portal(owner, [row(await member()), row(await member())], owner.coupon)).json.code).toBe('COUPON_INVALID');
    expect(await couponUsed(owner.coupon)).toBe(0);
  });

  it('ส่งพร้อมกันสองรายการ ที่นั่งเหลือ 1 ได้รายการเดียว', async () => {
    const c = await company('j');
    await quota(c, 1);
    const [a, b] = [await member(), await member()];
    const results = await Promise.all([portal(c, [row(a)]), portal(c, [row(b)])]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect((await prisma.sponsor_quotas.findFirst({ where: { sponsor_id: c.id } }))!.used_seats).toBe(1);
  });

  it('ส่งปกติในที่นั่งที่มียังผ่าน และนับที่นั่งถูก', async () => {
    const c = await company('k');
    await quota(c, 3);
    const r = await portal(c, [row(await member()), row(await member())]);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect((await prisma.sponsor_quotas.findFirst({ where: { sponsor_id: c.id } }))!.used_seats).toBe(2);
  });

  it('ไม่มีที่นั่งและไม่มีคูปองฟรีของรอบนี้ ส่งไม่ได้ (Q8)', async () => {
    const none = await company('l');
    const m = await member();
    expect((await portal(none, [row(m)])).json.code).toBe('NO_QUOTA');
    await quota(none, 0);
    expect((await portal(none, [row(m)])).json.code).toBe('NO_QUOTA');
    const fixed = await company('m', { max: 5 });
    await prisma.coupons.update({ where: { code: fixed.coupon }, data: { discount_type: 'fixed', discount_value: 100 } });
    expect((await portal(fixed, [row(m)], fixed.coupon)).json.code).toBe('NO_QUOTA');
    const small = await company('n', { max: 1 });
    expect((await portal(small, [row(m), row(await member())])).json.code).toBe('NO_QUOTA');
    expect(await prisma.meeting_attendances.count({ where: { meeting_id: MEETING, member_no: m.no } })).toBe(0);
    expect((await prisma.sponsor_quotas.findFirst({ where: { sponsor_id: none.id } }))!.used_seats).toBe(0);
    expect(await couponUsed(small.coupon)).toBe(0);
  });

  it('ไม่มีที่นั่งแต่มีคูปองฟรีเหลือพอ ส่งได้และตัดสิทธิ์คูปอง', async () => {
    const c = await company('o', { max: 2 });
    expect((await portal(c, [row(await member())])).status).toBe(200);
    expect(await couponUsed(c.coupon)).toBe(1);
  });
});
