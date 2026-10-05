/**
 * แก้รูปแบบของโปรแกรมที่เปิดเฉพาะออนไซต์ (เช่น Workshop) ในสลิปเก่าให้เป็น onsite
 *
 * ผู้ลงทะเบียนเลือกการประชุมหลักแบบออนไลน์ได้ แต่ Workshop ที่เปิดเฉพาะออนไซต์ต้องเป็น onsite เสมอ
 * สลิปเก่าบางรายการคัดลอกรูปแบบออนไลน์ของการประชุมหลักไปใส่ในรายการ Workshop ด้วย
 * สคริปต์นี้แก้เฉพาะ format ของรายการโปรแกรมนั้น ไม่แตะรูปแบบของการประชุมหลัก (attendanceType)
 *
 * ตรวจ (อ่านอย่างเดียว):
 *   node scripts/fix-workshop-onsite-format.js --url "<DATABASE_URL>" [--meeting TSRM34]
 * บันทึกจริง:
 *   node scripts/fix-workshop-onsite-format.js --url "<DATABASE_URL>" [--meeting TSRM34] --confirm
 */
const { PrismaClient } = require('@prisma/client');

function argOf(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const url = argOf('--url') || process.env.DATABASE_URL;
const meetingFilter = argOf('--meeting');
const confirm = process.argv.includes('--confirm');

if (!url) {
  console.error('กรุณาระบุ --url "<DATABASE_URL>"');
  process.exit(1);
}

const prisma = new PrismaClient({ datasources: { db: { url } } });

function parseJson(raw) {
  if (typeof raw !== 'string') return raw || null;
  try { return JSON.parse(raw); } catch { return null; }
}

// เหมือน lib/programFormat.ts
const isMainProgram = (a) => a && (a.type === 'main' || a.id === 'main');
const configuredFormat = (a) => a.format || (a.type === 'workshop' ? 'onsite' : 'both');

/** คืนค่ารายการโปรแกรมที่แก้แล้ว และจำนวนที่แก้ */
function fixList(list, onsiteOnlyIds) {
  if (!Array.isArray(list)) return { list, changes: [] };
  const changes = [];
  const fixed = list.map((a) => {
    if (!a || typeof a !== 'object' || isMainProgram(a)) return a;
    const onsiteOnly = onsiteOnlyIds.has(String(a.id)) || (a.type === 'workshop' && configuredFormat(a) === 'onsite');
    if (!onsiteOnly) return a;
    const wrong = ['format', 'attendanceType', 'targetFormat'].filter((k) => a[k] !== undefined && a[k] !== 'onsite');
    if (wrong.length === 0) return a;
    changes.push(`${a.name || a.id}: ${wrong.map((k) => `${k}=${a[k]}`).join(', ')} -> onsite`);
    const next = { ...a };
    for (const k of wrong) next[k] = 'onsite';
    return next;
  });
  return { list: fixed, changes };
}

const LIST_KEYS = ['activities', 'selectedActivities'];

function fixPayload(payload, onsiteOnlyIds) {
  const changes = [];
  if (Array.isArray(payload)) {
    const r = fixList(payload, onsiteOnlyIds);
    return { payload: r.list, changes: r.changes };
  }
  if (!payload || typeof payload !== 'object') return { payload, changes };

  const next = { ...payload };
  for (const key of LIST_KEYS) {
    const r = fixList(next[key], onsiteOnlyIds);
    if (r.changes.length) { next[key] = r.list; changes.push(...r.changes); }
  }
  if (Array.isArray(next.attendees)) {
    next.attendees = next.attendees.map((att, idx) => {
      if (!att || typeof att !== 'object') return att;
      let a2 = att;
      for (const key of LIST_KEYS) {
        const r = fixList(a2[key], onsiteOnlyIds);
        if (r.changes.length) {
          a2 = { ...a2, [key]: r.list };
          changes.push(...r.changes.map((c) => `ผู้เข้าร่วมลำดับ ${idx} ${att.nameTh || att.nameEn || att.memberNo || ''}: ${c}`));
        }
      }
      return a2;
    });
  }
  return { payload: next, changes };
}

(async () => {
  console.log('ฐานข้อมูล:', url.split('@')[1]?.split('/')[0] || 'local', confirm ? '(บันทึกจริง)' : '(ตรวจอย่างเดียว)');
  try {
    const slips = await prisma.payment_slips.findMany({
      where: meetingFilter ? { meeting_id: meetingFilter } : {},
      include: { meetings: { select: { activities: true } } },
      orderBy: { created_at: 'asc' },
    });

    let total = 0;
    let slipCount = 0;
    for (const slip of slips) {
      const meetingActs = parseJson(slip.meetings?.activities) || [];
      const onsiteOnlyIds = new Set(
        (Array.isArray(meetingActs) ? meetingActs : [])
          .filter((a) => a && !isMainProgram(a) && configuredFormat(a) === 'onsite')
          .map((a) => String(a.id))
      );
      const payload = parseJson(slip.selected_activities);
      const { payload: fixed, changes } = fixPayload(payload, onsiteOnlyIds);
      if (changes.length === 0) continue;

      slipCount++;
      total += changes.length;
      console.log(`\n${slip.slip_id} [${slip.meeting_id}] ${slip.status}`);
      for (const c of changes) console.log(`  - ${c}`);
      if (confirm) {
        await prisma.payment_slips.update({ where: { id: slip.id }, data: { selected_activities: fixed } });
      }
    }

    console.log(`\nตรวจ ${slips.length} สลิป: ต้องแก้ ${total} รายการใน ${slipCount} สลิป`);
    if (!confirm && total > 0) console.log('ยังไม่ได้บันทึก — ตรวจรายการด้านบนแล้วรันซ้ำพร้อม --confirm');
  } catch (err) {
    console.error(err.message || err);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
})();
