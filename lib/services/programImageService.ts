import prisma from '@/lib/prisma';

/** รูปตารางกิจกรรมที่ส่งให้หน้าเว็บ */
/** main = โปรแกรมหลัก, workshop = เวิร์กช็อป, announcement = ประชาสัมพันธ์, custom = ใช้หัวข้อเป็นชื่อที่แสดง */
export type ProgramImageKind = 'main' | 'workshop' | 'announcement' | 'custom';
const PROGRAM_IMAGE_KINDS: readonly ProgramImageKind[] = ['main', 'workshop', 'announcement', 'custom'];

function toProgramImageKind(value: unknown): ProgramImageKind | null {
  return PROGRAM_IMAGE_KINDS.find((k) => k === value) ?? null;
}

export interface ProgramImageDTO {
  id: string;
  meetingId: string;
  /** YYYY-MM-DD */
  date: string;
  /** YYYY-MM-DD วันสิ้นสุดเมื่อครอบคลุมหลายวัน, null = วันเดียว */
  endDate: string | null;
  kind: ProgramImageKind;
  workshopNo: number | null;
  topic: string;
  src: string;
  sortOrder: number;
}

export interface ProgramImageInput {
  programDate: string;
  programEndDate: string | null;
  kind: ProgramImageKind;
  workshopNo: number | null;
  topic: string;
  imageUrl: string;
  /** ไม่ระบุ = คงลำดับเดิม (แก้ไข) หรือต่อท้ายรายการ (เพิ่มใหม่) */
  sortOrder?: number;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SORT_ORDER = 999;

/** วันที่รูปแบบ YYYY-MM-DD ที่มีอยู่จริง (เช่น 2026-02-30 ไม่ผ่าน ไม่ปล่อยให้เลื่อนเป็นเดือนถัดไป) */
function isValidDateStr(dateStr: string): boolean {
  if (!DATE_RE.test(dateStr)) return false;
  const d = toDbDate(dateStr);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === dateStr;
}

export function toDbDate(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

export function serializeProgramImage(row: {
  id: bigint;
  meeting_id: string;
  program_date: Date;
  program_end_date: Date | null;
  kind: string;
  workshop_no: number | null;
  topic: string;
  image_url: string;
  sort_order: number;
}): ProgramImageDTO {
  return {
    id: row.id.toString(),
    meetingId: row.meeting_id,
    date: row.program_date.toISOString().slice(0, 10),
    endDate: row.program_end_date ? row.program_end_date.toISOString().slice(0, 10) : null,
    kind: toProgramImageKind(row.kind) ?? 'main',
    workshopNo: row.workshop_no,
    topic: row.topic,
    src: row.image_url,
    sortOrder: row.sort_order,
  };
}

/** เรียงตามลำดับที่แอดมินลากจัดไว้ → (ลำดับเท่ากัน) วัน → หมายเลขเวิร์กช็อป → ลำดับที่เพิ่ม */
export function compareProgramImages(a: ProgramImageDTO, b: ProgramImageDTO): number {
  return (
    a.sortOrder - b.sortOrder ||
    a.date.localeCompare(b.date) ||
    (a.workshopNo ?? 0) - (b.workshopNo ?? 0) ||
    Number(a.id) - Number(b.id)
  );
}

/** ลำดับถัดไปสำหรับรูปที่เพิ่มใหม่ ให้ต่อท้ายรายการเดิม */
export async function nextProgramImageSortOrder(meetingId: string): Promise<number> {
  const { _max } = await prisma.meeting_program_images.aggregate({
    where: { meeting_id: meetingId },
    _max: { sort_order: true },
  });
  return Math.min(MAX_SORT_ORDER, (_max.sort_order ?? 0) + 1);
}

/** บันทึกลำดับใหม่ตามรายการ id ที่ส่งมา (ต้องครบทุกรูปของการประชุม) คืนข้อความผิดพลาดถ้าไม่ผ่าน */
export async function reorderProgramImages(meetingId: string, ids: string[]): Promise<string | null> {
  if (ids.length > MAX_SORT_ORDER || !ids.every((id) => /^\d{1,18}$/.test(id))) return 'ลำดับรูปไม่ถูกต้อง';
  const rows = await prisma.meeting_program_images.findMany({ where: { meeting_id: meetingId }, select: { id: true } });
  const existing = new Set(rows.map((r) => r.id.toString()));
  if (new Set(ids).size !== ids.length || ids.length !== existing.size || !ids.every((id) => existing.has(id))) {
    return 'รายการรูปไม่ตรงกับข้อมูลล่าสุด กรุณาโหลดหน้าใหม่';
  }
  await prisma.$transaction(
    ids.map((id, idx) =>
      prisma.meeting_program_images.update({ where: { id: BigInt(id) }, data: { sort_order: idx + 1 } })
    )
  );
  return null;
}

export async function listProgramImages(meetingId: string): Promise<ProgramImageDTO[]> {
  const rows = await prisma.meeting_program_images.findMany({ where: { meeting_id: meetingId } });
  return rows.map(serializeProgramImage).sort(compareProgramImages);
}

function isAllowedImageUrl(url: string): boolean {
  if (url.startsWith('/uploads/') || url.startsWith('/program/')) return !url.includes('..');
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/** ตรวจและแปลงข้อมูลจากฟอร์มแอดมิน คืนข้อความผิดพลาดภาษาไทยถ้าไม่ผ่าน */
export function parseProgramImageInput(body: Record<string, unknown>): { data?: ProgramImageInput; error?: string } {
  const programDate = String(body.programDate ?? '').trim();
  if (!isValidDateStr(programDate)) {
    return { error: 'กรุณาระบุวันที่ของโปรแกรมให้ถูกต้อง' };
  }

  // วันสิ้นสุดเท่ากับวันเริ่มต้นถือเป็นวันเดียว
  const rawEndDate = String(body.programEndDate ?? '').trim();
  let programEndDate: string | null = null;
  if (rawEndDate && rawEndDate !== programDate) {
    if (!isValidDateStr(rawEndDate) || rawEndDate < programDate) {
      return { error: 'วันสิ้นสุดต้องอยู่หลังวันเริ่มต้น' };
    }
    programEndDate = rawEndDate;
  }

  const kind = toProgramImageKind(body.kind);
  if (!kind) return { error: 'กรุณาเลือกประเภทโปรแกรม' };

  let workshopNo: number | null = null;
  if (kind === 'workshop') {
    workshopNo = Number(body.workshopNo);
    if (!Number.isInteger(workshopNo) || workshopNo < 1 || workshopNo > 99) {
      return { error: 'กรุณาระบุหมายเลขเวิร์กช็อปเป็นตัวเลข 1–99' };
    }
  }

  const topic = String(body.topic ?? '').trim();
  if (topic.length > 255) return { error: 'หัวข้อยาวเกิน 255 ตัวอักษร' };
  if (kind === 'custom' && !topic) return { error: 'กรุณาระบุชื่อที่จะแสดงสำหรับประเภทกำหนดเอง' };

  const imageUrl = String(body.imageUrl ?? '').trim();
  if (!imageUrl || imageUrl.length > 1000 || !isAllowedImageUrl(imageUrl)) {
    return { error: 'กรุณาอัปโหลดรูปตารางกิจกรรม' };
  }

  const sortOrder = body.sortOrder === undefined || body.sortOrder === '' ? undefined : Number(body.sortOrder);
  if (sortOrder !== undefined && (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > MAX_SORT_ORDER)) {
    return { error: `ลำดับต้องเป็นตัวเลข 0–${MAX_SORT_ORDER}` };
  }

  return { data: { programDate, programEndDate, kind, workshopNo, topic, imageUrl, sortOrder } };
}

export function toDbData(input: ProgramImageInput) {
  return {
    program_date: toDbDate(input.programDate),
    program_end_date: input.programEndDate ? toDbDate(input.programEndDate) : null,
    kind: input.kind,
    workshop_no: input.workshopNo,
    topic: input.topic,
    image_url: input.imageUrl,
    ...(input.sortOrder !== undefined && { sort_order: input.sortOrder }),
  };
}
