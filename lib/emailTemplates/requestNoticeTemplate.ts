import { renderBaseEmailLayout } from './baseLayout';
import { C, card, esc, greet, intro, kv, money, notice, type EmailLayoutContext, type KvRow, type Tone } from './components';

// อีเมลแจ้งสถานะคำขอ: "ได้รับเรื่องแล้ว รอตรวจสอบ" ส่งกลับไปยังช่องทางที่ส่งคำขอมา
// และแจ้งบริษัทเมื่อคำขอของผู้เข้าร่วมในรายการกลุ่มได้รับการอนุมัติ

interface RequestNoticeEmailOptions {
  recipientName: string;
  /** ใส่ "คุณ" หน้าชื่อหรือไม่ (ชื่อบริษัท/ผู้ประสานงานไม่ต้องใส่) */
  withKhun?: boolean;
  tone?: Tone;
  chip: string;
  title: string;
  lead: string;
  cardLabel: string;
  /** ค่าในแต่ละแถวต้อง escape มาแล้ว */
  rows: KvRow[];
  noteTitle?: string;
  noteHtml?: string;
  noteTone?: Tone;
  preheader: string;
  meetingName?: string;
  layout?: EmailLayoutContext;
}

function renderRequestNoticeEmail(o: RequestNoticeEmailOptions): string {
  const content = `
    ${intro({ tone: o.tone || 'info', chip: o.chip, title: o.title, lead: o.lead })}
    ${greet(o.recipientName, o.withKhun !== false)}
    ${card(o.cardLabel, kv(o.rows))}
    ${o.noteHtml ? notice(o.noteTone || (o.tone === 'success' ? 'success' : 'info'), o.noteTitle || 'ขั้นตอนถัดไป', o.noteHtml) : ''}
  `;

  return renderBaseEmailLayout({
    title: o.title.replace(/\|/g, ''),
    preheader: o.preheader,
    contentHtml: content,
    layout: o.layout,
    eventName: o.meetingName,
  });
}

const formatLabel = (f?: string | null) => (f === 'online' ? 'ออนไลน์' : 'ออนไซต์');
const COMPANY_MENU = 'กดปุ่ม <strong>อัปเดตข้อมูลสมาชิก</strong> ด้านบนของหน้าลงทะเบียน ซึ่งเป็นปุ่มเดียวกันทั้งสมาชิกและบริษัท แล้วกรอกอีเมลบริษัท ระบบจะส่งรหัสเข้าสู่ระบบไปที่อีเมลทุกครั้ง';

export interface FormatChangeReceivedEmailOptions {
  recipientName: string;
  meetingName: string;
  ticketCode?: string | null;
  originalFormat: string;
  targetFormat: string;
  fee: number;
  layout?: EmailLayoutContext;
}

/** ผู้เข้าร่วมส่งคำขอเปลี่ยนรูปแบบการเข้าร่วม (พร้อมสลิปค่าธรรมเนียม) */
export function renderFormatChangeReceivedEmail(o: FormatChangeReceivedEmailOptions): string {
  return renderRequestNoticeEmail({
    recipientName: o.recipientName,
    chip: 'ได้รับคำขอแล้ว',
    title: 'ได้รับคำขอเปลี่ยน|รูปแบบการเข้าร่วม',
    lead: 'สมาคมได้รับคำขอและสลิปค่าธรรมเนียมของท่านแล้ว เจ้าหน้าที่จะตรวจสอบและแจ้งผลทางอีเมลนี้',
    cardLabel: 'รายละเอียดคำขอ',
    rows: [
      o.ticketCode ? ['รหัสการลงทะเบียน', esc(o.ticketCode), { mono: true, color: C.brand }] : null,
      ['รูปแบบเดิม', formatLabel(o.originalFormat)],
      ['รูปแบบที่ขอเปลี่ยน', `<strong>${formatLabel(o.targetFormat)}</strong>`],
      ['ค่าธรรมเนียม', money(o.fee)],
      ['สถานะ', 'รอเจ้าหน้าที่ตรวจสอบ'],
    ],
    noteTitle: 'ระหว่างรอตรวจสอบ',
    noteHtml: `สิทธิ์ของท่านยังเป็นรูปแบบ<strong>${formatLabel(o.originalFormat)}</strong>จนกว่าเจ้าหน้าที่จะอนุมัติ เมื่ออนุมัติแล้วท่านจะได้รับอีเมลยืนยัน และได้รับบัตรเข้างานหรือลิงก์ห้องประชุมตามรูปแบบใหม่`,
    preheader: `คำขอเปลี่ยนเป็นรูปแบบ${formatLabel(o.targetFormat)} รอเจ้าหน้าที่ตรวจสอบ`,
    meetingName: o.meetingName,
    layout: o.layout,
  });
}

export interface SponsorSlipReceivedEmailOptions {
  companyName: string;
  contactName?: string | null;
  meetingName: string;
  ticketCode?: string | null;
  amount?: number | null;
  layout?: EmailLayoutContext;
}

/** บริษัทแนบสลิปชำระค่าลงทะเบียนในเมนูบริษัท */
export function renderSponsorSlipReceivedEmail(o: SponsorSlipReceivedEmailOptions): string {
  return renderRequestNoticeEmail({
    recipientName: o.contactName || `ผู้ประสานงาน ${o.companyName}`,
    withKhun: false,
    chip: 'ได้รับสลิปแล้ว',
    title: 'ได้รับหลักฐาน|การชำระเงินแล้ว',
    lead: `สมาคมได้รับสลิปการชำระเงินของ <strong style="color:${C.ink};">${esc(o.companyName)}</strong> แล้ว เจ้าหน้าที่จะตรวจสอบและแจ้งผลทางอีเมลนี้`,
    cardLabel: 'รายการที่แนบสลิป',
    rows: [
      ['บริษัท', esc(o.companyName)],
      o.ticketCode ? ['รหัสอ้างอิง', esc(o.ticketCode), { mono: true, color: C.brand }] : null,
      ['งานประชุม', esc(o.meetingName)],
      o.amount ? ['ยอดเงิน', money(o.amount)] : null,
      ['สถานะ', 'รอเจ้าหน้าที่ตรวจสอบ'],
    ],
    noteHtml: `ติดตามสถานะได้โดย${COMPANY_MENU} หากสลิปไม่ถูกต้อง เจ้าหน้าที่จะแจ้งกลับพร้อมลิงก์แนบสลิปใหม่`,
    preheader: 'ได้รับสลิปแล้ว รอเจ้าหน้าที่ตรวจสอบ',
    meetingName: o.meetingName,
    layout: o.layout,
  });
}

export interface PaymentResultEmailOptions {
  /** ชื่อบริษัท (รายการกลุ่ม) หรือชื่อผู้ลงทะเบียน (รายบุคคล) */
  recipientName: string;
  isCorporate: boolean;
  meetingName: string;
  ticketCode?: string | null;
  amount?: number | null;
  /** เหตุผลที่ไม่อนุมัติ (เฉพาะอีเมลไม่อนุมัติ) */
  reason?: string;
  layout?: EmailLayoutContext;
}

/** แจ้งผลตรวจสลิปของรายการชำระภายหลังที่อนุมัติสิทธิ์แล้ว: ยอดถูกต้อง ชำระเงินเรียบร้อย */
export function renderPaymentApprovedEmail(o: PaymentResultEmailOptions): string {
  return renderRequestNoticeEmail({
    recipientName: o.isCorporate ? `ผู้ประสานงาน ${o.recipientName}` : o.recipientName,
    withKhun: !o.isCorporate,
    tone: 'success',
    chip: 'ชำระเงินเรียบร้อย',
    title: 'ยืนยันการ|ชำระเงินเรียบร้อย',
    lead: 'เจ้าหน้าที่ตรวจสอบสลิปแล้ว ยอดเงินถูกต้อง รายการนี้ชำระเงินเรียบร้อยแล้ว',
    cardLabel: 'รายการที่ชำระ',
    rows: [
      o.isCorporate ? ['บริษัท', esc(o.recipientName)] : null,
      o.ticketCode ? ['รหัสอ้างอิง', esc(o.ticketCode), { mono: true, color: C.brand }] : null,
      ['งานประชุม', esc(o.meetingName)],
      o.amount ? ['ยอดเงิน', money(o.amount)] : null,
      ['สถานะ', '<strong>ชำระเงินเรียบร้อย</strong>'],
    ],
    noteTitle: 'ข้อมูลเพิ่มเติม',
    noteHtml: o.isCorporate
      ? `สิทธิ์ของผู้เข้าร่วมทุกท่านยังเป็นไปตามเดิม ไม่ต้องดำเนินการเพิ่มเติม ดูรายการและใบเสร็จได้โดย${COMPANY_MENU}`
      : 'สิทธิ์การเข้าร่วมของท่านยังเป็นไปตามเดิม ไม่ต้องดำเนินการเพิ่มเติม',
    preheader: 'ตรวจสอบสลิปแล้ว ชำระเงินเรียบร้อย',
    meetingName: o.meetingName,
    layout: o.layout,
  });
}

/** แจ้งผลตรวจสลิปของรายการชำระภายหลังที่อนุมัติสิทธิ์แล้ว: ไม่อนุมัติ ให้แนบสลิปใหม่ (สิทธิ์คงเดิม) */
export function renderPaymentRejectedEmail(o: PaymentResultEmailOptions): string {
  return renderRequestNoticeEmail({
    recipientName: o.isCorporate ? `ผู้ประสานงาน ${o.recipientName}` : o.recipientName,
    withKhun: !o.isCorporate,
    tone: 'warn',
    chip: 'สลิปไม่ผ่านการตรวจสอบ',
    title: 'กรุณาแนบสลิป|การชำระเงินใหม่',
    lead: 'เจ้าหน้าที่ตรวจสอบสลิปที่แนบมาแล้ว แต่ยังอนุมัติการชำระเงินไม่ได้ รายการนี้กลับเป็นสถานะรอชำระเงิน',
    cardLabel: 'รายการที่ต้องแนบสลิปใหม่',
    rows: [
      o.isCorporate ? ['บริษัท', esc(o.recipientName)] : null,
      o.ticketCode ? ['รหัสอ้างอิง', esc(o.ticketCode), { mono: true, color: C.brand }] : null,
      ['งานประชุม', esc(o.meetingName)],
      o.amount ? ['ยอดเงินที่ต้องชำระ', money(o.amount)] : null,
      ['เหตุผล', esc(o.reason || 'ยอดเงินในสลิปไม่ตรงกับยอดที่ต้องชำระ')],
      ['สถานะ', 'รอชำระเงิน'],
    ],
    noteTitle: 'ขั้นตอนถัดไป',
    noteTone: 'warn',
    noteHtml: o.isCorporate
      ? `สิทธิ์ของผู้เข้าร่วมยังคงอยู่ กรุณาแนบสลิปใหม่ที่ยอดเงินถูกต้องโดย${COMPANY_MENU}`
      : 'สิทธิ์การเข้าร่วมของท่านยังคงอยู่ กรุณาส่งสลิปใหม่ที่ยอดเงินถูกต้องให้เจ้าหน้าที่',
    preheader: 'สลิปไม่ผ่านการตรวจสอบ กรุณาแนบสลิปใหม่',
    meetingName: o.meetingName,
    layout: o.layout,
  });
}

export interface GroupFormatChangedEmailOptions {
  companyName: string;
  attendeeName: string;
  memberNo?: string | null;
  meetingName: string;
  ticketCode?: string | null;
  originalFormat: string;
  targetFormat: string;
  layout?: EmailLayoutContext;
}

/** แจ้งบริษัทเมื่อผู้เข้าร่วมในรายการกลุ่มเปลี่ยนรูปแบบการเข้าร่วมสำเร็จ */
export function renderGroupFormatChangedEmail(o: GroupFormatChangedEmailOptions): string {
  return renderRequestNoticeEmail({
    recipientName: `ผู้ประสานงาน ${o.companyName}`,
    withKhun: false,
    tone: 'success',
    chip: 'เปลี่ยนรูปแบบแล้ว',
    title: 'ผู้เข้าร่วมของบริษัท|เปลี่ยนรูปแบบการเข้าร่วม',
    lead: `ผู้เข้าร่วมที่ <strong style="color:${C.ink};">${esc(o.companyName)}</strong> ลงทะเบียนให้ ได้ขอเปลี่ยนรูปแบบการเข้าร่วมและชำระค่าธรรมเนียมเอง เจ้าหน้าที่อนุมัติแล้ว`,
    cardLabel: 'รายละเอียด',
    rows: [
      ['ผู้เข้าร่วม', esc(o.attendeeName)],
      o.memberNo ? ['เลขสมาชิก', esc(o.memberNo)] : null,
      o.ticketCode ? ['รายการกลุ่ม', esc(o.ticketCode), { mono: true, color: C.brand }] : null,
      ['รูปแบบเดิม', formatLabel(o.originalFormat)],
      ['รูปแบบใหม่', `<strong>${formatLabel(o.targetFormat)}</strong>`],
    ],
    noteTitle: 'ข้อมูลเพิ่มเติม',
    noteHtml: `ผู้เข้าร่วมชำระค่าธรรมเนียมเปลี่ยนรูปแบบเอง ดูรายชื่อพร้อมรูปแบบล่าสุดได้โดย${COMPANY_MENU}`,
    preheader: `${o.attendeeName} เปลี่ยนเป็นรูปแบบ${formatLabel(o.targetFormat)}แล้ว`,
    meetingName: o.meetingName,
    layout: o.layout,
  });
}
