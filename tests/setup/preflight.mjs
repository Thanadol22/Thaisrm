// ตรวจความพร้อมก่อนทดสอบ ไม่เขียนข้อมูล ไม่เปิดเซิร์ฟเวอร์เว็บ และไม่ส่งอะไรออกนอกเครื่อง
// รันด้วย npm run test:preflight
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import net from 'node:net';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { chromium } from '@playwright/test';
import nodemailer from 'nodemailer';
import { SINK_PORT, findSafetyProblems, readDotEnv } from './safety.mjs';

const SELF_TEST_PORT = 2526;
const results = [];
const record = (ok, name, detail = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` - ${detail}` : ''}`);
};

const isPortOpen = (port) =>
  new Promise((done) => {
    const socket = net.connect(port, '127.0.0.1');
    socket.setTimeout(1000);
    socket.once('connect', () => {
      socket.destroy();
      done(true);
    });
    socket.once('error', () => done(false));
    socket.once('timeout', () => {
      socket.destroy();
      done(false);
    });
  });

const databaseUrl = process.env.DATABASE_URL || readDotEnv().DATABASE_URL;

// 1. ตัวกันค่าแวดล้อม
const problems = findSafetyProblems({
  DATABASE_URL: databaseUrl,
  NODE_ENV: process.env.NODE_ENV,
  ALLOW_REAL_SMTP_IN_DEV: process.env.ALLOW_REAL_SMTP_IN_DEV,
});
record(problems.length === 0, 'environment guard', problems.join('; '));

// 2. ฐานข้อมูล: อ่านอย่างเดียว และต่อเมื่อผ่านตัวกันแล้วเท่านั้น
if (problems.length === 0) {
  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    const [row] = await prisma.$queryRawUnsafe('SELECT current_database() AS db');
    record(true, 'local database reachable', String(row.db));
  } catch (error) {
    record(false, 'local database reachable', error.message.split('\n').pop());
  } finally {
    await prisma.$disconnect();
  }
}

// 3. browser ของ Playwright
const browserPath = chromium.executablePath();
record(existsSync(browserPath), 'Playwright Chromium installed');

// 4. ทดลอง sink ด้วยพอร์ตแยก ส่งถึงโดเมน .invalid ซึ่งไม่มีอยู่จริง
const tmpDir = resolve('tests/.tmp');
mkdirSync(tmpDir, { recursive: true });
const selfTestFile = resolve(tmpDir, 'preflight-sink.jsonl');
rmSync(selfTestFile, { force: true });
const sink = spawn(process.execPath, ['tests/setup/smtp-sink.mjs'], {
  env: { ...process.env, SINK_PORT: String(SELF_TEST_PORT), SINK_FILE: selfTestFile },
  stdio: 'ignore',
});
try {
  for (let i = 0; i < 20 && !(await isPortOpen(SELF_TEST_PORT)); i += 1) {
    await new Promise((done) => setTimeout(done, 100));
  }
  const transport = nodemailer.createTransport({
    host: '127.0.0.1',
    port: SELF_TEST_PORT,
    secure: false,
    auth: { user: 'test', pass: 'test' },
  });
  await transport.sendMail({
    from: 'preflight@example.invalid',
    to: 'canary@example.invalid',
    subject: 'tsrm preflight canary',
    text: 'canary',
  });
  transport.close();
  const saved = JSON.parse(readFileSync(selfTestFile, 'utf8').trim().split('\n').pop());
  record(
    saved.to.includes('canary@example.invalid') && saved.raw.includes('tsrm preflight canary'),
    'SMTP sink captures mail',
  );
} catch (error) {
  record(false, 'SMTP sink captures mail', error.message);
} finally {
  sink.kill();
  rmSync(selfTestFile, { force: true });
}

// 5. พอร์ตของเซิร์ฟเวอร์ทดสอบ ถ้าไม่ว่างแปลว่ามี session อื่นหรือเซิร์ฟเวอร์ค้าง (แจ้งเท่านั้น)
for (const [port, name] of [[3000, 'web server'], [SINK_PORT, 'SMTP sink']]) {
  console.log(`INFO  port ${port} (${name}): ${(await isPortOpen(port)) ? 'in use' : 'free'}`);
}

const failed = results.filter((ok) => !ok).length;
console.log(failed === 0 ? '\nReady.' : `\nNot ready: ${failed} check(s) failed.`);
process.exit(failed === 0 ? 0 : 1);
