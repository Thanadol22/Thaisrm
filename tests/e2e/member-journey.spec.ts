// เส้นทางสมาชิกใหม่ทั้งเส้น: สมัครสมาชิก → แอดมินอนุมัติในหน้าแอดมิน → สมาชิกใช้เลขสมาชิกลงทะเบียนประชุม
import { expect, test } from '@playwright/test';
import { fakePerson } from './helpers/data';
import { attachProblems, dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, db, findMembershipSlipsFor } from './helpers/db';
import { loginAsAdmin } from './helpers/admin';
import {
  acceptConsentAndContinue,
  attachSlipAndConfirm,
  expectNoPageProblems,
  fillSignupApplicant,
  openConferenceForm,
  submitSignupForm,
} from './helpers/flows';

test.describe.configure({ mode: 'serial' });

const person = fakePerson('journey');
let memberNo = '';

test.beforeEach(async ({ page }) => {
  await dismissCookieBannerWhenShown(page);
});

test('1. สมัครสมาชิกตำแหน่ง Embryologist', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await page.goto('/signup');
  await fillSignupApplicant(page, person, '3 Embryologist');
  await submitSignupForm(page);
  await attachSlipAndConfirm(page);
  await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('2. แอดมินค้นหาใบสมัครแล้วกดอนุมัติ ระบบออกเลขสมาชิก', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await loginAsAdmin(page);
  // หลังล็อกอิน ตัวนับสลิปรอตรวจสอบบนเมนูต้องตรงกับฐานข้อมูล (เคยค้างเป็น 0 เพราะโหลดก่อนล็อกอิน)
  const pendingInDb = await db().payment_slips.count({ where: { status: 'pending' } });
  await expect(page.getByText('สลิปรอตรวจสอบ:').locator('..')).toContainText(`${pendingInDb} รายการ`, { timeout: 20_000 });
  await page.getByRole('button', { name: 'ตรวจสอบการชำระเงิน' }).click();
  await page.getByPlaceholder(/ค้นหาชื่อ, เลขสมาชิก/).fill(person.nameTh);

  const card = page.locator('div', { has: page.getByRole('heading', { name: person.nameTh }) })
    .filter({ has: page.getByRole('button', { name: 'อนุมัติ', exact: true }) }).last();
  await expect(card.getByText('คำขอสมัครสมาชิกใหม่')).toBeVisible({ timeout: 20_000 });
  await card.getByRole('button', { name: 'อนุมัติ', exact: true }).click();

  const toast = page.getByRole('status').filter({ hasText: /อนุมัติสิทธิ์และสร้างบัญชีสมาชิกเรียบร้อยแล้ว/ });
  await expect(toast).toBeVisible({ timeout: 30_000 });
  // ข้อความแจ้งต้องขึ้นจุดเดียว ไม่ซ้อนกันสองกล่อง
  await expect(page.getByText(/อนุมัติสิทธิ์และสร้างบัญชีสมาชิกเรียบร้อยแล้ว/)).toHaveCount(1);
  memberNo = (await toast.textContent())?.match(/รหัสสมาชิก:\s*([0-9A-Za-z-]+)/)?.[1] ?? '';
  await page.screenshot({ path: testInfo.outputPath('approved.png') });

  const member = await db().member.findFirst({ where: { email: { equals: person.email, mode: 'insensitive' } } });
  expect(member, 'ต้องมีแถวสมาชิกหลังอนุมัติ').not.toBeNull();
  expect(member!.member_no).toBe(memberNo);
  expect(member!.member_no).toMatch(/^\d{4,}$/);
  expect(member!.fullNameTh).toBe(person.nameTh);
  const [slip] = await findMembershipSlipsFor(person.email);
  expect(slip.status).toBe('approved');

  // อีเมลแจ้งอนุมัติต้องไปที่ sink (เฉพาะผู้สมัคร)
  await expect.poll(async () => (await import('../helpers/mailbox')).mailsTo(person.email).length, { timeout: 20_000 }).toBeGreaterThan(0);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('3. สมาชิกกรอกเลขสมาชิก ระบบดึงข้อมูล เลือกออนไลน์ได้ และได้ราคาสมาชิก', async ({ page }, testInfo) => {
  test.skip(!memberNo, 'ไม่ได้เลขสมาชิกจากขั้นก่อน');
  const problems = watchProblems(page);
  await openConferenceForm(page);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').fill(memberNo);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').blur();

  await expect(page.getByPlaceholder('ชื่อ-นามสกุล', { exact: true })).toHaveValue(person.nameTh, { timeout: 15_000 });
  const online = page.getByRole('button', { name: /เข้าร่วมออนไลน์/ }).first();
  await expect(online).toBeEnabled();
  await online.click();
  await page.screenshot({ path: testInfo.outputPath('member-form.png'), fullPage: true });

  await acceptConsentAndContinue(page);
  await page.waitForURL(/\/payment/);
  await expect(page.getByText('ราคาสมาชิก').first()).toBeVisible();
  const shownTotal = Number((await page.getByText('ยอดที่ต้องชำระ:').locator('xpath=../..').innerText()).match(/([\d,]+)\s*บาท/)?.[1].replace(/,/g, ''));
  await page.screenshot({ path: testInfo.outputPath('member-payment.png'), fullPage: true });
  await attachSlipAndConfirm(page);
  await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('ระบบบันทึกการลงทะเบียนของท่านเรียบร้อยแล้ว')).toBeVisible();

  const conferenceSlips = async () =>
    (await db().payment_slips.findMany({ where: { member_no: memberNo } }))
      .filter((s) => (s.selected_activities as { type?: string } | null)?.type === 'conference_individual_registration');
  await expect.poll(async () => (await conferenceSlips()).length, { timeout: 15_000 }).toBe(1);
  const conference = await conferenceSlips();
  expect(conference[0].status).toBe('pending');
  expect(conference[0].is_member).toBe(true);
  expect(conference[0].amount).toBe(shownTotal);
  await testInfo.attach('slip', { body: JSON.stringify(conference[0].selected_activities), contentType: 'application/json' });

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('4. ลงทะเบียนซ้ำด้วยเลขสมาชิกเดิม เลือกได้เฉพาะกิจกรรมที่ยังไม่ลง แล้วชำระเฉพาะเวิร์กช็อป', async ({ page }, testInfo) => {
  test.skip(!memberNo, 'ไม่ได้เลขสมาชิกจากขั้นก่อน');
  const problems = watchProblems(page);
  await openConferenceForm(page);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').fill(memberNo);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').blur();
  await expect(page.getByText(/ผู้ลงทะเบียนท่านนี้ลงทะเบียนงานประชุมนี้ไว้แล้ว รหัส/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/ลงไว้แล้ว: .*main รอตรวจสอบ/)).toBeVisible();
  // หลักสูตรหลักที่ลงไว้แล้วต้องเลือกซ้ำไม่ได้
  await expect(page.getByRole('button', { name: /หลักสูตรหลัก/ })).toHaveCount(0);

  await page.getByRole('button', { name: /เวิร์กช็อป/ }).first().click();
  await page.screenshot({ path: testInfo.outputPath('addon-form.png'), fullPage: true });
  await acceptConsentAndContinue(page);
  await page.waitForURL(/\/payment/);
  const readTotal = async () => (await page.getByText('ยอดที่ต้องชำระ:').locator('xpath=../..').innerText()).replace(/\s+/g, ' ');
  const early = await readTotal();
  await page.waitForTimeout(2500);
  const late = await readTotal();
  // ยอดที่เห็นครั้งแรกต้องเป็นยอดจริง (เคยขึ้นค่าสมัครสมาชิก 1,000 บาทก่อนแล้วค่อยเปลี่ยน)
  expect(early).toBe(late);
  const shownTotal = Number(late.match(/([\d,]+)\s*บาท/)?.[1].replace(/,/g, ''));
  await page.screenshot({ path: testInfo.outputPath('addon-payment.png'), fullPage: true });
  await attachSlipAndConfirm(page);
  await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({ timeout: 30_000 });

  const all = async () => db().payment_slips.findMany({ where: { member_no: memberNo }, orderBy: { created_at: 'asc' } });
  await expect.poll(async () => (await all()).length, { timeout: 15_000 }).toBe(3);
  const addOn = (await all())[2];
  expect(addOn.status).toBe('pending');
  expect(addOn.amount).toBe(shownTotal);
  const acts = JSON.stringify(addOn.selected_activities);
  expect(acts).not.toMatch(/"main"/);
  await testInfo.attach('addon-slip', { body: acts, contentType: 'application/json' });

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test.afterAll(closeDb);
