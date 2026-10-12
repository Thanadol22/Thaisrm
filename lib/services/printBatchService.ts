import prisma from '@/lib/prisma';

// ประวัติการส่งออกรายชื่อผู้ลงทะเบียน ใช้เทียบรายชื่อแต่ละรอบ และแยกคนที่ลงทะเบียนเพิ่มหลังส่งออกไปแล้ว
// เก็บใน system_settings แยกตามรอบการประชุม: PrintBatch[] — ลำดับรอบนับแยกตามรายการ (ทุกโปรแกรม / แต่ละโปรแกรม)

/** รายการที่ไม่ได้เลือกโปรแกรม (รอบที่บันทึกก่อนแยกรายการถือเป็นรายการนี้) */
export const ALL_PROGRAMS_LIST = 'all';

export interface PrintBatchPerson {
  id: string;
  name: string;
  code: string;
  /** ลำดับในไฟล์ที่ส่งออก (รอบเก่าที่บันทึกก่อนเก็บลำดับไม่มี) */
  no?: number;
}

export interface PrintBatch {
  /** ลำดับรอบของรายการนี้ (เริ่มที่ 1) */
  no: number;
  /** รหัสโปรแกรม หรือ 'all' */
  listKey?: string;
  listLabel?: string;
  printedAt: string; // ISO time
  printedBy: string;
  /** excel | pdf */
  kind?: string;
  attendanceIds: string[];
  /** ชื่อ ณ ตอนส่งออก ใช้แสดงคนที่ไม่อยู่ในรอบหลังแล้ว (ยกเลิก/ลบ) */
  people?: PrintBatchPerson[];
}

export const listKeyOf = (b: PrintBatch) => b.listKey || ALL_PROGRAMS_LIST;

const batchKey = (meetingId: string) => `print_batches:${meetingId}`;

function parseBatches(value: string | null | undefined): PrintBatch[] {
  if (!value) return [];
  try {
    const list = JSON.parse(value);
    return Array.isArray(list) ? (list as PrintBatch[]) : [];
  } catch {
    return [];
  }
}

async function writeBatches(meetingId: string, list: PrintBatch[]) {
  const key = batchKey(meetingId);
  const value = JSON.stringify(list);
  await prisma.system_settings.upsert({
    where: { key },
    update: { value },
    create: { key, value, description: 'Attendee list export batches' },
  });
}

export async function getPrintBatches(meetingIds?: string[]): Promise<Record<string, PrintBatch[]>> {
  const rows = await prisma.system_settings.findMany({
    where: meetingIds?.length ? { key: { in: meetingIds.map(batchKey) } } : { key: { startsWith: 'print_batches:' } },
  });
  return Object.fromEntries(rows.map((r) => [r.key.slice('print_batches:'.length), parseBatches(r.value)]));
}

/** บันทึกรอบใหม่ของรายการในงาน คืนรอบที่บันทึก */
export async function savePrintBatch(
  meetingId: string,
  input: { listKey: string; listLabel: string; kind: string; people: PrintBatchPerson[] },
  printedBy: string
): Promise<PrintBatch> {
  const existing = parseBatches((await prisma.system_settings.findUnique({ where: { key: batchKey(meetingId) } }))?.value);
  const listKey = input.listKey || ALL_PROGRAMS_LIST;
  const seen = new Set<string>();
  const people = input.people.filter((p) => !seen.has(p.id) && seen.add(p.id));
  const batch: PrintBatch = {
    no: existing.filter((b) => listKeyOf(b) === listKey).reduce((max, b) => Math.max(max, b.no), 0) + 1,
    listKey,
    listLabel: input.listLabel,
    printedAt: new Date().toISOString(),
    printedBy,
    kind: input.kind,
    attendanceIds: people.map((p) => p.id),
    people,
  };
  await writeBatches(meetingId, [...existing, batch]);
  return batch;
}

/** ลบรอบที่บันทึกผิด คืน false เมื่อไม่พบ */
export async function deletePrintBatch(meetingId: string, listKey: string, no: number): Promise<boolean> {
  const existing = parseBatches((await prisma.system_settings.findUnique({ where: { key: batchKey(meetingId) } }))?.value);
  const next = existing.filter((b) => !(listKeyOf(b) === listKey && b.no === no));
  if (next.length === existing.length) return false;
  await writeBatches(meetingId, next);
  return true;
}
