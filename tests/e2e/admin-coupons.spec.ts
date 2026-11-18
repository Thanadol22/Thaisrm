// เมนูจัดการคูปอง: สิทธิ์ที่ใช้ไปของบริษัทที่ไม่มีโควต้าต้องนับรวมรหัสเก่าที่ถูกหมุนแล้ว
// (เคยนับเฉพาะรหัสล่าสุด ซึ่งเริ่มที่ 0 ทุกครั้งที่หมุน การ์ดสรุปจึงต่ำกว่าจริง)
import { test, expect } from '@playwright/test';
import { loginAsAdmin } from './helpers/admin';
import { closeDb, createSponsorWithoutQuota, db } from './helpers/db';
import { watchProblems, attachProblems, dismissCookieBannerWhenShown } from './helpers/browser';

test.afterAll(closeDb);

test('บริษัทไม่มีโควต้า หมุนรหัสแล้ว: การ์ดสรุปนับสิทธิ์รวมทุกรหัส (API ตรวจบนจอคอม)', async ({ page }, testInfo) => {
  test.setTimeout(3 * 60_000);
  // ค่าจาก API ไม่ขึ้นกับขนาดจอ ตรวจบนจอคอมครั้งเดียว ส่วนการ์ดสรุปในหน้าเมนูตรวจทั้งสองจอ
  const isDesktop = testInfo.project.name === 'desktop';
  await dismissCookieBannerWhenShown(page);
  const problems = watchProblems(page);
  const tag = `${Date.now().toString(36)}${isDesktop ? 'd' : 'm'}`;
  const company = `บริษัท ทดสอบหมุนคูปอง ${tag} จำกัด`;
  const meetingId = 'MOCK-NOW';
  const sponsor = await createSponsorWithoutQuota({ name: company, email: `tsrmtest.coupon.${tag}@example.test`, contact: 'ทดสอบ' });
  const base = { company_name: company, meeting_id: meetingId, discount_type: 'fixed', discount_value: 500, applicable_type: 'all' };
  // สิทธิ์เริ่มต้น 5: ใช้ 2 แล้วหมุนเป็นรหัสใหม่ 3 สิทธิ์ ใช้อีก 1
  const old = await db().coupons.create({ data: { ...base, code: `TSRMTEST-${tag}-A`, max_uses: 5, used_count: 2, is_active: false, created_at: new Date(Date.now() - 60_000) } });
  const cur = await db().coupons.create({ data: { ...base, code: `TSRMTEST-${tag}-B`, max_uses: 3, used_count: 1, is_active: true } });
  try {
    await loginAsAdmin(page);
    const list = (await (await page.request.get(`/api/coupons?meetingId=${meetingId}`)).json()).data as any[];
    if (isDesktop) {
      for (const code of [old.code, cur.code]) {
        const c = list.find((x) => x.code === code);
        expect(c, code).toBeTruthy();
        expect([c.used_seats, c.quota_seats], code).toEqual([3, 5]);
      }
    }

    // การ์ดสรุปของ MOCK-NOW ต้องเท่าผลรวมจาก API ของรหัสล่าสุดแต่ละบริษัท
    const latest = new Map<string, any>();
    for (const c of [...list].sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at))) {
      const k = `${String(c.company_name).trim().toLowerCase()}_${c.meeting_id}`;
      if (!latest.has(k)) latest.set(k, c);
    }
    const used = [...latest.values()].reduce((s, c) => s + c.used_seats, 0);
    await page.evaluate(() => {
      history.pushState({}, '', '/admin?tab=coupons');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const select = page.locator('main select').filter({ has: page.locator('option', { hasText: 'ทุกงานประชุม' }) });
    await expect(select).toBeVisible({ timeout: 30_000 });
    await select.selectOption({ label: (await select.locator('option', { hasText: `(${meetingId})` }).textContent())!.trim() });
    const usedCard = page.locator('div', { has: page.getByText('สิทธิ์ที่ใช้ไปแล้ว', { exact: true }) }).filter({ hasText: 'จากทั้งหมด' }).last();
    await expect.poll(async () => Number((await usedCard.innerText()).match(/สิทธิ์ที่ใช้ไปแล้ว\s+(\d+)/)?.[1])).toBe(used);
    expect(used).toBeGreaterThanOrEqual(3);
  } finally {
    await db().coupons.deleteMany({ where: { id: { in: [old.id, cur.id] } } });
    await db().sponsors.delete({ where: { id: sponsor.id } });
  }

  await attachProblems(problems, testInfo);
  expect(problems.pageErrors).toEqual([]);
  expect(problems.serverErrors).toEqual([]);
});
