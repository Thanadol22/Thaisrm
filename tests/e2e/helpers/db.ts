// อ่านฐาน Local เพื่อตรวจผลหลังกดผ่านหน้าเว็บ ใช้ได้เฉพาะ localhost เท่านั้น
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

function localDatabaseUrl(): string {
  const line = readFileSync('.env', 'utf8')
    .split(/\r?\n/)
    .find((l) => /^\s*DATABASE_URL\s*=/.test(l));
  const url = (line ?? '').slice((line ?? '').indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
  if (!/@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url)) {
    throw new Error('DATABASE_URL is not localhost. Refusing to open a database connection from tests.');
  }
  return url;
}

let client: PrismaClient | null = null;

export function db(): PrismaClient {
  client ??= new PrismaClient({ datasourceUrl: localDatabaseUrl() });
  return client;
}

export async function closeDb() {
  await client?.$disconnect();
  client = null;
}

/** หาสลิปสมัครสมาชิกจากอีเมลผู้สมัคร (รายบุคคลเก็บที่ guest_email, กลุ่มเก็บในรายชื่อผู้สมัคร) */
export async function findMembershipSlipsFor(email: string) {
  return db().$queryRaw<Array<{ slip_id: string; amount: number; slip_url: string; status: string; bank: string | null; selected_activities: unknown }>>`
    SELECT slip_id, amount, slip_url, status, bank, selected_activities
    FROM payment_slips
    WHERE lower(guest_email) = lower(${email})
       OR selected_activities::text ILIKE ${'%' + email + '%'}
    ORDER BY created_at DESC`;
}
