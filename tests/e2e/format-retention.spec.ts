// รูปแบบการเข้าร่วมต้องไม่สลับ: ลงการประชุมหลักแบบออนไลน์พ่วงเวิร์กช็อป (ที่งานเท่านั้น) แล้วยังเป็นออนไลน์หลังแอดมินอนุมัติ
// รอบที่แล้วเคยเกิดปัญหาลง main ออนไลน์พ่วง WS แล้วระบบเก็บสลับเป็นออนไซต์
import { expect, test, type Page } from '@playwright/test';
import { fakePerson, type FakePerson } from './helpers/data';
import { attachProblems, dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, db } from './helpers/db';
import { approveAllPendingFor, approveMembershipApplication, loginAsAdmin } from './helpers/admin';
import { latestOtpFor } from '../helpers/mailbox';
import {
  acceptConsentAndContinue,
  attachSlipAndConfirm,
  expectNoPageProblems,
  fillSignupApplicant,
  openConferenceForm,
  submitSignupForm,
} from './helpers/flows';

test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);

test.beforeEach(async ({ page }) => {
  await dismissCookieBannerWhenShown(page);
});

/** สร้างสมาชิกใหม่ผ่านหน้าเว็บ: สมัคร → แอดมินอนุมัติ แล้วออกจากระบบแอดมิน */
async function newMember(page: Page, tag: string): Promise<FakePerson & { memberNo: string }> {
  const p = fakePerson(tag);
  await page.goto('/signup');
  await fillSignupApplicant(page, p, '3 Embryologist');
  await submitSignupForm(page);
  await attachSlipAndConfirm(page);
  await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
  await loginAsAdmin(page);
  const memberNo = await approveMembershipApplication(page, p.nameTh);
  expect(memberNo).toMatch(/^\d{4,}$/);
  await page.context().clearCookies();
  return { ...p, memberNo };
}

/** สมาชิกกรอกเลขสมาชิก เลือกหลักสูตร (และออนไลน์) แล้วชำระด้วยสลิป */
async function registerAsMember(page: Page, memberNo: string, opts: { online?: boolean; workshop?: boolean }) {
  await openConferenceForm(page);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').fill(memberNo);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').blur();
  await expect(page.getByText(/พบข้อมูลสมาชิก|ลงทะเบียนงานประชุมนี้ไว้แล้ว/).first()).toBeVisible({ timeout: 15_000 });
  if (opts.workshop) await page.getByRole('button', { name: /เวิร์กช็อป/ }).first().click();
  if (opts.online) await page.getByRole('button', { name: /เข้าร่วมออนไลน์/ }).first().click();
  await acceptConsentAndContinue(page);
  await page.waitForURL(/\/payment/);
  await attachSlipAndConfirm(page);
  await expect(page.getByRole('heading', { name: 'ลงทะเบียนสำเร็จ' })).toBeVisible({ timeout: 30_000 });
}

type AdminAttendee = { email: string; attendanceType: string; programs: Array<{ name: string }> };

/** สิ่งที่หน้าแอดมิน (รายชื่อผู้เข้าร่วม) แสดงสำหรับคนนี้ */
async function adminViewOf(page: Page, email: string): Promise<AdminAttendee | undefined> {
  const res = await page.request.get('/api/admin/attendees?meetingId=TSRM35');
  const list = (await res.json()).data as AdminAttendee[];
  return list.find((a) => a.email?.toLowerCase() === email.toLowerCase());
}

/** รูปแบบรายหลักสูตรที่บันทึกไว้ เช่น ["main:online", "precongress:onsite"] */
function programFormatsIn(obj: any): string[] {
  const list = obj?.activities || obj?.selectedActivities || obj?.selectedActivityObjects || [];
  return (list as any[]).map((x) => `${x.name}:${x.format ?? 'ไม่ได้บันทึก'}`).sort();
}

/** รูปแบบที่เก็บในรายการลงทะเบียนประชุมทุกใบของสมาชิกคนนี้ */
async function slipFormats(memberNo: string) {
  const slips = await db().payment_slips.findMany({ where: { member_no: memberNo }, orderBy: { created_at: 'asc' } });
  return slips
    .map((s) => ({ status: s.status, payload: s.selected_activities as any }))
    .filter((s) => s.payload?.type !== 'membership_registration')
    .map((s) => ({
      status: s.status,
      attendanceType: s.payload?.attendanceType,
      programs: (s.payload?.activities || []).map((x: any) => x.name).sort(),
      programFormats: programFormatsIn(s.payload),
    }));
}

const programNames = (v?: AdminAttendee) => (v?.programs || []).map((p) => p.name).sort();

test('1. สมาชิกลงการประชุมหลักออนไลน์พร้อมเวิร์กช็อปในรายการเดียว แล้วยังเป็นออนไลน์หลังอนุมัติ', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const m = await newMember(page, 'fmt1');
  await registerAsMember(page, m.memberNo, { online: true, workshop: true });

  const before = await slipFormats(m.memberNo);
  await testInfo.attach('slips-before', { body: JSON.stringify(before, null, 2), contentType: 'application/json' });
  expect(before).toHaveLength(1);
  expect(before[0].attendanceType).toBe('online');
  expect(before[0].programs).toEqual(['main', 'precongress']);
  // บันทึกตรงกับปุ่มที่กด: การประชุมหลักออนไลน์ เวิร์กช็อปที่งาน (ตายตัว)
  expect(before[0].programFormats).toEqual(['main:online', 'precongress:onsite']);

  await loginAsAdmin(page);
  expect(await approveAllPendingFor(page, m.nameTh)).toBe(1);
  const after = await slipFormats(m.memberNo);
  expect(after[0].status).toBe('approved');
  expect(after[0].attendanceType).toBe('online');
  expect(after[0].programFormats).toEqual(['main:online', 'precongress:onsite']);
  const view = await adminViewOf(page, m.email);
  await testInfo.attach('admin-view', { body: JSON.stringify(view, null, 2), contentType: 'application/json' });
  expect(view?.attendanceType).toBe('online');
  expect(programNames(view)).toEqual(['main', 'precongress']);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('2. ลงการประชุมหลักออนไลน์ก่อน แล้วลงเวิร์กช็อปเพิ่มทีหลัง การประชุมหลักต้องยังเป็นออนไลน์', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const m = await newMember(page, 'fmt2');
  await registerAsMember(page, m.memberNo, { online: true });
  await loginAsAdmin(page);
  expect(await approveAllPendingFor(page, m.nameTh)).toBe(1);
  await page.context().clearCookies();

  await registerAsMember(page, m.memberNo, { workshop: true });
  await loginAsAdmin(page);
  expect(await approveAllPendingFor(page, m.nameTh)).toBeGreaterThanOrEqual(1);

  const slips = await slipFormats(m.memberNo);
  await testInfo.attach('slips', { body: JSON.stringify(slips, null, 2), contentType: 'application/json' });
  const mainSlip = slips.find((s) => s.programs.includes('main'));
  expect(mainSlip?.attendanceType).toBe('online');
  expect(mainSlip?.programFormats).toEqual(['main:online']);
  const wsSlip = slips.find((s) => s.programs.includes('precongress') && !s.programs.includes('main'));
  if (wsSlip) expect(wsSlip.programFormats).toEqual(['precongress:onsite']);
  // การประชุมหลักต้องไม่ถูกเปลี่ยนเป็นที่งานในรายการใดเลย
  expect(slips.flatMap((x) => x.programFormats)).not.toContain('main:onsite');
  const view = await adminViewOf(page, m.email);
  await testInfo.attach('admin-view', { body: JSON.stringify(view, null, 2), contentType: 'application/json' });
  expect(view?.attendanceType).toBe('online');
  expect(programNames(view)).toEqual(['main', 'precongress']);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test('3. ลงแบบกลุ่ม: สมาชิกเลือกออนไลน์พร้อมเวิร์กช็อป แล้วยังเป็นออนไลน์หลังอนุมัติ', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const m = await newMember(page, 'fmt3');

  // บริษัทของเทสต์นี้ ระดับ Gold รอบ TSRM35
  const runId = Date.now().toString(36);
  const company = { name: `บริษัท ทดสอบรูปแบบ ${runId} จำกัด`, email: `tsrmtest.sponsor.fmt.${runId}@example.test` };
  await loginAsAdmin(page);
  await page.getByRole('button', { name: /เพิ่มบริษัท เพิ่มบริษัทสปอนเซอร์/ }).click();
  await page.getByPlaceholder('ระบุชื่อบริษัทสปอนเซอร์').fill(company.name);
  const modal = page.locator('div.fixed.inset-0', { has: page.getByPlaceholder('ระบุชื่อบริษัทสปอนเซอร์') });
  await modal.locator('select').nth(1).selectOption({ value: 'TSRM35' });
  await modal.locator('select').first().selectOption('Gold');
  await page.getByPlaceholder('youremail@example.com').fill(company.email);
  await page.getByRole('button', { name: 'บันทึกข้อมูลบริษัท' }).click();
  await expect.poll(async () => db().sponsors.count({ where: { contact_email: company.email } }), { timeout: 15_000 }).toBe(1);
  await page.context().clearCookies();

  await page.goto('/login?tab=conference');
  await page.getByRole('button', { name: 'ลงทะเบียนกลุ่มบริษัท' }).click();
  const since = Date.now();
  await page.getByPlaceholder('youremail@example.com').fill(company.email);
  await page.getByPlaceholder('youremail@example.com').press('Enter');
  let otp: string | null = null;
  await expect.poll(() => (otp = latestOtpFor(company.email, since)), { timeout: 20_000 }).not.toBeNull();
  await page.getByPlaceholder('XXXXXX').fill(otp!);
  await page.getByPlaceholder('XXXXXX').press('Enter');
  await expect(page.getByText(company.name).first()).toBeVisible({ timeout: 20_000 });

  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').fill(m.memberNo);
  await page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก').blur();
  await expect(page.getByPlaceholder('ชื่อ-นามสกุล', { exact: true })).toHaveValue(m.nameTh, { timeout: 15_000 });
  await page.getByRole('button', { name: /เวิร์กช็อป/ }).first().click();
  await page.getByRole('button', { name: /เข้าร่วมออนไลน์/ }).first().click();
  await page.getByRole('checkbox', { name: /ข้าพเจ้ายืนยันว่าได้รับความยินยอม/ }).check();
  await page.getByRole('button', { name: /ดำเนินการชำระเงินสำหรับ 1 ท่าน/ }).click();
  await page.waitForURL(/\/payment/);
  await attachSlipAndConfirm(page);
  await expect.poll(async () => db().payment_slips.count({ where: { guest_email: company.email } }), { timeout: 30_000 }).toBe(1);

  const groupSlip = await db().payment_slips.findFirst({ where: { guest_email: company.email }, orderBy: { created_at: 'desc' } });
  const person = (groupSlip!.selected_activities as any).attendees.find((a: any) => a.memberNo === m.memberNo);
  await testInfo.attach('group-person', { body: JSON.stringify(person, null, 2), contentType: 'application/json' });
  expect(person.attendanceType ?? person.selectedFormat ?? person.format).toBe('online');
  expect(programFormatsIn(person)).toEqual(['main:online', 'precongress:onsite']);

  await loginAsAdmin(page);
  expect(await approveAllPendingFor(page, company.name)).toBe(1);
  const approvedSlip = await db().payment_slips.findFirst({ where: { guest_email: company.email }, orderBy: { created_at: 'desc' } });
  const approvedPerson = (approvedSlip!.selected_activities as any).attendees.find((a: any) => a.memberNo === m.memberNo);
  expect(approvedSlip!.status).toBe('approved');
  expect(programFormatsIn(approvedPerson)).toEqual(['main:online', 'precongress:onsite']);
  const view = await adminViewOf(page, m.email);
  await testInfo.attach('admin-view', { body: JSON.stringify(view, null, 2), contentType: 'application/json' });
  expect(view?.attendanceType).toBe('online');
  expect(programNames(view)).toEqual(['main', 'precongress']);

  await attachProblems(problems, testInfo);
  await expectNoPageProblems(problems);
});

test.afterAll(closeDb);
