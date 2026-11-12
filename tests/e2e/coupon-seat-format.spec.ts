// คูปองลดเป็นจำนวนเงิน, บริษัทที่ไม่มีโควต้าเลย, ที่นั่งเวิร์กช็อปเต็ม และการเปลี่ยนรูปแบบหลังลงทะเบียน
// สมาชิกและบริษัทสร้างในฐาน Local โดยตรงด้วยข้อมูลสมมติ (เส้นทางสมัครและเพิ่มบริษัททดสอบแล้วใน signup/group)
import { expect, test, type Browser, type Page } from '@playwright/test';
import { fakePerson, FIXTURES, type FakePerson } from './helpers/data';
import { attachProblems, dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, createActiveMember, createSponsorWithoutQuota, db } from './helpers/db';
import { approveAllPendingFor, loginAsAdmin } from './helpers/admin';
import { latestOtpFor } from '../helpers/mailbox';
import { acceptConsentAndContinue, attachSlipAndConfirm, expectNoPageProblems, fillConferenceGuest, openConferenceForm } from './helpers/flows';

test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);

const MEETING = 'TSRM35';
// รหัสรอบต่อ project (จอคอม/มือถือรันในไฟล์เดียวกัน ชื่อบริษัทและคูปองต้องไม่ซ้ำกัน)
let runId = '';
test.beforeAll(async ({}, testInfo) => {
  runId = `${Date.now().toString(36)}${testInfo.project.name.charAt(0)}`;
  company = {
    name: `บริษัท ทดสอบไม่มีโควต้า ${runId} จำกัด`,
    email: `tsrmtest.sponsor.noquota.${runId}@example.test`,
    contact: 'คุณทดสอบ ไม่มีโควต้า',
  };
  fixedCode = `T35FIX${runId.toUpperCase()}`.slice(0, 20);
});

test.beforeEach(async ({ page }) => {
  await dismissCookieBannerWhenShown(page);
});

type Member = FakePerson & { memberNo: string };

async function seedMember(tag: string): Promise<Member> {
  const p = fakePerson(tag);
  return { ...p, memberNo: await createActiveMember(p) };
}

async function verifyAsSponsor(page: Page, email: string) {
  await page.goto('/login?tab=conference');
  await page.getByRole('button', { name: 'ลงทะเบียนกลุ่มบริษัท' }).click();
  const since = Date.now();
  await page.getByPlaceholder('youremail@example.com').fill(email);
  await page.getByPlaceholder('youremail@example.com').press('Enter');
  await expect(page.getByPlaceholder('XXXXXX')).toBeVisible({ timeout: 20_000 });
  let otp: string | null = null;
  await expect.poll(() => (otp = latestOtpFor(email, since)), { timeout: 20_000 }).not.toBeNull();
  await page.getByPlaceholder('XXXXXX').fill(otp!);
  await page.getByPlaceholder('XXXXXX').press('Enter');
}

/** กรอกผู้ลงทะเบียนคนปัจจุบันในฟอร์มกลุ่ม: สมาชิก (ชื่อถูกดึงจากเลขสมาชิก) หรือบุคคลทั่วไป */
async function fillGroupRow(page: Page, who: Member | FakePerson) {
  if ('memberNo' in who) {
    await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').fill(who.memberNo);
    await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').blur();
    await expect(page.getByPlaceholder('ชื่อ-นามสกุล', { exact: true })).toHaveValue(who.nameTh, { timeout: 15_000 });
  } else {
    await fillConferenceGuest(page, who);
  }
}

/** ส่งฟอร์มกลุ่มแบบชำระภายหลัง คืนข้อความหน้าชำระเงิน */
async function submitGroupPayLater(page: Page, count: number): Promise<string> {
  await page.getByRole('checkbox', { name: /ข้าพเจ้ายืนยันว่าได้รับความยินยอม/ }).check();
  await page.getByRole('button', { name: new RegExp(`ดำเนินการชำระเงินสำหรับ ${count} ท่าน`) }).click();
  await page.waitForURL(/\/payment/, { timeout: 15_000 });
  await page.waitForTimeout(1500);
  const text = await page.locator('main').innerText();
  await page.getByRole('button', { name: /ชำระเงินภายหลัง.*ลงทะเบียนไว้ก่อน/ }).click();
  await page.getByRole('button', { name: /ยืนยันและชำระเงินภายหลัง/ }).click();
  await expect(page.getByText('บันทึกการลงทะเบียนสำหรับบริษัทเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
  return text;
}

const latestGroupSlip = (email: string) =>
  db().payment_slips.findFirst({ where: { guest_email: email }, orderBy: { created_at: 'desc' } });

// ───────────────────────── บริษัทที่ไม่มีโควต้า และคูปองลดเป็นจำนวนเงิน ─────────────────────────

let company = { name: '', email: '', contact: '' };

test('1. บริษัทที่ไม่มีโควต้าและไม่มีคูปอง ลงทะเบียนสมาชิกได้ราคาเต็ม ไม่มีคูปองถูกเติมหรือออกให้', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const sponsor = await createSponsorWithoutQuota(company);
  const m = await seedMember('nq1');

  await verifyAsSponsor(page, company.email);
  await expect(page.getByText(company.name).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2000);
  const couponBox = page.getByPlaceholder('กรอกคูปองบริษัท').first();
  if (await couponBox.count()) await expect(couponBox).toHaveValue('');
  await expect(page.getByText(/ไม่ถูกต้องหรือหมดอายุ|ไม่ตรงกับรอบการประชุม|ถูกปิดการใช้งาน/)).toHaveCount(0);

  await fillGroupRow(page, m);
  const paymentText = await submitGroupPayLater(page, 1);
  await testInfo.attach('payment-text', { body: paymentText, contentType: 'text/plain' });

  const slip = await latestGroupSlip(company.email);
  expect(slip?.amount).toBe(4000);
  expect(slip?.slip_url).toBe('PAY_LATER');
  expect(await db().coupons.count({ where: { company_name: company.name } })).toBe(0);
  expect(await db().sponsor_quotas.count({ where: { sponsor_id: sponsor.id } })).toBe(0);
  expect(await db().coupon_usages.count({ where: { slip_id: slip!.slip_id } })).toBe(0);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

let fixedCode = '';

test('2. แอดมินออกคูปองลด 1,000 บาท 2 สิทธิ์ให้บริษัทที่ไม่มีโควต้า ใช้กับสมาชิก 1 บุคคลทั่วไป 1: ลดเฉพาะสมาชิก', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await loginAsAdmin(page);
  // ชนิดที่ไม่มีในระบบต้องถูกปฏิเสธ (มีแค่ฟรีกับลดเป็นจำนวนเงิน)
  const bad = await page.request.post('/api/coupons', {
    data: { code: `${fixedCode}X`, company_name: company.name, meeting_id: MEETING, discount_type: 'percentage', discount_value: 10, max_uses: 2 },
  });
  expect(bad.status()).toBe(400);
  const created = await page.request.post('/api/coupons', {
    data: { code: fixedCode, company_name: company.name, meeting_id: MEETING, discount_type: 'fixed', discount_value: 1000, max_uses: 2 },
  });
  expect(created.ok()).toBeTruthy();
  await page.context().clearCookies();

  const m = await seedMember('fx2');
  const guest = fakePerson('fx2g');
  await verifyAsSponsor(page, company.email);
  const couponBox = page.getByPlaceholder('กรอกคูปองบริษัท').first();
  await expect(couponBox).toHaveValue(fixedCode, { timeout: 20_000 });
  await expect(page.getByText(/ส่วนลด 1,000 บาท/).first()).toBeVisible({ timeout: 15_000 });

  await fillGroupRow(page, m);
  await page.getByRole('button', { name: 'เพิ่มผู้ลงทะเบียน' }).click();
  await fillGroupRow(page, guest);
  const paymentText = await submitGroupPayLater(page, 2);
  await testInfo.attach('payment-text', { body: paymentText, contentType: 'text/plain' });
  expect(paymentText).toContain('8,000');

  const slip = await latestGroupSlip(company.email);
  expect(slip?.amount).toBe(4000 - 1000 + 5000);
  const usages = await db().coupon_usages.findMany({ where: { slip_id: slip!.slip_id } });
  expect(usages).toHaveLength(1);
  expect(usages[0].member_no).toBe(m.memberNo);
  expect(Number(usages[0].discount_applied)).toBe(1000);
  const used = await db().coupons.findUnique({ where: { code: fixedCode } });
  expect(used?.used_count).toBe(1);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('3. บริษัทเดิมลงรอบถัดไป ยังใช้สิทธิ์คูปองลดเป็นเงินที่เหลือ 1 สิทธิ์ได้', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const m = await seedMember('fx3');
  await verifyAsSponsor(page, company.email);
  await expect(page.getByText(company.name).first()).toBeVisible({ timeout: 20_000 });
  const couponBox = page.getByPlaceholder('กรอกคูปองบริษัท').first();
  await expect(couponBox).not.toHaveValue('', { timeout: 20_000 });
  const code = await couponBox.inputValue();
  await testInfo.attach('coupons', {
    body: JSON.stringify(await db().coupons.findMany({ where: { company_name: company.name }, select: { code: true, is_active: true, used_count: true, max_uses: true } }), null, 2),
    contentType: 'application/json',
  });

  await fillGroupRow(page, m);
  const paymentText = await submitGroupPayLater(page, 1);
  await testInfo.attach('payment-text', { body: paymentText, contentType: 'text/plain' });
  const slip = await latestGroupSlip(company.email);
  expect(slip?.amount).toBe(3000);
  expect(slip?.ref_no ?? '').not.toBeNull();
  const usages = await db().coupon_usages.findMany({ where: { slip_id: slip!.slip_id } });
  expect(usages).toHaveLength(1);
  // ใช้ครบ 2 สิทธิ์แล้ว ต้องไม่เหลือคูปองที่ยังใช้ได้
  const all = await db().coupons.findMany({ where: { company_name: company.name } });
  expect(all.reduce((s, c) => s + c.used_count, 0)).toBe(2);
  expect(all.filter((c) => c.is_active && c.used_count < c.max_uses)).toHaveLength(0);
  expect(code).toBeTruthy();

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('4. คูปองลดเป็นเงินกับสมาชิกที่ลงเฉพาะเวิร์กช็อป: จ่ายเต็มราคาและคูปองยังไม่ถูกใช้', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const ws = {
    name: `บริษัท ทดสอบคูปองเวิร์กช็อป ${runId} จำกัด`,
    email: `tsrmtest.sponsor.wsfix.${runId}@example.test`,
    contact: 'คุณทดสอบ เวิร์กช็อป',
  };
  await createSponsorWithoutQuota(ws);
  const code = `T35WS${runId.toUpperCase()}`.slice(0, 20);
  await db().coupons.create({ data: { code, company_name: ws.name, meeting_id: MEETING, discount_type: 'fixed', discount_value: 1000, max_uses: 1 } });
  const m = await seedMember('fx4');
  // รายการทดสอบรอบก่อน ๆ ใช้ที่นั่งเวิร์กช็อปจริงจนเต็มได้ ตั้งให้เหลือที่ก่อน (คืนค่าเดิมตอนจบไฟล์)
  await setWorkshopSeatsLeft(page, 10);

  await verifyAsSponsor(page, ws.email);
  await expect(page.getByPlaceholder('กรอกคูปองบริษัท').first()).toHaveValue(code, { timeout: 20_000 });
  await fillGroupRow(page, m);
  // เลือกเวิร์กช็อป แล้วเอาการประชุมหลักออก
  await page.getByRole('button', { name: /precongress/ }).first().click();
  await page.getByRole('button', { name: /หลักสูตรหลัก.*main/ }).first().click();
  await page.screenshot({ path: testInfo.outputPath('ws-only.png'), fullPage: true });
  const paymentText = await submitGroupPayLater(page, 1);
  await testInfo.attach('payment-text', { body: paymentText, contentType: 'text/plain' });

  const slip = await latestGroupSlip(ws.email);
  const person = (slip!.selected_activities as any).attendees[0];
  await testInfo.attach('person', { body: JSON.stringify({ amount: slip!.amount, person }, null, 2), contentType: 'application/json' });
  expect((person.selectedActivities || person.activities || []).map((a: any) => a.name)).toEqual(['precongress']);
  const coupon = await db().coupons.findUnique({ where: { code } });
  const usages = await db().coupon_usages.count({ where: { slip_id: slip!.slip_id } });
  // ผู้ใช้กำหนด 12 พ.ย. 2026: คูปองลดเป็นเงินผูกกับการประชุมหลัก ลงเฉพาะเวิร์กช็อปจ่ายเต็มและไม่ใช้สิทธิ์
  expect(slip!.amount).toBe(3500);
  expect(coupon?.used_count).toBe(0);
  expect(usages).toBe(0);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

// ───────────────────────── ที่นั่งเวิร์กช็อปเต็ม ─────────────────────────

let originalActivities: unknown = null;

async function workshopSeatsFromForm(page: Page) {
  const res = await page.request.get('/api/meetings?action=latest');
  const data = (await res.json()).data;
  return (data?.activities as any[]).find((a) => a.type === 'workshop');
}

/** ตั้งจำนวนที่นั่งเวิร์กช็อปให้เหลือ `left` ที่ แล้วรอจนหน้าเว็บเห็นค่าใหม่ (ข้อมูลงานแคช 30 วินาที) */
async function setWorkshopSeatsLeft(page: Page, left: number) {
  const meeting = await db().meetings.findUnique({ where: { meeting_id: MEETING }, select: { activities: true } });
  originalActivities ??= meeting!.activities;
  const before = await workshopSeatsFromForm(page);
  const used = Number(before.usedSeats ?? 0);
  const acts = (meeting!.activities as any[]).map((a) => (a.type === 'workshop' ? { ...a, maxSeats: used + left } : a));
  await db().meetings.update({ where: { meeting_id: MEETING }, data: { activities: acts } });
  await expect.poll(async () => (await workshopSeatsFromForm(page))?.remainingSeats, { timeout: 60_000, intervals: [3000] }).toBe(left);
}

async function restoreWorkshopSeats() {
  if (originalActivities) {
    await db().meetings.update({ where: { meeting_id: MEETING }, data: { activities: originalActivities as any } });
    originalActivities = null;
  }
}

/** บุคคลทั่วไปลงเวิร์กช็อปที่งานจนถึงปุ่มยืนยันชำระเงิน (ยังไม่กด) */
async function guestToPaymentWithWorkshop(page: Page, p: FakePerson) {
  await openConferenceForm(page);
  await fillConferenceGuest(page, p);
  await page.getByRole('button', { name: /precongress/ }).first().click();
  await acceptConsentAndContinue(page);
  await page.waitForURL(/\/payment/);
  await page.getByText('คลิกที่นี่เพื่อแนบสลิปหลักฐานการโอนเงิน').click();
  await page.locator('input[type=file]').last().setInputFiles(FIXTURES.slip);
  await page.getByRole('button', { name: 'ยืนยันสลิป' }).click();
}

async function newGuestPage(browser: Browser) {
  const ctx = await browser.newContext({ ...test.info().project.use });
  const p = await ctx.newPage();
  await dismissCookieBannerWhenShown(p);
  return p;
}

const workshopSlipsOf = (email: string) =>
  db().payment_slips.count({ where: { guest_email: { equals: email, mode: 'insensitive' }, status: { in: ['pending', 'approved'] } } });

test('5. ที่นั่งเหลือ 1: คนที่ส่งก่อนได้ที่ คนที่เปิดฟอร์มค้างไว้แล้วส่งทีหลังถูกปฏิเสธ และคนใหม่เลือกเวิร์กช็อปไม่ได้', async ({ page, browser }, testInfo) => {
  const problems = watchProblems(page);
  await setWorkshopSeatsLeft(page, 1);
  const a = fakePerson('seatA');
  const b = fakePerson('seatB');
  const pageB = await newGuestPage(browser);
  try {
    // B เปิดฟอร์มและเลือกเวิร์กช็อปตอนยังมีที่ แล้วค้างไว้ที่หน้าชำระเงิน
    await guestToPaymentWithWorkshop(pageB, b);
    // A ลงและส่งก่อน
    await guestToPaymentWithWorkshop(page, a);
    await page.getByRole('button', { name: /ยืนยันการชำระเงิน/ }).click();
    await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({ timeout: 30_000 });
    expect(await workshopSlipsOf(a.email)).toBe(1);

    // B กดยืนยันทีหลัง: เซิร์ฟเวอร์ต้องปฏิเสธเพราะที่นั่งเต็ม ไม่บันทึกรายการ
    const resB = pageB.waitForResponse('**/api/meetings/*/register');
    await pageB.getByRole('button', { name: /ยืนยันการชำระเงิน/ }).click();
    const rb = await resB;
    const bodyB = await rb.json();
    await testInfo.attach('late-submit', { body: JSON.stringify({ status: rb.status(), bodyB }, null, 2), contentType: 'application/json' });
    expect(rb.ok()).toBeFalsy();
    expect(String(bodyB.error)).toMatch(/ที่นั่ง/);
    await expect(pageB.getByText(/ที่นั่ง/).first()).toBeVisible({ timeout: 15_000 });
    expect(await workshopSlipsOf(b.email)).toBe(0);

    // คนใหม่เปิดฟอร์ม: เวิร์กช็อปแสดงเต็มและกดเลือกไม่ได้
    await expect.poll(async () => (await workshopSeatsFromForm(page))?.remainingSeats, { timeout: 60_000, intervals: [3000] }).toBe(0);
    // ใช้หน้าต่างใหม่ เพราะข้อมูลงานตอบ stale-while-revalidate=60 เบราว์เซอร์เดิมอาจแสดงค่าเก่าได้ถึง 1 นาที (เซิร์ฟเวอร์ยังกันที่นั่งเกินตอนส่ง)
    const pageC = await newGuestPage(browser);
    try {
      await openConferenceForm(pageC);
      await fillConferenceGuest(pageC, fakePerson('seatC'));
      await expect(pageC.getByText('ที่นั่งเต็มแล้ว').first()).toBeVisible({ timeout: 15_000 });
      await expect(pageC.getByRole('button', { name: /precongress/ }).first()).toBeDisabled();
      await pageC.screenshot({ path: testInfo.outputPath('workshop-full.png'), fullPage: true });
    } finally {
      await pageC.context().close();
    }
  } finally {
    await pageB.context().close();
  }

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('6. ที่นั่งเหลือ 1 แล้วสองคนกดยืนยันพร้อมกัน: ได้ที่นั่งคนเดียว', async ({ page, browser }, testInfo) => {
  const problems = watchProblems(page);
  await setWorkshopSeatsLeft(page, 1);
  const a = fakePerson('raceA');
  const b = fakePerson('raceB');
  const pageB = await newGuestPage(browser);
  try {
    await guestToPaymentWithWorkshop(page, a);
    await guestToPaymentWithWorkshop(pageB, b);
    const [ra, rb] = await Promise.all([
      page.waitForResponse('**/api/meetings/*/register'),
      pageB.waitForResponse('**/api/meetings/*/register'),
      page.getByRole('button', { name: /ยืนยันการชำระเงิน/ }).click(),
      pageB.getByRole('button', { name: /ยืนยันการชำระเงิน/ }).click(),
    ]);
    const statuses = [ra.status(), rb.status()];
    await testInfo.attach('race', { body: JSON.stringify(statuses), contentType: 'application/json' });
    expect(statuses.filter((s) => s < 300)).toHaveLength(1);
    expect((await workshopSlipsOf(a.email)) + (await workshopSlipsOf(b.email))).toBe(1);
    expect((await workshopSeatsFromForm(page))?.remainingSeats).toBe(0);
  } finally {
    await pageB.context().close();
    await restoreWorkshopSeats();
  }

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

// ───────────────────────── เปลี่ยนรูปแบบหลังลงทะเบียน ─────────────────────────

async function registerMemberOnsite(page: Page, memberNo: string) {
  await openConferenceForm(page);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').fill(memberNo);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').blur();
  await expect(page.getByText(/พบข้อมูลสมาชิก/).first()).toBeVisible({ timeout: 15_000 });
  await acceptConsentAndContinue(page);
  await attachSlipAndConfirm(page);
  await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({ timeout: 30_000 });
}

async function openChangeFormat(page: Page, query: string) {
  await openConferenceForm(page);
  await page.getByRole('button', { name: 'แจ้งเปลี่ยนรูปแบบ' }).first().click();
  await page.getByPlaceholder('0001, 1217 หรือ youremail@example.com').fill(query);
  await page.getByRole('button', { name: 'ค้นหา', exact: true }).click();
}

const mainFormatsOf = async (memberNo: string) => {
  const slips = await db().payment_slips.findMany({ where: { member_no: memberNo, status: 'approved' } });
  return slips
    .map((s) => s.selected_activities as any)
    .filter((p) => !p?.isFormatChange && p?.type !== 'membership_registration')
    .map((p) => ({ attendanceType: p.attendanceType, main: (p.activities || []).find((a: any) => a.type === 'main' || a.name === 'main')?.format }));
};

test('7. สมาชิกลงที่งานแล้วแจ้งเปลี่ยนเป็นออนไลน์: ค่าธรรมเนียมตามที่ตั้งไว้ ส่งซ้ำไม่ได้ และหลังอนุมัติเป็นออนไลน์', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const m = await seedMember('chg7');
  await registerMemberOnsite(page, m.memberNo);
  await loginAsAdmin(page);
  expect(await approveAllPendingFor(page, m.nameTh)).toBe(1);
  await page.context().clearCookies();
  expect(await mainFormatsOf(m.memberNo)).toEqual([{ attendanceType: 'onsite', main: 'onsite' }]);

  await openChangeFormat(page, m.memberNo);
  await expect(page.getByText(m.nameTh).first()).toBeVisible({ timeout: 15_000 });
  const modal = page.locator('div.fixed.inset-0').filter({ has: page.getByPlaceholder('0001, 1217 หรือ youremail@example.com') });
  // ค่าธรรมเนียมที่แสดงต้องตรงกับการตั้งค่างาน
  const meeting = await db().meetings.findUnique({ where: { meeting_id: MEETING } });
  const fee = Number(meeting!.change_format_fee);
  await expect(modal.getByText(fee.toLocaleString('en-US')).first()).toBeVisible();
  await expect(modal.getByText(`ยอด ${fee.toLocaleString('en-US')} บาท`)).toBeVisible();
  await page.getByRole('button', { name: /เปลี่ยนเป็น ออนไลน์/ }).click();
  await page.locator('#change-format-upload-input').setInputFiles(FIXTURES.slip);
  await page.screenshot({ path: testInfo.outputPath('change-format.png'), fullPage: true });
  await page.getByRole('button', { name: /ยืนยันส่งคำขอเปลี่ยนเป็น/ }).click();
  await expect(page.getByText(/ส่งคำขอ.*สำเร็จ|ได้รับคำขอ/).first()).toBeVisible({ timeout: 30_000 });

  const change = await db().payment_slips.findFirst({ where: { member_no: m.memberNo, status: 'pending' }, orderBy: { created_at: 'desc' } });
  const payload = change!.selected_activities as any;
  expect(payload.isFormatChange).toBe(true);
  expect(payload.originalFormat).toBe('onsite');
  expect(payload.targetFormat).toBe('online');
  expect(change!.amount).toBe(fee);
  expect(change!.slip_url).toMatch(/blob\.vercel-storage\.com/);

  // ส่งคำขอซ้ำระหว่างรอตรวจ: ต้องถูกปฏิเสธ
  const dup = await page.request.post(`/api/meetings/${MEETING}/change-format`, {
    data: { memberNo: m.memberNo, originalFormat: 'onsite', targetFormat: 'online', slipUrl: change!.slip_url },
  });
  expect(dup.status()).toBe(400);
  expect((await dup.json()).error).toMatch(/รอแอดมินตรวจสอบ|รูปแบบปัจจุบัน/);

  await loginAsAdmin(page);
  expect(await approveAllPendingFor(page, m.nameTh)).toBe(1);
  await expect.poll(() => mainFormatsOf(m.memberNo), { timeout: 15_000 }).toEqual([{ attendanceType: 'online', main: 'online' }]);
  const view = (await (await page.request.get(`/api/admin/attendees?meetingId=${MEETING}`)).json()).data.find((a: any) => a.email?.toLowerCase() === m.email.toLowerCase());
  expect(view?.attendanceType).toBe('online');

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('8. แจ้งเปลี่ยนรูปแบบ: บุคคลทั่วไปและผู้ที่ยังไม่ได้ลงทะเบียนถูกปฏิเสธ', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  // สมาชิกที่ยังไม่ได้ลงทะเบียนงานนี้
  const notRegistered = await seedMember('chg8');
  await openChangeFormat(page, notRegistered.memberNo);
  await expect(page.getByText(/ไม่พบข้อมูลการลงทะเบียน/).first()).toBeVisible({ timeout: 15_000 });
  const forged = await page.request.post(`/api/meetings/${MEETING}/change-format`, {
    data: { memberNo: notRegistered.memberNo, originalFormat: 'onsite', targetFormat: 'online', slipUrl: 'https://example.invalid/x.png' },
  });
  expect(forged.status()).toBe(403);

  // บุคคลทั่วไปที่ลงทะเบียนแล้ว ค้นหาด้วยอีเมล
  const guest = fakePerson('chg8g');
  await openConferenceForm(page);
  await fillConferenceGuest(page, guest);
  await acceptConsentAndContinue(page);
  await attachSlipAndConfirm(page);
  await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({ timeout: 30_000 });
  await openChangeFormat(page, guest.email);
  await expect(page.getByText(/สงวนสิทธิ์เฉพาะสมาชิก/).first()).toBeVisible({ timeout: 15_000 });

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

// ───────────────────────── รอบ 3: กรณีเพิ่ม ─────────────────────────

test('9. คูปองลดเป็นเงินเหลือ 1 สิทธิ์ ตัวแทนบริษัทสองเครื่องกดยืนยันพร้อมกัน: ได้ส่วนลดรายการเดียว สิทธิ์ไม่เกิน', async ({ page, browser }, testInfo) => {
  const problems = watchProblems(page);
  const race = {
    name: `บริษัท ทดสอบคูปองพร้อมกัน ${runId} จำกัด`,
    email: `tsrmtest.sponsor.race.${runId}@example.test`,
    contact: 'คุณทดสอบ พร้อมกัน',
  };
  await createSponsorWithoutQuota(race);
  const code = `T35RC${runId.toUpperCase()}`.slice(0, 20);
  await db().coupons.create({ data: { code, company_name: race.name, meeting_id: MEETING, discount_type: 'fixed', discount_value: 1000, max_uses: 1 } });
  const [m1, m2] = [await seedMember('rc1'), await seedMember('rc2')];
  const pageB = await newGuestPage(browser);
  try {
    for (const [pg, m] of [[page, m1], [pageB, m2]] as const) {
      await verifyAsSponsor(pg, race.email);
      await expect(pg.getByPlaceholder('กรอกคูปองบริษัท').first()).toHaveValue(code, { timeout: 20_000 });
      await fillGroupRow(pg, m);
      await pg.getByRole('checkbox', { name: /ข้าพเจ้ายืนยันว่าได้รับความยินยอม/ }).check();
      await pg.getByRole('button', { name: /ดำเนินการชำระเงินสำหรับ 1 ท่าน/ }).click();
      await pg.waitForURL(/\/payment/, { timeout: 15_000 });
      await pg.getByRole('button', { name: /ชำระเงินภายหลัง.*ลงทะเบียนไว้ก่อน/ }).click();
    }
    const [ra, rb] = await Promise.all([
      page.waitForResponse('**/api/meetings/*/register'),
      pageB.waitForResponse('**/api/meetings/*/register'),
      page.getByRole('button', { name: /ยืนยันและชำระเงินภายหลัง/ }).click(),
      pageB.getByRole('button', { name: /ยืนยันและชำระเงินภายหลัง/ }).click(),
    ]);
    await testInfo.attach('race', { body: JSON.stringify([ra.status(), await ra.json(), rb.status(), await rb.json()], null, 2), contentType: 'application/json' });
    const slips = await db().payment_slips.findMany({ where: { guest_email: race.email } });
    const discounted = slips.filter((x) => x.amount < 4000);
    expect(discounted).toHaveLength(1);
    const all = await db().coupons.findMany({ where: { company_name: race.name } });
    expect(all.reduce((sum, c) => sum + c.used_count, 0)).toBe(1);
    expect(all.every((c) => c.used_count <= c.max_uses)).toBe(true);
  } finally {
    await pageB.context().close();
  }
  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('10. แอดมินปฏิเสธสลิปรายบุคคลที่ลงเวิร์กช็อป: ที่นั่งคืนให้คนถัดไปลงได้', async ({ page, browser }, testInfo) => {
  const problems = watchProblems(page);
  await setWorkshopSeatsLeft(page, 1);
  const a = fakePerson('rejA');
  await guestToPaymentWithWorkshop(page, a);
  await page.getByRole('button', { name: /ยืนยันการชำระเงิน/ }).click();
  await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({ timeout: 30_000 });
  const slipA = await db().payment_slips.findFirst({ where: { guest_email: { equals: a.email, mode: 'insensitive' } } });

  await loginAsAdmin(page);
  const rej = await page.request.post('/api/admin/slips', { data: { slipId: slipA!.slip_id, action: 'reject', notes: 'สลิปไม่ชัด (ทดสอบ)', rejectType: 'slip' } });
  expect(rej.ok()).toBeTruthy();
  await page.context().clearCookies();
  await expect.poll(async () => (await workshopSeatsFromForm(page))?.remainingSeats, { timeout: 60_000, intervals: [3000] }).toBe(1);

  const pageB = await newGuestPage(browser);
  try {
    const b = fakePerson('rejB');
    await guestToPaymentWithWorkshop(pageB, b);
    await pageB.getByRole('button', { name: /ยืนยันการชำระเงิน/ }).click();
    await expect(pageB.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({ timeout: 30_000 });
    expect(await workshopSlipsOf(b.email)).toBe(1);
  } finally {
    await pageB.context().close();
  }
  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('11. สมาชิกลงออนไลน์แล้วขอเปลี่ยนเป็นที่งาน แอดมินปฏิเสธคำขอ: ยังเป็นออนไลน์ และส่งคำขอใหม่ได้', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const m = await seedMember('chg11');
  await openConferenceForm(page);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').fill(m.memberNo);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').blur();
  await expect(page.getByText(/พบข้อมูลสมาชิก/).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /เข้าร่วมออนไลน์/ }).first().click();
  await acceptConsentAndContinue(page);
  await attachSlipAndConfirm(page);
  await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({ timeout: 30_000 });
  await loginAsAdmin(page);
  expect(await approveAllPendingFor(page, m.nameTh)).toBe(1);
  await page.context().clearCookies();

  await openChangeFormat(page, m.memberNo);
  await expect(page.getByText(m.nameTh).first()).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: /เปลี่ยนเป็น ที่งาน/ }).click();
  await page.locator('#change-format-upload-input').setInputFiles(FIXTURES.slip);
  await page.getByRole('button', { name: /ยืนยันส่งคำขอเปลี่ยนเป็น/ }).click();
  await expect(page.getByText(/ส่งคำขอ.*สำเร็จ|ได้รับคำขอ/).first()).toBeVisible({ timeout: 30_000 });
  const change = await db().payment_slips.findFirst({ where: { member_no: m.memberNo, status: 'pending' }, orderBy: { created_at: 'desc' } });
  expect((change!.selected_activities as any).targetFormat).toBe('onsite');

  await loginAsAdmin(page);
  const rej = await page.request.post('/api/admin/slips', { data: { slipId: change!.slip_id, action: 'reject', notes: 'สลิปไม่ถูกต้อง (ทดสอบ)', rejectType: 'slip' } });
  expect(rej.ok()).toBeTruthy();
  expect(await mainFormatsOf(m.memberNo)).toEqual([{ attendanceType: 'online', main: 'online' }]);
  await page.context().clearCookies();

  // คำขอเดิมถูกปฏิเสธแล้ว ต้องส่งคำขอใหม่ได้
  await openChangeFormat(page, m.memberNo);
  await expect(page.getByText(m.nameTh).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/อยู่ระหว่างรอการตรวจสอบ/)).toHaveCount(0);
  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

// ───────────────────────── รอบ 5: กรณีเพิ่ม ─────────────────────────

async function sponsorWithCoupon(tag: string, coupon: { discount_value: number; max_uses: number; expire_date?: Date }) {
  const c = {
    name: `บริษัท ทดสอบ${tag} ${runId} จำกัด`,
    email: `tsrmtest.sponsor.${tag}.${runId}@example.test`,
    contact: `คุณทดสอบ ${tag}`,
  };
  await createSponsorWithoutQuota(c);
  const code = `T35${tag.toUpperCase()}${runId.toUpperCase()}`.slice(0, 20);
  await db().coupons.create({ data: { code, company_name: c.name, meeting_id: MEETING, discount_type: 'fixed', ...coupon } });
  return { ...c, code };
}

test('12. คูปองลดเป็นเงินหมดอายุแล้ว: แจ้งว่าใช้ไม่ได้ ลงทะเบียนได้ราคาเต็ม และคูปองไม่ถูกใช้', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const yesterday = new Date(Date.now() - 2 * 86_400_000);
  const c = await sponsorWithCoupon('exp', { discount_value: 1000, max_uses: 2, expire_date: yesterday });
  const m = await seedMember('exp');
  await verifyAsSponsor(page, c.email);
  await expect(page.getByText(c.name).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: testInfo.outputPath('expired-coupon.png'), fullPage: true });
  await expect(page.getByText(/ส่วนลด 1,000 บาท/)).toHaveCount(0);

  await fillGroupRow(page, m);
  await submitGroupPayLater(page, 1);
  const slip = await latestGroupSlip(c.email);
  expect(slip?.amount).toBe(4000);
  expect((await db().coupons.findUnique({ where: { code: c.code } }))?.used_count).toBe(0);
  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('13. คูปองลด 5,000 บาท 1 สิทธิ์ กลุ่มสมาชิก 2 คน: ลงทะเบียนสำเร็จ ส่วนลดได้คนเดียวตามสิทธิ์', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const c = await sponsorWithCoupon('big', { discount_value: 5000, max_uses: 1 });
  const [m1, m2] = [await seedMember('big1'), await seedMember('big2')];
  await verifyAsSponsor(page, c.email);
  await expect(page.getByPlaceholder('กรอกคูปองบริษัท').first()).toHaveValue(c.code, { timeout: 20_000 });
  await fillGroupRow(page, m1);
  await page.getByRole('button', { name: 'เพิ่มผู้ลงทะเบียน' }).click();
  await fillGroupRow(page, m2);
  const paymentText = await submitGroupPayLater(page, 2);
  await testInfo.attach('payment-text', { body: paymentText, contentType: 'text/plain' });

  const slip = await latestGroupSlip(c.email);
  // คนแรกได้ฟรีการประชุมหลัก (ลด 4,000) คนที่สองไม่มีสิทธิ์เหลือ จ่ายเต็ม
  expect(slip?.amount).toBe(4000);
  const coupon = await db().coupons.findUnique({ where: { code: c.code } });
  expect(coupon?.used_count).toBe(1);
  expect(await db().coupon_usages.count({ where: { slip_id: slip!.slip_id } })).toBe(1);
  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test.afterAll(async () => {
  await restoreWorkshopSeats();
  await closeDb();
});
