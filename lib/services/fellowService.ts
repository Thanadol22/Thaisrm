import prisma from '@/lib/prisma';
import { memberNoVariants, normalizeMemberNo } from '@/lib/memberRules';
import { parseSlipPayload, slipActivityList } from '@/lib/services/registrationAddOnService';
import { effectiveProgramFormat, programPrice } from '@/lib/registrationRules';
import { requiresFellowProof } from '@/lib/validators/memberProfileRequired';

/**
 * รายชื่อ Fellow ที่รับรองแล้ว (ตาราง fellows) — แหล่งเดียวที่ใช้ตัดสินว่าใครได้ราคา fellow
 * - ระดับบุคคล ใช้ได้ทุกรอบการประชุม ไม่มีวันหมดสิทธิ์ (เหมือนสถานะสมาชิก) แอดมินปิดเองด้วย is_active
 * - จับคู่ด้วยเลขสมาชิกก่อน ไม่มีเลขสมาชิกใช้อีเมล (เก็บเป็นตัวพิมพ์เล็ก)
 * - ราคาตั้งในตารางราคาของแต่ละหลักสูตร (แถว Fellow): การประชุมหลักใช้ pricing_tiers.fellow, กิจกรรมอื่นใช้ activities[].priceTiers.fellow
 */

export type FellowSource = 'manual' | 'signup' | 'history';

export const FELLOW_SOURCE_LABELS: Record<FellowSource, string> = {
  manual: 'แอดมินเพิ่ม',
  signup: 'สมัครสมาชิก',
  history: 'เคยได้ราคา Fellow',
};

export function normalizeFellowEmail(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

export interface FellowIdentity {
  memberNo?: string | null;
  email?: string | null;
}

/** Fellow ที่ยังมีสิทธิ์ของคนนี้ (เลขสมาชิกตรงก่อน แล้วจึงอีเมล) */
export async function findActiveFellow(identity: FellowIdentity) {
  const variants = memberNoVariants(identity.memberNo);
  const email = normalizeFellowEmail(identity.email);
  if (variants.length === 0 && !email) return null;
  const or: any[] = [];
  if (variants.length > 0) or.push({ member_no: { in: variants } });
  if (email) or.push({ email: { equals: email, mode: 'insensitive' } });
  const rows = await prisma.fellows.findMany({ where: { is_active: true, OR: or }, orderBy: { id: 'asc' } });
  return rows.find((r) => variants.length > 0 && variants.includes(r.member_no || '')) || rows[0] || null;
}

export interface FellowInput {
  memberNo?: string | null;
  fullNameTh?: string;
  fullNameEn?: string | null;
  email?: string | null;
  source?: FellowSource;
  proofDoc?: string | null;
  note?: string | null;
  isActive?: boolean;
}

/** ตรวจและแปลงข้อมูลจากหน้าแอดมิน (ชื่อไทยหรืออังกฤษต้องมีอย่างน้อยหนึ่งช่อง และต้องมีเลขสมาชิกหรืออีเมล) */
export async function normalizeFellowInput(input: FellowInput) {
  const memberNoRaw = String(input.memberNo ?? '').trim();
  let memberNo: string | null = null;
  let member: { member_no: string; fullNameTh: string; fullNameEn: string | null; email: string | null } | null = null;
  if (memberNoRaw) {
    member = await prisma.member.findFirst({
      where: { member_no: { in: memberNoVariants(memberNoRaw) } },
      select: { member_no: true, fullNameTh: true, fullNameEn: true, email: true },
    });
    if (!member) throw new Error(`ไม่พบเลขสมาชิก ${memberNoRaw} ในระบบ`);
    memberNo = member.member_no;
  }
  const email = normalizeFellowEmail(input.email) || normalizeFellowEmail(member?.email) || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('รูปแบบอีเมลไม่ถูกต้อง');
  const fullNameTh = String(input.fullNameTh ?? '').trim() || member?.fullNameTh || '';
  const fullNameEn = String(input.fullNameEn ?? '').trim() || member?.fullNameEn || null;
  if (!fullNameTh && !fullNameEn) throw new Error('กรุณากรอกชื่อ');
  if (!memberNo && !email) throw new Error('กรุณากรอกเลขสมาชิกหรืออีเมล เพื่อใช้จับคู่ตอนลงทะเบียน');
  return {
    member_no: memberNo,
    full_name_th: fullNameTh || fullNameEn || '',
    full_name_en: fullNameEn,
    email,
    proof_doc: String(input.proofDoc ?? '').trim() || null,
    note: String(input.note ?? '').trim() || null,
  };
}

/** รายชื่อซ้ำ: คนเดียวกันอยู่ในรายชื่อแล้ว (ไม่ว่าเปิดหรือปิดสิทธิ์) */
export async function findExistingFellow(data: { member_no: string | null; email: string | null }, excludeId?: bigint) {
  const or: any[] = [];
  if (data.member_no) or.push({ member_no: data.member_no });
  if (data.email) or.push({ email: { equals: data.email, mode: 'insensitive' } });
  if (or.length === 0) return null;
  return prisma.fellows.findFirst({ where: { OR: or, ...(excludeId ? { NOT: { id: excludeId } } : {}) } });
}

export function serializeFellow(row: any) {
  return {
    id: String(row.id),
    memberNo: row.member_no || '',
    fullNameTh: row.full_name_th,
    fullNameEn: row.full_name_en || '',
    email: row.email || '',
    source: row.source as FellowSource,
    proofDoc: row.proof_doc || '',
    note: row.note || '',
    isActive: row.is_active,
    verifiedBy: row.verified_by || '',
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at,
  };
}

/* ─── ผู้ที่ได้ราคา fellow จากรายการลงทะเบียน ──────────────────────────── */

export interface FellowRegistration {
  meetingId: string;
  slipId: string;
  ticketCode: string;
  status: string;
  memberNo: string;
  nameTh: string;
  nameEn: string;
  email: string;
  position: string;
  companyName: string;
  amount: number;
  programs: string[];
}

/** รายการลงทะเบียนนี้คิดราคา fellow หรือไม่ (ฟอร์ม fellow ทั้งบิล หรือระบุรายคน) */
function isFellowEntry(payload: any, att?: any): boolean {
  return Boolean(
    att?.isFellow || att?.priceTier === 'fellow' || payload?.isFellow || payload?.priceTier === 'fellow'
  );
}

/** รายการแบบกลุ่ม (รายบุคคลบางรายการมีช่อง attendees ติดมาด้วย จึงต้องดู isGroup) */
const isGroupPayload = (payload: any): boolean => payload?.isGroup === true && Array.isArray(payload.attendees);

const programNames = (list: unknown): string[] =>
  (Array.isArray(list) ? list : [])
    .map((a: any) => String(a?.name || a?.programNameTh || a?.id || '').trim())
    .filter(Boolean);

/**
 * ผู้ที่ได้ราคา fellow ในรายการลงทะเบียน (ไม่นับรายการที่ยกเลิก ถูกตีกลับ หรือรวมเข้ารายการอื่นแล้ว)
 * รายการที่แอดมินดูได้อย่างเดียว (adminOnly) ซ้ำกับบิลจริง จึงไม่นับ
 */
export async function listFellowRegistrations(meetingId?: string): Promise<FellowRegistration[]> {
  const slips = await prisma.payment_slips.findMany({
    where: {
      ...(meetingId ? { meeting_id: meetingId } : {}),
      status: { notIn: ['rejected', 'cancelled', 'merged'] },
    },
    select: {
      slip_id: true,
      meeting_id: true,
      ticket_code: true,
      status: true,
      member_no: true,
      guest_name: true,
      guest_email: true,
      amount: true,
      selected_activities: true,
      created_at: true,
    },
    orderBy: { created_at: 'asc' },
  });

  const out: FellowRegistration[] = [];
  const seen = new Set<string>();
  for (const s of slips) {
    const payload = parseSlipPayload(s.selected_activities);
    if (!payload || Array.isArray(payload) || payload.adminOnly) continue;
    const base = {
      meetingId: s.meeting_id || '',
      slipId: s.slip_id || '',
      ticketCode: s.ticket_code || '',
      status: s.status || '',
    };
    const push = (row: FellowRegistration) => {
      const key = `${row.meetingId}|${normalizeMemberNo(row.memberNo) || normalizeFellowEmail(row.email) || row.nameTh}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(row);
    };
    if (isGroupPayload(payload)) {
      for (const att of payload.attendees) {
        if (!isFellowEntry(payload, att)) continue;
        push({
          ...base,
          memberNo: String(att.memberNo || '').trim(),
          nameTh: String(att.nameTh || '').trim(),
          nameEn: String(att.nameEn || '').trim(),
          email: normalizeFellowEmail(att.email),
          position: String(att.position || '').trim(),
          companyName: String(payload.companyName || '').trim(),
          amount: Number(att.originalTotal ?? att.price ?? 0) || 0,
          programs: programNames(att.selectedActivities || att.activities),
        });
      }
    } else if (isFellowEntry(payload)) {
      push({
        ...base,
        memberNo: String(s.member_no || '').trim(),
        nameTh: String(payload.nameTh || s.guest_name || '').trim(),
        nameEn: String(payload.nameEn || '').trim(),
        email: normalizeFellowEmail(payload.email || s.guest_email),
        position: String(payload.position || '').trim(),
        companyName: '',
        amount: Number(s.amount) || 0,
        programs: programNames(payload.activities || payload.selectedActivities),
      });
    }
  }
  return out;
}

/** เพิ่มคนที่เคยได้ราคา fellow เข้ารายชื่อ (ข้ามคนที่อยู่ในรายชื่อแล้ว) คืนจำนวนที่เพิ่ม */
export async function importFellowHistory(verifiedBy: string): Promise<{ added: number; skipped: number }> {
  const regs = await listFellowRegistrations();
  let added = 0;
  let skipped = 0;
  for (const r of regs) {
    const member = r.memberNo
      ? await prisma.member.findFirst({ where: { member_no: { in: memberNoVariants(r.memberNo) } }, select: { member_no: true } })
      : null;
    const data = { member_no: member?.member_no || null, email: r.email || null };
    if ((!data.member_no && !data.email) || (await findExistingFellow(data))) {
      skipped++;
      continue;
    }
    await prisma.fellows.create({
      data: {
        ...data,
        full_name_th: r.nameTh || r.nameEn,
        full_name_en: r.nameEn || null,
        source: 'history',
        note: `ได้ราคา Fellow ในรอบ ${r.meetingId} รหัส ${r.ticketCode}${r.companyName ? ` ส่งโดย ${r.companyName}` : ''}`,
        verified_by: verifiedBy,
      },
    });
    added++;
  }
  return { added, skipped };
}

/**
 * อนุมัติใบสมัครสมาชิกตำแหน่ง Fellow ที่แนบหลักฐาน: เพิ่มเข้ารายชื่อ Fellow ทันที (มีอยู่แล้วไม่เพิ่มซ้ำ)
 * เรียกหลังอนุมัติสมาชิกแล้ว ไม่ให้ความผิดพลาดของส่วนนี้ทำให้การอนุมัติล้ม
 */
export async function addFellowFromApprovedMember(memberNo: string, verifiedBy: string): Promise<boolean> {
  try {
    const m = await prisma.member.findFirst({
      where: { member_no: { in: memberNoVariants(memberNo) } },
      select: { member_no: true, fullNameTh: true, fullNameEn: true, email: true, job_category: true, position: true, fellow_proof_doc: true },
    });
    if (!m?.fellow_proof_doc) return false;
    if (!requiresFellowProof(m.job_category || m.position)) return false;
    const email = normalizeFellowEmail(m.email) || null;
    if (await findExistingFellow({ member_no: m.member_no, email })) return false;
    await prisma.fellows.create({
      data: {
        member_no: m.member_no,
        full_name_th: m.fullNameTh,
        full_name_en: m.fullNameEn || null,
        email,
        source: 'signup',
        proof_doc: m.fellow_proof_doc,
        note: 'สมัครสมาชิกตำแหน่ง Fellow พร้อมหลักฐาน และแอดมินอนุมัติแล้ว',
        verified_by: verifiedBy,
      },
    });
    return true;
  } catch (err) {
    console.error('[fellowService] addFellowFromApprovedMember failed:', err);
    return false;
  }
}

/* ─── รับรองทีหลัง: รายการที่ลงไว้แล้วในราคาปกติ ─────────────────────────── */

export interface UnpricedRegistration {
  meetingId: string;
  meetingName: string;
  slipId: string;
  ticketCode: string;
  companyName: string;
  currentAmount: number;
  fellowAmount: number;
}

/**
 * รายการลงทะเบียนของคนนี้ในรอบที่ยังไม่จบ ซึ่งยังไม่ได้คิดราคา fellow
 * ใช้แจ้งแอดมินหลังเพิ่มเข้ารายชื่อ ว่าราคาที่ลงไว้ต่างจากราคา fellow เท่าไร (ระบบไม่ปรับบิลเอง)
 */
export async function findUnpricedRegistrations(identity: FellowIdentity): Promise<UnpricedRegistration[]> {
  const no = normalizeMemberNo(identity.memberNo);
  const email = normalizeFellowEmail(identity.email);
  if (!no && !email) return [];
  const meetings = await prisma.meetings.findMany({
    where: { NOT: { status: 'completed' } },
    select: { meeting_id: true, meeting_name: true, pricing_tiers: true, base_price: true, activities: true },
  });
  if (meetings.length === 0) return [];
  const byId = new Map(meetings.map((m) => [m.meeting_id, m]));
  const slips = await prisma.payment_slips.findMany({
    where: { meeting_id: { in: [...byId.keys()] }, status: { notIn: ['rejected', 'cancelled', 'merged'] } },
    select: { slip_id: true, meeting_id: true, ticket_code: true, member_no: true, guest_email: true, is_member: true, amount: true, selected_activities: true },
  });
  const matches = (memberNo: unknown, mail: unknown) =>
    (no !== '' && normalizeMemberNo(memberNo) === no) || (email !== '' && normalizeFellowEmail(mail) === email);
  const fellowTotal = (meeting: any, acts: any[], isMember: boolean, attendanceType: unknown) => {
    const meetingActs: any[] = Array.isArray(meeting.activities) ? meeting.activities : [];
    return acts.reduce((sum, a) => {
      const act = meetingActs.find((m) => String(m?.id) === String(a?.id)) || a;
      const format = a?.format === 'online' || attendanceType === 'online' ? 'online' : 'onsite';
      return sum + programPrice(act, meeting, isMember, effectiveProgramFormat(act, format), { fellow: true });
    }, 0);
  };

  const out: UnpricedRegistration[] = [];
  for (const s of slips) {
    const meeting = byId.get(s.meeting_id || '');
    const payload = parseSlipPayload(s.selected_activities);
    if (!meeting || !payload || Array.isArray(payload) || payload.adminOnly) continue;
    const base = { meetingId: meeting.meeting_id, meetingName: meeting.meeting_name, slipId: s.slip_id || '', ticketCode: s.ticket_code || '' };
    if (isGroupPayload(payload)) {
      for (const att of payload.attendees) {
        if (!matches(att?.memberNo, att?.email) || isFellowEntry(payload, att)) continue;
        const acts = Array.isArray(att.selectedActivities) ? att.selectedActivities : Array.isArray(att.activities) ? att.activities : [];
        out.push({
          ...base,
          companyName: String(payload.companyName || ''),
          currentAmount: Number(att.originalTotal ?? att.price ?? 0) || 0,
          fellowAmount: fellowTotal(meeting, acts, Boolean(att.memberNo), att.attendanceType),
        });
      }
    } else if (matches(s.member_no, payload.email || s.guest_email) && !isFellowEntry(payload)) {
      out.push({
        ...base,
        companyName: '',
        currentAmount: Number(s.amount) || 0,
        fellowAmount: fellowTotal(meeting, slipActivityList(payload), Boolean(s.is_member), payload.attendanceType),
      });
    }
  }
  return out.filter((r) => r.fellowAmount !== r.currentAmount);
}

/* ─── รายการที่ Fellow แต่ละคนลงทะเบียน (แสดงในเมนู Fellow) ─────────────── */

export interface FellowRegistrationSummary {
  meetingId: string;
  meetingName: string;
  ticketCode: string;
  status: string;
  programs: string[];
  /** รายการนี้คิดราคา fellow */
  fellowPrice: boolean;
  companyName: string;
}

/**
 * รายการลงทะเบียนของคนในรายชื่อ Fellow ทุกรอบ (ไม่นับรายการที่ยกเลิก ถูกตีกลับ รวมแล้ว หรือบันทึกแยกของแอดมิน)
 * คืนเป็น Map ตาม id ของรายชื่อ Fellow
 */
export async function registrationsOfFellows(
  fellows: Array<{ id: bigint | string; member_no: string | null; email: string | null }>
): Promise<Map<string, FellowRegistrationSummary[]>> {
  const out = new Map<string, FellowRegistrationSummary[]>();
  if (fellows.length === 0) return out;
  const byNo = new Map<string, string>();
  const byEmail = new Map<string, string>();
  for (const f of fellows) {
    const id = String(f.id);
    if (normalizeMemberNo(f.member_no)) byNo.set(normalizeMemberNo(f.member_no), id);
    if (normalizeFellowEmail(f.email)) byEmail.set(normalizeFellowEmail(f.email), id);
  }
  const fellowIdOf = (memberNo: unknown, email: unknown) =>
    byNo.get(normalizeMemberNo(memberNo)) || byEmail.get(normalizeFellowEmail(email)) || null;

  const [slips, meetings] = await Promise.all([
    prisma.payment_slips.findMany({
      where: { status: { notIn: ['rejected', 'cancelled', 'merged'] } },
      select: { meeting_id: true, ticket_code: true, status: true, member_no: true, guest_email: true, selected_activities: true, created_at: true },
      orderBy: { created_at: 'asc' },
    }),
    prisma.meetings.findMany({ select: { meeting_id: true, meeting_name: true } }),
  ]);
  const meetingName = new Map(meetings.map((m) => [m.meeting_id, m.meeting_name]));

  const push = (fellowId: string | null, row: FellowRegistrationSummary) => {
    if (!fellowId) return;
    const list = out.get(fellowId) || [];
    list.push(row);
    out.set(fellowId, list);
  };
  for (const s of slips) {
    const payload = parseSlipPayload(s.selected_activities);
    if (!s.meeting_id || !payload || Array.isArray(payload) || payload.adminOnly || payload.type === 'membership_registration' || payload.applicants) continue;
    const base = {
      meetingId: s.meeting_id || '',
      meetingName: meetingName.get(s.meeting_id || '') || s.meeting_id || '',
      ticketCode: s.ticket_code || '',
      status: s.status || '',
    };
    if (isGroupPayload(payload)) {
      for (const att of payload.attendees) {
        push(fellowIdOf(att?.memberNo, att?.email), {
          ...base,
          programs: programNames(att?.selectedActivities || att?.activities),
          fellowPrice: isFellowEntry(payload, att),
          companyName: String(payload.companyName || ''),
        });
      }
    } else {
      push(fellowIdOf(s.member_no, payload.email || s.guest_email), {
        ...base,
        programs: programNames(slipActivityList(payload)),
        fellowPrice: isFellowEntry(payload),
        companyName: '',
      });
    }
  }
  return out;
}
