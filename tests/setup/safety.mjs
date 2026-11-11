// ตัวกันกลางของชุดทดสอบ: ทุกตัวรันเทสต์ต้องผ่านจุดนี้ก่อนแตะฐานข้อมูลหรือส่งคำขอใด ๆ
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export const SINK_HOST = '127.0.0.1';
export const SINK_PORT = 2525;
export const TEST_BASE_URL = 'http://localhost:3000';

/** อ่านค่าจาก .env โดยไม่ใส่ลง process.env เพื่อไม่ให้ค่าระบบจริงติดมากับ process ทดสอบ */
export function readDotEnv(root = process.cwd()) {
  const file = resolve(root, '.env');
  if (!existsSync(file)) return {};
  const values = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    values[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return values;
}

export function isLocalDatabaseUrl(databaseUrl) {
  if (!databaseUrl) return false;
  let url;
  try {
    url = new URL(databaseUrl);
  } catch {
    return false;
  }
  if (!LOCAL_HOSTS.has(url.hostname)) return false;
  // Postgres ใช้ ?host= แทน host ใน URL ได้ จึงต้องตรวจด้วย ไม่งั้นอาจชี้ออกนอกเครื่อง
  const hostParam = url.searchParams.get('host');
  return !hostParam || LOCAL_HOSTS.has(hostParam);
}

/** คืนรายการปัญหา ถ้าว่างแปลว่าปลอดภัย */
export function findSafetyProblems(env) {
  const problems = [];
  if (!isLocalDatabaseUrl(env.DATABASE_URL)) {
    problems.push('DATABASE_URL must point to localhost');
  }
  if (env.NODE_ENV === 'production') {
    problems.push('NODE_ENV=production turns off the SMTP and Blob guards');
  }
  if (env.ALLOW_REAL_SMTP_IN_DEV === 'true') {
    problems.push('ALLOW_REAL_SMTP_IN_DEV must not be set during tests');
  }
  if (env.SMTP_HOST && !LOCAL_HOSTS.has(env.SMTP_HOST)) {
    problems.push('SMTP_HOST must be the local sink');
  }
  return problems;
}

export function assertSafeEnv(env) {
  const problems = findSafetyProblems(env);
  if (problems.length > 0) {
    throw new Error(`Test run refused:\n- ${problems.join('\n- ')}`);
  }
}

/**
 * เตรียม process.env ของตัวรันเทสต์: ใช้ DATABASE_URL จาก .env, ชี้ SMTP ไป sink
 * และลบค่าที่เข้าถึงระบบจริงออก เพื่อให้โค้ดใน process นี้แตะระบบจริงไม่ได้
 * @param {Record<string, string | undefined>} [env]
 * @param {string} [root]
 */
export function prepareTestProcessEnv(env = process.env, root = process.cwd()) {
  const dotEnv = readDotEnv(root);
  env.DATABASE_URL = env.DATABASE_URL || dotEnv.DATABASE_URL;
  env.SMTP_HOST = SINK_HOST;
  env.SMTP_PORT = String(SINK_PORT);
  env.SMTP_SECURE = 'false';
  env.SMTP_USER = 'test';
  env.SMTP_PASS = 'test';
  for (const key of ['NEON_URL', 'NEON_URL_OLD', 'BLOB_READ_WRITE_TOKEN', 'ALLOW_REAL_BLOB_IN_DEV']) {
    delete env[key];
  }
  assertSafeEnv(env);
  return env;
}
