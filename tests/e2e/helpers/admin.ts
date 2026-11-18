// ล็อกอินแอดมินผ่านหน้าเว็บ อ่านรหัสจาก .env ตอนรัน ไม่เขียนรหัสลงไฟล์เทสต์
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

function envValue(key: string): string {
  const line = readFileSync('.env', 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${key}=`));
  return (line ?? '').slice(key.length + 1).trim().replace(/^["']|["']$/g, '');
}

export function adminCredentials() {
  return { username: envValue('ADMIN_USERNAME'), password: envValue('ADMIN_PASSWORD') };
}

// คุกกี้ session แอดมินที่ได้จากการล็อกอินครั้งก่อน ใช้ซ้ำข้ามกรณีทดสอบ
// เพราะ /api/admin/auth/login จำกัด 5 ครั้งต่อนาที และบล็อก 15 นาทีเมื่อเกินซ้ำ
const ADMIN_STATE_FILE = 'tests/.tmp/admin-session-cookies.json';
const homeHeading = (page: Page) => page.getByRole('heading', { name: 'กล่องเครื่องมือ', level: 1 });

async function resumeSavedSession(page: Page): Promise<boolean> {
  if (!existsSync(ADMIN_STATE_FILE)) return false;
  try {
    await page.context().addCookies(JSON.parse(readFileSync(ADMIN_STATE_FILE, 'utf8')));
    const me = await page.request.get('/api/admin/settings');
    if (!me.ok()) return false;
    await page.goto('/admin', { waitUntil: 'networkidle' });
    await expect(homeHeading(page)).toBeVisible({ timeout: 30_000 });
    return true;
  } catch {
    return false;
  }
}

export async function loginAsAdmin(page: Page) {
  if (await resumeSavedSession(page)) return;
  await page.context().clearCookies();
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
  await expect(homeHeading(page)).toBeVisible({ timeout: 30_000 });
  writeFileSync(ADMIN_STATE_FILE, JSON.stringify(await page.context().cookies()));
}

/** แอดมินค้นหาใบสมัครสมาชิกในหน้าตรวจสอบการชำระเงินแล้วกดอนุมัติ คืนเลขสมาชิกจากข้อความแจ้ง */
export async function approveMembershipApplication(page: Page, nameTh: string): Promise<string> {
  await page.getByRole('button', { name: /ตรวจสลิปที่รออนุมัติ/ }).click();
  await page.getByPlaceholder(/ค้นหาชื่อ, เลขสมาชิก/).fill(nameTh);
  const card = page.locator('div', { has: page.getByRole('heading', { name: nameTh }) })
    .filter({ has: page.getByRole('button', { name: 'อนุมัติ', exact: true }) }).last();
  await expect(card.getByText('คำขอสมัครสมาชิกใหม่')).toBeVisible({ timeout: 20_000 });
  await card.getByRole('button', { name: 'อนุมัติ', exact: true }).click();
  const toast = page.getByRole('status').filter({ hasText: /อนุมัติสิทธิ์และสร้างบัญชีสมาชิกเรียบร้อยแล้ว/ });
  await expect(toast).toBeVisible({ timeout: 30_000 });
  return (await toast.textContent())?.match(/รหัสสมาชิก:\s*([0-9A-Za-z-]+)/)?.[1] ?? '';
}

/** แอดมินอนุมัติทุกรายการที่รอตรวจของคำค้นนี้ (รายการหลักและรายการลงเพิ่ม) คืนจำนวนที่อนุมัติ */
export async function approveAllPendingFor(page: Page, searchText: string): Promise<number> {
  await page.getByRole('button', { name: /ตรวจสลิปที่รออนุมัติ/ }).click();
  await page.getByPlaceholder(/ค้นหาชื่อ, เลขสมาชิก/).fill(searchText);
  // รอรายการสลิปโหลดเสร็จ (ปุ่มรีเฟรชกดได้) และมีผลค้นหาอย่างน้อยหนึ่งรายการ
  await expect(page.getByRole('button', { name: 'รีเฟรช' })).toBeEnabled({ timeout: 60_000 });
  await expect(page.getByRole('heading', { level: 3 }).filter({ hasText: searchText }).first()).toBeVisible({ timeout: 30_000 });
  let approved = 0;
  for (let i = 0; i < 6; i++) {
    const button = page.getByRole('button', { name: 'อนุมัติ', exact: true }).first();
    if (!(await button.isVisible().catch(() => false))) break;
    await button.click();
    await expect(page.getByRole('status').filter({ hasText: /อนุมัติ/ })).toBeVisible({ timeout: 30_000 });
    approved += 1;
    await expect(page.getByRole('status')).toHaveCount(0, { timeout: 10_000 });
  }
  return approved;
}
