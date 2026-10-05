import { renderBaseEmailLayout } from './baseLayout';
import { C, MONO, bullets, card, esc, intro, notice, otpBox, type EmailLayoutContext } from './components';

export interface SponsorOtpEmailOptions {
  companyName: string;
  contactEmail: string;
  otpCode: string;
  expiresInMinutes?: number;
  couponCode?: string;
  remainingQuota?: number;
  totalQuota?: number;
  meetingName?: string;
  systemType?: 'membership' | 'registration';
  layout?: EmailLayoutContext;
}

export function renderSponsorOtpEmail(options: SponsorOtpEmailOptions): string {
  const {
    companyName,
    otpCode,
    expiresInMinutes = 10,
    couponCode,
    remainingQuota,
    totalQuota,
    meetingName = 'การประชุมวิชาการประจำปี TSRM',
    systemType = 'registration',
  } = options;

  const isMembership = systemType === 'membership';
  const company = `<strong style="color:${C.ink};">${esc(companyName)}</strong>`;
  const lead = isMembership
    ? `ท่านขอรหัสเพื่อเข้าสู่ระบบสมัครสมาชิกสมาคมแบบกลุ่มในนาม ${company} กรุณากรอกรหัสด้านล่างในหน้าจอที่เปิดอยู่`
    : `ท่านขอรหัสเพื่อเข้าสู่ระบบลงทะเบียนและจัดการสิทธิ์ของ ${company} สำหรับงาน ${esc(meetingName)}`;

  const hasQuota = typeof totalQuota === 'number' && totalQuota > 0;
  const remaining = Math.max(0, Number(remainingQuota) || 0);
  const pct = hasQuota ? Math.min(100, Math.round((remaining / (totalQuota as number)) * 100)) : 0;

  const couponHtml = !isMembership && couponCode
    ? `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 0 0;border:1px dashed ${C.brandLine};border-radius:14px;border-collapse:separate;">
      <tr><td style="padding:16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td style="font-size:13px;font-weight:700;color:${C.brand};">คูปองสิทธิ์ฟรีรอบนี้</td>
          ${hasQuota ? `<td align="right" style="font-size:13px;color:${C.muted};white-space:nowrap;">คงเหลือ <strong style="color:${C.ink};font-size:15px;">${remaining}</strong> / ${totalQuota} สิทธิ์</td>` : ''}
        </tr></table>
        <div style="font-family:${MONO};font-size:24px;font-weight:700;letter-spacing:3px;color:${C.navy};padding-top:8px;word-break:break-all;">${esc(couponCode)}</div>
        ${hasQuota ? `<div style="height:6px;background-color:${C.lineSoft};border-radius:999px;margin-top:10px;line-height:6px;font-size:0;"><div style="width:${pct}%;height:6px;background-color:${C.brand};border-radius:999px;font-size:0;line-height:6px;">&nbsp;</div></div>` : ''}
        <div style="font-size:12.5px;line-height:1.6;color:${C.muted};padding-top:8px;">รหัสคูปองสร้างใหม่ทุกครั้งที่ขอรหัสยืนยันตัวตน รหัสเดิมจะใช้ไม่ได้แล้ว</div>
      </td></tr>
    </table>`
    : !isMembership && hasQuota
    ? notice('warn', 'สิทธิ์คูปองครบแล้ว', `บริษัทของท่านใช้สิทธิ์ลงทะเบียนครบ ${totalQuota} สิทธิ์แล้ว จึงไม่มีรหัสคูปองในรอบนี้`)
    : '';

  const content = `
    ${intro({ tone: 'info', chip: 'รหัสยืนยันตัวตน', title: isMembership ? 'รหัสเข้าสู่ระบบสมัครสมาชิกแบบกลุ่ม' : 'รหัสเข้าสู่ระบบลงทะเบียนแบบกลุ่ม', lead })}
    ${otpBox(otpCode, expiresInMinutes)}
    ${couponHtml}
    ${card('ความปลอดภัย', bullets([
      'รหัสใช้ได้ครั้งเดียว และต้องขอใหม่ทุกครั้งที่เข้าสู่ระบบ',
      'ระบบออกจากระบบอัตโนมัติเมื่อไม่มีการใช้งานเกิน 5 นาที',
      'หากท่านไม่ได้ขอรหัสนี้ ไม่ต้องดำเนินการใดๆ',
    ]))}
  `;

  return renderBaseEmailLayout({
    title: isMembership ? 'รหัสเข้าสู่ระบบสมัครสมาชิกบริษัท' : 'รหัสเข้าสู่ระบบลงทะเบียนบริษัท',
    preheader: `รหัสยืนยันตัวตน ${otpCode} ใช้ได้ภายใน ${expiresInMinutes} นาที`,
    contentHtml: content,
    layout: options.layout,
    hero: isMembership ? 'assoc' : 'event',
    tagline: isMembership ? 'สมาชิกแบบกลุ่มบริษัท' : undefined,
    eventName: isMembership ? undefined : options.meetingName,
  });
}
