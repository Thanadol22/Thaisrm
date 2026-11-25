/**
 * กันกิจกรรมปลอมในคำขอลงทะเบียน — ใช้ก่อนคิดราคา ตรวจที่นั่ง และออกสิทธิ์ทุกครั้ง
 * ราคาคิดจาก id แต่บัตรเข้างานจับคู่ด้วย id หรือชื่อ ถ้าเชื่อชื่อจากหน้าเว็บ
 * คำขอที่ปลอม id (ราคา 0) แต่ใช้ชื่อการประชุมหลัก จะได้บัตรฟรี
 */

type ActivityLike = Record<string, unknown>;

export interface GuardMeeting {
  activities: unknown;
  meeting_name?: string | null;
}

export class UnknownActivityError extends Error {
  constructor() {
    super('กิจกรรมที่เลือกไม่มีในงานประชุมนี้หรือมีการเปลี่ยนแปลง กรุณากลับไปเลือกกิจกรรมใหม่อีกครั้ง');
  }
}

/**
 * แปลงรายการกิจกรรมจากหน้าเว็บเป็นรายการที่เชื่อได้: ชื่อ ชนิด และวันที่มาจากงานประชุมเท่านั้น
 * และตัดเครื่องหมายสิทธิ์เดิมติดมา (carriedOver) ซึ่งเซิร์ฟเวอร์เป็นผู้ใส่เอง
 */
export function canonicalActivities(
  requested: unknown,
  meeting: GuardMeeting,
  options: { rejectUnknown?: boolean } = {}
): ActivityLike[] {
  const meetingActs = (Array.isArray(meeting.activities) ? meeting.activities : []) as ActivityLike[];
  const byId = new Map(meetingActs.map((m) => [String(m?.id ?? ''), m]));
  const mainName = String(meetingActs.find((m) => m?.type === 'main')?.name || meeting.meeting_name || 'Main Program');
  const list = Array.isArray(requested) ? requested : [];

  return list.map((raw) => {
    const item: ActivityLike = raw && typeof raw === 'object' ? { ...(raw as ActivityLike) } : { id: raw };
    delete item.carriedOver;
    const id = String(item.id ?? '').trim();
    const found = id ? byId.get(id) : undefined;
    if (found) {
      return { ...item, id: found.id, name: found.name, type: found.type, ...(found.date ? { date: found.date } : {}) };
    }
    // รหัส main ใช้กับงานที่ไม่ได้ตั้งหลักสูตรแยก คิดราคาการประชุมหลักเสมอ
    if (id === 'main') return { ...item, id: 'main', name: mainName, type: 'main' };
    if (options.rejectUnknown) throw new UnknownActivityError();
    return item;
  });
}

const isList = (v: unknown): v is unknown[] => Array.isArray(v) && v.length > 0;

/** รายการกิจกรรมของผู้ลงทะเบียน 1 คนในแบบกลุ่ม: ทุกช่องที่ระบบอ่านภายหลังต้องเป็นชุดเดียวกับที่ใช้คิดราคา */
export function guardGroupAttendee(att: ActivityLike, meeting: GuardMeeting, options: { rejectUnknown?: boolean } = {}) {
  const source = [att.activities, att.selectedActivities, att.selectedProgramIds, att.selectedPrograms].find(isList);
  if (!source) return;
  const canonical = canonicalActivities(source, meeting, options);
  const ids = canonical.map((a) => String(a.id ?? ''));
  if (att.activities !== undefined) att.activities = canonical;
  att.selectedActivities = canonical;
  if (att.selectedProgramIds !== undefined) att.selectedProgramIds = ids;
  if (att.selectedPrograms !== undefined) att.selectedPrograms = ids;
}

/** กิจกรรมของการลงทะเบียนรายบุคคล (เป็นรายการตรง ๆ หรือ object ที่มี activities / selectedActivities) */
export function guardIndividualPayload(payload: unknown, meeting: GuardMeeting, options: { rejectUnknown?: boolean } = {}): unknown {
  if (Array.isArray(payload)) return canonicalActivities(payload, meeting, options);
  if (!payload || typeof payload !== 'object') return payload;
  const obj = { ...(payload as ActivityLike) };
  const source = [obj.activities, obj.selectedActivities].find(isList);
  if (!source) return obj;
  const canonical = canonicalActivities(source, meeting, options);
  if (obj.activities !== undefined) obj.activities = canonical;
  if (obj.selectedActivities !== undefined) obj.selectedActivities = canonical;
  if (obj.activities === undefined && obj.selectedActivities === undefined) obj.activities = canonical;
  return obj;
}

type AttendeeKeyInput = { memberNo?: unknown; email?: unknown };

/**
 * ผู้ลงทะเบียนคนเดียวกันซ้ำในรายการเดียว (เทียบเลขสมาชิก หรืออีเมลของบุคคลทั่วไป) ใช้ทั้งหน้าเว็บและเซิร์ฟเวอร์
 * คืนลำดับของคนที่ซ้ำและคนแรก (เริ่มที่ 0) หรือ null
 */
export function findDuplicateAttendee(attendees: AttendeeKeyInput[]): { index: number; firstIndex: number } | null {
  const seen = new Map<string, number>();
  for (let i = 0; i < attendees.length; i++) {
    const no = String(attendees[i]?.memberNo ?? '').trim().replace(/^0+/, '');
    const email = String(attendees[i]?.email ?? '').trim().toLowerCase();
    const key = no ? `m:${no}` : email ? `e:${email}` : '';
    if (!key) continue;
    const firstIndex = seen.get(key);
    if (firstIndex !== undefined) return { index: i, firstIndex };
    seen.set(key, i);
  }
  return null;
}
