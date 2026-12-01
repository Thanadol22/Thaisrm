import prisma from '@/lib/prisma';
import { computeEventAttendees, type EventAttendee } from '@/lib/services/eventPassService';
import { isMainProgram } from '@/lib/registrationRules';
import { replayProgramsOf, toEmbedUrl, type ReplayVideo } from '@/lib/replayVideos';

/**
 * วิดีโอย้อนหลังของการประชุม (ตาราง meeting_replay_videos) และสิทธิ์รับชม
 *
 * สิทธิ์รับชม (กำหนดโดยผู้ใช้ 30 พ.ย. 2026): สมาชิกสถานะปกติ ที่ลงทะเบียนการประชุมหลักของรอบนั้น
 * ไม่ว่าเข้าร่วมแบบออนไลน์หรือที่งาน ไม่ดูสถานะการชำระเงิน ดูได้ทุกรายการของรอบ
 * - ใช้รายชื่อผู้เข้าร่วมชุดเดียวกับบัตรเข้างาน (computeEventAttendees) ตัดซ้ำและตรวจอนุมัติตามกฎกลาง
 * - สถานะสมาชิกจาก memberStatusOf (กฎกลาง): ลงทะเบียนเป็นบุคคลทั่วไป หรือสมาชิกสถานะไม่ปกติ ไม่ผ่าน
 */

export const REPLAY_NOT_ELIGIBLE_MESSAGE =
  'ไม่พบอีเมลนี้ในรายชื่อสมาชิกที่ลงทะเบียนการประชุมหลักของการประชุมนี้ วิดีโอย้อนหลังสำหรับสมาชิกสถานะปกติเท่านั้น กรุณาใช้อีเมลในบัญชีสมาชิกของท่าน หากมีข้อสงสัย กรุณาติดต่อสมาคมฯ';

export function isReplayEligible(a: Pick<EventAttendee, 'memberStatus' | 'registeredPrograms'>): boolean {
  return a.memberStatus === 'member' && a.registeredPrograms.some((p) => isMainProgram({ type: p.programType, id: p.programId }));
}

const normalizeEmail = (v: unknown) => String(v ?? '').trim().toLowerCase();

export interface ReplayViewer {
  email: string;
  name: string;
}

/**
 * รายชื่อผู้เข้าร่วมของรอบ (null = ไม่พบการประชุม) ข้อผิดพลาดอื่นส่งต่อให้ route ตอบ 500 ไม่ถือว่าไม่มีสิทธิ์
 * เก็บผลไว้ 60 วินาทีต่อรอบ: หลังส่งลิงก์ ผู้ชมเปิดพร้อมกันหลายคนจะไม่ดึงรายชื่อและสลิปทั้งรอบซ้ำทุกครั้ง
 * (ยกเลิกสิทธิ์แล้วจะมีผลภายใน 1 นาที)
 */
const ATTENDEE_CACHE_MS = 60 * 1000;
const attendeeCache = new Map<string, { at: number; attendees: Promise<EventAttendee[]> }>();

async function attendeesOf(meetingId: string): Promise<EventAttendee[] | null> {
  const exists = await prisma.meetings.findUnique({ where: { meeting_id: meetingId }, select: { meeting_id: true } });
  if (!exists) return null;
  const now = Date.now();
  const hit = attendeeCache.get(meetingId);
  if (hit && now - hit.at < ATTENDEE_CACHE_MS) return hit.attendees;
  for (const [key, entry] of attendeeCache) if (now - entry.at >= ATTENDEE_CACHE_MS) attendeeCache.delete(key);
  const attendees = computeEventAttendees(meetingId).then((r) => r.attendees);
  attendeeCache.set(meetingId, { at: now, attendees });
  // ดึงไม่สำเร็จ ไม่เก็บผลไว้ (ลบเฉพาะเมื่อแคชยังเป็นคำขอนี้ ไม่ลบผลใหม่ที่ได้มาแล้ว)
  attendees.catch(() => {
    if (attendeeCache.get(meetingId)?.attendees === attendees) attendeeCache.delete(meetingId);
  });
  return attendees;
}

/**
 * อีเมลที่ผู้ใช้สั่งให้สิทธิ์รับชมโดยตรง ไม่ต้องลงทะเบียนการประชุม (ข้ามกฎ isReplayEligible)
 * เพิ่มรายการตามคำสั่งผู้ใช้เท่านั้น ใส่อีเมลตัวพิมพ์เล็ก
 */
const DIRECT_REPLAY_VIEWERS: Record<string, string[]> = {
  // 1 ธ.ค. 2026 ผู้ใช้สั่งให้สิทธิ์
  TSRM34: ['member@example.com'],
};

async function findDirectViewer(meetingId: string, email: string): Promise<ReplayViewer | null> {
  if (!DIRECT_REPLAY_VIEWERS[meetingId]?.includes(email)) return null;
  const exists = await prisma.meetings.findUnique({ where: { meeting_id: meetingId }, select: { meeting_id: true } });
  if (!exists) return null;
  const member = await prisma.member.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { fullNameTh: true, fullNameEn: true },
  });
  return { email, name: member?.fullNameTh || member?.fullNameEn || email };
}

/** ผู้มีสิทธิ์รับชมที่ตรงกับอีเมลนี้ (เทียบทุกอีเมลที่ผู้เข้าร่วมใช้) null = ไม่มีสิทธิ์ หรือไม่พบการประชุม */
export async function findReplayViewer(meetingId: string, rawEmail: string): Promise<ReplayViewer | null> {
  const email = normalizeEmail(rawEmail);
  if (!email) return null;
  const attendees = await attendeesOf(meetingId);
  const match = attendees?.find((a) => a.emails.includes(email) && isReplayEligible(a));
  if (match) return { email, name: match.name };
  return findDirectViewer(meetingId, email);
}

/** จำนวนผู้มีสิทธิ์รับชมของรอบ (แสดงในหน้าแอดมิน) */
export async function countReplayViewers(meetingId: string): Promise<number> {
  const attendees = (await attendeesOf(meetingId)) ?? [];
  return attendees.filter((a) => a.emails.length > 0 && isReplayEligible(a)).length;
}

/* ─── ข้อมูลวิดีโอ ─────────────────────────────────────────────────── */

type ReplayRow = Awaited<ReturnType<typeof prisma.meeting_replay_videos.findFirst>> & {};

export function serializeReplayVideo(row: NonNullable<ReplayRow>): ReplayVideo {
  return {
    id: row.id.toString(),
    programId: row.program_id,
    title: row.title,
    speaker: row.speaker,
    session: row.session,
    recordedDate: row.recorded_date ? row.recorded_date.toISOString().slice(0, 10) : '',
    duration: row.duration,
    description: row.description,
    videoUrl: row.video_url,
    published: row.is_published,
  };
}

export async function listReplayVideos(meetingId: string, options: { publishedOnly?: boolean } = {}): Promise<ReplayVideo[]> {
  const rows = await prisma.meeting_replay_videos.findMany({
    where: { meeting_id: meetingId, ...(options.publishedOnly ? { is_published: true } : {}) },
    orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
  });
  return rows.map(serializeReplayVideo);
}

export async function nextReplaySortOrder(meetingId: string): Promise<number> {
  const { _max } = await prisma.meeting_replay_videos.aggregate({ where: { meeting_id: meetingId }, _max: { sort_order: true } });
  return (_max.sort_order ?? 0) + 1;
}

export interface ReplayVideoInput {
  programId: string;
  title: string;
  speaker: string;
  session: string;
  recordedDate: Date | null;
  duration: string;
  description: string;
  videoUrl: string;
  published: boolean;
}

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/** ตรวจข้อมูลวิดีโอจากหน้าแอดมิน (programIds = รายการของการประชุมนั้น) */
export function parseReplayVideoInput(
  body: Record<string, unknown>,
  programIds: string[]
): { data?: ReplayVideoInput; error?: string } {
  const programId = text(body.programId, 100);
  if (!programId || !programIds.includes(programId)) return { error: 'กรุณาเลือกรายการของการประชุม' };
  const title = text(body.title, 255);
  if (!title) return { error: 'กรุณากรอกชื่อวิดีโอ' };
  const videoUrl = text(body.videoUrl, 1000);
  if (!videoUrl) return { error: 'กรุณาวางลิงก์วิดีโอ' };
  if (!/^https:\/\//i.test(videoUrl) || !toEmbedUrl(videoUrl)) {
    return { error: 'ลิงก์นี้ฝังในหน้ารับชมไม่ได้ กรุณาใช้ลิงก์ YouTube, Vimeo หรือ Google Drive' };
  }
  const rawDate = text(body.recordedDate, 10);
  let recordedDate: Date | null = null;
  if (rawDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || Number.isNaN(new Date(`${rawDate}T00:00:00Z`).getTime())) {
      return { error: 'วันที่บันทึกไม่ถูกต้อง' };
    }
    recordedDate = new Date(`${rawDate}T00:00:00Z`);
  }
  return {
    data: {
      programId,
      title,
      speaker: text(body.speaker, 255),
      session: text(body.session, 100),
      recordedDate,
      duration: text(body.duration, 20),
      description: text(body.description, 5000),
      videoUrl,
      published: body.published !== false,
    },
  };
}

export const toReplayDbData = (d: ReplayVideoInput) => ({
  program_id: d.programId,
  title: d.title,
  speaker: d.speaker,
  session: d.session,
  recorded_date: d.recordedDate,
  duration: d.duration,
  description: d.description,
  video_url: d.videoUrl,
  is_published: d.published,
});

/** รหัสรายการของการประชุม (ข้อมูลเก่าที่ไม่มีรายการกิจกรรมถือว่ามีแค่ main) */
export async function meetingProgramIds(meetingId: string): Promise<string[] | null> {
  const meeting = await prisma.meetings.findUnique({ where: { meeting_id: meetingId }, select: { activities: true } });
  if (!meeting) return null;
  return replayProgramsOf(meeting.activities).map((p) => p.id);
}

/** จัดลำดับใหม่ ids ต้องเป็นวิดีโอทั้งหมดของการประชุมนั้นครบทุกตัว */
export async function reorderReplayVideos(meetingId: string, ids: string[]): Promise<string | null> {
  const rows = await prisma.meeting_replay_videos.findMany({ where: { meeting_id: meetingId }, select: { id: true } });
  const existing = new Set(rows.map((r) => r.id.toString()));
  if (ids.length !== existing.size || new Set(ids).size !== ids.length || ids.some((id) => !existing.has(id))) {
    return 'รายการวิดีโอเปลี่ยนไปแล้ว กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง';
  }
  // updateMany ไม่โยนข้อผิดพลาดเมื่อแถวถูกลบไประหว่างนั้น ตรวจจำนวนแถวที่อัปเดตแทน
  const results = await prisma.$transaction(
    ids.map((id, idx) =>
      prisma.meeting_replay_videos.updateMany({ where: { id: BigInt(id), meeting_id: meetingId }, data: { sort_order: idx + 1 } })
    )
  );
  if (results.some((r) => r.count === 0)) return 'รายการวิดีโอเปลี่ยนไปแล้ว กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง';
  return null;
}
