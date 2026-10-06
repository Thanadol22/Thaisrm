import prisma from '@/lib/prisma';

// ประวัติการพิมพ์รายชื่อผู้ลงทะเบียน (แอดมินกดบันทึกเป็นรอบพิมพ์เอง) ใช้แยกคนที่ลงทะเบียนเพิ่มหลังพิมพ์ไปแล้ว
// เก็บใน system_settings แยกตามรอบการประชุม: PrintBatch[]

export interface PrintBatch {
  /** ลำดับรอบพิมพ์ของงานนี้ (เริ่มที่ 1) */
  no: number;
  printedAt: string; // ISO time
  printedBy: string;
  attendanceIds: string[];
}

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

export async function getPrintBatches(meetingIds?: string[]): Promise<Record<string, PrintBatch[]>> {
  const rows = await prisma.system_settings.findMany({
    where: meetingIds?.length ? { key: { in: meetingIds.map(batchKey) } } : { key: { startsWith: 'print_batches:' } },
  });
  return Object.fromEntries(rows.map((r) => [r.key.slice('print_batches:'.length), parseBatches(r.value)]));
}

/** บันทึกรอบพิมพ์ใหม่ของงาน คืนรอบที่บันทึก */
export async function savePrintBatch(meetingId: string, attendanceIds: string[], printedBy: string): Promise<PrintBatch> {
  const key = batchKey(meetingId);
  const existing = parseBatches((await prisma.system_settings.findUnique({ where: { key } }))?.value);
  const batch: PrintBatch = {
    no: existing.reduce((max, b) => Math.max(max, b.no), 0) + 1,
    printedAt: new Date().toISOString(),
    printedBy,
    attendanceIds: [...new Set(attendanceIds)],
  };
  const value = JSON.stringify([...existing, batch]);
  await prisma.system_settings.upsert({
    where: { key },
    update: { value },
    create: { key, value, description: 'Attendee list print batches' },
  });
  return batch;
}
