import { renderBaseEmailLayout } from './baseLayout';
import { C, esc, intro, notice, otpBox, paragraph, type EmailLayoutContext } from './components';

export interface MemberOtpEmailOptions {
  otpCode: string;
  recipientName: string;
  memberNo: string;
  expiresInMinutes?: number;
  layout?: EmailLayoutContext;
}

export function renderMemberOtpEmail(options: MemberOtpEmailOptions): string {
  const { otpCode, recipientName, memberNo, expiresInMinutes = 10 } = options;

  const content = `
    ${intro({ tone: 'info', chip: 'รหัสยืนยันตัวตน', title: 'รหัสสำหรับเข้าสู่ระบบข้อมูลสมาชิก', lead: `เรียน คุณ<strong style="color:${C.ink};">${esc(recipientName)}</strong> เลขที่สมาชิก <strong style="color:${C.ink};">${esc(memberNo)}</strong><br>ท่านขอรหัสเพื่อตรวจสอบและแก้ไขข้อมูลสมาชิก กรุณากรอกรหัสด้านล่างในหน้าจอที่เปิดอยู่` })}
    ${otpBox(otpCode, expiresInMinutes)}
    ${notice('info', 'ปรับข้อมูลให้ครบถ้วน', 'หากข้อมูลบางส่วนยังว่าง เช่น เบอร์โทรศัพท์ สถานที่ทำงาน หรือวุฒิการศึกษา ท่านกรอกเพิ่มได้ทันทีหลังเข้าสู่ระบบ')}
    ${paragraph(`<span style="color:${C.muted};font-size:13.5px;">หากท่านไม่ได้ขอรหัสนี้ ไม่ต้องดำเนินการใดๆ บัญชีของท่านยังปลอดภัย</span>`)}
  `;

  return renderBaseEmailLayout({
    title: 'รหัสยืนยันตัวตนสำหรับระบบข้อมูลสมาชิก',
    preheader: `รหัสยืนยันตัวตน ${otpCode} ใช้ได้ภายใน ${expiresInMinutes} นาที`,
    contentHtml: content,
    layout: options.layout,
    hero: 'assoc',
    tagline: 'ระบบข้อมูลสมาชิก',
  });
}
