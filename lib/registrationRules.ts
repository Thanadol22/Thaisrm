/**
 * กฎกลางของการลงทะเบียนประชุม — รูปแบบการเข้าร่วม สิทธิ์ออนไลน์ และราคา
 * ใช้ร่วมกันทั้งหน้าลงทะเบียน หน้าชำระเงิน เซิร์ฟเวอร์ (ตรวจยอด) และหน้าแอดมิน
 * ราคาอ่านจากการตั้งค่างานประชุมเท่านั้น (meetings.pricing_tiers / base_price / activities) ไม่มีตัวเลขฝังในโค้ด
 */

export type AttendanceFormat = 'onsite' | 'online';
export type ProgramFormatSetting = 'onsite' | 'online' | 'both';

/** ราคาของการประชุมหลักแยกตามสถานะสมาชิกและรูปแบบ (pricing_tiers.participant / pricing_tiers.fellow) */
export interface PriceTier {
  onsiteMember?: number | null;
  onsiteNonMember?: number | null;
  onlineMember?: number | null;
  onlineNonMember?: number | null;
}

/** ข้อมูลราคาของงานประชุม รองรับทั้งชื่อฟิลด์จากฐานข้อมูลและจากหน้าเว็บ */
export interface MeetingPricing {
  pricing_tiers?: any;
  pricingTiers?: any;
  base_price?: number | string | null;
  basePrice?: number | string | null;
}

/** หลักสูตรหลัก (การประชุมหลัก) — ข้อมูลเก่าที่ไม่มีรายการกิจกรรมใช้รหัส main */
export function isMainProgram(program: any): boolean {
  return program?.type === 'main' || program?.id === 'main';
}

/** รูปแบบที่งานประชุมเปิดให้ของแต่ละหลักสูตร — เวิร์กช็อปที่ไม่ได้ระบุถือว่าที่งานเท่านั้น */
export function configuredProgramFormat(program: any): ProgramFormatSetting {
  const fmt = program?.format;
  if (fmt === 'onsite' || fmt === 'online' || fmt === 'both') return fmt;
  return program?.type === 'workshop' ? 'onsite' : 'both';
}

/** รูปแบบการจัดงาน (meetings.meeting_type) คิดจากรูปแบบของทุกหลักสูตร: มีทั้งที่งานและออนไลน์ = hybrid */
export function meetingTypeOf(programs: readonly unknown[]): 'onsite' | 'online' | 'hybrid' {
  const formats = new Set((programs || []).map(configuredProgramFormat));
  const onsite = formats.has('onsite') || formats.has('both');
  const online = formats.has('online') || formats.has('both');
  if (onsite && online) return 'hybrid';
  return online ? 'online' : 'onsite';
}

/**
 * รูปแบบการเข้าร่วมของผู้ลงทะเบียนในหลักสูตรหนึ่ง
 * รูปแบบที่ผู้ลงทะเบียนเลือก (attendanceType) ใช้กับหลักสูตรที่เปิดทั้งสองแบบ — หลักสูตรที่เปิดรูปแบบเดียว
 * ใช้รูปแบบของหลักสูตรนั้นเสมอ แม้เป็นหลักสูตรหลัก
 */
export function programFormatOf(program: any, attendeeFormat: AttendanceFormat | string | null | undefined): AttendanceFormat {
  const fmt = configuredProgramFormat(program);
  if (fmt !== 'both') return fmt;
  return attendeeFormat === 'online' ? 'online' : 'onsite';
}

/**
 * เลือกเข้าร่วมออนไลน์ได้หรือไม่: ต้องเป็นสมาชิกสถานะปกติ และมีหลักสูตรที่เปิดออนไลน์อย่างน้อยหนึ่งรายการ
 * (หลักสูตรที่ที่งานเท่านั้นยังคงเป็นที่งาน)
 */
export function canChooseOnline(programs: any[], isActiveMember: boolean): boolean {
  return isActiveMember && programs.some((p) => configuredProgramFormat(p) !== 'onsite');
}

/** รูปแบบที่ใช้ได้จริงของผู้ลงทะเบียน: ขอออนไลน์แต่ไม่มีสิทธิ์ → ที่งาน */
export function resolveAttendanceType(
  requested: unknown,
  programs: any[],
  isActiveMember: boolean
): AttendanceFormat {
  return requested === 'online' && canChooseOnline(programs, isActiveMember) ? 'online' : 'onsite';
}

/**
 * รูปแบบที่ใช้คิดราคาและบันทึกของหลักสูตรหนึ่ง
 * การประชุมหลักแบบออนไลน์สงวนสิทธิ์เฉพาะผู้ที่เลือกออนไลน์ได้ (attendanceType ผ่านการตรวจสิทธิ์แล้ว)
 */
export function effectiveProgramFormat(program: any, attendanceType: AttendanceFormat): AttendanceFormat {
  const fmt = programFormatOf(program, attendanceType);
  return fmt === 'online' && isMainProgram(program) && attendanceType !== 'online' ? 'onsite' : fmt;
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * ราคาจากชุดราคาหนึ่ง — ช่องที่ไม่ได้ตั้งใช้ราคาที่ใกล้เคียงที่สุดในชุดเดียวกัน
 * ออนไลน์ → ราคาที่งานของกลุ่มเดียวกัน, บุคคลทั่วไป → ราคาสมาชิก, ไม่ได้ตั้งเลย → fallback
 */
export function tierPrice(tier: PriceTier | null | undefined, isMember: boolean, format: AttendanceFormat, fallback = 0): number {
  const t = tier || {};
  const onsiteMember = num(t.onsiteMember) ?? fallback;
  const onsiteNonMember = num(t.onsiteNonMember) ?? onsiteMember;
  if (format === 'online') {
    return isMember ? (num(t.onlineMember) ?? onsiteMember) : (num(t.onlineNonMember) ?? onsiteNonMember);
  }
  return isMember ? onsiteMember : onsiteNonMember;
}

function meetingTiers(meeting: MeetingPricing | null | undefined): any {
  return (meeting?.pricing_tiers ?? meeting?.pricingTiers ?? {}) || {};
}

/** ชุดราคา fellow ที่ตั้งไว้จริง (ทุกช่องเป็น 0 = ยังไม่ได้ตั้ง) */
export function fellowTierOf(meeting: MeetingPricing | null | undefined): PriceTier | null {
  const f = meetingTiers(meeting)?.fellow;
  if (!f) return null;
  const total = (num(f.onsiteMember) ?? 0) + (num(f.onsiteNonMember) ?? 0) + (num(f.onlineMember) ?? 0);
  return total > 0 ? f : null;
}

/**
 * ราคา Fellow ของช่องที่ตรงกับคนนี้เท่านั้น (ไม่ใช้ช่องใกล้เคียงแทน)
 * ช่องว่างหรือ 0 = ไม่ได้ระบุ คือไม่มีราคา Fellow สำหรับกรณีนั้น ให้คิดราคาปกติ
 */
export function fellowCellPrice(tier: PriceTier | null | undefined, isMember: boolean, format: AttendanceFormat): number | null {
  if (!tier) return null;
  const v =
    format === 'online'
      ? isMember ? tier.onlineMember : tier.onlineNonMember
      : isMember ? tier.onsiteMember : tier.onsiteNonMember;
  const n = num(v);
  return n !== null && n > 0 ? n : null;
}

/** ราคาการประชุมหลัก (Fellow ใช้ช่องที่ระบุไว้ในแถว Fellow ช่องที่ไม่ได้ระบุใช้ราคาปกติ) */
export function mainProgramPrice(
  meeting: MeetingPricing | null | undefined,
  isMember: boolean,
  format: AttendanceFormat,
  options: { fellow?: boolean } = {}
): number {
  const base = num(meeting?.base_price ?? meeting?.basePrice) ?? 0;
  const fellow = options.fellow ? fellowCellPrice(fellowTierOf(meeting), isMember, format) : null;
  return fellow ?? tierPrice(meetingTiers(meeting)?.participant, isMember, format, base);
}

/** ชุดราคามีราคาตั้งไว้จริงหรือไม่ (ว่างหรือ 0 ทั้งหมด = ไม่ได้ตั้ง) */
function isTierSet(t: PriceTier | null | undefined): t is PriceTier {
  return Boolean(t) && [t!.onsiteMember, t!.onsiteNonMember, t!.onlineMember, t!.onlineNonMember].some((v) => (num(v) ?? 0) > 0);
}

/**
 * ตารางราคาของเวิร์กช็อปหรือหลักสูตรอื่น (activities[].priceTiers แบบเดียวกับ Main Program)
 * ข้อมูลเก่าที่ไม่มีตารางใช้ memberPrice / nonMemberPrice เป็นราคา Participant ที่งาน
 */
export function addOnPriceTiers(program: any): { participant: PriceTier; fellow: PriceTier | null } {
  const t = program?.priceTiers || {};
  const legacyMember = num(program?.memberPrice) ?? num(program?.price);
  const legacyNonMember = num(program?.nonMemberPrice);
  const p = t.participant || {};
  return {
    participant: {
      ...p,
      onsiteMember: num(p.onsiteMember) ?? legacyMember,
      onsiteNonMember: num(p.onsiteNonMember) ?? legacyNonMember,
    },
    fellow: isTierSet(t.fellow) ? t.fellow : null,
  };
}

/** ราคาเวิร์กช็อปหรือหลักสูตรอื่น (Fellow ใช้ช่องที่ระบุไว้ในแถว Fellow ช่องที่ไม่ได้ระบุใช้ราคาปกติ) */
export function addOnProgramPrice(
  program: any,
  isMember: boolean,
  options: { fellow?: boolean; format?: AttendanceFormat } = {}
): number {
  const tiers = addOnPriceTiers(program);
  const format = options.format || 'onsite';
  const fellow = options.fellow ? fellowCellPrice(tiers.fellow, isMember, format) : null;
  return fellow ?? tierPrice(tiers.participant, isMember, format, 0);
}

/** หลักสูตรนี้มีราคา fellow ที่ตั้งไว้หรือไม่ */
export function hasFellowPrice(program: any, meeting: MeetingPricing | null | undefined): boolean {
  if (isMainProgram(program)) return Boolean(fellowTierOf(meeting));
  return Boolean(addOnPriceTiers(program).fellow);
}

/** ราคาของหลักสูตรหนึ่งตามสถานะสมาชิกและรูปแบบที่ใช้จริง */
export function programPrice(
  program: any,
  meeting: MeetingPricing | null | undefined,
  isMember: boolean,
  format: AttendanceFormat,
  options: { fellow?: boolean } = {}
): number {
  return isMainProgram(program)
    ? mainProgramPrice(meeting, isMember, format, options)
    : addOnProgramPrice(program, isMember, { ...options, format });
}

/** ค่าธรรมเนียมเปลี่ยนรูปแบบการเข้าร่วมที่ตั้งไว้ในงานประชุม (ไม่ได้ตั้ง = 0) */
export function changeFormatFee(meeting: (MeetingPricing & { change_format_fee?: unknown }) | null | undefined): number {
  const cfg = meetingTiers(meeting)?.changeFee;
  return num((meeting as any)?.change_format_fee) ?? num(cfg?.onsiteMember) ?? num(cfg?.amount) ?? 0;
}

/* ─── คูปองบริษัท (เฉพาะการลงทะเบียนแบบกลุ่ม) ─────────────────────────── */

/** โควตาคูปองที่เหลือระหว่างคิดยอดผู้ลงทะเบียนทีละคนตามลำดับ */
export interface CouponPool {
  kind: 'free' | 'fixed' | null;
  /** จำนวนสิทธิ์ (คน) ที่เหลือ ใช้ทั้งคูปองฟรีและลดเป็นเงิน — เซิร์ฟเวอร์ตัดสิทธิ์ 1 ต่อผู้ที่ได้ส่วนลด */
  freeLeft: number;
  /** ยอดส่วนลดที่เหลือ (คูปองลดเป็นจำนวนเงิน ใช้ร่วมกันทั้งกลุ่ม) */
  fixedLeft: number;
}

export function createCouponPool(
  discountType: unknown,
  options: { freeSeats?: number | null; fixedValue?: number | null }
): CouponPool {
  const type = String(discountType ?? '').toLowerCase();
  const seats = num(options.freeSeats);
  const usesLeft = seats === null ? Number.POSITIVE_INFINITY : Math.max(0, seats);
  if (type === 'free') return { kind: 'free', freeLeft: usesLeft, fixedLeft: 0 };
  if (type === 'fixed') return { kind: 'fixed', freeLeft: usesLeft, fixedLeft: Math.max(0, num(options.fixedValue) ?? 0) };
  return { kind: null, freeLeft: 0, fixedLeft: 0 };
}

export type CouponResult = 'free' | 'fixed' | 'quota_exceeded' | 'not_eligible' | 'add_on_only' | 'none';

/**
 * ส่วนลดคูปองของผู้ลงทะเบียนหนึ่งคน (ปรับโควตาใน pool)
 * - เฉพาะสมาชิกสถานะปกติ ผู้ลงเพิ่มใช้สิทธิ์ได้เฉพาะเมื่อลงการประชุมหลักเพิ่ม
 * - คูปองฟรี: ฟรีเฉพาะค่าการประชุมหลัก 1 สิทธิ์ต่อคน
 * - คูปองลดเป็นเงิน: หักเฉพาะค่าการประชุมหลัก จากยอดส่วนลดรวมของกลุ่มตามลำดับผู้ลงทะเบียน
 */
export function applyCouponToAttendee(
  pool: CouponPool,
  items: Array<{ main: boolean; price: number }>,
  who: { isActiveMember: boolean; isAddOn?: boolean }
): { discount: number; itemDiscounts: number[]; result: CouponResult } {
  const none = (result: CouponResult) => ({ discount: 0, itemDiscounts: items.map(() => 0), result });
  const hasMain = items.some((i) => i.main);
  if (who.isAddOn && !(who.isActiveMember && hasMain)) return none('add_on_only');
  if (!pool.kind) return none('none');
  if (!who.isActiveMember) return none('not_eligible');

  if (pool.kind === 'free') {
    if (pool.freeLeft <= 0) return none('quota_exceeded');
    pool.freeLeft -= 1;
    const itemDiscounts = items.map((i) => (i.main ? i.price : 0));
    return { discount: itemDiscounts.reduce((s, d) => s + d, 0), itemDiscounts, result: 'free' };
  }

  // คูปองลดเป็นเงินผูกกับการประชุมหลักเหมือนคูปองฟรี (ผู้ใช้กำหนด 12 พ.ย. 2026)
  // ลงเฉพาะเวิร์กช็อปไม่ได้ส่วนลด เพราะเซิร์ฟเวอร์นับการใช้สิทธิ์เฉพาะผู้ที่ลงหลักสูตรที่คูปองครอบคลุม
  if (pool.fixedLeft <= 0) return none('none');
  // ยอดส่วนลดยังเหลือแต่สิทธิ์ (คน) หมด: ไม่ให้ส่วนลด ไม่อย่างนั้นเซิร์ฟเวอร์จะปฏิเสธทั้งรายการเพราะใช้เกินสิทธิ์
  if (pool.freeLeft <= 0) return none('quota_exceeded');
  let left = Math.min(pool.fixedLeft, items.reduce((s, i) => s + (i.main ? i.price : 0), 0));
  pool.fixedLeft -= left;
  const discount = left;
  const itemDiscounts = items.map((i) => {
    if (!i.main) return 0;
    const d = Math.min(i.price, left);
    left -= d;
    return d;
  });
  if (discount > 0) pool.freeLeft -= 1;
  return { discount, itemDiscounts, result: discount > 0 ? 'fixed' : 'none' };
}
