// แดชบอร์ด: ยอดชำระเงินรวมต้องเท่ายอดรับเงินแล้วในสมุดรายได้ (ไม่รวมบิลชำระภายหลังที่อนุมัติแต่ยังไม่จ่าย)
import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './helpers/admin';
import { watchProblems, attachProblems, dismissCookieBannerWhenShown } from './helpers/browser';

test('ยอดชำระเงินรวมบนแดชบอร์ดเท่ายอดรับเงินแล้วในสมุดรายได้ ทั้งรวมทุกรอบและรายรอบ', async ({ page }, testInfo) => {
  test.setTimeout(3 * 60_000);
  await dismissCookieBannerWhenShown(page);
  const problems = watchProblems(page);
  await loginAsAdmin(page);

  const ledger = (await (await page.request.get('/api/admin/revenue/ledger')).json()).data;
  const entries: { meetingId: string; bucket: string; amount: number }[] = Array.isArray(ledger) ? ledger : ledger.entries;
  const received = (meetingId?: string) =>
    entries.filter((e) => e.bucket === 'received' && (!meetingId || e.meetingId === meetingId)).reduce((s, e) => s + e.amount, 0);
  // ต้องมีบิลชำระภายหลังที่อนุมัติแล้วอยู่ในรอบที่เลือก ไม่งั้นเทสต์จับบั๊กเดิมไม่ได้
  const meetingWithOutstanding = entries.find((e) => e.bucket === 'outstanding')?.meetingId;
  expect(meetingWithOutstanding, 'ต้องมีบิลค้างชำระในฐาน Local').toBeTruthy();

  await page.evaluate(() => {
    history.pushState({}, '', '/admin?tab=dashboard');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  const card = page.locator('div', { has: page.getByText('ยอดชำระเงินรวม', { exact: true }) }).filter({ hasText: '฿)' }).last();
  const amountOf = async () => Number(((await card.innerText()).match(/\(([\d,]+) ฿\)/)?.[1] || '').replace(/,/g, ''));
  const select = page.locator('main select').filter({ has: page.locator('option', { hasText: 'รวมทุกรอบ' }) });
  await expect(select).toBeVisible({ timeout: 30_000 });

  await select.selectOption({ label: '🌐 รวมทุกรอบการประชุม' });
  await expect.poll(amountOf).toBe(received());

  const option = select.locator('option', { hasText: `[${meetingWithOutstanding}]` });
  await select.selectOption({ label: (await option.textContent())!.trim() });
  await expect.poll(amountOf).toBe(received(meetingWithOutstanding));

  await attachProblems(problems, testInfo);
  expect(problems.pageErrors).toEqual([]);
  expect(problems.serverErrors).toEqual([]);
});
