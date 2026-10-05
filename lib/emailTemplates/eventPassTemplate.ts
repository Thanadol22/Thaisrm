import { renderBaseEmailLayout } from './baseLayout';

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
}

function esc(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function renderEventPassEmail(o: EventPassEmailOptions): string {
  const rows: Array<[string, string]> = [
    ['หลักสูตร', esc(o.programName)],
    ['วันที่', esc(o.dateLabel)],
  ];
  if (o.timeLabel) rows.push(['เวลา', esc(o.timeLabel)]);
  if (o.location) rows.push(['สถานที่', esc(o.location)]);
  rows.push(['ชื่องาน', esc(o.meetingName)]);

  const otherPasses =
    o.allPasses && o.allPasses.length > 1
      ? `
    <div class="info-card">
      <div style="font-size: 13px; font-weight: 800; color: #0026b3; margin-bottom: 8px;">รายการที่ท่านลงทะเบียนแบบออนไซต์ ${o.allPasses.length} รายการ</div>
      <p style="font-size: 12.5px; color: #64748b; margin: 0 0 8px 0; line-height: 1.5;">บัตรของแต่ละรายการจะส่งเป็นอีเมลแยกฉบับก่อนวันจัดรายการนั้น กรุณาใช้บัตรให้ตรงกับรายการและวันที่</p>
      <table width="100%" cellpadding="0" cellspacing="0">
        ${o.allPasses
          .map(
            (p) => `
          <tr>
            <td style="padding: 5px 0; font-size: 13.5px; color: ${p.current ? '#0026b3' : '#475569'}; font-weight: ${p.current ? '800' : '500'};">
              ${p.current ? '▶ ' : ''}${esc(p.dateLabel)}
            </td>
            <td style="padding: 5px 0; font-size: 13.5px; text-align: right; color: ${p.current ? '#0026b3' : '#475569'}; font-weight: ${p.current ? '800' : '500'};">
              ${esc(p.programName)}${p.current ? ' (ฉบับนี้)' : ''}
            </td>
          </tr>`
          )
          .join('')}
      </table>
    </div>`
      : '';

  const content = `
    <div style="text-align: center; margin-bottom: 20px;">
      <span class="badge-success">บัตรเข้างาน</span>
      <h2 style="color: #0026b3; margin: 14px 0 4px 0; font-size: 24px; font-weight: 900; line-height: 1.3;">
        ${esc(o.programName)}
      </h2>
      <p style="color: #0f172a; font-size: 16px; font-weight: 800; margin: 0 0 6px 0;">${esc(o.dateLabel)}</p>
      <p style="color: #64748b; font-size: 14px; margin: 0;">
        เรียน คุณ <strong>${esc(o.recipientName)}</strong> กรุณาแสดง QR Code นี้แก่เจ้าหน้าที่ ณ จุดลงทะเบียน
      </p>
    </div>

    <div class="m-pad" style="background: linear-gradient(135deg, #0026b3 0%, #001768 100%); border-radius: 16px; padding: 24px; color: #ffffff; text-align: center; margin: 20px 0;">
      <div style="font-size: 15px; font-weight: 800; color: #ffffff; margin-bottom: 2px;">${esc(o.programName)}</div>
      <div style="font-size: 13px; color: #bfdbfe; margin-bottom: 16px;">${esc(o.dateLabel)}</div>

      <div style="background-color: #ffffff; padding: 16px; border-radius: 12px; display: inline-block; margin-bottom: 14px;">
        <img src="${o.qrCodeUrl}" alt="QR Code ${esc(o.passCode)}" style="width: 200px; height: 200px; display: block;" />
      </div>

      <div style="font-size: 12px; color: #cbd5e1;">รหัสบัตร</div>
      <div style="font-size: 30px; font-weight: 900; letter-spacing: 6px; color: #4ade80; font-family: monospace;">${esc(o.passCode)}</div>
      <div style="font-size: 15px; font-weight: 700; color: #ffffff; margin-top: 8px;">${esc(o.recipientName)}</div>
    </div>

    <div class="info-card">
      <div style="font-size: 13px; font-weight: 800; color: #0026b3; margin-bottom: 10px;">วิธีเช็คอินเข้างาน</div>
      <table width="100%" cellpadding="0" cellspacing="0">
        ${[
          `ไปที่จุดลงทะเบียนของ <strong>${esc(o.programName)}</strong> ในวันที่ ${esc(o.dateLabel)}`,
          'เปิดอีเมลฉบับนี้ หรือบันทึกภาพหน้าจอ QR Code ไว้ล่วงหน้า',
          'ยื่น QR Code ให้เจ้าหน้าที่สแกน เมื่อเช็คอินสำเร็จ เจ้าหน้าที่จะแจ้งชื่อและรายการของท่าน',
          `หากสแกนไม่ได้ แจ้งรหัสบัตร <strong style="font-family: monospace; letter-spacing: 2px;">${esc(o.passCode)}</strong> หรือชื่อ-นามสกุลของท่านแก่เจ้าหน้าที่`,
        ]
          .map(
            (step, i) => `
          <tr>
            <td style="width: 28px; padding: 6px 0; vertical-align: top;">
              <span style="display: inline-block; width: 20px; height: 20px; line-height: 20px; border-radius: 9999px; background-color: #0026b3; color: #ffffff; font-size: 12px; font-weight: 800; text-align: center;">${i + 1}</span>
            </td>
            <td style="padding: 6px 0; font-size: 14px; color: #334155; line-height: 1.6;">${step}</td>
          </tr>`
          )
          .join('')}
      </table>
    </div>

    <div style="background-color: #fffbeb; border-left: 4px solid #f59e0b; padding: 14px 18px; border-radius: 0 8px 8px 0; margin: 16px 0;">
      <p style="font-size: 13.5px; color: #78350f; margin: 0; line-height: 1.7;">
        • บัตรนี้ใช้เข้าร่วม <strong>${esc(o.programName)}</strong> วันที่ <strong>${esc(o.dateLabel)}</strong> เท่านั้น<br>
        • สแกนได้ 1 ครั้ง กรุณาอย่าส่งต่อให้ผู้อื่น<br>
        • รายการอื่นหรือวันอื่นใช้บัตรของรายการนั้น ซึ่งจะส่งเป็นอีเมลแยก
      </p>
    </div>

    <div class="info-card">
      <div style="font-size: 13px; font-weight: 800; color: #0026b3; margin-bottom: 10px;">ข้อมูลการเข้าร่วม</div>
      <table width="100%" cellpadding="0" cellspacing="0">
        ${rows
          .map(
            ([label, value], i) => `
          <tr${i < rows.length - 1 ? ' style="border-bottom: 1px dashed #e2e8f0;"' : ''}>
            <td class="kv-label" style="padding: 8px 0; color: #64748b; font-size: 14px; vertical-align: top;">${label}</td>
            <td class="kv-value" style="padding: 8px 0; text-align: right; font-weight: 700; color: #0f172a; font-size: 14px;">${value}</td>
          </tr>`
          )
          .join('')}
      </table>
    </div>
    ${otherPasses}
  `;

  return renderBaseEmailLayout({
    title: `บัตรเข้างาน ${o.programName} ${o.dateLabel}`,
    preheader: `บัตรเข้างาน ${o.programName} ${o.dateLabel} รหัส ${o.passCode}`,
    contentHtml: content,
  });
}
