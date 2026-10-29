import { renderBaseEmailLayout } from './baseLayout';
import { C, button, card, esc, greet, intro, kv, money, notice, paragraph, type EmailLayoutContext } from './components';
import { isGroupMembershipTicket } from '@/lib/slipKind';

export interface SlipRejectionEmailOptions {
  recipientName: string;
  meetingName: string;
  rejectionReason: string;
  resubmitUrl: string;
  ticketCode?: string;
  amount?: number;
  applicantEmail?: string;
  applicantPhone?: string;
  applicantWorkplace?: string;
  isCorporate?: boolean;
  companyName?: string;
  rejectType?: 'info' | 'slip';
  layout?: EmailLayoutContext;
}

export function renderSlipRejectionEmail(options: SlipRejectionEmailOptions): string {
  const isInfoMode = options.rejectType === 'info' || (options.rejectionReason?.includes('ข้อมูล') && !options.rejectionReason?.includes('สลิป'));
  const isCorporate = Boolean(options.isCorporate || isGroupMembershipTicket(options.ticketCode));
  // ใบสมัครสมาชิกไม่ผูกกับงานประชุม ใช้ส่วนหัวแบบสมาคม
  const isMembership = Boolean(options.ticketCode?.startsWith('MEM')) || (options.meetingName || '').startsWith('การสมัครสมาชิก');

  const headingText = isInfoMode ? 'กรุณาตรวจสอบและแก้ไข|ข้อมูลการลงทะเบียน' : 'กรุณาแนบหลักฐาน|การโอนเงินใหม่';
  const lead = isInfoMode
    ? `เจ้าหน้าที่พบว่าข้อมูลบางส่วนของรายการ ${esc(options.meetingName)} ยังไม่ถูกต้อง กรุณาแก้ไขเพื่อให้การลงทะเบียนเสร็จสมบูรณ์`
    : `เจ้าหน้าที่ตรวจสอบแล้วพบว่าสลิปของรายการ ${esc(options.meetingName)} ยังใช้ยืนยันการชำระเงินไม่ได้`;
  const howTo = isInfoMode
    ? isCorporate
      ? 'แบบฟอร์มจะแสดงรายชื่อและข้อมูลองค์กรเดิมทั้งหมด แก้ไขเฉพาะส่วนที่ไม่ถูกต้องแล้วกดบันทึก ระบบจะบันทึกทับรายการเดิม ไม่สร้างรายการใหม่'
      : 'แบบฟอร์มจะแสดงข้อมูลเดิมทั้งหมด แก้ไขเฉพาะส่วนที่ไม่ถูกต้องแล้วกดบันทึก ระบบจะบันทึกทับรายการเดิม <strong>ไม่ต้องแนบสลิปใหม่</strong>'
    : 'กดปุ่มด้านล่างเพื่ออัปโหลดภาพสลิปใหม่ ท่านไม่ต้องกรอกข้อมูลการลงทะเบียนซ้ำ';
  const buttonText = isInfoMode
    ? isCorporate ? 'แก้ไขรายชื่อและข้อมูลกลุ่ม' : 'แก้ไขข้อมูลการลงทะเบียน'
    : 'แนบสลิปการโอนเงินใหม่';

  const content = `
    ${intro({ tone: isInfoMode ? 'warn' : 'danger', chip: 'ต้องดำเนินการ', title: headingText, lead })}
    ${greet(isCorporate ? options.companyName || options.recipientName : options.recipientName)}
    ${notice(isInfoMode ? 'warn' : 'danger', isInfoMode ? 'สิ่งที่ต้องแก้ไข' : 'เหตุผลจากเจ้าหน้าที่', `“${esc(options.rejectionReason)}”`)}
    ${card('ข้อมูลเดิมที่ส่งมา', kv([
      ['รายการ', esc(options.meetingName)],
      options.ticketCode ? ['รหัสอ้างอิง', esc(options.ticketCode), { color: C.brand, mono: true }] : null,
      isCorporate ? ['บริษัท', esc(options.companyName || options.recipientName)] : ['ชื่อ-นามสกุล', esc(options.recipientName)],
      options.applicantEmail ? [isCorporate ? 'อีเมลผู้ประสานงาน' : 'อีเมล', esc(options.applicantEmail)] : null,
      !isCorporate && options.applicantPhone ? ['เบอร์โทรศัพท์', esc(options.applicantPhone)] : null,
      !isCorporate && options.applicantWorkplace ? ['หน่วยงาน', esc(options.applicantWorkplace)] : null,
      options.amount !== undefined ? ['ยอดที่ต้องชำระ', money(options.amount), { color: C.brand }] : null,
    ]))}
    ${paragraph(howTo)}
    ${button(options.resubmitUrl, buttonText, isInfoMode ? 'brand' : 'danger')}
    ${paragraph(`<span style="color:${C.muted};font-size:13.5px;">หากมีข้อสงสัย ตอบกลับอีเมลนี้เพื่อติดต่อเจ้าหน้าที่สมาคมได้</span>`)}
  `;

  return renderBaseEmailLayout({
    title: `${isInfoMode ? 'แจ้งแก้ไขข้อมูลการลงทะเบียน' : 'แจ้งแนบสลิปการโอนเงินใหม่'} ${options.meetingName}`,
    preheader: `${headingText.replace(/\|/g, '')} เหตุผล: ${options.rejectionReason}`,
    contentHtml: content,
    layout: options.layout,
    eventName: isMembership ? undefined : options.meetingName,
    hero: isMembership ? 'assoc' : 'event',
    tagline: isMembership ? 'ระบบสมาชิก' : undefined,
  });
}
