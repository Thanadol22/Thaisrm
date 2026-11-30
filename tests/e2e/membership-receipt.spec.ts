// คำขอใบเสร็จรับเงินตอนสมัครสมาชิก รายบุคคลและแบบกลุ่มบริษัท (ไม่มีคุกกี้แอดมิน ข้อมูลสมมติในฐาน Local)
// กฎข้อมูลที่ต้องกรอกอยู่ที่ lib/receiptRequest.ts และหน้าแอดมินอ่านผ่าน listAllReceiptRequests
import { expect, test, type Page } from '@playwright/test';
import { fakePerson, type FakePerson } from './helpers/data';
import { attachProblems, dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, createSponsorWithoutQuota, findMembershipSlipsFor } from './helpers/db';
import { attachSlipAndConfirm, expectNoPageProblems, fillSignupApplicant, submitSignupForm } from './helpers/flows';
import { latestOtpFor } from '../helpers/mailbox';
import Module from 'node:module';
import path from 'node:path';

// service ใช้ import('@/...') แบบ dynamic ซึ่งตัวแปลงของ Playwright ไม่แมป path ให้ จึงแมป '@/' ไปที่รากโปรเจกต์เอง
const ModuleAny = Module as unknown as { _resolveFilename: (req: string, ...rest: unknown[]) => string };
const resolveOriginal = ModuleAny._resolveFilename;
ModuleAny._resolveFilename = (req: string, ...rest: unknown[]) =>
  resolveOriginal(req.startsWith('@/') ? path.join(process.cwd(), req.slice(2)) : req, ...rest);

/** รายการคำขอใบเสร็จแบบเดียวกับหน้าแอดมิน (ฟังก์ชันเดียวกับ API ของหน้าแอดมิน อ่านฐาน Local) */
async function listAllReceiptRequests() {
  const mod = await import('@/lib/services/sponsorReceiptRequestService');
  return mod.listAllReceiptRequests();
}

const runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
const TAX_ID = '0105555555555';

test.beforeEach(async ({ page }) => dismissCookieBannerWhenShown(page));
test.afterAll(async () => closeDb());

const receiptBox = (page: Page) => page.locator('div.rounded-xl', { has: page.getByText(/^(ต้องการใบเสร็จรับเงิน|I need an official receipt)$/) }).first();

async function tickReceipt(page: Page) {
  await page.getByText('ต้องการใบเสร็จรับเงิน').click();
  await expect(receiptBox(page).getByText('เบอร์โทรศัพท์')).toBeVisible();
}

async function fillTaxDetails(page: Page, d: { name?: string; address: string; taxId: string; phone: string }) {
  const box = receiptBox(page);
  if (d.name !== undefined) await box.locator('input[type=text]').first().fill(d.name);
  await box.locator('textarea').fill(d.address);
  await box.locator('input[inputmode=numeric]').fill(d.taxId);
  await box.locator('input[type=tel]').fill(d.phone);
}

async function slipOf(email: string) {
  const slips = await findMembershipSlipsFor(email);
  expect(slips).toHaveLength(1);
  return { ...slips[0], payload: slips[0].selected_activities as any };
}

async function enterGroupSignup(page: Page, email: string) {
  await page.goto('/signup');
  await page.getByRole('button', { name: 'สมัครแบบกลุ่มสำหรับบริษัท' }).click();
  const since = Date.now();
  await page.getByPlaceholder('youremail@example.com').fill(email);
  await page.getByPlaceholder('youremail@example.com').press('Enter');
  await expect(page.getByPlaceholder('XXXXXX')).toBeVisible({ timeout: 20_000 });
  let otp: string | null = null;
  await expect.poll(() => (otp = latestOtpFor(email, since)), { timeout: 20_000 }).not.toBeNull();
  await page.getByPlaceholder('XXXXXX').fill(otp!);
  await page.getByPlaceholder('XXXXXX').press('Enter');
  await expect(page.getByText('สมัครสมาชิกในนาม:')).toBeVisible({ timeout: 20_000 });
}

async function newCompany(tag: string) {
  const c = { name: `บริษัท ทดสอบใบเสร็จสมาชิก ${runId}${tag} จำกัด`, email: `tsrmtest.memreceipt.${runId}.${tag}@example.test`, contact: 'คุณทดสอบ' };
  const { id } = await createSponsorWithoutQuota(c);
  return { ...c, id };
}

async function adminRequestFor(slipId: string) {
  return (await listAllReceiptRequests()).find((r) => r.id === `slip:${slipId}`);
}

test.describe('รายบุคคล', () => {
  test('ในนามตนเอง: ไม่กรอกเบอร์ถูกเตือน กรอกแล้วส่งสำเร็จ หน้าแอดมินแสดงชื่อและที่ทำงานของผู้สมัครในหมวดค่าสมัครสมาชิก', async ({ page }, testInfo) => {
    const problems = watchProblems(page);
    const person = fakePerson('memreceipt');
    await page.goto('/signup');
    await fillSignupApplicant(page, person, '3 Embryologist');
    await tickReceipt(page);
    // กล่องแสดงชื่อและสถานที่ทำงานจากข้อมูลผู้สมัคร
    await expect(receiptBox(page).getByText(person.nameTh)).toBeVisible();
    await expect(receiptBox(page).getByText(person.workplace)).toBeVisible();

    await submitSignupForm(page);
    await expect(page.getByText('กรุณากรอกเบอร์โทรศัพท์สำหรับออกใบเสร็จ').first()).toBeVisible();
    await expect(page).toHaveURL(/\/signup/);

    await receiptBox(page).locator('input[type=tel]').fill('081-234-5678');
    await page.locator('form button[type=submit]').click();
    await attachSlipAndConfirm(page);
    await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });

    const slip = await slipOf(person.email);
    expect(slip.payload.receiptRequest).toEqual({ wanted: true, issueTo: 'self', name: '', address: '', taxId: '', phone: '081-234-5678' });
    // ข้อมูลสมาชิกที่จะสร้างตอนอนุมัติต้องไม่มีช่องคำขอใบเสร็จปน
    expect(slip.payload.memberPayload.receiptRequest).toBeUndefined();

    const r = await adminRequestFor(slip.slip_id);
    expect(r).toBeDefined();
    expect([r!.channel, r!.meetingIds, r!.meetingNames, r!.payerKind, r!.payerName, r!.payerNameEn, r!.payerWorkplace, r!.payerPhone, r!.totalAmount, r!.paymentNote]).toEqual([
      'individual', ['membership'], ['ค่าสมัครสมาชิก'], 'self', person.nameTh, person.nameEn, person.workplace, '081-234-5678', slip.amount, 'บิลรอตรวจการชำระเงิน',
    ]);
    await attachProblems(problems, testInfo);
    await expectNoPageProblems(problems);
  });

  test('ในนามอื่น: เลขภาษีไม่ครบ 13 หลักถูกเตือน แก้แล้วส่งสำเร็จ หน้าแอดมินใช้ชื่อ ที่อยู่ เลขภาษีที่กรอก', async ({ page }) => {
    const problems = watchProblems(page);
    const person = fakePerson('memreceipt');
    await page.goto('/signup');
    await fillSignupApplicant(page, person, '3 Embryologist');
    await tickReceipt(page);
    await receiptBox(page).getByRole('button', { name: 'ออกในนามอื่น' }).click();
    await submitSignupForm(page);
    await expect(page.getByText('กรุณากรอกชื่อที่ต้องการออกใบเสร็จ').first()).toBeVisible();

    await fillTaxDetails(page, { name: 'โรงพยาบาลทดสอบ', address: '1 ถนนทดสอบ กรุงเทพฯ 10100', taxId: '010555555555', phone: '021234567' });
    await page.locator('form button[type=submit]').click();
    await expect(page.getByText('เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก').first()).toBeVisible();
    await expect(page).toHaveURL(/\/signup/);

    // พิมพ์ขีดและตัวอักษรปน ช่องต้องเก็บแค่ตัวเลข 13 หลัก
    await receiptBox(page).locator('input[inputmode=numeric]').fill('0-1055-55555-55-5x');
    await expect(receiptBox(page).locator('input[inputmode=numeric]')).toHaveValue(TAX_ID);
    await page.locator('form button[type=submit]').click();
    await attachSlipAndConfirm(page);
    await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });

    const slip = await slipOf(person.email);
    expect(slip.payload.receiptRequest).toEqual({ wanted: true, issueTo: 'other', name: 'โรงพยาบาลทดสอบ', address: '1 ถนนทดสอบ กรุงเทพฯ 10100', taxId: TAX_ID, phone: '021234567' });
    const r = await adminRequestFor(slip.slip_id);
    expect([r!.payerKind, r!.issueTo, r!.payerName, r!.payerAddress, r!.payerTaxId, r!.payerWorkplace, r!.note]).toEqual([
      'tax', 'other', 'โรงพยาบาลทดสอบ', '1 ถนนทดสอบ กรุงเทพฯ 10100', TAX_ID, null, 'ขอใบเสร็จในนามอื่น',
    ]);
    await expectNoPageProblems(problems);
  });

  test('ไม่ติ๊กขอใบเสร็จ: ไม่มีคำขอในบิลและไม่ขึ้นในหน้าแอดมิน', async ({ page }) => {
    const person = fakePerson('memreceipt');
    await page.goto('/signup');
    await fillSignupApplicant(page, person, '3 Embryologist');
    // ติ๊กแล้วกรอก แล้วเอาติ๊กออก ข้อมูลที่กรอกต้องไม่ถูกส่ง
    await tickReceipt(page);
    await receiptBox(page).locator('input[type=tel]').fill('0812345678');
    await page.getByText('ต้องการใบเสร็จรับเงิน').click();
    await submitSignupForm(page);
    await attachSlipAndConfirm(page);
    await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
    const slip = await slipOf(person.email);
    expect(slip.payload.receiptRequest).toBeUndefined();
    expect(await adminRequestFor(slip.slip_id)).toBeUndefined();
  });

  test('ย้อนกลับจากหน้าชำระเงิน: คำขอใบเสร็จที่กรอกไว้ยังอยู่ และส่งต่อได้', async ({ page }) => {
    const person = fakePerson('memreceipt');
    await page.goto('/signup');
    await fillSignupApplicant(page, person, '3 Embryologist');
    await tickReceipt(page);
    await receiptBox(page).getByRole('button', { name: 'ออกในนามอื่น' }).click();
    await fillTaxDetails(page, { name: 'คลินิกทดสอบ', address: '99 ถนนทดสอบ', taxId: TAX_ID, phone: '0899999999' });
    await submitSignupForm(page);
    await page.waitForURL(/\/payment/);
    await page.getByRole('button', { name: 'ย้อนกลับไปหน้าก่อนหน้า' }).first().click();
    await page.waitForURL(/\/signup|\/login/);
    await expect(receiptBox(page).locator('textarea')).toHaveValue('99 ถนนทดสอบ', { timeout: 20_000 });
    await expect(receiptBox(page).locator('input[inputmode=numeric]')).toHaveValue(TAX_ID);
    await expect(receiptBox(page).getByRole('button', { name: 'ออกในนามอื่น' })).toHaveAttribute('aria-pressed', 'true');

    await page.locator('form button[type=submit]').click();
    await attachSlipAndConfirm(page);
    await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
    expect((await slipOf(person.email)).payload.receiptRequest).toMatchObject({ issueTo: 'other', name: 'คลินิกทดสอบ', taxId: TAX_ID });
  });

  test('แท็บสมัครสมาชิกในหน้าแรก: ขอใบเสร็จในนามตนเองได้เหมือนหน้า /signup', async ({ page }) => {
    const problems = watchProblems(page);
    const person = fakePerson('memreceipt');
    await page.goto('/login?tab=membership');
    await expect(page.locator('input[name=nameTh]')).toBeVisible({ timeout: 20_000 });
    await fillSignupApplicant(page, person, '3 Embryologist');
    await tickReceipt(page);
    await receiptBox(page).locator('input[type=tel]').fill('0811111111');
    await submitSignupForm(page);
    await attachSlipAndConfirm(page);
    await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
    expect((await slipOf(person.email)).payload.receiptRequest).toMatchObject({ issueTo: 'self', phone: '0811111111' });
    await expectNoPageProblems(problems);
  });
});

test.describe('แบบกลุ่มบริษัท', () => {
  test('ในนามบริษัท: เติมชื่อบริษัทให้ ต้องกรอกที่อยู่และเลขภาษี แล้วส่งสำเร็จ หน้าแอดมินเป็นช่องทางกลุ่ม', async ({ page, context }, testInfo) => {
    const problems = watchProblems(page);
    const company = await newCompany('a');
    const a = fakePerson('memreceipt');
    const b = fakePerson('memreceipt');
    await enterGroupSignup(page, company.email);
    await fillSignupApplicant(page, a, '6 Nurse');
    await page.getByRole('button', { name: 'เพิ่มผู้สมัคร' }).click();
    await expect(page.getByText('ข้อมูลผู้สมัครคนที่ 2 จากทั้งหมด 2 ท่าน')).toBeVisible();
    await fillSignupApplicant(page, b, '3 Embryologist');

    await tickReceipt(page);
    await expect(receiptBox(page).getByRole('button', { name: 'ออกในนามบริษัท' })).toHaveAttribute('aria-pressed', 'true');
    await expect(receiptBox(page).locator('input[type=text]').first()).toHaveValue(company.name);

    await page.getByText(/ข้าพเจ้ายินยอมให้สมาคมฯ/).click();
    const submit = page.getByRole('button', { name: /ส่งใบสมัครสมาชิก \(2 ท่าน/ });
    await submit.click();
    await expect(page.getByText('กรุณากรอกที่อยู่สำหรับออกใบเสร็จ').first()).toBeVisible();

    await fillTaxDetails(page, { address: '10 อาคารทดสอบ กรุงเทพฯ', taxId: TAX_ID, phone: '02-111-2222' });
    await submit.click();
    await attachSlipAndConfirm(page);
    await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: testInfo.outputPath('group-receipt-success.png') });

    expect((await context.cookies()).some((c) => c.name === 'tsrm_admin_session')).toBe(false);
    const slip = await slipOf(a.email);
    expect(slip.payload.receiptRequest).toEqual({ wanted: true, issueTo: 'self', name: company.name, address: '10 อาคารทดสอบ กรุงเทพฯ', taxId: TAX_ID, phone: '02-111-2222' });
    for (const app of slip.payload.applicants) expect(app.receiptRequest).toBeUndefined();

    const r = await adminRequestFor(slip.slip_id);
    expect([r!.channel, r!.meetingIds, r!.requesterName, r!.payerKind, r!.payerName, r!.payerAddress, r!.payerTaxId, r!.totalAmount]).toEqual([
      'group', ['membership'], company.name, 'tax', company.name, '10 อาคารทดสอบ กรุงเทพฯ', TAX_ID, slip.amount,
    ]);
    await attachProblems(problems, testInfo);
    await expectNoPageProblems(problems);
  });

  test('ไม่ติ๊กขอใบเสร็จ: ส่งได้ตามปกติ บิลไม่มีคำขอ', async ({ page }) => {
    const company = await newCompany('b');
    const a = fakePerson('memreceipt');
    await enterGroupSignup(page, company.email);
    await fillSignupApplicant(page, a, '3 Embryologist');
    await submitSignupForm(page);
    await attachSlipAndConfirm(page);
    await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
    const slip = await slipOf(a.email);
    expect(slip.payload.receiptRequest).toBeUndefined();
    expect(await adminRequestFor(slip.slip_id)).toBeUndefined();
  });
});

test.describe('คำขอที่ส่งตรงถึงเซิร์ฟเวอร์', () => {
  const base = (p: FakePerson) => ({
    memberPayload: {
      full_name_th: p.nameTh, full_name_en: p.nameEn, email: p.email, mobile: p.mobile, workplace: p.workplace,
      position: '3 Embryologist', job_category: '3 Embryologist', start_date: '2020-01-01',
    },
    slipUrl: 'PAY_LATER',
    isPayLater: true,
  });

  test('คำขอใบเสร็จไม่ครบถูกปฏิเสธก่อนบันทึกบิล ทั้งรายบุคคลและกลุ่ม', async ({ request }) => {
    const p = fakePerson('memreceipt');
    const bad = [
      { receiptRequest: { wanted: true, issueTo: 'self', phone: '12' }, error: 'กรุณากรอกเบอร์โทรศัพท์สำหรับออกใบเสร็จ' },
      { receiptRequest: { wanted: true, issueTo: 'other', name: 'X', address: 'Y', taxId: '123', phone: '0812345678' }, error: 'เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก' },
      // แบบกลุ่ม ในนามบริษัทต้องมีข้อมูลภาษีด้วย
      { isGroup: true, applicants: [{ full_name_th: p.nameTh, email: p.email }], receiptRequest: { wanted: true, issueTo: 'self', phone: '0812345678' }, error: 'กรุณากรอกชื่อบริษัทที่ต้องการออกใบเสร็จ' },
    ];
    for (const { error, ...extra } of bad) {
      const res = await request.post('/api/members/register-slip', { data: { ...base(p), ...extra } });
      expect(res.status()).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'RECEIPT_REQUEST_INVALID', error });
    }
    expect(await findMembershipSlipsFor(p.email)).toHaveLength(0);
  });

  test('ช่องแปลกปลอมในคำขอถูกตัดทิ้ง และค่ายาวเกินถูกตัดตามความยาวที่กำหนด', async ({ page }) => {
    const p = fakePerson('memreceipt');
    // กรอกผ่านหน้าเว็บให้ข้อมูลผู้สมัครครบ แล้วแก้คำขอใบเสร็จก่อนถึงเซิร์ฟเวอร์ เหมือนคนแก้คำขอเอง
    await page.route('**/api/members/register-slip', async (route) => {
      const body = route.request().postDataJSON();
      const receiptRequest = { wanted: 'yes', issueTo: 'hacker', phone: '0812345678', printed: true, name: 'ก'.repeat(400), extra: '<script>' };
      await route.continue({ postData: JSON.stringify({ ...body, receiptRequest }) });
    });
    await page.goto('/signup');
    await fillSignupApplicant(page, p, '3 Embryologist');
    await submitSignupForm(page);
    await attachSlipAndConfirm(page);
    await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
    const slip = await slipOf(p.email);
    expect(slip.payload.receiptRequest).toEqual({ wanted: true, issueTo: 'self', name: 'ก'.repeat(255), address: '', taxId: '', phone: '0812345678' });
  });
});

// ───────── รอบ 2: กรณีเพิ่ม (พอร์ทัลบริษัท การติ๊กพิมพ์แล้ว บิลถูกปฏิเสธ และภาษาอังกฤษ) ─────────

async function serviceModule() {
  return import('@/lib/services/sponsorReceiptRequestService');
}

test.describe('รอบ 2', () => {
  test('กลุ่มบริษัทขอใบเสร็จตอนสมัคร: พอร์ทัลบริษัทกันขอซ้ำ ติ๊กพิมพ์แล้วขึ้นออกแล้ว และบิลที่ถูกปฏิเสธหายจากหน้าแอดมิน', async ({ page }) => {
    const company = await newCompany('r2');
    const a = fakePerson('memreceipt');
    await enterGroupSignup(page, company.email);
    await fillSignupApplicant(page, a, '3 Embryologist');
    await tickReceipt(page);
    await fillTaxDetails(page, { address: '5 ถนนทดสอบ', taxId: TAX_ID, phone: '021112222' });
    await submitSignupForm(page);
    await attachSlipAndConfirm(page);
    await expect(page.getByText('ส่งใบสมัครและหลักฐานการชำระเงินเรียบร้อยแล้ว')).toBeVisible({ timeout: 30_000 });
    const slip = await slipOf(a.email);
    const svc = await serviceModule();
    const sponsor = { id: company.id, name: company.name, contact_email: company.email };
    const linkOf = async () => (await svc.getSponsorBillLinks(sponsor)).find((l) => l.slipId === slip.slip_id);

    // บิลสมัครสมาชิกกลุ่มขึ้นในพอร์ทัลบริษัท และขอใบเสร็จซ้ำไม่ได้
    const before = await linkOf();
    expect(before).toBeDefined();
    expect([before!.receipt, before!.canRequestReceipt, before!.receiptBlockedReason]).toEqual(['requested_at_registration', false, 'ขอใบเสร็จพร้อมการลงทะเบียนแล้ว']);

    // แอดมินติ๊กพิมพ์แล้ว: หน้าแอดมินและพอร์ทัลบริษัทตรงกัน แล้วเอาติ๊กออกได้
    const marked = await svc.setReceiptRequestPrinted(`slip:${slip.slip_id}`, true, 'tsrmtest-admin');
    expect(marked.ok && marked.request.printed).toBe(true);
    expect((await linkOf())!.receipt).toBe('issued');
    const unmarked = await svc.setReceiptRequestPrinted(`slip:${slip.slip_id}`, false, 'tsrmtest-admin');
    expect(unmarked.ok && unmarked.request.printed).toBe(false);
    expect((await linkOf())!.receipt).toBe('requested_at_registration');

    // บิลถูกส่งกลับ: ไม่ขึ้นในรายการใบเสร็จ ส่งใหม่แล้วกลับมาพร้อมคำขอเดิม
    const { db } = await import('./helpers/db');
    await db().payment_slips.update({ where: { slip_id: slip.slip_id }, data: { status: 'rejected' } });
    expect(await adminRequestFor(slip.slip_id)).toBeUndefined();
    await db().payment_slips.update({ where: { slip_id: slip.slip_id }, data: { status: 'pending' } });
    expect((await adminRequestFor(slip.slip_id))?.payerTaxId).toBe(TAX_ID);
  });

  test('รหัสคำขอผิดรูปแบบหรือไม่มีอยู่ ติ๊กพิมพ์ไม่ได้', async () => {
    const svc = await serviceModule();
    expect(await svc.setReceiptRequestPrinted('slip:NOT-EXIST-tsrmtest', true, 'tsrmtest-admin')).toMatchObject({ ok: false, status: 404 });
    expect(await svc.setReceiptRequestPrinted('membership', true, 'tsrmtest-admin')).toMatchObject({ ok: false, status: 400 });
  });

  test('ภาษาอังกฤษ: กล่องใบเสร็จและข้อความเตือนเป็นภาษาอังกฤษ ไม่มีวงเล็บอังกฤษปนไทย', async ({ page }) => {
    const person = fakePerson('memreceipt');
    await page.goto('/login?tab=membership');
    await expect(page.locator('input[name=nameTh]')).toBeVisible({ timeout: 20_000 });
    await fillSignupApplicant(page, person, '3 Embryologist');
    await page.getByRole('button', { name: 'เปลี่ยนเป็นภาษาอังกฤษ' }).first().click();
    await page.getByText('I need an official receipt').click();
    await expect(receiptBox(page).getByRole('button', { name: 'Issue to myself' })).toHaveAttribute('aria-pressed', 'true');
    await expect(receiptBox(page).getByText(person.nameEn)).toBeVisible();
    await page.locator('form button[type=submit]').click();
    await expect(page.getByText('Please enter a phone number for the receipt').first()).toBeVisible();
    await receiptBox(page).getByRole('button', { name: 'Issue to another name' }).click();
    await page.locator('form button[type=submit]').click();
    await expect(page.getByText('Please enter the name for the receipt').first()).toBeVisible();
    expect(await findMembershipSlipsFor(person.email)).toHaveLength(0);
  });
});
