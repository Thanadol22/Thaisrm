// ลงทะเบียนแบบกลุ่มบริษัททั้งเส้น: แอดมินสร้างบริษัท → ตัวแทนยืนยันตัวตนด้วย OTP → ลงทะเบียนประชุมกลุ่ม → สมัครสมาชิกกลุ่ม
import { expect, test, type Page } from '@playwright/test';
import { fakePerson } from './helpers/data';
import { attachProblems, dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, db } from './helpers/db';
import { approveMembershipApplication, loginAsAdmin } from './helpers/admin';
import { latestOtpFor } from '../helpers/mailbox';
import { attachSlipAndConfirm, expectNoPageProblems, fillConferenceGuest, fillSignupApplicant, submitSignupForm } from './helpers/flows';
import { findMembershipSlipsFor } from './helpers/db';

test.describe.configure({ mode: 'serial' });

const runId = Date.now().toString(36);
const company = {
  name: `บริษัท ทดสอบระบบกลุ่ม ${runId} จำกัด`,
  email: `tsrmtest.sponsor.${runId}@example.test`,
  contact: 'คุณทดสอบ ตัวแทนบริษัท',
};

test.beforeEach(async ({ page }) => {
  await dismissCookieBannerWhenShown(page);
});

/** แอดมินเพิ่มบริษัทระดับ Gold ผูกกับรอบประชุมที่กำหนด ผ่านกล่องเครื่องมือ */
async function addCompanyAsAdmin(page: Page, c: { name: string; email: string; contact: string }, meetingId: string) {
  await loginAsAdmin(page);
  await page.getByRole('button', { name: /เพิ่มบริษัท เพิ่มบริษัทสปอนเซอร์/ }).click();
  await page.getByPlaceholder('ระบุชื่อบริษัทสปอนเซอร์').fill(c.name);
  const modal = page.locator('div.fixed.inset-0', { has: page.getByPlaceholder('ระบุชื่อบริษัทสปอนเซอร์') });
  await modal.locator('select').nth(1).selectOption({ value: meetingId });
  await modal.locator('select').first().selectOption('Gold');
  await page.getByPlaceholder('youremail@example.com').fill(c.email);
  await page.getByPlaceholder('ชื่อผู้ประสานงาน').fill(c.contact);
  await page.getByRole('button', { name: 'บันทึกข้อมูลบริษัท' }).click();
  await expect.poll(async () => (await db().sponsor_quotas.findFirst({ where: { sponsor: { contact_email: c.email } } }))?.meeting_id, { timeout: 15_000 }).toBe(meetingId);
}

/** ตัวแทนบริษัทกรอกอีเมล ขอ OTP แล้วกรอกรหัสจากอีเมลใน sink */
async function verifyAsSponsor(page: Page, email = company.email) {
  const since = Date.now();
  await page.getByPlaceholder('youremail@example.com').fill(email);
  await page.getByPlaceholder('youremail@example.com').press('Enter');
  await expect(page.getByPlaceholder('XXXXXX')).toBeVisible({ timeout: 20_000 });
  let otp: string | null = null;
  await expect.poll(() => (otp = latestOtpFor(email, since)), { timeout: 20_000 }).not.toBeNull();
  await page.getByPlaceholder('XXXXXX').fill(otp!);
  await page.getByPlaceholder('XXXXXX').press('Enter');
}

test('1. แอดมินเพิ่มบริษัทสปอนเซอร์ระดับ Gold ผูกกับงาน TSRM35', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  await addCompanyAsAdmin(page, company, 'TSRM35');
  await page.screenshot({ path: testInfo.outputPath('add-company.png') });
  await expect.poll(async () => db().sponsors.count({ where: { contact_email: company.email } }), { timeout: 15_000 }).toBe(1);
  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('2. ตัวแทนบริษัทลงทะเบียนประชุมกลุ่ม 2 คน (สมาชิกใหม่ 1 บุคคลทั่วไป 1) แบบชำระภายหลัง', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const problems = watchProblems(page);
  // สร้างสมาชิกใหม่ของเทสต์นี้เอง: สมัคร → แอดมินอนุมัติ
  const applicant = fakePerson('gmember');
  await page.goto('/signup');
  await fillSignupApplicant(page, applicant, '3 Embryologist');
  await submitSignupForm(page);
  await attachSlipAndConfirm(page);
  await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
  await loginAsAdmin(page);
  const memberNo = await approveMembershipApplication(page, applicant.nameTh);
  const member = { member_no: memberNo, fullNameTh: applicant.nameTh, fullNameEn: applicant.nameEn };
  // ตัวแทนบริษัทคือคนละคนกับแอดมิน ออกจากระบบแอดมินก่อน (ถ้ายังมี session แอดมิน ระบบจะถือว่าแอดมินทำรายการแทน)
  await page.context().clearCookies();
  expect(memberNo).toMatch(/^\d{4,}$/);

  await page.goto('/login?tab=conference');
  await page.getByRole('button', { name: 'ลงทะเบียนกลุ่มบริษัท' }).click();
  await verifyAsSponsor(page);
  await expect(page.getByText(company.name).first()).toBeVisible({ timeout: 20_000 });
  await page.screenshot({ path: testInfo.outputPath('group-form.png'), fullPage: true });

  // คนที่ 1: สมาชิก ต้องกรอกเลขสมาชิกและชื่อให้ตรงกับฐานข้อมูล
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').fill(member!.member_no);
  await page.getByPlaceholder('ชื่อ-นามสกุล', { exact: true }).fill(member!.fullNameTh);
  await page.getByPlaceholder('ชื่อ-นามสกุล', { exact: true }).blur();
  await expect(page.getByPlaceholder('Full Name (English)')).toHaveValue(member!.fullNameEn ?? '', { timeout: 15_000 });
  // กฎข้อ 10: ชื่อถูกดึงจากเลขสมาชิกและล็อกไว้ พิมพ์ชื่ออื่นทับไม่ได้
  await page.getByPlaceholder('ชื่อ-นามสกุล', { exact: true }).fill('ทดสอบ ชื่อไม่ตรง', { force: true }).catch(() => {});
  await expect(page.getByPlaceholder('ชื่อ-นามสกุล', { exact: true })).toHaveValue(member!.fullNameTh);
  await page.screenshot({ path: testInfo.outputPath('group-member.png') });

  // คนที่ 2: บุคคลทั่วไป
  const guest = fakePerson('group');
  await page.getByRole('button', { name: 'เพิ่มผู้ลงทะเบียน' }).click();
  await fillConferenceGuest(page, guest);
  await page.getByRole('checkbox', { name: /ข้าพเจ้ายืนยันว่าได้รับความยินยอม/ }).check();
  await page.getByRole('button', { name: /ดำเนินการชำระเงินสำหรับ 2 ท่าน/ }).click();

  await page.waitForURL(/\/payment/, { timeout: 15_000 }).catch(() => {
    throw new Error(`ไม่ไปหน้าชำระเงิน dialogs=${JSON.stringify(problems.dialogs)}`);
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: testInfo.outputPath('group-payment.png'), fullPage: true });
  const summary = await page.locator('main').innerText();
  await testInfo.attach('payment-text', { body: summary, contentType: 'text/plain' });
  await page.getByRole('button', { name: /ชำระเงินภายหลัง.*ลงทะเบียนไว้ก่อน/ }).click();

  // กฎข้อ 10 ที่เซิร์ฟเวอร์: แก้ชื่อในคำขอระหว่างทาง (เลียนแบบคำขอที่ปลอมขึ้น) ต้องถูกปฏิเสธ
  await page.route('**/api/meetings/*/register', async (route) => {
    const body = JSON.parse(route.request().postData() || '{}');
    if (Array.isArray(body.attendees) && body.attendees[0]) {
      body.attendees[0].nameTh = 'ชื่อปลอม ไม่ตรงเลขสมาชิก';
      body.attendees[0].nameEn = 'Fake Name';
    }
    await route.continue({ postData: JSON.stringify(body) });
  });
  const tampered = page.waitForResponse('**/api/meetings/*/register');
  await page.getByRole('button', { name: /ยืนยันและชำระเงินภายหลัง/ }).click();
  const tamperedRes = await tampered;
  expect(tamperedRes.status()).toBe(400);
  expect((await tamperedRes.json()).error).toMatch(/ไม่ตรงกับชื่อในระบบ/);
  await page.unroute('**/api/meetings/*/register');
  expect(await db().payment_slips.count({ where: { guest_email: company.email } })).toBe(0);

  await page.getByRole('button', { name: /ยืนยันและชำระเงินภายหลัง/ }).click();
  await expect(page.getByText('บันทึกการลงทะเบียนสำหรับบริษัทเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: testInfo.outputPath('group-success.png') });

  const slip = await db().payment_slips.findFirst({ where: { guest_email: company.email }, orderBy: { created_at: 'desc' } });
  expect(slip).not.toBeNull();
  expect(slip!.slip_url).toBe('PAY_LATER');
  expect(slip!.bank).toBe('ชำระเงินภายหลัง');
  const payload = JSON.stringify(slip!.selected_activities);
  expect(payload).toContain(member!.member_no);
  expect(payload).toContain(guest.email);
  await testInfo.attach('group-slip', { body: JSON.stringify({ amount: slip!.amount, status: slip!.status, payload: slip!.selected_activities }, null, 2), contentType: 'application/json' });

  testInfo.annotations.push({ type: 'member', description: member!.member_no });
  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('3. ตัวแทนบริษัทสมัครสมาชิกแบบกลุ่ม 2 คน แนบสลิปเดียว', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const a = fakePerson('gsignup');
  const b = fakePerson('gsignup');
  await page.goto('/signup');
  await page.getByRole('button', { name: 'สมัครแบบกลุ่มสำหรับบริษัท' }).click();
  await verifyAsSponsor(page);
  await expect(page.getByText('สมัครสมาชิกในนาม:')).toBeVisible({ timeout: 20_000 });

  await fillSignupApplicant(page, a, '6 Nurse');
  await page.getByRole('button', { name: 'เพิ่มผู้สมัคร' }).click();
  await expect(page.getByText('ข้อมูลผู้สมัครคนที่ 2 จากทั้งหมด 2 ท่าน')).toBeVisible();
  await fillSignupApplicant(page, b, '1 RM');
  await page.getByText(/ข้าพเจ้ายินยอมให้สมาคมฯ/).click();
  await page.getByRole('button', { name: /ส่งใบสมัครสมาชิก \(2 ท่าน - รวม 2,000 บาท\)/ }).click();

  await attachSlipAndConfirm(page).catch(async (err) => {
    throw new Error(`${err.message}
dialogs=${JSON.stringify(problems.dialogs)}`);
  });
  await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: testInfo.outputPath('group-signup-success.png') });

  const slips = await findMembershipSlipsFor(a.email);
  expect(slips).toHaveLength(1);
  expect(slips[0].amount).toBe(2000);
  const payload = JSON.stringify(slips[0].selected_activities);
  expect(payload).toContain(b.email);
  for (const url of payload.match(/https?:\/\/[^"]+/g) ?? []) expect(url).toMatch(/blob\.vercel-storage\.com/);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('4. บริษัทที่มีโควต้าเฉพาะรอบอื่น เข้าฟอร์มรอบนี้ ไม่ได้คูปองและไม่ดึงสิทธิ์รอบอื่นมาใช้', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const other = {
    name: `บริษัท ทดสอบโควต้ารอบอื่น ${runId} จำกัด`,
    email: `tsrmtest.sponsor.other.${runId}@example.test`,
    contact: 'คุณทดสอบ รอบอื่น',
  };
  await addCompanyAsAdmin(page, other, 'MOCK-NOW');
  await page.context().clearCookies();

  await page.goto('/login?tab=conference');
  await page.getByRole('button', { name: 'ลงทะเบียนกลุ่มบริษัท' }).click();
  await verifyAsSponsor(page, other.email);
  await expect(page.getByText(other.name).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: testInfo.outputPath('other-round-form.png') });

  // ไม่มีคูปองถูกเติมหรือแจ้งแดงว่าใช้ไม่ได้
  await expect(page.getByText(/ไม่ถูกต้องหรือหมดอายุ|ไม่ตรงกับรอบการประชุม/)).toHaveCount(0);
  const couponBox = page.getByPlaceholder('กรอกคูปองบริษัท').first();
  if (await couponBox.count()) await expect(couponBox).toHaveValue('');
  // ไม่มีการออกคูปองรอบ TSRM35 ให้บริษัทนี้
  expect(await db().coupons.count({ where: { company_name: other.name, meeting_id: 'TSRM35' } })).toBe(0);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('5. สมัครสมาชิกแบบกลุ่ม: อีเมลซ้ำกันในกลุ่ม และใช้อีเมลบริษัท ถูกปฏิเสธก่อนไปหน้าชำระเงิน', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const a = fakePerson('gdup');
  const b = { ...fakePerson('gdup'), email: a.email };
  await page.goto('/signup');
  await page.getByRole('button', { name: 'สมัครแบบกลุ่มสำหรับบริษัท' }).click();
  await verifyAsSponsor(page);
  await expect(page.getByText('สมัครสมาชิกในนาม:')).toBeVisible({ timeout: 20_000 });

  await fillSignupApplicant(page, a, '6 Nurse');
  await page.getByRole('button', { name: 'เพิ่มผู้สมัคร' }).click();
  await expect(page.getByText('ข้อมูลผู้สมัครคนที่ 2 จากทั้งหมด 2 ท่าน')).toBeVisible();
  await fillSignupApplicant(page, b, '6 Nurse');
  await page.getByText(/ข้าพเจ้ายินยอมให้สมาคมฯ/).click();
  await page.getByRole('button', { name: /ส่งใบสมัครสมาชิก \(2 ท่าน/ }).click();
  await expect(page.getByText(/ข้อมูลผู้สมัครยังไม่ผ่านการตรวจสอบ 1 ท่าน/).first()).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('อีเมลซ้ำกับผู้สมัครคนที่ 1').first()).toBeVisible();
  await expect(page.getByText(a.email, { exact: false }).filter({ hasText: 'ซ้ำ' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/signup/);
  await page.screenshot({ path: testInfo.outputPath('dup-email.png') });

  // ใช้อีเมลบริษัทเป็นอีเมลผู้สมัคร: แจ้งทันทีใต้ช่องอีเมล
  await page.keyboard.press('Escape');
  await page.locator('input[type=email]').first().fill(company.email);
  await expect(page.getByText(/ไม่อนุญาตให้ใช้อีเมลเดียวกับบริษัท/).first()).toBeVisible();
  expect(await findMembershipSlipsFor(a.email)).toHaveLength(0);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test.afterAll(closeDb);

