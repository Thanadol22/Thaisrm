// ขั้นตอนที่ผู้ใช้กดซ้ำ ๆ หลายเทสต์ รวมไว้ที่เดียว
import { expect, type Page } from '@playwright/test';
import { FIXTURES, type FakePerson } from './data';

// ───────── สมัครสมาชิก ─────────

export async function pickStartDate(page: Page) {
  await page.getByText('วันที่เริ่มงาน', { exact: true }).last().click();
  // เดือนก่อนหน้า วันที่ 15 เพื่อให้เป็นวันในอดีตแน่นอน (ช่องวันเป็น div ไม่ใช่ปุ่ม)
  await page.getByRole('button', { name: 'Previous Month' }).click();
  await page.locator('div.cursor-pointer', { hasText: /^15$/ }).first().click();
}

export async function fillSignupApplicant(page: Page, p: FakePerson, position: string) {
  // ถ้าเลือกรูปก่อนหน้าโหลดเสร็จ รูปจะหาย (ยังไม่ผูก onChange) ผู้ใช้จะเห็นว่ารูปไม่ขึ้นแล้วเลือกใหม่ เทสต์ก็ทำแบบเดียวกัน
  await expect(async () => {
    await page.locator('input[type=file][accept="image/*"]').first().setInputFiles(FIXTURES.photo);
    await expect(page.getByAltText('Profile Preview')).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 20_000 });
  await page.locator('input[name=nameTh]').fill(p.nameTh);
  await page.locator('input[name=nameEn]').fill(p.nameEn);
  await page.locator('input[name=mobile]').fill(p.mobile);
  await page.locator('input[type=email]').first().fill(p.email);
  await page.locator('input[name=workplace]').fill(p.workplace);
  await pickStartDate(page);

  await page.locator('form select').first().selectOption(position);
  if (position === '1 RM' || position === '2 Fellow RM') {
    await page.getByPlaceholder('เช่น ว.12345').fill('ว.99999');
  }

  // ช่องเอกสาร: ใบรับรองการทำงาน, (หลักฐานแพทย์), (หลักฐาน Fellow), ปริญญาบัตร
  const docInputs = page.locator('input[type=file][accept*="pdf"]');
  const count = await docInputs.count();
  for (let i = 0; i < count; i++) {
    await docInputs.nth(i).setInputFiles(i % 2 === 0 ? FIXTURES.docPng : FIXTURES.docPdf);
  }

  await page.locator('input[name=degree_0]').fill('วิทยาศาสตรบัณฑิต');
  await page.locator('input[name=institution_0]').fill('มหาวิทยาลัยทดสอบ');
  await page.locator('input[name=year_0]').fill('2560');
}

export async function submitSignupForm(page: Page) {
  await page.getByText(/ข้าพเจ้ายินยอมให้สมาคมฯ/).click();
  await page.locator('form button[type=submit]').click();
}

// ───────── ชำระเงิน ─────────

export async function attachSlipAndConfirm(page: Page) {
  await page.waitForURL(/\/payment/);
  await page.getByText('คลิกที่นี่เพื่อแนบสลิปหลักฐานการโอนเงิน').click();
  await page.locator('input[type=file]').last().setInputFiles(FIXTURES.slip);
  await page.getByRole('button', { name: 'ยืนยันสลิป' }).click();
  await page.getByRole('button', { name: /ยืนยันการชำระเงิน/ }).click();
}

// ───────── ลงทะเบียนประชุม ─────────

export async function openConferenceForm(page: Page, mode: 'ลงทะเบียนรายบุคคล' | 'ลงทะเบียนกลุ่มบริษัท' = 'ลงทะเบียนรายบุคคล') {
  await page.goto('/login?tab=conference');
  await page.getByRole('button', { name: mode }).click();
}

export async function fillConferenceGuest(page: Page, p: FakePerson, position = '3 Embryologist') {
  await page.getByPlaceholder('ชื่อ-นามสกุล', { exact: true }).fill(p.nameTh);
  await page.getByPlaceholder('Full Name (English)').fill(p.nameEn);
  await page.getByPlaceholder('เช่น yourname@gmail.com').fill(p.email);
  await page.getByPlaceholder('โรงพยาบาล / คลินิก / บริษัท').fill(p.workplace);
  await page.locator('main select').first().selectOption(position);
}

export async function acceptConsentAndContinue(page: Page) {
  await page.getByRole('checkbox', { name: /ข้าพเจ้าได้อ่านและยินยอม/ }).check();
  await page.getByRole('button', { name: 'ดำเนินการต่อไปยังขั้นตอนชำระเงิน' }).click();
}

export async function expectNoPageProblems(problems: { pageErrors: string[]; serverErrors: string[] }) {
  expect(problems.pageErrors).toEqual([]);
  expect(problems.serverErrors).toEqual([]);
}
