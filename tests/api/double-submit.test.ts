// ส่งซ้อนในจังหวะเดียวกัน และ route แนบสลิปเดิมของบริษัท ข้อมูลสมมติในฐาน Local ไม่ใช้บัญชีแอดมิน
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { latestOtpFor } from '../helpers/mailbox';

const BASE = 'http://localhost:3000';
const run = Date.now().toString(36);
const MEETING = `TSRMTESTD-${run}`.toUpperCase();
const MAIN = { id: 'act-main', name: 'Main Double', type: 'main', format: 'both' };
const SLIP = '/uploads/slips/tsrmtest-double.png';
const no = `D${run.slice(-6)}`.toUpperCase();
const mail = (n: string) => `tsrmtest.double.${run}.${n}@gmail.com`;
const company = { id: '', name: `บริษัท ทดสอบส่งซ้อน ${run} จำกัด`, email: `tsrmtest.double.${run}@example.test`, token: '' };
let seq = 0;

async function post(path: string, body: unknown, token = '') {
  seq += 1;
  const ip = `10.83.${Math.floor(seq / 250)}.${seq % 250}`;
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip, 'x-forwarded-for': ip, ...(token ? { 'x-session-token': token } : {}) }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

const applicant = (tag: string) => ({
  full_name_th: `ทดสอบ ใบสมัคร${tag}${run}`, full_name_en: `Test Apply ${tag}${run}`, email: mail(tag), mobile: '0810000009', workplace: 'รพ.ทดสอบ', start_date: '2020-01-01', position: '6 Nurse', job_category: '6 Nurse', member_type: '6 Nurse',
  photo_path: '/uploads/avatars/a.png', degree_cert_doc: '/uploads/documents/a.png', work_cert_doc: '/uploads/documents/b.png', educations: [{ degree: 'ปริญญาตรี', institution: 'ทดสอบ', graduation_year: '2560' }],
});

beforeAll(async () => {
  const day = new Date('2027-02-10T00:00:00Z');
  await prisma.meetings.create({ data: { meeting_id: MEETING, meeting_name: `งานทดสอบส่งซ้อน ${run}`, meeting_date: day, start_date: day, end_date: day, status: 'upcoming', base_price: 5000, activities: [MAIN] } as never });
  await prisma.member.create({ data: { member_no: no, fullNameTh: 'ทดสอบ ส่งซ้อน', fullNameEn: 'Test Double', email: mail('member'), position: '6 Nurse', membership_status: 'Active' } });
  await prisma.payment_slips.create({
    data: { slip_id: `SLIP-DBL-${run}`, meeting_id: MEETING, member_no: no, is_member: true, ticket_code: `TSRM-DBL-${run}`, amount: 4000, slip_url: SLIP, status: 'approved', guest_name: 'ทดสอบ ส่งซ้อน', guest_email: mail('member'), selected_activities: { activities: [MAIN], attendanceType: 'onsite', email: mail('member') } },
  });
  company.id = (await prisma.sponsors.create({ data: { name: company.name, contact_email: company.email, contact_name: 'ทดสอบ' }, select: { id: true } })).id;
  const since = Date.now();
  expect((await post('/api/sponsors/auth/request-otp', { email: company.email })).status).toBe(200);
  let otp: string | null = null;
  for (let i = 0; i < 40 && !otp; i++) {
    await new Promise((r) => setTimeout(r, 250));
    otp = latestOtpFor(company.email, since);
  }
  company.token = (await post('/api/sponsors/auth/verify-otp', { email: company.email, otp, otpCode: otp, code: otp })).json.sessionData.sessionToken;
}, 60_000);

afterAll(async () => {
  await prisma.payment_slips.deleteMany({ where: { OR: [{ meeting_id: MEETING }, { guest_email: { startsWith: `tsrmtest.double.${run}`, mode: 'insensitive' } }] } });
  await prisma.meeting_attendances.deleteMany({ where: { meeting_id: MEETING } });
  await prisma.meetings.deleteMany({ where: { meeting_id: MEETING } });
  await prisma.member.deleteMany({ where: { member_no: no } });
  await prisma.sponsors.deleteMany({ where: { id: company.id } });
  await prisma.$disconnect();
});

describe('ส่งซ้อน 5 ครั้งพร้อมกัน', () => {
  it('คำขอเปลี่ยนรูปแบบได้รายการเดียว (B64)', async () => {
    const body = { memberNo: no, originalFormat: 'onsite', targetFormat: 'online', slipUrl: SLIP, ticketCode: `TSRM-DBL-${run}` };
    const results = await Promise.all(Array.from({ length: 5 }, () => post(`/api/meetings/${MEETING}/change-format`, body)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await prisma.payment_slips.count({ where: { meeting_id: MEETING, member_no: no, status: 'pending' } })).toBe(1);
  });

  it('ใบสมัครสมาชิกอีเมลเดียวได้รายการเดียว (B65)', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => post('/api/members/register-slip', { memberPayload: applicant('apply'), slipUrl: SLIP })));
    expect(results.map((r) => r.status).sort(), JSON.stringify(results[0].json)).toEqual([201, 400, 400, 400, 400]);
    expect(await prisma.payment_slips.count({ where: { guest_email: mail('apply') } })).toBe(1);
  });

  it('ลงทะเบียนบุคคลทั่วไปอีเมลเดียวได้รายการเดียว', async () => {
    const body = {
      isMember: false, guestName: 'ทดสอบ ลงซ้อน', guestNameEn: 'Test Reg', guestEmail: mail('guest'), guestWorkplace: 'รพ.ทดสอบ', amount: 5000, slipUrl: SLIP,
      selectedActivities: { activities: [MAIN], nameTh: 'ทดสอบ ลงซ้อน', nameEn: 'Test Reg', email: mail('guest'), position: '6 Nurse', positionCode: '6 Nurse', attendanceType: 'onsite' },
    };
    const results = await Promise.all(Array.from({ length: 5 }, () => post(`/api/meetings/${MEETING}/register`, body)));
    expect(results.filter((r) => r.status === 200), JSON.stringify(results[0].json)).toHaveLength(1);
    expect(await prisma.payment_slips.count({ where: { meeting_id: MEETING, guest_email: mail('guest') } })).toBe(1);
  });
});

describe('route แนบสลิปเดิมของบริษัท (B66)', () => {
  const upload = (body: Record<string, unknown>) =>
    post('/api/sponsors/portal/upload-slip', { sponsorId: company.id, contactEmail: company.email, sessionToken: company.token, slip_url: SLIP, ...body });
  const bill = (tag: string, data: Record<string, unknown>) =>
    prisma.payment_slips.create({
      data: {
        slip_id: `SLIP-DBL-${run}-${tag}`, meeting_id: MEETING, ticket_code: `GRP-DBL-${run}${tag}`, amount: 4000, slip_url: '/uploads/slips/paid.png', status: 'approved', guest_name: 'x', guest_email: company.email, guest_workplace: company.name,
        selected_activities: { isGroup: true, companyName: company.name, sponsorId: company.id, attendees: [{ nameTh: 'ทดสอบ ก', email: mail(tag), selectedActivities: [MAIN], price: 4000 }] },
        ...data,
      } as never,
    });

  it('บิลที่ชำระและอนุมัติแล้วถูกดึงกลับเป็นรอตรวจไม่ได้ และสร้างบิลใหม่เองไม่ได้', async () => {
    await bill('paid', {});
    expect((await upload({ targetSlipId: `SLIP-DBL-${run}-paid` })).status).toBe(409);
    expect((await prisma.payment_slips.findUniqueOrThrow({ where: { slip_id: `SLIP-DBL-${run}-paid` } })).status).toBe('approved');
    expect((await upload({ meetingId: MEETING, sponsorName: 'ปลอม', amount: 1 })).status).toBe(400);
    expect(await prisma.payment_slips.count({ where: { meeting_id: MEETING, guest_email: company.email } })).toBe(1);
  });
  it('บิลชำระภายหลังยังแนบสลิปได้', async () => {
    await bill('later', { slip_url: 'PAY_LATER', status: 'pending' });
    expect((await upload({ targetSlipId: `SLIP-DBL-${run}-later` })).status).toBe(200);
  });
});

describe('ใบสมัครสมาชิกแบบกลุ่ม (B67)', () => {
  const group = (body: Record<string, unknown>, token = company.token) =>
    post('/api/members/register-slip', { isGroup: true, sponsorId: company.id, companyName: 'บริษัท ปลอม', groupContact: { coordinatorEmail: 'fake@evil.example' }, slipUrl: SLIP, applicants: [applicant('g1')], ...body }, token);
  const slips = () => prisma.payment_slips.findMany({ where: { guest_email: company.email, ticket_code: { startsWith: 'MEMGRP' } } });

  it('ไม่ยืนยันตัวตน โทเค็นผิด หรือใช้รหัสบริษัทอื่น ถูกปฏิเสธ', async () => {
    expect((await group({}, '')).status).toBe(401);
    expect((await group({}, `${company.token}x`)).status).toBe(401);
    expect((await group({ sponsorId: 'other' })).status).toBe(401);
    expect((await group({ sponsorId: undefined })).status).toBe(401);
    expect(await slips()).toHaveLength(0);
  });
  it('อีเมลซ้ำในรายการเดียวถูกปฏิเสธ', async () => {
    expect((await group({ applicants: [applicant('g2'), { ...applicant('g3'), email: mail('g2').toUpperCase() }] })).json.code).toBe('DUPLICATE_APPLICANT_IN_GROUP');
  });
  it('ส่งซ้อนได้ใบเดียว ใช้ชื่อและอีเมลบริษัทจากทะเบียน และตั้งประเภทสมาชิกเองไม่ได้ (B52)', async () => {
    const body = { applicants: [{ ...applicant('g1'), membership_type: 'Lifetime', membership_status: 'Inactive', member_no: '0001', renewMemberNo: '0001' }] };
    const results = await Promise.all(Array.from({ length: 3 }, () => group(body)));
    expect(results.map((r) => r.status).sort(), JSON.stringify(results[0].json)).toEqual([201, 400, 400]);
    const rows = await slips();
    expect(rows).toHaveLength(1);
    const p = rows[0].selected_activities as any;
    const a = p.applicants[0];
    expect([rows[0].guest_workplace, p.companyName, p.groupContact.coordinatorEmail]).toEqual([company.name, company.name, company.email]);
    expect([a.membership_type, a.membership_status, a.member_no, a.renewMemberNo]).toEqual(['Regular', 'Active', undefined, undefined]);
  });
});
