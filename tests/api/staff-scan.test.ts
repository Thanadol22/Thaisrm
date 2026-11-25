// สแกนบัตรของวันนี้: สำเร็จ ซ้ำ พร้อมกัน ข้ามงาน ยกเลิก และสิทธิ์ PIN ข้อมูลสมมติในฐาน Local
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import prisma from '@/lib/prisma';
import { formatBangkokDate } from '@/lib/services/dailyCheckinService';

const BASE = 'http://localhost:3000';
const run = Date.now().toString(36);
const A = `TSRMTESTA-${run}`.toUpperCase();
const B = `TSRMTESTB-${run}`.toUpperCase();
const PIN_A = String(Math.floor(700000 + Math.random() * 99999));
const PIN_B = String(Math.floor(800000 + Math.random() * 99999));
const today = new Date(`${formatBangkokDate()}T00:00:00.000Z`);
const day = `d-${today.getUTCDate()}`;
const MAIN = { id: `main-${run}`, name: 'Main Scan', type: 'main', format: 'both', selectedDays: [day] };
const email = (tag: string) => `tsrmtest.scan.${run}.${tag}@gmail.com`;
let tokenA = '';
let tokenB = '';

async function post(path: string, body: unknown, token = '') {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': `10.79.1.${Math.floor(Math.random() * 250)}`, ...(token ? { 'x-staff-token': token } : {}) },
    body: JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as Record<string, any> };
}

async function register(meeting: string, tag: string, status = 'approved', format = 'onsite') {
  await prisma.payment_slips.create({
    data: {
      slip_id: `SLIP-SCAN-${run}-${tag}`, meeting_id: meeting, ticket_code: `TSRM-SCAN-${run}-${tag}`, amount: 5000, slip_url: '/uploads/slips/tsrmtest-none.png', status,
      guest_name: `ทดสอบ สแกน${tag}`, guest_email: email(tag),
      selected_activities: { activities: [MAIN], nameTh: `ทดสอบ สแกน${tag}`, email: email(tag), attendanceType: format },
    },
  });
  await prisma.meeting_attendances.create({
    data: { meeting_id: meeting, attendee_name: `ทดสอบ สแกน${tag}`, attendee_email: email(tag), attendance_status: status === 'approved' ? 'Non-Member' : 'Non-Member-Pending' },
  });
}
const scan = (code: string, token = tokenA) => post('/api/staff/scan', { code }, token);
async function passOf(tag: string) {
  const r = await scan(email(tag));
  return r.json.candidates?.[0]?.passes?.[0] as Record<string, any> | undefined;
}

beforeAll(async () => {
  for (const [meeting_id, staff_code] of [[A, PIN_A], [B, PIN_B]]) {
    await prisma.meetings.create({
      data: { meeting_id, meeting_name: `งานทดสอบสแกน ${meeting_id}`, meeting_date: today, start_date: today, end_date: today, status: 'ongoing', base_price: 5000, staff_code, activities: [MAIN] } as never,
    });
  }
  for (const tag of ['s1', 's2', 's3']) await register(A, tag);
  await register(A, 'online', 'approved', 'online');
  await register(A, 'pending', 'pending');
  await register(B, 'other');
  tokenA = (await post('/api/staff/verify-pin', { pin: PIN_A })).json.token;
  tokenB = (await post('/api/staff/verify-pin', { pin: PIN_B })).json.token;
});
afterAll(async () => {
  for (const meeting_id of [A, B]) {
    await prisma.meeting_daily_checkins.deleteMany({ where: { meeting_id } });
    await prisma.payment_slips.deleteMany({ where: { meeting_id } });
    await prisma.meeting_attendances.deleteMany({ where: { meeting_id } });
    await prisma.meetings.deleteMany({ where: { meeting_id } });
  }
  await prisma.$disconnect();
});

describe('สแกนบัตรของวันนี้', () => {
  it('PIN ได้โทเค็นของงานนั้น และไม่มีโทเค็นใช้ไม่ได้', async () => {
    expect([Boolean(tokenA), Boolean(tokenB)]).toEqual([true, true]);
    expect((await scan('x', '')).status).toBe(401);
    expect((await scan('x', `${tokenA}x`)).status).toBe(401);
  });

  it('สแกนสำเร็จครั้งเดียว ครั้งที่สองแจ้งซ้ำ และสถานะบุคคลทั่วไปคงเดิม', async () => {
    const pass = await passOf('s1');
    expect(pass, 'ต้องมีบัตรของวันนี้').toBeTruthy();
    const row = await prisma.meeting_daily_checkins.findUnique({ where: { id: BigInt(pass!.id ?? pass!.passId) } });
    expect((await scan(row!.daily_qr_token!)).json.status).toBe('success');
    expect((await scan(row!.daily_qr_token!)).json.status).toBe('duplicate');
    const att = await prisma.meeting_attendances.findFirst({ where: { meeting_id: A, attendee_email: email('s1') } });
    expect([att!.attendance_status, Boolean(att!.checkin_time)]).toEqual(['Non-Member', true]);
  });

  it('สแกนบัตรเดียวกันพร้อมกัน 5 เครื่อง สำเร็จเครื่องเดียว', async () => {
    const pass = await passOf('s2');
    const row = await prisma.meeting_daily_checkins.findUnique({ where: { id: BigInt(pass!.id ?? pass!.passId) } });
    const results = await Promise.all(Array.from({ length: 5 }, () => scan(row!.daily_qr_token!)));
    expect(results.filter((r) => r.json.status === 'success')).toHaveLength(1);
    expect(results.filter((r) => r.json.status === 'duplicate')).toHaveLength(4);
  });

  it('บัตรของอีกงานใช้ไม่ได้ ทั้งสแกนและเลือกจากรายชื่อ', async () => {
    const pass = await passOf('s3');
    const id = BigInt(pass!.id ?? pass!.passId);
    const row = await prisma.meeting_daily_checkins.findUnique({ where: { id } });
    expect((await scan(row!.daily_qr_token!, tokenB)).json.status).not.toBe('success');
    expect((await post('/api/staff/checkin', { passId: id.toString(), action: 'checkin' }, tokenB)).status).toBe(404);
    expect((await prisma.meeting_daily_checkins.findUnique({ where: { id } }))!.checkin_status).toBe('pending');
  });

  it('เช็คอินแล้วยกเลิกได้ และเวลาเข้างานถูกล้าง', async () => {
    const pass = await passOf('s3');
    const passId = String(pass!.id ?? pass!.passId);
    expect((await post('/api/staff/checkin', { passId, action: 'checkin' }, tokenA)).json.status).toBe('success');
    expect((await post('/api/staff/checkin', { passId, action: 'undo' }, tokenA)).json.success).toBe(true);
    const att = await prisma.meeting_attendances.findFirst({ where: { meeting_id: A, attendee_email: email('s3') } });
    expect([att!.attendance_status, att!.checkin_time]).toEqual(['Non-Member', null]);
  });

  it('ผู้ลงออนไลน์และผู้ที่ยังไม่อนุมัติไม่มีบัตร', async () => {
    expect(await passOf('online')).toBeUndefined();
    expect(await passOf('pending')).toBeUndefined();
    expect(await prisma.meeting_daily_checkins.count({ where: { meeting_id: A } })).toBe(3);
  });

  it('ยกเลิกรายการหลังออกบัตรแล้ว บัตรใช้ไม่ได้', async () => {
    const pass = await passOf('s3');
    const id = BigInt(pass!.id ?? pass!.passId);
    const row = await prisma.meeting_daily_checkins.findUnique({ where: { id } });
    await prisma.payment_slips.updateMany({ where: { meeting_id: A, guest_email: email('s3') }, data: { status: 'cancelled' } });
    await prisma.meeting_attendances.updateMany({ where: { meeting_id: A, attendee_email: email('s3') }, data: { attendance_status: 'Cancelled' } });
    expect((await scan(row!.daily_qr_token!)).json.status).toBe('invalid');
  });
});
