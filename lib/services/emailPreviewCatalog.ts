import prisma from '@/lib/prisma';
import { generateQrCodeDataUrl, getEmailLayoutContext, getPublicBaseUrl } from '@/lib/email';
import type { EmailLayoutContext } from '@/lib/emailTemplates/components';
import { accountOtpSubject, renderAccountOtpEmail } from '@/lib/emailTemplates/accountOtpTemplate';
import {
  renderAttendeeSponsoredRegistrationEmail,
  renderCompanyGroupMembershipApprovedEmail,
  renderMeetingApprovedEmail,
  renderMembershipApprovedEmail,
} from '@/lib/emailTemplates/approvalTemplate';
import { renderAttendeeOnlineEmail } from '@/lib/emailTemplates/attendeeOnlineTemplate';
import { renderAttendeeTicketEmail } from '@/lib/emailTemplates/attendeeQrTemplate';
import { billUpdateEmailSubject, renderBillUpdateEmail, type BillUpdateBill, type BillUpdateEmailOptions } from '@/lib/emailTemplates/billUpdateTemplate';
import { renderCustomBroadcastEmail } from '@/lib/emailTemplates/customTemplate';
import { renderEventPassEmail } from '@/lib/emailTemplates/eventPassTemplate';
import { renderMeetingReminderEmail } from '@/lib/emailTemplates/meetingReminderTemplate';
import { renderMemberOtpEmail } from '@/lib/emailTemplates/memberOtpTemplate';
import { renderSlipRejectionEmail } from '@/lib/emailTemplates/rejectionTemplate';
import {
  renderFormatChangeReceivedEmail,
  renderGroupFormatChangedEmail,
  renderPaymentApprovedEmail,
  renderPaymentRejectedEmail,
  renderSponsorSlipReceivedEmail,
} from '@/lib/emailTemplates/requestNoticeTemplate';
import { renderSponsorOtpEmail } from '@/lib/emailTemplates/sponsorOtpTemplate';
import { renderSponsorHistoryEmail, sponsorHistoryEmailSubject, type SponsorHistoryEmailOptions } from '@/lib/emailTemplates/sponsorRegistrationHistoryTemplate';

/**
 * ตัวอย่างอีเมลทุกฉบับของระบบ สำหรับเมนูอีเมลกลาง (แท็บตัวอย่างอีเมล)
 * ใช้ข้อมูลสมมติทั้งหมด ห้ามดึงชื่อ อีเมล หรือบิลจริงมาแสดง; ส่วนหัว/ท้ายอีเมลใช้ค่าจริงจากหน้าตั้งค่า
 * เพิ่มอีเมลฉบับใหม่ในระบบเมื่อไร ให้เพิ่มรายการที่นี่ด้วย
 */

export interface EmailPreviewEntry {
  id: string;
  group: string;
  label: string;
  /** ส่งเมื่อไร ถึงใคร */
  when: string;
}

interface PreviewContext {
  meetingName: string;
  layout: EmailLayoutContext;
  qrUrl: string;
  baseUrl: string;
}

type Built = { subject: string; html: string };
type CatalogItem = EmailPreviewEntry & { build: (ctx: PreviewContext) => Built };

const COMPANY = 'บริษัท ตัวอย่างการแพทย์ จำกัด';
const PERSON = 'นพ.สมมติ ทดสอบระบบ';
const DATE_LABEL = 'วันอังคารที่ 20 ตุลาคม 2569';

const samplePerson = (name: string, memberNo: string, programs: string, netPrice: number, priceLabel: string, discount = 0) => ({
  name,
  memberNo,
  programs,
  netPrice,
  discount,
  priceLabel,
});

const SAMPLE_GROUP_BILL: BillUpdateBill = {
  billNo: 'GRP-DEMO-0002',
  statusLabel: 'ลงทะเบียนสำเร็จ',
  bucket: 'received',
  amount: 9500,
  couponCode: 'DEMO-COUPON',
  persons: [
    samplePerson('พญ.ตัวอย่าง หนึ่ง', '0001', 'Main Conference', 3000, 'ใช้คูปองบริษัท', 1000),
    samplePerson('นพ.ตัวอย่าง สอง', '', 'Main Conference, Workshop 1', 6500, 'ไม่ใช่สมาชิก คิดราคาบุคคลทั่วไป'),
  ],
};

const SAMPLE_GROUP_OTHERS: BillUpdateBill[] = [
  {
    billNo: 'GRP-DEMO-0001',
    statusLabel: 'ลงทะเบียนสำเร็จ',
    bucket: 'received',
    amount: 12000,
    persons: ['ภก.สาธิต สาม', 'พว.สาธิต สี่', 'นพ.สาธิต ห้า', 'พญ.สาธิต หก', 'นพ.สาธิต เจ็ด'].map((n) => samplePerson(n, '', '', 2400, '')),
  },
  {
    billNo: 'GRP-DEMO-0003',
    statusLabel: 'อนุมัติแล้ว รอชำระเงิน',
    bucket: 'outstanding',
    amount: 4000,
    persons: [samplePerson('นพ.สาธิต แปด', '0002', '', 4000, '')],
  },
];

const SAMPLE_INDIVIDUAL_BILL: BillUpdateBill = {
  billNo: 'REG-DEMO-0001',
  statusLabel: 'ลงทะเบียนสำเร็จ',
  bucket: 'received',
  amount: 4000,
  persons: [samplePerson(PERSON, '0003', 'Main Conference, Workshop 2', 4000, 'ราคาสมาชิก')],
};

function bill(ctx: PreviewContext, o: Omit<BillUpdateEmailOptions, 'layout' | 'meetingName'>): Built {
  const options = { ...o, meetingName: ctx.meetingName, layout: ctx.layout };
  return { subject: billUpdateEmailSubject(options), html: renderBillUpdateEmail(options) };
}

const SAMPLE_GROUP_ACTIVITIES = {
  isGroup: true,
  companyName: COMPANY,
  couponCode: 'DEMO-COUPON',
  attendees: [
    { nameTh: 'พญ.ตัวอย่าง หนึ่ง', memberNo: '0001', attendanceType: 'onsite', subtotal: 3000, selectedActivities: [{ name: 'Main Conference' }] },
    { nameTh: 'นพ.ตัวอย่าง สอง', attendanceType: 'onsite', subtotal: 6500, selectedActivities: [{ name: 'Main Conference' }, { name: 'Workshop 1' }] },
  ],
};

const SAMPLE_HISTORY: Omit<SponsorHistoryEmailOptions, 'kind' | 'layout'> = {
  companyName: COMPANY,
  contactName: 'คุณผู้ประสานงาน ตัวอย่าง',
  scopeLabel: 'รวมทุกบิล',
  bills: [
    {
      billNo: 'GRP-DEMO-0003',
      billDate: '2026-10-01',
      billType: 'ลงทะเบียนประชุม',
      billStatusLabel: 'อนุมัติแล้ว รอชำระเงิน',
      billAmount: 4000,
      isOutstanding: true,
      meetingName: '',
      attendees: [
        { seq: 1, name: 'นพ.สาธิต แปด', memberNo: '0002', programs: 'Main Conference', programItems: [{ name: 'Main Conference', price: 4000 }], format: 'ออนไซต์', netPrice: 4000 },
      ],
    },
  ],
};

const CATALOG: CatalogItem[] = [
  // ─── ผลการตรวจบิล (ฉบับเดียว: ผลบิล + บิลรวมปัจจุบัน) ───
  {
    id: 'bill-approved-company',
    group: 'ผลการตรวจบิล',
    label: 'อนุมัติบิลกลุ่มบริษัท',
    when: 'แอดมินอนุมัติบิลลงทะเบียนกลุ่ม ส่งถึงผู้ติดต่อบริษัท พร้อมบิลรวมของบริษัทในงานประชุมนั้น',
    build: (ctx) => bill(ctx, { result: 'approved', recipientName: COMPANY, isCorporate: true, bill: SAMPLE_GROUP_BILL, otherBills: SAMPLE_GROUP_OTHERS }),
  },
  {
    id: 'bill-approved-individual',
    group: 'ผลการตรวจบิล',
    label: 'อนุมัติบิลรายบุคคล',
    when: 'แอดมินอนุมัติบิลลงทะเบียนรายบุคคล ส่งถึงผู้ลงทะเบียน',
    build: (ctx) => bill(ctx, { result: 'approved', recipientName: PERSON, isCorporate: false, bill: SAMPLE_INDIVIDUAL_BILL, otherBills: [] }),
  },
  {
    id: 'bill-add-on-approved',
    group: 'ผลการตรวจบิล',
    label: 'อนุมัติรายการลงทะเบียนเพิ่มเติม',
    when: 'แอดมินอนุมัติรายการลงเพิ่ม ระบบรวมยอดเข้าบิลเดิมแล้วแจ้งผู้ลงทะเบียน',
    build: (ctx) =>
      bill(ctx, {
        result: 'add_on_approved',
        recipientName: PERSON,
        isCorporate: false,
        bill: { ...SAMPLE_INDIVIDUAL_BILL, amount: 6500, persons: [samplePerson(PERSON, '0003', 'Main Conference, Workshop 2, Workshop 3', 6500, 'ราคาสมาชิก')] },
        otherBills: [],
      }),
  },
  {
    id: 'bill-rejected',
    group: 'ผลการตรวจบิล',
    label: 'ไม่อนุมัติบิล',
    when: 'แอดมินไม่อนุมัติบิลลงทะเบียน แจ้งเหตุผลพร้อมปุ่มแก้ไขหรือแนบสลิปใหม่',
    build: (ctx) =>
      bill(ctx, {
        result: 'rejected',
        recipientName: COMPANY,
        isCorporate: true,
        bill: { ...SAMPLE_GROUP_BILL, statusLabel: 'ไม่อนุมัติ', bucket: 'void' },
        otherBills: SAMPLE_GROUP_OTHERS,
        reason: 'ยอดโอนในสลิป 8,500 บาท ไม่ตรงกับยอดบิล 9,500 บาท',
        actionUrl: `${ctx.baseUrl}/resubmit-slip/ตัวอย่าง`,
        actionLabel: 'แนบสลิปการโอนเงินใหม่',
      }),
  },
  {
    id: 'bill-payment-approved',
    group: 'ผลการตรวจบิล',
    label: 'ยืนยันการชำระเงิน (ชำระภายหลัง)',
    when: 'บิลที่อนุมัติสิทธิ์แล้วรอชำระ แอดมินตรวจสลิปผ่าน',
    build: (ctx) =>
      bill(ctx, { result: 'payment_approved', recipientName: COMPANY, isCorporate: true, bill: { ...SAMPLE_GROUP_OTHERS[1], statusLabel: 'ลงทะเบียนสำเร็จ', bucket: 'received' }, otherBills: SAMPLE_GROUP_OTHERS.slice(0, 1) }),
  },
  {
    id: 'bill-payment-rejected',
    group: 'ผลการตรวจบิล',
    label: 'สลิปไม่ผ่าน (ชำระภายหลัง)',
    when: 'บิลที่อนุมัติสิทธิ์แล้วรอชำระ แอดมินตรวจสลิปไม่ผ่าน สิทธิ์ผู้เข้าร่วมคงเดิม',
    build: (ctx) =>
      bill(ctx, {
        result: 'payment_rejected',
        recipientName: COMPANY,
        isCorporate: true,
        bill: SAMPLE_GROUP_OTHERS[1],
        otherBills: SAMPLE_GROUP_OTHERS.slice(0, 1),
        reason: 'สลิปไม่ชัด อ่านยอดเงินไม่ได้',
        actionUrl: `${ctx.baseUrl}/login`,
        actionLabel: 'เข้าสู่ระบบเพื่อแนบสลิปใหม่',
      }),
  },

  // ─── การลงทะเบียน ───
  {
    id: 'registration-approved',
    group: 'การลงทะเบียน',
    label: 'ยืนยันการลงทะเบียนรายบุคคล',
    when: 'ลงทะเบียนที่ยืนยันสิทธิ์ทันที (เช่น ไม่มีค่าใช้จ่าย) และใช้แทนเมื่อสร้างอีเมลผลบิลไม่ได้',
    build: (ctx) => ({
      subject: `ยืนยันการลงทะเบียนเข้าร่วมประชุม ${ctx.meetingName}`,
      html: renderMeetingApprovedEmail({
        recipientName: PERSON,
        meetingName: ctx.meetingName,
        ticketCode: 'REG-DEMO-0001',
        amountPaid: 4000,
        isMember: true,
        memberNo: '0003',
        email: 'demo@example.com',
        attendanceType: 'onsite',
        items: [{ name: 'Main Conference', price: 3000, format: 'onsite' }, { name: 'Workshop 2', price: 1000, format: 'onsite' }],
        layout: ctx.layout,
      }),
    }),
  },
  {
    id: 'registration-approved-group',
    group: 'การลงทะเบียน',
    label: 'ยืนยันการลงทะเบียนแบบกลุ่ม',
    when: 'บริษัทส่งรายชื่อที่ยืนยันสิทธิ์ทันที (เช่น ใช้คูปองฟรี) ส่งถึงผู้ประสานงานบริษัท',
    build: (ctx) => ({
      subject: `ยืนยันการลงทะเบียนเข้าร่วมประชุม ${ctx.meetingName}`,
      html: renderMeetingApprovedEmail({
        recipientName: 'คุณผู้ประสานงาน ตัวอย่าง',
        meetingName: ctx.meetingName,
        ticketCode: 'GRP-DEMO-0002',
        amountPaid: 9500,
        isMember: true,
        sponsorCompanyName: COMPANY,
        selectedActivities: SAMPLE_GROUP_ACTIVITIES,
        layout: ctx.layout,
      }),
    }),
  },
  {
    id: 'attendee-sponsored',
    group: 'การลงทะเบียน',
    label: 'แจ้งผู้เข้าร่วมที่บริษัทลงทะเบียนให้',
    when: 'บิลกลุ่มได้รับการยืนยัน ส่งถึงผู้เข้าร่วมแต่ละท่าน (ไม่แสดงราคา)',
    build: (ctx) => ({
      subject: `ยืนยันการลงทะเบียนเข้าร่วมประชุม ${ctx.meetingName} - ได้รับการสนับสนุนโดย ${COMPANY}`,
      html: renderAttendeeSponsoredRegistrationEmail({
        recipientName: 'พญ.ตัวอย่าง หนึ่ง',
        memberNo: '0001',
        companyName: COMPANY,
        meetingName: ctx.meetingName,
        ticketCode: 'GRP-DEMO-0002',
        items: [{ name: 'Main Conference', format: 'onsite' }],
        format: 'onsite',
        layout: ctx.layout,
      }),
    }),
  },
  {
    id: 'slip-rejection',
    group: 'การลงทะเบียน',
    label: 'แจ้งแนบสลิปใหม่ (แบบเดิม)',
    when: 'ไม่อนุมัติบิลสมัครสมาชิก หรือใช้แทนเมื่อสร้างอีเมลผลบิลไม่ได้',
    build: (ctx) => ({
      subject: `แจ้งผลการตรวจสอบสลิปการโอนเงิน รายการ ${ctx.meetingName} - REG-DEMO-0001`,
      html: renderSlipRejectionEmail({
        recipientName: PERSON,
        meetingName: ctx.meetingName,
        rejectionReason: 'ยอดเงินในสลิปไม่ตรงกับยอดที่ต้องชำระ',
        resubmitUrl: `${ctx.baseUrl}/resubmit-slip/ตัวอย่าง`,
        ticketCode: 'REG-DEMO-0001',
        amount: 4000,
        applicantEmail: 'demo@example.com',
        rejectType: 'slip',
        layout: ctx.layout,
      }),
    }),
  },
  {
    id: 'slip-rejection-info',
    group: 'การลงทะเบียน',
    label: 'แจ้งแก้ไขข้อมูล (แบบเดิม)',
    when: 'ไม่อนุมัติเพราะข้อมูลไม่ถูกต้อง ในบิลที่ไม่ใช่ลงทะเบียนประชุม',
    build: (ctx) => ({
      subject: `แจ้งผลการตรวจสอบข้อมูล รายการ ${ctx.meetingName} - REG-DEMO-0001`,
      html: renderSlipRejectionEmail({
        recipientName: PERSON,
        meetingName: ctx.meetingName,
        rejectionReason: 'ข้อมูลเลขสมาชิกไม่ตรงกับชื่อ',
        resubmitUrl: `${ctx.baseUrl}/resubmit-slip/ตัวอย่าง`,
        ticketCode: 'REG-DEMO-0001',
        rejectType: 'info',
        layout: ctx.layout,
      }),
    }),
  },
  {
    id: 'sponsor-slip-received',
    group: 'การลงทะเบียน',
    label: 'ได้รับสลิปจากบริษัท',
    when: 'บริษัทแนบสลิปในเมนูบริษัท',
    build: (ctx) => ({
      subject: `ได้รับสลิปการชำระเงิน ${COMPANY} - ${ctx.meetingName}`,
      html: renderSponsorSlipReceivedEmail({ companyName: COMPANY, contactName: 'คุณผู้ประสานงาน ตัวอย่าง', meetingName: ctx.meetingName, ticketCode: 'GRP-DEMO-0003', amount: 4000, layout: ctx.layout }),
    }),
  },
  {
    id: 'payment-approved-legacy',
    group: 'การลงทะเบียน',
    label: 'ยืนยันการชำระเงิน (แบบเดิม)',
    when: 'ตรวจสลิปชำระภายหลังผ่าน ในบิลที่ไม่ใช่ลงทะเบียนประชุม',
    build: (ctx) => ({
      subject: `ยืนยันการชำระเงินเรียบร้อย ${PERSON} - ${ctx.meetingName}`,
      html: renderPaymentApprovedEmail({ recipientName: PERSON, isCorporate: false, meetingName: ctx.meetingName, ticketCode: 'MEM-DEMO-0001', amount: 1000, layout: ctx.layout }),
    }),
  },
  {
    id: 'payment-rejected-legacy',
    group: 'การลงทะเบียน',
    label: 'สลิปไม่ผ่าน (แบบเดิม)',
    when: 'ตรวจสลิปชำระภายหลังไม่ผ่าน ในบิลที่ไม่ใช่ลงทะเบียนประชุม',
    build: (ctx) => ({
      subject: `สลิปไม่ผ่านการตรวจสอบ กรุณาแนบสลิปใหม่ ${PERSON} - ${ctx.meetingName}`,
      html: renderPaymentRejectedEmail({ recipientName: PERSON, isCorporate: false, meetingName: ctx.meetingName, ticketCode: 'MEM-DEMO-0001', amount: 1000, reason: 'สลิปไม่ชัด', layout: ctx.layout }),
    }),
  },
  {
    id: 'format-change-received',
    group: 'การลงทะเบียน',
    label: 'ได้รับคำขอเปลี่ยนรูปแบบ',
    when: 'ผู้เข้าร่วมส่งคำขอเปลี่ยนรูปแบบการเข้าร่วม',
    build: (ctx) => ({
      subject: `ได้รับคำขอเปลี่ยนรูปแบบการเข้าร่วม ${ctx.meetingName}`,
      html: renderFormatChangeReceivedEmail({ recipientName: PERSON, meetingName: ctx.meetingName, ticketCode: 'REG-DEMO-0001', originalFormat: 'onsite', targetFormat: 'online', fee: 500, layout: ctx.layout }),
    }),
  },
  {
    id: 'group-format-changed',
    group: 'การลงทะเบียน',
    label: 'แจ้งบริษัทเมื่อผู้เข้าร่วมเปลี่ยนรูปแบบ',
    when: 'คำขอเปลี่ยนรูปแบบของผู้เข้าร่วมในบิลกลุ่มได้รับการอนุมัติ',
    build: (ctx) => ({
      subject: `ผู้เข้าร่วมเปลี่ยนรูปแบบการเข้าร่วม พญ.ตัวอย่าง หนึ่ง - ${ctx.meetingName}`,
      html: renderGroupFormatChangedEmail({ companyName: COMPANY, attendeeName: 'พญ.ตัวอย่าง หนึ่ง', memberNo: '0001', meetingName: ctx.meetingName, ticketCode: 'GRP-DEMO-0002', originalFormat: 'onsite', targetFormat: 'online', layout: ctx.layout }),
    }),
  },

  // ─── บริษัท ───
  {
    id: 'sponsor-history',
    group: 'บริษัท',
    label: 'สรุปประวัติการลงทะเบียน',
    when: 'แอดมินกดส่งจากแท็บประวัติบริษัท',
    build: (ctx) => ({
      subject: sponsorHistoryEmailSubject('history', COMPANY),
      html: renderSponsorHistoryEmail({ ...SAMPLE_HISTORY, kind: 'history', bills: SAMPLE_HISTORY.bills.map((b) => ({ ...b, meetingName: ctx.meetingName })), layout: ctx.layout }),
    }),
  },
  {
    id: 'sponsor-overdue',
    group: 'บริษัท',
    label: 'แจ้งเตือนยอดค้างชำระ',
    when: 'แอดมินกดส่งแจ้งค้างชำระจากแท็บประวัติบริษัท',
    build: (ctx) => ({
      subject: sponsorHistoryEmailSubject('overdue', COMPANY),
      html: renderSponsorHistoryEmail({
        ...SAMPLE_HISTORY,
        kind: 'overdue',
        bills: SAMPLE_HISTORY.bills.map((b) => ({ ...b, meetingName: ctx.meetingName })),
        dueDate: '2026-11-15',
        bank: { name: 'ธนาคารตัวอย่าง', accountNo: '000-0-00000-0', accountName: 'บัญชีตัวอย่าง' },
        layout: ctx.layout,
      }),
    }),
  },

  // ─── สมาชิก ───
  {
    id: 'membership-approved',
    group: 'สมาชิก',
    label: 'อนุมัติสมาชิกใหม่',
    when: 'แอดมินอนุมัติใบสมัครสมาชิกรายบุคคล',
    build: (ctx) => ({
      subject: 'ยินดีต้อนรับสมาชิกใหม่ - รหัสสมาชิกของคุณคือ 0003',
      html: renderMembershipApprovedEmail({ recipientName: PERSON, memberNo: '0003', amountPaid: 1000, qrCodeUrl: ctx.qrUrl, loginUrl: `${ctx.baseUrl}/login`, appliedAt: new Date(), layout: ctx.layout }),
    }),
  },
  {
    id: 'company-group-membership-approved',
    group: 'สมาชิก',
    label: 'อนุมัติสมาชิกแบบกลุ่มบริษัท',
    when: 'แอดมินอนุมัติบิลสมัครสมาชิกในนามบริษัท ส่งถึงผู้ประสานงาน',
    build: (ctx) => ({
      subject: `แจ้งผลการอนุมัติสมาชิกแบบกลุ่ม - ${COMPANY} (2 ท่าน)`,
      html: renderCompanyGroupMembershipApprovedEmail({
        companyName: COMPANY,
        coordinatorName: 'คุณผู้ประสานงาน ตัวอย่าง',
        ticketCode: 'GMEM-DEMO-0001',
        amountPaid: 2000,
        isPayLater: false,
        applicants: [
          { name: 'พญ.ตัวอย่าง หนึ่ง', email: 'demo1@example.com', memberNo: '0001' },
          { name: 'นพ.ตัวอย่าง สอง', email: 'demo2@example.com', memberNo: '0002' },
        ],
        layout: ctx.layout,
      }),
    }),
  },

  // ─── บัตรเข้างานและการประชุม ───
  {
    id: 'event-pass',
    group: 'บัตรเข้างาน',
    label: 'บัตรเข้างานรายหลักสูตร',
    when: 'แอดมินส่งบัตรเข้างานจากแท็บส่ง QR Code',
    build: (ctx) => ({
      subject: `บัตรเข้างาน Main Conference 20 ต.ค. 2569 | ${ctx.meetingName}`,
      html: renderEventPassEmail({
        recipientName: PERSON,
        meetingName: ctx.meetingName,
        programName: 'Main Conference',
        dateLabel: DATE_LABEL,
        timeLabel: '08:30 - 16:30',
        passCode: 'DEMO01',
        qrCodeUrl: ctx.qrUrl,
        allPasses: [
          { dateLabel: DATE_LABEL, programName: 'Main Conference', current: true },
          { dateLabel: 'วันพุธที่ 21 ตุลาคม 2569', programName: 'Workshop 2', current: false },
        ],
        layout: ctx.layout,
      }),
    }),
  },
  {
    id: 'attendee-ticket',
    group: 'บัตรเข้างาน',
    label: 'บัตรเข้างานแบบรวม (บริษัทลงทะเบียน)',
    when: 'บริษัทส่งรายชื่อที่ยืนยันสิทธิ์ทันที ส่งบัตรถึงผู้เข้าร่วม',
    build: (ctx) => ({
      subject: `บัตรเข้างาน ${ctx.meetingName} - คุณ ${PERSON}`,
      html: renderAttendeeTicketEmail({ recipientName: PERSON, meetingName: ctx.meetingName, ticketCode: 'TCK-DEMO-0001', memberNo: '0003', qrCodeUrl: ctx.qrUrl, layout: ctx.layout }),
    }),
  },
  {
    id: 'attendee-online',
    group: 'บัตรเข้างาน',
    label: 'ยืนยันสิทธิ์เข้าร่วมออนไลน์',
    when: 'ส่งลิงก์ห้องประชุมออนไลน์ให้ผู้เข้าร่วม',
    build: (ctx) => ({
      subject: `ยืนยันสิทธิ์เข้าร่วมประชุมออนไลน์ ${ctx.meetingName} - คุณ ${PERSON}`,
      html: renderAttendeeOnlineEmail({ recipientName: PERSON, meetingName: ctx.meetingName, ticketCode: 'REG-DEMO-0001', zoomUrl: 'https://example.com/meeting', passcode: '000000', layout: ctx.layout }),
    }),
  },
  {
    id: 'meeting-reminder',
    group: 'บัตรเข้างาน',
    label: 'เตือนการประชุมวันพรุ่งนี้',
    when: 'ส่งก่อนวันงานหนึ่งวัน',
    build: (ctx) => ({
      subject: `ขอเชิญเข้าร่วมการประชุมวันพรุ่งนี้ ${ctx.meetingName}`,
      html: renderMeetingReminderEmail({
        recipientName: PERSON,
        meetingName: ctx.meetingName,
        dateLabel: '20 – 22 ตุลาคม 2569',
        programs: [{ name: 'Main Conference', date: DATE_LABEL, format: 'onsite' }],
        layout: ctx.layout,
      }),
    }),
  },

  // ─── รหัสผ่านชั่วคราว ───
  {
    id: 'account-otp',
    group: 'รหัสผ่านชั่วคราว',
    label: 'รหัสผ่านชั่วคราวหน้าบัญชี',
    when: 'เข้า /account ครั้งแรก ลืมรหัสผ่าน หรือเปลี่ยนอีเมล',
    build: (ctx) => ({
      subject: accountOtpSubject('setup', '123456'),
      html: renderAccountOtpEmail({ otpCode: '123456', purpose: 'setup', recipientName: PERSON, memberNo: '0003', layout: ctx.layout }),
    }),
  },
  {
    id: 'sponsor-otp',
    group: 'รหัสผ่านชั่วคราว',
    label: 'รหัสผ่านชั่วคราวลงทะเบียนบริษัท',
    when: 'ตัวแทนบริษัทขอรหัสเข้าหน้าลงทะเบียนกลุ่ม',
    build: (ctx) => ({
      subject: 'รหัสผ่านชั่วคราวสำหรับเข้าสู่ระบบลงทะเบียนบริษัท: 123456',
      html: renderSponsorOtpEmail({ companyName: COMPANY, contactEmail: 'company@example.com', otpCode: '123456', meetingName: ctx.meetingName, systemType: 'registration', layout: ctx.layout }),
    }),
  },
  {
    id: 'member-otp',
    group: 'รหัสผ่านชั่วคราว',
    label: 'รหัสผ่านชั่วคราวแก้ไขข้อมูลสมาชิก',
    when: 'สมาชิกขอรหัสเพื่อตรวจและแก้ไขข้อมูล',
    build: (ctx) => ({
      subject: 'รหัสผ่านชั่วคราวสำหรับตรวจสอบและแก้ไขข้อมูลสมาชิก: 123456',
      html: renderMemberOtpEmail({ otpCode: '123456', recipientName: PERSON, memberNo: '0003', layout: ctx.layout }),
    }),
  },

  // ─── อื่น ๆ ───
  {
    id: 'custom-broadcast',
    group: 'อื่น ๆ',
    label: 'อีเมลแบบกำหนดเอง',
    when: 'แอดมินร่างและส่งจากแท็บร่างอีเมลแบบกำหนดเอง',
    build: (ctx) => ({
      subject: 'ตัวอย่างหัวข้ออีเมลที่ร่าง',
      html: renderCustomBroadcastEmail({ subject: 'ตัวอย่างหัวข้ออีเมลที่ร่าง', recipientName: PERSON, rawHtmlContent: '<p>เนื้อหาที่แอดมินพิมพ์จะแสดงตรงนี้</p>', layout: ctx.layout }),
    }),
  },
];

export function listEmailPreviews(): EmailPreviewEntry[] {
  return CATALOG.map(({ id, group, label, when }) => ({ id, group, label, when }));
}

export async function renderEmailPreview(id: string): Promise<(Built & EmailPreviewEntry) | null> {
  const item = CATALOG.find((x) => x.id === id);
  if (!item) return null;
  // ชื่องานประชุมล่าสุดใช้ประกอบส่วนหัวให้เหมือนอีเมลจริง (ไม่ใช่ข้อมูลส่วนบุคคล)
  const meeting = await prisma.meetings.findFirst({ orderBy: { meeting_date: 'desc' }, select: { meeting_id: true, meeting_name: true } });
  const meetingName = meeting?.meeting_name || 'งานประชุมวิชาการ TSRM';
  const ctx: PreviewContext = {
    meetingName,
    layout: await getEmailLayoutContext({ id: meeting?.meeting_id, name: meetingName }),
    qrUrl: await generateQrCodeDataUrl('DEMO01'),
    baseUrl: getPublicBaseUrl(),
  };
  const { build, ...entry } = item;
  return { ...entry, ...build(ctx) };
}
