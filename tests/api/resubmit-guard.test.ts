// กันแก้ข้อมูลเกินขอบเขตผ่านลิงก์ส่งสลิปใหม่และใบสมัครสาธารณะ (B51–B53)
// ข้อมูลสมมติ ฐาน Local ไม่ใช้บัญชีแอดมิน
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';

const BASE = 'http://localhost:3000';
const run = Date.now().toString(36);
const MEETING = `TSRMTESTR-${run}`.slice(0, 30).toUpperCase();
const MAIN = { id: 'act-main', name: 'Main Resubmit', type: 'main', format: 'both' };
const WS = { id: 'act-ws', name: 'Workshop Resubmit', type: 'workshop', format: 'onsite', priceTiers: { participant: { onsiteMember: 500, onsiteNonMember: 700 } } };
const SLIP_URL = '/uploads/slips/tsrmtest-none.png';
let seq = 0;

async function post(path: string, body: unknown) {
  const ip = `10.78.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip }, body: JSON.stringify(body) });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}
const mail = (tag: string) => `tsrmtest.resub.${run}.${tag}@gmail.com`;

async function member(tag: string) {
  seq += 1;
  const m = { no: `R${run.slice(-5)}${seq}`.toUpperCase(), nameTh: `ทดสอบ ส่งใหม่${run}${seq}`, nameEn: `Tsrmtest Resub${run}${seq}`, email: mail(tag) };
  await prisma.member.create({ data: { member_no: m.no, fullNameTh: m.nameTh, fullNameEn: m.nameEn, email: m.email, workplace: 'x', position: '6 Nurse', membership_status: 'Active' } });
  return m;
}
async function rejectedBill(over: Record<string, unknown>) {
  seq += 1;
  const token = crypto.randomBytes(16).toString('hex');
  await prisma.payment_slips.create({
    data: {
      slip_id: `SLIP-TSRMTEST-${run}-${seq}`, meeting_id: MEETING, ticket_code: `TSRM-TEST-${run}-${seq}`, amount: 5000, slip_url: SLIP_URL,
      status: 'rejected', resubmit_token: token, guest_name: 'ทดสอบ', guest_email: mail(`bill${seq}`), ...over,
    } as never,
  });
  return token;
}
const bill = (token: string) => prisma.payment_slips.findUnique({ where: { resubmit_token: token } });
const person = (m: { nameTh: string; nameEn: string; email: string; no?: string }, acts = [MAIN]) => ({
  nameTh: m.nameTh, nameEn: m.nameEn, email: m.email, memberNo: m.no || '', workplace: 'x', position: '6 Nurse', positionCode: '6 Nurse',
  selectedActivities: acts, selectedProgramIds: acts.map((a) => a.id), price: 4000, discountTotal: 0,
});
const groupBill = (attendees: unknown[]) =>
  rejectedBill({
    ticket_code: `GRP-TEST-${run}-${seq + 1}`, amount: 4000 * attendees.length,
    selected_activities: { isGroup: true, type: 'conference_group_registration', companyName: 'บริษัท ทดสอบส่งใหม่ จำกัด', attendees },
  });
const guestPerson = (tag: string) => ({ nameTh: `ทดสอบ ${tag}`, nameEn: `Tsrmtest ${tag}`, email: mail(tag) });

beforeAll(async () => {
  await prisma.meetings.create({
    data: {
      meeting_id: MEETING, meeting_name: 'งานทดสอบส่งใหม่', meeting_date: new Date('2027-02-01T00:00:00Z'), status: 'upcoming', base_price: 4000,
      activities: [MAIN, WS], pricing_tiers: { participant: { onsiteMember: 4000, onsiteNonMember: 5000 } },
    } as never,
  });
});
afterAll(async () => {
  const like = { startsWith: `tsrmtest.resub.${run}.` };
  await prisma.payment_slips.deleteMany({ where: { OR: [{ meeting_id: MEETING }, { guest_email: like }] } });
  await prisma.meeting_attendances.deleteMany({ where: { meeting_id: MEETING } });
  await prisma.meetings.deleteMany({ where: { meeting_id: MEETING } });
  await prisma.member.deleteMany({ where: { email: like } });
  await prisma.$disconnect();
});

describe('ส่งใหม่แบบกลุ่ม (B51)', () => {
  it('เพิ่มคนโดยยอดเท่าเดิมถูกปฏิเสธ', async () => {
    const token = await groupBill([person(guestPerson('a1'))]);
    const r = await post('/api/payment/resubmit', { token, slipUrl: SLIP_URL, customGroupPayload: { type: 'conference_group_registration', attendees: [person(guestPerson('a1')), person(guestPerson('a2')), person(guestPerson('a3'))] } });
    expect([r.status, r.json.code]).toEqual([400, 'ATTENDEE_COUNT_CHANGED']);
    expect(((await bill(token))!.selected_activities as any).attendees).toHaveLength(1);
  });

  it('แก้ชื่อได้ แต่กิจกรรม เลขสมาชิก และราคาที่ปลอมมาไม่ถูกใช้', async () => {
    const token = await groupBill([person(guestPerson('b1'), [WS])]);
    const r = await post('/api/payment/resubmit', {
      token, slipUrl: SLIP_URL,
      customGroupPayload: { type: 'conference_group_registration', totalAmount: 0, attendees: [{ ...person(guestPerson('b1'), [MAIN]), nameTh: 'ทดสอบ ชื่อใหม่', memberNo: '0001', price: 0, isFellow: true }] },
    });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    const att = ((await bill(token))!.selected_activities as any).attendees[0];
    expect(att.nameTh).toBe('ทดสอบ ชื่อใหม่');
    expect(att.selectedActivities.map((a: any) => a.id)).toEqual([WS.id]);
    expect([att.memberNo, att.price, att.isFellow]).toEqual(['', 4000, undefined]);
  });

  it('เปลี่ยนบิลรายบุคคลเป็นใบสมัครสมาชิกหรือบิลกลุ่มไม่ได้', async () => {
    const acts = { activities: [MAIN], nameTh: 'ทดสอบ', email: mail('c1') };
    const t1 = await rejectedBill({ selected_activities: acts });
    expect((await post('/api/payment/resubmit', { token: t1, slipUrl: SLIP_URL, customMemberPayload: { full_name_th: 'ทดสอบ', membership_type: 'Lifetime' } })).json.code).toBe('BILL_TYPE_MISMATCH');
    const t2 = await rejectedBill({ selected_activities: acts });
    expect((await post('/api/payment/resubmit', { token: t2, slipUrl: SLIP_URL, customGroupPayload: { applicants: [{ full_name_th: 'x' }] } })).json.code).toBe('BILL_TYPE_MISMATCH');
  });

  it('ใส่อีเมลของคนอื่นในรายชื่อ ไม่ลบและไม่ลดสิทธิ์ของคนนั้น', async () => {
    const m = await member('d1');
    const victim = await member('d2');
    const guestMail = mail('d3');
    await prisma.meeting_attendances.create({ data: { meeting_id: MEETING, member_no: victim.no, attendance_status: 'Registered' } });
    await prisma.meeting_attendances.create({ data: { meeting_id: MEETING, attendee_email: guestMail, attendee_name: 'ทดสอบ คนอื่น', attendance_status: 'Non-Member' } });
    const t1 = await groupBill([person(m), person(guestPerson('d4'))]);
    const r = await post('/api/payment/resubmit', {
      token: t1, slipUrl: SLIP_URL,
      customGroupPayload: { type: 'conference_group_registration', attendees: [{ ...person(m), email: guestMail }, { ...person(guestPerson('d4')), email: victim.email }] },
    });
    expect([200, 400]).toContain(r.status);
    const rows = await prisma.meeting_attendances.findMany({ where: { meeting_id: MEETING, OR: [{ member_no: victim.no }, { attendee_email: guestMail }] } });
    expect(rows.map((x) => x.attendance_status).sort()).toEqual(['Non-Member', 'Registered']);
  });

  it('สมาชิกในกลุ่มเปลี่ยนชื่อให้ไม่ตรงเลขสมาชิกไม่ได้', async () => {
    const m = await member('e1');
    const token = await groupBill([person(m)]);
    const r = await post('/api/payment/resubmit', { token, slipUrl: SLIP_URL, customGroupPayload: { attendees: [{ ...person(m), nameTh: 'คนอื่น ไม่ตรง', nameEn: 'Someone Else' }] } });
    expect([r.status, r.json.code]).toEqual([400, 'MEMBER_NAME_MISMATCH']);
  });
});

describe('ส่งใหม่แล้วต้องไม่กระทบสิทธิ์ประชุมที่อนุมัติแล้ว (B53)', () => {
  it('ใบสมัครสมาชิก', async () => {
    const email = mail('f1');
    await prisma.meeting_attendances.create({ data: { meeting_id: MEETING, attendee_email: email, attendee_name: 'ทดสอบ', attendance_status: 'Non-Member' } });
    const token = await rejectedBill({ ticket_code: `MEM-TEST-${run}`, guest_email: email, amount: 1000, selected_activities: { type: 'membership_registration', memberPayload: { full_name_th: 'ทดสอบ', email, membership_type: 'Regular' } } });
    const r = await post('/api/payment/resubmit', { token, slipUrl: SLIP_URL, customMemberPayload: { full_name_th: 'ทดสอบ ใหม่', email, membership_type: 'Lifetime', membership_status: 'Inactive', member_no: '0001' } });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect((await prisma.meeting_attendances.findFirst({ where: { meeting_id: MEETING, attendee_email: email } }))!.attendance_status).toBe('Non-Member');
    const payload = ((await bill(token))!.selected_activities as any).memberPayload;
    expect([payload.full_name_th, payload.membership_type, payload.membership_status, payload.member_no]).toEqual(['ทดสอบ ใหม่', 'Regular', 'Active', undefined]);
  });

  it('คำขอเปลี่ยนรูปแบบ และรายการลงเพิ่ม', async () => {
    for (const payload of [{ isFormatChange: true, originalFormat: 'onsite', targetFormat: 'online' }, { type: 'conference_add_on_registration', isAddOn: true, originalSlipId: 'x', activities: [WS] }]) {
      const m = await member(`g${seq}`);
      await prisma.meeting_attendances.create({ data: { meeting_id: MEETING, member_no: m.no, attendance_status: 'Registered' } });
      const token = await rejectedBill({ member_no: m.no, is_member: true, guest_email: null, guest_name: null, selected_activities: payload });
      const r = await post('/api/payment/resubmit', { token, slipUrl: SLIP_URL, nameTh: m.nameTh, nameEn: m.nameEn, email: m.email });
      expect(r.status, JSON.stringify(r.json)).toBe(200);
      expect((await prisma.meeting_attendances.findFirst({ where: { meeting_id: MEETING, member_no: m.no } }))!.attendance_status).toBe('Registered');
    }
  });

  it('รายการลงทะเบียนหลักที่ถูกปฏิเสธ ส่งใหม่แล้วกลับเป็นรอตรวจตามเดิม', async () => {
    const email = mail('h1');
    await prisma.meeting_attendances.create({ data: { meeting_id: MEETING, attendee_email: email, attendee_name: 'ทดสอบ', attendance_status: 'Rejected' } });
    const token = await rejectedBill({ guest_email: email, selected_activities: { activities: [MAIN], nameTh: 'ทดสอบ', email } });
    const r = await post('/api/payment/resubmit', { token, slipUrl: SLIP_URL, nameTh: 'ทดสอบ ใหม่', nameEn: 'Tsrmtest New', email, phone: '0810000000', workplace: 'x' });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect((await prisma.meeting_attendances.findFirst({ where: { meeting_id: MEETING, attendee_email: email } }))!.attendance_status).toBe('Non-Member-Pending');
  });
});

describe('ใบสมัครสมาชิกสาธารณะ (B52)', () => {
  const applicant = (email: string) => ({
    full_name_th: `ทดสอบ สมัคร${run}${email.length}${seq}`, full_name_en: `Tsrmtest Apply${run}${seq}`, mobile: '0810000000', email, workplace: 'x', start_date: '2020-01-01',
    position: '6 Nurse', job_category: '6 Nurse', photo_path: '/uploads/avatars/tsrmtest.png', work_cert_doc: '/uploads/documents/tsrmtest.pdf', degree_cert_doc: '/uploads/documents/tsrmtest.pdf',
    educations: [{ degree: 'x', institution: 'x', graduation_year: 2560 }],
    membership_type: 'Lifetime', membership_status: 'Inactive', member_no: '0001', renewMemberNo: '0001',
  });
  it('รายบุคคล: ตั้งประเภทสมาชิกเองไม่ได้', async () => {
    const email = mail('i1');
    const r = await post('/api/members/register-slip', { memberPayload: applicant(email), slipUrl: SLIP_URL });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    const p = (await prisma.payment_slips.findFirst({ where: { guest_email: email } }))!.selected_activities as any;
    expect([p.memberPayload.membership_type, p.memberPayload.membership_status, p.memberPayload.member_no, p.renewMemberNo, p.memberPayload.renewMemberNo]).toEqual(['Regular', 'Active', undefined, undefined, undefined]);
  });
  it('กลุ่ม: ตั้งประเภทสมาชิกเองไม่ได้', async () => {
    seq += 1;
    const email = mail('i2');
    const r = await post('/api/members/register-slip', { isGroup: true, companyName: 'บริษัท ทดสอบ จำกัด', groupContact: { coordinatorEmail: mail('i3') }, applicants: [applicant(email)], slipUrl: SLIP_URL });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    const rows = await prisma.payment_slips.findMany({ where: { ticket_code: { startsWith: 'MEMGRP' }, created_at: { gte: new Date(Date.now() - 60_000) } } });
    const slip = rows.find((x) => JSON.stringify(x.selected_activities).includes(email))!;
    const a = (slip.selected_activities as any).applicants[0];
    await prisma.payment_slips.delete({ where: { id: slip.id } });
    expect([a.membership_type, a.membership_status, a.member_no, a.renewMemberNo]).toEqual(['Regular', 'Active', undefined, undefined]);
  });
});
