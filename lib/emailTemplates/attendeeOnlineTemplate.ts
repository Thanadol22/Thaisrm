import { renderBaseEmailLayout } from './baseLayout';
import { C, bullets, button, card, chip, codeCard, esc, greet, intro, kv, notice, type EmailLayoutContext } from './components';

export interface AttendeeOnlineEmailOptions {
  recipientName: string;
  meetingName: string;
  meetingDate?: string;
  ticketCode: string;
  memberNo?: string;
  attendanceStatus?: string;
  zoomUrl?: string;
  meetingIdCredentials?: string;
  passcode?: string;
  onlineInstructions?: string;
  extraNote?: string;
  layout?: EmailLayoutContext;
}

export function renderAttendeeOnlineEmail(options: AttendeeOnlineEmailOptions): string {
  const event = options.layout?.event;
  const dateText = options.meetingDate || event?.dateRange;
  const content = `
    ${intro({ tone: 'online', chip: 'เข้าร่วมแบบออนไลน์', title: 'ยืนยันสิทธิ์เข้าร่วม|การประชุมแบบออนไลน์', lead: 'สิทธิ์เข้าชมการถ่ายทอดสดของท่านได้รับการยืนยันแล้ว ไม่ต้องแสดง QR Code ที่สถานที่จัดงาน' })}
    ${greet(options.recipientName)}
    ${codeCard({ tone: 'online', label: 'รหัสการลงทะเบียน', code: options.ticketCode, sub: `${esc(options.recipientName)}${options.memberNo ? ` · รหัสสมาชิก ${esc(options.memberNo)}` : ''}` })}
    ${options.zoomUrl
      ? button(options.zoomUrl, 'เข้าห้องประชุม', 'online')
      : notice('online', 'ลิงก์เข้าห้องประชุม', 'ระบบจะส่งลิงก์เข้าห้องประชุมเฉพาะของท่านมาที่อีเมลนี้ <strong>ในวันงาน ก่อนเริ่มประมาณ 1 ชั่วโมง</strong>')}
    ${options.meetingIdCredentials || options.passcode ? card('ข้อมูลเข้าห้องประชุม', kv([
      options.meetingIdCredentials ? ['หมายเลขห้องประชุม', esc(options.meetingIdCredentials), { mono: true }] : null,
      options.passcode ? ['รหัสผ่านเข้าห้อง', esc(options.passcode), { mono: true, color: C.brand }] : null,
    ])) : ''}
    ${card('รายละเอียดการประชุม', kv([
      ['ชื่องาน', esc(options.meetingName)],
      dateText ? ['วันที่', esc(dateText)] : null,
      event?.time ? ['เวลา', esc(event.time)] : null,
      ['รูปแบบการเข้าร่วม', chip('ออนไลน์', 'online')],
    ]))}
    ${card('ข้อปฏิบัติ', bullets(options.onlineInstructions
      ? [esc(options.onlineInstructions).replace(/\n/g, '<br>')]
      : [
          `ตั้งชื่อที่แสดงในห้องประชุมให้ตรงกับ <strong>${esc(options.recipientName)}</strong> เพื่อให้เจ้าหน้าที่ตรวจสอบสิทธิ์`,
          'เข้าห้องประชุมก่อนเวลาเริ่มอย่างน้อย 10 – 15 นาที',
          'ปิดไมโครโฟนระหว่างการบรรยาย และพิมพ์คำถามผ่านช่องแชทได้ตลอดรายการ',
        ]))}
    ${options.extraNote ? notice('info', 'ข้อความจากผู้จัดงาน', esc(options.extraNote).replace(/\n/g, '<br>')) : ''}
  `;

  return renderBaseEmailLayout({
    title: `ยืนยันสิทธิ์เข้าร่วมออนไลน์ ${options.meetingName}`,
    preheader: `สิทธิ์เข้าร่วมประชุมออนไลน์ของ ${options.recipientName} รหัส ${options.ticketCode}`,
    contentHtml: content,
    layout: options.layout,
    eventName: options.meetingName,
  });
}
