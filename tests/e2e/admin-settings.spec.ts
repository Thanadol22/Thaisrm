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
