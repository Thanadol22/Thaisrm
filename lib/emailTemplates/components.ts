import { DEFAULT_SYSTEM_SETTINGS, contactEmailOf, contactWebsiteOf } from '@/lib/systemSettingsDefaults';
/**
 * ชิ้นส่วน HTML ที่ใช้ร่วมกันในทุกอีเมล (inline style + table เพื่อให้แสดงผลได้ใน Gmail, Apple Mail, Outlook)
 * ออกแบบจากจอมือถือก่อน: ค่าเริ่มต้นเรียงซ้อนแนวตั้ง แล้วใช้ media query (min-width: 600px) ขยายเป็นสองคอลัมน์บนจอกว้าง
 * ไฟล์นี้ต้องไม่ import โมดูลฝั่งเซิร์ฟเวอร์ เพราะหน้าแอดมินนำ template ไปแสดงตัวอย่างบนเบราว์เซอร์
 */

export const C = {
  navy: '#001768',
  brand: '#0026b3',
  brandSoft: '#eef2ff',
  brandLine: '#c7d2fe',
  ink: '#0f172a',
  body: '#334155',
  muted: '#64748b',
  faint: '#94a3b8',
  line: '#e2e8f0',
  lineSoft: '#eef1f5',
  canvas: '#eef1f6',
  white: '#ffffff',
  green: '#4ade80',
};

export type Tone = 'success' | 'warn' | 'danger' | 'info' | 'online';

export const TONE: Record<Tone, { fg: string; bg: string; soft: string; line: string }> = {
  success: { fg: '#15803d', bg: '#dcfce7', soft: '#f0fdf4', line: '#bbf7d0' },
  warn: { fg: '#b45309', bg: '#fef3c7', soft: '#fffbeb', line: '#fde68a' },
  danger: { fg: '#b91c1c', bg: '#fee2e2', soft: '#fef2f2', line: '#fecaca' },
  info: { fg: '#0026b3', bg: '#e0e7ff', soft: '#eef2ff', line: '#c7d2fe' },
  online: { fg: '#0369a1', bg: '#e0f2fe', soft: '#f0f9ff', line: '#bae6fd' },
};

export const FONT = `'IBM Plex Sans Thai','Leelawadee UI','Sarabun',Tahoma,Arial,sans-serif`;
export const MONO = `'IBM Plex Mono',Consolas,'Courier New',monospace`;

export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export const money = (n: number) => `${(Number(n) || 0).toLocaleString('th-TH')} บาท`;

/** กันข้อความตัดกลางคำ: ตัดบรรทัดได้เฉพาะตรงช่องว่าง (ข้อความต้อง escape มาแล้ว หรือเป็นข้อความที่ปลอดภัย) */
export function keep(html: string): string {
  return String(html ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => `<span style="white-space:nowrap;">${w}</span>`)
    .join(' ');
}

/** ชื่อสมาคมภาษาไทยไม่มีช่องว่าง จึงกำหนดจุดตัดบรรทัดเอง */
export function assocNameHtml(nameTh: string): string {
  if (nameTh === 'สมาคมเวชศาสตร์การเจริญพันธุ์ไทย') {
    return ['สมาคม', 'เวชศาสตร์', 'การเจริญพันธุ์ไทย']
      .map((w) => `<span style="white-space:nowrap;display:inline-block;">${w}</span>`)
      .join('');
  }
  return keep(esc(nameTh));
}

/** ชื่องาน เช่น "34th TSRM2026 V.2" → ตัวยกลำดับที่ และเน้นเลขรุ่นด้วยสีฟ้าอ่อน */
export function eventTitleHtml(name: string): string {
  const parts = esc(name).trim().split(/\s+/).filter(Boolean);
  return parts
    .map((w, i) => {
      let word = w.replace(/^(\d+)(st|nd|rd|th)$/i, '$1<sup style="font-size:0.5em;line-height:0;vertical-align:super;">$2</sup>');
      if (i === parts.length - 1 && parts.length > 1 && /^v\.?\d+$/i.test(w)) {
        word = `<span style="color:#4f6bed;">${w}</span>`;
      }
      return `<span style="white-space:nowrap;">${word}</span>`;
    })
    .join(' ');
}

const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

function bangkokParts(d: Date) {
  const shifted = new Date(d.getTime() + 7 * 60 * 60 * 1000);
  return { day: shifted.getUTCDate(), month: shifted.getUTCMonth(), year: shifted.getUTCFullYear() + 543 };
}

/** ช่วงวันที่แบบไทย เช่น 20 – 22 ตุลาคม 2569 */
export function formatThaiDateRange(start?: Date | string | null, end?: Date | string | null): string | undefined {
  if (!start) return undefined;
  const s = new Date(start);
  if (Number.isNaN(s.getTime())) return undefined;
  const a = bangkokParts(s);
  const e = end ? new Date(end) : null;
  const b = e && !Number.isNaN(e.getTime()) ? bangkokParts(e) : null;
  if (!b || (a.day === b.day && a.month === b.month && a.year === b.year)) return `${a.day} ${TH_MONTHS[a.month]} ${a.year}`;
  if (a.year === b.year && a.month === b.month) return `${a.day} – ${b.day} ${TH_MONTHS[a.month]} ${a.year}`;
  if (a.year === b.year) return `${a.day} ${TH_MONTHS[a.month]} – ${b.day} ${TH_MONTHS[b.month]} ${a.year}`;
  return `${a.day} ${TH_MONTHS[a.month]} ${a.year} – ${b.day} ${TH_MONTHS[b.month]} ${b.year}`;
}

/** เวลาในระบบเก็บเป็น "08:30 - 16:00 น." ปรับขีดให้อ่านง่าย */
export const formatTimeLabel = (time?: string | null) => (time ? time.replace(/\s*-\s*/, ' – ') : undefined);

/* ───────── ข้อมูลส่วนหัว/ท้ายอีเมล ───────── */

export interface EmailEventHeader {
  name: string;
  dateRange?: string;
  time?: string;
  location?: string;
}

export interface EmailAssociationInfo {
  nameTh: string;
  nameEn: string;
  email: string;
  /** อีเมลรับเรื่องสมาชิก */
  memberEmail: string;
  website: string;
}

export interface EmailLayoutContext {
  /** โดเมนสาธารณะของระบบ ใช้สร้าง URL รูปโลโก้ (ว่าง = ใช้ path แบบ relative สำหรับหน้าตัวอย่างในระบบ) */
  assetBaseUrl?: string;
  association?: Partial<EmailAssociationInfo>;
  event?: EmailEventHeader | null;
}

/** ค่าสำรองของส่วนหัว/ท้ายอีเมล มาจากค่าเริ่มต้นชุดกลางของหน้าตั้งค่า (ค่าจริงอ่านจาก system_settings) */
export const DEFAULT_ASSOCIATION: EmailAssociationInfo = {
  nameTh: DEFAULT_SYSTEM_SETTINGS.association_name_th,
  nameEn: DEFAULT_SYSTEM_SETTINGS.association_name_en,
  email: contactEmailOf(DEFAULT_SYSTEM_SETTINGS.association_contact),
  memberEmail: DEFAULT_SYSTEM_SETTINGS.membership_contact_email,
  website: contactWebsiteOf(DEFAULT_SYSTEM_SETTINGS.association_contact),
};

/** สร้างข้อมูลส่วนหัวจากแถวในตาราง meetings (ใช้ได้ทั้งฝั่งเซิร์ฟเวอร์และหน้าแอดมิน) */
export function eventHeaderFromMeeting(m?: {
  meeting_name?: string | null;
  start_date?: Date | string | null;
  end_date?: Date | string | null;
  meeting_date?: Date | string | null;
  meeting_time?: string | null;
  location?: string | null;
} | null): EmailEventHeader | null {
  if (!m?.meeting_name) return null;
  return {
    name: m.meeting_name,
    dateRange: formatThaiDateRange(m.start_date || m.meeting_date, m.end_date || m.start_date || m.meeting_date),
    time: formatTimeLabel(m.meeting_time),
    location: m.location || undefined,
  };
}

/* ───────── Components ───────── */

/** หัวข้อที่ใส่ | ไว้ จะตัดบรรทัดได้เฉพาะตรงจุดนั้น (กันคำไทยขาดกลางคำ เช่น ค่าลง/ทะเบียน) */
const segmented = (title: string) =>
  title.includes('|') ? title.split('|').map((w) => `<span style="display:inline-block;">${w}</span>`).join('') : title;

export function intro({ tone = 'success', chip: chipText, title, lead }: { tone?: Tone; chip: string; title: string; lead?: string }): string {
  const t = TONE[tone];
  return `
<div style="padding-bottom:4px;">
  <span style="display:inline-block;background-color:${t.bg};color:${t.fg};font-size:12.5px;font-weight:700;line-height:1;padding:6px 11px;border-radius:999px;">${chipText}</span>
  <h1 class="h1" style="margin:12px 0 8px 0;font-family:${FONT};font-size:22px;line-height:1.35;font-weight:700;color:${C.ink};">${segmented(title)}</h1>
  ${lead ? `<p style="margin:0;font-size:15px;line-height:1.7;color:${C.body};">${lead}</p>` : ''}
</div>`;
}

/** คำขึ้นต้น — ชื่อที่มีคำนำหน้าแล้ว (นพ. พญ. บริษัท ฯลฯ) ไม่ต้องเติม "คุณ" */
export function greet(name: string, withKhun = true): string {
  const hasPrefix = /^(คุณ|นพ\.|พญ\.|ทพ\.|ทพญ\.|ภก\.|ภญ\.|พว\.|ศ\.|รศ\.|ผศ\.|ดร\.|นาย|นาง|นางสาว|บริษัท|ตัวแทน|ผู้ประสานงาน)/.test(name.trim());
  const prefix = withKhun && !hasPrefix ? 'คุณ' : '';
  return `<p style="margin:18px 0 0 0;font-size:15px;line-height:1.7;color:${C.body};">เรียน ${prefix}<strong style="color:${C.ink};">${esc(name)}</strong></p>`;
}

export function card(label: string, inner: string, { pad = true }: { pad?: boolean } = {}): string {
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0 0;border:1px solid ${C.line};border-radius:14px;border-collapse:separate;">
  <tr><td style="padding:14px 16px 0 16px;font-size:13px;font-weight:700;color:${C.brand};letter-spacing:0.2px;">${label}</td></tr>
  <tr><td style="padding:${pad ? '4px 16px 8px 16px' : '6px 0 0 0'};">${inner}</td></tr>
</table>`;
}

export type KvRow = [label: string, valueHtml: string, opt?: { color?: string; mono?: boolean }] | null | false | undefined;

/** รายการ หัวข้อ/ค่า — มือถือเรียงซ้อน จอกว้างแสดงสองคอลัมน์ (ค่าที่ส่งเข้ามาต้อง escape แล้ว) */
export function kv(rows: KvRow[]): string {
  const list = rows.filter(Boolean) as Array<[string, string, { color?: string; mono?: boolean }?]>;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${list
    .map(([label, value, opt = {}], i) => {
      const last = i === list.length - 1;
      const border = last ? '' : `border-bottom:1px solid ${C.lineSoft};`;
      return `<tr>
      <td class="kv-l${last ? '' : ' kv-b'}" style="display:block;padding:10px 0 0 0;font-size:12.5px;line-height:1.5;color:${C.muted};">${label}</td>
      <td class="kv-v" style="display:block;padding:2px 0 10px 0;${border}font-size:15px;line-height:1.5;font-weight:600;color:${opt.color || C.ink};${opt.mono ? `font-family:${MONO};letter-spacing:0.5px;` : ''}word-break:break-word;">${value}</td>
    </tr>`;
    })
    .join('')}</table>`;
}

export function chip(text: string, tone: Tone = 'info'): string {
  const t = TONE[tone];
  return `<span style="display:inline-block;background-color:${t.bg};color:${t.fg};font-size:12px;font-weight:700;line-height:1;padding:5px 9px;border-radius:6px;white-space:nowrap;">${text}</span>`;
}

/** รูปแบบการเข้าร่วม → ป้ายภาษาไทย */
export function formatChip(format?: string | null): string {
  const f = String(format || '').toLowerCase();
  if (!f) return '';
  if (f === 'online') return chip('ออนไลน์', 'online');
  if (f === 'onsite') return chip('ออนไซต์', 'info');
  if (f === 'both' || f === 'hybrid') return chip('ออนไซต์และออนไลน์', 'info');
  return chip(esc(format), 'info');
}

export interface ProgramListItem {
  name: string;
  date?: string;
  format?: string | null;
  /** undefined = ไม่แสดงราคา, 0 = ฟรี */
  price?: number;
  freeLabel?: boolean;
}

export function programList(items: ProgramListItem[]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${items
    .map((it, i) => {
      const last = i === items.length - 1;
      const border = last ? '' : `border-bottom:1px solid ${C.lineSoft};`;
      const price = it.freeLabel || it.price === 0
        ? chip('ฟรี', 'success')
        : it.price !== undefined
        ? `<span style="font-size:15px;font-weight:700;color:${C.ink};white-space:nowrap;">${money(it.price)}</span>`
        : '';
      const fmt = formatChip(it.format);
      return `<tr>
      <td class="it-n${last ? '' : ' kv-b'}" style="display:block;padding:12px 16px 0 16px;">
        <div style="font-size:15px;line-height:1.45;font-weight:700;color:${C.ink};">${esc(it.name)}</div>
        ${it.date ? `<div style="font-size:13px;line-height:1.5;color:${C.muted};padding-top:2px;">${esc(it.date)}</div>` : ''}
      </td>
      <td class="it-m" style="display:block;padding:${fmt || price ? '8px' : '0'} 16px 12px 16px;${border}">
        ${fmt}${fmt && price ? '<span style="display:inline-block;width:8px;"></span>' : ''}${price}
      </td>
    </tr>`;
    })
    .join('')}</table>`;
}

export function totalBar(label: string, valueHtml: string, tone: Tone = 'info', note?: string): string {
  const t = TONE[tone];
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 0 0;">
  <tr><td bgcolor="${t.soft}" style="background-color:${t.soft};border-radius:12px;padding:14px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td style="font-size:14px;font-weight:600;color:${C.body};">${label}${note ? `<div style="font-size:12.5px;font-weight:400;color:${C.muted};padding-top:2px;">${note}</div>` : ''}</td>
      <td align="right" style="font-size:20px;font-weight:700;color:${t.fg};white-space:nowrap;padding-left:8px;">${valueHtml}</td>
    </tr></table>
  </td></tr>
</table>`;
}

export function notice(tone: Tone, title: string, html: string): string {
  const t = TONE[tone];
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0 0;">
  <tr><td bgcolor="${t.soft}" style="background-color:${t.soft};border:1px solid ${t.line};border-radius:12px;padding:14px 16px;">
    <div style="font-size:14px;font-weight:700;color:${t.fg};padding-bottom:4px;">${title}</div>
    <div style="font-size:14px;line-height:1.7;color:${C.body};">${html}</div>
  </td></tr>
</table>`;
}

/** ปุ่มกดแบบ bulletproof — เต็มความกว้างบนมือถือ สูงสุด 380px บนจอกว้าง */
export function button(href: string, label: string, tone: 'brand' | 'danger' | 'online' = 'brand', showLink = true): string {
  const bg = tone === 'danger' ? TONE.danger.fg : tone === 'online' ? TONE.online.fg : C.brand;
  const url = esc(href);
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0 0;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:380px;">
      <tr><td bgcolor="${bg}" style="background-color:${bg};border-radius:12px;text-align:center;">
        <a href="${url}" target="_blank" style="display:block;padding:15px 20px;font-family:${FONT};font-size:16px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;">${label}</a>
      </td></tr>
    </table>
  </td></tr>
  ${showLink ? `<tr><td align="center" style="padding-top:10px;font-size:12.5px;line-height:1.6;color:${C.muted};">
    หากกดปุ่มไม่ได้ ให้คัดลอกลิงก์นี้ไปเปิดในเบราว์เซอร์<br>
    <a href="${url}" style="color:${C.brand};word-break:break-all;">${url}</a>
  </td></tr>` : ''}
</table>`;
}

export function steps(list: string[]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${list
    .map(
      (s, i) => `<tr>
      <td width="34" valign="top" style="width:34px;padding:10px 0;">
        <div style="width:24px;height:24px;line-height:24px;border-radius:999px;background-color:${C.brand};color:#ffffff;font-size:12.5px;font-weight:700;text-align:center;">${i + 1}</div>
      </td>
      <td valign="top" style="padding:11px 0;font-size:14px;line-height:1.65;color:${C.body};">${s}</td>
    </tr>`
    )
    .join('')}</table>`;
}

export function bullets(list: string[]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${list
    .map(
      (s) => `<tr><td width="16" valign="top" style="width:16px;padding:3px 0;color:${C.faint};font-size:14px;line-height:1.7;">•</td><td style="padding:3px 0;font-size:14px;line-height:1.7;color:${C.body};">${s}</td></tr>`
    )
    .join('')}</table>`;
}

/** การ์ดสีเข้มแสดงรหัสสำคัญ เช่น รหัสสมาชิก รหัสการลงทะเบียน */
export function codeCard({ label, code, sub, tone = 'brand' }: { label: string; code: string; sub?: string; tone?: 'brand' | 'online' }): string {
  const [from, to, bg, labelColor, codeColor] =
    tone === 'online'
      ? ['#0284c7', '#075985', '#0369a1', '#bae6fd', '#ffffff']
      : [C.brand, C.navy, C.navy, '#a5b4fc', C.green];
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0 0;">
  <tr><td bgcolor="${bg}" style="background-color:${bg};background-image:linear-gradient(135deg,${from} 0%,${to} 100%);border-radius:14px;padding:18px;">
    <div style="font-size:12.5px;color:${labelColor};">${label}</div>
    <div style="font-family:${MONO};font-size:26px;font-weight:700;letter-spacing:3px;color:${codeColor};line-height:1.3;word-break:break-all;">${esc(code)}</div>
    ${sub ? `<div style="font-size:14px;font-weight:600;color:#ffffff;padding-top:4px;">${sub}</div>` : ''}
  </td></tr>
</table>`;
}

/** บัตรเข้างาน: แถบหัว + รอยปรุ + QR */
export function ticket({ qrUrl, eyebrow, title, sub, name, code, codeLabel = 'รหัสบัตร', meta }: {
  qrUrl?: string; eyebrow: string; title: string; sub?: string; name: string; code: string; codeLabel?: string; meta?: string;
}): string {
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0 0;">
  <tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:380px;border-collapse:separate;">
    <tr><td bgcolor="${C.brand}" style="background-color:${C.brand};background-image:linear-gradient(135deg,${C.brand} 0%,${C.navy} 100%);border-radius:18px 18px 0 0;padding:20px 20px 16px 20px;text-align:center;">
      <div style="font-size:12px;font-weight:600;letter-spacing:1px;color:#a5b4fc;">${eyebrow}</div>
      <div style="font-size:19px;line-height:1.35;font-weight:700;color:#ffffff;padding-top:4px;">${title}</div>
      ${sub ? `<div style="font-size:14px;line-height:1.5;color:#c7d2fe;padding-top:2px;">${sub}</div>` : ''}
    </td></tr>
    <tr><td bgcolor="${C.navy}" style="background-color:${C.navy};padding:0;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
        <td width="12" bgcolor="${C.white}" style="width:12px;height:24px;background-color:${C.white};border-radius:0 12px 12px 0;font-size:0;line-height:0;">&nbsp;</td>
        <td style="border-top:2px dashed #3b4f9e;font-size:0;line-height:0;">&nbsp;</td>
        <td width="12" bgcolor="${C.white}" style="width:12px;height:24px;background-color:${C.white};border-radius:12px 0 0 12px;font-size:0;line-height:0;">&nbsp;</td>
      </tr></table>
    </td></tr>
    <tr><td bgcolor="${C.navy}" style="background-color:${C.navy};border-radius:0 0 18px 18px;padding:6px 20px 22px 20px;text-align:center;">
      ${qrUrl ? `<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#ffffff" style="background-color:#ffffff;border-radius:14px;padding:12px;">
        <img src="${esc(qrUrl)}" width="200" height="200" alt="QR Code สำหรับเช็คอิน รหัส ${esc(code)}" style="display:block;width:200px;height:200px;border:0;">
      </td></tr></table>` : ''}
      <div style="font-size:12px;color:#a5b4fc;padding-top:14px;">${codeLabel}</div>
      <div style="font-family:${MONO};font-size:26px;font-weight:700;letter-spacing:4px;color:${C.green};line-height:1.3;word-break:break-all;">${esc(code)}</div>
      <div style="font-size:16px;font-weight:700;color:#ffffff;padding-top:8px;">${esc(name)}</div>
      ${meta ? `<div style="font-size:13px;color:#c7d2fe;padding-top:2px;">${meta}</div>` : ''}
    </td></tr>
  </table>
  </td></tr>
</table>`;
}

export function otpBox(code: string, minutes: number): string {
  return `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0 0;">
  <tr><td bgcolor="${C.brandSoft}" style="background-color:${C.brandSoft};border:1px solid ${C.brandLine};border-radius:14px;padding:20px 12px;text-align:center;">
    <div style="font-size:13px;color:${C.muted};">รหัสยืนยันตัวตนชั่วคราว</div>
    <div style="font-family:${MONO};font-size:38px;font-weight:700;letter-spacing:10px;color:${C.navy};line-height:1.25;padding:6px 0 4px 10px;">${esc(code)}</div>
    <div style="font-size:13px;font-weight:600;color:${TONE.danger.fg};">ใช้ได้ภายใน ${minutes} นาที และใช้ได้ครั้งเดียว</div>
  </td></tr>
</table>`;
}

export const paragraph = (html: string) => `<p style="margin:20px 0 0 0;font-size:14.5px;line-height:1.7;color:${C.body};">${html}</p>`;
