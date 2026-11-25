// ตัวช่วยเก็บข้อผิดพลาดที่ผู้ใช้มองไม่เห็นแต่เป็นบั๊ก: error ใน console, หน้าพัง และ API ที่ตอบ 5xx
import type { Page, TestInfo } from '@playwright/test';

export interface PageProblems {
  consoleErrors: string[];
  pageErrors: string[];
  serverErrors: string[];
  /** ข้อความใน alert/confirm ทุกอัน (เทสต์กดตกลงเหมือนผู้ใช้) */
  dialogs: string[];
}

const IGNORED_CONSOLE = [
  /Download the React DevTools/i,
  /\[Fast Refresh\]/i,
  /\[HMR\]/i,
];

export function watchProblems(page: Page): PageProblems {
  const problems: PageProblems = { consoleErrors: [], pageErrors: [], serverErrors: [], dialogs: [] };
  // Playwright กดยกเลิก dialog เองโดยไม่บอก ซึ่งต่างจากผู้ใช้จริง จึงบันทึกข้อความแล้วกดตกลง
  page.on('dialog', async (dialog) => {
    problems.dialogs.push(dialog.message());
    await dialog.accept().catch(() => {});
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (IGNORED_CONSOLE.some((re) => re.test(text))) return;
    problems.consoleErrors.push(text);
  });
  page.on('pageerror', (err) => problems.pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 500 && res.url().includes('/api/')) {
      problems.serverErrors.push(`${res.status()} ${res.request().method()} ${res.url()}`);
    }
  });
  return problems;
}

/**
 * ตั้งค่าคุกกี้ไว้ก่อนเปิดหน้า เหมือนผู้ใช้ที่เคยกด "ใช้เฉพาะที่จำเป็น" แล้ว
 * แถบคุกกี้บังปุ่มด้านล่าง และอยู่ใต้ฉากหลังของหน้าต่าง จึงกดปิดตอนหน้าต่างเปิดอยู่ไม่ได้
 */
export async function dismissCookieBannerWhenShown(page: Page, version = 1 /* CONSENT_VERSION ใน lib/privacy/consent.ts */) {
  await page.addInitScript((v) => {
    localStorage.setItem('tsrm_cookie_consent', JSON.stringify({ version: v, analytics: false, decidedAt: new Date().toISOString() }));
  }, version);
}

export async function attachProblems(problems: PageProblems, testInfo: TestInfo) {
  await testInfo.attach('page-problems', {
    body: JSON.stringify(problems, null, 2),
    contentType: 'application/json',
  });
}

/**
 * ไฟล์ต้องขึ้น Blob จริง ยกเว้นเซิร์ฟเวอร์ที่เปิดด้วย -NoBlob (ตอบ 503) ไฟล์อยู่ในเครื่อง และไม่นับ 503 นั้นเป็นปัญหา
 */
export async function uploadedUrlPattern(page: Page, problems: PageProblems): Promise<RegExp> {
  if ((await page.request.post('/api/upload', { data: {} })).status() !== 503) return /blob\.vercel-storage\.com/;
  problems.serverErrors = problems.serverErrors.filter((e) => !/^503 POST .*\/api\/upload$/.test(e));
  return /^\/uploads\//;
}
