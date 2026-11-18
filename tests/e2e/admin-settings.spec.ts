// ตั้งค่าระบบ: ค่าสมัครสมาชิกที่ลบจนว่างหรือผิดรูปแบบต้องไม่ถูกบันทึก (เคยถูกบันทึกเป็น 0 บาท)
import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './helpers/admin';
import { watchProblems, attachProblems, dismissCookieBannerWhenShown } from './helpers/browser';

test('ลบค่าสมัครสมาชิกจนว่างแล้วกดบันทึก: แจ้งเตือนและค่าเดิมไม่เปลี่ยน', async ({ page }, testInfo) => {
  test.setTimeout(3 * 60_000);
  await dismissCookieBannerWhenShown(page);
  const problems = watchProblems(page);
  await loginAsAdmin(page);

  const read = async () => (await (await page.request.get('/api/admin/settings')).json()).data.annual_membership_fee as number;
  const before = await read();

  // API: ค่าว่าง ติดลบ ไม่ใช่ตัวเลข และ null ต้องถูกปฏิเสธ
  for (const value of ['', '-5', 'abc', null, -1]) {
    const res = await page.request.post('/api/admin/settings', { data: { annual_membership_fee: value } });
    expect(res.status(), `annual_membership_fee=${JSON.stringify(value)}`).toBe(400);
  }
  expect(await read()).toBe(before);

  // หน้าจอ: ลบตัวเลขในช่องแล้วกดบันทึก
  await page.evaluate(() => {
    history.pushState({}, '', '/admin?tab=settings');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  const fee = page.locator('input[type=number][placeholder="1000"]');
  await expect(fee).toHaveValue(String(before), { timeout: 20_000 });
  await fee.fill('');
  await expect(fee).toHaveValue('');
  await page.getByRole('button', { name: 'บันทึกการตั้งค่า' }).click();
  await expect(page.getByText('กรุณากรอกค่าสมัครสมาชิกเป็นตัวเลขตั้งแต่ 0 ขึ้นไป')).toBeVisible();
  expect(await read()).toBe(before);

  await attachProblems(problems, testInfo);
  expect(problems.pageErrors).toEqual([]);
  expect(problems.serverErrors).toEqual([]);
});

test('ข้อความปฏิเสธสลิปจากตั้งค่าระบบถูกเติมเมื่อเลือกเหตุผลสลิปไม่ถูกต้อง', async ({ page }, testInfo) => {
  test.setTimeout(3 * 60_000);
  await dismissCookieBannerWhenShown(page);
  const problems = watchProblems(page);
  await loginAsAdmin(page);

  const original = (await (await page.request.get('/api/admin/settings')).json()).data.slip_rejection_reason as string;
  const testReason = `ข้อความทดสอบ tsrmtest ${Date.now()}`;
  try {
    expect((await page.request.post('/api/admin/settings', { data: { slip_rejection_reason: testReason } })).status()).toBe(200);

    await page.evaluate(() => {
      history.pushState({}, '', '/admin?tab=verify-slip');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const reject = page.getByRole('button', { name: 'ปฏิเสธ', exact: true }).first();
    await expect(reject).toBeVisible({ timeout: 30_000 });
    await reject.click();
    await page.getByRole('button', { name: /สลิปไม่ถูกต้อง/ }).click();
    await expect(page.locator('textarea')).toHaveValue(testReason);
    // ปิดหน้าต่างโดยไม่ปฏิเสธจริง
    await page.getByRole('button', { name: 'ยกเลิก', exact: true }).click();
    await expect(page.locator('textarea')).toHaveCount(0);
  } finally {
    await page.request.post('/api/admin/settings', { data: { slip_rejection_reason: original } });
  }

  await attachProblems(problems, testInfo);
  expect(problems.pageErrors).toEqual([]);
  expect(problems.serverErrors).toEqual([]);
});

test('ปุ่มคืนค่าเริ่มต้นเปลี่ยนแค่ค่าในฟอร์ม ไม่บันทึกจนกว่าจะกดบันทึก', async ({ page }, testInfo) => {
  test.setTimeout(3 * 60_000);
  await dismissCookieBannerWhenShown(page);
  const problems = watchProblems(page);
  await loginAsAdmin(page);

  const before = (await (await page.request.get('/api/admin/settings')).json()).data;
  await page.evaluate(() => {
    history.pushState({}, '', '/admin?tab=settings');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  const nameEn = page.locator('label:has-text("ชื่อสมาคม (ภาษาอังกฤษ)") + input');
  await expect(nameEn).toHaveValue(before.association_name_en, { timeout: 20_000 });
  await nameEn.fill('tsrmtest unsaved name');

  const writes: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' && r.url().includes('/api/admin/settings')) writes.push(r.url()); });
  await page.getByRole('button', { name: 'คืนค่าเริ่มต้น' }).click();
  await expect(nameEn).toHaveValue('Thai Society for Reproductive Medicine');
  expect(problems.dialogs).toEqual(['คุณต้องการรีเซ็ตการตั้งค่าทั้งหมดกลับเป็นค่าเริ่มต้นของระบบหรือไม่?']);
  await page.waitForTimeout(500);
  expect(writes).toEqual([]);
  const after = (await (await page.request.get('/api/admin/settings')).json()).data;
  expect(after).toEqual(before);

  await attachProblems(problems, testInfo);
  expect(problems.pageErrors).toEqual([]);
  expect(problems.serverErrors).toEqual([]);
});
