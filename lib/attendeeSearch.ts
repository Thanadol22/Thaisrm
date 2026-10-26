// ค้นหารายชื่อผู้ลงทะเบียน (ใช้ร่วมกันระหว่างหน้ารายชื่อและ API) ให้ผลตรงกับการค้นประวัติการลงทะเบียน:
// แยกคำค้นเป็นคำ ๆ แล้วต้องพบทุกคำ ชื่อที่มีช่องว่างซ้อนหรืออักขระล่องหน (เช่น "เกสรา  แอบกระโทก") จึงค้นเจอ

const ZERO_WIDTH = /[​-‍⁠﻿]/g;

export function normalizeSearchText(value: unknown): string {
  return String(value ?? '')
    .replace(ZERO_WIDTH, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export interface SearchableAttendee {
  nameTh: string;
  nameEn: string;
  code: string;
  id4Digits?: string;
  email: string;
  phone: string;
  workplace: string;
  ticketCode: string;
  /** รหัสของทุกรายการลงทะเบียนในรอบนี้ (รายการลงเพิ่ม / ลงแยก / ส่งชื่อโดยหลายบริษัท) */
  ticketCodes?: string[];
  companyName?: string;
}

export function matchesAttendeeSearch(a: SearchableAttendee, query: string): boolean {
  const tokens = normalizeSearchText(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = normalizeSearchText(
    [
      a.nameTh,
      a.nameEn,
      a.code,
      a.id4Digits,
      a.email,
      a.phone,
      // เบอร์โทรที่บันทึกแบบมีขีด/ช่องว่าง ค้นด้วยตัวเลขล้วนได้
      String(a.phone || '').replace(/\D/g, ''),
      a.workplace,
      a.ticketCode,
      ...(a.ticketCodes || []),
      a.companyName,
    ].join('\n')
  );
  return tokens.every((t) => haystack.includes(t));
}
