/* ─── ลำดับรายชื่อผู้เข้าร่วม (ใช้ร่วมกันทุกระบบ: หน้าตรวจสอบ ไฟล์ส่งออก ประวัติการส่งออก หน้าสแกน) ───
 * เรียงชื่อภาษาอังกฤษ A-Z ก่อน คนที่ไม่มีชื่อภาษาอังกฤษต่อท้าย เรียงชื่อไทย ก-ฮ ชื่อซ้ำกันเรียงตามไอดีการลงทะเบียน
 * ลำดับของแต่ละรายการถูกล็อกเมื่อส่งออก: คนที่ส่งออกแล้วคงเลขเดิม คนที่ยังไม่เคยส่งออกได้เลขต่อท้ายตามลำดับข้างต้น
 * ไฟล์นี้ไม่พึ่งฐานข้อมูล ใช้ได้ทั้งฝั่งเซิร์ฟเวอร์และหน้าเว็บ
 */

export interface ListOrderPerson {
  /** attendance_id */
  id: string;
  nameEn?: string | null;
  nameTh?: string | null;
}

/** รอบที่ส่งออกของรายการ (โครงสร้างเดียวกับ PrintBatch ที่บันทึกไว้) */
export interface ListOrderBatch {
  no: number;
  listKey?: string;
  listLabel?: string;
  printedAt: string;
  attendanceIds: string[];
  people?: { id: string; no?: number }[];
}

const enCollator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const thCollator = new Intl.Collator('th', { sensitivity: 'base', numeric: true });
const hasLatin = (s: string) => /[A-Za-z]/.test(s);

/** ไอดีเป็นตัวเลขยาว (BigInt) เทียบความยาวก่อนจึงเรียงตามค่าได้ถูกต้อง */
const compareIds = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

/* ─── ชื่อของผู้เข้าร่วม: จุดเดียวที่ทั้งตารางในเว็บและไฟล์ส่งออกเรียกใช้ ชื่อจึงตรงกันทุกที่ ─── */
const cleanName = (s?: string | null) => (s || '').replace(/\s+/g, ' ').trim();
type NamedPerson = Pick<ListOrderPerson, 'nameEn' | 'nameTh'>;
/** ชื่อ-นามสกุลภาษาไทย (ไม่มีชื่อไทยใช้ชื่ออังกฤษ) */
export const attendeeNameTh = (p: NamedPerson) => cleanName(p.nameTh) || cleanName(p.nameEn);
/** ชื่อภาษาอังกฤษ */
export const attendeeNameEn = (p: NamedPerson) => cleanName(p.nameEn);
/** ชื่อบรรทัดรองในตาราง: ชื่ออังกฤษเมื่อต่างจากชื่อหลัก */
export const attendeeSubName = (p: NamedPerson) => {
  const en = attendeeNameEn(p);
  return en && en !== attendeeNameTh(p) ? en : '';
};

export function compareListNames(a: ListOrderPerson, b: ListOrderPerson): number {
  const ae = attendeeNameEn(a);
  const be = attendeeNameEn(b);
  const al = hasLatin(ae);
  const bl = hasLatin(be);
  if (al !== bl) return al ? -1 : 1;
  return (
    (al ? enCollator.compare(ae, be) : 0) ||
    thCollator.compare(cleanName(a.nameTh), cleanName(b.nameTh)) ||
    compareIds(a.id, b.id)
  );
}

/** เรียงตามชื่อภาษาอังกฤษ A-Z (ไม่แก้ array เดิม) */
export const sortByListNames = <T extends ListOrderPerson>(rows: readonly T[]): T[] => [...rows].sort(compareListNames);

export const ALL_LIST_KEY = 'all';
export const batchListKey = (b: ListOrderBatch) => b.listKey || ALL_LIST_KEY;
/** ส่วนโปรแกรมของรหัสรายการ เช่น 'main' จาก 'main|m:member|f:onsite' */
export const listProgramPart = (key: string) => (key || ALL_LIST_KEY).split('|')[0];

/**
 * เลขที่ล็อกไว้แล้วของรายการ: เลขจากรอบแรกที่คนนั้นถูกส่งออก (เลขชนกับคนอื่นถือว่ายังไม่มีเลข)
 * max = เลขสูงสุดที่ใช้ไปแล้ว คนใหม่เริ่มต่อจากนี้
 */
export function printedNumbers(batches: ListOrderBatch[]): { nos: Map<string, number>; max: number } {
  const nos = new Map<string, number>();
  const used = new Set<number>();
  const printed = new Set<string>();
  [...batches]
    .sort((x, y) => x.no - y.no)
    .forEach((b) => {
      b.attendanceIds.forEach((id) => printed.add(id));
      (b.people || []).forEach((p) => {
        if (!p.no || nos.has(p.id) || used.has(p.no)) return;
        nos.set(p.id, p.no);
        used.add(p.no);
      });
    });
  return { nos, max: Math.max(0, printed.size, ...used) };
}

/** ลำดับของแต่ละคนในรายการ: เลขที่ล็อกไว้ + คนที่ยังไม่เคยส่งออกต่อท้ายตามลำดับชื่อ */
export function assignListNumbers(people: ListOrderPerson[], batches: ListOrderBatch[]): Map<string, number> {
  const { nos, max } = printedNumbers(batches);
  const out = new Map<string, number>();
  const fresh: ListOrderPerson[] = [];
  people.forEach((p) => (nos.has(p.id) ? out.set(p.id, nos.get(p.id)!) : fresh.push(p)));
  fresh.sort(compareListNames).forEach((p, i) => out.set(p.id, max + i + 1));
  return out;
}

/** เรียงตามลำดับในรายการ (เลขเดียวกัน/ไม่มีเลข เรียงตามชื่อ) */
export function sortByListNumbers<T extends ListOrderPerson>(rows: T[], nos: Map<string, number>): T[] {
  return [...rows].sort(
    (a, b) => (nos.get(a.id) ?? Infinity) - (nos.get(b.id) ?? Infinity) || compareListNames(a, b)
  );
}

export interface ListPlace {
  no: number;
  listKey: string;
  listLabel: string;
}

/**
 * ลำดับในรายชื่อที่ส่งออกแล้วของโปรแกรมนี้ (รายการที่มีโปรแกรมเดียว) — ใช้รายการล่าสุดที่มีคนนี้
 * เช่น เปลี่ยนจากบุคคลทั่วไปเป็นสมาชิกแล้วส่งออกใหม่ ใช้รายการสมาชิก
 */
export function printedPlaceOf(meetingBatches: ListOrderBatch[], attendanceId: string, programId: string): ListPlace | null {
  const latest = new Map<string, ListOrderBatch>();
  meetingBatches.forEach((b) => {
    const key = batchListKey(b);
    if (listProgramPart(key) !== programId || !b.attendanceIds.includes(attendanceId)) return;
    const cur = latest.get(key);
    if (!cur || b.printedAt > cur.printedAt) latest.set(key, b);
  });
  const lists = [...latest.entries()].sort((x, y) => (x[1].printedAt < y[1].printedAt ? 1 : -1));
  for (const [key, last] of lists) {
    const no = printedNumbers(meetingBatches.filter((b) => batchListKey(b) === key)).nos.get(attendanceId);
    if (no) return { no, listKey: key, listLabel: last.listLabel || key };
  }
  return null;
}
