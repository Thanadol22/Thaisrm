/**
 * ประเภทบิล (payment_slips) — กฎกลางชุดเดียวสำหรับทุกหน้าและทุก API
 * บิลเก่าบางรายการไม่มีธง isGroup จึงดูจากรหัสบัตร (GRP- / MEMGRP) และข้อมูลใน selected_activities ประกอบ
 */

/** รหัสบัตรของบิลลงทะเบียนประชุมแบบกลุ่ม */
export function isGroupConferenceTicket(ticketCode: unknown): boolean {
  const code = String(ticketCode ?? '');
  return code.startsWith('GRP-') || code.startsWith('GRP_');
}

/** รหัสบัตรของบิลสมัครสมาชิกแบบกลุ่ม */
export function isGroupMembershipTicket(ticketCode: unknown): boolean {
  return String(ticketCode ?? '').startsWith('MEMGRP');
}

/** ข้อมูลบิลที่ใช้แยกประเภท รองรับทั้งแถวจากฐานข้อมูล (ticket_code) และข้อมูลที่หน้าแอดมินใช้ (ticketCode) */
export interface SlipKindInput {
  ticketCode?: string | null;
  ticket_code?: string | null;
  isGroupConference?: boolean | null;
  isGroupMembership?: boolean | null;
  /** selected_activities ที่แปลงแล้ว หรือ groupPayload ของหน้าแอดมิน */
  groupPayload?: any;
  payload?: any;
}

const codeOf = (s: SlipKindInput) => s.ticketCode ?? s.ticket_code ?? '';
const payloadOf = (s: SlipKindInput) => {
  const p = s.groupPayload ?? s.payload;
  return p && typeof p === 'object' && !Array.isArray(p) ? p : null;
};
const hasList = (v: unknown) => Array.isArray(v) && v.length > 0;

/** บิลลงทะเบียนประชุมแบบกลุ่ม (บริษัท) */
export function isGroupConferenceSlip(s: SlipKindInput | null | undefined): boolean {
  if (!s) return false;
  const p = payloadOf(s);
  return Boolean(
    s.isGroupConference ||
      isGroupConferenceTicket(codeOf(s)) ||
      p?.type === 'conference_group_registration' ||
      // บิลรายบุคคลก็เก็บผู้ลงทะเบียนไว้ใน attendees จึงนับเป็นกลุ่มเฉพาะเมื่อมีธงกลุ่มหรือข้อมูลบริษัท
      (hasList(p?.attendees) && Boolean(p?.isGroup || p?.companyName || p?.groupContact))
  );
}

/** บิลสมัครสมาชิกแบบกลุ่ม */
export function isGroupMembershipSlip(s: SlipKindInput | null | undefined): boolean {
  if (!s) return false;
  const p = payloadOf(s);
  return Boolean(
    s.isGroupMembership ||
      isGroupMembershipTicket(codeOf(s)) ||
      p?.type === 'membership_group_registration' ||
      hasList(p?.applicants)
  );
}

/** บิลสมัครสมาชิก ทั้งรายบุคคลและแบบกลุ่ม (meeting_id ของบิลนี้เป็นแค่ค่าอ้างอิง ไม่ได้ผูกกับการประชุม) */
export function isMembershipSlip(s: SlipKindInput | null | undefined): boolean {
  if (!s) return false;
  return isGroupMembershipSlip(s) || payloadOf(s)?.type === 'membership_registration';
}

/** บิลในนามบริษัท/กลุ่ม (ประชุมหรือสมัครสมาชิก) */
export function isCorporateSlip(s: SlipKindInput | null | undefined): boolean {
  return isGroupConferenceSlip(s) || isGroupMembershipSlip(s);
}
