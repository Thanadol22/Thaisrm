import { renderBaseEmailLayout } from './baseLayout';
import { C, MONO, TONE, button, chip, greet, intro, notice, type EmailLayoutContext } from './components';

export type SponsorHistoryEmailKind = 'history' | 'overdue';

export interface SponsorHistoryEmailAttendee {
  seq: number;
  name: string;
  memberNo: string;
  programs: string;
  /** หลักสูตรรายตัวพร้อมราคาเต็ม (ไม่มีราคาเมื่อแยกราคาไม่ได้) */
  programItems?: { name: string; price?: number }[];
  format: string;
  /** ส่วนลดคูปองบริษัทของผู้เข้าร่วมคนนี้ */
  discount?: number;
  /** ยอดก่อนหักส่วนลด */
  originalPrice?: number;
  netPrice: number;
  /** เหตุผลของราคา เช่น สมาชิกสถานะไม่ปกติ คิดราคาบุคคลทั่วไป */
  pricingNote?: string | null;
}

export interface SponsorHistoryEmailBill {
  billNo: string;
  billDate: string | Date;
  billType: string;
  billStatusLabel: string;
  billAmount: number;
  couponCode?: string | null;
  isOutstanding: boolean;
  meetingName: string;
  attendees: SponsorHistoryEmailAttendee[];
}

export interface SponsorHistoryEmailOptions {
  kind: SponsorHistoryEmailKind;
  companyName: string;
  contactName?: string | null;
  /** คำอธิบายขอบเขตข้อมูล เช่น ทุกบิล, บิลเลขที่ ..., งานประชุม ... */
  scopeLabel: string;
  bills: SponsorHistoryEmailBill[];
  extraNote?: string;
  /** วันครบกำหนดชำระ (แสดงเฉพาะอีเมลแจ้งค้างชำระ) */
  dueDate?: string | null;
  bank?: { name: string; accountNo: string; accountName: string } | null;
  layout?: EmailLayoutContext;
}

const esc = (v: unknown) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const money = (n: number) => `${(Number(n) || 0).toLocaleString('th-TH')} บาท`;

const thaiDate = (d: string | Date) =>
  new Date(d).toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' });

export function sponsorHistoryEmailSubject(kind: SponsorHistoryEmailKind, companyName: string): string {
  return kind === 'overdue'
    ? `แจ้งเตือนยอดค้างชำระค่าลงทะเบียน ${companyName}`
    : `สรุปประวัติการลงทะเบียน ${companyName}`;
}

/** แจกแจงหลักสูตร ราคาเต็ม ส่วนลด และยอดสุทธิ ให้บริษัทเห็นที่มาของยอดแต่ละคน */
function renderPriceBreakdown(a: SponsorHistoryEmailAttendee): string {
  const items = a.programItems?.length ? a.programItems : a.programs ? [{ name: a.programs }] : [];
  const discount = Number(a.discount) || 0;
  const original = Number(a.originalPrice) || a.netPrice + discount;
  const hasItemPrices = items.length > 0 && items.every((x) => typeof x.price === 'number');
  if (items.length === 0 && discount <= 0) return '';

  const line = (label: string, value: string, color: string = C.body, bold = false) => `
      <tr>
        <td style="padding:2px 0;font-size:13px;line-height:1.5;color:${color};${bold ? 'font-weight:700;' : ''}">${label}</td>
        <td style="padding:2px 0 2px 12px;font-size:13px;line-height:1.5;color:${color};text-align:right;white-space:nowrap;${bold ? 'font-weight:700;' : ''}">${value}</td>
      </tr>`;

  const itemLines = items.map((x) => line(esc(x.name), hasItemPrices ? money(x.price!) : '')).join('');
  const discountLines =
    discount > 0
      ? `${hasItemPrices && items.length > 1 ? '' : line('ราคาเต็ม', money(original), C.muted)}${line('ส่วนลดคูปองบริษัท', `−${money(discount)}`, TONE.success.fg, true)}`
      : '';
  const showNet = discount > 0 || (hasItemPrices && items.length > 1);
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;background-color:#f8fafc;border-radius:10px;">
      <tr><td style="padding:8px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          ${itemLines}
          ${discountLines}
          ${showNet ? `<tr><td colspan="2" style="border-top:1px dashed #cbd5e1;font-size:0;line-height:0;padding-top:4px;">&nbsp;</td></tr>${line('ยอดสุทธิ', money(a.netPrice), C.ink, true)}` : ''}
        </table>
      </td></tr>
    </table>`;
}

function renderBill(bill: SponsorHistoryEmailBill): string {
  const billDiscount = bill.attendees.reduce((sum, a) => sum + (Number(a.discount) || 0), 0);
  const people = bill.attendees
    .map((a, i) => {
      const discount = Number(a.discount) || 0;
      const border = i < bill.attendees.length - 1 ? `border-bottom:1px solid ${C.lineSoft};` : '';
      const meta = [a.memberNo ? `เลขสมาชิก ${esc(a.memberNo)}` : '', a.format ? esc(a.format) : ''].filter(Boolean).join(' · ');
      return `<tr><td style="padding:12px 16px;${border}">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td valign="top">
            <div style="font-size:15px;font-weight:700;color:${C.ink};"><span style="color:${C.faint};font-weight:600;">${a.seq}.</span> ${esc(a.name)}</div>
            ${meta ? `<div style="font-size:13px;line-height:1.6;color:${C.muted};">${meta}</div>` : ''}
            ${a.pricingNote ? `<div style="font-size:13px;line-height:1.6;color:${TONE.warn.fg};">${esc(a.pricingNote)}</div>` : ''}
          </td>
          <td valign="top" align="right" style="white-space:nowrap;padding-left:10px;">
            ${discount > 0 ? `<div style="font-size:12.5px;color:${C.faint};text-decoration:line-through;">${money(Number(a.originalPrice) || a.netPrice + discount)}</div>` : ''}
            <div style="font-size:15px;font-weight:700;color:${C.ink};">${money(a.netPrice)}</div>
          </td>
        </tr></table>
        ${renderPriceBreakdown(a)}
      </td></tr>`;
    })
    .join('');

  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0 0 0;border:1px solid ${C.line};border-radius:14px;border-collapse:separate;">
    <tr><td style="padding:14px 16px;border-bottom:1px solid ${C.line};">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font-size:15px;font-weight:700;color:${C.ink};">บิล <span style="font-family:${MONO};white-space:nowrap;">${esc(bill.billNo)}</span></td>
        <td align="right" style="padding-left:8px;">${chip(esc(bill.billStatusLabel), bill.isOutstanding ? 'warn' : 'success')}</td>
      </tr></table>
      <div style="font-size:13px;line-height:1.6;color:${C.muted};padding-top:4px;">${esc(bill.meetingName)} · ${esc(bill.billType)} · ${thaiDate(bill.billDate)}</div>
      ${bill.couponCode ? `<div style="font-size:13px;font-weight:600;color:${TONE.success.fg};padding-top:2px;">ใช้คูปองบริษัท ${esc(bill.couponCode)}${billDiscount > 0 ? ` ส่วนลดรวม ${money(billDiscount)}` : ''}</div>` : ''}
    </td></tr>
    ${people}
    ${billDiscount > 0 ? `<tr><td style="padding:10px 16px 0 16px;border-top:1px solid ${C.line};">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr><td style="font-size:13px;color:${C.muted};">ราคาเต็มรวม</td><td align="right" style="font-size:13px;color:${C.muted};white-space:nowrap;">${money(bill.billAmount + billDiscount)}</td></tr>
        <tr><td style="font-size:13px;font-weight:700;color:${TONE.success.fg};padding-bottom:10px;">หักส่วนลดคูปองบริษัท</td><td align="right" style="font-size:13px;font-weight:700;color:${TONE.success.fg};white-space:nowrap;padding-bottom:10px;">−${money(billDiscount)}</td></tr>
      </table>
    </td></tr>` : ''}
    <tr><td bgcolor="${C.brandSoft}" style="background-color:${C.brandSoft};padding:12px 16px;border-radius:0 0 14px 14px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font-size:14px;font-weight:600;color:${C.body};">ยอดบิล ${bill.attendees.length} ท่าน</td>
        <td align="right" style="font-size:17px;font-weight:700;color:${C.brand};white-space:nowrap;">${money(bill.billAmount)}</td>
      </tr></table>
    </td></tr>
  </table>`;
}

export function renderSponsorHistoryEmail(options: SponsorHistoryEmailOptions): string {
  const { kind, companyName, contactName, scopeLabel, bills, extraNote, dueDate, bank } = options;
  const isOverdue = kind === 'overdue';
  const subject = sponsorHistoryEmailSubject(kind, companyName);

  const totalPeople = bills.reduce((sum, b) => sum + b.attendees.length, 0);
  const totalAmount = bills.reduce((sum, b) => sum + b.billAmount, 0);
  const outstandingAmount = bills.filter((b) => b.isOutstanding).reduce((sum, b) => sum + b.billAmount, 0);
  const company = `<strong style="color:${C.ink};">${esc(companyName)}</strong>`;

  const stat = (label: string, value: string, color: string = C.ink) => `
    <td width="33%" style="padding:12px 6px;text-align:center;vertical-align:top;">
      <div style="font-size:12.5px;color:${C.muted};">${label}</div>
      <div style="font-size:17px;font-weight:700;color:${color};padding-top:2px;white-space:nowrap;">${value}</div>
    </td>`;

  const loginUrl = `${(options.layout?.assetBaseUrl || '').replace(/\/$/, '')}/account`;
  const howToPay = 'กดปุ่ม <strong>อัปเดตข้อมูลสมาชิก</strong> ด้านบนของหน้าลงทะเบียน ซึ่งเป็นปุ่มเดียวกันทั้งสมาชิกและบริษัท แล้วกรอกอีเมลบริษัท ระบบจะส่งรหัสเข้าสู่ระบบไปที่อีเมลทุกครั้ง จากนั้นแนบสลิปในรายการที่รอชำระ';

  const content = `
    ${isOverdue
      ? intro({ tone: 'warn', chip: 'ยอดค้างชำระ', title: 'แจ้งเตือนยอดค้างชำระ|ค่าลงทะเบียน', lead: `สมาคมยังไม่ได้รับหลักฐานการชำระเงินของ ${company} ตามรายการด้านล่าง` })
      : intro({ tone: 'info', chip: 'สรุปประวัติ', title: 'สรุปประวัติ|การลงทะเบียน', lead: `สมาคมขอส่งสรุปการลงทะเบียนของ ${company} ตามรายละเอียดด้านล่าง` })}
    ${greet(contactName || `ผู้ประสานงาน ${companyName}`, false)}
    <div style="font-size:13px;color:${C.muted};padding-top:12px;">ขอบเขตข้อมูล <strong style="color:${C.body};">${esc(scopeLabel)}</strong></div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 0 0;border:1px solid ${C.line};border-radius:14px;border-collapse:separate;">
      <tr>
        ${stat('จำนวนบิล', bills.length.toLocaleString('th-TH'))}
        ${stat('ผู้เข้าร่วม', `${totalPeople.toLocaleString('th-TH')} ท่าน`)}
        ${isOverdue ? stat('ค้างชำระ', money(outstandingAmount), TONE.warn.fg) : stat('ยอดรวม', money(totalAmount), C.brand)}
      </tr>
      ${!isOverdue && outstandingAmount > 0 ? `<tr><td colspan="3" style="padding:0 12px 12px 12px;text-align:center;font-size:13px;font-weight:600;color:${TONE.warn.fg};">ในจำนวนนี้รอชำระ ${money(outstandingAmount)}</td></tr>` : ''}
    </table>
    ${extraNote?.trim() ? notice('info', 'ข้อความจากสมาคม', esc(extraNote.trim()).replace(/\n/g, '<br>')) : ''}
    ${bills.map(renderBill).join('')}
    ${isOverdue && bank ? notice('warn', 'ช่องทางการชำระเงิน', `ธนาคาร ${esc(bank.name)}<br>เลขที่บัญชี <strong style="font-family:${MONO};color:${C.ink};white-space:nowrap;">${esc(bank.accountNo)}</strong><br>ชื่อบัญชี ${esc(bank.accountName)}${dueDate ? `<div style="padding-top:8px;font-weight:700;color:${TONE.warn.fg};">กรุณาชำระภายในวันที่ ${thaiDate(dueDate)}</div>` : ''}<div style="padding-top:8px;">${howToPay}</div><div style="padding-top:6px;font-size:13px;color:${C.muted};">หากชำระแล้ว ขออภัยหากอีเมลนี้ซ้ำซ้อน และรบกวนแนบสลิปในระบบเพื่อให้เจ้าหน้าที่ตรวจสอบ</div>`) : ''}
    ${isOverdue && !bank ? notice('warn', 'วิธีแนบสลิป', howToPay) : ''}
    ${isOverdue ? button(loginUrl, 'ไปที่หน้าเข้าสู่ระบบ') : ''}
  `;

  return renderBaseEmailLayout({
    title: subject,
    preheader: isOverdue ? `ยอดค้างชำระ ${money(outstandingAmount)}` : `${bills.length} บิล ${totalPeople} ท่าน ยอดรวม ${money(totalAmount)}`,
    contentHtml: content,
    layout: options.layout,
    eventName: bills[0]?.meetingName,
  });
}
