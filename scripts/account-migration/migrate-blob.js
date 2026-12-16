// Copy every file from the old Blob store to the new one, then point the new
// database at the new store.
//
//   Old store : BLOB_READ_WRITE_TOKEN      in .env  (read only, kept forever)
//   New store : BLOB_READ_WRITE_TOKEN_NEW  in .env  (files are added)
//   Database  : NEON_URL_NEW               in .env  (URLs rewritten)
//
// Usage (repo root):
//   node scripts/account-migration/migrate-blob.js copy     copy files, same pathname, skips ones already there
//   node scripts/account-migration/migrate-blob.js verify   every DB URL on the old host has a copy of the same size
//   node scripts/account-migration/migrate-blob.js rewrite  replace the old host with the new host in the DB (one transaction)
//
// Pathnames stay the same, so the new URL is the old URL with the store host swapped.
// Prints counts and host names only, never tokens or connection strings.
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const { list, put, head } = require('@vercel/blob');

for (const line of fs.readFileSync(path.join(__dirname, '..', '..', '.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1');
}

const OLD = process.env.BLOB_READ_WRITE_TOKEN;
const NEW = process.env.BLOB_READ_WRITE_TOKEN_NEW;
const DB = process.env.NEON_URL_NEW;
if (!OLD || !NEW || !DB) {
  console.error('BLOB_READ_WRITE_TOKEN, BLOB_READ_WRITE_TOKEN_NEW and NEON_URL_NEW must be set in .env');
  process.exit(1);
}
if (OLD === NEW) { console.error('Old and new Blob tokens are the same. Aborting.'); process.exit(1); }

// Columns found by blob-inventory.js
const COLUMNS = [
  ['meeting_program_images', 'image_url'],
  ['members', 'photo_url'],
  ['members', 'id_card_doc'],
  ['members', 'degree_cert_doc'],
  ['members', 'work_cert_doc'],
  ['members', 'medical_proof_doc'],
  ['members', 'fellow_proof_doc'],
  ['payment_slips', 'slip_url'],
  ['payment_slips', 'selected_activities'],
];

async function listAll(token) {
  const out = [];
  let cursor;
  do {
    const r = await list({ token, cursor, limit: 1000 });
    out.push(...r.blobs);
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out;
}

async function hosts() {
  const oldB = await listAll(OLD);
  const newB = await listAll(NEW);
  const oldHost = oldB.length ? new URL(oldB[0].url).host : null;
  let newHost = newB.length ? new URL(newB[0].url).host : null;
  return { oldB, newB, oldHost, newHost };
}

async function copy() {
  const { oldB, newB, oldHost } = await hosts();
  const have = new Map(newB.map((b) => [b.pathname, b.size]));
  console.log(`old ${oldHost}: ${oldB.length} files | new store already has ${newB.length}`);
  let done = 0, skipped = 0, failed = 0, newHost = null;
  const queue = [...oldB];
  async function worker() {
    for (let b = queue.shift(); b; b = queue.shift()) {
      if (have.get(b.pathname) === b.size) { skipped++; continue; }
      try {
        const res = await fetch(b.url);
        if (!res.ok) throw new Error(`download ${res.status}`);
        const body = Buffer.from(await res.arrayBuffer());
        const r = await put(b.pathname, body, {
          token: NEW,
          access: 'public',
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: res.headers.get('content-type') || undefined,
        });
        newHost = new URL(r.url).host;
        done++;
        if (done % 25 === 0) console.log(`  copied ${done}`);
      } catch (e) {
        failed++;
        console.log(`  FAIL ${b.pathname}: ${e.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  console.log(`copied ${done}, already there ${skipped}, failed ${failed}${newHost ? `, new host ${newHost}` : ''}`);
  if (failed) process.exit(1);
}

function urlsIn(text) {
  return String(text).match(/https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/[^"'\s,\]}]+/g) || [];
}

async function dbUrls(db, host) {
  const found = new Set();
  for (const [t, c] of COLUMNS) {
    const exists = await db.$queryRawUnsafe(
      `SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=$2`, t, c);
    if (!exists.length) continue;
    const rows = await db.$queryRawUnsafe(`SELECT "${c}"::text AS v FROM "public"."${t}" WHERE "${c}"::text LIKE $1`, `%${host}%`);
    for (const r of rows) for (const u of urlsIn(r.v)) if (new URL(u).host === host) found.add(u);
  }
  return [...found];
}

async function verify() {
  const { oldB, newB, oldHost, newHost } = await hosts();
  const newSize = new Map(newB.map((b) => [b.pathname, b.size]));
  const missingAll = oldB.filter((b) => newSize.get(b.pathname) !== b.size);
  console.log(`old ${oldHost}: ${oldB.length} files | new ${newHost}: ${newB.length} files | not copied: ${missingAll.length}`);
  const db = new PrismaClient({ datasources: { db: { url: DB } } });
  try {
    const urls = await dbUrls(db, oldHost);
    let missing = 0;
    for (const u of urls) {
      const p = decodeURIComponent(new URL(u).pathname.slice(1));
      if (!newSize.has(p)) { missing++; console.log(`  MISSING in new store: ${p}`); }
    }
    console.log(`DB URLs still on old host: ${urls.length}, without a copy: ${missing}`);
    if (missing || missingAll.length) process.exit(1);
    // spot check that the new URLs are reachable
    for (const u of urls.slice(0, 3)) {
      const nu = u.replace(oldHost, newHost);
      const h = await head(nu, { token: NEW });
      console.log(`  ok ${h.pathname} (${h.size} bytes)`);
    }
    console.log('Verify OK');
  } finally {
    await db.$disconnect();
  }
}

async function rewrite() {
  const { oldHost, newHost } = await hosts();
  if (!oldHost || !newHost || oldHost === newHost) throw new Error('Cannot determine distinct old/new hosts');
  const db = new PrismaClient({ datasources: { db: { url: DB } } });
  try {
    await db.$transaction(async (tx) => {
      for (const [t, c] of COLUMNS) {
        const info = await tx.$queryRawUnsafe(
          `SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name=$2`, t, c);
        if (!info.length) continue;
        const type = info[0].data_type;
        const expr = type === 'jsonb' || type === 'json'
          ? `replace("${c}"::text, $1, $2)::${type}`
          : `replace("${c}", $1, $2)`;
        const n = await tx.$executeRawUnsafe(
          `UPDATE "public"."${t}" SET "${c}" = ${expr} WHERE "${c}"::text LIKE $3`, oldHost, newHost, `%${oldHost}%`);
        console.log(`  ${t}.${c}: ${n} rows`);
      }
    });
    const left = await dbUrls(db, oldHost);
    console.log(`rewrite done: ${oldHost} -> ${newHost}; URLs left on old host: ${left.length}`);
  } finally {
    await db.$disconnect();
  }
}

const step = process.argv[2];
({ copy, verify, rewrite }[step] || (() => { console.error('step: copy | verify | rewrite'); process.exit(1); }))()
  .catch((e) => { console.error(e.message); process.exit(1); });
