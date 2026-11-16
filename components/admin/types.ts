import { AdminTab } from '@/components/AdminNavbar';

/* ─── Data Types & Interfaces ─────────────────────────────────────────── */

export interface MeetingPricingTiers {
  programName: string;
  participant: {
    onsiteMember: number;
    onsiteNonMember: number;
    onlineMember: number;
  };
  /** ราคา fellow ของการประชุมหลัก ผูกกับฟอร์ม fellow อัตโนมัติ (0 ทั้งหมด = ไม่ผูก) */
  fellow?: {
    onsiteMember: number;
    onsiteNonMember: number;
    onlineMember: number;
  };
  changeFee: {
    enabled?: boolean;
    label?: string;
    conditionDate: string;
    deadlineDate?: string;
    policyText?: string;
    onsiteMember: number;
    onsiteNonMember: number;
    onlineMember: number;
  };
  remark: string;
}

export const DEFAULT_PRICING_TIERS: MeetingPricingTiers = {
  programName: '',
  participant: {
    onsiteMember: 0,
    onsiteNonMember: 0,
    onlineMember: 0,
  },
  fellow: {
    onsiteMember: 0,
    onsiteNonMember: 0,
    onlineMember: 0,
  },
  changeFee: {
    enabled: true,
    label: 'แจ้งเปลี่ยนรูปแบบ',
    conditionDate: '',
    deadlineDate: '',
    policyText: '',
    onsiteMember: 0,
    onsiteNonMember: 0,
    onlineMember: 0,
  },
  remark: '',
};

export interface MeetingItem {
  id: string;
  titleTh: string;
  titleEn: string;
  date: string;
  /** วันประชุม (ISO) ใช้เรียงหารอบล่าสุด */
  meetingDate?: string;
  time: string;
  location: string;
  type: 'hybrid' | 'onsite' | 'online';
  staffCode?: string;
  maxSeats: number;
  basePrice?: number;
  pricingTiers?: MeetingPricingTiers;
  activities?: any[];
  registered: number;
  attended: number;
  revenue: number;
  status: 'upcoming' | 'ongoing' | 'completed';
}

export interface SlipItem {
  id: string;
  refNo: string;
  nameTh: string;
  nameEn: string;
  email: string;
  phone: string;
  memberCode?: string;
  workplace: string;
  ticketType: string;
  meetingId: string;
  amount: number;
  bank: string;
  transferDate: string;
  transferTime: string;
  /** วันเวลาโอนแบบ ISO (null = ไม่มีหรืออ่านไม่ได้) */
  transferAt?: string | null;
  slipUrl: string;
  /** merged = รายการเพิ่มเติมที่รวมยอดเข้ารายการเดิมแล้ว, cancelled = แอดมินยกเลิกทั้งบิล */
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'merged';
  rejectionReason?: string;
  /** ข้อมูลการยกเลิก (เฉพาะสถานะ cancelled) fromStatus = สถานะก่อนยกเลิก */
  cancelInfo?: { at: string | null; by: string | null; reason: string | null; fromStatus: string } | null;
  /** เวลาที่ส่งสลิปเข้าระบบ (ISO) ใช้เมื่อวันที่โอนอ่านไม่ได้ */
  createdAt?: string;
  /** บันทึกแยกสำหรับผู้ดูแลระบบ ยอดรวมอยู่ในบิลอื่นแล้ว ไม่นับรายได้ซ้ำ */
  isAdminLedger?: boolean;
  isMember?: boolean;
  /** บิลลงทะเบียนกลุ่มบริษัท */
  isGroupConference?: boolean;
  isGroupMembership?: boolean;
  isMembershipRegistration?: boolean;
  isFormatChange?: boolean;
  /** บิลลงทะเบียนเพิ่มเติม */
  isAddOn?: boolean;
  isPayLater?: boolean;
  /** จำนวนคนในบิล (บิลกลุ่ม = จำนวนผู้เข้าร่วม) */
  headcount?: number;
  selectedActivities?: Array<{
    id: string;
    name: string;
    type?: string;
    price: number;
    date?: string;
  }>;
}

export interface AttendeeItem {
  id: string;
  code: string;
  /** เลขสมาชิกที่ผูกไว้ (member_no) */
  memberNo?: string;
  /** ลงทะเบียนราคา fellow */
  isFellow?: boolean;
  nameTh: string;
  nameEn: string;
  id4Digits: string;
  email: string;
  phone: string;
  workplace: string;
  memberType: string;
  ticketType: string;
  ticketCode: string;
  /** รหัสของทุกรายการลงทะเบียนในรอบนี้ (รายการลงเพิ่ม / ลงแยก / ส่งชื่อโดยหลายบริษัท) ใช้ค้นหา */
  ticketCodes?: string[];
  /** บริษัทที่ส่งชื่อ */
  companyName?: string;
  meetingId: string;
  meetingTitle: string;
  registeredDate: string;
  paymentStatus: 'paid' | 'pending' | 'rejected' | 'unpaid';
  /** สถานะรวมทั้งรอบ: เคยเช็คอินวันใดวันหนึ่งแล้ว */
  checkInStatus: 'checked_in' | 'not_checked_in';
  checkInTime?: string;
  /** เช็คอินของวันนี้แล้ว — ปุ่มเช็คอิน/ยกเลิกใช้ค่านี้ เพราะคนที่ลงหลายวันต้องเช็คอินทุกวัน */
  checkedInToday?: boolean;
  todayCheckInTime?: string;
  /** มีบัตรที่ใช้ได้ของวันนี้ — ไม่มี = ไม่มีรายการของวันนี้ (เช่น ลงแค่เวิร์กช็อปเมื่อวาน) */
  hasPassToday?: boolean;
  /** บัตรที่ใช้ได้ทุกใบ (หลักสูตร-วันที่ YYYY-MM-DD) — ใช้ดูการเข้าร่วมแยกรายวัน */
  passDays?: Array<{ programId: string; date: string }>;
  /** วันที่ของเวลาเข้างาน (YYYY-MM-DD) ใช้กับเช็คอินแบบเด็ดขาดที่ไม่มีบัตร */
  checkInDateKey?: string;
  /** บัตรที่เจ้าหน้าที่สแกนเช็คอินแล้ว แยกรายหลักสูตร-วันที่ (dateKey = YYYY-MM-DD) */
  programCheckins?: Array<{ programId: string; programName: string; date: string; dateKey?: string; time: string }>;
  slipId?: string | null;
  slipUrl?: string;
  // แอดมินลงทะเบียนให้ฟรี (ไม่มีค่าใช้จ่าย)
  isFree?: boolean;
  /** แอดมินบันทึกแบบชำระภายหลัง (ยังไม่แนบสลิป แนบภายหลังได้ที่เมนูสลิป) */
  isPayLater?: boolean;
  /** แอดมินลงเกินจำนวนที่นั่งของเวิร์กช็อป (รายการพิเศษ) */
  overrideSeatLimit?: boolean;
  rejectionReason?: string | null;
  programs?: Array<{ id: string; name: string; format?: 'onsite' | 'online' }>;
  /** หลักสูตรที่ยกเลิกแล้วย้ายไปลงรายการอื่น: คงชื่อไว้ในรายชื่อส่งออกของหลักสูตรเดิมพร้อมหมายเหตุ (ไม่มีสิทธิ์เข้าร่วม) */
  movedPrograms?: Array<{ id: string; name: string; note: string }>;
  attendanceType?: 'onsite' | 'online';
  amount?: number;
  position?: string;
}

/** เช็คอินของวันนี้แล้วหรือไม่ — ข้อมูลเก่าที่ไม่มีค่าวันนี้ใช้สถานะรวมแทน */
export const isCheckedInToday = (a: Pick<AttendeeItem, 'checkedInToday' | 'checkInStatus'>) =>
  a.checkedInToday ?? a.checkInStatus === 'checked_in';
