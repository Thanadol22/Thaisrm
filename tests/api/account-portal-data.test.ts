// พอร์ทัล /account ที่มีข้อมูล: คำขอใบเสร็จ สลิปค่าบูธ แนบสลิปบิล ข้อมูลส่วนตัวและประวัติของสมาชิก
// ข้อมูลสมมติในฐาน Local อ่าน OTP จาก SMTP sink ไม่ใช้บัญชีแอดมิน
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { latestOtpFor } from '../helpers/mailbox';

const BASE = 'http://localhost:3000';
const run = Date.now().toString(36);
const MEETING = `TSRMTESTP-${run}`.toUpperCase();
const MAIN = { id: 'act-main', name: 'Main Portal', type: 'main', format: 'both' };
const SLIP = '/uploads/slips/tsrmtest-portal.png';
const PAYER = { payerName: 'บริษัท ทดสอบใบเสร็จ', payerAddress: 'กรุงเทพ', payerTaxId: '0105500000001', payerPhone: '021234567' };
let seq = 0;
const ip = () => `10.82.${Math.floor((seq += 1) / 250)}.${seq % 250}`;

async function call(method: string, path: string, cookie = '', body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-real-ip': ip(), ...(cookie ? { cookie } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: (await res.json()) as Record<string, any>, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}

/** เข้าสู่ระบบด้วย OTP (ไม่มีรหัสผ่าน) คืน cookie ของ session */
async function signIn(email: string) {
  const since = Date.now();
  expect((await call('POST', '/api/account/request-otp', '', { email })).status).toBe(200);
  let otp: string | null = null;
  for (let i = 0; i < 40 && !otp; i++) {
    await new Promise((r) => setTimeout(r, 250));
    otp = latestOtpFor(email, since);
  }
  const r = await call('POST', '/api/account/verify-otp', '', { email, otp });
  expect(r.status, JSON.stringify(r.json)).toBe(200);
  expect(r.cookie).toMatch(/^tsrm_account_session=.+/);
  return r.cookie;
}

async function company(tag: string) {
  const c = { name: `บริษัท ทดสอบพอร์ทัล ${run}${tag} จำกัด`, email: `tsrmtest.portal.${run}.${tag}@example.test` };
  const { id } = await prisma.sponsors.create({ data: { name: c.name, contact_email: c.email, contact_name: 'ทดสอบ', tier: 'Silver' }, select: { id: true } });
  return { ...c, id, cookie: await signIn(c.email) };
}

async function bill(c: { id: string; name: string; email: string }, tag: string, data: Record<string, unknown> = {}) {
  const ticket = `GRP-TEST-${run}${tag}`.toUpperCase();
  await prisma.payment_slips.create({
    data: {
      slip_id: `SLIP-PORTAL-${run}-${tag}`, meeting_id: MEETING, ticket_code: ticket, amount: 4000, slip_url: SLIP, status: 'approved',
      guest_name: 'ทดสอบ', guest_email: c.email, guest_workplace: c.name,
      selected_activities: {
        isGroup: true, type: 'conference_group_registration', companyName: c.name, sponsorId: c.id,
        attendees: [{ nameTh: `ทดสอบ พอร์ทัล${tag}`, nameEn: 'Test Portal', email: `tsrmtest.portal.${run}.${tag}.p@gmail.com`, attendanceType: 'onsite', selectedActivities: [MAIN], price: 4000, subtotal: 4000, originalTotal: 4000, discountTotal: 0 }],
      },
      ...data,
    } as never,
  });
  return { ticket, slipId: `SLIP-PORTAL-${run}-${tag}` };
}

let a: Awaited<ReturnType<typeof company>>;
let b: Awaited<ReturnType<typeof company>>;
const no = `P${run.slice(-6)}`.toUpperCase();
const other = `Q${run.slice(-6)}`.toUpperCase();
const mail = (n: string) => `tsrmtest.portal.${run}.${n}@gmail.com`.toLowerCase();
let memberCookie = '';

beforeAll(async () => {
  const day = new Date('2027-01-10T00:00:00Z');
  await prisma.meetings.create({ data: { meeting_id: MEETING, meeting_name: `งานทดสอบพอร์ทัล ${run}`, meeting_date: day, start_date: day, end_date: day, status: 'upcoming', base_price: 5000, activities: [MAIN] } as never });
  for (const m of [no, other]) {
    await prisma.member.create({
      data: { member_no: m, fullNameTh: `ทดสอบ พอร์ทัล${m}`, fullNameEn: `Test Portal${m}`, email: mail(m), mobile: m === no ? '0810000001' : '0810000002', workplace: 'รพ.ทดสอบ', position: '6 Nurse', membership_status: 'Active', membership_type: 'Regular' },
    });
    await prisma.payment_slips.create({
      data: { slip_id: `SLIP-PORTAL-${run}-${m}`, meeting_id: MEETING, member_no: m, is_member: true, ticket_code: `TSRM-PT-${run}${m}`.slice(0, 40), amount: 4000, slip_url: SLIP, status: 'approved', guest_name: `ทดสอบ พอร์ทัล${m}`, guest_email: mail(m), selected_activities: { activities: [MAIN], attendanceType: 'onsite', email: mail(m) } },
    });
    await prisma.meeting_attendances.create({ data: { meeting_id: MEETING, member_no: m, attendee_name: `ทดสอบ พอร์ทัล${m}`, attendee_email: mail(m), attendance_status: 'Registered' } });
  }
  a = await company('a');
  b = await company('b');
  memberCookie = await signIn(mail(no));
}, 90_000);

afterAll(async () => {
  const ids = [a?.id, b?.id].filter(Boolean);
  await prisma.sponsor_receipt_requests.deleteMany({ where: { sponsor_id: { in: ids } } });
  await prisma.sponsor_booth_slips.deleteMany({ where: { sponsor_id: { in: ids } } });
  await prisma.payment_slips.deleteMany({ where: { meeting_id: MEETING } });
  await prisma.meeting_attendances.deleteMany({ where: { meeting_id: MEETING } });
  await prisma.meetings.deleteMany({ where: { meeting_id: MEETING } });
  await prisma.sponsors.deleteMany({ where: { id: { in: ids } } });
  await prisma.member_educations.deleteMany({ where: { member_no: { in: [no, other] } } });
  await prisma.member.deleteMany({ where: { member_no: { in: [no, other] } } });
  await prisma.$disconnect();
});

const requests = '/api/account/sponsor/receipt-requests';
const keysOf = async (c: typeof a) => (await call('GET', requests, c.cookie)).json.items as Array<Record<string, any>>;

describe('คำขอใบเสร็จของบริษัท', () => {
  it('กดส่งพร้อมกัน 5 ครั้ง ได้คำขอเดียว (B58)', async () => {
    const { ticket } = await bill(a, 'r1');
    const item = (await keysOf(a)).find((i) => i.ref === ticket)!;
    expect(item, 'ต้องเห็นบิล').toMatchObject({ available: true, amount: 4000 });
    const results = await Promise.all(Array.from({ length: 5 }, () => call('POST', requests, a.cookie, { keys: [item.key], ...PAYER })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 400, 400, 400, 400]);
    expect(await prisma.sponsor_receipt_requests.count({ where: { sponsor_id: a.id } })).toBe(1);
  });

  it('ข้อมูลผู้รับไม่ครบ บิลของบริษัทอื่น บิลที่ยังไม่ชำระ และบิลฟรี ถูกปฏิเสธ', async () => {
    const { ticket } = await bill(b, 'r2');
    const key = (await keysOf(b)).find((i) => i.ref === ticket)!.key;
    for (const over of [{ payerTaxId: '123' }, { payerName: ' ' }, { payerAddress: '' }, { payerPhone: '12' }]) {
      expect((await call('POST', requests, b.cookie, { keys: [key], ...PAYER, ...over })).status).toBe(400);
    }
    expect((await call('POST', requests, a.cookie, { keys: [key], ...PAYER })).status).toBe(400);
    expect((await call('POST', requests, b.cookie, { keys: [], ...PAYER })).status).toBe(400);
    const later = await bill(b, 'r3', { slip_url: 'PAY_LATER', status: 'pending' });
    const free = await bill(b, 'r4', { amount: 0, slip_url: 'SPONSORED:x' });
    for (const t of [later.ticket, free.ticket]) {
      expect((await call('POST', requests, b.cookie, { keys: [`bill:${t}`], ...PAYER })).status, t).toBe(400);
    }
    expect((await call('POST', requests, b.cookie, { keys: [key, 'bill:ไม่มี'], ...PAYER })).status).toBe(400);
    expect(await prisma.sponsor_receipt_requests.count({ where: { sponsor_id: b.id } })).toBe(0);
  });

  it('ยกเลิกคำขอของบริษัทอื่นไม่ได้ ยกเลิกของตนเองแล้วขอใหม่ได้ ออกแล้วยกเลิกไม่ได้', async () => {
    const row = await prisma.sponsor_receipt_requests.findFirstOrThrow({ where: { sponsor_id: a.id } });
    expect((await call('DELETE', `${requests}/${row.id}`, b.cookie)).status).toBe(400);
    expect((await call('DELETE', `${requests}/${row.id}`, a.cookie)).status).toBe(200);
    const key = (row.items as any[]).map((i) => `${i.kind}:${i.ref}`)[0];
    const again = await call('POST', requests, a.cookie, { keys: [key], ...PAYER });
    expect(again.status).toBe(200);
    await prisma.sponsor_receipt_requests.update({ where: { id: again.json.request.id }, data: { status: 'issued' } });
    expect((await call('DELETE', `${requests}/${again.json.request.id}`, a.cookie)).status).toBe(400);
    expect((await keysOf(a)).find((i) => i.key === key)).toMatchObject({ available: false, receipt: 'issued' });
  });
});

describe('สลิปค่าบูธและแนบสลิปบิล', () => {
  it('รับเฉพาะไฟล์ที่อัปโหลดผ่านระบบ ขอใบเสร็จได้เมื่อไม่ถูกส่งกลับ', async () => {
    for (const slipUrl of ['https://evil.example/a.png', 'javascript:alert(1)', '/uploads/../x', 'PAY_LATER', '']) {
      expect((await call('POST', '/api/account/sponsor/booth-slips', a.cookie, { slipUrl })).status, slipUrl).toBe(400);
    }
    const ok = await call('POST', '/api/account/sponsor/booth-slips', a.cookie, { slipUrl: SLIP });
    expect([ok.status, ok.json.slip.status]).toEqual([200, 'pending']);
    const key = `booth:${ok.json.slip.id}`;
    expect((await keysOf(a)).find((i) => i.key === key)).toMatchObject({ available: true, amount: null });
    await prisma.sponsor_booth_slips.update({ where: { id: ok.json.slip.id }, data: { status: 'rejected', rejection_reason: 'ยอดไม่ตรง' } });
    expect((await call('POST', requests, a.cookie, { keys: [key], ...PAYER })).status).toBe(400);
    await prisma.sponsor_booth_slips.update({ where: { id: ok.json.slip.id }, data: { status: 'approved', rejection_reason: null } });
    expect((await call('POST', requests, b.cookie, { keys: [key], ...PAYER })).status).toBe(400);
    expect((await call('POST', requests, a.cookie, { keys: [key], ...PAYER })).status).toBe(200);
  });

  it('แนบสลิปให้บิลบริษัทอื่น บิลที่ชำระแล้ว และบิลที่ยกเลิก ไม่ได้ บิลชำระภายหลังแนบได้โดยยอดคงเดิม', async () => {
    const path = '/api/account/sponsor/payment-slips';
    const later = await bill(b, 's1', { slip_url: 'PAY_LATER', status: 'pending' });
    const paid = await bill(b, 's2');
    const cancelled = await bill(b, 's3', { status: 'cancelled', slip_url: 'PAY_LATER' });
    expect((await call('POST', path, a.cookie, { slipId: later.slipId, slipUrl: SLIP })).status).toBe(404);
    expect((await call('POST', path, b.cookie, { slipId: paid.slipId, slipUrl: SLIP })).status).toBe(409);
    expect((await call('POST', path, b.cookie, { slipId: cancelled.slipId, slipUrl: SLIP })).status).toBe(409);
    expect((await call('POST', path, b.cookie, { slipId: later.slipId, slipUrl: 'https://evil.example/a.png' })).status).toBe(400);
    expect((await call('POST', path, b.cookie, { slipId: later.slipId, slipUrl: SLIP, amount: 1 })).status).toBe(200);
    const row = await prisma.payment_slips.findUniqueOrThrow({ where: { slip_id: later.slipId } });
    expect([row.amount, row.status, row.slip_url]).toEqual([4000, 'pending', SLIP]);
  });
});

describe('พอร์ทัลสมาชิก', () => {
  const profile = () => ({
    fullNameTh: `ทดสอบ พอร์ทัล${no}`, fullNameEn: `Test Portal${no}`, mobile: '0810000001', workplace: 'รพ.ทดสอบใหม่', work_start_date: '2020-01-01', position: '6 Nurse',
    photo_url: '/uploads/avatars/a.png', degree_cert_doc: '/uploads/documents/a.png', work_cert_doc: '/uploads/documents/b.png',
    educations: [{ degree: 'ปริญญาตรี', institution: 'ทดสอบ', graduation_year: '2560' }],
  });
  const put = (body: unknown) => call('PUT', '/api/account/member/profile', memberCookie, body);

  it('ไม่เข้าสู่ระบบและบัญชีผิดประเภทใช้ไม่ได้', async () => {
    for (const path of ['/api/account/member/history', requests, '/api/account/sponsor/booth-slips', '/api/account/sponsor/payment-slips', '/api/account/sponsor/registrations']) {
      expect((await call('GET', path)).status, path).toBe(401);
    }
    expect((await call('GET', requests, memberCookie)).status).toBe(401);
    expect((await call('GET', '/api/account/member/history', a.cookie)).status).toBe(401);
    expect((await call('PUT', '/api/account/member/profile', a.cookie, profile())).status).toBe(401);
  });

  it('ลิงก์รูปหรือเอกสารนอกระบบถูกปฏิเสธ ค่าที่แอดมินกำหนดแก้เองไม่ได้ (B57)', async () => {
    for (const bad of ['https://evil.example/a.png', 'javascript:alert(1)', 'data:text/html,x', '//evil.example/a.png']) {
      expect((await put({ ...profile(), photo_url: bad })).status, bad).toBe(400);
      expect((await put({ ...profile(), medical_proof_doc: bad })).status, bad).toBe(400);
    }
    const ok = await put({ ...profile(), member_no: other, membership_type: 'Lifelong', membership_status: 'Inactive', email: 'tsrmtest.hijack@gmail.com', password_hash: 'x', sponsor_id: a.id });
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    const row = await prisma.member.findUniqueOrThrow({ where: { member_no: no } });
    expect([row.membership_type, row.membership_status, row.email, row.workplace, row.sponsor_id]).toEqual(['Regular', 'Active', mail(no), 'รพ.ทดสอบใหม่', null]);
    expect((await prisma.member.findUniqueOrThrow({ where: { member_no: other } })).workplace).toBe('รพ.ทดสอบ');
  });

  it('ประวัติแสดงเฉพาะของตนเอง แม้ตั้งชื่อและเบอร์เหมือนคนอื่น (B59)', async () => {
    const victim = { name: `เหยื่อ พอร์ทัล${run}`, phone: '0899999001', email: mail('victim') };
    const guest = await bill(b, 'v1', { member_no: null, guest_name: victim.name, guest_email: victim.email, guest_phone: victim.phone, ticket_code: `TSRM-VICTIM-${run}`, selected_activities: { activities: [MAIN], attendanceType: 'onsite', email: victim.email } });
    const group = await bill(b, 'v2', { ticket_code: `GRP-VICTIM-${run}`, selected_activities: { isGroup: true, companyName: b.name, attendees: [{ nameTh: victim.name, email: victim.email, phone: victim.phone, selectedActivities: [MAIN] }] } });
    expect([guest.slipId, group.slipId].every(Boolean)).toBe(true);
    const mine = await call('GET', '/api/account/member/history', memberCookie);
    expect(JSON.stringify(mine.json)).toContain(`TSRM-PT-${run}${no}`.slice(0, 40));
    expect(JSON.stringify(mine.json)).not.toContain(other);
    expect((await put({ ...profile(), fullNameTh: victim.name, mobile: victim.phone })).status).toBe(200);
    const after = await call('GET', '/api/account/member/history', memberCookie);
    expect(JSON.stringify(after.json.meetings)).not.toContain('VICTIM');
    expect(JSON.stringify(after.json.meetings)).toContain(`TSRM-PT-${run}${no}`.slice(0, 40));
  });

  it('ค่ารหัสผ่านที่ค้างในฐานไม่กระทบการเข้าด้วย OTP และไม่มี API รหัสผ่านแล้ว (B69)', async () => {
    await prisma.member.update({ where: { member_no: other }, data: { password_hash: 'kaew1.0' } });
    const cookie = await signIn(mail(other));
    expect((await call('GET', '/api/account/me', cookie)).json.member.member_no).toBe(other);
    await prisma.member.update({ where: { member_no: other }, data: { password_hash: null } });
    for (const path of ['/api/account/login', '/api/account/set-password', '/api/account/change-password']) {
      const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip() }, body: JSON.stringify({ email: mail(other), password: 'kaew1.0' }) });
      expect(res.status, path).toBe(404);
    }
  });

  it('อีเมลของบัญชีเปลี่ยนแล้ว session เดิมใช้ไม่ได้ ต้องขอ OTP ที่อีเมลใหม่', async () => {
    const cookie = await signIn(mail(other));
    expect((await call('GET', '/api/account/me', cookie)).status).toBe(200);
    await prisma.member.update({ where: { member_no: other }, data: { email: mail('moved') } });
    try {
      expect((await call('GET', '/api/account/me', cookie)).status).toBe(401);
    } finally {
      await prisma.member.update({ where: { member_no: other }, data: { email: mail(other) } });
    }
  });

  it('เปลี่ยนอีเมลไปใช้อีเมลสมาชิกอื่นหรือบริษัทไม่ได้ และยืนยันโดยไม่มีรหัสไม่ได้', async () => {
    const email = (body: unknown) => call('POST', '/api/account/member/email', memberCookie, body);
    expect((await email({ action: 'request', newEmail: mail(other) })).status).toBe(409);
    expect((await email({ action: 'request', newEmail: a.email.toUpperCase() })).status).toBe(409);
    expect((await email({ action: 'confirm', newEmail: mail('new'), otp: '000000' })).status).toBe(400);
    expect((await prisma.member.findUniqueOrThrow({ where: { member_no: no } })).email).toBe(mail(no));
  });
});
