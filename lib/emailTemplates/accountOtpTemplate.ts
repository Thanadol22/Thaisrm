import { renderBaseEmailLayout } from './baseLayout';
import { C, esc, intro, otpBox, paragraph, type EmailLayoutContext } from './components';

/** login = เข้าสู่ระบบ (ขอใหม่ทุกครั้ง), email_change = ยืนยันอีเมลใหม่ของสมาชิก, replay = เข้าชมวิดีโอย้อนหลัง */
export type AccountOtpPurpose = 'login' | 'email_change' | 'replay';

export interface AccountOtpEmailOptions {
  otpCode: string;
  purpose: AccountOtpPurpose;
  /** ชื่อสมาชิก หรือชื่อบริษัท */
  recipientName: string;
  /** เลขสมาชิก (ไม่มีสำหรับบริษัท) */
  memberNo?: string;
  /** ชื่อการประชุม (ใช้กับ replay) */
  meetingName?: string;
  expiresInMinutes?: number;
  layout?: EmailLayoutContext;
}

const PURPOSE_TEXT: Record<AccountOtpPurpose, { title: string; lead: string; subject: string }> = {
  login: {
    title: 'รหัสเข้าสู่ระบบ',
    lead: 'ท่านขอเข้าสู่ระบบหน้าบัญชี กรุณากรอกรหัสด้านล่างในหน้าจอที่เปิดอยู่ ทุกครั้งที่เข้าสู่ระบบจะได้รับรหัสใหม่ทางอีเมล',
    subject: 'รหัสเข้าสู่ระบบ',
  },
  email_change: {
    title: 'ยืนยันอีเมลใหม่',
    lead: 'ท่านขอเปลี่ยนอีเมลสำหรับเข้าสู่ระบบมาเป็นอีเมลนี้ กรุณากรอกรหัสด้านล่างในหน้าจอที่เปิดอยู่เพื่อยืนยัน',
    subject: 'รหัสยืนยันการเปลี่ยนอีเมล',
  },
  replay: {
    title: 'รหัสเข้าชมวิดีโอย้อนหลัง',
    lead: 'ท่านขอเข้าชมวิดีโอย้อนหลังของการประชุม กรุณากรอกรหัสด้านล่างในหน้าจอที่เปิดอยู่ วิดีโอสำหรับสมาชิกที่ลงทะเบียนเท่านั้น กรุณาไม่เผยแพร่ต่อ',
    subject: 'รหัสเข้าชมวิดีโอย้อนหลัง',
  },
};

export const accountOtpSubject = (purpose: AccountOtpPurpose, otpCode: string) => `${PURPOSE_TEXT[purpose].subject}: ${otpCode}`;

export function renderAccountOtpEmail(options: AccountOtpEmailOptions): string {
  const { otpCode, purpose, recipientName, memberNo, meetingName, expiresInMinutes = 10 } = options;
  const text = PURPOSE_TEXT[purpose];
  const who =
    purpose === 'replay'
      ? `เรียน คุณ<strong style="color:${C.ink};">${esc(recipientName)}</strong>${
          meetingName ? `<br>การประชุม <strong style="color:${C.ink};">${esc(meetingName)}</strong>` : ''
        }`
      : memberNo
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
    tagline: purpose === 'replay' ? 'วิดีโอย้อนหลัง' : memberNo ? 'ระบบข้อมูลสมาชิก' : 'ระบบบริษัท',
  });
}
