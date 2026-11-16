// ผู้ใช้ส่งสลิปใหม่หลังถูกปฏิเสธ (สลิปไม่ถูกต้อง / ข้อมูลไม่ถูกต้อง) และแอดมินยกเลิกรายการ
// ลงทะเบียนผ่านหน้าเว็บด้วยข้อมูลสมมติ แอดมินปฏิเสธหรือยกเลิกผ่าน API ของเมนูตรวจสลิป ลิงก์ส่งใหม่อ่านจากอีเมลใน sink
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fakePerson, FIXTURES, type FakePerson } from './helpers/data';
import { attachProblems, dismissCookieBannerWhenShown, watchProblems } from './helpers/browser';
import { closeDb, db } from './helpers/db';
import { loginAsAdmin } from './helpers/admin';
import { decodeBody, mailsTo } from '../helpers/mailbox';
import { acceptConsentAndContinue, attachSlipAndConfirm, expectNoPageProblems, fillConferenceGuest, openConferenceForm } from './helpers/flows';

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

// แอดมินล็อกอินครั้งเดียวต่อไฟล์ เพราะหน้าเข้าสู่ระบบแอดมินจำกัดจำนวนครั้งต่อนาที
let adminContext: BrowserContext;
let admin: Page;
test.beforeAll(async ({ browser }) => {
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

/** บุคคลทั่วไปลงทะเบียนหลักสูตรหลักแบบที่งาน แนบสลิป แล้วคืนรายการในฐาน */
async function registerGuest(page: Page, person: FakePerson) {
  await openConferenceForm(page);
  await fillConferenceGuest(page, person);
  await acceptConsentAndContinue(page);
  await attachSlipAndConfirm(page);
  await expect(page.getByRole('dialog').or(page.locator('.fixed.inset-0')).getByText(/ลงทะเบียน.*สำเร็จ|เรียบร้อย/).first()).toBeVisible({ timeout: 30_000 });
  const find = () => db().payment_slips.findFirst({
    where: { guest_email: { equals: person.email, mode: 'insensitive' } },
    orderBy: { created_at: 'desc' },
  });
  await expect.poll(async () => (await find())?.status, { timeout: 15_000 }).toBe('pending');
  return (await find())!;
}

/** เซิร์ฟเวอร์ที่ปิด Blob จริงตอบ 503 ที่ /api/upload ตามตัวกัน แล้วหน้าเว็บเก็บไฟล์ในเครื่องแทน ไม่นับเป็นปัญหา */
async function expectNoProblemsExceptBlobGuard(problems: ReturnType<typeof watchProblems>) {
  problems.serverErrors = problems.serverErrors.filter((e) => !/^503 POST .*\/api\/upload$/.test(e));
  await expectNoPageProblems(problems);
}

async function adminAction(page: Page, data: Record<string, unknown>) {
  const res = await page.request.post('/api/admin/slips', { data });
  expect(res.status(), await res.text()).toBe(200);
}

/** ลิงก์ส่งใหม่ในอีเมลแจ้งปฏิเสธต้องตรงกับโทเค็นในฐาน */
async function resubmitLinkFromMail(email: string, token: string) {
  let link = '';
  await expect.poll(() => {
    const mail = mailsTo(email).reverse().find((m) => decodeBody(m.raw).includes(`/resubmit-slip/${token}`));
    link = mail ? `/resubmit-slip/${token}` : '';
    return link;
  }, { timeout: 20_000 }).not.toBe('');
  return link;
}

test('สลิปไม่ถูกต้อง: แอดมินปฏิเสธ ผู้ใช้เปิดลิงก์ในอีเมล แนบสลิปใหม่ กลับเป็นรอตรวจ อนุมัติแล้วลิงก์เดิมแก้ไม่ได้', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const person = fakePerson('resub');
  const slip = await registerGuest(page, person);

  await adminAction(admin, { slipId: slip.slip_id, action: 'reject', notes: 'สลิปไม่ชัด (ทดสอบ)', rejectType: 'slip' });
  const rejected = await db().payment_slips.findUnique({ where: { slip_id: slip.slip_id } });
  expect(rejected?.status).toBe('rejected');
  expect(rejected?.resubmit_token).toBeTruthy();

  const link = await resubmitLinkFromMail(person.email, rejected!.resubmit_token!);

  // ปลอมคำขอด้วยลิงก์สลิปจากที่อื่น: ต้องถูกปฏิเสธ รายการยังเป็นถูกปฏิเสธ
  const forged = await page.request.post('/api/payment/resubmit', {
    data: { token: rejected!.resubmit_token, slipUrl: 'https://tsrmtest.example.invalid/slip.png', nameTh: person.nameTh, email: person.email },
  });
  expect(forged.status()).toBe(400);
  expect((await forged.json()).error).toContain('ไฟล์สลิปไม่ถูกต้อง');
  expect((await db().payment_slips.findUnique({ where: { slip_id: slip.slip_id } }))?.status).toBe('rejected');

  await page.goto(link);
  await expect(page.getByRole('heading', { level: 1, name: 'แบบฟอร์มแนบหลักฐานสลิปการโอนเงินใหม่' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('สลิปไม่ชัด (ทดสอบ)')).toBeVisible();
  const submit = page.getByRole('button', { name: 'ยืนยันการแนบสลิปใหม่และส่งตรวจสอบ' });
  await expect(submit).toBeDisabled();
  await page.locator('#resubmit-slip-upload-input').setInputFiles(FIXTURES.slip);
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByText(/ส่งเข้าสู่คิวรอตรวจสอบของเจ้าหน้าที่แล้ว/)).toBeVisible({ timeout: 30_000 });

  const after = await db().payment_slips.findUnique({ where: { slip_id: slip.slip_id } });
  expect(after?.status).toBe('pending');
  // รันกับเซิร์ฟเวอร์ที่ปิด Blob จริง (-NoBlob) ไฟล์จึงไปที่ /api/upload-local ตรวจแค่ว่าเป็นไฟล์ใหม่
  expect(after?.slip_url).toBeTruthy();
  expect(after?.slip_url).not.toBe(slip.slip_url);

  // ระหว่างรอตรวจ ลิงก์เดิมยังเปิดแก้ได้ (ตั้งใจ) แต่หลังแอดมินอนุมัติแล้วต้องแก้ผ่านลิงก์ไม่ได้
  const token = rejected!.resubmit_token!;
  expect((await page.request.get(`/api/payment/resubmit?token=${encodeURIComponent(token)}`)).status()).toBe(200);
  await adminAction(admin, { slipId: slip.slip_id, action: 'approve' });
  await expect.poll(async () => (await db().payment_slips.findUnique({ where: { slip_id: slip.slip_id } }))?.status).toBe('approved');
  const late = await page.request.post('/api/payment/resubmit', { data: { token, nameTh: person.nameTh, email: person.email } });
  expect([404, 409]).toContain(late.status());

  await attachProblems(problems, testInfo);
  await expectNoProblemsExceptBlobGuard(problems);
});

test('ข้อมูลไม่ถูกต้อง: ผู้ใช้แก้ชื่อโดยไม่ต้องแนบสลิปใหม่ ข้อมูลถูกบันทึกและกลับเป็นรอตรวจ', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const person = fakePerson('resinfo');
  const slip = await registerGuest(page, person);

  await adminAction(admin, { slipId: slip.slip_id, action: 'reject', notes: 'ชื่อสะกดผิด (ทดสอบ)', rejectType: 'info' });
  const rejected = await db().payment_slips.findUnique({ where: { slip_id: slip.slip_id } });
  expect(rejected?.status).toBe('rejected');

  await page.goto(await resubmitLinkFromMail(person.email, rejected!.resubmit_token!));
  await expect(page.getByRole('heading', { level: 1, name: 'ตรวจสอบและแก้ไขข้อมูลการลงทะเบียน' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('ชื่อสะกดผิด (ทดสอบ)')).toBeVisible();
  const fixedName = `${person.nameTh}แก้`;
  // รอให้แบบฟอร์มเติมข้อมูลเดิมเสร็จก่อน ไม่อย่างนั้นข้อมูลที่โหลดตามมาจะทับชื่อที่พิมพ์
  const nameBox = page.getByPlaceholder('ระบุชื่อ-นามสกุล ภาษาไทย');
  await expect(nameBox).toHaveValue(person.nameTh, { timeout: 15_000 });
  await nameBox.fill(fixedName);
  await expect(nameBox).toHaveValue(fixedName);
  await page.getByRole('button', { name: 'ยืนยันบันทึกข้อมูลที่แก้ไขและส่งตรวจสอบใหม่' }).click();
  await expect(page.getByText(/ส่งเข้าสู่คิวรอตรวจสอบของเจ้าหน้าที่แล้ว/)).toBeVisible({ timeout: 30_000 });

  const after = await db().payment_slips.findUnique({ where: { slip_id: slip.slip_id } });
  expect(after?.status).toBe('pending');
  expect(after?.guest_name).toBe(fixedName);
  expect(after?.slip_url).toBe(slip.slip_url);

  await attachProblems(problems, testInfo);
  await expectNoProblemsExceptBlobGuard(problems);
});

test('แอดมินยกเลิกรายการที่รอตรวจ: สถานะเป็นยกเลิก ยกเลิกซ้ำไม่ได้', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const person = fakePerson('cancel');
  const slip = await registerGuest(page, person);

  await adminAction(admin, { slipId: slip.slip_id, action: 'cancel', notes: 'ผู้ลงทะเบียนขอยกเลิก (ทดสอบ)' });
  const cancelled = await db().payment_slips.findUnique({ where: { slip_id: slip.slip_id } });
  expect(cancelled?.status).toBe('cancelled');

  const again = await admin.request.post('/api/admin/slips', { data: { slipId: slip.slip_id, action: 'cancel' } });
  expect(again.status()).toBeGreaterThanOrEqual(400);
  expect(await again.text()).toContain('ถูกยกเลิก');

  await attachProblems(problems, testInfo);
  await expectNoProblemsExceptBlobGuard(problems);
});

test('ยกเลิกรายการที่อนุมัติแล้ว: สิทธิ์เข้าร่วมของผู้ลงทะเบียนถูกยกเลิก', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const person = fakePerson('cancelok');
  const slip = await registerGuest(page, person);

  await adminAction(admin, { slipId: slip.slip_id, action: 'approve' });
  const attendances = () => db().meeting_attendances.findMany({
    where: { meeting_id: slip.meeting_id!, attendee_email: { equals: person.email, mode: 'insensitive' } },
    select: { attendance_status: true },
  });
  await expect.poll(async () => (await attendances()).length, { timeout: 15_000 }).toBeGreaterThan(0);
  expect((await attendances()).every((a) => a.attendance_status !== 'Cancelled')).toBe(true);

  await adminAction(admin, { slipId: slip.slip_id, action: 'cancel', notes: 'ขอยกเลิกหลังอนุมัติ (ทดสอบ)' });
  expect((await db().payment_slips.findUnique({ where: { slip_id: slip.slip_id } }))?.status).toBe('cancelled');
  expect((await attendances()).every((a) => a.attendance_status === 'Cancelled')).toBe(true);

  await attachProblems(problems, testInfo);
  await expectNoProblemsExceptBlobGuard(problems);
});

test('รายการที่ถูกปฏิเสธแล้วแอดมินยกเลิก: ลิงก์ส่งใหม่ในอีเมลใช้แก้ไม่ได้', async ({ page }, testInfo) => {
  const problems = watchProblems(page);
  const person = fakePerson('rejcancel');
  const slip = await registerGuest(page, person);

  await adminAction(admin, { slipId: slip.slip_id, action: 'reject', notes: 'สลิปไม่ชัด (ทดสอบ)', rejectType: 'slip' });
  const token = (await db().payment_slips.findUnique({ where: { slip_id: slip.slip_id } }))!.resubmit_token!;
  await resubmitLinkFromMail(person.email, token);
  await adminAction(admin, { slipId: slip.slip_id, action: 'cancel', notes: 'ไม่ส่งสลิปใหม่ (ทดสอบ)' });
  expect((await db().payment_slips.findUnique({ where: { slip_id: slip.slip_id } }))?.status).toBe('cancelled');

  const late = await page.request.post('/api/payment/resubmit', { data: { token, nameTh: person.nameTh, email: person.email, slipUrl: slip.slip_url } });
  expect([404, 409]).toContain(late.status());
  expect((await db().payment_slips.findUnique({ where: { slip_id: slip.slip_id } }))?.status).toBe('cancelled');

  await attachProblems(problems, testInfo);
  await expectNoProblemsExceptBlobGuard(problems);
});
