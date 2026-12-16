// Read-only inventory before moving Blob files to the new store.
// 1. Lists every file in the old store (BLOB_READ_WRITE_TOKEN in .env).
// 2. Finds every text column in NEON_URL_NEW that holds a Blob URL, grouped by store host.
// Prints counts and host names only, never tokens or connection strings.
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const { list } = require('@vercel/blob');

for (const line of fs.readFileSync(path.join(__dirname, '..', '..', '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1');
}

async function listAll(token) {
  const blobs = [];
  let cursor;
  do {
    const r = await list({ token, cursor, limit: 1000 });
    blobs.push(...r.blobs);
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return blobs;
}

(async () => {
  const oldBlobs = await listAll(process.env.BLOB_READ_WRITE_TOKEN);
  const hosts = {};
  let bytes = 0;
  for (const b of oldBlobs) {
    const h = new URL(b.url).host;
    hosts[h] = (hosts[h] || 0) + 1;
    bytes += b.size;
  }
  console.log(`Old store (.env BLOB_READ_WRITE_TOKEN): ${oldBlobs.length} files, ${(bytes / 1048576).toFixed(1)} MB`);
  console.log('  hosts:', hosts);

  if (process.env.BLOB_READ_WRITE_TOKEN_NEW) {
    const n = await listAll(process.env.BLOB_READ_WRITE_TOKEN_NEW);
    console.log(`New store (BLOB_READ_WRITE_TOKEN_NEW): ${n.length} files`);
  }

  const db = new PrismaClient({ datasources: { db: { url: process.env.NEON_URL_NEW } } });
  try {
    const cols = await db.$queryRawUnsafe(
      "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema='public' AND data_type IN ('text','character varying','json','jsonb') ORDER BY 1,2"
    );
    console.log('\nColumns in NEW database holding Blob URLs:');
    for (const { table_name, column_name } of cols) {
      const rows = await db.$queryRawUnsafe(
        `SELECT substring("${column_name}"::text from 'https://([a-z0-9]+\\.public\\.blob\\.vercel-storage\\.com)') AS host, COUNT(*)::int AS n
         FROM "public"."${table_name}" WHERE "${column_name}"::text LIKE '%blob.vercel-storage.com%' GROUP BY 1`
      );
      for (const r of rows) console.log(`  ${table_name}.${column_name}  ${r.host}  rows=${r.n}`);
    }
  } finally {
    await db.$disconnect();
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
