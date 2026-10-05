import { renderBaseEmailLayout } from './baseLayout';
import { C, MONO, bullets, card, esc, formatTimeLabel, intro, keep, kv, notice, steps, ticket, type EmailLayoutContext } from './components';

// บัตรเข้างานรายหลักสูตร: 1 อีเมลต่อ 1 บัตร (1 หลักสูตร 1 วัน) เพื่อให้ผู้เข้าร่วมแสดง QR ได้ถูกใบ

export interface EventPassEmailOptions {
  recipientName: string;
  meetingName: string;
  programName: string;
  dateLabel: string; // วันที่แบบไทยเต็ม เช่น วันอังคารที่ 20 ตุลาคม 2569
  timeLabel?: string;
  location?: string;
  passCode: string;
  qrCodeUrl: string;
  /** บัตรทั้งหมดของผู้เข้าร่วม (แสดงเป็นรายการ ให้รู้ว่าจะได้รับอีเมลแยกของแต่ละวัน) */
  allPasses?: Array<{ dateLabel: string; programName: string; current: boolean }>;
  layout?: EmailLayoutContext;
}

export function renderEventPassEmail(o: EventPassEmailOptions): string {
  const program = esc(o.programName);
  const date = esc(o.dateLabel);
  const time = formatTimeLabel(o.timeLabel) || o.layout?.event?.time;
  const location = o.location || o.layout?.event?.location;
  const code = esc(o.passCode);

  const others =
    o.allPasses && o.allPasses.length > 1
      ? card(
          `บัตรทั้งหมดของท่าน ${o.allPasses.length} ใบ`,
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${o.allPasses
            .map((p, i, a) => `<tr>
          <td style="padding:10px 16px;${i < a.length - 1 ? `border-bottom:1px solid ${C.lineSoft};` : ''}${p.current ? `background-color:${C.brandSoft};` : ''}">
            <div style="font-size:13px;color:${p.current ? C.brand : C.muted};font-weight:${p.current ? 700 : 400};">${esc(p.dateLabel)}${p.current ? ' · ฉบับนี้' : ''}</div>
            <div style="font-size:15px;font-weight:${p.current ? 700 : 600};color:${p.current ? C.brand : C.ink};">${esc(p.programName)}</div>
          </td></tr>`)
            .join('')}</table>
          <div style="padding:10px 16px 14px 16px;font-size:13px;line-height:1.6;color:${C.muted};">บัตรของแต่ละรายการจะส่งเป็นอีเมลแยกก่อนวันจัดรายการนั้น กรุณาใช้บัตรให้ตรงกับรายการและวันที่</div>`,
          { pad: false }
        )
      : '';

  const content = `
    ${intro({ chip: 'บัตรเข้างาน', title: program, lead: `<strong style="color:${C.ink};">${date}</strong>${time ? ` · <span style="white-space:nowrap;">${esc(time)}</span>` : ''}<br>เรียน คุณ<strong style="color:${C.ink};">${esc(o.recipientName)}</strong> กรุณาแสดง QR Code นี้แก่เจ้าหน้าที่ ณ จุดลงทะเบียน` })}
    ${ticket({ qrUrl: o.qrCodeUrl, eyebrow: 'บัตรเข้างาน · ใช้ได้ 1 ครั้ง', title: program, sub: date, name: o.recipientName, code: o.passCode })}
    ${card('วิธีเช็คอิน', steps([
      `ไปที่จุดลงทะเบียนของ <strong>${program}</strong> ในวันที่ ${date}`,
      'เปิดอีเมลนี้ หรือบันทึกภาพหน้าจอ QR Code ไว้ล่วงหน้า',
      'ยื่น QR Code ให้เจ้าหน้าที่สแกน เมื่อเช็คอินสำเร็จ เจ้าหน้าที่จะแจ้งชื่อและรายการของท่าน',
      `หากสแกนไม่ได้ แจ้งรหัสบัตร <strong style="font-family:${MONO};letter-spacing:1px;">${code}</strong> หรือชื่อ-นามสกุลแก่เจ้าหน้าที่`,
    ]))}
    ${notice('warn', 'เงื่อนไขการใช้บัตร', bullets([
      `ใช้เข้าร่วม <strong>${program}</strong> วันที่ ${date} เท่านั้น`,
      'สแกนได้ 1 ครั้ง กรุณาอย่าส่งต่อให้ผู้อื่น',
      'รายการอื่นหรือวันอื่นใช้บัตรของรายการนั้น ซึ่งส่งเป็นอีเมลแยก',
    ]))}
    ${card('ข้อมูลการเข้าร่วม', kv([
      ['หลักสูตร', program],
      ['วันที่', date],
      time ? ['เวลา', esc(time)] : null,
      location ? ['สถานที่', keep(esc(location))] : null,
      ['ชื่องาน', esc(o.meetingName)],
    ]))}
    ${others}
  `;

  return renderBaseEmailLayout({
    title: `บัตรเข้างาน ${o.programName} ${o.dateLabel}`,
    preheader: `บัตรเข้างาน ${o.programName} ${o.dateLabel} รหัส ${o.passCode}`,
    contentHtml: content,
    layout: o.layout,
    eventName: o.meetingName,
  });
}
