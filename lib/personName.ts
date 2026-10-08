// สระบน/ล่างและวรรณยุกต์ไทย (ั ิ ี ึ ื ุ ู ฺ ็ ่ ้ ๊ ๋ ์ ํ ๎) ต้องตามหลังพยัญชนะเสมอ
// ถ้าพิมพ์นำหน้าชื่อหรือหลังช่องว่างจะกลายเป็นอักขระลอย เช่น "๊อัญชลี"
const STRAY_THAI_MARKS = /(^|\s)[ัิ-ฺ็-๎]+/g;
const ZERO_WIDTH = /[​-‍⁠﻿]/g;
const NAME_KEY = /name/i;
const SKIP_KEY = /user_?name|file_?name/i;

export function cleanPersonName(value: string): string {
  return value.replace(ZERO_WIDTH, '').trim().replace(STRAY_THAI_MARKS, '$1').trim();
}

// ทำความสะอาดทุกฟิลด์ที่เป็นชื่อใน body (รวม attendees ที่ซ้อนอยู่) แบบ in-place
export function cleanNameFields<T>(input: T): T {
  if (Array.isArray(input)) {
    input.forEach(cleanNameFields);
  } else if (input && typeof input === 'object') {
    const obj = input as Record<string, unknown>;
    for (const [key, value] of Object.entries(obj)) {
      if (typeof value === 'string') {
        if (NAME_KEY.test(key) && !SKIP_KEY.test(key)) obj[key] = cleanPersonName(value);
      } else {
        cleanNameFields(value);
      }
    }
  }
  return input;
}
