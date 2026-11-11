/**
 * แปลงข้อความวันที่ภาษาไทยที่แอดมินบันทึกไว้ (เช่น "วันที่ 24, 25, 26 มีนาคม 2570", "15 กุมภาพันธ์ 2570")
 * เป็นภาษาอังกฤษสำหรับหน้าจอโหมดอังกฤษ ข้อความที่ไม่มีวันที่ไทยจะคืนค่าเดิม
 */
const THAI_TO_EN_MONTHS: Array<[RegExp, string]> = [
  [/มกราคม|ม\.ค\./g, 'January'],
  [/กุมภาพันธ์|ก\.พ\./g, 'February'],
  [/มีนาคม|มี\.ค\./g, 'March'],
  [/เมษายน|เม\.ย\./g, 'April'],
  [/พฤษภาคม|พ\.ค\./g, 'May'],
  [/มิถุนายน|มิ\.ย\./g, 'June'],
  [/กรกฎาคม|ก\.ค\./g, 'July'],
  [/สิงหาคม|ส\.ค\./g, 'August'],
  [/กันยายน|ก\.ย\./g, 'September'],
  [/ตุลาคม|ต\.ค\./g, 'October'],
  [/พฤศจิกายน|พ\.ย\./g, 'November'],
  [/ธันวาคม|ธ\.ค\./g, 'December'],
];

export function thaiDateTextToEnglish(text: string | null | undefined): string {
  let out = String(text ?? '');
  if (!/[\u0E00-\u0E7F]/.test(out)) return out;
  out = out.replace(/วันที่\s*/g, '');
  for (const [re, en] of THAI_TO_EN_MONTHS) out = out.replace(re, en);
  // ปีพุทธศักราช → คริสต์ศักราช
  out = out.replace(/\b(2[4-6]\d\d)\b/g, (y) => String(Number(y) - 543));
  out = out.replace(/\s*-\s*/g, ' - ').replace(/\s{2,}/g, ' ').trim();
  return out;
}

/** แสดงวันที่ที่บันทึกเป็นข้อความไทยตามภาษาของหน้าจอ */
export function localizedDateText(text: string | null | undefined, lang: 'th' | 'en'): string {
  return lang === 'en' ? thaiDateTextToEnglish(text) : String(text ?? '');
}
