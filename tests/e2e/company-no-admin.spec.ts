// เส้นทางบริษัทโดยไม่มีคุกกี้แอดมินเลย (ถ้ามี เซิร์ฟเวอร์ถือว่าแอดมินทำรายการแทน และข้ามการตรวจหลายข้อ)
// ลงทะเบียนกลุ่มด้วย OTP และคูปอง, คนซ้ำในกลุ่ม, ฟอร์มพิเศษ ข้อมูลสมมติในฐาน Local
import { expect, test, type Page } from '@playwright/test';
import { fakePerson } from './helpers/data';
import { dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, createActiveMember, createSponsorWithoutQuota, db } from './helpers/db';
import { attachSlipAndConfirm, expectNoPageProblems, fillSignupApplicant, submitSignupForm } from './helpers/flows';
import { latestOtpFor } from '../helpers/mailbox';

const runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
const MEETING = 'TSRM35';

test.beforeEach(async ({ page }) => dismissCookieBannerWhenShown(page));
test.afterAll(async () => closeDb());

async function otpFor(email: string, since: number) {
  let otp: string | null = null;
  await expect.poll(() => (otp = latestOtpFor(email, since)), { timeout: 20_000 }).not.toBeNull();
  return otp!;
}

async function newCompany(tag: string) {
  const c = { name: `บริษัท ทดสอบไม่มีแอดมิน ${runId}${tag} จำกัด`, email: `tsrmtest.noadmin.${runId}.${tag}@example.test`, contact: 'คุณทดสอบ' };
  const { id } = await createSponsorWithoutQuota(c);
  return { ...c, id };
}

async function enterGroup(page: Page, email: string) {
  await page.goto('/login?tab=conference');
  await page.getByRole('button', { name: 'ลงทะเบียนกลุ่มบริษัท' }).click();
  const since = Date.now();
  await page.getByPlaceholder('youremail@example.com').fill(email);
  await page.getByPlaceholder('youremail@example.com').press('Enter');
  await expect(page.getByPlaceholder('XXXXXX')).toBeVisible({ timeout: 20_000 });
  await page.getByPlaceholder('XXXXXX').fill(await otpFor(email, since));
  await page.getByPlaceholder('XXXXXX').press('Enter');
}

test('กลุ่มบริษัทใช้คูปอง 1 สิทธิ์: คนซ้ำถูกเตือนก่อนชำระ คนแรกฟรี คนที่สองจ่ายเต็ม คูปองถูกตัดสิทธิ์', async ({ page, context }) => {
  const problems = watchProblems(page);
  const company = await newCompany('a');
  const [p1, p2] = [fakePerson('noadmin'), fakePerson('noadmin')];
  const no1 = await createActiveMember(p1);
  const no2 = await createActiveMember(p2);
  const code = `TSRMTEST-${runId}A`.toUpperCase();
  await db().coupons.create({
    data: { code, company_name: company.name, meeting_id: MEETING, discount_type: 'free', discount_value: 0, applicable_type: 'event', max_uses: 1, remarks: JSON.stringify({ programs: ['การประชุมหลัก'], allPrograms: false }) },
  });

  await enterGroup(page, company.email);
  await expect(page.getByText(code).first()).toBeVisible({ timeout: 20_000 });
  const memberBox = page.getByPlaceholder('เว้นว่างหากไม่ใช่สมาชิก');
  await memberBox.fill(no1);
  await expect(page.getByPlaceholder('Full Name (English)')).toHaveValue(p1.nameEn, { timeout: 15_000 });
  await page.getByRole('button', { name: 'เพิ่มผู้ลงทะเบียน' }).click();
  await memberBox.fill(no1);
  await expect(page.getByPlaceholder('Full Name (English)')).toHaveValue(p1.nameEn, { timeout: 15_000 });
  await page.locator('input[name=privacy_consent]').check();
  const proceed = page.getByRole('button', { name: /ดำเนินการชำระเงินสำหรับ 2 ท่าน/ });
  await proceed.click();
  await expect.poll(() => problems.dialogs.join('|')).toContain('ซ้ำกับคนที่ 1');
  expect(page.url()).toContain('/login');

  await memberBox.fill(no2);
  await expect(page.getByPlaceholder('Full Name (English)')).toHaveValue(p2.nameEn, { timeout: 15_000 });
  await proceed.click();
  await page.waitForURL(/\/payment/, { timeout: 20_000 });
  await page.getByRole('button', { name: /ชำระเงินภายหลัง.*ลงทะเบียนไว้ก่อน/ }).click();
  await page.getByRole('button', { name: /ยืนยันและชำระเงินภายหลัง/ }).click();
  await expect(page.getByText('บันทึกการลงทะเบียนสำหรับบริษัทเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });

  expect((await context.cookies()).some((c) => c.name === 'tsrm_admin_session')).toBe(false);
  const slip = await db().payment_slips.findFirst({ where: { guest_email: company.email }, orderBy: { created_at: 'desc' } });
  const payload = slip!.selected_activities as any;
  expect(payload.companyName).toBe(company.name);
  expect(payload.attendees.map((a: any) => Number(a.discountTotal) > 0)).toEqual([true, false]);
  const coupon = await db().coupons.findUnique({ where: { code } });
  expect([coupon!.used_count, coupon!.is_active]).toEqual([1, false]);
  await expectNoPageProblems(problems);
});

test('ฟอร์มพิเศษ: ไม่มีสิทธิ์ ราคาปลอม กิจกรรมปลอม และโทเค็นผิดถูกปฏิเสธ เส้นทางปกติใช้ชื่อและราคาของฟอร์ม', async ({ page, request }) => {
  const company = await newCompany('b');
  const meeting = await db().meetings.findUnique({ where: { meeting_id: MEETING } });
  const main = (meeting!.activities as any[]).find((a) => a.type === 'main');
  const form = await db().special_forms.create({
    data: {
      slug: `tsrmtest${runId}`, form_type: 'special', title: 'ฟอร์มทดสอบไม่มีแอดมิน', meeting_id: MEETING,
      items: [{ activityId: String(main.id), label: 'ประชุมหลักราคาพิเศษ', onsiteMember: 1111, onsiteNonMember: 2222, online: 0 }],
      sponsors: { create: [{ sponsor_id: company.id }] },
    },
  });
  try {
    const outsider = await newCompany('c');
    const denied = await request.post(`/api/forms/${form.slug}/auth/request-otp`, { data: { email: outsider.email } });
    expect(denied.status()).toBe(403);

    await page.goto(`/forms/${form.slug}`);
    const since = Date.now();
    await page.locator('input').first().fill(company.email);
    const verified = page.waitForResponse('**/auth/verify-otp');
    await page.locator('input').first().press('Enter');
    const otp = await otpFor(company.email, since);
    const otpBox = page.locator('input[inputmode=numeric], input[maxlength="6"]').first();
    await otpBox.fill(otp);
    await otpBox.press('Enter');
    const token = (await (await verified).json()).sessionToken as string;
    await expect(page.getByText('ฟอร์มทดสอบไม่มีแอดมิน').first()).toBeVisible();

    const p = fakePerson('special');
    const send = async (acts: unknown[], amount: number, over: Record<string, unknown> = {}) => {
      const res = await request.post(`/api/meetings/${MEETING}/register`, {
        data: {
          isGroup: true, companyName: 'บริษัท ปลอม', specialFormId: form.id, specialFormToken: token, amount, isPayLater: true, slipUrl: 'PAY_LATER',
          attendees: [{ nameTh: p.nameTh, nameEn: p.nameEn, email: p.email, workplace: 'x', position: '6 Nurse', positionCode: '6 Nurse', attendanceType: 'onsite', selectedActivities: acts }],
          ...over,
        },
      });
      return { status: res.status(), json: await res.json() };
    };
    expect((await send([{ ...main, id: 'fake-1' }], 0)).status).toBe(400);
    expect((await send([main], 0)).json.code).toBe('SPECIAL_FORM_PRICE_MISMATCH');
    expect((await send([main], 2222, { specialFormToken: 'bad' })).status).toBe(401);
    const ok = await send([{ ...main, name: 'ชื่อปลอม' }], 2222);
    expect(ok.status, JSON.stringify(ok.json)).toBe(200);
    const slip = await db().payment_slips.findFirst({ where: { slip_id: ok.json.data.slipId } });
    const payload = slip!.selected_activities as any;
    expect([payload.companyName, payload.attendees[0].selectedActivities[0].name, slip!.amount]).toEqual([company.name, 'ประชุมหลักราคาพิเศษ', 2222]);
    expect((await send([main], 2222)).status).toBe(400);
  } finally {
    await db().special_forms.delete({ where: { id: form.id } });
  }
});

test('สมัครสมาชิกแบบกลุ่ม: บริษัทยืนยัน OTP แล้วส่งสำเร็จ ใช้ชื่อและอีเมลบริษัทจากทะเบียน (B67)', async ({ page, context }) => {
  const problems = watchProblems(page);
  const company = await newCompany('d');
  const person = fakePerson('signup');
  await page.goto('/signup');
  await page.getByRole('button', { name: 'สมัครแบบกลุ่มสำหรับบริษัท' }).click();
  const since = Date.now();
  await page.getByPlaceholder('youremail@example.com').fill(company.email);
  await page.getByPlaceholder('youremail@example.com').press('Enter');
  await expect(page.getByPlaceholder('XXXXXX')).toBeVisible({ timeout: 20_000 });
  await page.getByPlaceholder('XXXXXX').fill(await otpFor(company.email, since));
  await page.getByPlaceholder('XXXXXX').press('Enter');
  await expect(page.getByText('สมัครสมาชิกในนาม:')).toBeVisible({ timeout: 20_000 });

  await fillSignupApplicant(page, person, '3 Embryologist');
  await submitSignupForm(page);
  await attachSlipAndConfirm(page);
  await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });

  expect((await context.cookies()).some((c) => c.name === 'tsrm_admin_session')).toBe(false);
  const slip = await db().payment_slips.findFirst({ where: { guest_email: company.email, ticket_code: { startsWith: 'MEMGRP' } } });
  const payload = slip!.selected_activities as any;
  expect([slip!.guest_workplace, payload.groupContact.coordinatorEmail, payload.applicants.length, payload.applicants[0].email]).toEqual([company.name, company.email, 1, person.email]);
  expect(problems.pageErrors).toEqual([]);
});
