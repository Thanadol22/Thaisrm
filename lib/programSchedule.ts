// ตัวช่วยแสดงผลรูปตารางกิจกรรม (ข้อมูลมาจากตาราง meeting_program_images ผ่าน /api/meetings/program-images)
export type { ProgramImageDTO as ProgramImage } from '@/lib/services/programImageService';

import type { ProgramImageDTO } from '@/lib/services/programImageService';

const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const THAI_WEEKDAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

/** เช่น "วันอังคารที่ 20 ต.ค. 2569" / "Tue, 20 Oct 2026" */
export function formatProgramDate(date: string, lang: 'th' | 'en'): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (lang === 'th') {
    return `วัน${THAI_WEEKDAYS[d.getUTCDay()]}ที่ ${d.getUTCDate()} ${THAI_MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}`;
  }
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** วันเดียวใช้รูปแบบเต็ม ช่วงวันใช้ "20–22 ต.ค. 2569" / "30 ก.ย. – 2 ต.ค. 2569" / "20–22 Oct 2026" */
export function formatProgramDateRange(p: Pick<ProgramImageDTO, 'date' | 'endDate'>, lang: 'th' | 'en'): string {
  if (!p.endDate || p.endDate === p.date) return formatProgramDate(p.date, lang);
  const s = new Date(`${p.date}T00:00:00Z`);
  const e = new Date(`${p.endDate}T00:00:00Z`);
  const months = lang === 'th' ? THAI_MONTHS : EN_MONTHS;
  const year = (d: Date) => d.getUTCFullYear() + (lang === 'th' ? 543 : 0);
  const sameYear = s.getUTCFullYear() === e.getUTCFullYear();
  const startPart =
    sameYear && s.getUTCMonth() === e.getUTCMonth()
      ? `${s.getUTCDate()}`
      : `${s.getUTCDate()} ${months[s.getUTCMonth()]}${sameYear ? '' : ` ${year(s)}`}`;
  const sep = startPart.includes(' ') ? ' – ' : '–';
  return `${startPart}${sep}${e.getUTCDate()} ${months[e.getUTCMonth()]} ${year(e)}`;
}

export function programKindLabel(p: Pick<ProgramImageDTO, 'kind' | 'workshopNo' | 'topic'>, lang: 'th' | 'en'): string {
  if (p.kind === 'main') return lang === 'th' ? 'โปรแกรมหลัก' : 'Main Program';
  if (p.kind === 'announcement') return lang === 'th' ? 'ประชาสัมพันธ์' : 'Announcement';
  if (p.kind === 'custom') return p.topic;
  return lang === 'th' ? `เวิร์กช็อป ${p.workshopNo ?? ''}`.trim() : `Workshop ${p.workshopNo ?? ''}`.trim();
}

/** หัวข้อที่แสดงต่อจากชื่อประเภท (ประเภทกำหนดเองใช้หัวข้อเป็นชื่อประเภทแล้ว จึงไม่แสดงซ้ำ) */
export function programTopicSuffix(p: Pick<ProgramImageDTO, 'kind' | 'topic'>): string {
  return p.kind === 'custom' ? '' : p.topic;
}
