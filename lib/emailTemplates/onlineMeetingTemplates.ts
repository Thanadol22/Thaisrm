import { renderBaseEmailLayout } from './baseLayout';
import { C, TONE, bullets, button, card, chip, esc, greet, intro, kv, notice, type EmailLayoutContext } from './components';

// อีเมลสำหรับผู้เข้าร่วมแบบออนไลน์: เตือนก่อนวันงาน 1 วัน (ไม่มีลิงก์) และส่งลิงก์จริงในวันงาน

export interface OnlineMeetingEmailOptions {
  recipientName: string;
  meetingName: string;
  dateLabel: string; // วันที่แบบไทย เช่น 21 ตุลาคม 2569
  timeLabel?: string; // เวลาเริ่ม เช่น 08:30 - 16:30 น.
  programNames?: string[];
  layout?: EmailLayoutContext;
}

export interface OnlineLinkEmailOptions extends OnlineMeetingEmailOptions {
  meetingLink: string;
}

const timeOf = (o: OnlineMeetingEmailOptions) => (o.timeLabel || o.layout?.event?.time || '').replace(/\s*-\s*/, ' – ');

function detailsCard(o: OnlineMeetingEmailOptions): string {
  const time = timeOf(o);
  return card('รายละเอียดการประชุม', kv([
    ['ชื่องาน', esc(o.meetingName)],
    ['วันที่', esc(o.dateLabel)],
    time ? ['เวลา', esc(time)] : null,
    o.programNames && o.programNames.length > 0 ? ['รายการ', o.programNames.map(esc).join('<br>')] : null,
    ['รูปแบบการเข้าร่วม', chip('ออนไลน์', 'online')],
  ]));
}

export function renderOnlineReminderEmail(o: OnlineMeetingEmailOptions): string {
  const content = `
    ${intro({ tone: 'warn', chip: 'การประชุมเริ่มพรุ่งนี้', title: 'พรุ่งนี้พบกันในการประชุมออนไลน์', lead: 'การประชุมที่ท่านลงทะเบียนแบบออนไลน์จะจัดขึ้นใน<strong>วันพรุ่งนี้</strong>' })}
    ${greet(o.recipientName)}
    ${detailsCard(o)}
    ${notice('online', 'ลิงก์เข้าห้องประชุม', 'ระบบจะส่งลิงก์เฉพาะของท่านมาที่อีเมลนี้ <strong>ในวันงาน ก่อนเริ่มประมาณ 1 ชั่วโมง</strong>')}
    ${card('เตรียมตัวล่วงหน้า', bullets([
      'ติดตั้งโปรแกรมเข้าร่วมประชุม และทดสอบกล้อง ไมโครโฟน และอินเทอร์เน็ต',
      'หากไม่พบอีเมลส่งลิงก์ในวันงาน กรุณาตรวจสอบในจดหมายขยะ',
      'ลิงก์เป็นลิงก์เฉพาะบุคคล ใช้ได้ครั้งละ 1 อุปกรณ์ และส่งต่อผู้อื่นไม่ได้',
    ]))}
  `;

  return renderBaseEmailLayout({
    title: `แจ้งเตือนการประชุมออนไลน์ ${o.meetingName}`,
    preheader: `การประชุม ${o.meetingName} จะจัดขึ้นวันพรุ่งนี้ ลิงก์เข้าห้องประชุมจะส่งให้ก่อนเริ่ม 1 ชั่วโมง`,
    contentHtml: content,
    layout: o.layout,
    eventName: o.meetingName,
  });
}

export function renderOnlineLinkEmail(o: OnlineLinkEmailOptions): string {
  const time = timeOf(o);
  const content = `
    ${intro({ tone: 'online', chip: 'ห้องประชุมเปิดแล้ว', title: 'ลิงก์เข้าห้องประชุมของท่าน', lead: 'การประชุมจะเริ่มในอีกไม่นาน กดปุ่มด้านล่างเพื่อเข้าห้องประชุม' })}
    ${greet(o.recipientName)}
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0 0;">
      <tr><td bgcolor="${TONE.online.soft}" style="background-color:${TONE.online.soft};border:1px solid ${TONE.online.line};border-radius:14px;padding:16px;text-align:center;">
        <div style="font-size:19px;font-weight:700;color:${C.ink};">${esc(o.dateLabel)}</div>
        ${time ? `<div style="font-size:15px;color:${C.body};padding-top:2px;">${esc(time)}</div>` : ''}
      </td></tr>
    </table>
    ${button(o.meetingLink, 'เข้าห้องประชุม', 'online')}
    ${notice('danger', 'ลิงก์นี้เป็นของท่านคนเดียว', 'ใช้ได้ครั้งละ 1 อุปกรณ์ หากลิงก์กำลังถูกใช้งาน ผู้อื่นจะเข้าไม่ได้ กรุณาอย่าส่งต่อ')}
    ${detailsCard(o)}
    ${card('คำแนะนำ', bullets([
      'เข้าห้องประชุมก่อนเวลาเริ่มอย่างน้อย 10 – 15 นาที',
      `ตั้งชื่อที่แสดงให้ตรงกับ <strong>${esc(o.recipientName)}</strong> เพื่อให้เจ้าหน้าที่ตรวจสอบการเข้าร่วม`,
      'ปิดไมโครโฟนระหว่างการบรรยาย และส่งคำถามผ่านช่องแชทได้ตลอดการประชุม',
    ]))}
  `;

  return renderBaseEmailLayout({
    title: `ลิงก์เข้าห้องประชุมออนไลน์ ${o.meetingName}`,
    preheader: `ลิงก์เข้าห้องประชุมเฉพาะของ ${o.recipientName} สำหรับ ${o.meetingName}`,
    contentHtml: content,
    layout: o.layout,
    eventName: o.meetingName,
  });
}
