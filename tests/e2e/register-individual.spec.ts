// ลงทะเบียนเข้าร่วมประชุมรายบุคคลผ่านหน้าเว็บ กดทุกขั้นเหมือนผู้ใช้จริง
import { expect, test, type Page } from '@playwright/test';
import { FIXTURES, fakePerson, type FakePerson } from './helpers/data';
import { attachProblems, dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, db } from './helpers/db';

async function openConferenceForm(page: Page) {
  await page.goto('/login?tab=conference');
  await page.getByRole('button', { name: 'ลงทะเบียนรายบุคคล' }).click();
}

async function fillGuest(page: Page, p: FakePerson, position = '3 Embryologist') {
  await page.getByPlaceholder('ชื่อ-นามสกุล', { exact: true }).fill(p.nameTh);
  await page.getByPlaceholder('Full Name (English)').fill(p.nameEn);
  await page.getByPlaceholder('เช่น yourname@gmail.com').fill(p.email);
  await page.getByPlaceholder('โรงพยาบาล / คลินิก / บริษัท').fill(p.workplace);
  await page.locator('main select').first().selectOption(position);
}

async function acceptAndContinue(page: Page) {
  await page.getByRole('checkbox', { name: /ข้าพเจ้าได้อ่านและยินยอม/ }).check();
  await page.getByRole('button', { name: 'ดำเนินการต่อไปยังขั้นตอนชำระเงิน' }).click();
}

async function paySlipAndConfirm(page: Page) {
  await page.waitForURL(/\/payment\?type=registration/);
  await page.getByText('คลิกที่นี่เพื่อแนบสลิปหลักฐานการโอนเงิน').click();
  await page.locator('input[type=file]').last().setInputFiles(FIXTURES.slip);
  await page.getByRole('button', { name: 'ยืนยันสลิป' }).click();
  await page.getByRole('button', { name: /ยืนยันการชำระเงิน/ }).click();
}

async function slipsFor(email: string) {
  return db().payment_slips.findMany({
    where: { guest_email: { equals: email, mode: 'insensitive' } },
    orderBy: { created_at: 'asc' },
  });
}

test.beforeEach(async ({ page }) => {
  await dismissCookieBannerWhenShown(page);
});

test.describe('ลงทะเบียนประชุมรายบุคคล', () => {
  test('บุคคลทั่วไป ที่งาน เลือกหลักสูตรหลักกับเวิร์กช็อป แนบสลิปแล้วสำเร็จ', async ({ page }, testInfo) => {
    const problems = watchProblems(page);
    const person = fakePerson('reg');
    await openConferenceForm(page);
    await fillGuest(page, person);

    await page.getByRole('button', { name: /เวิร์กช็อป/ }).first().click();
    await expect(page.getByText(/เลือกแล้ว 2 รายการ/)).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('form.png'), fullPage: true });

    await acceptAndContinue(page);
    await page.waitForURL(/\/payment/);
    await page.screenshot({ path: testInfo.outputPath('payment.png'), fullPage: true });
    await paySlipAndConfirm(page);
    await expect(page.getByRole('dialog').or(page.locator('.fixed.inset-0')).getByText(/ลงทะเบียน.*สำเร็จ|เรียบร้อย/).first()).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('success.png') });

    const slips = await slipsFor(person.email);
    expect(slips).toHaveLength(1);
    expect(slips[0].status).toBe('pending');
    expect(slips[0].is_member).toBe(false);
    expect(slips[0].slip_url).toMatch(/blob\.vercel-storage\.com/);
    await testInfo.attach('slip', { body: JSON.stringify(slips[0], (_, v) => (typeof v === 'bigint' ? String(v) : v), 2), contentType: 'application/json' });

    await attachProblems(problems, testInfo);
    expect(problems.pageErrors).toEqual([]);
    expect(problems.serverErrors).toEqual([]);
  });

  test('บุคคลทั่วไปเลือกออนไลน์ไม่ได้', async ({ page }) => {
    await openConferenceForm(page);
    await expect(page.getByRole('button', { name: /เข้าร่วมออนไลน์/ }).first()).toBeDisabled();
  });

  test('อีเมลองค์กรถูกปฏิเสธ', async ({ page }) => {
    const person = { ...fakePerson('reg'), email: 'tsrmtest.org@example-hospital.co.th' };
    await openConferenceForm(page);
    await fillGuest(page, person);
    await acceptAndContinue(page);
    await expect(page.getByText(/อีเมลส่วนตัว/).first()).toBeVisible();
    await expect(page).not.toHaveURL(/\/payment/);
  });

  test('ไม่ติ๊กยินยอมแล้วไปต่อไม่ได้', async ({ page }) => {
    await openConferenceForm(page);
    await fillGuest(page, fakePerson('reg'));
    await page.getByRole('button', { name: 'ดำเนินการต่อไปยังขั้นตอนชำระเงิน' }).click();
    await page.waitForTimeout(1000);
    await expect(page).not.toHaveURL(/\/payment/);
  });
});

test.afterAll(closeDb);
