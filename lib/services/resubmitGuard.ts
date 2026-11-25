import prisma from '@/lib/prisma';
import { memberNameMatches, memberNoWhere } from '@/lib/memberRules';
import { isGroupConferenceTicket, isGroupMembershipTicket } from '@/lib/slipKind';
import { carriesPriorEntitlement } from '@/lib/services/registrationAddOnService';
import { isMemberDocUrl, MEMBER_DOC_FIELDS } from '@/lib/slipUrl';

/**
 * ขอบเขตการแก้ข้อมูลจากหน้าสาธารณะ (ลิงก์ส่งสลิปใหม่ และใบสมัครสมาชิก)
 * แก้ได้เฉพาะข้อมูลติดต่อและประวัติ ส่วนชนิดบิล จำนวนคน เลขสมาชิก กิจกรรม ราคา และประเภทสมาชิก ใช้ค่าในระบบเท่านั้น
 */

type Dict = Record<string, any>;

export class ResubmitScopeError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

/** ช่องในใบสมัครสมาชิกที่ผู้สมัครกรอกเองได้ */
const APPLICANT_FIELDS = [
  'full_name_th', 'full_name_en', 'id_last4', 'idLast4', 'id4Digits', 'mobile', 'email', 'line_id', 'address', 'workplace', 'work_phone',
  'start_date', 'position', 'job_category', 'member_type', 'member_type_other', 'scientist_reg_no', 'scientist_reg_nw', 'referees',
  'photo_path', 'degree_cert_doc', 'work_cert_doc', 'fellow_proof_doc', 'medical_proof_doc', 'educations',
] as const;

/** ข้อมูลผู้สมัครจากหน้าสาธารณะ: ตัดช่องที่แอดมินหรือระบบเป็นผู้กำหนด ประเภทและสถานะเริ่มต้นเสมอ */
export function publicApplicant(raw: unknown): Dict {
  const source = raw && typeof raw === 'object' ? (raw as Dict) : {};
  const out: Dict = {};
  for (const key of APPLICANT_FIELDS) if (source[key] !== undefined) out[key] = source[key];
  for (const key of MEMBER_DOC_FIELDS) if (out[key] && !isMemberDocUrl(out[key])) out[key] = '';
  out.membership_type = 'Regular';
  out.membership_status = 'Active';
  return out;
}

/** ช่องของผู้ลงทะเบียนในบิลกลุ่มที่แก้ผ่านลิงก์ส่งใหม่ได้ */
const ATTENDEE_FIELDS = ['nameTh', 'nameEn', 'email', 'phone', 'mobile', 'workplace', 'position', 'positionOther', 'scientistNo'] as const;

export type StoredBillKind = 'membership' | 'membership_group' | 'conference_group' | 'format_change' | 'registration';

/** ชนิดบิลจากข้อมูลในฐานเท่านั้น */
export function storedBillKind(slip: { ticket_code: string | null; meeting_id?: string | null }, payload: unknown): StoredBillKind {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Dict) : {};
  if (p.isFormatChange) return 'format_change';
  if (p.type === 'membership_group_registration' || isGroupMembershipTicket(slip.ticket_code) || (Array.isArray(p.applicants) && p.applicants.length > 0)) {
    return 'membership_group';
  }
  if (p.type === 'membership_registration' || p.memberPayload || slip.ticket_code?.startsWith('MEM-') || slip.meeting_id === 'membership') return 'membership';
  if (p.type === 'conference_group_registration' || isGroupConferenceTicket(slip.ticket_code) || (p.isGroup && Array.isArray(p.attendees))) {
    return 'conference_group';
  }
  return 'registration';
}

/**
 * บิลนี้เป็นรายการหลักที่ให้สิทธิ์เข้าร่วม (ส่งใหม่แล้วสิทธิ์กลับเป็นรอตรวจ)
 * ใบสมัครสมาชิก คำขอเปลี่ยนรูปแบบ รายการลงเพิ่ม และรายการที่แยกจากสิทธิ์เดิม ต้องไม่แตะสิทธิ์ประชุมที่มีอยู่
 */
export function resubmitTouchesAttendance(kind: StoredBillKind, payload: unknown): boolean {
  if (kind !== 'registration' && kind !== 'conference_group') return false;
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Dict) : {};
  return !(p.isAddOn || p.type === 'conference_add_on_registration' || p.isSeparateFromPrior || carriesPriorEntitlement(p));
}

const list = (v: unknown): Dict[] => (Array.isArray(v) ? v : []);

/** ข้อมูลกลุ่มที่ส่งมาแก้ไข รวมกับของเดิมเฉพาะช่องที่อนุญาต คืนรายชื่อที่ใช้บันทึก */
export async function mergeGroupResubmit(kind: StoredBillKind, base: Dict, custom: Dict): Promise<{ attendees?: Dict[]; applicants?: Dict[] }> {
  if (kind !== 'membership_group' && kind !== 'conference_group') {
    throw new ResubmitScopeError('ข้อมูลที่ส่งมาไม่ตรงกับชนิดของรายการนี้ กรุณาเปิดลิงก์แล้วลองใหม่อีกครั้ง', 'BILL_TYPE_MISMATCH');
  }
  const isMembership = kind === 'membership_group';
  const before = list(isMembership ? base.applicants : base.attendees);
  const incoming = list(isMembership ? custom.applicants : custom.attendees);
  const people = incoming.length > 0 ? incoming : before;
  if (people.length !== before.length) {
    throw new ResubmitScopeError(
      `รายการนี้มี ${before.length} ท่าน เพิ่มหรือลดจำนวนผ่านลิงก์นี้ไม่ได้ เพราะยอดชำระคิดจากจำนวนเดิม กรุณาติดต่อเจ้าหน้าที่สมาคมฯ`,
      'ATTENDEE_COUNT_CHANGED'
    );
  }

  if (isMembership) {
    return {
      applicants: people.map((app, i) => ({
        ...before[i],
        ...publicApplicant({ ...before[i], ...app }),
        ...(before[i].renewMemberNo ? { renewMemberNo: before[i].renewMemberNo } : {}),
      })),
    };
  }

  const attendees: Dict[] = [];
  for (let i = 0; i < people.length; i++) {
    const merged: Dict = { ...before[i] };
    for (const key of ATTENDEE_FIELDS) if (people[i][key] !== undefined) merged[key] = people[i][key];
    const memberNo = String(before[i].memberNo || before[i].member_no || '').trim();
    if (memberNo) {
      // สมาชิก: ชื่อต้องตรงเลขสมาชิกเดิม และอีเมลใช้ของเดิม (แก้ที่หน้าข้อมูลสมาชิกซึ่งยืนยันตัวตนแล้ว)
      const found = await prisma.member.findFirst({ where: memberNoWhere(memberNo), select: { fullNameTh: true, fullNameEn: true } });
      if (found && !memberNameMatches({ nameTh: merged.nameTh, nameEn: merged.nameEn }, found)) {
        throw new ResubmitScopeError(`เลขสมาชิก ${memberNo} ไม่ตรงกับชื่อในระบบ (ผู้ลงทะเบียนคนที่ ${i + 1})`, 'MEMBER_NAME_MISMATCH');
      }
      merged.email = before[i].email;
    }
    attendees.push(merged);
  }
  return { attendees };
}
