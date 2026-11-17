// พอร์ทัลแอดมิน: เปิดทุกเมนูหลังล็อกอิน ทุกหน้าต้องไม่มี error ใน console หน้าไม่พัง และ API ไม่ตอบ 5xx
// ล็อกอินครั้งเดียวต่อเทสต์ เพราะหน้าเข้าสู่ระบบแอดมินจำกัดจำนวนครั้งต่อนาที
import { test, expect, type Page } from '@playwright/test';
import { loginAsAdmin } from './helpers/admin';
import { watchProblems, attachProblems, dismissCookieBannerWhenShown } from './helpers/browser';

/** ต้องตรงกับ VALID_ADMIN_TABS ใน app/admin/page.tsx */
const ADMIN_TABS = [
  'dashboard', 'tools', 'forms', 'revenue-ledger', 'revenue-report', 'company-revenue',
  'members', 'registration-history', 'add-meeting', 'meeting-history', 'sponsors', 'coupons',
  'verify-slip', 'verify-attendees', 'export-history', 'receipt-requests', 'fellows', 'emails',
  'audit-log', 'settings',
] as const;

/** สลับแท็บแบบเดียวกับปุ่มย้อนกลับของเบราว์เซอร์ ใช้ได้ทั้งจอคอมและมือถือ (เมนูมือถือซ่อนอยู่หลังปุ่ม) */
async function openTab(page: Page, tab: string) {
  await page.evaluate((t) => {
    history.pushState({}, '', `/admin?tab=${t}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, tab);
}

/** รอให้คำขอ API ที่แท็บเพิ่งยิงตอบกลับ (แดชบอร์ดมี polling จึงใช้ networkidle ตรง ๆ ไม่ได้) */
async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(800);
}

test('แอดมินเปิดทุกเมนูได้ ไม่มีหน้าพัง error หรือ 5xx', async ({ page }, testInfo) => {
  test.setTimeout(10 * 60_000);
  await dismissCookieBannerWhenShown(page);
  const problems = watchProblems(page);
  // console บอกแค่ว่ามี 404 ไม่บอก URL จึงเก็บ URL ของคำขอที่ตอบ 4xx ไว้ประกอบ
  const clientErrors: string[] = [];
  page.on('response', (res) => {
    if (res.status() >= 400 && res.status() < 500) clientErrors.push(`${res.status()} ${res.request().method()} ${res.url()}`);
  });
  await loginAsAdmin(page);
  await settle(page);

  const perTab: Record<string, { console: string[]; page: string[]; server: string[]; dialogs: string[]; client: string[]; errorText: string | null }> = {};
  for (const tab of ADMIN_TABS) {
    const before = {
      console: problems.consoleErrors.length,
      page: problems.pageErrors.length,
      server: problems.serverErrors.length,
      dialogs: problems.dialogs.length,
      client: clientErrors.length,
    };
    await openTab(page, tab);
    await settle(page);
    await expect(page).toHaveURL(new RegExp(`tab=${tab}`));
    // ข้อความ error ที่แสดงบนหน้าจอ (error boundary ของ Next หรือกล่องแจ้งโหลดข้อมูลไม่สำเร็จ)
    const errorText = await page
      .getByText(/Application error|Unhandled Runtime Error|โหลดข้อมูลไม่สำเร็จ|เกิดข้อผิดพลาดในการโหลด/)
      .first()
      .textContent({ timeout: 500 })
      .catch(() => null);
    perTab[tab] = {
      console: problems.consoleErrors.slice(before.console),
      page: problems.pageErrors.slice(before.page),
      server: problems.serverErrors.slice(before.server),
      dialogs: problems.dialogs.slice(before.dialogs),
      client: clientErrors.slice(before.client),
      errorText,
    };
  }

  await attachProblems(problems, testInfo);
  await testInfo.attach('per-tab', { body: JSON.stringify(perTab, null, 2), contentType: 'application/json' });
  // สลิปทดสอบ (tsrmtest-) ถูกลบจาก Blob ตามที่ผู้ใช้สั่ง แต่รายการยังอยู่ในฐาน Local หน้าจึงโหลดรูปไม่เจอ ไม่ใช่บั๊ก
  const deletedTestFile = (e: string) => /^404 GET https:\/\/[^/]+\.blob\.vercel-storage\.com\/.*tsrmtest-/.test(e);
  for (const p of Object.values(perTab)) {
    const ignored = p.client.filter(deletedTestFile).length;
    p.client = p.client.filter((e) => !deletedTestFile(e));
    let toDrop = ignored;
    p.console = p.console.filter((c) => !(toDrop > 0 && /status of 404/.test(c) && toDrop--));
  }
  const failing = Object.entries(perTab).filter(
    ([, p]) => p.console.length || p.page.length || p.server.length || p.dialogs.length || p.client.length || p.errorText,
  );
  expect(failing, JSON.stringify(Object.fromEntries(failing), null, 2)).toEqual([]);
});
