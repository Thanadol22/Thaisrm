// ล็อกอินแอดมินผ่านหน้าเว็บ อ่านรหัสจาก .env ตอนรัน ไม่เขียนรหัสลงไฟล์เทสต์
import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

function envValue(key: string): string {
  const line = readFileSync('.env', 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  return (line ?? '').slice(key.length + 1).trim().replace(/^["']|["']$/g, '');
}

export function adminCredentials() {
  return { username: envValue('ADMIN_USERNAME'), password: envValue('ADMIN_PASSWORD') };
}

export async function loginAsAdmin(page: Page) {
  const { username, password } = adminCredentials();
  await page.goto('/admin', { waitUntil: 'networkidle' });
  const userBox = page.getByPlaceholder('ระบุชื่อผู้ใช้หรืออีเมล');
  const passBox = page.locator('input[type=password]').first();
  // ช่องกรอกเป็น controlled input ถ้าพิมพ์ก่อน hydrate ค่าจะถูกล้าง จึงกรอกซ้ำจนค่าติด
  await expect(async () => {
    await userBox.fill(username);
    await passBox.fill(password);
    await expect(userBox).toHaveValue(username, { timeout: 500 });
    await expect(passBox).toHaveValue(password, { timeout: 500 });
  }).toPass({ timeout: 15_000 });
  await page.getByRole('button', { name: 'เข้าสู่ระบบจัดการ' }).click();
  // จอมือถือซ่อนเมนูข้างไว้หลังปุ่ม จึงรอหัวข้อหน้าแรกแทนปุ่มออกจากระบบ
  await expect(page.getByRole('heading', { name: 'กล่องเครื่องมือ', level: 1 })).toBeVisible({ timeout: 30_000 });
}

/** แอดมินค้นหาใบสมัครสมาชิกในหน้าตรวจสอบการชำระเงินแล้วกดอนุมัติ คืนเลขสมาชิกจากข้อความแจ้ง */
export async function approveMembershipApplication(page: Page, nameTh: string): Promise<string> {
  await page.getByRole('button', { name: /^ตรวจสลิปที่รออนุมัติ/ }).click();
  await page.getByPlaceholder(/ค้นหาชื่อ, เลขสมาชิก/).fill(nameTh);
  const card = page.locator('div', { has: page.getByRole('heading', { name: nameTh }) })
    .filter({ has: page.getByRole('button', { name: 'อนุมัติ', exact: true }) }).last();
  await expect(card.getByText('คำขอสมัครสมาชิกใหม่')).toBeVisible({ timeout: 20_000 });
  await card.getByRole('button', { name: 'อนุมัติ', exact: true }).click();
  const toast = page.getByRole('status').filter({ hasText: /อนุมัติสิทธิ์และสร้างบัญชีสมาชิกเรียบร้อยแล้ว/ });
  await expect(toast).toBeVisible({ timeout: 30_000 });
  return (await toast.textContent())?.match(/รหัสสมาชิก:\s*([0-9A-Za-z-]+)/)?.[1] ?? '';
}
