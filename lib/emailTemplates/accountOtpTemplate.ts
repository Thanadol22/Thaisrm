import { renderBaseEmailLayout } from './baseLayout';
import { C, esc, intro, otpBox, paragraph, type EmailLayoutContext } from './components';

/** setup = เข้าสู่ระบบครั้งแรก, reset = ลืมรหัสผ่าน, email_change = ยืนยันอีเมลใหม่ของสมาชิก */
export type AccountOtpPurpose = 'setup' | 'reset' | 'email_change';

export interface AccountOtpEmailOptions {
  otpCode: string;
  purpose: AccountOtpPurpose;
  /** ชื่อสมาชิก หรือชื่อบริษัท */
  recipientName: string;
  /** เลขสมาชิก (ไม่มีสำหรับบริษัท) */
  memberNo?: string;
  expiresInMinutes?: number;
  layout?: EmailLayoutContext;
}

const PURPOSE_TEXT: Record<AccountOtpPurpose, { title: string; lead: string; subject: string }> = {
  setup: {
    title: 'รหัสยืนยันสำหรับเข้าสู่ระบบครั้งแรก',
    lead: 'ท่านเข้าสู่ระบบเป็นครั้งแรก กรุณากรอกรหัสด้านล่างในหน้าจอที่เปิดอยู่ แล้วตั้งรหัสผ่านสำหรับเข้าสู่ระบบครั้งถัดไป',
    subject: 'รหัสยืนยันสำหรับเข้าสู่ระบบครั้งแรก',
  },
  reset: {
    title: 'รหัสยืนยันสำหรับตั้งรหัสผ่านใหม่',
    lead: 'ท่านขอตั้งรหัสผ่านใหม่ กรุณากรอกรหัสด้านล่างในหน้าจอที่เปิดอยู่ แล้วตั้งรหัสผ่านใหม่',
    subject: 'รหัสยืนยันสำหรับตั้งรหัสผ่านใหม่',
  },
  email_change: {
    title: 'ยืนยันอีเมลใหม่',
    lead: 'ท่านขอเปลี่ยนอีเมลสำหรับเข้าสู่ระบบมาเป็นอีเมลนี้ กรุณากรอกรหัสด้านล่างในหน้าจอที่เปิดอยู่เพื่อยืนยัน',
    subject: 'รหัสยืนยันการเปลี่ยนอีเมล',
  },
};

export const accountOtpSubject = (purpose: AccountOtpPurpose, otpCode: string) => `${PURPOSE_TEXT[purpose].subject}: ${otpCode}`;

export function renderAccountOtpEmail(options: AccountOtpEmailOptions): string {
  const { otpCode, purpose, recipientName, memberNo, expiresInMinutes = 10 } = options;
  const text = PURPOSE_TEXT[purpose];
  const who = memberNo
    ? `เรียน คุณ<strong style="color:${C.ink};">${esc(recipientName)}</strong> เลขที่สมาชิก <strong style="color:${C.ink};">${esc(memberNo)}</strong>`
    : `เรียน ผู้ติดต่อของ <strong style="color:${C.ink};">${esc(recipientName)}</strong>`;

  const content = `
    ${intro({ tone: 'info', chip: 'รหัสยืนยันตัวตน', title: text.title, lead: `${who}<br>${text.lead}` })}
    ${otpBox(otpCode, expiresInMinutes)}
    ${paragraph(`<span style="color:${C.muted};font-size:13.5px;">หากท่านไม่ได้ขอรหัสนี้ ไม่ต้องดำเนินการใดๆ บัญชีของท่านยังปลอดภัย</span>`)}
  `;

  return renderBaseEmailLayout({
    title: text.title,
    preheader: `รหัสยืนยันตัวตน ${otpCode} ใช้ได้ภายใน ${expiresInMinutes} นาที`,
    contentHtml: content,
    layout: options.layout,
    hero: 'assoc',
    tagline: memberNo ? 'ระบบข้อมูลสมาชิก' : 'ระบบบริษัท',
  });
}
