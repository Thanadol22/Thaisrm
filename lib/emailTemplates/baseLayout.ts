/**
 * Base HTML Layout for TSRM Email Templates
 * ส่วนหัว: โลโก้ + ข้อมูลงานประชุม (หรือชื่อสมาคม) · ส่วนท้าย: แถบไล่สีเดียวกับส่วนหัว + ช่องทางติดต่อ
 * ออกแบบจากจอมือถือก่อน และใช้ table + inline style เพื่อให้แสดงผลได้ใน Gmail, Apple Mail, Outlook
 */

import {
  C,
  FONT,
  DEFAULT_ASSOCIATION,
  assocNameHtml,
  esc,
  eventTitleHtml,
  keep,
  type EmailEventHeader,
  type EmailLayoutContext,
} from './components';

export type { EmailLayoutContext, EmailEventHeader } from './components';

export interface BaseLayoutOptions {
  title: string;
  preheader?: string;
  contentHtml: string;
  /** ข้อมูลจริงจากระบบ (สมาคม งานประชุม โดเมนรูปภาพ) */
  layout?: EmailLayoutContext;
  /** event = ส่วนหัวแสดงข้อมูลงานประชุม, assoc = ส่วนหัวแสดงชื่อสมาคม */
  hero?: 'event' | 'assoc';
  /** ป้ายใต้ชื่อสมาคม เมื่อใช้ส่วนหัวแบบสมาคม */
  tagline?: string;
  /** ชื่องานสำรอง เมื่อไม่มีข้อมูลงานจากระบบ */
  eventName?: string;
  /** วันที่จัดงานสำรอง (ข้อความที่โค้ดส่งมา) เมื่อไม่มีข้อมูลงานจากระบบ */
  eventDate?: string;
  associationNameTh?: string;
  associationNameEn?: string;
  contactEmail?: string;
  websiteUrl?: string;
}

const BAND_STYLE = (pad: string) =>
  `bgcolor="${C.brandSoft}" style="background-color:${C.brandSoft};background-image:linear-gradient(115deg,#f4f6ff 0%,#e4eaff 58%,#fbe7f0 100%);padding:${pad};`;

const pill = (text: string, size = 12.5) =>
  `<span class="hero-pill" style="display:inline-block;background-color:${C.navy};color:${C.white};font-family:${FONT};font-size:${size}px;font-weight:600;line-height:1;padding:7px 12px;border-radius:999px;white-space:nowrap;">${text}</span>`;

const logoCell = (logoUrl: string, size: number, cls: string, alt: string) => `
    <td class="${cls}" width="${size}" valign="middle" style="width:${size}px;padding-right:12px;">
      <img src="${logoUrl}" width="${size}" alt="${esc(alt)}" style="display:block;width:${size}px;height:auto;border:0;font-family:${FONT};font-size:13px;font-weight:700;line-height:1.2;color:${C.navy};">
    </td>`;

function heroEvent(logoUrl: string, alt: string, event: EmailEventHeader): string {
  const meta = [
    event.time ? `<span style="white-space:nowrap;">เวลา ${esc(event.time)}</span>` : '',
    event.location ? keep(esc(event.location)) : '',
  ].filter(Boolean).join('<br>');
  return `
<tr><td class="hero" ${BAND_STYLE('20px 16px')}border-bottom:1px solid ${C.brandLine};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    ${logoCell(logoUrl, 56, 'hero-logo', alt)}
    <td valign="middle">
      <div class="hero-title" style="font-family:${FONT};font-size:27px;line-height:1.1;font-weight:700;color:${C.navy};letter-spacing:-0.5px;">${eventTitleHtml(event.name)}</div>
      ${event.dateRange ? `<div style="padding-top:10px;">${pill(esc(event.dateRange))}</div>` : ''}
      ${meta ? `<div class="hero-venue" style="font-family:${FONT};font-size:12.5px;line-height:1.6;color:${C.body};padding-top:8px;">${meta}</div>` : ''}
    </td>
  </tr></table>
</td></tr>`;
}

function heroAssoc(logoUrl: string, nameTh: string, nameEn: string, tagline?: string): string {
  return `
<tr><td class="hero" ${BAND_STYLE('20px 16px')}border-bottom:1px solid ${C.brandLine};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    ${logoCell(logoUrl, 64, 'hero-logo', 'TSRM')}
    <td valign="middle">
      <div class="hero-assoc" style="font-family:${FONT};font-size:18px;line-height:1.35;font-weight:700;color:${C.navy};">${assocNameHtml(nameTh)}</div>
      <div style="font-family:${FONT};font-size:12.5px;line-height:1.4;color:${C.body};padding-top:2px;">${keep(esc(nameEn))}</div>
      ${tagline ? `<div style="padding-top:9px;">${pill(esc(tagline))}</div>` : ''}
    </td>
  </tr></table>
</td></tr>`;
}

function footerBand(logoUrl: string, nameTh: string, nameEn: string, email: string, memberEmail: string, website: string): string {
  const link = (href: string, text: string) =>
    `<a href="${esc(href)}" style="color:${C.brand};text-decoration:none;font-weight:600;white-space:nowrap;">${esc(text)}</a>`;
  const webLabel = website.replace(/^https?:\/\//, '').replace(/\/$/, '');
  return `
<tr><td class="foot" ${BAND_STYLE('18px 16px')}border-top:1px solid ${C.brandLine};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
    ${logoCell(logoUrl, 48, 'foot-logo', 'TSRM')}
    <td valign="middle">
      <div style="font-family:${FONT};font-size:14.5px;line-height:1.35;font-weight:700;color:${C.navy};">${assocNameHtml(nameTh)}</div>
      <div style="font-family:${FONT};font-size:12px;line-height:1.4;color:${C.body};padding-top:1px;">${keep(esc(nameEn))}</div>
    </td>
  </tr></table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:14px;border-top:1px solid ${C.brandLine};">
    <tr><td style="padding-top:12px;font-family:${FONT};font-size:13px;line-height:1.9;color:${C.body};">
      ${[
        email ? `<span style="white-space:nowrap;">ติดต่อสมาคม ${link(`mailto:${email}`, email)}</span>` : '',
        memberEmail && memberEmail !== email ? `<span style="white-space:nowrap;">เรื่องสมาชิก ${link(`mailto:${memberEmail}`, memberEmail)}</span>` : '',
        webLabel ? `<span style="white-space:nowrap;">เว็บไซต์ ${link(website, webLabel)}</span>` : '',
      ].filter(Boolean).join(`<span style="color:${C.faint};"> &nbsp;·&nbsp; </span>`)}
    </td></tr>
  </table>
</td></tr>`;
}

export function renderBaseEmailLayout(options: BaseLayoutOptions): string {
  const { title, preheader = '', contentHtml, layout, tagline, eventName, eventDate } = options;
  const assoc = { ...DEFAULT_ASSOCIATION, ...(layout?.association || {}) };
  const nameTh = options.associationNameTh || assoc.nameTh;
  const nameEn = options.associationNameEn || assoc.nameEn;
  const email = options.contactEmail || assoc.email;
  const website = options.websiteUrl || assoc.website;
  const logoUrl = `${(layout?.assetBaseUrl || '').replace(/\/$/, '')}/tsrm-logoPNG.png`;

  const event: EmailEventHeader | null = layout?.event || (eventName ? { name: eventName, dateRange: eventDate } : null);
  const useEvent = options.hero !== 'assoc' && Boolean(event);
  const hero = useEvent ? heroEvent(logoUrl, 'TSRM', event as EmailEventHeader) : heroAssoc(logoUrl, nameTh, nameEn, tagline);

  return `<!DOCTYPE html>
<html lang="th" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai:wght@400;600;700&family=IBM+Plex+Mono:wght@600;700&display=swap" rel="stylesheet">
<!--[if mso]><style>table,td,div,p,a,h1{font-family:Tahoma,Arial,sans-serif!important;}</style><![endif]-->
<style>
  body{margin:0;padding:0;width:100%!important;background-color:${C.canvas};-webkit-text-size-adjust:100%;}
  img{border:0;outline:none;text-decoration:none;}
  a{color:${C.brand};}
  .content img{max-width:100%;height:auto;}
  /* จอกว้าง (แท็บเล็ต/เดสก์ท็อป): ขยายระยะ ตัวอักษร และแสดงหัวข้อ/ค่าเป็นสองคอลัมน์ */
  @media only screen and (min-width:600px){
    .outer{padding:32px 24px!important;}
    .hero{padding:28px 32px!important;}
    .hero-logo{width:100px!important;padding-right:22px!important;}
    .hero-logo img{width:100px!important;}
    .hero-title{font-size:42px!important;}
    .hero-assoc{font-size:21px!important;}
    .hero-pill{font-size:14px!important;padding:8px 14px!important;}
    .hero-venue{font-size:13.5px!important;}
    .content{padding:32px 36px 36px 36px!important;}
    .foot{padding:22px 36px!important;}
    .h1{font-size:25px!important;}
    .kv-l{display:table-cell!important;width:36%;padding:11px 12px 11px 0!important;vertical-align:top;}
    .kv-v{display:table-cell!important;padding:11px 0!important;text-align:right;vertical-align:top;}
    .kv-b{border-bottom:1px solid ${C.lineSoft}!important;}
    .it-n{display:table-cell!important;padding:13px 12px 13px 16px!important;vertical-align:top;}
    .it-m{display:table-cell!important;padding:13px 16px 13px 0!important;text-align:right;vertical-align:top;white-space:nowrap;}
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:${C.canvas};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${C.canvas};">${esc(preheader || title)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.canvas}" style="background-color:${C.canvas};">
<tr><td class="outer" align="center" style="padding:12px 10px 24px 10px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background-color:${C.white};border-radius:18px;border:1px solid ${C.line};border-collapse:separate;overflow:hidden;font-family:${FONT};">
    ${hero}
    <tr><td class="content" style="padding:24px 18px 28px 18px;font-family:${FONT};color:${C.body};">
      ${contentHtml}
    </td></tr>
    ${footerBand(logoUrl, nameTh, nameEn, email, assoc.memberEmail, website)}
  </table>
</td></tr>
</table>
</body>
</html>`;
}
