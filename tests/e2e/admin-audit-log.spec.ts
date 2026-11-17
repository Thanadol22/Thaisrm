// บันทึกการใช้งานแอดมิน: รายการที่ทำสำเร็จต้องถูกบันทึกพร้อมชื่อแอดมิน รายการที่ล้มเหลวหรือไม่ได้เปลี่ยนอะไรต้องไม่ถูกบันทึก
// ใช้รายชื่อ Fellow สมมติ (อีเมล @example.test) และลบทิ้งตอนจบ
import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin, adminCredentials } from './helpers/admin';
import { watchProblems, attachProblems, dismissCookieBannerWhenShown } from './helpers/browser';

async function auditFor(page: Page, q: string) {
  const res = await page.request.get(`/api/admin/audit-logs?pageSize=100&q=${encodeURIComponent(q)}`);
  expect(res.status()).toBe(200);
  return (await res.json()).data.logs as Array<{ action: string; target: string; targetId: string | null; summary: string; actorUsername: string }>;
}

test('แอดมินแก้รายชื่อ Fellow แล้วบันทึกการใช้งานตรงกับที่ทำจริง', async ({ page, isMobile }, testInfo) => {
  test.skip(isMobile, 'ตรวจข้อมูลฝั่งเซิร์ฟเวอร์ จอคอมพอ หน้าจอมือถือตรวจใน admin-portal.spec');
  test.setTimeout(5 * 60_000);
  await dismissCookieBannerWhenShown(page);
  const problems = watchProblems(page);
  await loginAsAdmin(page);
  const { username } = adminCredentials();

  const tag = `tsrmtest-audit-${Date.now().toString(36)}`;
  const name = `ทดสอบบันทึก ${tag}`;
  const email = `${tag}@example.test`;

  // 1) เพิ่ม
  const created = await page.request.post('/api/admin/fellows', { data: { fullNameTh: name, email } });
  expect(created.status()).toBe(200);
  const id = String((await created.json()).data.id);

  // 2) เพิ่มซ้ำ: ถูกปฏิเสธ ต้องไม่ถูกบันทึก
  const dup = await page.request.post('/api/admin/fellows', { data: { fullNameTh: name, email } });
  expect(dup.status()).toBe(409);
  // 3) ข้อมูลไม่ครบ: ถูกปฏิเสธ ต้องไม่ถูกบันทึก
  const bad = await page.request.post('/api/admin/fellows', { data: { fullNameTh: name } });
  expect(bad.status()).toBe(400);

  // 4) แก้หมายเหตุ 5) ปิดสิทธิ์
  expect((await page.request.patch(`/api/admin/fellows/${id}`, { data: { fullNameTh: name, email, note: tag } })).status()).toBe(200);
  expect((await page.request.patch(`/api/admin/fellows/${id}`, { data: { isActive: false } })).status()).toBe(200);

  // 6) ลบ 7) ลบซ้ำ: ไม่มีรายชื่อแล้ว ต้องไม่ถูกบันทึกว่าลบอีกครั้ง
  expect((await page.request.delete(`/api/admin/fellows/${id}`)).status()).toBe(200);
  const deleteAgain = await page.request.delete(`/api/admin/fellows/${id}`);

  const logs = (await auditFor(page, tag)).concat(await auditFor(page, id))
    .filter((l, i, all) => all.findIndex((x) => JSON.stringify(x) === JSON.stringify(l)) === i)
    .filter((l) => l.target === 'fellow' && (l.targetId === id || l.summary.includes(tag)));
  await testInfo.attach('audit-logs', { body: JSON.stringify(logs, null, 2), contentType: 'application/json' });

  const actions = logs.map((l) => l.action).sort();
  expect(logs.every((l) => l.actorUsername === username), 'บันทึกชื่อแอดมินที่ทำรายการ').toBe(true);
  expect(actions, `ลบซ้ำตอบ ${deleteAgain.status()}`).toEqual(['create', 'delete', 'update', 'update']);

  // หน้าเมนูบันทึกการใช้งานแสดงรายการที่ค้นด้วยชื่อได้
  await page.evaluate(() => {
    history.pushState({}, '', '/admin?tab=audit-log');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await page.getByPlaceholder('ค้นหาจากชื่อรายการหรือรหัสรายการ').fill(tag);
  await expect(page.getByText(name).first()).toBeVisible({ timeout: 20_000 });

  await attachProblems(problems, testInfo);
  expect(problems.pageErrors).toEqual([]);
  expect(problems.serverErrors).toEqual([]);
});
