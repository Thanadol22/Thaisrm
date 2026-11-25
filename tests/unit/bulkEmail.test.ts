// ระบบส่งอีเมลเป็นชุด: ส่งพร้อมกันหลายฉบับ หยุดเมื่อโดนจำกัดการส่ง และไม่ส่งซ้ำ/ไม่หลุด
// ใช้ SMTP ปลอมในไฟล์นี้ (127.0.0.1 พอร์ตแยก) ไม่มีอีเมลออกนอกเครื่อง ผู้รับเป็นโดเมน .invalid
import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runBulkSend, sendInParallel, toBulkItemResult, emailSendConcurrency, type BulkItemResult } from '@/lib/services/bulkEmailSender';
import { isRateLimitSmtpError, sendCustomBroadcastEmail } from '@/lib/email';
import { EMAIL_LOG_PREFIX, getEmailQuotaStatus } from '@/lib/services/emailLog';
import prisma from '@/lib/prisma';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('toBulkItemResult', () => {
  it('ไม่ได้ตั้งค่า SMTP ไม่นับว่าส่งสำเร็จ', () => {
    expect(toBulkItemResult({ success: true, fallback: true })).toMatchObject({ ok: false, fallback: true });
  });
  it('ส่งจริงสำเร็จ และส่งต่อสาเหตุเมื่อไม่สำเร็จ', () => {
    expect(toBulkItemResult({ success: true, fallback: false }).ok).toBe(true);
    expect(toBulkItemResult({ success: false, error: 'x', rateLimited: true })).toEqual({ ok: false, error: 'x', rateLimited: true });
  });
});

describe('sendInParallel', () => {
  it('ส่งพร้อมกันไม่เกินจำนวนที่กำหนด และคืนผลตามลำดับเดิม', async () => {
    let active = 0;
    let peak = 0;
    const items = Array.from({ length: 12 }, (_, i) => i);
    const out = await sendInParallel(
      items,
      async (i) => {
        active++;
        peak = Math.max(peak, active);
        await sleep(20);
        active--;
        return { ok: true, n: i };
      },
      { concurrency: 4 }
    );
    expect(peak).toBe(4);
    expect(out.results.map((r) => r.item)).toEqual(items);
    expect(out.notStarted).toEqual([]);
  });

  it('หยุดเริ่มรายการใหม่เมื่อโดนจำกัดการส่ง รายการที่เหลือยังไม่ถูกแตะ', async () => {
    const started: number[] = [];
    const out = await sendInParallel(
      Array.from({ length: 10 }, (_, i) => i),
      async (i) => {
        started.push(i);
        await sleep(5);
        return i === 2 ? { ok: false, rateLimited: true } : { ok: true };
      },
      { concurrency: 2 }
    );
    expect(out.rateLimited).toBe(true);
    expect(out.notStarted.length).toBeGreaterThan(0);
    expect(out.results.length + out.notStarted.length).toBe(10);
    expect(new Set(started).size).toBe(started.length);
    expect(out.notStarted.every((i) => !started.includes(i))).toBe(true);
  });

  it('error ที่ throw กลายเป็นผลไม่สำเร็จของรายการนั้น ไม่ทำให้ทั้งชุดล้ม', async () => {
    const out = await sendInParallel([1, 2, 3], async (i): Promise<BulkItemResult> => {
      if (i === 2) throw new Error('boom');
      return { ok: true };
    });
    expect(out.results.map((r) => r.result.ok)).toEqual([true, false, true]);
    expect(out.results[1].result.error).toBe('boom');
  });

  it('เกินเวลาที่กำหนดแล้วไม่เริ่มรายการใหม่', async () => {
    const out = await sendInParallel(
      Array.from({ length: 10 }, (_, i) => i),
      async () => {
        await sleep(30);
        return { ok: true };
      },
      { concurrency: 1, timeBudgetMs: 50 }
    );
    expect(out.timedOut).toBe(true);
    expect(out.results.length).toBeLessThan(10);
    expect(out.results.length + out.notStarted.length).toBe(10);
  });

  it('จำนวนส่งพร้อมกันตั้งผ่าน env ได้ ไม่เกิน 5', () => {
    const before = process.env.EMAIL_SEND_CONCURRENCY;
    process.env.EMAIL_SEND_CONCURRENCY = '9';
    expect(emailSendConcurrency()).toBe(5);
    process.env.EMAIL_SEND_CONCURRENCY = 'abc';
    expect(emailSendConcurrency()).toBe(4);
    if (before === undefined) delete process.env.EMAIL_SEND_CONCURRENCY;
    else process.env.EMAIL_SEND_CONCURRENCY = before;
  });
});

describe('isRateLimitSmtpError', () => {
  const err = (responseCode: number, response: string) => ({ responseCode, response, message: response });
  it('Gmail ส่งถี่เกิน', () => expect(isRateLimitSmtpError(err(421, '421 4.7.0 Try again later, closing connection.'))).toBe(true));
  it('Gmail เกินโควตารายวัน', () => expect(isRateLimitSmtpError(err(550, '550 5.4.5 Daily user sending limit exceeded.'))).toBe(true));
  it('โฮสต์จำกัดต่อชั่วโมง', () => expect(isRateLimitSmtpError(err(550, '550 Domain has exceeded the max emails per hour limit'))).toBe(true));
  it('การเชื่อมต่อค้างหมดเวลา ยังลองซ้ำได้ ไม่ใช่การจำกัด', () =>
    expect(isRateLimitSmtpError(err(421, '421 4.4.2 Timeout - closing connection'))).toBe(false));
  it('ผู้รับไม่มีอยู่จริง ไม่ใช่การจำกัด', () => expect(isRateLimitSmtpError(err(550, '550 5.1.1 User unknown'))).toBe(false));
  it('กล่องจดหมายผู้รับเต็ม เป็นปัญหาของผู้รับรายคน ไม่ใช่การจำกัด', () =>
    expect(isRateLimitSmtpError(err(552, '552 5.2.2 The email account that you tried to reach is over quota / mailbox exceeded quota'))).toBe(false));
  it('ข้อผิดพลาดชั่วคราวทั่วไป ยังลองซ้ำได้', () =>
    expect(isRateLimitSmtpError(err(421, '421 4.3.0 Temporary System Problem. Try again later'))).toBe(false));
  it('Gmail ล็อกอินถี่เกิน', () => expect(isRateLimitSmtpError(err(454, '454 4.7.0 Too many login attempts, please try again later.'))).toBe(true));
  it('โฮสต์ Exim/DirectAdmin เกินต่อชั่วโมง', () =>
    expect(isRateLimitSmtpError(err(550, '550 Domain thaisrm.com has exceeded the max emails per hour (100/100 (100%)) allowed'))).toBe(true));
});

describe('sendInParallel: บันทึกว่าส่งแล้ว', () => {
  it('onSent เรียกเฉพาะรายการที่สำเร็จ ทีละรายการ ไม่ซ้อนกัน', async () => {
    let writing = 0;
    let overlap = false;
    const recorded: number[] = [];
    await sendInParallel(
      Array.from({ length: 10 }, (_, i) => i),
      async (i) => {
        await sleep(5);
        return { ok: i % 3 !== 0 };
      },
      {
        concurrency: 4,
        onSent: async (i) => {
          writing++;
          if (writing > 1) overlap = true;
          await sleep(3);
          recorded.push(i);
          writing--;
        },
      }
    );
    expect(overlap).toBe(false);
    expect(recorded.sort((a, b) => a - b)).toEqual([1, 2, 4, 5, 7, 8]);
  });
});

// ─── SMTP ปลอมที่หน่วงเวลาตอบเหมือนเซิร์ฟเวอร์จริง ─────────────────────
const FAKE_PORT = 2531;
const DATA_DELAY_MS = 250;
// dropFirst = จำลองการเชื่อมต่อใน pool ที่ค้าง (serverless ถูกพัก): ตัดการเชื่อมต่อทิ้ง N ครั้งแรกที่ MAIL FROM
const fake = { mode: 'ok' as 'ok' | 'ratelimit', active: 0, peak: 0, mailFrom: 0, dropFirst: 0, delivered: [] as string[] };

function startFakeSmtp() {
  return net
    .createServer((socket) => {
      let buf = '';
      let inData = false;
      let rcpt = '';
      socket.setEncoding('utf8');
      socket.on('error', () => {});
      socket.write('220 fake ESMTP\r\n');
      const line = async (l: string) => {
        if (inData) {
          if (l !== '.') return;
          inData = false;
          fake.active++;
          fake.peak = Math.max(fake.peak, fake.active);
          await sleep(DATA_DELAY_MS);
          fake.active--;
          fake.delivered.push(rcpt);
          socket.write('250 2.0.0 ok\r\n');
          return;
        }
        const u = l.toUpperCase();
        if (u.startsWith('EHLO')) socket.write('250-fake\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (u.startsWith('AUTH')) socket.write('235 2.7.0 ok\r\n');
        else if (u.startsWith('MAIL FROM')) {
          fake.mailFrom++;
          if (fake.dropFirst > 0) {
            fake.dropFirst--;
            socket.destroy();
          } else if (fake.mode === 'ratelimit') socket.write('421 4.7.0 Try again later, closing connection.\r\n');
          else socket.write('250 ok\r\n');
        } else if (u.startsWith('RCPT TO')) {
          rcpt = (l.match(/<([^>]*)>/) || [])[1] || '';
          socket.write('250 ok\r\n');
        } else if (u === 'DATA') {
          inData = true;
          socket.write('354 go\r\n');
        } else if (u === 'RSET' || u === 'NOOP') socket.write('250 ok\r\n');
        else if (u === 'QUIT') socket.end('221 bye\r\n');
        else socket.write('502 no\r\n');
      };
      let chain = Promise.resolve();
      socket.on('data', (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\r\n')) !== -1) {
          const l = buf.slice(0, i);
          buf = buf.slice(i + 2);
          chain = chain.then(() => line(l));
        }
      });
    })
    .listen(FAKE_PORT, '127.0.0.1');
}

describe('ส่งผ่าน SMTP จริงของระบบ (เซิร์ฟเวอร์ปลอมในเครื่อง)', () => {
  let server: net.Server;
  const envBefore = process.env.SMTP_PORT;

  beforeAll(() => {
    server = startFakeSmtp();
    process.env.SMTP_PORT = String(FAKE_PORT);
    // เมลทดสอบวันเดียวกันในฐาน Local นับรวมโควตา 500 ฉบับ ถ้าไม่ยกเพดาน ชุดนี้จะไม่ส่งจริง
    process.env.EMAIL_DAILY_LIMIT = '1000000';
  });
  afterAll(async () => {
    process.env.SMTP_PORT = envBefore;
    server.close();
    // ลบประวัติอีเมลทดสอบที่เขียนลงฐาน Local
    await prisma.system_settings.deleteMany({
      where: { key: { startsWith: EMAIL_LOG_PREFIX }, value: { contains: '"subject":"bulk test"' } },
    });
  });

  const send = (to: string) =>
    sendCustomBroadcastEmail({ to, subject: 'bulk test', rawHtmlContent: '<p>test</p>' }).then((r) => ({
      ok: r.success && !r.fallback,
      error: r.error,
      rateLimited: r.rateLimited,
    }));

  it(
    '40 ฉบับส่งพร้อมกัน ครบทุกฉบับ ไม่ซ้ำ และเร็วกว่าส่งทีละฉบับ',
    async () => {
      fake.mode = 'ok';
      fake.delivered = [];
      fake.peak = 0;
      const recipients = Array.from({ length: 40 }, (_, i) => `bulk${i}@example.invalid`);
      const quotaBefore = await getEmailQuotaStatus('test');
      const otherBefore = await getEmailQuotaStatus('backup@example.invalid');
      const t0 = Date.now();
      const out = await sendInParallel(recipients, send, { concurrency: 4 });
      const elapsed = Date.now() - t0;
      // ตัวนับโควตา 24 ชม. นับฉบับที่เพิ่งส่งครบ (ฐาน Local) และนับแยกรายบัญชีผู้ส่ง
      expect((await getEmailQuotaStatus('test')).sentLast24h - quotaBefore.sentLast24h).toBe(40);
      expect((await getEmailQuotaStatus('backup@example.invalid')).sentLast24h).toBe(otherBefore.sentLast24h);

      expect(out.results.every((r) => r.result.ok)).toBe(true);
      expect(fake.delivered.sort()).toEqual([...recipients].sort());
      expect(fake.peak).toBeGreaterThanOrEqual(3);
      // ทีละฉบับต้องใช้อย่างน้อย 40 × 250 ms = 10 วินาที
      expect(elapsed).toBeLessThan(40 * DATA_DELAY_MS * 0.5);
      console.info(`[bulk] 40 ฉบับ ใช้ ${elapsed} ms (ทีละฉบับอย่างน้อย ${40 * DATA_DELAY_MS} ms), ส่งพร้อมกันสูงสุด ${fake.peak}`);
    },
    60_000
  );

  it(
    'โดนจำกัดการส่ง: ไม่ลองซ้ำ และหยุดรายการที่เหลือ',
    async () => {
      fake.mode = 'ratelimit';
      fake.mailFrom = 0;
      fake.delivered = [];
      const recipients = Array.from({ length: 20 }, (_, i) => `limit${i}@example.invalid`);
      const out = await sendInParallel(recipients, send, { concurrency: 4 });

      expect(out.rateLimited).toBe(true);
      expect(fake.delivered).toEqual([]);
      expect(out.notStarted.length).toBeGreaterThan(0);
      // แต่ละฉบับที่เริ่มส่งพยายามแค่ครั้งเดียว ไม่ลองซ้ำ 3 ครั้ง
      expect(fake.mailFrom).toBe(out.results.length);
      fake.mode = 'ok';
    },
    60_000
  );

  const logOf = async (to: string) => {
    const row = await prisma.system_settings.findFirst({
      where: { key: { startsWith: EMAIL_LOG_PREFIX }, value: { contains: `"to":"${to}"` } },
      orderBy: { key: 'desc' },
    });
    return row ? JSON.parse(row.value) : null;
  };

  it(
    'เมนูที่ส่งต่อเองได้ (resumable): ฉบับที่โดนจำกัดไม่เก็บเนื้อหาให้กดส่งซ้ำ และไม่นับเป็นล้มเหลว',
    async () => {
      fake.mode = 'ratelimit';
      const recipients = Array.from({ length: 6 }, (_, i) => `defer${i}@example.invalid`);
      const summary = await runBulkSend(recipients, send, { resumable: true, concurrency: 2 });
      fake.mode = 'ok';

      expect(summary.stopped).toBe(true);
      expect(summary.sent).toEqual([]);
      expect(summary.failed).toEqual([]);
      expect(summary.deferred.sort()).toEqual([...recipients].sort());
      const log = await logOf('defer0@example.invalid');
      expect(log).toMatchObject({ status: 'failed', deferred: true, account: 'test' });
      expect(log.payload).toBeUndefined();
    },
    60_000
  );

  it(
    'เมนูที่ไม่ได้จำว่าส่งใครแล้ว: ฉบับที่โดนจำกัดยังเก็บเนื้อหาไว้กดส่งซ้ำจากประวัติได้',
    async () => {
      fake.mode = 'ratelimit';
      await runBulkSend(['keep0@example.invalid'], send);
      fake.mode = 'ok';
      const log = await logOf('keep0@example.invalid');
      expect(log.deferred).toBeUndefined();
      expect(log.payload?.html).toBeTruthy();
    },
    60_000
  );

  it(
    'หยุดที่เพดานโควตาของบัญชีผู้ส่ง ส่วนที่เกินยังไม่ได้ส่ง',
    async () => {
      const before = process.env.EMAIL_DAILY_LIMIT;
      const { sentLast24h } = await getEmailQuotaStatus('test');
      // หาโควตาที่ทำให้ส่งเป็นชุดได้อีกพอดี 3 ฉบับ
      let limit = 1;
      while (Math.floor(limit * 0.9) - sentLast24h < 3) limit++;
      process.env.EMAIL_DAILY_LIMIT = String(limit);
      try {
        fake.delivered = [];
        const recipients = Array.from({ length: 10 }, (_, i) => `quota${i}@example.invalid`);
        const summary = await runBulkSend(recipients, send, { resumable: true });
        expect(summary.sent.length).toBe(3);
        expect(summary.deferred.length).toBe(7);
        expect(summary.stopped).toBe(true);
        expect(summary.message).toContain('เพดาน');
        expect(fake.delivered.length).toBe(3);
        // ถึงเพดานแล้ว รอบถัดไปไม่ส่งเลย
        const again = await runBulkSend(summary.deferred, send, { resumable: true });
        expect(again.sent).toEqual([]);
        expect(fake.delivered.length).toBe(3);
      } finally {
        if (before === undefined) delete process.env.EMAIL_DAILY_LIMIT;
        else process.env.EMAIL_DAILY_LIMIT = before;
      }
    },
    60_000
  );

  it(
    'การเชื่อมต่อใน pool ค้างพร้อมกันหลายช่อง: เปลี่ยน pool ใหม่แล้วส่งครบ ไม่ล้มทั้งกลุ่ม',
    async () => {
      fake.mode = 'ok';
      fake.delivered = [];
      fake.dropFirst = 4;
      const recipients = Array.from({ length: 12 }, (_, i) => `stale${i}@example.invalid`);
      const out = await sendInParallel(recipients, send, { concurrency: 4 });
      expect(out.results.filter((r) => !r.result.ok).map((r) => r.result.error)).toEqual([]);
      expect(fake.delivered.sort()).toEqual([...recipients].sort());
      fake.dropFirst = 0;
    },
    60_000
  );
});
