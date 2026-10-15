import prisma from '@/lib/prisma';

// บันทึกการส่งอีเมลเตือนก่อนวันงาน (ส่งถึงผู้ลงทะเบียนทุกคน รวมคนที่ยังไม่มีลิงก์ จึงเก็บแยกจากตารางลิงก์)
// เก็บใน system_settings: { [attendance_id]: ISO time }
// online = เตือนผู้เข้าร่วมออนไลน์รายวัน, meeting = เชิญชวนก่อนเริ่มการประชุม (ทั้งงาน ใช้ linkDate = MEETING_REMINDER_DATE)

export type ReminderKind = 'online' | 'meeting';

function logKey(meetingId: string, linkDate: string, kind: ReminderKind): string {
  return `${kind}_reminder_log:${meetingId}:${linkDate}`;
}

export async function getReminderLog(meetingId: string, linkDate: string, kind: ReminderKind = 'online'): Promise<Record<string, string>> {
  const row = await prisma.system_settings.findUnique({ where: { key: logKey(meetingId, linkDate, kind) } });
  if (!row?.value) return {};
  try {
    return JSON.parse(row.value) as Record<string, string>;
  } catch {
    return {};
  }
}

export async function markRemindersSent(
  meetingId: string,
  linkDate: string,
  attendanceIds: string[],
  kind: ReminderKind = 'online'
): Promise<void> {
  if (attendanceIds.length === 0) return;
  const log = await getReminderLog(meetingId, linkDate, kind);
  const now = new Date().toISOString();
  for (const id of attendanceIds) log[id] = now;
  const key = logKey(meetingId, linkDate, kind);
  await prisma.system_settings.upsert({
    where: { key },
    update: { value: JSON.stringify(log) },
    create: { key, value: JSON.stringify(log), description: `${kind === 'online' ? 'Online meeting' : 'Meeting'} reminder dispatch log` },
  });
}

/** อีเมลเชิญชวนก่อนเริ่มการประชุมส่งครั้งเดียวทั้งงาน จึงไม่แยกตามวันที่ */
export const MEETING_REMINDER_DATE = 'all';
