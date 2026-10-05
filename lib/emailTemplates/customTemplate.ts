import { renderBaseEmailLayout } from './baseLayout';
import { C, esc, type EmailLayoutContext } from './components';

export interface CustomBroadcastEmailOptions {
  subject: string;
  recipientName?: string;
  rawHtmlContent: string;
  associationNameTh?: string;
  associationNameEn?: string;
  /** ชื่องานเมื่อส่งถึงผู้เข้าร่วมประชุม (แสดงส่วนหัวแบบงานประชุม) */
  meetingName?: string;
  layout?: EmailLayoutContext;
}

export function renderCustomBroadcastEmail(options: CustomBroadcastEmailOptions): string {
  // ข้อความธรรมดา: แบ่งย่อหน้าตามบรรทัดว่าง
  let formattedContent = options.rawHtmlContent;
  if (!formattedContent.includes('<p>') && !formattedContent.includes('<div>') && !formattedContent.includes('<table')) {
    formattedContent = formattedContent
      .split('\n\n')
      .map((p) => `<p style="margin:0 0 16px 0;font-size:15px;line-height:1.75;color:${C.body};">${p.replace(/\n/g, '<br/>')}</p>`)
      .join('');
  }

  const content = `
    ${options.recipientName ? `<p style="margin:0 0 18px 0;font-size:15px;line-height:1.7;color:${C.body};">เรียน <strong style="color:${C.ink};">${esc(options.recipientName)}</strong></p>` : ''}
    <div style="font-size:15px;line-height:1.75;color:${C.body};">${formattedContent}</div>
  `;

  const hasEvent = Boolean(options.layout?.event || options.meetingName);
  return renderBaseEmailLayout({
    title: options.subject,
    preheader: options.subject,
    contentHtml: content,
    layout: options.layout,
    eventName: options.meetingName,
    hero: hasEvent ? 'event' : 'assoc',
    tagline: 'ข่าวสารจากสมาคม',
    associationNameTh: options.associationNameTh,
    associationNameEn: options.associationNameEn,
  });
}
