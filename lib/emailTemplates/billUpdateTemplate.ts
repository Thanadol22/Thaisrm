import { renderBaseEmailLayout } from './baseLayout';
import { button, C, chip, esc, greet, intro, MONO, money, notice, TONE, type EmailLayoutContext, type Tone } from './components';

/**
 * อีเมลแจ้งผลการตรวจบิล + บิลรวมปัจจุบัน ฉบับเดียว (รายบุคคลและกลุ่มบริษัท)
 * ส่วนบน: ผลของบิลที่เพิ่งตรวจ พร้อมรายชื่อ ยอด และเหตุผลของราคารายคน
 * ส่วนล่าง: บิลอื่นของเจ้าของรายการในงานประชุมเดียวกันแบบย่อ และยอดรวม ชำระแล้ว ค้างชำระ
 * ตั้งใจให้สั้น: ไม่แจกแจงราคารายหลักสูตร และบิลอื่นแสดงบรรทัดเดียว
 */

export type BillUpdateResult = 'approved' | 'rejected' | 'payment_approved' | 'payment_rejected' | 'add_on_approved';

/** กลุ่มยอดเงินของบิล (ตรงกับ RevenueBucket ใน lib/revenueStatus.ts) */
export type BillUpdateBucket = 'received' | 'outstanding' | 'review' | 'void' | 'hidden';

export interface BillUpdatePerson {
  name: string;
  memberNo?: string;
  programs?: string;
  netPrice: number;
  discount?: number;
  /** ป้ายเหตุผลของราคา เช่น ราคาสมาชิก, ไม่ใช่สมาชิก คิดราคาบุคคลทั่วไป */
  priceLabel?: string;
}

export interface BillUpdateBill {
  /** รหัสบิลที่ไม่ซ้ำ (slip_id) บิลที่ย้ายออกจากบิลเดิมอาจใช้เลขบิลเดียวกัน */
  id?: string;
  billNo: string;
  statusLabel: string;
  bucket: BillUpdateBucket;
  amount: number;
  couponCode?: string | null;
  persons: BillUpdatePerson[];
}

export interface BillUpdateEmailOptions {
  result: BillUpdateResult;
  /** ชื่อบริษัท (กลุ่ม) หรือชื่อผู้ลงทะเบียน (รายบุคคล) */
  recipientName: string;
  isCorporate: boolean;
  meetingName: string;
  /** บิลที่เพิ่งตรวจ */
  bill: BillUpdateBill;
  /** บิลอื่นของเจ้าของรายการในงานประชุมเดียวกัน (ไม่รวมบิลที่ยกเลิก) */
  otherBills: BillUpdateBill[];
  /** เหตุผลที่ไม่อนุมัติ */
  reason?: string | null;
  /** ปุ่มดำเนินการต่อ เช่น แนบสลิปใหม่ หรือเข้าสู่ระบบ */
  actionUrl?: string | null;
  actionLabel?: string | null;
  layout?: EmailLayoutContext;
}

const RESULT_COPY: Record<BillUpdateResult, { tone: Tone; chip: string; title: string; subject: string }> = {
  approved: { tone: 'success', chip: 'อนุมัติแล้ว', title: 'บิลของท่าน|ได้รับการอนุมัติ', subject: 'แจ้งผลการอนุมัติบิล' },
  add_on_approved: { tone: 'success', chip: 'อนุมัติแล้ว', title: 'รายการลงทะเบียนเพิ่มเติม|ได้รับการอนุมัติ', subject: 'แจ้งผลการอนุมัติบิล' },
  payment_approved: { tone: 'success', chip: 'ชำระเงินเรียบร้อย', title: 'ยืนยันการ|ชำระเงินเรียบร้อย', subject: 'ยืนยันการชำระเงิน' },
  rejected: { tone: 'danger', chip: 'ไม่อนุมัติ', title: 'บิลของท่าน|ยังไม่ผ่านการตรวจสอบ', subject: 'แจ้งผลการตรวจบิล ไม่อนุมัติ' },
  payment_rejected: { tone: 'warn', chip: 'สลิปไม่ผ่าน', title: 'กรุณาแนบสลิป|การชำระเงินใหม่', subject: 'สลิปไม่ผ่านการตรวจสอบ' },
};

const BUCKET_TONE: Record<BillUpdateBucket, Tone> = {
  received: 'success',
  outstanding: 'warn',
  review: 'info',
  void: 'danger',
  hidden: 'info',
};

const billKey = (b: BillUpdateBill) => b.id || b.billNo;

const isRejection = (r: BillUpdateResult) => r === 'rejected' || r === 'payment_rejected';

export function billUpdateEmailSubject(o: Pick<BillUpdateEmailOptions, 'result' | 'bill' | 'meetingName'>): string {
  return `${RESULT_COPY[o.result].subject} ${o.bill.billNo} - ${o.meetingName}`;
}

function leadOf(o: BillUpdateEmailOptions): string {
  const { result, bill } = o;
  const outstanding = bill.bucket === 'outstanding';
  if (result === 'approved' || result === 'add_on_approved') {
    const base = result === 'add_on_approved' ? 'สมาคมอนุมัติรายการที่ลงเพิ่มและรวมยอดเข้าบิลเดิมแล้ว' : 'สมาคมตรวจสอบและอนุมัติบิลนี้เรียบร้อยแล้ว';
    return outstanding ? `${base} สิทธิ์เข้าร่วมได้รับการยืนยัน รอชำระเงินตามยอดด้านล่าง` : base;
  }
  if (result === 'payment_approved') return 'เจ้าหน้าที่ตรวจสลิปแล้ว ยอดเงินถูกต้อง บิลนี้ชำระเงินเรียบร้อย';
  if (result === 'payment_rejected') return 'สลิปที่แนบมายังอนุมัติไม่ได้ บิลนี้กลับเป็นรอชำระเงิน สิทธิ์เข้าร่วมยังคงเดิม';
  return 'เจ้าหน้าที่ตรวจสอบบิลนี้แล้ว แต่ยังอนุมัติไม่ได้ กรุณาดำเนินการตามเหตุผลด้านล่าง';
}

/** บิลที่เพิ่งตรวจ: รายชื่อ ยอดรายคน และเหตุผลของราคา */
function renderFocusBill(bill: BillUpdateBill, isCorporate: boolean): string {
  const people = bill.persons
    .map((p, i) => {
      const border = i < bill.persons.length - 1 ? `border-bottom:1px solid ${C.lineSoft};` : '';
      const discount = Number(p.discount) || 0;
      const note = [p.priceLabel, discount > 0 ? `ลด ${money(discount)}` : ''].filter(Boolean).join(' · ');
      const sub = [p.memberNo ? `เลขสมาชิก ${esc(p.memberNo)}` : '', p.programs ? esc(p.programs) : ''].filter(Boolean).join(' · ');
      return `<tr><td style="padding:10px 16px;${border}">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td valign="top">
            <div style="font-size:14.5px;font-weight:700;color:${C.ink};">${isCorporate ? `<span style="color:${C.faint};font-weight:600;">${i + 1}.</span> ` : ''}${esc(p.name)}</div>
            ${sub ? `<div style="font-size:12.5px;line-height:1.55;color:${C.muted};">${sub}</div>` : ''}
            ${note ? `<div style="font-size:12.5px;line-height:1.55;color:${TONE.info.fg};">${esc(note)}</div>` : ''}
          </td>
          <td valign="top" align="right" style="white-space:nowrap;padding-left:10px;font-size:14.5px;font-weight:700;color:${C.ink};">${money(p.netPrice)}</td>
        </tr></table>
      </td></tr>`;
    })
    .join('');

  return `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 0 0;border:1px solid ${C.line};border-radius:14px;border-collapse:separate;">
    <tr><td style="padding:12px 16px;border-bottom:1px solid ${C.line};">
      <div style="font-size:14.5px;font-weight:700;color:${C.ink};">บิล <span style="font-family:${MONO};">${esc(bill.billNo)}</span></div>
      <div style="padding-top:6px;">${chip(esc(bill.statusLabel), BUCKET_TONE[bill.bucket])}</div>
      ${bill.couponCode ? `<div style="font-size:12.5px;font-weight:600;color:${TONE.success.fg};padding-top:4px;">ใช้คูปองบริษัท ${esc(bill.couponCode)}</div>` : ''}
    </td></tr>
    ${people}
    <tr><td bgcolor="${C.brandSoft}" style="background-color:${C.brandSoft};padding:11px 16px;border-radius:0 0 14px 14px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td style="font-size:14px;font-weight:600;color:${C.body};">ยอดบิล${isCorporate ? ` ${bill.persons.length} ท่าน` : ''}</td>
        <td align="right" style="font-size:17px;font-weight:700;color:${C.brand};white-space:nowrap;">${money(bill.amount)}</td>
      </tr></table>
    </td></tr>
  </table>`;
}

/** ชื่อผู้ลงทะเบียนแบบย่อ แสดงไม่เกิน 4 ชื่อ */
function shortNames(persons: BillUpdatePerson[]): string {
  const names = persons.map((p) => esc(p.name));
  return names.length > 4 ? `${names.slice(0, 4).join(', ')} และอีก ${names.length - 4} ท่าน` : names.join(', ');
}

/** บิลรวมปัจจุบัน: บิลละบรรทัด + ยอดรวม ชำระแล้ว ค้างชำระ */
function renderCombined(all: BillUpdateBill[], focusKey: string): string {
  const sum = (bucket: BillUpdateBucket) => all.filter((b) => b.bucket === bucket).reduce((s, b) => s + b.amount, 0);
  const paid = sum('received');
  const outstanding = sum('outstanding');
  const review = sum('review');
  const total = paid + outstanding + review;

  const rows = all
    .map((b, i) => {
      const border = i < all.length - 1 ? `border-bottom:1px solid ${C.lineSoft};` : '';
      const current = billKey(b) === focusKey ? ` <span style="font-size:12px;font-weight:600;color:${C.faint};">ฉบับนี้</span>` : '';
      return `<tr><td style="padding:9px 16px;${border}">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td valign="top">
            <div style="font-size:13.5px;font-weight:700;color:${C.ink};"><span style="font-family:${MONO};">${esc(b.billNo)}</span>${current}</div>
            <div style="font-size:12.5px;line-height:1.55;color:${C.muted};">${shortNames(b.persons)}</div>
            <div style="padding-top:4px;">${chip(esc(b.statusLabel), BUCKET_TONE[b.bucket])}</div>
          </td>
          <td valign="top" align="right" style="white-space:nowrap;padding-left:10px;font-size:13.5px;font-weight:700;color:${C.ink};">${money(b.amount)}</td>
        </tr></table>
      </td></tr>`;
    })
    .join('');

  const line = (label: string, value: number, color: string, bold = false) => `
    <tr>
      <td style="padding:2px 0;font-size:13.5px;color:${color};${bold ? 'font-weight:700;' : ''}">${label}</td>
      <td align="right" style="padding:2px 0;font-size:13.5px;color:${color};white-space:nowrap;${bold ? 'font-weight:700;' : ''}">${money(value)}</td>
    </tr>`;

  return `
  <div style="font-size:13px;font-weight:700;color:${C.brand};padding:22px 0 0 0;">บิลรวมปัจจุบันในงานประชุมนี้</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 0 0;border:1px solid ${C.line};border-radius:14px;border-collapse:separate;">
    ${rows}
    <tr><td bgcolor="${C.brandSoft}" style="background-color:${C.brandSoft};padding:11px 16px;border-radius:0 0 14px 14px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        ${line('ยอดรวม', total, C.ink, true)}
        ${line('ชำระแล้ว', paid, TONE.success.fg)}
        ${review > 0 ? line('รอตรวจสอบ', review, C.muted) : ''}
        ${line('ค้างชำระ', outstanding, outstanding > 0 ? TONE.warn.fg : C.muted, outstanding > 0)}
      </table>
    </td></tr>
  </table>`;
}

function nextStepOf(o: BillUpdateEmailOptions): string {
  if (isRejection(o.result)) return '';
  if (o.bill.bucket === 'outstanding') {
    return notice('warn', 'ขั้นตอนถัดไป', o.isCorporate
      ? 'กรุณาชำระเงินแล้วแนบสลิปในเมนูบริษัท โดยกดปุ่ม <strong>อัปเดตข้อมูลสมาชิก</strong> ด้านบนของหน้าลงทะเบียน ซึ่งเป็นปุ่มเดียวกันทั้งสมาชิกและบริษัท แล้วเข้าด้วยอีเมลบริษัท'
      : 'กรุณาชำระเงินตามยอดบิล แล้วส่งสลิปให้เจ้าหน้าที่');
  }
  if (o.result === 'payment_approved') return '';
  return notice('info', 'บัตรเข้างาน', o.isCorporate
    ? 'ผู้เข้าร่วมแต่ละท่านได้รับอีเมลยืนยันของตนเอง และจะได้รับบัตรเข้างานทางอีเมลก่อนวันงาน'
    : 'ระบบจะส่งบัตรเข้างานพร้อม QR Code มาที่อีเมลนี้ก่อนวันงาน');
}

export function renderBillUpdateEmail(o: BillUpdateEmailOptions): string {
  const copy = RESULT_COPY[o.result];
  const all = [o.bill, ...o.otherBills.filter((b) => billKey(b) !== billKey(o.bill))];
  const reasonTone: Tone = o.result === 'payment_rejected' ? 'warn' : 'danger';

  const content = `
    ${intro({ tone: copy.tone, chip: copy.chip, title: copy.title, lead: leadOf(o) })}
    ${greet(o.isCorporate ? `ผู้ประสานงาน ${o.recipientName}` : o.recipientName, !o.isCorporate)}
    ${isRejection(o.result) ? notice(reasonTone, 'เหตุผลจากเจ้าหน้าที่', esc(o.reason || 'ยอดเงินหรือข้อมูลไม่ถูกต้อง')) : ''}
    ${renderFocusBill(o.bill, o.isCorporate)}
    ${all.length > 1 ? renderCombined(all, billKey(o.bill)) : ''}
    ${nextStepOf(o)}
    ${o.actionUrl ? button(o.actionUrl, o.actionLabel || 'ดำเนินการต่อ', isRejection(o.result) ? 'danger' : 'brand') : ''}
  `;

  return renderBaseEmailLayout({
    title: billUpdateEmailSubject(o),
    preheader: `บิล ${o.bill.billNo} ${o.bill.statusLabel} ยอด ${money(o.bill.amount)}`,
    contentHtml: content,
    layout: o.layout,
    eventName: o.meetingName,
  });
}
