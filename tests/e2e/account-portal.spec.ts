// หน้า /account ของสมาชิกและบริษัท: เข้าสู่ระบบด้วย OTP ทุกครั้ง (ไม่มีรหัสผ่าน) และตัด session เมื่อไม่ใช้งาน
// บัญชีสร้างในฐาน Local โดยตรงด้วยข้อมูลสมมติ OTP อ่านจาก SMTP sink
import { expect, test, type Page } from '@playwright/test';
import { fakePerson } from './helpers/data';
import { attachProblems, dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, createActiveMember, createSponsorWithoutQuota, db } from './helpers/db';
import { latestOtpFor } from '../helpers/mailbox';
import { expectNoPageProblems } from './helpers/flows';

test.describe.configure({ mode: 'serial' });

const IDLE_MESSAGE = 'ไม่มีการใช้งานเกินกำหนด ระบบออกจากระบบให้อัตโนมัติ กรุณาเข้าสู่ระบบอีกครั้ง';
const SEND_BUTTON = 'ส่งรหัสเข้าสู่ระบบ';

let runId = '';
let company = { name: '', email: '', contact: '' };
// เพดานขอ OTP นับต่อ IP (5 ครั้งต่อนาที) ในเครื่อง IP มาจาก x-real-ip ทุกข้อขอ OTP จึงให้แต่ละข้อใช้ IP สมมติของตัวเอง
// รันจอคอมกับมือถือหรือรันซ้ำติดกันจะได้ไม่ชนเพดานของรอบก่อน
let ipPrefix = '';
let ipBase = 0;
let testNo = 0;
test.beforeAll(async ({}, testInfo) => {
  runId = `${Date.now().toString(36)}${testInfo.project.name.charAt(0)}`;
  ipPrefix = `10.88.${Math.floor(Date.now() / 1000) % 250}`;
  ipBase = testInfo.project.name === 'desktop' ? 10 : 60;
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

test.beforeEach(async ({ page, context }) => {
  testNo += 1;
  await context.setExtraHTTPHeaders({ 'x-real-ip': `${ipPrefix}.${ipBase + testNo}` });
  await dismissCookieBannerWhenShown(page);
});

/** กรอกอีเมลแล้วกดส่งรหัส คืนรหัสที่อ่านจาก sink */
async function requestLoginOtp(page: Page, email: string) {
  const since = Date.now();
  await page.getByPlaceholder('เช่น doctor@hospital.com').fill(email);
  await page.getByRole('button', { name: SEND_BUTTON }).click();
  let otp: string | null = null;
  await expect.poll(() => (otp = latestOtpFor(email, since)), { timeout: 20_000 }).not.toBeNull();
  return otp as unknown as string;
}

/** /account: อีเมล → OTP จาก sink → เข้าสู่ระบบทันที */
async function loginWithOtp(page: Page, email: string) {
  await page.goto('/account');
  const otp = await requestLoginOtp(page, email);
  await page.getByLabel('รหัสยืนยัน 6 หลัก').fill(otp);
  await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click();
  await expect(page.getByRole('button', { name: 'ออกจากระบบ' })).toBeVisible({ timeout: 15_000 });
}

test('สมาชิกเข้าสู่ระบบด้วย OTP ไม่มีช่องรหัสผ่าน อีเมลผิดและรหัสผิดถูกเตือน ออกแล้วต้องขอรหัสใหม่', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const person = fakePerson('acct');
  const memberNo = await createActiveMember(person);

  await page.goto('/account');
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  // อีเมลผิดรูปแบบ: ข้อความไทยของระบบ ไม่ใช่ตัวเตือนของเบราว์เซอร์
  await page.getByPlaceholder('เช่น doctor@hospital.com').fill('tsrmtest-no-at-sign');
  await page.getByRole('button', { name: SEND_BUTTON }).click();
  await expect(page.getByText('รูปแบบอีเมลไม่ถูกต้อง')).toBeVisible();

  const otp = await requestLoginOtp(page, person.email);
  const wrong = String((Number(otp) + 1) % 1_000_000).padStart(6, '0');
  await page.getByLabel('รหัสยืนยัน 6 หลัก').fill(wrong);
  await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click();
  await expect(page.getByText('รหัสยืนยันไม่ถูกต้องหรือหมดอายุแล้ว กรุณาขอรหัสใหม่')).toBeVisible();
  await page.getByLabel('รหัสยืนยัน 6 หลัก').fill(otp);
  await page.getByRole('button', { name: 'เข้าสู่ระบบ', exact: true }).click();
  await expect(page.getByText(`เลขสมาชิก ${memberNo}`).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: /รหัสผ่าน/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'ออกจากระบบ' }).click();
  await expect(page.getByRole('button', { name: SEND_BUTTON })).toBeVisible();
  await loginWithOtp(page, person.email);
  await expect(page.getByText(`เลขสมาชิก ${memberNo}`).first()).toBeVisible();

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('บริษัทเข้าด้วย OTP ได้ ลิงก์ตั้งรหัสผ่านเดิมพากลับหน้าบัญชี และ API รหัสผ่านเดิมไม่มีแล้ว', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await loginWithOtp(page, company.email);
  await expect(page.getByText(company.name).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /รหัสผ่าน/ })).toHaveCount(0);

  await page.goto('/account/setup');
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(company.name).first()).toBeVisible({ timeout: 15_000 });

  for (const path of ['/api/account/login', '/api/account/set-password', '/api/account/change-password']) {
    expect((await page.request.post(path, { data: { email: company.email, password: 'x' } })).status(), path).toBe(404);
  }

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('บริษัทไม่ใช้งานเกิน 5 นาที ถูกออกจากระบบและเห็นข้อความแจ้งเหตุผล', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await page.clock.install();
  await loginWithOtp(page, company.email);
  await expect(page.getByText(company.name).first()).toBeVisible({ timeout: 15_000 });

  await page.clock.fastForward('05:20');
  await expect(page.getByText(IDLE_MESSAGE)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: SEND_BUTTON })).toBeVisible();

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('กฎ OTP: อีเมลไม่มีในระบบ, ใช้ซ้ำไม่ได้, หมดอายุแล้วใช้ไม่ได้, ผิดครบ 5 ครั้งถูกล็อก', async ({ page }) => {
  const api = page.request;
  const requestOtp = async (email: string) => {
    const since = Date.now();
    const res = await api.post('/api/account/request-otp', { data: { email } });
    let otp: string | null = null;
    if (res.ok()) await expect.poll(() => (otp = latestOtpFor(email, since)), { timeout: 20_000 }).not.toBeNull();
    return { status: res.status(), otp: otp as string | null };
  };
  const verify = (otp: string) => api.post('/api/account/verify-otp', { data: { email: company.email, otp } });

  expect((await requestOtp(`tsrmtest.nobody.${runId}@example.test`)).status).toBe(404);

  // ใช้แล้วใช้ซ้ำไม่ได้
  const first = await requestOtp(company.email);
  expect(first.status).toBe(200);
  expect((await verify(first.otp!)).status()).toBe(200);
  expect((await verify(first.otp!)).status()).toBe(401);

  // หมดอายุ: เลื่อนเวลาหมดอายุในฐาน Local ให้ผ่านไปแล้ว (นับเป็นการกรอกผิด 1 ครั้ง)
  const second = await requestOtp(company.email);
  await db().sponsor_otp_codes.updateMany({
    where: { email: company.email, is_used: false },
    data: { expires_at: new Date(Date.now() - 1000) },
  });
  expect((await verify(second.otp!)).status()).toBe(401);

  // นับผิดแล้ว 2 ครั้ง (ใช้ซ้ำ + หมดอายุ) ผิดอีก 2 ครั้งยังเป็น 401 ครั้งที่ 5 ถูกล็อก และขอรหัสใหม่ภายใน 10 นาทีก็ยังใช้ไม่ได้
  const wrong = String((Number(second.otp) + 1) % 1_000_000).padStart(6, '0');
  for (let i = 0; i < 2; i++) expect((await verify(wrong)).status()).toBe(401);
  const locked = await verify(wrong);
  expect(locked.status()).toBe(429);
  expect((await locked.json()).message).toContain('กรอกรหัสผ่านชั่วคราวผิดหลายครั้ง');
  const third = await requestOtp(company.email);
  expect((await verify(third.otp!)).status()).toBe(429);
});

test('หลายแท็บ: ออกที่แท็บหนึ่ง อีกแท็บออกตามโดยไม่มีข้อความไม่ใช้งาน เข้าที่แท็บหนึ่ง อีกแท็บเข้าตาม', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  // บริษัทถูกล็อก OTP จากข้อก่อนหน้า 10 นาที จึงใช้สมาชิกใหม่
  const person = fakePerson('tabs');
  const memberNo = await createActiveMember(person);
  const marker = `เลขสมาชิก ${memberNo}`;
  await loginWithOtp(page, person.email);
  await expect(page.getByText(marker).first()).toBeVisible({ timeout: 15_000 });

  const second = await page.context().newPage();
  await second.goto('/account');
  await expect(second.getByText(marker).first()).toBeVisible({ timeout: 15_000 });

  await second.getByRole('button', { name: 'ออกจากระบบ' }).click();
  await expect(second.getByRole('button', { name: SEND_BUTTON })).toBeVisible();
  await expect(page.getByRole('button', { name: SEND_BUTTON })).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText(IDLE_MESSAGE)).toHaveCount(0);

  await loginWithOtp(second, person.email);
  await expect(second.getByText(marker).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(marker).first()).toBeVisible({ timeout: 15_000 });
  await second.close();

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('เปลี่ยนอีเมลด้วยปุ่ม Enter: ส่งรหัสก่อนแล้วจึงยืนยัน และไม่บันทึกข้อมูลส่วนตัวแทรก', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const person = fakePerson('acctmail');
  const memberNo = await createActiveMember(person);
  await loginWithOtp(page, person.email);

  // ก่อนแก้: Enter ในช่องอีเมลใหม่เรียกยืนยันรหัส (ได้ "รหัสไม่ถูกต้อง") และ submit ทะลุ portal ไปบันทึกฟอร์มข้อมูลส่วนตัว
  const profileSaves: string[] = [];
  page.on('request', (req) => {
    if (req.method() === 'PUT' && req.url().includes('/api/account/member/profile')) profileSaves.push(req.url());
  });

  const newEmail = person.email.replace('tsrmtest.', 'tsrmtest.new.');
  await page.getByRole('button', { name: 'เปลี่ยน', exact: true }).click();
  const since = Date.now();
  const newEmailInput = page.getByLabel('อีเมลใหม่');
  await newEmailInput.fill(newEmail);
  await newEmailInput.press('Enter');
  await expect(page.getByText(`ส่งรหัสยืนยัน 6 หลักไปที่ ${newEmail} แล้ว`)).toBeVisible();
  let otp: string | null = null;
  await expect.poll(() => (otp = latestOtpFor(newEmail, since)), { timeout: 20_000 }).not.toBeNull();

  const otpInput = page.locator('input[autocomplete="one-time-code"]').last();
  await otpInput.fill(otp as unknown as string);
  await otpInput.press('Enter');
  await expect(page.getByText('เปลี่ยนอีเมลเรียบร้อยแล้ว').first()).toBeVisible();
  expect(profileSaves).toHaveLength(0);

  const saved = await db().member.findUnique({ where: { member_no: memberNo }, select: { email: true } });
  expect(saved?.email).toBe(newEmail);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('ปฏิทินวันที่เริ่มงาน: เลือกเดือนและปีย้อนหลังได้ทันที และเลือกวันในอนาคตไม่ได้', async ({ page }) => {
  const person = fakePerson('acctdate');
  await createActiveMember(person);
  await loginWithOtp(page, person.email);

  await page.getByText('เลือกวันที่เริ่มปฏิบัติงาน').click();
  await expect(page.getByRole('button', { name: 'Next Month' })).toBeDisabled();
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (tomorrow.getMonth() === new Date().getMonth()) {
    await expect(page.locator('div.fixed [aria-disabled="true"]').filter({ hasText: new RegExp(`^${tomorrow.getDate()}$`) }).first()).toBeVisible();
  }

  await page.getByLabel('เลือกปี').selectOption('2006');
  await page.getByLabel('เลือกเดือน').selectOption('2');
  const calendar = page.locator('div.fixed').filter({ has: page.getByLabel('เลือกปี') });
  await calendar.getByText('15', { exact: true }).first().click();
  await expect(page.getByText('15 มีนาคม 2549').first()).toBeVisible();
});
