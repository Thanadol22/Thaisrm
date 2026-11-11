import { defineConfig, devices } from '@playwright/test';

// ไม่ใช้ webServer ของ Playwright เพราะเซิร์ฟเวอร์ต้องเริ่มผ่าน start-test-server.ps1 เพื่อให้อีเมลเข้า sink
export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'tests/.tmp/playwright-results',
  globalSetup: './tests/setup/require-server.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // เส้นทางผู้ใช้จริงยาว (กรอกหลายคน อัปโหลดหลายไฟล์ แอดมินอนุมัติ) 30 วินาทีไม่พอ
  timeout: 120_000,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'tests/.tmp/playwright-report' }]],
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});
