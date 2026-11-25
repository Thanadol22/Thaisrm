/**
 * วันของงานประชุม: ตัวเลือกวันในหน้าสร้าง/แก้ไขงาน และการแปลงรหัสวัน (d-XX) กลับเป็นวันที่จริง
 * รหัสวันเก็บแค่เลขวันที่ งานที่คร่อมเดือนจึงต้องหาวันที่จากช่วงวันของงาน ไม่ใช่เดือนแรกอย่างเดียว
 */

export interface EventDayChoice {
  id: string;
  label: string;
  value: string;
  dayNum?: number;
  monthYear?: string;
}

const MONTHS: Array<{ full: string; short: string }> = [
  { full: 'มกราคม', short: 'ม.ค.' }, { full: 'กุมภาพันธ์', short: 'ก.พ.' }, { full: 'มีนาคม', short: 'มี.ค.' },
  { full: 'เมษายน', short: 'เม.ย.' }, { full: 'พฤษภาคม', short: 'พ.ค.' }, { full: 'มิถุนายน', short: 'มิ.ย.' },
  { full: 'กรกฎาคม', short: 'ก.ค.' }, { full: 'สิงหาคม', short: 'ส.ค.' }, { full: 'กันยายน', short: 'ก.ย.' },
  { full: 'ตุลาคม', short: 'ต.ค.' }, { full: 'พฤศจิกายน', short: 'พ.ย.' }, { full: 'ธันวาคม', short: 'ธ.ค.' },
];

const monthIndexOf = (name: string) => {
  const key = name.replace(/\.$/, '').trim();
  return MONTHS.findIndex((m) => m.full === key || m.short.replace(/\.$/, '') === key);
};

/** งานยาวกว่านี้เลขวันที่อาจซ้ำกัน (รหัสวันจะกำกวม) */
const MAX_DAYS = 28;

/** วันที่ทั้งหมดของงาน YYYY-MM-DD */
export function datesInRange(startIso: string, endIso: string): string[] {
  const out: string[] = [];
  const cur = new Date(`${startIso}T00:00:00.000Z`);
  const end = new Date(`${endIso || startIso}T00:00:00.000Z`);
  if (isNaN(cur.getTime()) || isNaN(end.getTime())) return out;
  while (cur <= end && out.length < 62) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

/** รหัสวัน d-XX → วันที่จริงในช่วงของงาน (ไม่อยู่ในช่วง ใช้เดือนของวันเริ่มงานตามเดิม) */
export function dateOfDayKey(dayKey: unknown, startIso: string, endIso: string): string | null {
  const match = String(dayKey).match(/^d-(\d{1,2})$/);
  if (!match) return null;
  const day = match[1].padStart(2, '0');
  return datesInRange(startIso, endIso).find((d) => d.slice(8) === day) || `${startIso.slice(0, 7)}-${day}`;
}

/** ตัวเลือกวันจากข้อความช่วงวันที่ของงาน เช่น "15 - 17 กันยายน 2569" หรือ "30 มี.ค. - 2 เม.ย. 2570" */
export function getEventDayChoices(dateRange: string): EventDayChoice[] {
  const trimmed = String(dateRange || '').replace(/^วันที่\s*/, '').trim();
  if (!trimmed) return [];

  const sameMonth = trimmed.match(/^(\d{1,2})\s*[-–—]\s*(\d{1,2})\s+(.+)$/);
  if (sameMonth) {
    const start = parseInt(sameMonth[1], 10);
    const end = parseInt(sameMonth[2], 10);
    const monthYear = sameMonth[3].trim();
    if (start > 0 && end >= start && end <= 31) {
      const choices: EventDayChoice[] = [{ id: 'all', label: `ทุกวัน (${start}-${end} ${monthYear})`, value: trimmed }];
      for (let d = start; d <= end; d++) {
        choices.push({ id: `d-${d}`, label: `วันที่ ${d}`, value: `${d} ${monthYear}`, dayNum: d, monthYear });
      }
      return choices;
    }
  }

  const crossMonth = trimmed.match(/^(\d{1,2})\s+([^\d-]+?)(?:\s+(\d{4}))?\s*[-–—]\s*(\d{1,2})\s+([^\d-]+?)\s+(\d{4})$/);
  if (crossMonth) {
    const [, d1, m1, y1, d2, m2, y2] = crossMonth;
    const fromMonth = monthIndexOf(m1);
    const toMonth = monthIndexOf(m2);
    const toYear = parseInt(y2, 10);
    const fromYear = y1 ? parseInt(y1, 10) : fromMonth > toMonth ? toYear - 1 : toYear;
    if (fromMonth >= 0 && toMonth >= 0) {
      const iso = (year: number, month: number, day: string) =>
        `${year > 2400 ? year - 543 : year}-${String(month + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
      const dates = datesInRange(iso(fromYear, fromMonth, d1), iso(toYear, toMonth, d2));
      if (dates.length > 0 && dates.length <= MAX_DAYS) {
        const yearOffset = toYear > 2400 ? 543 : 0;
        return [
          { id: 'all', label: `ทุกวัน (${d1} ${m1} - ${d2} ${m2})`, value: trimmed },
          ...dates.map((date) => {
            const day = Number(date.slice(8));
            const month = MONTHS[Number(date.slice(5, 7)) - 1];
            const monthYear = `${month.full} ${Number(date.slice(0, 4)) + yearOffset}`;
            return { id: `d-${day}`, label: `${day} ${month.short}`, value: `${day} ${monthYear}`, dayNum: day, monthYear };
          }),
        ];
      }
    }
  }

  const single = trimmed.match(/^(\d{1,2})\s*([^-–—]*)$/);
  if (single) {
    const d = parseInt(single[1], 10);
    return [{ id: `d-${d}`, label: `วันที่ ${d}`, value: trimmed, dayNum: d, monthYear: single[2].trim() }];
  }
  return [{ id: 'custom', label: trimmed, value: trimmed }];
}

/** หลักสูตรที่บันทึกไม่ได้ (null = ผ่าน): ต้องมีชื่อและวันจัด และวันที่เลือกต้องอยู่ในช่วงวันของงาน */
export function eventActivitiesError(
  activities: Array<{ name?: string; date?: string; selectedDays?: string[] }>,
  dateRange: string
): string | null {
  const allowed = new Set(getEventDayChoices(dateRange).map((c) => c.id));
  for (const [i, act] of activities.entries()) {
    const label = String(act.name || '').trim() || `รายการที่ ${i + 1}`;
    if (!String(act.name || '').trim()) return `กรุณากรอกชื่อหลักสูตร รายการที่ ${i + 1}`;
    const days = (act.selectedDays || []).filter(Boolean);
    if (days.length === 0 && !String(act.date || '').trim()) return `กรุณาเลือกวันที่จัดของ ${label}`;
    if (days.some((d) => /^d-\d{1,2}$/.test(d) && !allowed.has(d))) return `วันที่จัดของ ${label} ไม่อยู่ในช่วงวันของงาน กรุณาเลือกวันใหม่`;
  }
  return null;
}

/** ข้อความวันจัดของหลักสูตรจากวันที่เลือก (ทุกวัน = ช่วงวันของงาน) */
export function formatSelectedDays(selectedDays: string[], dateRange: string): string {
  const choices = getEventDayChoices(dateRange).filter((c) => c.id !== 'all');
  const selected = choices.filter((c) => selectedDays.includes(c.id));
  if (selected.length === 0) return '';
  if (selected.length === choices.length) return dateRange;
  const dayNums = selected.map((c) => c.dayNum).filter((n): n is number => typeof n === 'number');
  const monthYears = Array.from(new Set(selected.map((c) => c.monthYear).filter(Boolean)));
  return dayNums.length === selected.length && monthYears.length === 1
    ? `วันที่ ${dayNums.join(', ')} ${monthYears[0]}`
    : selected.map((c) => c.value).join(', ');
}

/** ข้อความวันจัดตามช่วงวันล่าสุดของงาน (แอดมินเลื่อนเดือนหลังเลือกวันแล้ว ข้อความเดิมจะค้าง) */
export function withCurrentDates<T extends { date?: string; selectedDays?: string[] }>(activities: T[], dateRange: string): T[] {
  return activities.map((act) => {
    const date = act.selectedDays?.length ? formatSelectedDays(act.selectedDays, dateRange) : '';
    return date ? { ...act, date } : act;
  });
}
