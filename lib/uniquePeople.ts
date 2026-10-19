// นับผู้ลงทะเบียนแบบไม่ซ้ำ: คนเดียวกันในงานประชุมเดียวกันนับครั้งเดียว แม้อยู่หลายบิล (เช่น บิลลงเพิ่มหลักสูตร)
// ระบุตัวคนด้วยเลขสมาชิก ถ้าไม่มีใช้อีเมล ถ้าไม่มีอีกใช้ชื่อ

export interface PersonRef {
  meetingId: string;
  memberNo?: unknown;
  email?: unknown;
  name?: unknown;
}

export function personKey(p: PersonRef): string {
  const no = String(p.memberNo ?? '').trim().replace(/^0+/, '');
  if (no) return `${p.meetingId}|m:${no}`;
  const email = String(p.email ?? '').trim().toLowerCase();
  if (email) return `${p.meetingId}|e:${email}`;
  const name = String(p.name ?? '').trim().replace(/\s+/g, ' ');
  return `${p.meetingId}|n:${name}`;
}

export function countUniquePeople(list: PersonRef[]): number {
  return new Set(list.map(personKey)).size;
}
