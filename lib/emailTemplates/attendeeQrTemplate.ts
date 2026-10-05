import { statusLabelTh } from '@/lib/statusLabels';
import { registrationStatusLabel } from '@/lib/registrationStatus';
import { renderBaseEmailLayout } from './baseLayout';
import { card, esc, intro, keep, kv, notice, ticket, type EmailLayoutContext } from './components';

export interface AttendeeTicketEmailOptions {
  recipientName: string;
  meetingName: string;
  meetingDate?: string;
  location?: string;
  ticketCode: string;
  memberNo?: string;
  attendanceStatus?: string;
  qrCodeUrl: string;
  extraNote?: string;
  layout?: EmailLayoutContext;
}

export function renderAttendeeTicketEmail(options: AttendeeTicketEmailOptions): string {
  const event = options.layout?.event;
  const dateText = options.meetingDate || event?.dateRange;
  const status = statusLabelTh(options.attendanceStatus, registrationStatusLabel('registered'));
  const content = `
    ${intro({ chip: 'บัตรเข้างาน', title: 'บัตรเข้างานของท่านพร้อมใช้งานแล้ว', lead: 'กรุณาบันทึกภาพหน้าจอ หรือเปิดอีเมลนี้แสดง QR Code แก่เจ้าหน้าที่ ณ จุดลงทะเบียนเพื่อรับป้ายชื่อ' })}
    ${ticket({
      qrUrl: options.qrCodeUrl,
      eyebrow: 'บัตรเข้างาน',
      title: esc(options.meetingName),
      sub: dateText ? esc(dateText) : undefined,
      name: options.recipientName,
      code: options.ticketCode,
      codeLabel: 'รหัสการลงทะเบียน',
      meta: `${options.memberNo ? `รหัสสมาชิก ${esc(options.memberNo)} · ` : ''}${esc(status)}`,
    })}
    ${card('ข้อมูลการเข้าร่วม', kv([
      dateText ? ['วันที่', esc(dateText)] : null,
      event?.time ? ['เวลา', esc(event.time)] : null,
      options.location || event?.location ? ['สถานที่', keep(esc(options.location || event?.location))] : null,
    ]))}
    ${options.extraNote ? notice('info', 'ข้อความจากผู้จัดงาน', esc(options.extraNote).replace(/\n/g, '<br>')) : ''}
  `;

  return renderBaseEmailLayout({
    title: `บัตรเข้างาน ${options.meetingName}`,
    preheader: `บัตรเข้างานของ ${options.recipientName} รหัส ${options.ticketCode}`,
    contentHtml: content,
    layout: options.layout,
    eventName: options.meetingName,
  });
}
