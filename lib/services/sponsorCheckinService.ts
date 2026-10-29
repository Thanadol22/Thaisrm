import prisma from '@/lib/prisma';
import { formatBangkokDate, getMeetingProgramsAndDates } from '@/lib/services/dailyCheckinService';
import { memberNoVariants, normalizeMemberNo } from '@/lib/memberRules';

/**
 * การเช็คอินของผู้ที่บริษัทส่งลงทะเบียน (หน้า /account ของบริษัท)
 * - วันที่ต้องเช็คอิน: วันจัดของหลักสูตรที่คนนั้นลง (getMeetingProgramsAndDates) เฉพาะที่เข้าร่วมแบบออนไซต์
 *   Main ใช้รูปแบบที่ผู้ลงทะเบียนเลือก ส่วนเวิร์กช็อปเป็นออนไซต์เสมอ
 * - การเช็คอินจริง: meeting_daily_checkins ที่เข้าร่วมแล้ว จับคู่คนด้วยเลขสมาชิก หรืออีเมลเมื่อไม่ใช่สมาชิก
 */

export type CheckinSlotStatus = 'checked' | 'missed' | 'upcoming';

export interface CheckinSlot {
  programName: string;
  date: string;
  /** เวลาเช็คอิน (มีเฉพาะที่เช็คอินแล้ว) */
  time: string;
  status: CheckinSlotStatus;
}

export interface PersonCheckin {
  slots: CheckinSlot[];
  /** เวลาเช็คอินครั้งแรกของงาน กรณีข้อมูลเดิมที่ไม่มีรายหลักสูตร */
  legacyCheckinTime: string | null;
  checkedCount: number;
}

export interface CheckinPerson {
  meetingId: string;
  memberNo: string;
  email: string;
  /** ชื่อหลักสูตรที่ลง (ว่าง = การประชุมหลัก) */
  programNames: string[];
  /** รูปแบบที่ผู้ลงทะเบียนเลือก (ใช้กับการประชุมหลัก) */
  online: boolean;
}

const cleanNo = normalizeMemberNo;
const cleanMail = (v: unknown) => String(v ?? '').trim().toLowerCase();
const cleanName = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

const thaiShortDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });
const thaiTime = (d: Date) => d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) + ' น.';

export const checkinKey = (meetingId: string, memberNo: unknown, email: unknown) =>
  cleanNo(memberNo) ? `${meetingId}|m:${cleanNo(memberNo)}` : `${meetingId}|e:${cleanMail(email)}`;

/** การเช็คอินของแต่ละคน คีย์ตาม checkinKey */
export async function getCheckinsForPeople(people: CheckinPerson[]): Promise<Map<string, PersonCheckin>> {
  const result = new Map<string, PersonCheckin>();
  const meetingIds = [...new Set(people.map((p) => p.meetingId))];
  if (meetingIds.length === 0) return result;

  const nos = [...new Set(people.map((p) => cleanNo(p.memberNo)).filter(Boolean))];
  const noVariants = [...new Set(nos.flatMap(memberNoVariants))];
  const emails = [...new Set(people.filter((p) => !cleanNo(p.memberNo)).map((p) => cleanMail(p.email)).filter(Boolean))];

  const [meetings, attendances] = await Promise.all([
    prisma.meetings.findMany({
      where: { meeting_id: { in: meetingIds } },
      select: { meeting_id: true, meeting_name: true, meeting_date: true, start_date: true, end_date: true, meeting_type: true, activities: true },
    }),
    noVariants.length || emails.length
      ? prisma.meeting_attendances.findMany({
          where: {
            meeting_id: { in: meetingIds },
            OR: [
              ...(noVariants.length ? [{ member_no: { in: noVariants } }] : []),
              ...(emails.length ? [{ member_no: null, attendee_email: { in: emails, mode: 'insensitive' as const } }] : []),
            ],
          },
          select: { attendance_id: true, meeting_id: true, member_no: true, attendee_email: true, checkin_time: true },
        })
      : Promise.resolve([]),
  ]);

  const checkins = attendances.length
    ? await prisma.meeting_daily_checkins.findMany({
        where: { attendance_id: { in: attendances.map((a) => a.attendance_id) }, checkin_status: 'attended' },
        select: { attendance_id: true, program_id: true, program_name: true, checkin_date: true, checkin_time: true },
        orderBy: [{ checkin_date: 'asc' }, { checkin_time: 'asc' }],
      })
    : [];

  const scheduleByMeeting = new Map(meetings.map((m) => [m.meeting_id, getMeetingProgramsAndDates(m)]));
  const attendanceByKey = new Map(attendances.map((a) => [checkinKey(a.meeting_id, a.member_no, a.attendee_email), a]));
  const today = formatBangkokDate(new Date());

  for (const person of people) {
    const key = checkinKey(person.meetingId, person.memberNo, person.email);
    if (result.has(key)) continue;

    const att = attendanceByKey.get(key);
    const own = att
      ? checkins
          .filter((c) => c.attendance_id === att.attendance_id)
          .map((c) => ({ ...c, iso: c.checkin_date.toISOString().slice(0, 10), used: false }))
      : [];

    // วันที่ต้องเช็คอินหน้างาน: หลักสูตรที่ลงไว้ (ไม่ระบุ = การประชุมหลัก) ที่เข้าร่วมแบบออนไซต์
    const wanted = new Set(person.programNames.map(cleanName));
    const expected = (scheduleByMeeting.get(person.meetingId) || []).filter((p) => {
      const isMain = p.isMainProgram || p.type === 'main';
      const registered = wanted.size === 0 ? isMain : wanted.has(cleanName(p.programName));
      return registered && !(isMain && person.online);
    });

    const slots: CheckinSlot[] = expected.map((p) => {
      const hit = own.find(
        (c) => !c.used && c.iso === p.date && ((p.activityId && c.program_id === p.activityId) || cleanName(c.program_name) === cleanName(p.programName))
      );
      if (hit) hit.used = true;
      return {
        programName: p.programName,
        date: thaiShortDate(p.date),
        time: hit?.checkin_time ? thaiTime(hit.checkin_time) : '',
        status: hit ? 'checked' : p.date < today ? 'missed' : 'upcoming',
      };
    });
    // เช็คอินที่ไม่ตรงกับหลักสูตรที่ลงไว้ (เช่น เจ้าหน้าที่เช็คอินให้หลักสูตรอื่น) ก็แสดงด้วย
    for (const c of own.filter((c) => !c.used)) {
      slots.push({
        programName: c.program_name || 'การประชุมหลัก',
        date: thaiShortDate(c.iso),
        time: c.checkin_time ? thaiTime(c.checkin_time) : '',
        status: 'checked',
      });
    }

    const checkedCount = slots.filter((s) => s.status === 'checked').length;
    result.set(key, {
      slots,
      legacyCheckinTime:
        checkedCount === 0 && att?.checkin_time ? `${thaiShortDate(formatBangkokDate(att.checkin_time))} ${thaiTime(att.checkin_time)}` : null,
      checkedCount,
    });
  }
  return result;
}
