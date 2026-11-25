// ส่งอีเมลจำนวนมากแบบพร้อมกันหลายฉบับ — ใช้จุดเดียวกับทุกเมนูที่ส่งเป็นชุด (บัตรเข้างาน แจ้งเตือน ประกาศ สรุปบริษัท ส่งซ้ำ)
// เดิมส่งทีละฉบับ (~2 วินาทีต่อฉบับบน Vercel + Gmail) ทั้งที่ transporter เปิดการเชื่อมต่อไว้ได้ 5 ช่อง
import { runAsBulkSend } from './bulkSendContext';
import { getEmailQuotaStatus } from './emailLog';
import { smtpAccountOf } from '@/lib/email';

/** ผลการส่ง 1 รายการ รูปแบบเดียวกันทุกเมนู */
export interface BulkItemResult {
  ok: boolean;
  error?: string;
  /** SMTP ยังไม่ได้ตั้งค่า ระบบไม่ได้ส่งจริง */
  fallback?: boolean;
  /** เซิร์ฟเวอร์อีเมลแจ้งว่าบัญชีผู้ส่งส่งถี่เกินหรือเกินโควตา — หยุดส่งรายการที่เหลือในรอบนี้ */
  rateLimited?: boolean;
}

/** แปลงผลจาก lib/email เป็นผลของรายการส่งชุด: ไม่ได้ตั้งค่า SMTP ไม่นับว่าส่งสำเร็จ */
export function toBulkItemResult(result: {
  success: boolean;
  error?: string;
  fallback?: boolean;
  rateLimited?: boolean;
}): BulkItemResult {
  if (result.success && result.fallback) {
    return { ok: false, fallback: true, error: 'ยังไม่ได้ตั้งค่า SMTP ระบบจึงไม่ได้ส่งอีเมลจริง' };
  }
  return { ok: result.success, error: result.error, rateLimited: result.rateLimited };
}

export interface ParallelOutcome<T> {
  /** รายการที่เริ่มส่งแล้ว ตามลำดับเดิม */
  results: Array<{ item: T; result: BulkItemResult }>;
  /** รายการที่ยังไม่ได้เริ่มส่ง เพราะหยุดกลางทาง (ถูกจำกัดการส่งหรือใกล้หมดเวลา) */
  notStarted: T[];
  rateLimited: boolean;
  timedOut: boolean;
}

const MAX_CONCURRENCY = 5; // เท่ากับ maxConnections ของ transporter ใน lib/email.ts

/** จำนวนฉบับที่ส่งพร้อมกัน ตั้งได้ด้วย EMAIL_SEND_CONCURRENCY (1–5, ค่าเริ่มต้น 4) */
export function emailSendConcurrency(): number {
  const n = Number(process.env.EMAIL_SEND_CONCURRENCY);
  if (!Number.isFinite(n) || n < 1) return 4;
  return Math.min(MAX_CONCURRENCY, Math.floor(n));
}

/** จำนวนฉบับต่อคำขอ 1 ครั้งของหน้าจอที่ส่งเป็นรอบ ๆ */
export const BULK_EMAIL_BATCH_SIZE = 60;

/**
 * เวลาสูงสุดที่เริ่มส่งฉบับใหม่ได้ในคำขอเดียว: route ตั้ง maxDuration 300 วินาที
 * เว้นไว้ให้ฉบับที่กำลังส่ง (ลองซ้ำได้ถึง 3 ครั้ง) และงานบันทึกผลจบทัน
 */
export const BULK_EMAIL_TIME_BUDGET_MS = 200_000;

/**
 * ส่งรายการทั้งหมดพร้อมกันครั้งละ `concurrency` ฉบับ (ไม่แตะฐานข้อมูลเอง)
 * - ถ้าฉบับใดได้ rateLimited จะไม่เริ่มฉบับใหม่อีก (ฉบับที่กำลังส่งอยู่ปล่อยให้จบ)
 * - เกิน timeBudgetMs จะไม่เริ่มฉบับใหม่ เพื่อไม่ให้คำขอโดนตัดกลางทาง
 * - error ที่ throw ออกมาถูกแปลงเป็นผลส่งไม่สำเร็จของรายการนั้น ไม่ทำให้ทั้งชุดล้ม
 * - onSent เรียกต่อกันทีละรายการตามลำดับที่ส่งสำเร็จ (ใช้บันทึกว่าส่งแล้วทันที โดยไม่เขียนทับกัน)
 */
export async function sendInParallel<T>(
  items: T[],
  send: (item: T) => Promise<BulkItemResult>,
  opts: { concurrency?: number; timeBudgetMs?: number; onSent?: (item: T) => Promise<void> } = {}
): Promise<ParallelOutcome<T>> {
  const concurrency = Math.max(1, Math.min(MAX_CONCURRENCY, opts.concurrency ?? emailSendConcurrency()));
  const deadline = Date.now() + (opts.timeBudgetMs ?? BULK_EMAIL_TIME_BUDGET_MS);
  const slots: Array<{ item: T; result: BulkItemResult } | undefined> = new Array(items.length);
  let next = 0;
  let rateLimited = false;
  let timedOut = false;
  let recording = Promise.resolve();

  const worker = async () => {
    while (next < items.length) {
      if (rateLimited) return;
      if (Date.now() > deadline) {
        timedOut = true;
        return;
      }
      const index = next++;
      const item = items[index];
      let result: BulkItemResult;
      try {
        result = await send(item);
      } catch (err) {
        result = { ok: false, error: (err instanceof Error && err.message) || 'ส่งไม่สำเร็จ' };
      }
      if (result.rateLimited) rateLimited = true;
      slots[index] = { item, result };
      if (result.ok && opts.onSent) {
        const onSent = opts.onSent;
        recording = recording.then(() =>
          onSent(item).catch((err) => console.error('[BulkEmail] บันทึกว่าส่งแล้วไม่สำเร็จ:', err))
        );
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  await recording;

  const results: ParallelOutcome<T>['results'] = [];
  const notStarted: T[] = [];
  for (let i = 0; i < items.length; i++) {
    const slot = slots[i];
    if (slot) results.push(slot);
    else notStarted.push(items[i]);
  }
  return { results, notStarted, rateLimited, timedOut };
}

/** ข้อความแจ้งแอดมินเมื่อเซิร์ฟเวอร์อีเมลจำกัดการส่ง */
export const RATE_LIMITED_MESSAGE =
  'เซิร์ฟเวอร์อีเมลแจ้งว่าส่งถี่เกินหรือเกินโควตารายวัน ระบบหยุดส่งรายการที่เหลือไว้ก่อน กรุณารอสักพักแล้วกดส่งอีกครั้ง';

export interface BulkSendSummary<T> {
  sent: T[];
  failed: Array<{ item: T; error: string; fallback?: boolean }>;
  /** ยังไม่ได้ส่ง (โดนจำกัดการส่ง ถึงเพดานโควตา หรือใกล้หมดเวลา) — ไม่นับว่าล้มเหลว ส่งต่อรอบหน้าได้ */
  deferred: T[];
  /** หน้าจอควรหยุดเรียกรอบถัดไป (โดนจำกัดการส่ง หรือถึงเพดานโควตา) */
  stopped: boolean;
  message?: string;
}

/**
 * ส่งเป็นชุดพร้อมตรวจโควตา — ทุก route ที่ส่งเป็นชุดเรียกฟังก์ชันนี้ เพื่อให้นับผลและหยุดเหมือนกันทุกเมนู
 * - ส่งได้ไม่เกินเพดานการส่งเป็นชุดของบัญชีผู้ส่ง (90% ของโควตารายวัน เหลือไว้ให้อีเมลรหัสผ่านชั่วคราว/อนุมัติ)
 * - resumable = เมนูนี้ส่งต่อรายการที่ค้างได้เองเมื่อกดส่งอีกครั้ง (บัตร แจ้งเตือน ประกาศ):
 *   ฉบับที่โดนจำกัดการส่งจะไม่เก็บเนื้อหาให้กดส่งซ้ำจากประวัติ เพื่อกันผู้รับได้ 2 ฉบับ
 */
export async function runBulkSend<T>(
  items: T[],
  send: (item: T) => Promise<BulkItemResult>,
  opts: { resumable?: boolean; onSent?: (item: T) => Promise<void>; timeBudgetMs?: number; concurrency?: number } = {}
): Promise<BulkSendSummary<T>> {
  const quota = await getEmailQuotaStatus(smtpAccountOf());
  const allowed = items.slice(0, quota.bulkRemaining);
  const overQuota = items.slice(allowed.length);

  const run = () => sendInParallel(allowed, send, opts);
  const outcome = allowed.length > 0 ? await (opts.resumable ? runAsBulkSend(run) : run()) : null;

  const sent: T[] = [];
  const failed: BulkSendSummary<T>['failed'] = [];
  const deferred: T[] = [];
  for (const { item, result } of outcome?.results || []) {
    if (result.ok) sent.push(item);
    else if (result.rateLimited) deferred.push(item);
    else failed.push({ item, error: result.error || 'ส่งไม่สำเร็จ', fallback: result.fallback });
  }
  deferred.push(...(outcome?.notStarted || []), ...overQuota);

  let message: string | undefined;
  if (outcome?.rateLimited) message = RATE_LIMITED_MESSAGE;
  else if (overQuota.length > 0) {
    message =
      `บัญชีผู้ส่งส่งไปแล้ว ${quota.sentLast24h + sent.length} ฉบับใน 24 ชม. ถึงเพดานการส่งเป็นชุด ${quota.warnAt} ฉบับ ` +
      `(เหลือโควตาไว้ให้อีเมลรหัสผ่านชั่วคราวและอีเมลอนุมัติ) ยังไม่ได้ส่ง ${overQuota.length} ฉบับ ` +
      'กรุณาส่งต่อเมื่อโควตาคืน (นับย้อนหลัง 24 ชม.) หรือสลับบัญชีผู้ส่ง';
  }
  return { sent, failed, deferred, stopped: Boolean(outcome?.rateLimited) || overQuota.length > 0, message };
}
