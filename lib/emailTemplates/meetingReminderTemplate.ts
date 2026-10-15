import { renderBaseEmailLayout } from './baseLayout';
import { card, esc, greet, intro, keep, kv, paragraph, programList, type EmailLayoutContext } from './components';

// อีเมลเชิญชวนและเตือนความจำก่อนเริ่มการประชุม 1 วัน ส่งถึงผู้ลงทะเบียนสำเร็จทุกคน (ทั้งออนไซต์และออนไลน์)
// รูปแบบเดียวกับอีเมลเตือนของผู้เข้าร่วมออนไลน์ แต่ไม่มีส่วนเตรียมระบบออนไลน์

export interface MeetingReminderEmailOptions {
  recipientName: string;
  meetingName: string;
  dateLabel: string; // ช่วงวันที่แบบไทย เช่น 20 – 22 ตุลาคม 2569
  timeLabel?: string;
  location?: string;
  /** รายการที่ลงทะเบียน: date = วันที่แบบไทย */
  programs?: Array<{ name: string; date?: string; format?: 'onsite' | 'online' }>;
  layout?: EmailLayoutContext;
}

export function renderMeetingReminderEmail(o: MeetingReminderEmailOptions): string {
  const time = (o.timeLabel || o.layout?.event?.time || '').replace(/\s*-\s*/, ' – ');
  const location = o.location || o.layout?.event?.location;
  const programs = o.programs || [];

  const content = `
    ${intro({
      tone: 'warn',
      chip: 'การประชุมเริ่มพรุ่งนี้',
      title: 'ขอเชิญเข้าร่วม|การประชุมในวันพรุ่งนี้',
      lead: `ขอขอบคุณที่ลงทะเบียนเข้าร่วม <strong>${esc(o.meetingName)}</strong> สมาคมขอเรียนเชิญท่านเข้าร่วมการประชุมซึ่งจะเริ่มขึ้นใน<strong>วันพรุ่งนี้</strong>`,
    })}
    ${greet(o.recipientName)}
    ${card('รายละเอียดการประชุม', kv([
      ['ชื่องาน', esc(o.meetingName)],
      ['วันที่', esc(o.dateLabel)],
      time ? ['เวลา', esc(time)] : null,
      location ? ['สถานที่', keep(esc(location))] : null,
    ]))}
    ${programs.length > 0 ? card(`รายการที่ท่านลงทะเบียน ${programs.length} รายการ`, programList(programs), { pad: false }) : ''}
    ${paragraph('ขอเชิญท่านตรวจสอบวันและเวลาของรายการที่ลงทะเบียนไว้ข้างต้น สมาคมหวังเป็นอย่างยิ่งว่าจะได้พบท่านในการประชุมครั้งนี้')}
  `;

  return renderBaseEmailLayout({
    title: `ขอเชิญเข้าร่วม ${o.meetingName}`,
    preheader: `${o.meetingName} จะเริ่มขึ้นวันพรุ่งนี้ ${o.dateLabel} สมาคมขอเรียนเชิญท่านเข้าร่วมการประชุม`,
    contentHtml: content,
    layout: o.layout,
    eventName: o.meetingName,
  });
}
