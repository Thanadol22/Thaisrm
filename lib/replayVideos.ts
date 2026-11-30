/**
 * วิดีโอย้อนหลังของการประชุม: ชนิดข้อมูลและตัวช่วยที่ใช้ร่วมกันทั้งฝั่งหน้าเว็บและเซิร์ฟเวอร์
 * ข้อมูลเก็บในตาราง meeting_replay_videos (ดู lib/services/replayVideoService.ts)
 */

export interface ReplayVideo {
  id: string;
  /** รายการของการประชุมที่วิดีโอนี้อยู่ (รหัสกิจกรรมใน meetings.activities เช่น main หรือเวิร์กช็อป) */
  programId: string;
  title: string;
  speaker: string;
  /** ช่วงของงาน เช่น Main วันที่ 1, Workshop 1 ใช้จัดกลุ่มในหน้ารับชม */
  session: string;
  /** วันที่บันทึก (YYYY-MM-DD) */
  recordedDate: string;
  /** ความยาว เช่น 45:30 */
  duration: string;
  description: string;
  /** ลิงก์ YouTube, Vimeo หรือ Google Drive */
  videoUrl: string;
  /** ปิด = ซ่อนจากหน้ารับชม */
  published: boolean;
}

export type VideoSource = 'youtube' | 'vimeo' | 'drive' | 'unknown';

export const VIDEO_SOURCE_LABEL: Record<VideoSource, string> = {
  youtube: 'YouTube',
  vimeo: 'Vimeo',
  drive: 'Google Drive',
  unknown: 'ไม่รู้จักรูปแบบลิงก์',
};

/** ดูว่าลิงก์มาจากที่ไหน เพื่อแสดงป้ายและแปลงเป็นลิงก์ฝัง */
export function detectVideoSource(url: string): VideoSource {
  let host = '';
  try {
    host = new URL(url.trim()).hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
  } catch {
    return 'unknown';
  }
  if (['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) return 'youtube';
  if (host === 'vimeo.com' || host === 'player.vimeo.com') return 'vimeo';
  if (host === 'drive.google.com') return 'drive';
  return 'unknown';
}

/** แปลงลิงก์ที่ผู้ดูแลวางเป็นลิงก์สำหรับฝังในหน้ารับชม (null = ฝังไม่ได้) */
export function toEmbedUrl(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
  const parts = u.pathname.split('/').filter(Boolean);
  const ytId = /^[\w-]{11}$/;

  if (host === 'youtu.be') {
    return ytId.test(parts[0] || '') ? `https://www.youtube-nocookie.com/embed/${parts[0]}?rel=0` : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    // watch?v= (v อยู่ตำแหน่งใดก็ได้), live/, embed/, shorts/
    const id = parts[0] === 'watch' ? u.searchParams.get('v') : ['live', 'embed', 'shorts'].includes(parts[0]) ? parts[1] : null;
    return id && ytId.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?rel=0` : null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    // vimeo.com/<id>, vimeo.com/<id>/<hash> (ไม่เปิดสาธารณะ), player.vimeo.com/video/<id>?h=<hash>
    const idx = parts[0] === 'video' ? 1 : 0;
    const id = parts[idx];
    if (!id || !/^\d+$/.test(id)) return null;
    const hash = u.searchParams.get('h') || parts[idx + 1] || '';
    return `https://player.vimeo.com/video/${id}${/^[\da-f]+$/i.test(hash) ? `?h=${hash}` : ''}`;
  }
  if (host === 'drive.google.com') {
    // file/d/<id>/view หรือ open?id=<id>
    const id = parts[0] === 'file' && parts[1] === 'd' ? parts[2] : parts[0] === 'open' ? u.searchParams.get('id') : null;
    return id && /^[\w-]+$/.test(id) ? `https://drive.google.com/file/d/${id}/preview` : null;
  }
  return null;
}

/**
 * ภาพตัวอย่างจากคลิปจริง (null = ไม่มี ใช้กรอบสีแทน)
 * YouTube และ Google Drive สร้างภาพจากรหัสไฟล์ได้เลย ไฟล์ Drive ต้องเปิดแชร์แบบทุกคนที่มีลิงก์
 * Vimeo ต้องเรียก API ก่อนจึงยังไม่รองรับ
 */
export function toThumbnailUrl(url: string): string | null {
  const embed = toEmbedUrl(url);
  if (!embed) return null;
  const parts = new URL(embed).pathname.split('/').filter(Boolean);
  if (embed.startsWith('https://www.youtube-nocookie.com/embed/')) return `https://i.ytimg.com/vi/${parts[1]}/mqdefault.jpg`;
  if (embed.startsWith('https://drive.google.com/file/d/')) return `https://drive.google.com/thumbnail?id=${parts[2]}&sz=w480`;
  return null;
}

export function emptyReplayVideo(programId = '', session = ''): ReplayVideo {
  return {
    id: '',
    programId,
    title: '',
    speaker: '',
    session,
    recordedDate: '',
    duration: '',
    description: '',
    videoUrl: '',
    published: true,
  };
}

/** จัดกลุ่มวิดีโอตามช่วงของงาน โดยคงลำดับเดิม */
export function groupBySession(videos: ReplayVideo[]): { session: string; videos: ReplayVideo[] }[] {
  const groups: { session: string; videos: ReplayVideo[] }[] = [];
  for (const v of videos) {
    const key = v.session || 'ทั่วไป';
    const g = groups.find((x) => x.session === key);
    if (g) g.videos.push(v);
    else groups.push({ session: key, videos: [v] });
  }
  return groups;
}

/* ─── รายการของการประชุม ───────────────────────────────────────────── */

export interface ReplayProgram {
  id: string;
  label: string;
  /** วันที่ของรายการ ตามที่ตั้งไว้ในการประชุม */
  dateText: string;
  isMain: boolean;
}

/**
 * รายการของการประชุมจาก meetings.activities (การประชุมหลักขึ้นก่อน)
 * ข้อมูลเก่าที่ไม่มีรายการกิจกรรมถือว่ามีแค่การประชุมหลัก
 */
export function replayProgramsOf(activities: unknown): ReplayProgram[] {
  type ActivityLike = { id?: unknown; name?: unknown; type?: unknown; isMainProgram?: unknown; date?: unknown } | null;
  let parsed: unknown = activities;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed);
    } catch {
      parsed = [];
    }
  }
  const list: ActivityLike[] = Array.isArray(parsed) ? parsed : [];
  // รหัสเดียวกับ computeEventAttendees (activityId || 'main'): กิจกรรมที่ไม่มี id นับรวมเป็นการประชุมหลัก
  const seen = new Set<string>();
  const programs = list
    .filter((a): a is NonNullable<ActivityLike> => Boolean(a))
    .map((a) => {
      const id = a.id ? String(a.id) : 'main';
      // กฎเดียวกับ getMeetingProgramsAndDates: type || (isMainProgram ? 'main' : 'workshop') และรหัส main
      const isMain = (a.type || (a.isMainProgram === true ? 'main' : 'workshop')) === 'main' || id === 'main';
      return {
        id,
        label: isMain ? 'การประชุมหลัก' : String(a.name || 'เวิร์กช็อป'),
        dateText: String(a.date || ''),
        isMain,
      };
    })
    .filter((p) => !seen.has(p.id) && Boolean(seen.add(p.id)));
  // ไม่มีกิจกรรมประเภทการประชุมหลัก (ข้อมูลเก่า หรือระบุแค่เวิร์กช็อป) ถือว่ามีการประชุมหลักรหัส main เสมอ
  const mains = programs.filter((p) => p.isMain);
  const main = mains.length > 0 ? mains : [{ id: 'main', label: 'การประชุมหลัก', dateText: '', isMain: true }];
  return [...main, ...programs.filter((p) => !p.isMain)];
}

/** รหัสการประชุมจากพารามิเตอร์ใน URL (ถอดรหัสซ้ำไม่ได้ เช่น มี % ให้ใช้ค่าเดิม) */
export function decodeMeetingParam(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
