// หน้า /account ของสมาชิกและบริษัท: ตั้งรหัสผ่านครั้งแรกด้วย OTP, เข้าด้วยรหัสผ่าน, เปลี่ยนรหัสผ่าน และตัด session เมื่อไม่ใช้งาน
// บัญชีสร้างในฐาน Local โดยตรงด้วยข้อมูลสมมติ OTP อ่านจาก SMTP sink
import { expect, test, type Page } from '@playwright/test';
import { fakePerson } from './helpers/data';
import { attachProblems, dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, createActiveMember, createSponsorWithoutQuota } from './helpers/db';
import { latestOtpFor } from '../helpers/mailbox';
import { expectNoPageProblems } from './helpers/flows';

test.describe.configure({ mode: 'serial' });

const IDLE_MESSAGE = 'ไม่มีการใช้งานเกินกำหนด ระบบออกจากระบบให้อัตโนมัติ กรุณาเข้าสู่ระบบอีกครั้ง';
const PASSWORD = 'TsrmE2e#2026a';
const NEW_PASSWORD = 'TsrmE2e#2026b';

let runId = '';
let company = { name: '', email: '', contact: '' };
test.beforeAll(async ({}, testInfo) => {
  runId = `${Date.now().toString(36)}${testInfo.project.name.charAt(0)}`;
  company = {
    name: `บริษัท ทดสอบบัญชี ${runId} จำกัด`,
    email: `tsrmtest.sponsor.account.${runId}@example.test`,
    contact: 'คุณทดสอบ บัญชี',
  };
  await createSponsorWithoutQuota(company);
});

test.afterAll(async () => {
  await closeDb();
});

test.beforeEach(async ({ page }) => {
  await dismissCookieBannerWhenShown(page);
});

/** /account/setup: อีเมล → OTP จาก sink → ตั้งรหัสผ่าน แล้วเข้าสู่ระบบทันที */
async function setupPassword(page: Page, email: string, password: string) {
  await page.goto('/account/setup');
  const since = Date.now();
  await page.getByPlaceholder('เช่น doctor@hospital.com').fill(email);
  await page.getByRole('button', { name: 'ส่งรหัสยืนยัน' }).click();
  let otp: string | null = null;
  await expect.poll(() => (otp = latestOtpFor(email, since)), { timeout: 20_000 }).not.toBeNull();
  await page.getByLabel('รหัสยืนยัน 6 หลัก').fill(otp!);
  await page.getByRole('button', { name: 'ยืนยันรหัส' }).click();

  const fields = page.locator('input[type="password"]');
  await expect(fields).toHaveCount(2);
  await fields.nth(0).fill(password);
  await fields.nth(1).fill(`${password}x`);
  await page.getByRole('button', { name: 'บันทึกรหัสผ่านและเข้าสู่ระบบ' }).click();
  await expect(page.getByText('รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน').first()).toBeVisible();

  await fields.nth(1).fill(password);
  await page.getByRole('button', { name: 'บันทึกรหัสผ่านและเข้าสู่ระบบ' }).click();
  await expect(page.getByRole('button', { name: 'ออกจากระบบ' })).toBeVisible({ timeout: 15_000 });
}

async function loginWithPassword(page: Page, email: string, password: string) {
  await page.goto('/account');
  await page.getByPlaceholder('เช่น doctor@hospital.com').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click();
}

test('สมาชิกตั้งรหัสผ่านครั้งแรกด้วย OTP แล้วเข้าด้วยรหัสผ่านได้ รหัสผิดถูกปฏิเสธ', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const person = fakePerson('acct');
  const memberNo = await createActiveMember(person);

  await setupPassword(page, person.email, PASSWORD);
  await expect(page.getByText(`เลขสมาชิก ${memberNo}`).first()).toBeVisible();

  await page.getByRole('button', { name: 'ออกจากระบบ' }).click();
  await loginWithPassword(page, person.email, 'WrongPass#999');
  await expect(page.getByText('อีเมลหรือรหัสผ่านไม่ถูกต้อง')).toBeVisible();

  await page.locator('input[type="password"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click();
  await expect(page.getByText(`เลขสมาชิก ${memberNo}`).first()).toBeVisible({ timeout: 15_000 });

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('บริษัทตั้งรหัสผ่าน เปลี่ยนรหัสผ่านแล้วเครื่องอื่นหลุด เครื่องนี้ยังใช้ต่อได้', async ({ page, browser }, testInfo) => {
  const problems = watchProblems(page);
  await setupPassword(page, company.email, PASSWORD);
  await expect(page.getByText(company.name).first()).toBeVisible();

  // เครื่องที่สองเข้าสู่ระบบไว้ก่อนเปลี่ยนรหัสผ่าน
  const other = await browser.newContext();
  const otherLogin = await other.request.post('/api/account/login', { data: { email: company.email, password: PASSWORD } });
  expect(otherLogin.status()).toBe(200);
  expect((await other.request.get('/api/account/me')).status()).toBe(200);

  await page.getByRole('button', { name: /เปลี่ยน\s*รหัสผ่าน/ }).click();
  await page.getByLabel('รหัสผ่านปัจจุบัน').fill('WrongCurrent#1');
  await page.getByLabel('รหัสผ่านใหม่', { exact: false }).first().fill(NEW_PASSWORD);
  await page.getByLabel('ยืนยันรหัสผ่านใหม่').fill(NEW_PASSWORD);
  await page.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }).click();
  await expect(page.getByText('รหัสผ่านปัจจุบันไม่ถูกต้อง')).toBeVisible();

  await page.getByLabel('รหัสผ่านปัจจุบัน').fill(PASSWORD);
  await page.getByRole('button', { name: 'บันทึกรหัสผ่านใหม่' }).click();
  await expect(page.getByText('เปลี่ยนรหัสผ่านเรียบร้อยแล้ว')).toBeVisible();

  expect((await other.request.get('/api/account/me')).status()).toBe(401);
  expect((await page.request.get('/api/account/me')).status()).toBe(200);
  expect((await other.request.post('/api/account/login', { data: { email: company.email, password: PASSWORD } })).status()).toBe(401);
  await other.close();

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('บริษัทไม่ใช้งานเกิน 5 นาที ถูกออกจากระบบและเห็นข้อความแจ้งเหตุผล', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await page.clock.install();
  await loginWithPassword(page, company.email, NEW_PASSWORD);
  await expect(page.getByText(company.name).first()).toBeVisible({ timeout: 15_000 });

  await page.clock.fastForward('05:20');
  await expect(page.getByText(IDLE_MESSAGE)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true })).toBeVisible();

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});
