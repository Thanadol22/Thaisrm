// สร้างไฟล์ตัวอย่างอีเมลจาก template จริงใน lib/emailTemplates (ไม่ส่งอีเมล)
// ข้อมูลสมาคม งานประชุม หลักสูตร และบัญชีธนาคาร ดึงจากฐานข้อมูลจริง ส่วนข้อมูลบุคคลเป็นข้อมูลสมมติ
// รัน: npx tsx design/email-previews/render.ts   (ตั้ง DATABASE_URL เป็นฐานข้อมูลที่ต้องการอ่าน — ใช้คำสั่งอ่านอย่างเดียว)

import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import prisma from '../../lib/prisma';
import { getEmailLayoutContext } from '../../lib/email';
import {
  renderMembershipApprovedEmail,
  renderMeetingApprovedEmail,
  renderCompanyGroupMembershipApprovedEmail,
  renderAttendeeSponsoredRegistrationEmail,
} from '../../lib/emailTemplates/approvalTemplate';
import { renderSlipRejectionEmail } from '../../lib/emailTemplates/rejectionTemplate';
import { renderAttendeeTicketEmail } from '../../lib/emailTemplates/attendeeQrTemplate';
import { renderEventPassEmail } from '../../lib/emailTemplates/eventPassTemplate';
import { renderAttendeeOnlineEmail } from '../../lib/emailTemplates/attendeeOnlineTemplate';
import { renderOnlineReminderEmail, renderOnlineLinkEmail } from '../../lib/emailTemplates/onlineMeetingTemplates';
import { renderCustomBroadcastEmail } from '../../lib/emailTemplates/customTemplate';
import { renderSponsorOtpEmail } from '../../lib/emailTemplates/sponsorOtpTemplate';
import { renderMemberOtpEmail } from '../../lib/emailTemplates/memberOtpTemplate';
import { renderSponsorHistoryEmail, sponsorHistoryEmailSubject } from '../../lib/emailTemplates/sponsorRegistrationHistoryTemplate';
import { renderFormatChangeReceivedEmail, renderSponsorSlipReceivedEmail, renderGroupFormatChangedEmail } from '../../lib/emailTemplates/requestNoticeTemplate';

const OUT = join(process.cwd(), 'design', 'email-previews');
const MEETING_ID = process.argv[2] || 'TSRM34';
const qr = (data: string) => `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(data)}&color=0026b3`;

async function main() {
  const meeting = await prisma.meetings.findUnique({ where: { meeting_id: MEETING_ID } });
  if (!meeting) throw new Error(`ไม่พบงาน ${MEETING_ID}`);
  const settings = Object.fromEntries(
    (await prisma.system_settings.findMany({ where: { key: { in: ['bank_name', 'bank_account_no', 'bank_account_name', 'annual_membership_fee'] } } })).map((r) => [r.key, r.value])
  );
  const layout = await getEmailLayoutContext({ id: MEETING_ID });
  const assocLayout = await getEmailLayoutContext();
  const base = layout.assetBaseUrl;

  type Act = { id: string; name: string; date?: string; type?: string; format?: string; memberPrice?: number; nonMemberPrice?: number; price?: number };
  const acts = (Array.isArray(meeting.activities) ? meeting.activities : []) as unknown as Act[];
  const main = acts.find((a) => a.type === 'main') || acts[0];
  const ws = acts.find((a) => a.type === 'workshop') || acts[1] || main;
  const priceOf = (a?: Act) => Number(a?.memberPrice ?? a?.price ?? meeting.base_price ?? 0);
  const mainName = (main?.name || meeting.meeting_name).replace(/\s+/g, ' ').trim();
  const wsName = (ws?.name || mainName).trim();
  const fee = Number(settings.annual_membership_fee || 1000);

  const P = { name: 'พญ.ศิริพร วงศ์ไพบูลย์', nameEn: 'Siriporn Wongpaiboon', memberNo: '0427', email: 'siriporn.w@example.com', phone: '081-234-5678', workplace: 'โรงพยาบาลจุฬาลงกรณ์', position: 'สูตินรีแพทย์' };
  const company = 'บริษัท เมดิแคร์ ซัพพลาย จำกัด';
  const coordinator = 'อรวรรณ ศรีสุข';
  const ticket = `${MEETING_ID}-${P.memberNo}`;
  const items = [
    { id: ws?.id, name: wsName, date: ws?.date, type: ws?.type, format: ws?.format || 'onsite', price: priceOf(ws) },
    { id: main?.id, name: mainName, date: main?.date, type: 'main', format: 'onsite', price: priceOf(main) },
  ];
  const total = items.reduce((s, i) => s + i.price, 0);
  const firstDay = (meeting.start_date || meeting.meeting_date).toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' });
  const secondDay = new Date((meeting.start_date || meeting.meeting_date).getTime() + 86400000).toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' });
  const resubmit = `${base}/resubmit-slip/ตัวอย่าง`;
  const bank = settings.bank_name ? { name: settings.bank_name, accountNo: settings.bank_account_no, accountName: settings.bank_account_name } : null;

  const historyBills = [
    {
      billNo: 'SP-2610-004', billDate: new Date(), billType: 'ลงทะเบียนแบบกลุ่ม', billStatusLabel: 'ชำระแล้ว', billAmount: priceOf(ws) + priceOf(main) - 2000,
      couponCode: 'MDC-7Q2K9', isOutstanding: false, meetingName: meeting.meeting_name,
      attendees: [
        { seq: 1, name: 'นพ.ธนกร ใจดี', memberNo: '0431', programs: mainName, programItems: [{ name: mainName, price: priceOf(main) }], format: 'ออนไซต์', discount: priceOf(main), originalPrice: priceOf(main), netPrice: 0 },
        { seq: 2, name: 'พว.สุนิสา แก้วมณี', memberNo: '0432', programs: `${wsName}, ${mainName}`, programItems: [{ name: wsName, price: priceOf(ws) }, { name: mainName, price: priceOf(main) }], format: 'ออนไซต์', discount: 2000, originalPrice: priceOf(ws) + priceOf(main), netPrice: priceOf(ws) + priceOf(main) - 2000 },
      ],
    },
    {
      billNo: 'SP-2610-009', billDate: new Date(), billType: 'ลงทะเบียนแบบกลุ่ม', billStatusLabel: 'รอชำระเงิน', billAmount: Number(main?.nonMemberPrice ?? priceOf(main)),
      isOutstanding: true, meetingName: meeting.meeting_name,
      attendees: [{ seq: 1, name: 'ภญ.วรรณา พรหมมา', memberNo: '0433', programs: mainName, programItems: [{ name: mainName, price: Number(main?.nonMemberPrice ?? priceOf(main)) }], format: 'ออนไลน์', netPrice: Number(main?.nonMemberPrice ?? priceOf(main)), pricingNote: 'สมาชิกหมดอายุ คิดราคาบุคคลทั่วไป' }],
    },
  ];

  const emails: Array<{ id: string; group: string; label: string; subject: string; html: string }> = [
    { id: 'membership-approved', group: 'สมาชิก', label: 'อนุมัติสมาชิกใหม่', subject: `ยินดีต้อนรับสมาชิกใหม่ - รหัสสมาชิกของคุณคือ ${P.memberNo}`,
      html: renderMembershipApprovedEmail({ recipientName: P.name, memberNo: P.memberNo, amountPaid: fee, qrCodeUrl: qr(`TSRM-MEMBER:${P.memberNo}`), loginUrl: `${base}/login`, appliedAt: new Date(), layout: assocLayout }) },
    { id: 'member-otp', group: 'สมาชิก', label: 'รหัสยืนยันตัวตนสมาชิก', subject: 'รหัสผ่านชั่วคราวสำหรับตรวจสอบและแก้ไขข้อมูลสมาชิก: 482913',
      html: renderMemberOtpEmail({ otpCode: '482913', recipientName: P.name, memberNo: P.memberNo, layout: assocLayout }) },

    { id: 'registration-approved', group: 'ลงทะเบียน', label: 'ยืนยันการลงทะเบียน', subject: `ยืนยันการลงทะเบียนเข้าร่วมประชุม ${meeting.meeting_name}`,
      html: renderMeetingApprovedEmail({ recipientName: P.name, meetingName: meeting.meeting_name, ticketCode: ticket, amountPaid: total, isMember: true, nameEn: P.nameEn, memberNo: P.memberNo, position: P.position, workplace: P.workplace, email: P.email, phone: P.phone, attendanceType: 'onsite', items, layout }) },
    { id: 'registration-group', group: 'ลงทะเบียน', label: 'ยืนยันการลงทะเบียนแบบกลุ่ม', subject: `ยืนยันการลงทะเบียนเข้าร่วมประชุม ${meeting.meeting_name}`,
      html: renderMeetingApprovedEmail({ recipientName: coordinator, meetingName: meeting.meeting_name, ticketCode: `GRP-${company}`, amountPaid: 0, isMember: true, sponsorCompanyName: company, isFreeRegistration: true, couponCode: 'MDC-7Q2K9',
        selectedActivities: { isGroup: true, companyName: company, attendees: [
          { memberNo: '0431', fullName: 'นพ.ธนกร ใจดี', ticketCode: `${MEETING_ID}-0431` },
          { memberNo: '0432', fullName: 'พว.สุนิสา แก้วมณี', ticketCode: `${MEETING_ID}-0432` },
          { memberNo: '0433', fullName: 'ภญ.วรรณา พรหมมา', ticketCode: `${MEETING_ID}-0433` },
        ] }, layout }) },
    { id: 'registration-sponsored', group: 'ลงทะเบียน', label: 'ลงทะเบียนโดยบริษัท', subject: `ยืนยันการลงทะเบียนเข้าร่วมประชุม ${meeting.meeting_name} - ได้รับการสนับสนุนโดย ${company}`,
      html: renderAttendeeSponsoredRegistrationEmail({ recipientName: P.name, memberNo: P.memberNo, workplace: P.workplace, companyName: company, meetingName: meeting.meeting_name, ticketCode: ticket, items: [items[1]], format: 'onsite', layout }) },
    { id: 'rejection-slip', group: 'ลงทะเบียน', label: 'แจ้งแนบสลิปใหม่', subject: `แจ้งผลการตรวจสอบสลิปการโอนเงิน รายการ ${meeting.meeting_name} - ${ticket}`,
      html: renderSlipRejectionEmail({ recipientName: P.name, meetingName: meeting.meeting_name, rejectionReason: 'ภาพสลิปไม่ชัดเจน มองไม่เห็นยอดเงินและเวลาที่โอน', resubmitUrl: resubmit, ticketCode: ticket, amount: total, applicantEmail: P.email, applicantPhone: P.phone, applicantWorkplace: P.workplace, rejectType: 'slip', layout }) },
    { id: 'rejection-info', group: 'ลงทะเบียน', label: 'แจ้งแก้ไขข้อมูล', subject: `แจ้งผลการตรวจสอบข้อมูล รายการ ${meeting.meeting_name} - ${ticket}`,
      html: renderSlipRejectionEmail({ recipientName: P.name, meetingName: meeting.meeting_name, rejectionReason: 'ชื่อภาษาอังกฤษไม่ตรงกับบัตรประชาชน กรุณาแก้ไขให้ตรงเพื่อใช้พิมพ์ในเกียรติบัตร', resubmitUrl: resubmit, ticketCode: ticket, amount: total, applicantEmail: P.email, applicantPhone: P.phone, applicantWorkplace: P.workplace, rejectType: 'info', layout }) },

    { id: 'format-change-received', group: 'เปลี่ยนรูปแบบ', label: 'ได้รับคำขอเปลี่ยนรูปแบบ', subject: `ได้รับคำขอเปลี่ยนรูปแบบการเข้าร่วม ${meeting.meeting_name}`,
      html: renderFormatChangeReceivedEmail({ recipientName: P.name, meetingName: meeting.meeting_name, ticketCode: ticket, originalFormat: 'onsite', targetFormat: 'online', fee: Number(meeting.change_format_fee || 0), layout }) },
    { id: 'group-format-changed', group: 'เปลี่ยนรูปแบบ', label: 'แจ้งบริษัทเมื่อผู้เข้าร่วมเปลี่ยนรูปแบบ', subject: `ผู้เข้าร่วมเปลี่ยนรูปแบบการเข้าร่วม พว.สุนิสา แก้วมณี - ${meeting.meeting_name}`,
      html: renderGroupFormatChangedEmail({ companyName: company, attendeeName: 'พว.สุนิสา แก้วมณี', memberNo: '0432', meetingName: meeting.meeting_name, ticketCode: 'GRP-2610-021', originalFormat: 'onsite', targetFormat: 'online', layout }) },
    { id: 'event-pass', group: 'บัตรเข้างาน', label: 'บัตรเข้างานรายหลักสูตร', subject: `บัตรเข้างาน ${wsName} | ${meeting.meeting_name}`,
      html: renderEventPassEmail({ recipientName: P.name, meetingName: meeting.meeting_name, programName: wsName, dateLabel: firstDay, timeLabel: meeting.meeting_time || undefined, location: meeting.location || undefined, passCode: 'K7M4QX', qrCodeUrl: qr('K7M4QX'),
        allPasses: [{ dateLabel: firstDay, programName: wsName, current: true }, { dateLabel: secondDay, programName: mainName, current: false }], layout }) },
    { id: 'attendee-ticket', group: 'บัตรเข้างาน', label: 'บัตรเข้างานรวม', subject: `บัตรเข้างาน ${meeting.meeting_name} - คุณ ${P.name}`,
      html: renderAttendeeTicketEmail({ recipientName: P.name, meetingName: meeting.meeting_name, location: meeting.location || undefined, ticketCode: ticket, memberNo: P.memberNo, attendanceStatus: 'Registered', qrCodeUrl: qr(`TSRM-PASS:${ticket}`), layout }) },

    { id: 'online-confirmed', group: 'ออนไลน์', label: 'ยืนยันสิทธิ์ออนไลน์', subject: `ยืนยันสิทธิ์เข้าร่วมประชุมออนไลน์ ${meeting.meeting_name} - คุณ ${P.name}`,
      html: renderAttendeeOnlineEmail({ recipientName: P.name, meetingName: meeting.meeting_name, ticketCode: ticket, memberNo: P.memberNo, layout }) },
    { id: 'online-reminder', group: 'ออนไลน์', label: 'แจ้งเตือนก่อนวันงาน', subject: `แจ้งเตือนการประชุมออนไลน์พรุ่งนี้ ${meeting.meeting_name}`,
      html: renderOnlineReminderEmail({ recipientName: P.name, meetingName: meeting.meeting_name, dateLabel: secondDay, timeLabel: meeting.meeting_time || undefined, programNames: [mainName], layout }) },
    { id: 'online-link', group: 'ออนไลน์', label: 'ลิงก์เข้าห้องประชุม', subject: `ลิงก์เข้าห้องประชุมออนไลน์ ${meeting.meeting_name} - คุณ ${P.name}`,
      html: renderOnlineLinkEmail({ recipientName: P.name, meetingName: meeting.meeting_name, dateLabel: secondDay, timeLabel: meeting.meeting_time || undefined, programNames: [mainName], meetingLink: 'https://zoom.us/w/81234567890?tk=ตัวอย่าง', layout }) },

    { id: 'sponsor-otp', group: 'บริษัท', label: 'รหัสยืนยันตัวตนและคูปองบริษัท', subject: 'รหัสผ่านชั่วคราวสำหรับเข้าสู่ระบบลงทะเบียนบริษัท: 905172',
      html: renderSponsorOtpEmail({ companyName: company, contactEmail: 'contact@example.com', otpCode: '905172', couponCode: 'MDC-7Q2K9', remainingQuota: 7, totalQuota: 10, meetingName: meeting.meeting_name, systemType: 'registration', layout }) },
    { id: 'sponsor-slip-received', group: 'บริษัท', label: 'ได้รับสลิปจากบริษัท', subject: `ได้รับสลิปการชำระเงิน ${company} - ${meeting.meeting_name}`,
      html: renderSponsorSlipReceivedEmail({ companyName: company, contactName: coordinator, meetingName: meeting.meeting_name, ticketCode: 'SP-2610-009', amount: Number(main?.nonMemberPrice ?? priceOf(main)), layout }) },
    { id: 'company-group-membership', group: 'บริษัท', label: 'อนุมัติสมาชิกแบบกลุ่ม', subject: `แจ้งผลการอนุมัติสมาชิกแบบกลุ่ม - ${company} (3 ท่าน)`,
      html: renderCompanyGroupMembershipApprovedEmail({ companyName: company, coordinatorName: coordinator, ticketCode: 'MEMGRP-2610-018', amountPaid: fee * 3, isPayLater: false,
        applicants: [{ name: 'นพ.ธนกร ใจดี', email: 'thanakorn@example.com', memberNo: '0431' }, { name: 'พว.สุนิสา แก้วมณี', email: 'sunisa@example.com', memberNo: '0432' }, { name: 'ภญ.วรรณา พรหมมา', email: 'wanna@example.com', memberNo: '0433' }], layout: assocLayout }) },
    { id: 'sponsor-history', group: 'บริษัท', label: 'สรุปประวัติการลงทะเบียน', subject: sponsorHistoryEmailSubject('history', company),
      html: renderSponsorHistoryEmail({ kind: 'history', companyName: company, contactName: coordinator, scopeLabel: `งานประชุม ${meeting.meeting_name}`, bills: historyBills, layout }) },
    { id: 'sponsor-overdue', group: 'บริษัท', label: 'แจ้งยอดค้างชำระ', subject: sponsorHistoryEmailSubject('overdue', company),
      html: renderSponsorHistoryEmail({ kind: 'overdue', companyName: company, contactName: coordinator, scopeLabel: 'บิลค้างชำระทั้งหมด', bills: historyBills.filter((b) => b.isOutstanding), bank, dueDate: new Date(Date.now() + 7 * 86400000).toISOString(), layout }) },

    { id: 'broadcast', group: 'ข่าวสาร', label: 'ข่าวสารถึงผู้เข้าร่วมประชุม', subject: `ข้อมูลการเดินทางและที่จอดรถ ${meeting.meeting_name}`,
      html: renderCustomBroadcastEmail({ subject: 'ข้อมูลการเดินทาง', recipientName: P.name, meetingName: meeting.meeting_name, layout,
        rawHtmlContent: `สมาคมขอแจ้งข้อมูลการเดินทางสำหรับผู้เข้าร่วมงาน ${meeting.meeting_name} ณ ${meeting.location || 'สถานที่จัดงาน'}\n\nจุดลงทะเบียนเปิดตั้งแต่ 07:30 น. ผู้เข้าร่วมงานใช้ที่จอดรถของโรงแรมได้ โดยนำบัตรจอดรถมาประทับตราที่จุดลงทะเบียน\n\nขอแสดงความนับถือ\nสมาคมเวชศาสตร์การเจริญพันธุ์ไทย` }) },
    { id: 'broadcast-members', group: 'ข่าวสาร', label: 'ข่าวสารถึงสมาชิก', subject: 'ประกาศต่ออายุสมาชิกประจำปี 2570',
      html: renderCustomBroadcastEmail({ subject: 'ประกาศต่ออายุสมาชิกประจำปี 2570', recipientName: P.name, layout: assocLayout,
        rawHtmlContent: `สมาคมขอเรียนเชิญสมาชิกต่ออายุสมาชิกประจำปี 2570 ค่าบำรุง ${fee.toLocaleString('th-TH')} บาท ผ่านระบบสมาชิกได้ตั้งแต่วันนี้\n\nขอแสดงความนับถือ\nสมาคมเวชศาสตร์การเจริญพันธุ์ไทย` }) },
  ];

  // หน้าตัวอย่าง (artifact) โหลดรูปจากเว็บภายนอกไม่ได้ จึงใช้โลโก้ไฟล์เดียวกับ public/ แบบ relative
  // และฝัง QR เป็น data URI — อีเมลจริงยังใช้ URL เดิม
  mkdirSync(join(OUT, 'emails'), { recursive: true });
  copyFileSync(join(process.cwd(), 'public', 'tsrm-logoPNG.png'), join(OUT, 'tsrm-logoPNG.png'));
  for (const e of emails) {
    let html = e.html.split(`${base}/tsrm-logoPNG.png`).join('../tsrm-logoPNG.png');
    const qrUrls = [...new Set(html.match(/https:\/\/api\.qrserver\.com\/[^"']+/g) || [])];
    for (const url of qrUrls) {
      const data = decodeURIComponent(new URL(url.replace(/&amp;/g, '&')).searchParams.get('data') || '');
      const dataUri = await QRCode.toDataURL(data, { errorCorrectionLevel: 'M', margin: 2, width: 300, color: { dark: '#0026b3', light: '#ffffff' } });
      html = html.split(url).join(dataUri);
    }
    writeFileSync(join(OUT, 'emails', `${e.id}.html`), html);
  }
  const manifest = emails.map(({ id, group, label, subject, html }) => ({
    id, group, label, subject,
    preheader: (html.match(/<div style="display:none;[^>]*>([^<&]*)/)?.[1] || '').trim(),
  }));
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const viewer = readFileSync(join(OUT, 'viewer.html'), 'utf8');
  writeFileSync(join(OUT, 'index.html'), viewer.replace(/const EMAILS = .*?;\n/, `const EMAILS = ${JSON.stringify(manifest)};\n`).replace('/*MANIFEST*/[]', JSON.stringify(manifest)));
  console.log(`rendered ${emails.length} emails · meeting header:`, layout.event, '· association:', layout.association);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
