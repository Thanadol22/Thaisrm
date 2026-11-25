// สมัครสมาชิกผ่านหน้าเว็บ กดทุกขั้นเหมือนผู้ใช้จริง
import { expect, test } from '@playwright/test';
import { fakePerson } from './helpers/data';
import { attachProblems, dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, findMembershipSlipsFor } from './helpers/db';
import { attachSlipAndConfirm, expectNoPageProblems, fillSignupApplicant, submitSignupForm } from './helpers/flows';

test.beforeEach(async ({ page }) => {
  await dismissCookieBannerWhenShown(page);
});

test.describe('สมัครสมาชิกรายบุคคล', () => {
  for (const position of ['3 Embryologist', '1 RM', '2 Fellow RM']) {
    test(`ตำแหน่ง ${position} กรอกครบ แนบเอกสาร แนบสลิป แล้วส่งสำเร็จ`, async ({ page }, testInfo) => {
      const problems = watchProblems(page);
      const person = fakePerson('signup');
      await page.goto('/signup');

      await fillSignupApplicant(page, person, position);
      await submitSignupForm(page);
      await attachSlipAndConfirm(page);
      await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText('ระบบบันทึกใบสมัครของท่านเรียบร้อยแล้ว')).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('success.png') });

      const slips = await findMembershipSlipsFor(person.email);
      expect(slips).toHaveLength(1);
      expect(slips[0].status).toBe('pending');
      expect(slips[0].amount).toBe(1000);
      const payload = JSON.stringify(slips[0].selected_activities ?? {});
      const uploaded = [slips[0].slip_url, ...(payload.match(/(?:https?:\/|\/uploads)\/[^"]+/g) ?? [])];
      // รูป + ใบรับรองการทำงาน + ปริญญา (+ หลักฐานแพทย์ + Fellow) + สลิป ต้องขึ้น Blob จริง ไม่สลับไป /api/upload-local เงียบ ๆ
      const expectedFiles = 4 + (position === '1 RM' ? 1 : 0) + (position === '2 Fellow RM' ? 2 : 0);
      expect(new Set(uploaded).size).toBe(expectedFiles);
      // เซิร์ฟเวอร์ที่เปิดด้วย -NoBlob ตอบ 503 ไฟล์จึงอยู่ในเครื่อง
      const noBlob = (await page.request.post('/api/upload', { data: {} })).status() === 503;
      if (noBlob) problems.serverErrors = problems.serverErrors.filter((e) => !/^503 POST .*\/api\/upload$/.test(e));
      for (const url of uploaded) expect(url).toMatch(noBlob ? /^\/uploads\// : /blob\.vercel-storage\.com/);
      if (position !== '3 Embryologist') expect(payload).toContain('ว.99999');

      await attachProblems(problems, testInfo);
      await expectNoPageProblems(problems);
    });
  }

  test('ปลอมยอดค่าสมัครในคำขอ: เซิร์ฟเวอร์บันทึกตามค่าสมัครในหน้าตั้งค่า', async ({ page }, testInfo) => {
    const problems = watchProblems(page);
    const person = fakePerson('signup');
    const fee = (await (await page.request.get('/api/settings/public')).json()).data.annual_membership_fee as number;
    // แก้ยอดเป็น 1 บาทก่อนส่งถึงเซิร์ฟเวอร์ เหมือนคนแก้คำขอเอง
    await page.route('**/api/members/register-slip', async (route) => {
      const body = route.request().postDataJSON();
      await route.continue({ postData: JSON.stringify({ ...body, amount: 1 }) });
    });
    await page.goto('/signup');
    await fillSignupApplicant(page, person, '3 Embryologist');
    await submitSignupForm(page);
    await attachSlipAndConfirm(page);
    await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });

    const slips = await findMembershipSlipsFor(person.email);
    expect(slips).toHaveLength(1);
    expect(slips[0].amount).toBe(fee);
    expect((slips[0].selected_activities as { amount?: number } | null)?.amount).toBe(fee);

    // เซิร์ฟเวอร์ที่ปิด Blob จริง (-NoBlob) ตอบ 503 ที่ /api/upload ตามตัวกัน แล้วหน้าเว็บเก็บไฟล์ในเครื่องแทน ไม่นับเป็นปัญหา
    problems.serverErrors = problems.serverErrors.filter((e) => !/^503 POST .*\/api\/upload$/.test(e));
    await attachProblems(problems, testInfo);
    await expectNoPageProblems(problems);
  });

  test('ส่งฟอร์มเปล่าแล้วแจ้งให้กรอกชื่อ และไม่ไปหน้าชำระเงิน', async ({ page }) => {
    await page.goto('/signup');
    await submitSignupForm(page);
    await expect(page.getByText(/กรุณากรอกชื่อ-นามสกุล/).first()).toBeVisible();
    await expect(page).toHaveURL(/\/signup/);
  });

  test('อีเมลองค์กรถูกปฏิเสธ', async ({ page }) => {
    await page.goto('/signup');
    await fillSignupApplicant(page, { ...fakePerson('signup'), email: 'tsrmtest.org@example-hospital.co.th' }, '3 Embryologist');
    await submitSignupForm(page);
    await expect(page.getByText(/ไม่อนุญาตให้ใช้อีเมลองค์กร/).first()).toBeVisible();
    await expect(page).toHaveURL(/\/signup/);
  });

  test('ตำแหน่ง RM ไม่กรอกเลข ว. แล้วส่งไม่ได้', async ({ page }) => {
    await page.goto('/signup');
    await fillSignupApplicant(page, fakePerson('signup'), '1 RM');
    await page.getByPlaceholder('เช่น ว.12345').fill('');
    await submitSignupForm(page);
    await expect(page.getByText(/กรุณากรอกเลข ว\./).first()).toBeVisible();
    await expect(page).toHaveURL(/\/signup/);
  });

  test('สมัครซ้ำด้วยอีเมลที่มีใบสมัครค้างอยู่ถูกปฏิเสธ', async ({ page }) => {
    const person = fakePerson('signup');
    await page.goto('/signup');
    await fillSignupApplicant(page, person, '3 Embryologist');
    await submitSignupForm(page);
    await attachSlipAndConfirm(page);
    await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });

    await page.goto('/signup');
    // ร่างเดิมอาจถูกกู้กลับมา ล้างฟอร์มก่อนกรอกใหม่ด้วยอีเมลเดิม
    await page.reload();
    await fillSignupApplicant(page, { ...fakePerson('signup'), email: person.email }, '3 Embryologist');
    await submitSignupForm(page);
    await expect(page.getByText(/มีคำขอสมัครสมาชิกอยู่ระหว่างรอเจ้าหน้าที่ตรวจสอบสลิปแล้ว/).first()).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/signup/);
    expect(await findMembershipSlipsFor(person.email)).toHaveLength(1);
  });
});

test.afterAll(closeDb);
