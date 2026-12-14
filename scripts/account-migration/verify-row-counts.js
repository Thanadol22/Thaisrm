// Compare row counts of every table in the public schema between
// NEON_URL (old account, production) and NEON_URL_NEW (new account).
// Read only on both sides. Exits 1 if anything differs.
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');

// Minimal .env reader (dotenv is not a dependency of this project)
for (const line of fs.readFileSync(path.join(__dirname, '..', '..', '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1');
}

const srcUrl = process.env.NEON_URL;
const dstUrl = process.env.NEON_URL_NEW;
if (!srcUrl || !dstUrl) {
  console.error('NEON_URL and NEON_URL_NEW must both be set in .env');
  process.exit(1);
}
const hostOf = (u) => (u.match(/@([^/:]+)/) || [])[1] || '?';

async function counts(url) {
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const tables = await db.$queryRawUnsafe(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name"
    );
    const out = {};
    for (const { table_name } of tables) {
      const [row] = await db.$queryRawUnsafe(`SELECT COUNT(*)::bigint AS n FROM "public"."${table_name}"`);
      out[table_name] = Number(row.n);
    }
    return out;
  } finally {
    await db.$disconnect();
  }
}

(async () => {
  console.log(`old: ${hostOf(srcUrl)}\nnew: ${hostOf(dstUrl)}\n`);
  const [a, b] = await Promise.all([counts(srcUrl), counts(dstUrl)]);
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  let bad = 0;
  for (const t of names) {
    const ok = a[t] === b[t];
    if (!ok) bad++;
    console.log(`${ok ? 'OK  ' : 'DIFF'} ${t.padEnd(36)} ${String(a[t] ?? '-').padStart(8)} ${String(b[t] ?? '-').padStart(8)}`);
  }
  console.log(bad ? `\n${bad} table(s) differ` : `\nAll ${names.length} tables match`);
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
