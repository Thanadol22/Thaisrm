const { PrismaClient, Prisma } = require('@prisma/client');

const neonUrl = process.argv[2] || process.env.NEON_DATABASE_URL || (process.env.DATABASE_URL?.includes('neon.tech') ? process.env.DATABASE_URL : null);
const localUrl = process.env.LOCAL_DATABASE_URL || (process.env.DATABASE_URL?.includes('neon.tech') ? null : process.env.DATABASE_URL) || 'postgresql://postgres:postgres@localhost:5432/thaisrm?schema=public';

if (!neonUrl) {
  console.error(`
❌ กรุณาระบุ Connection URL ของ Neon:
   node scripts/sync-from-neon.js "postgresql://<USER>:<PASSWORD>@<NEON_HOST>/neondb?sslmode=require"
   หรือตั้งค่าใน .env (NEON_DATABASE_URL="...")
`);
  process.exit(1);
}

const neon = new PrismaClient({ datasources: { db: { url: neonUrl } } });
const local = new PrismaClient({ datasources: { db: { url: localUrl } } });

// คอลัมน์ที่ Local มีแต่ Neon ยังไม่มี (schema ที่ปรับที่ Local ก่อน รอรัน db/neon_pending_bundle.sql) ให้ข้ามตอนอ่านจาก Neon
// ไม่งั้น Prisma จะ SELECT คอลัมน์ที่ไม่มีแล้ว error ทั้งตาราง
async function neonArgs(delegate) {
  const model = Prisma.dmmf.datamodel.models.find((m) => m.name.charAt(0).toLowerCase() + m.name.slice(1) === delegate);
  if (!model) return {};
  const table = model.dbName || model.name;
  const cols = await neon.$queryRawUnsafe(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1",
    table
  );
  const have = new Set(cols.map((c) => c.column_name));
  const omit = {};
  for (const f of model.fields) {
    if (f.kind === 'scalar' || f.kind === 'enum') if (!have.has(f.dbName || f.name)) omit[f.name] = true;
  }
  if (Object.keys(omit).length) console.log(`   ⚠️  Neon ยังไม่มีคอลัมน์ ${table}: ${Object.keys(omit).join(', ')} (ข้ามไป)`);
  return Object.keys(omit).length ? { omit } : {};
}

async function syncFromNeon() {
  console.log('🚀 เริ่มต้นการดึงข้อมูลจาก Neon -> Local PostgreSQL...\n');
  console.log('🌐 Neon URL:', neonUrl.split('@')[1] || 'Neon Cloud');
  console.log('💻 Local URL:', localUrl);

  try {
    // 1. System Settings
    console.log('\n📦 1. กำลัง Sync system_settings...');
    const settings = await neon.system_settings.findMany(await neonArgs('system_settings'));
    for (const s of settings) {
      await local.system_settings.upsert({
        where: { key: s.key },
        update: s,
        create: s,
      });
    }
    console.log(`   ✅ Synced ${settings.length} system_settings`);

    // 2. Sponsors
    console.log('\n📦 2. กำลัง Sync sponsors...');
    const sponsors = await neon.sponsors.findMany(await neonArgs('sponsors'));
    for (const sp of sponsors) {
      await local.sponsors.upsert({
        where: { id: sp.id },
        update: sp,
        create: sp,
      });
    }
    console.log(`   ✅ Synced ${sponsors.length} sponsors`);

    // 3. Meetings
    console.log('\n📦 3. กำลัง Sync meetings...');
    const meetings = await neon.meetings.findMany(await neonArgs('meetings'));
    for (const meet of meetings) {
      await local.meetings.upsert({
        where: { meeting_id: meet.meeting_id },
        update: meet,
        create: meet,
      });
    }
    console.log(`   ✅ Synced ${meetings.length} meetings`);

    // 4. Sponsor Quotas
    console.log('\n📦 4. กำลัง Sync sponsor_quotas...');
    const quotas = await neon.sponsor_quotas.findMany(await neonArgs('sponsor_quotas'));
    await local.sponsor_quotas.deleteMany();
    for (const q of quotas) {
      await local.sponsor_quotas.create({ data: q });
    }
    console.log(`   ✅ Synced ${quotas.length} sponsor_quotas`);

    // 5. Members
    console.log('\n📦 5. กำลัง Sync members...');
    const members = await neon.member.findMany(await neonArgs('member'));
    for (const m of members) {
      await local.member.upsert({
        where: { member_no: m.member_no },
        update: m,
        create: m,
      });
    }
    console.log(`   ✅ Synced ${members.length} members`);

    // 6. Member Educations
    console.log('\n📦 6. กำลัง Sync member_educations...');
    const educations = await neon.member_educations.findMany(await neonArgs('member_educations'));
    await local.member_educations.deleteMany();
    for (const edu of educations) {
      await local.member_educations.create({ data: edu });
    }
    console.log(`   ✅ Synced ${educations.length} member_educations`);

    // 7. Meeting Attendances
    console.log('\n📦 7. กำลัง Sync meeting_attendances...');
    const attendances = await neon.meeting_attendances.findMany(await neonArgs('meeting_attendances'));
    await local.meeting_attendances.deleteMany();
    for (const att of attendances) {
      await local.meeting_attendances.create({ data: att });
    }
    console.log(`   ✅ Synced ${attendances.length} meeting_attendances`);

    // 8. Meeting Daily Checkins
    console.log('\n📦 8. กำลัง Sync meeting_daily_checkins...');
    const dailyCheckins = await neon.meeting_daily_checkins.findMany(await neonArgs('meeting_daily_checkins'));
    await local.meeting_daily_checkins.deleteMany();
    for (const dc of dailyCheckins) {
      await local.meeting_daily_checkins.create({ data: dc });
    }
    console.log(`   ✅ Synced ${dailyCheckins.length} meeting_daily_checkins`);

    // 9. Payment Slips
    console.log('\n📦 9. กำลัง Sync payment_slips...');
    const slips = await neon.payment_slips.findMany(await neonArgs('payment_slips'));
    await local.payment_slips.deleteMany();
    for (const slip of slips) {
      await local.payment_slips.create({ data: slip });
    }
    console.log(`   ✅ Synced ${slips.length} payment_slips`);

    // 10. Receipts
    console.log('\n📦 10. กำลัง Sync receipts...');
    const receipts = await neon.receipts.findMany(await neonArgs('receipts'));
    await local.receipts.deleteMany();
    for (const r of receipts) {
      await local.receipts.create({ data: r });
    }
    console.log(`   ✅ Synced ${receipts.length} receipts`);

    // 11. Coupons
    console.log('\n📦 11. กำลัง Sync coupons...');
    const coupons = await neon.coupons.findMany(await neonArgs('coupons'));
    await local.coupons.deleteMany();
    for (const c of coupons) {
      await local.coupons.create({ data: c });
    }
    console.log(`   ✅ Synced ${coupons.length} coupons`);

    // 12. Coupon Usages
    console.log('\n📦 12. กำลัง Sync coupon_usages...');
    const couponUsages = await neon.coupon_usages.findMany(await neonArgs('coupon_usages'));
    await local.coupon_usages.deleteMany();
    for (const cu of couponUsages) {
      await local.coupon_usages.create({ data: cu });
    }
    console.log(`   ✅ Synced ${couponUsages.length} coupon_usages`);

    // 13. Sponsor Group Members
    console.log('\n📦 13. กำลัง Sync sponsor_group_members...');
    const sgmList = await neon.sponsor_group_members.findMany(await neonArgs('sponsor_group_members'));
    await local.sponsor_group_members.deleteMany();
    for (const sgm of sgmList) {
      await local.sponsor_group_members.create({ data: sgm });
    }
    console.log(`   ✅ Synced ${sgmList.length} sponsor_group_members`);

    console.log('\n🎉 ดึงข้อมูลจาก Neon ลง Local DB สำเร็จสมบูรณ์ทุกตาราง!');
  } catch (error) {
    console.error('\n❌ เกิดข้อผิดพลาดขณะ Sync:', error);
    process.exit(1);
  } finally {
    await neon.$disconnect();
    await local.$disconnect();
  }
}

syncFromNeon();
