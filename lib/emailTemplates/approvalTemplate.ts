import { renderBaseEmailLayout } from './baseLayout';
import { programFormatOf } from '@/lib/services/attendanceFormatService';
import {
  C,
  MONO,
  TONE,
  button,
  card,
  chip,
  codeCard,
  esc,
  formatChip,
  greet,
  intro,
  kv,
  money,
  notice,
  programList,
  totalBar,
  formatThaiDateRange,
  type EmailLayoutContext,
} from './components';
import { isMainProgram } from '@/lib/registrationRules';
import { isGroupConferenceTicket } from '@/lib/slipKind';

export interface MembershipApprovalEmailOptions {
  recipientName: string;
  memberNo: string;
  amountPaid: number;
  qrCodeUrl?: string;
  loginUrl?: string;
  /** วันที่สมัคร (สมาชิกไม่มีวันหมดอายุ — สถานะเปลี่ยนเมื่อขาดประชุมต่อเนื่อง) */
  appliedAt?: Date | string | null;
  layout?: EmailLayoutContext;
}

export function renderMembershipApprovedEmail(options: MembershipApprovalEmailOptions): string {
  const loginUrl = options.loginUrl || `${options.layout?.assetBaseUrl || ''}/account`;
  const content = `
    ${intro({ chip: '✓ อนุมัติใบสมัครแล้ว', title: 'ยินดีต้อนรับสมาชิกใหม่', lead: 'สมาคมได้ตรวจสอบและอนุมัติการสมัครสมาชิกของท่านเรียบร้อยแล้ว ท่านลงทะเบียนเข้าร่วมกิจกรรมวิชาการในอัตราสมาชิกได้ทันที' })}
    ${greet(options.recipientName)}
    ${codeCard({ label: 'รหัสสมาชิก', code: options.memberNo, sub: esc(options.recipientName) })}
    ${card('ข้อมูลสมาชิก', kv([
      options.appliedAt ? ['วันที่สมัคร', esc(formatThaiDateRange(options.appliedAt) || '')] : null,
      ['ค่าบำรุงที่ชำระ', money(options.amountPaid)],
      ['สถานะสมาชิก', chip('ปกติ', 'success')],
    ]))}
    ${options.qrCodeUrl ? `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0 0;border:1px solid ${C.line};border-radius:14px;border-collapse:separate;">
      <tr><td align="center" style="padding:16px;">
        <div style="font-size:13px;font-weight:700;color:${C.brand};padding-bottom:10px;">QR Code ประจำตัวสมาชิก</div>
        <img src="${esc(options.qrCodeUrl)}" width="160" height="160" alt="QR Code สมาชิก ${esc(options.memberNo)}" style="display:block;width:160px;height:160px;border:0;margin:0 auto;">
      </td></tr>
    </table>` : ''}
    ${button(loginUrl, 'เข้าสู่ระบบสมาชิก', 'brand', false)}
  `;

  return renderBaseEmailLayout({
    title: 'ยืนยันการอนุมัติสมาชิก',
    preheader: `ยินดีต้อนรับ ${options.recipientName} รหัสสมาชิกของท่านคือ ${options.memberNo}`,
    contentHtml: content,
    layout: options.layout,
    hero: 'assoc',
    tagline: 'ระบบสมาชิก',
  });
}

export interface MeetingApprovalItem {
  id?: string;
  name: string;
  price?: number;
  date?: string;
  type?: string;
  format?: string;
}

export function parseMeetingActivities(raw: any, fallbackAmount?: number): MeetingApprovalItem[] {
  if (!raw) {
    if (fallbackAmount !== undefined && Number(fallbackAmount) > 0) {
      return [{ name: 'ค่าลงทะเบียนเข้าร่วมประชุม', price: Number(fallbackAmount) }];
    }
    return [];
  }

  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return [{ name: raw, price: fallbackAmount }];
    }
  }

  if (Array.isArray(data)) {
    return data.map((item: any) => {
      if (typeof item === 'string') {
        return { name: item, price: data.length === 1 ? fallbackAmount : undefined };
      }
      const rawFmt = item.format || item.attendanceType;
      const isMain = isMainProgram(item);
      const resolvedFormat = (rawFmt === 'both' || isMain)
        ? (item.attendanceType || (rawFmt !== 'both' ? rawFmt : undefined))
        : rawFmt;

      return {
        id: item.id,
        name: item.name || item.title || item.programNameTh || item.programNameEn || item.id || 'กิจกรรมการประชุม',
        price: item.price !== undefined && Number(item.price) >= 0 ? Number(item.price) : (data.length === 1 ? fallbackAmount : undefined),
        date: item.date || undefined,
        type: item.type || undefined,
        format: resolvedFormat,
      };
    });
  }

  if (typeof data === 'object' && data !== null) {
    // 1. Group conference registration
    if (data.isGroup && Array.isArray(data.attendees)) {
      const items: MeetingApprovalItem[] = [];
      data.attendees.forEach((att: any, idx: number) => {
        const attName = att.nameTh || att.nameEn || `ผู้เข้าร่วมท่านที่ ${idx + 1}`;
        const subActs = att.selectedActivities || [];
        if (Array.isArray(subActs) && subActs.length > 0) {
          const actNames = subActs.map((a: any) => a.name || a.title || 'กิจกรรม').join(' + ');
          items.push({
            name: `${attName} (${actNames})`,
            price: Number(att.subtotal || att.price || 0),
          });
        } else {
          items.push({
            name: `${attName} - ${att.programNameTh || att.programNameEn || 'บัตรเข้าร่วมประชุม'}`,
            price: Number(att.subtotal || att.price || 0),
          });
        }
      });
      return items;
    }

    // 2. Format change
    if (data.isFormatChange) {
      const origFmt = data.originalFormat === 'online' ? 'ออนไลน์' : 'ออนไซต์';
      const targetFmt = data.targetFormat === 'online' ? 'ออนไลน์' : 'ออนไซต์';
      return [{
        name: `ค่าธรรมเนียมเปลี่ยนรูปแบบการเข้าร่วม ${origFmt} เป็น ${targetFmt}`,
        price: Number(data.changeFee) || fallbackAmount,
      }];
    }

    // 3. Wrapper { activities: [...] }
    if (Array.isArray(data.activities)) {
      return parseMeetingActivities(data.activities, fallbackAmount);
    }
  }

  return [];
}

export interface MeetingApprovalEmailOptions {
  recipientName: string;
  meetingName: string;
  meetingDate?: string;
  ticketCode?: string;
  amountPaid: number;
  isMember: boolean;
  nameEn?: string;
  memberNo?: string;
  position?: string;
  workplace?: string;
  email?: string;
  phone?: string;
  attendanceType?: string;
  sponsorCompanyName?: string;
  isCouponSponsored?: boolean;
  couponCode?: string;
  isFreeRegistration?: boolean;
  items?: MeetingApprovalItem[];
  selectedActivities?: any;
  /** ข้อความแจ้งเมื่อส่งอีเมลฉบับแก้ไขแทนฉบับก่อนหน้า (HTML) */
  correctionNote?: string;
  layout?: EmailLayoutContext;
}

const TICKET_NOTICE = notice(
  'info',
  'การรับบัตรเข้างาน',
  'ระบบจะส่ง<strong>บัตรเข้างานพร้อม QR Code</strong> ของแต่ละรายการมาที่อีเมลนี้ก่อนวันจัดรายการนั้น สำหรับรายการออนไลน์จะได้รับลิงก์เข้าห้องประชุมในวันงาน'
);

/**
 * รูปแบบของแต่ละหลักสูตรในอีเมล — รูปแบบที่ผู้ลงทะเบียนเลือกเป็นของการประชุมหลัก
 * หลักสูตรที่เปิดรูปแบบเดียว (เช่น เวิร์กช็อปออนไซต์เท่านั้น) ใช้รูปแบบของหลักสูตรนั้นเสมอ
 */
function itemFormat(item: any, attendeeFormat?: string): 'onsite' | 'online' {
  const own = item?.format === 'online' || item?.format === 'onsite' ? item.format : item?.attendanceType;
  const chosen = own === 'online' || own === 'onsite' ? own : attendeeFormat;
  return programFormatOf(item, chosen === 'online' ? 'online' : 'onsite');
}

function sponsorBand(companyName: string, label: string): string {
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0 0;">
  <tr><td bgcolor="${TONE.success.soft}" style="background-color:${TONE.success.soft};border:1px solid ${TONE.success.line};border-radius:14px;padding:14px 16px;">
    <div style="font-size:12.5px;color:${TONE.success.fg};font-weight:600;">${label}</div>
    <div style="font-size:17px;font-weight:700;color:${C.ink};padding-top:2px;">${esc(companyName)}</div>
  </td></tr>
</table>`;
}

function parseActObj(raw: any): any {
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return raw && typeof raw === 'object' ? raw : null;
}

/** อีเมลถึงผู้ประสานงานบริษัท เมื่อการลงทะเบียนแบบกลุ่มได้รับการยืนยัน */
function renderGroupRegistrationApprovedEmail(options: MeetingApprovalEmailOptions, actObj: any): string {
  const company = options.sponsorCompanyName || actObj?.companyName || actObj?.sponsorCompanyName || options.recipientName;
  const attendees: any[] = Array.isArray(actObj?.attendees) ? actObj.attendees : [];
  const couponCode = options.couponCode || actObj?.couponCode;
  const isFree = options.isFreeRegistration || options.amountPaid === 0 || Boolean(options.isCouponSponsored);

  const rows = attendees.map((att, i) => {
    const last = i === attendees.length - 1;
    const border = last ? '' : `border-bottom:1px solid ${C.lineSoft};`;
    const name = att.nameTh || att.fullName || att.nameEn || `ผู้เข้าร่วมท่านที่ ${i + 1}`;
    const memberNo = att.memberNo || att.member_no;
    const acts: any[] = Array.isArray(att.selectedActivities) ? att.selectedActivities : [];
    const price = Number(att.subtotal ?? att.price);
    const progs = acts.length
      ? acts
          .map((a) => `<div style="padding:2px 0;"><span style="font-size:13.5px;color:${C.body};">${esc(a.name || a.title || 'กิจกรรม')}</span> ${formatChip(itemFormat(a, att.attendanceType || att.selectedFormat))}</div>`)
          .join('')
      : att.programNameTh || att.programNameEn
      ? `<div style="padding:2px 0;font-size:13.5px;color:${C.body};">${esc(att.programNameTh || att.programNameEn)}</div>`
      : '';
    const priceHtml = Number.isFinite(price) && price > 0
      ? `<div style="font-size:15px;font-weight:700;color:${C.ink};">${money(price)}</div>`
      : isFree || price === 0
      ? chip('ฟรี', 'success')
      : '';
    return `<tr>
      <td valign="top" style="padding:12px 0 12px 16px;${border}">
        <div style="font-size:15px;font-weight:700;color:${C.ink};">${esc(name)}</div>
        ${memberNo ? `<div style="font-size:13px;color:${C.muted};">เลขสมาชิก ${esc(memberNo)}</div>` : ''}
        ${att.ticketCode ? `<div style="font-size:13px;color:${C.muted};font-family:${MONO};">${esc(att.ticketCode)}</div>` : ''}
        ${progs ? `<div style="padding-top:6px;">${progs}</div>` : ''}
      </td>
      <td valign="top" align="right" style="padding:12px 16px 12px 8px;white-space:nowrap;${border}">${priceHtml}</td>
    </tr>`;
  });

  const content = `
    ${intro({ chip: '✓ ลงทะเบียนแบบกลุ่มสำเร็จ', title: 'ยืนยันการลงทะเบียน|แบบกลุ่ม', lead: `สมาคมได้ยืนยันสิทธิ์ผู้เข้าร่วมที่ <strong style="color:${C.ink};">${esc(company)}</strong> ส่งลงทะเบียนเรียบร้อยแล้ว` })}
    ${greet(options.recipientName)}
    ${card('สรุปการลงทะเบียน', kv([
      ['บริษัท', esc(company)],
      options.ticketCode && !isGroupConferenceTicket(options.ticketCode) ? ['รหัสอ้างอิง', esc(options.ticketCode), { color: C.brand, mono: true }] : null,
      ['งานประชุม', esc(options.meetingName)],
      options.meetingDate && !options.layout?.event?.dateRange ? ['วันที่จัดงาน', esc(options.meetingDate)] : null,
      ['จำนวนผู้เข้าร่วม', `${attendees.length} ท่าน`],
      couponCode ? ['คูปองที่ใช้', `<span style="font-family:${MONO};">${esc(couponCode)}</span>`] : null,
    ]))}
    ${rows.length ? card(`รายชื่อผู้เข้าร่วม ${attendees.length} ท่าน`, `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows.join('')}</table>`, { pad: false }) : ''}
    ${totalBar(options.amountPaid > 0 ? 'ยอดที่ชำระ' : 'ยอดชำระ', options.amountPaid > 0 ? money(options.amountPaid) : '0 บาท', options.amountPaid > 0 ? 'info' : 'success', options.amountPaid > 0 ? undefined : 'ได้รับสิทธิ์ฟรี')}
    ${notice('info', 'ผู้เข้าร่วมแต่ละท่าน', 'ได้รับอีเมลยืนยันการลงทะเบียนรายบุคคล และจะได้รับบัตรเข้างานหรือลิงก์ห้องประชุมของตนเองก่อนวันงาน ดูรายชื่อทั้งหมดได้โดยกดปุ่ม <strong>อัปเดตข้อมูลสมาชิก</strong> ด้านบนของหน้าลงทะเบียน ซึ่งเป็นปุ่มเดียวกันทั้งสมาชิกและบริษัท แล้วกรอกอีเมลบริษัท ระบบจะส่งรหัสเข้าสู่ระบบไปที่อีเมลทุกครั้ง')}
  `;

  return renderBaseEmailLayout({
    title: `ยืนยันการลงทะเบียนแบบกลุ่ม ${options.meetingName}`,
    preheader: `ผู้เข้าร่วม ${attendees.length} ท่านจาก ${company} ได้รับการยืนยันสิทธิ์แล้ว`,
    contentHtml: content,
    layout: options.layout,
    eventName: options.meetingName,
    eventDate: options.meetingDate,
  });
}

export function renderMeetingApprovedEmail(options: MeetingApprovalEmailOptions): string {
  const actObj = parseActObj(options.selectedActivities);
  if (actObj?.isGroup && Array.isArray(actObj.attendees)) {
    return renderGroupRegistrationApprovedEmail(options, actObj);
  }

  const first = actObj?.attendees?.[0];
  const effectiveNameEn = options.nameEn || actObj?.nameEn || actObj?.guestNameEn || first?.nameEn;
  const effectiveMemberNo = options.memberNo || actObj?.memberNo || first?.memberNo;
  const effectivePosition = options.position || actObj?.position || actObj?.guestPosition || first?.position;
  const effectiveWorkplace = options.workplace || actObj?.workplace || actObj?.guestWorkplace || first?.workplace;
  const effectiveEmail = options.email || actObj?.email || actObj?.guestEmail || first?.email;
  const effectivePhone = options.phone || actObj?.phone || actObj?.guestPhone || actObj?.mobile || first?.phone;
  const attendanceType = options.attendanceType || actObj?.attendanceType || first?.attendanceType;
  const effectiveSponsorCompany = options.sponsorCompanyName || actObj?.companyName || actObj?.sponsorCompanyName;

  const items = options.items && options.items.length > 0 ? options.items : parseMeetingActivities(options.selectedActivities, options.amountPaid);
  const isFree = options.isFreeRegistration || options.amountPaid === 0 || Boolean(options.isCouponSponsored);

  const content = `
    ${intro({ chip: '✓ ลงทะเบียนสำเร็จ', title: 'ยืนยันการลงทะเบียน|เข้าร่วมประชุม', lead: 'สมาคมได้ตรวจสอบและยืนยันการลงทะเบียนของท่านเรียบร้อยแล้ว' })}
    ${greet(options.recipientName)}
    ${options.correctionNote ? notice('warn', 'อีเมลฉบับแก้ไข', options.correctionNote) : ''}
    ${effectiveSponsorCompany ? sponsorBand(effectiveSponsorCompany, 'ผู้สนับสนุนการลงทะเบียน') : ''}
    ${card('ข้อมูลผู้ลงทะเบียน', kv([
      options.ticketCode ? ['รหัสการลงทะเบียน', esc(options.ticketCode), { color: C.brand, mono: true }] : null,
      // ส่วนหัวไม่มีวันที่ (หาแถวงานในระบบไม่พบ) ให้แสดงวันที่ที่ส่งมาในเนื้อหาแทน
      options.meetingDate && !options.layout?.event?.dateRange ? ['วันที่จัดงาน', esc(options.meetingDate)] : null,
      ['ชื่อ-นามสกุล', esc(options.recipientName)],
      effectiveNameEn ? ['ชื่อภาษาอังกฤษ', esc(effectiveNameEn)] : null,
      effectiveMemberNo ? ['รหัสสมาชิก', esc(effectiveMemberNo)] : null,
      effectivePosition ? ['ตำแหน่ง', esc(effectivePosition)] : null,
      effectiveWorkplace ? ['หน่วยงาน', esc(effectiveWorkplace)] : null,
      effectiveEmail ? ['อีเมล', esc(effectiveEmail)] : null,
      effectivePhone ? ['เบอร์โทรศัพท์', esc(effectivePhone)] : null,
      ['ประเภทผู้เข้าร่วม', options.isMember ? chip('สมาชิกสมาคม', 'info') : chip('บุคคลทั่วไป', 'warn')],
      attendanceType && items.length === 0 ? ['รูปแบบการเข้าร่วม', formatChip(attendanceType)] : null,
    ]))}
    ${items.length > 0 ? card(`รายการที่ลงทะเบียน ${items.length} รายการ`, programList(items.map((item) => {
      const fmt = itemFormat(item, attendanceType);
      const price = item.price !== undefined && Number(item.price) > 0 ? Number(item.price) : undefined;
      return { name: item.name, date: item.date, format: fmt, price, freeLabel: price === undefined && (item.price === 0 || isFree) };
    })), { pad: false }) : ''}
    ${totalBar('ยอดที่ชำระแล้ว', options.amountPaid > 0 ? money(options.amountPaid) : '0 บาท', 'success', options.amountPaid > 0 ? undefined : 'ได้รับสิทธิ์ฟรี')}
    ${TICKET_NOTICE}
  `;

  return renderBaseEmailLayout({
    title: `ยืนยันการลงทะเบียน ${options.meetingName}`,
    preheader: `การลงทะเบียน${items.length ? ` ${items.length} รายการ` : ''}ของ ${options.recipientName} ได้รับการยืนยันแล้ว บัตรเข้างานจะส่งให้ก่อนวันงาน`,
    contentHtml: content,
    layout: options.layout,
    eventName: options.meetingName,
    eventDate: options.meetingDate,
  });
}

export interface CompanyGroupMembershipApprovalEmailOptions {
  companyName: string;
  coordinatorName: string;
  ticketCode: string;
  amountPaid: number;
  isPayLater: boolean;
  applicants: Array<{
    name: string;
    email: string;
    memberNo: string;
  }>;
  layout?: EmailLayoutContext;
}

export function renderCompanyGroupMembershipApprovedEmail(options: CompanyGroupMembershipApprovalEmailOptions): string {
  const rows = options.applicants
    .map((app, i, a) => {
      const border = i < a.length - 1 ? `border-bottom:1px solid ${C.lineSoft};` : '';
      return `<tr>
      <td style="padding:11px 0 11px 16px;${border}">
        <div style="font-size:15px;font-weight:700;color:${C.ink};">${esc(app.name)}</div>
        <div style="font-size:13px;color:${C.muted};word-break:break-all;">${esc(app.email)}</div>
      </td>
      <td align="right" valign="middle" style="padding:11px 16px 11px 8px;${border}font-family:${MONO};font-size:16px;font-weight:700;color:${C.brand};white-space:nowrap;">${esc(app.memberNo)}</td>
    </tr>`;
    })
    .join('');

  const content = `
    ${intro({ chip: '✓ อนุมัติแล้ว', title: 'แจ้งผลการอนุมัติ|สมาชิกแบบกลุ่ม', lead: 'สมาคมได้อนุมัติคำขอสมัครสมาชิกในนามบริษัทของท่านเรียบร้อยแล้ว' })}
    ${greet(options.coordinatorName || options.companyName)}
    ${card('สรุปรายการ', kv([
      ['บริษัท', esc(options.companyName)],
      ['รหัสอ้างอิง', esc(options.ticketCode), { color: C.brand, mono: true }],
      ['จำนวนสมาชิกที่อนุมัติ', `${options.applicants.length} ท่าน`],
      ['สถานะการชำระเงิน', options.isPayLater ? chip('รอชำระเงินภายหลัง', 'warn') : chip('ชำระเงินแล้ว', 'success')],
    ]))}
    ${totalBar('ยอดรวมค่าบำรุง', money(options.amountPaid), options.isPayLater ? 'warn' : 'success')}
    ${card('รายชื่อและรหัสสมาชิก', `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>`, { pad: false })}
    ${notice('info', 'อีเมลต้อนรับรายบุคคล', 'ผู้สมัครแต่ละท่านได้รับอีเมลต้อนรับพร้อม QR Code ประจำตัวสมาชิกทางอีเมลส่วนตัวแล้ว')}
  `;

  return renderBaseEmailLayout({
    title: `แจ้งผลการอนุมัติสมาชิกแบบกลุ่ม ${options.companyName}`,
    preheader: `อนุมัติสมาชิกแบบกลุ่ม ${options.companyName} จำนวน ${options.applicants.length} ท่าน`,
    contentHtml: content,
    layout: options.layout,
    hero: 'assoc',
    tagline: 'สมาชิกแบบกลุ่มบริษัท',
  });
}

export interface AttendeeSponsoredRegistrationEmailOptions {
  recipientName: string;
  recipientEmail?: string;
  memberNo?: string;
  workplace?: string;
  companyName: string;
  meetingName: string;
  meetingDate?: string;
  ticketCode?: string;
  items?: MeetingApprovalItem[];
  format?: string;
  layout?: EmailLayoutContext;
}

export function renderAttendeeSponsoredRegistrationEmail(options: AttendeeSponsoredRegistrationEmailOptions): string {
  const items = options.items || [];
  const content = `
    ${intro({ chip: '✓ ลงทะเบียนสำเร็จ', title: 'ท่านได้รับการลงทะเบียน|เข้าร่วมประชุม', lead: 'บริษัทผู้สนับสนุนได้ลงทะเบียนให้ท่าน และสมาคมได้ยืนยันสิทธิ์เรียบร้อยแล้ว' })}
    ${greet(options.recipientName)}
    ${sponsorBand(options.companyName, 'ผู้สนับสนุนการลงทะเบียน')}
    ${card('ข้อมูลผู้เข้าร่วม', kv([
      options.ticketCode ? ['รหัสการลงทะเบียน', esc(options.ticketCode), { color: C.brand, mono: true }] : null,
      ['ชื่อ-นามสกุล', esc(options.recipientName)],
      options.memberNo ? ['รหัสสมาชิก', esc(options.memberNo)] : null,
      options.workplace ? ['หน่วยงาน', esc(options.workplace)] : null,
      options.meetingDate && !options.layout?.event?.dateRange ? ['วันที่จัดงาน', esc(options.meetingDate)] : null,
    ]))}
    ${items.length > 0 ? card(`รายการที่ได้รับ ${items.length} รายการ`, programList(items.map((item) => {
      const isMain = isMainProgram(item);
      const fmt = itemFormat(isMain && options.format && item.format !== 'onsite' ? { ...item, format: undefined } : item, options.format);
      return { name: item.name, date: item.date, format: fmt };
    })), { pad: false }) : ''}
    ${notice('info', 'การรับบัตรเข้างาน', 'ระบบจะส่งบัตรเข้างานพร้อม QR Code หรือลิงก์ห้องประชุมออนไลน์มาที่อีเมลนี้ก่อนวันงาน ท่านไม่ต้องชำระเงินเพิ่ม')}
  `;

  return renderBaseEmailLayout({
    title: `ยืนยันการลงทะเบียน ${options.meetingName}`,
    preheader: `${options.companyName} ลงทะเบียนให้ท่านแล้ว บัตรเข้างานจะส่งให้ก่อนวันงาน`,
    contentHtml: content,
    layout: options.layout,
    eventName: options.meetingName,
    eventDate: options.meetingDate,
  });
}
