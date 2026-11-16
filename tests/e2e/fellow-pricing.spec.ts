// ราคา Fellow: แอดมินลงทะเบียนให้ ระบบตรวจรายชื่อในตาราง fellows แล้วเลือก Fellow และคิดราคาให้เอง
// ผู้ลงทะเบียนเองไม่ได้ราคา Fellow แม้อยู่ในรายชื่อ
// ราคาอ่านจากตารางราคาของการประชุมในฐาน Local ตอนรัน ไม่ฝังตัวเลขในเทสต์
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fakePerson, type FakePerson } from './helpers/data';
import { attachProblems, dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, createActiveMember, db } from './helpers/db';
import { loginAsAdmin } from './helpers/admin';
import { acceptConsentAndContinue, expectNoPageProblems, openConferenceForm } from './helpers/flows';

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

const MEETING = 'TSRM35';
let MEETING_NAME = '';
let mainPrice = { member: 0, fellow: 0 };

let adminContext: BrowserContext;
let admin: Page;
test.beforeAll(async ({ browser }) => {
  const meeting = await db().meetings.findUnique({ where: { meeting_id: MEETING }, select: { pricing_tiers: true, meeting_name: true } });
  MEETING_NAME = meeting?.meeting_name ?? '';
  const tiers = meeting?.pricing_tiers as { participant?: { onsiteMember?: number }; fellow?: { onsiteMember?: number } } | null;
  mainPrice = { member: Number(tiers?.participant?.onsiteMember) || 0, fellow: Number(tiers?.fellow?.onsiteMember) || 0 };
  expect(mainPrice.fellow, 'การประชุมต้องตั้งราคา Fellow สมาชิกแบบที่งานไว้').toBeGreaterThan(0);
  expect(mainPrice.fellow).not.toBe(mainPrice.member);
  const latest = await db().meetings.findFirst({
    where: { status: { in: ['upcoming', 'ongoing'] } },
    orderBy: { meeting_date: 'desc' },
    select: { meeting_id: true },
  });
  expect(latest?.meeting_id, 'รอบล่าสุดในฐาน Local ต้องเป็น TSRM35').toBe(MEETING);

  adminContext = await browser.newContext();
  admin = await adminContext.newPage();
  await loginAsAdmin(admin);
});

test.afterAll(async () => {
  await adminContext?.close();
  await closeDb();
});

test.beforeEach(async ({ page }) => {
  await dismissCookieBannerWhenShown(page);
});

async function createFellowMember(tag: string): Promise<{ person: FakePerson; memberNo: string }> {
  const person = fakePerson(tag);
  const memberNo = await createActiveMember(person);
  await db().fellows.create({
    data: { member_no: memberNo, full_name_th: person.nameTh, full_name_en: person.nameEn, email: person.email, source: 'manual', verified_by: 'e2e' },
  });
  return { person, memberNo };
}

/**
 * เปิดหน้าลงทะเบียนของแอดมิน แล้วกรอกเลขสมาชิก
 * แบบฟอร์มต้องเริ่มที่รอบล่าสุด (รอบที่ยังไม่จบ วันประชุมใหม่สุด = TSRM35) โดยแอดมินไม่ต้องเลือกเอง
 */
async function openAdminRegistration(memberNo: string) {
  await admin.goto('/admin?tab=verify-attendees');
  await admin.getByRole('button', { name: 'ลงทะเบียนผู้เข้าร่วม' }).first().click();
  await expect(admin.getByRole('heading', { name: 'ลงทะเบียนผู้เข้าร่วม' })).toBeVisible();
  const meetingSelect = admin.locator('form select').first();
  await expect(meetingSelect).toHaveValue(MEETING, { timeout: 20_000 });
  await expect(meetingSelect.locator('option:checked')).toContainText(MEETING_NAME);
  await admin.getByPlaceholder('กรอกเลขสมาชิก เว้นว่างหากไม่ใช่สมาชิก').fill(memberNo);
}

const totalText = () => admin.getByText('ยอดชำระรวม').locator('xpath=..');
const baht = (n: number) => `${n.toLocaleString('en-US')} บาท`;

async function submitPayLater() {
  await admin.getByRole('radio', { name: 'ชำระภายหลัง' }).check();
  await admin.getByRole('button', { name: 'บันทึกการลงทะเบียน' }).click();
}

async function adminSlipOf(memberNo: string) {
  const find = () => db().payment_slips.findFirst({ where: { member_no: memberNo, meeting_id: MEETING }, orderBy: { created_at: 'desc' } });
  await expect.poll(async () => Boolean(await find()), { timeout: 20_000 }).toBe(true);
  return (await find())!;
}

test('แอดมินลงทะเบียนให้สมาชิกที่อยู่ในรายชื่อ Fellow: ระบบเลือก Fellow และคิดราคา Fellow', async ({}, testInfo) => {
  const problems = watchProblems(admin);
  const { memberNo } = await createFellowMember('fellow');
  await openAdminRegistration(memberNo);

  await expect(admin.getByText('อยู่ในรายชื่อ Fellow')).toBeVisible({ timeout: 15_000 });
  await expect(admin.getByRole('checkbox', { name: /ลงทะเบียนเป็น Fellow/ })).toBeChecked();
  await expect(totalText()).toContainText(baht(mainPrice.fellow));
  await admin.screenshot({ path: testInfo.outputPath('fellow-form.png'), fullPage: true });

  await submitPayLater();
  const slip = await adminSlipOf(memberNo);
  expect(slip.amount).toBe(mainPrice.fellow);
  const payload = slip.selected_activities as { isFellow?: boolean; priceTier?: string } | null;
  expect(payload?.isFellow).toBe(true);
  expect(payload?.priceTier).toBe('fellow');

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('แอดมินลงทะเบียนให้สมาชิกที่ไม่อยู่ในรายชื่อ Fellow: ไม่เลือก Fellow และคิดราคาสมาชิกปกติ', async ({}, testInfo) => {
  const problems = watchProblems(admin);
  const person = fakePerson('notfellow');
  const memberNo = await createActiveMember(person);
  await openAdminRegistration(memberNo);

  await expect(admin.getByPlaceholder('ชื่อ-นามสกุล', { exact: true })).toHaveValue(person.nameTh, { timeout: 15_000 });
  await expect(admin.getByText('อยู่ในรายชื่อ Fellow')).toHaveCount(0);
  await expect(admin.getByRole('checkbox', { name: /ลงทะเบียนเป็น Fellow/ })).not.toBeChecked();
  await expect(totalText()).toContainText(baht(mainPrice.member));

  await submitPayLater();
  const slip = await adminSlipOf(memberNo);
  expect(slip.amount).toBe(mainPrice.member);
  expect((slip.selected_activities as { isFellow?: boolean } | null)?.isFellow ?? false).toBe(false);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('สมาชิกที่อยู่ในรายชื่อ Fellow ลงทะเบียนเอง: ได้ราคาสมาชิกปกติ ไม่ใช่ราคา Fellow', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const { person, memberNo } = await createFellowMember('fellowself');
  await openConferenceForm(page);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').fill(memberNo);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').blur();
  await expect(page.getByPlaceholder('ชื่อ-นามสกุล', { exact: true })).toHaveValue(person.nameTh, { timeout: 15_000 });

  await acceptConsentAndContinue(page);
  await page.waitForURL(/\/payment/);
  const shown = (await page.getByText('ยอดที่ต้องชำระ:').locator('xpath=../..').innerText()).replace(/\s+/g, ' ');
  expect(shown).toContain(mainPrice.member.toLocaleString('en-US'));
  expect(shown).not.toContain(` ${mainPrice.fellow.toLocaleString('en-US')} `);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('Fellow ที่แอดมินปิดสิทธิ์แล้ว: ระบบไม่เลือก Fellow และคิดราคาปกติ', async ({}, testInfo) => {
  const problems = watchProblems(admin);
  const { person, memberNo } = await createFellowMember('fellowoff');
  await db().fellows.updateMany({ where: { member_no: memberNo }, data: { is_active: false } });
  await openAdminRegistration(memberNo);

  await expect(admin.getByPlaceholder('ชื่อ-นามสกุล', { exact: true })).toHaveValue(person.nameTh, { timeout: 15_000 });
  await expect(admin.getByText('อยู่ในรายชื่อ Fellow')).toHaveCount(0);
  await expect(admin.getByRole('checkbox', { name: /ลงทะเบียนเป็น Fellow/ })).not.toBeChecked();
  await expect(totalText()).toContainText(baht(mainPrice.member));

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('แอดมินเอาติ๊ก Fellow ออกเอง: บันทึกเป็นราคาปกติ ไม่ใช่ราคา Fellow', async ({}, testInfo) => {
  const problems = watchProblems(admin);
  const { memberNo } = await createFellowMember('fellowuntick');
  await openAdminRegistration(memberNo);

  const fellowBox = admin.getByRole('checkbox', { name: /ลงทะเบียนเป็น Fellow/ });
  await expect(fellowBox).toBeChecked({ timeout: 15_000 });
  await fellowBox.uncheck();
  await expect(totalText()).toContainText(baht(mainPrice.member));

  await submitPayLater();
  const slip = await adminSlipOf(memberNo);
  expect(slip.amount).toBe(mainPrice.member);
  expect((slip.selected_activities as { isFellow?: boolean } | null)?.isFellow ?? false).toBe(false);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});
