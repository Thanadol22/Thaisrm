'use client';

import { registrationStatusLabel } from '@/lib/registrationStatus';
import { membershipStatusLabel } from '@/lib/statusLabels';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  SPONSOR_INACTIVITY_SECONDS,
  clearSponsorActivity,
  getSponsorLastActivity,
  isSponsorActivityFresh,
  markSponsorActivity,
} from '@/lib/sponsorSessionActivity';
import {
  Shield,
  Ticket,
  UserPlus,
  User,
  Users,
  Mail,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  MapPin,
  Monitor,
  CheckCircle2,
  Building2,
  Hash,
  Award,
  ChevronDown,
  Calendar,
  CalendarX,
  AlertCircle,
  Loader2,
  Check,
  ExternalLink,
  Plus,
  Trash2,
  Copy,
  Layers,
  Lock,
  X,
  Receipt,
} from 'lucide-react';
import { formatLabel } from '@/lib/services/attendanceFormatService';
import { changeFormatFee, configuredProgramFormat, effectiveProgramFormat, isMainProgram, programFormatOf, programPrice } from '@/lib/registrationRules';
import { isActiveMembershipStatus, MEMBER_NO_MAX_LENGTH, sameMemberNo } from '@/lib/memberRules';
import { findDuplicateAttendee } from '@/lib/services/registrationActivityGuard';
import { localizedDateText, thaiDateTextToEnglish } from '@/lib/thaiDateText';
import { usePublicSettings } from '@/lib/usePublicSettings';
import { TsrmLogo } from '@/components/TsrmLogo';
import { contactEmailOf, contactWebsiteOf } from '@/lib/systemSettingsDefaults';
import { EMPTY_RECEIPT_REQUEST, normalizeTaxId, receiptNeedsTaxDetails, receiptRequestError, sanitizeReceiptRequest, type ReceiptRequest } from '@/lib/receiptRequest';
import { brandInputClass } from '@/components/ui/brand';
import { GoogleIcon } from '@/components/GoogleIcon';
import { ExpiredMemberModal } from '@/components/ExpiredMemberModal';
import { ChangeFormatModal } from '@/components/ChangeFormatModal';
import { SignupView } from '@/components/views/SignupView';
import { MembershipClosedBanner, MEMBERSHIP_SIGNUP_CLOSED } from '@/components/MembershipClosedBanner';
import { MaintenanceClosedNotice, SYSTEM_MAINTENANCE } from '@/components/MaintenanceBanner';
import { SponsorAuthModal, SponsorSessionData } from '@/components/SponsorAuthModal';
import { PositionSelect } from '@/components/PositionSelect';
import { MEDICAL_LICENSE_LABEL, requiresScientistLicense } from '@/lib/memberPosition';
import { SmartEmailInput } from '@/components/SmartEmailInput';
import { isPersonalEmail, personalEmailRequiredMessage } from '@/lib/validators/emailPolicy';
import { useLanguage } from '@/context/LanguageContext';
import { PrivacyConsentCheckbox, PRIVACY_CONSENT_REQUIRED } from '@/components/privacy/PrivacyConsentCheckbox';
import { PrivacyLinks } from '@/components/privacy/CookieConsent';
import { parseGoogleName } from '@/lib/utils';
import NamePrefixHint from '@/components/NamePrefixHint';

export interface MeetingActivity {
  id: string;
  type: 'main' | 'workshop';
  name: string;
  date?: string;
  selectedDays?: string[];
  format?: 'onsite' | 'online' | 'both';
  maxSeats?: number;
  /** ที่นั่งคงเหลือจากระบบ (มีเฉพาะกิจกรรมที่จำกัดที่นั่ง) */
  remainingSeats?: number;
  usedSeats?: number;
  memberPrice?: number;
  nonMemberPrice?: number;
}

export interface ConferenceAttendee {
  id: string;
  nameTh: string;
  nameEn: string;
  email: string;
  workplace: string;
  position: string;
  positionOther: string;
  /** เลข ว. (ตำแหน่ง 1 RM และ 2 Fellow RM) — ล็อกเมื่อทะเบียนสมาชิกมีแล้ว */
  scientistNo: string;
  memberNo: string;
  selectedPrograms: string[];
  attendanceType: 'onsite' | 'online';
  memberCheckStatus?: 'idle' | 'checking' | 'valid' | 'invalid' | 'mismatch' | 'expired';
  memberCheckMessage?: string;
  verifiedMember?: any;
  /** ฟิลด์ที่ดึงค่ามาจากข้อมูลสมาชิก (มีค่า) → ล็อกไม่ให้แก้ไข ส่วนฟิลด์ที่ว่างยังแก้ไขได้ */
  lockedFields?: MemberLockableField[];
  /** แบบกลุ่ม: สมาชิกที่ลงทะเบียนงานนี้แล้ว — เลือกได้เฉพาะกิจกรรมเพิ่มเติม */
  registeredAddOn?: GroupAddOnInfo | null;
}

/** รายการที่ผู้ลงทะเบียนมีอยู่แล้ว (บริษัทหรือช่องทางที่ลงให้) จาก API ตรวจสอบการลงทะเบียน */
interface RegistrationSourceInfo {
  ticketCode: string | null;
  kind: 'individual' | 'group' | 'attendance';
  companyName: string | null;
  attendeeName: string | null;
  status: string | null;
  activityNames: string[];
}

/** ข้อมูลการลงทะเบียนเดิมของผู้เข้าร่วมในโหมดกลุ่ม (สมาชิกจากเลขสมาชิก บุคคลทั่วไปจากอีเมล) */
interface GroupAddOnInfo {
  memberNo: string;
  /** บุคคลทั่วไป: อีเมลที่ใช้ตรวจสอบ (memberNo ว่าง) */
  email?: string;
  originalSlipId: string | null;
  ticketCode: string | null;
  originalStatus?: string | null;
  registeredActivityIds: string[];
  registeredActivities: Array<{ id: string; name: string; type?: string; pending?: boolean }>;
  /** สรุปว่าลงไว้แล้วผ่านบริษัท/ช่องทางใด */
  registeredVia?: string | null;
  sources?: RegistrationSourceInfo[];
}


/** ข้อมูลลงทะเบียนเพิ่มเติมของผู้เข้าร่วมคนนี้ ใช้ได้เฉพาะเมื่อเลขสมาชิกหรืออีเมลยังตรงกับที่ตรวจสอบไว้ */
const groupAddOnOf = (att?: ConferenceAttendee): GroupAddOnInfo | null => {
  const info = att?.registeredAddOn;
  if (!att || !info) return null;
  if (info.memberNo) return sameMemberNo(info.memberNo, att.memberNo) ? info : null;
  return !att.memberNo.trim() && !!info.email && info.email === att.email.trim().toLowerCase() ? info : null;
};

/**
 * ชื่อในรายการลงทะเบียนเดิมไม่ตรงกับชื่อที่กรอก — ใช้เตือนเผื่อกรอกอีเมล/เลขสมาชิกผิดคน
 * คืนชื่อเดิมเมื่อไม่ตรง หรือ null เมื่อตรงหรือยังไม่มีข้อมูลพอให้เทียบ
 */
const registrationNameMismatch = (
  sources: RegistrationSourceInfo[] | undefined,
  inputNames: Array<string | null | undefined>
): string | null => {
  const clean = (v: string) => v.toLowerCase().replace(/\s+/g, '');
  const inputs = inputNames.map((n) => clean(String(n || ''))).filter(Boolean);
  const names = (sources || []).map((s) => s.attendeeName).filter((n): n is string => Boolean(n && n.trim()));
  if (inputs.length === 0 || names.length === 0 || names.some((n) => inputs.includes(clean(n)))) return null;
  return names[0];
};

// สมาชิกสถานะไม่ปกติ: ลงทะเบียนได้ในราคาบุคคลทั่วไป แนะนำให้ต่ออายุเฉพาะเมื่อแอดมินยังไม่ได้ปิดรับการต่ออายุ
const expiredMemberMessage = (lang: string, renewalBlocked: boolean) =>
  lang === 'th'
    ? `⚠️ สถานะสมาชิกไม่ปกติ ลงทะเบียนต่อได้ในราคาบุคคลทั่วไป${renewalBlocked ? '' : ' หรือต่ออายุสมาชิกเพื่อรับราคาสมาชิก'}`
    : `⚠️ Membership inactive. You can continue at the non-member rate${renewalBlocked ? '.' : ', or renew your membership to get member pricing.'}`;

const isValidEmailFormat = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

type MemberLockableField = 'nameTh' | 'nameEn' | 'email' | 'workplace' | 'position' | 'scientistNo';

/** ข้อมูลรายการลงทะเบียนเดิม (อนุมัติแล้ว) สำหรับการลงทะเบียนกิจกรรมเพิ่มเติม */
interface AddOnInfo {
  identityKey: string;
  originalSlipId: string;
  ticketCode: string | null;
  originalStatus?: 'pending' | 'approved';
  attendanceType: 'onsite' | 'online' | null;
  registeredActivityIds: string[];
  /** pending = อยู่ในรายการที่ยังรอเจ้าหน้าที่ตรวจสอบ */
  registeredActivities: Array<{ id: string; name: string; type?: string; pending?: boolean }>;
  registeredVia?: string | null;
  sources?: RegistrationSourceInfo[];
}

/** รายการลงทะเบียนเดิมแบบกลุ่มหรือที่เจ้าหน้าที่บันทึกให้ (รวมไม่ได้) — ลงกิจกรรมอื่นเป็นรายการใหม่ */
interface PriorRegistrationInfo {
  identityKey: string;
  ticketCode: string | null;
  originalKind?: 'individual' | 'group' | 'attendance' | null;
  originalStatus?: 'pending' | 'approved';
  registeredActivityIds: string[];
  registeredActivities: Array<{ id: string; name: string; type?: string; pending?: boolean }>;
  registeredVia?: string | null;
  sources?: RegistrationSourceInfo[];
}

/** ตัวระบุผู้ลงทะเบียน: เลขสมาชิก หรืออีเมลสำหรับบุคคลทั่วไป */
const addOnIdentityKey = (att?: { memberNo?: string; email?: string }) =>
  att?.memberNo?.trim() || att?.email?.trim().toLowerCase() || '';

const lockedFieldsFrom = (values: Partial<Record<MemberLockableField, string>>): MemberLockableField[] =>
  (Object.keys(values) as MemberLockableField[]).filter((k) => !!values[k]?.toString().trim());


interface LoginViewProps {
  onNavigateToSignup: () => void;
  onGoogleSignIn: () => void;
  onGoogleAutofill?: (tab?: 'conference' | 'membership') => void;
  defaultTab?: 'conference' | 'membership';
  autofillTarget?: 'conference' | 'membership' | null;
  initialGoogleUser?: {
    name?: string | null;
    email?: string | null;
    picture?: string | null;
    given_name?: string | null;
    family_name?: string | null;
  } | null;
  /** แอดมินทำรายการแทนบริษัท: ล็อกเป็นแบบกลุ่มในนามบริษัทนี้ (ไม่ต้องยืนยัน OTP) */
  adminSponsorSession?: SponsorSessionData | null;
  /** แอดมิน: ส่งข้อมูลกลับแทนการไปหน้าชำระเงิน */
  onAdminSubmit?: (type: 'registration' | 'membership', payload: unknown) => void;
  /** ฟอร์มเฉพาะ (เช่น ราคา fellow): ลงทะเบียนแบบกลุ่มในนามบริษัทที่ยืนยันตัวตนผ่านลิงก์ฟอร์ม ด้วยรายการและราคาของฟอร์ม */
  specialForm?: SpecialFormContext | null;
  /** แจ้งการประชุมล่าสุดที่โหลดได้ (ใช้แสดงสถานที่/แผนที่ใน hero หน้า login) */
  onActiveMeetingChange?: (meeting: { meeting_id?: string; meeting_name?: string; description?: string | null; meeting_time?: string | null; location?: string | null; start_date?: string; meeting_date?: string } | null) => void;
}

export interface SpecialFormContext {
  id: string;
  slug: string;
  title: string;
  formType: string;
  /** token จากการยืนยันรหัสผ่านชั่วคราวของฟอร์ม (เซิร์ฟเวอร์ใช้ตรวจสิทธิ์และคำนวณราคา) */
  token: string;
  /** งานประชุมที่แปลงเป็นรายการและราคาของฟอร์มแล้ว */
  meeting: any;
  /** ใช้คูปองสิทธิ์ฟรีของบริษัทในฟอร์มนี้ได้ */
  allowCoupon: boolean;
  sponsorSession: SponsorSessionData;
  /** ออกจากระบบบริษัท หรือหมดเวลาใช้งาน: กลับไปหน้ากรอกอีเมลของฟอร์ม */
  onSessionEnd: () => void;
}

export function formatMeetingDateDisplay(meetingOrDate?: any, lang: 'th' | 'en' = 'th'): string {
  if (!meetingOrDate) return '';
  if (typeof meetingOrDate === 'string' || meetingOrDate instanceof Date) {
    const d = new Date(meetingOrDate);
    if (isNaN(d.getTime())) return String(meetingOrDate);
    const THAI_MONTHS_FULL = [
      'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
      'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
    ];
    if (lang === 'th') {
      return `${d.getUTCDate()} ${THAI_MONTHS_FULL[d.getUTCMonth()]} ${d.getUTCFullYear() + 543}`;
    }
    return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  }

  if (lang === 'th' && meetingOrDate.pricing_tiers?.dateRange?.formatted) {
    return meetingOrDate.pricing_tiers.dateRange.formatted;
  }

  const start = meetingOrDate.start_date || meetingOrDate.meeting_date;
  const end = meetingOrDate.end_date;

  if (!start) return '';
  const dStart = new Date(start);
  if (isNaN(dStart.getTime())) return '';

  const THAI_MONTHS_FULL = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
  ];
  const EN_MONTHS_FULL = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const yStart = dStart.getUTCFullYear();
  const mStart = dStart.getUTCMonth();
  const dayStart = dStart.getUTCDate();

  if (!end) {
    if (lang === 'th') return `${dayStart} ${THAI_MONTHS_FULL[mStart]} ${yStart + 543}`;
    return `${dayStart} ${EN_MONTHS_FULL[mStart]} ${yStart}`;
  }

  const dEnd = new Date(end);
  if (isNaN(dEnd.getTime()) || dStart.toISOString().slice(0, 10) === dEnd.toISOString().slice(0, 10)) {
    if (lang === 'th') return `${dayStart} ${THAI_MONTHS_FULL[mStart]} ${yStart + 543}`;
    return `${dayStart} ${EN_MONTHS_FULL[mStart]} ${yStart}`;
  }

  const yEnd = dEnd.getUTCFullYear();
  const mEnd = dEnd.getUTCMonth();
  const dayEnd = dEnd.getUTCDate();

  if (lang === 'th') {
    if (yStart === yEnd && mStart === mEnd) {
      return `${dayStart} - ${dayEnd} ${THAI_MONTHS_FULL[mStart]} ${yStart + 543}`;
    } else if (yStart === yEnd) {
      return `${dayStart} ${THAI_MONTHS_FULL[mStart]} - ${dayEnd} ${THAI_MONTHS_FULL[mEnd]} ${yStart + 543}`;
    } else {
      return `${dayStart} ${THAI_MONTHS_FULL[mStart]} ${yStart + 543} - ${dayEnd} ${THAI_MONTHS_FULL[mEnd]} ${yEnd + 543}`;
    }
  } else {
    if (yStart === yEnd && mStart === mEnd) {
      return `${dayStart} - ${dayEnd} ${EN_MONTHS_FULL[mStart]} ${yStart}`;
    } else if (yStart === yEnd) {
      return `${dayStart} ${EN_MONTHS_FULL[mStart]} - ${dayEnd} ${EN_MONTHS_FULL[mEnd]} ${yStart}`;
    } else {
      return `${dayStart} ${EN_MONTHS_FULL[mStart]} ${yStart} - ${dayEnd} ${EN_MONTHS_FULL[mEnd]} ${yEnd}`;
    }
  }
}

export function LoginView({
  onNavigateToSignup,
  onGoogleSignIn,
  onGoogleAutofill,
  defaultTab = 'conference',
  autofillTarget = null,
  initialGoogleUser,
  adminSponsorSession = null,
  onAdminSubmit,
  specialForm = null,
  onActiveMeetingChange,
}: LoginViewProps) {
  const router = useRouter();
  const isAdminMode = Boolean(adminSponsorSession);
  const isSpecialForm = Boolean(specialForm);
  // แอดมินทำรายการแทน หรือฟอร์มเฉพาะ: ไม่แสดงส่วนหัว แท็บสมัครสมาชิก และส่วนท้ายของหน้าแรก
  const hidePublicChrome = isAdminMode || isSpecialForm;
  // ช่วงปิดปรับปรุง: หน้าสาธารณะซ่อนฟอร์มลงทะเบียนงานประชุม แท็บสมัครสมาชิกยังเปิด (แอดมินและฟอร์มเฉพาะยังใช้ได้)
  const publicFormsClosed = SYSTEM_MAINTENANCE && !hidePublicChrome;
  const { lang, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'conference' | 'membership'>(defaultTab);
  const [autofillSuccess, setAutofillSuccess] = useState(false);

  // Active Meeting state
  const [activeMeeting, setActiveMeeting] = useState<any | null>(null);
  const [loadingMeeting, setLoadingMeeting] = useState(true);

  useEffect(() => {
    onActiveMeetingChange?.(activeMeeting);
  }, [activeMeeting, onActiveMeetingChange]);

  // Registration Mode: Individual vs Group
  const [regMode, setRegMode] = useState<'individual' | 'group'>(adminSponsorSession || specialForm ? 'group' : 'individual');
  const [activeAttendeeIdx, setActiveAttendeeIdx] = useState(0);

  // Corporate Sponsor Auth Modal state & Inactivity Tracker (5 Mins)
  const [sponsorAuthModalOpen, setSponsorAuthModalOpen] = useState(false);
  const [sponsorSession, setSponsorSession] = useState<SponsorSessionData | null>(adminSponsorSession || specialForm?.sponsorSession || null);
  const [sponsorSecondsRemaining, setSponsorSecondsRemaining] = useState<number>(300);
  const lastSponsorActivityRef = useRef<number>(Date.now());

  // Fast attendee switch animation state
  const [isSwitchingPerson, setIsSwitchingPerson] = useState(false);
  const [switchingLabel, setSwitchingLabel] = useState('');

  // Multi-Attendee State
  // แอดมินปิดรับการต่ออายุสมาชิก: ไม่แนะนำให้สมาชิกเดิมต่ออายุ
  // การตั้งค่าระบบจากหน้าตั้งค่าแอดมิน (ข้อมูลสมาคม ข้อความรับใบเสร็จ การปิดรับต่ออายุ)
  const publicSettings = usePublicSettings();
  const renewalBlocked = publicSettings.block_membership_renewal;
  const [attendees, setAttendees] = useState<ConferenceAttendee[]>([
    {
      id: '1',
      nameTh: '',
      nameEn: '',
      email: '',
      workplace: '',
      position: '',
      positionOther: '',
      scientistNo: '',
      memberNo: '',
      selectedPrograms: ['main'],
      attendanceType: 'onsite',
    },
  ]);

  // คำขอใบเสร็จรับเงิน (หนึ่งรายการต่อการลงทะเบียน)
  const [receiptRequest, setReceiptRequest] = useState<ReceiptRequest>(EMPTY_RECEIPT_REQUEST);
  const updateReceiptRequest = (patch: Partial<ReceiptRequest>) => setReceiptRequest(prev => ({ ...prev, ...patch }));

  // Coupon State
  const [couponCodeInput, setCouponCodeInput] = useState('');
  const [couponState, setCouponState] = useState<{
    code: string;
    companyName: string;
    discountType: string;
    discountValue: number;
    discountAmount: number;
    netPrice: number;
    description: string;
    remainingUses?: number;
    remainingSeats?: number;
  } | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [couponError, setCouponError] = useState('');
  const [couponSuccessMsg, setCouponSuccessMsg] = useState('');

  // Handle coupon validation
  const handleApplyCoupon = async (codeOverride?: string): Promise<any | null> => {
    const code = (codeOverride || couponCodeInput).trim().toUpperCase();
    if (!code) {
      setCouponError(lang === 'th' ? 'กรุณาระบุรหัสคูปอง' : 'Please enter coupon code');
      return null;
    }

    setCouponLoading(true);
    setCouponError('');
    setCouponSuccessMsg('');

    try {
      const res = await fetch('/api/sponsors/portal/validate-coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          meetingId: activeMeeting?.meeting_id,
          basePrice: activeMeeting?.base_price || 0,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.valid) {
        const errMsg = data.message || (lang === 'th' ? 'รหัสคูปองไม่ถูกต้องหรือหมดอายุแล้ว' : 'Invalid or expired coupon code');
        setCouponError(errMsg);
        setCouponState(null);
        return null;
      }

      const usesLeft = typeof data.coupon.remaining_uses === 'number' ? data.coupon.remaining_uses : 9999;
      const verified = {
        code: data.coupon.code,
        companyName: data.coupon.company_name,
        discountType: data.coupon.discount_type,
        discountValue: data.coupon.discount_value,
        discountAmount: data.coupon.discount_amount,
        netPrice: data.coupon.net_price,
        description: data.coupon.discount_description,
        remainingUses: usesLeft,
        remainingSeats: usesLeft,
      };
      setCouponState(verified);
      setCouponCodeInput(data.coupon.code);
      setCouponSuccessMsg(
        lang === 'th'
          ? `✓ ใช้งานคูปองสำเร็จ: ${data.coupon.company_name} (${data.coupon.discount_description})`
          : `✓ Coupon applied: ${data.coupon.company_name} (${data.coupon.discount_description})`
      );
      return verified;
    } catch (err) {
      const errTxt = lang === 'th' ? 'เกิดข้อผิดพลาดในการตรวจสอบคูปอง' : 'Failed to validate coupon';
      setCouponError(errTxt);
      return null;
    } finally {
      setCouponLoading(false);
    }
  };


  const handleClearCoupon = () => {
    setCouponCodeInput('');
    setCouponState(null);
    setCouponError('');
    setCouponSuccessMsg('');
  };

  // เซิร์ฟเวอร์ปฏิเสธ session บริษัท (หมดอายุ / ไม่ตรงกับบริษัท): ล้าง session แล้วให้ยืนยันตัวตนใหม่ โดยเก็บรายชื่อที่กรอกไว้
  const handleSponsorSessionRejected = () => {
    clearSponsorActivity();
    if (specialForm) {
      specialForm.onSessionEnd();
      return;
    }
    setSponsorSession(null);
    setCouponState(null);
    setCouponCodeInput('');
    setCouponError('');
    setCouponSuccessMsg('');
    setSponsorAuthModalOpen(true);
  };

  const handleSponsorLogout = () => {
    if (!isAdminMode) clearSponsorActivity();
    if (specialForm) {
      try {
        localStorage.removeItem('conference_registration');
      } catch (e) { }
      specialForm.onSessionEnd();
      return;
    }
    setSponsorSession(adminSponsorSession);
    setRegMode(adminSponsorSession ? 'group' : 'individual');
    setCouponState(null);
    setCouponCodeInput('');
    setCouponError('');
    setCouponSuccessMsg('');
    const acts = Array.isArray(activeMeeting?.activities) ? activeMeeting.activities : [];
    const defaultProgId = acts.length > 0 ? (acts.find(isMainProgram)?.id || acts[0].id) : 'main';
    setAttendees([{
      id: '1',
      nameTh: '',
      nameEn: '',
      email: '',
      workplace: '',
      position: '',
      positionOther: '',
      scientistNo: '',
      memberNo: '',
      selectedPrograms: [defaultProgId],
      attendanceType: 'onsite',
      memberCheckStatus: 'idle',
      memberCheckMessage: '',
    }]);
    setActiveAttendeeIdx(0);
    if (isAdminMode) return;
    try {
      localStorage.removeItem('conference_registration');
    } catch (e) { }
  };

  const triggerPersonSwitch = (newIdx: number) => {
    setSwitchingLabel(lang === 'th' ? `ผู้ลงทะเบียนคนที่ ${newIdx + 1}` : `Attendee #${newIdx + 1}`);
    setIsSwitchingPerson(true);
    setActiveAttendeeIdx(newIdx);
    setTimeout(() => {
      setIsSwitchingPerson(false);
    }, 200);
  };

  // Fetch Latest Active Meeting on mount
  useEffect(() => {
    let isMounted = true;
    setLoadingMeeting(true);
    (specialForm
      ? Promise.resolve({ success: true, data: specialForm.meeting })
      : fetch('/api/meetings?action=latest').then(res => res.json()))
      .then(data => {
        if (isMounted) {
          if (data.success && data.data) {
            setActiveMeeting(data.data);
            const acts = Array.isArray(data.data.activities) ? data.data.activities : [];
            const defaultProgId = acts.length > 0 ? (acts.find(isMainProgram)?.id || acts[0].id) : 'main';

            // Check if returning explicitly from payment page with restore=1 flag
            try {
              const isRestoreRequested = typeof window !== 'undefined' && window.location.search.includes('restore=1');
              const savedDraftStr = typeof window !== 'undefined' ? localStorage.getItem('conference_registration') : null;

              if (isRestoreRequested && savedDraftStr) {
                const savedDraft = JSON.parse(savedDraftStr);
                if (
                  savedDraft &&
                  savedDraft.meetingId === data.data.meeting_id &&
                  // ร่างจากฟอร์มเฉพาะกู้คืนได้เฉพาะในฟอร์มเดิม (ราคาต่างกัน)
                  (savedDraft.specialForm?.id || null) === (specialForm?.id || null)
                ) {
                  if (savedDraft.isGroup && Array.isArray(savedDraft.attendees) && savedDraft.attendees.length > 0) {
                    setRegMode('group');
                    setAttendees(savedDraft.attendees.map((att: any, idx: number) => ({
                      id: att.id || String(idx + 1),
                      nameTh: att.nameTh || '',
                      nameEn: att.nameEn || '',
                      email: att.email || '',
                      workplace: att.workplace || '',
                      position: att.positionCode || att.position || '',
                      positionOther: (att.positionCode === 'อื่นๆ' || att.positionCode === '0 อื่นๆ') ? (att.position || '') : '',
                      scientistNo: att.scientistNo || '',
                      memberNo: att.memberNo || '',
                      selectedPrograms: att.selectedProgramIds || att.selectedPrograms || [defaultProgId],
                      attendanceType: att.attendanceType || 'onsite',
                      memberCheckStatus: att.memberNo ? 'valid' : 'idle',
                      memberCheckMessage: att.memberNo ? '✓ ข้อมูลที่เคยตรวจสอบแล้ว' : '',
                      lockedFields: att.memberNo
                        ? (att.lockedFields || lockedFieldsFrom({ nameTh: att.nameTh, nameEn: att.nameEn, email: att.email, workplace: att.workplace, position: att.positionCode || att.position, scientistNo: att.memberScientistNo }))
                        : [],
                    })));
                  } else {
                    setRegMode('individual');
                    setAttendees([{
                      id: '1',
                      nameTh: savedDraft.nameTh || '',
                      nameEn: savedDraft.nameEn || '',
                      email: savedDraft.email || '',
                      workplace: savedDraft.workplace || '',
                      position: savedDraft.positionCode || savedDraft.position || '',
                      positionOther: (savedDraft.positionCode === 'อื่นๆ' || savedDraft.positionCode === '0 อื่นๆ') ? (savedDraft.position || '') : '',
                      scientistNo: savedDraft.scientistNo || '',
                      memberNo: savedDraft.memberNo || '',
                      selectedPrograms: savedDraft.selectedProgramIds || [defaultProgId],
                      attendanceType: savedDraft.attendanceType || 'onsite',
                      memberCheckStatus: savedDraft.memberNo ? 'valid' : 'idle',
                      memberCheckMessage: '',
                      lockedFields: savedDraft.memberNo
                        ? (savedDraft.lockedFields || lockedFieldsFrom({ nameTh: savedDraft.nameTh, nameEn: savedDraft.nameEn, email: savedDraft.email, workplace: savedDraft.workplace, position: savedDraft.positionCode || savedDraft.position, scientistNo: savedDraft.memberScientistNo }))
                        : [],
                    }]);
                  }

                  // session บริษัทกู้คืนได้เฉพาะเมื่อยังไม่ครบ 5 นาทีนับจากที่ใช้งานล่าสุด (นับต่อเนื่องจากหน้าสรุปชำระเงิน)
                  // ฟอร์มเฉพาะใช้ session จากหน้าฟอร์ม (ตรวจเวลาเดียวกันก่อนแสดงฟอร์มแล้ว)
                  const sponsorExpired = !!savedDraft.sponsorSession && !specialForm && !isSponsorActivityFresh();
                  if (savedDraft.couponData && !sponsorExpired) {
                    setCouponState(savedDraft.couponData);
                    setCouponCodeInput(savedDraft.couponData.code || '');
                  }
                  if (savedDraft.sponsorSession && !specialForm) {
                    if (sponsorExpired) {
                      clearSponsorActivity();
                      setSponsorAuthModalOpen(true);
                      alert(
                        lang === 'th'
                          ? 'เซสชันของบริษัทหมดอายุเนื่องจากไม่มีการใช้งานเกิน 5 นาที กรุณายืนยันตัวตนด้วยรหัสผ่านชั่วคราวอีกครั้ง ข้อมูลผู้ลงทะเบียนที่กรอกไว้ยังอยู่'
                          : 'The company session expired after 5 minutes of inactivity. Please verify again with a new OTP. Your attendee details are kept.'
                      );
                    } else {
                      // ตัวนับ 5 นาทีนับต่อจากเวลาที่ใช้งานล่าสุด (ดู effect ตรวจการไม่ใช้งาน)
                      setSponsorSession(savedDraft.sponsorSession);
                    }
                  }

                  // Clean URL query flag
                  if (typeof window !== 'undefined') {
                    window.history.replaceState({}, '', window.location.pathname + '?tab=conference');
                  }
                  setLoadingMeeting(false);
                  return;
                }
              } else if (!isAdminMode) {
                // Normal refresh / visit: clear old stale storage
                if (typeof window !== 'undefined') {
                  localStorage.removeItem('conference_registration');
                }
              }
            } catch (draftErr) {
              console.error('Error handling draft conference registration:', draftErr);
            }

            setAttendees(prev => prev.map(a => ({
              ...a,
              selectedPrograms: [defaultProgId]
            })));
          } else {
            setActiveMeeting(null);
          }
          setLoadingMeeting(false);
        }
      })
      .catch(err => {
        console.error('Error fetching latest active meeting:', err);
        if (isMounted) {
          setActiveMeeting(null);
          setLoadingMeeting(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Compute effective activities list
  const effectiveActivities: MeetingActivity[] = useMemo(() => {
    if (!activeMeeting) return [];
    if (Array.isArray(activeMeeting.activities) && activeMeeting.activities.length > 0) {
      return activeMeeting.activities;
    }
    return [
      {
        id: 'main',
        type: 'main',
        name: activeMeeting.meeting_name || 'Main Program',
        date: activeMeeting ? formatMeetingDateDisplay(activeMeeting, lang) : undefined,
      }
    ];
  }, [activeMeeting, lang]);

  const currentAttendee = attendees[activeAttendeeIdx] || attendees[0];

  // ลงทะเบียนเพิ่มเติม: ใช้ได้เฉพาะรายบุคคล และต้องตรงกับผู้ลงทะเบียนที่ตรวจสอบไว้
  const [addOnInfo, setAddOnInfo] = useState<AddOnInfo | null>(null);
  const activeAddOn =
    regMode === 'individual' && addOnInfo && addOnInfo.identityKey === addOnIdentityKey(attendees[0])
      ? addOnInfo
      : null;
  const [priorRegInfo, setPriorRegInfo] = useState<PriorRegistrationInfo | null>(null);
  const activePriorReg =
    regMode === 'individual' && !activeAddOn && priorRegInfo && priorRegInfo.identityKey === addOnIdentityKey(attendees[0])
      ? priorRegInfo
      : null;
  // กิจกรรมที่ลงทะเบียนแล้วของผู้ลงทะเบียนที่กำลังแก้ไข (รายบุคคลหรือแต่ละคนในกลุ่ม)
  const currentAddOn: Pick<AddOnInfo, 'ticketCode' | 'originalStatus' | 'registeredActivityIds' | 'registeredActivities'> | null =
    regMode === 'individual'
      ? activeAddOn || activePriorReg
      : (() => {
        const g = groupAddOnOf(currentAttendee);
        return g ? { ...g, originalStatus: g.originalStatus === 'pending' ? 'pending' : 'approved' } : null;
      })();

  // ลงไว้แล้วผ่านบริษัท/ช่องทางใด และเตือนเมื่อชื่อในรายการเดิมไม่ตรงกับชื่อที่กรอก
  const currentRegistrationInfo: { registeredVia?: string | null; sources?: RegistrationSourceInfo[] } | null =
    regMode === 'individual' ? activeAddOn || activePriorReg : groupAddOnOf(currentAttendee);
  const currentRegisteredVia = currentRegistrationInfo?.registeredVia || null;
  const currentNameMismatch = currentRegistrationInfo
    ? registrationNameMismatch(currentRegistrationInfo.sources, [currentAttendee?.nameTh, currentAttendee?.nameEn])
    : null;

  const isMemberFieldLocked = (field: MemberLockableField) =>
    currentAttendee?.memberCheckStatus === 'valid' && !!currentAttendee.lockedFields?.includes(field);

  const updateCurrentAttendee = (field: keyof ConferenceAttendee, value: any) => {
    setAttendees(prev => prev.map((att, idx) => {
      if (idx !== activeAttendeeIdx) return att;
      let sanitized = value;
      if (field === 'nameTh') {
        sanitized = value.replace(/[^\u0E00-\u0E7F\s\.\-]/g, '');
      } else if (field === 'nameEn') {
        sanitized = value.replace(/[^a-zA-Z\s\.\-']/g, '');
      } else if (field === 'memberNo') {
        sanitized = value.replace(/\D/g, '').slice(0, MEMBER_NO_MAX_LENGTH);
        if (!sanitized) {
          return {
            ...att,
            memberNo: '',
            nameTh: '',
            nameEn: '',
            email: '',
            position: '',
            positionOther: '',
            scientistNo: '',
            workplace: '',
            memberCheckStatus: 'idle',
            memberCheckMessage: '',
            verifiedMember: null,
          };
        }
      }
      return { ...att, [field]: sanitized };
    }));
  };

  const handleAddAttendee = () => {
    const newId = Date.now().toString();
    const defaultProgId = effectiveActivities.length > 0 ? (effectiveActivities.find(isMainProgram)?.id || effectiveActivities[0].id) : 'main';
    const newIdx = attendees.length;
    setAttendees(prev => [
      ...prev,
      {
        id: newId,
        nameTh: '',
        nameEn: '',
        email: '',
        workplace: '',
        position: '',
        positionOther: '',
        scientistNo: '',
        memberNo: '',
        selectedPrograms: [defaultProgId],
        attendanceType: 'onsite',
        memberCheckStatus: 'idle',
      }
    ]);
    triggerPersonSwitch(newIdx);
  };

  const handleRemoveAttendee = (idxToRemove: number) => {
    if (attendees.length <= 1) return;
    setAttendees(prev => prev.filter((_, idx) => idx !== idxToRemove));
    if (activeAttendeeIdx >= idxToRemove) {
      const nextIdx = Math.max(0, activeAttendeeIdx - 1);
      triggerPersonSwitch(nextIdx);
    }
  };

  const handleCopyWorkplaceToAll = () => {
    const wp = currentAttendee?.workplace?.trim() || '';
    if (!wp) {
      alert(lang === 'th' ? 'กรุณาระบุหน่วยงาน/สถานที่ทำงานของท่านปัจจุบันก่อนคัดลอก' : 'Please enter workplace first');
      return;
    }
    setAttendees(prev => prev.map(att => ({ ...att, workplace: wp })));
    alert(lang === 'th' ? `คัดลอก "${wp}" ไปยังผู้ลงทะเบียนทั้งหมดแล้ว` : `Copied "${wp}" to all attendees`);
  };

  // Debounced Member Verification & Profile Autofill for current attendee
  useEffect(() => {
    const memNo = currentAttendee?.memberNo?.trim();
    const nameTh = currentAttendee?.nameTh?.trim() || '';
    const nameEn = currentAttendee?.nameEn?.trim() || '';

    if (!memNo) {
      if (currentAttendee?.verifiedMember || currentAttendee?.memberCheckStatus === 'valid') {
        setAttendees(prev => prev.map((att, idx) => {
          if (idx !== activeAttendeeIdx) return att;
          return {
            ...att,
            nameTh: '',
            nameEn: '',
            email: '',
            position: '',
            positionOther: '',
            scientistNo: '',
            workplace: '',
            memberCheckStatus: 'idle',
            memberCheckMessage: '',
            verifiedMember: null,
          };
        }));
      } else {
        updateCurrentAttendee('memberCheckStatus', 'idle');
        updateCurrentAttendee('memberCheckMessage', '');
        updateCurrentAttendee('verifiedMember', null);
      }
      return;
    }

    updateCurrentAttendee('memberCheckStatus', 'checking');
    updateCurrentAttendee(
      'memberCheckMessage',
      lang === 'th' ? '⏳ กำลังตรวจสอบและค้นหาข้อมูลสมาชิก...' : '⏳ Checking & searching member info...'
    );

    const timer = setTimeout(async () => {
      try {
        let data: any;
        if (sponsorSession?.sponsorId && sponsorSession?.contactEmail) {
          const res = await fetch('/api/sponsors/portal/verify-member', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(sponsorSession.sessionToken ? { 'x-session-token': sponsorSession.sessionToken } : {}),
            },
            body: JSON.stringify({
              memberNo: memNo,
              meetingId: activeMeeting?.meeting_id,
              // ── ยืนยันตัวตน sponsor (required) ──
              sponsorId: sponsorSession.sponsorId,
              contactEmail: sponsorSession.contactEmail,
              allowAddOn: true,
            }),
          });
          // สิทธิ์บริษัทหมดอายุ / ระบบขัดข้อง ต้องแยกจาก "ไม่พบเลขสมาชิก" เพื่อไม่ให้ผู้กรอกเข้าใจผิด
          data = res.status === 401
            ? { sessionExpired: true }
            : await res.json().catch(() => ({ checkFailed: true }));
          if (!res.ok && !data.sessionExpired) data = { ...data, checkFailed: true };
        } else {
          // ลงทะเบียนรายบุคคล (ไม่มี sponsor session) → ใช้ endpoint ตรวจสอบสมาชิกสาธารณะ
          const res = await fetch(`/api/members/verify/${encodeURIComponent(memNo)}`);
          const result = await res.json().catch(() => null);
          const m = result?.success ? result.data : null;
          if (!m) {
            data = res.status === 404 ? { valid: false, notFound: true } : { valid: false, checkFailed: true, message: result?.error };
          } else {
            const status = (m.membership_status || '').toString();
            const member = {
              member_no: m.member_no,
              fullNameTh: m.full_name_th || '',
              fullNameEn: m.full_name_en || '',
              email: m.email || '',
              workplace: m.workplace || '',
              position: m.position || m.job_category || '',
              scientistNo: m.scientist_reg_no || '',
              membership_status: status,
            };
            let alreadyRegistered = false;
            let regData: any = null;
            if (activeMeeting?.meeting_id && m.member_no) {
              const regRes = await fetch(
                `/api/meetings/${encodeURIComponent(activeMeeting.meeting_id)}/check-registration?memberNo=${encodeURIComponent(m.member_no)}`
              );
              regData = await regRes.json().catch(() => null);
              alreadyRegistered = !!regData?.isRegistered;
            }
            const addOn = alreadyRegistered && regData?.canAddOn && regData.addOn ? regData.addOn : null;
            if (addOn) {
              setAddOnInfo({ ...addOn, identityKey: memNo });
            }
            // ลงไว้แล้วแบบกลุ่ม/เจ้าหน้าที่บันทึกให้: ดึงข้อมูลได้ตามปกติ แล้วตรวจกิจกรรมซ้ำตอนเลือกโปรแกรมและตอนดำเนินการต่อ
            const prior = alreadyRegistered && !addOn && regData?.canRegisterSeparately && regData.priorRegistration
              ? regData.priorRegistration
              : null;
            setPriorRegInfo(prior ? { ...prior, identityKey: memNo } : null);
            data = alreadyRegistered && !addOn && !prior
              ? { valid: false, alreadyRegistered: true, addOnMessage: regData?.addOnMessage || null }
              : !status || status.toLowerCase() === 'active'
                ? { valid: true, member, addOn, prior }
                : { valid: false, member };
          }
        }
        if (data.valid && data.member) {
          const addOnRegisteredIds: string[] =
            data.addOn?.registeredActivityIds || data.prior?.registeredActivityIds || [];
          const alreadyRegisteredInfo = data.addOn || data.prior;
          setAttendees(prev => prev.map((att, idx) => {
            if (idx !== activeAttendeeIdx) return att;
            // Autofill fields strictly from verified member profile
            const nextNameTh = data.member.fullNameTh || '';
            const nextNameEn = data.member.fullNameEn || '';
            const nextEmail = data.member.email || att.email || '';
            const nextPosition = data.member.position || '';
            const nextWorkplace = data.member.workplace || att.workplace || '';
            // เลข ว. ที่ทะเบียนสมาชิกมีแล้ว: นำมาแสดงและล็อก ถ้ายังไม่มีให้กรอกครั้งนี้ครั้งเดียว
            const nextScientistNo = data.member.scientistNo || data.member.scientist_reg_no || '';

            return {
              ...att,
              nameTh: nextNameTh,
              nameEn: nextNameEn,
              email: nextEmail,
              position: nextPosition,
              workplace: nextWorkplace,
              scientistNo: nextScientistNo || att.scientistNo,
              memberCheckStatus: 'valid',
              lockedFields: lockedFieldsFrom({
                nameTh: data.member.fullNameTh,
                nameEn: data.member.fullNameEn,
                email: data.member.email,
                workplace: data.member.workplace,
                position: data.member.position,
                scientistNo: nextScientistNo,
              }),
              memberCheckMessage: data.prior
                ? (lang === 'th'
                  ? `✅ ${data.member.fullNameTh || data.member.fullNameEn} #${data.member.member_no} ลงทะเบียนงานประชุมนี้ไว้แล้ว${data.prior.ticketCode ? ` รหัส ${data.prior.ticketCode}` : ''} เลือกกิจกรรมที่ยังไม่ได้ลงทะเบียนได้ ระบบจะสร้างเป็นรายการลงทะเบียนใหม่`
                  : `✅ ${data.member.fullNameEn || data.member.fullNameTh} #${data.member.member_no} is already registered${data.prior.ticketCode ? ` (${data.prior.ticketCode})` : ''}. You can register other activities as a new registration.`)
                : data.addOn
                ? (lang === 'th'
                  ? `✅ ${data.member.fullNameTh || data.member.fullNameEn} #${data.member.member_no} ลงทะเบียนงานประชุมนี้แล้ว สามารถเลือกกิจกรรมเพิ่มเติมได้`
                  : `✅ ${data.member.fullNameEn || data.member.fullNameTh} #${data.member.member_no} is already registered. You can add more activities.`)
                : (lang === 'th'
                  ? `✅ พบข้อมูลสมาชิก: ${data.member.fullNameTh || data.member.fullNameEn} (#${data.member.member_no})`
                  : `✅ Member found: ${data.member.fullNameTh || data.member.fullNameEn} (#${data.member.member_no})`),
              verifiedMember: data.member,
              // ลงทะเบียนเพิ่มเติม: ล้างกิจกรรมที่ลงทะเบียนไว้แล้วออกจากรายการที่เลือก
              registeredAddOn: sponsorSession && data.addOn ? data.addOn : null,
              ...(alreadyRegisteredInfo
                ? {
                  selectedPrograms: att.selectedPrograms.filter(id => !addOnRegisteredIds.includes(id)),
                  attendanceType: data.addOn?.attendanceType || att.attendanceType,
                }
                : {}),
            };
          }));
        } else if (data.alreadyRegistered) {
          setAttendees(prev => prev.map((att, idx) => {
            if (idx !== activeAttendeeIdx) return att;
            return {
              ...att,
              nameTh: '',
              nameEn: '',
              email: '',
              position: '',
              positionOther: '',
              scientistNo: '',
              workplace: '',
              memberCheckStatus: 'invalid',
              memberCheckMessage: lang === 'th'
                ? `⚠️ สมาชิกหมายเลขนี้ได้ลงทะเบียนงานประชุมนี้แล้ว${data.addOnMessage ? ` ${data.addOnMessage}` : ''}`
                : '⚠️ This member has already registered for this conference',
              verifiedMember: null,
            };
          }));
        } else if (data.member && !isActiveMembershipStatus(data.member.membership_status)) {
          // สมาชิกหมดอายุ: ลงทะเบียนต่อได้โดยไม่ต้องต่ออายุ (คิดอัตราบุคคลทั่วไป) จึงดึงข้อมูลเดิมมาให้ แต่ไม่ล็อกช่อง
          setAttendees(prev => prev.map((att, idx) => {
            if (idx !== activeAttendeeIdx) return att;
            return {
              ...att,
              nameTh: data.member.fullNameTh || '',
              nameEn: data.member.fullNameEn || '',
              email: data.member.email || '',
              position: data.member.position || '',
              positionOther: '',
              scientistNo: data.member.scientistNo || data.member.scientist_reg_no || '',
              workplace: data.member.workplace || '',
              memberCheckStatus: 'expired',
              memberCheckMessage: expiredMemberMessage(lang, renewalBlocked),
              lockedFields: [],
              verifiedMember: null,
            };
          }));
        } else if (data.sessionExpired) {
          updateCurrentAttendee('memberCheckStatus', 'invalid');
          updateCurrentAttendee('verifiedMember', null);
          updateCurrentAttendee(
            'memberCheckMessage',
            isAdminMode
              ? (lang === 'th' ? '⚠️ สิทธิ์ผู้ดูแลระบบหมดอายุ กรุณาเข้าสู่ระบบใหม่' : '⚠️ Admin session expired. Please sign in again.')
              : (lang === 'th'
                ? '⚠️ สิทธิ์การเข้าใช้งานของบริษัทหมดอายุ กรุณายืนยันตัวตนด้วยรหัสผ่านชั่วคราวอีกครั้ง ระบบจะตรวจเลขสมาชิกให้ใหม่'
                : '⚠️ Company session expired. Please verify again with a new OTP and the member number will be re-checked.')
          );
          if (!isAdminMode) handleSponsorSessionRejected();
        } else if (!data.notFound) {
          // ระบบตรวจสอบไม่สำเร็จ (ส่งคำขอถี่เกิน / ขัดข้อง / อินเทอร์เน็ตหลุด): ไม่ล้างข้อมูลที่กรอกไว้
          updateCurrentAttendee('memberCheckStatus', 'invalid');
          updateCurrentAttendee('verifiedMember', null);
          updateCurrentAttendee(
            'memberCheckMessage',
            lang === 'th'
              ? `⚠️ ตรวจสอบเลขสมาชิกไม่สำเร็จ${data.message || data.error ? `: ${data.message || data.error}` : ''} กรุณาลองใหม่อีกครั้ง`
              : '⚠️ Could not verify the member number. Please try again.'
          );
        } else {
          setAttendees(prev => prev.map((att, idx) => {
            if (idx !== activeAttendeeIdx) return att;
            return {
              ...att,
              nameTh: '',
              nameEn: '',
              email: '',
              position: '',
              positionOther: '',
              scientistNo: '',
              workplace: '',
              memberCheckStatus: 'invalid',
              memberCheckMessage: lang === 'th'
                ? `❌ ไม่พบเลขสมาชิก "${memNo}" ในระบบ กรุณาตรวจสอบให้ถูกต้อง หรือลบออกหากไม่ใช่สมาชิก`
                : `❌ Member No. "${memNo}" not found. Please check it, or clear it if you are not a member.`,
              verifiedMember: null,
            };
          }));
        }
      } catch (err) {
        // เชื่อมต่อไม่สำเร็จ: ไม่ล้างข้อมูลที่กรอกไว้ ให้ลองใหม่
        updateCurrentAttendee('memberCheckStatus', 'invalid');
        updateCurrentAttendee('verifiedMember', null);
        updateCurrentAttendee(
          'memberCheckMessage',
          lang === 'th' ? '⚠️ เชื่อมต่อระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' : '⚠️ Connection failed. Please try again.'
        );
      }
    }, 450);

    return () => clearTimeout(timer);
  }, [currentAttendee?.memberNo, activeAttendeeIdx, activeMeeting?.meeting_id, sponsorSession?.sponsorId, sponsorSession?.sessionToken]);

  // ผู้ที่ไม่ได้ตรวจสอบผ่านเลขสมาชิก (บุคคลทั่วไปจากอีเมล / สมาชิกหมดอายุจากเลขสมาชิก):
  // ตรวจว่าลงทะเบียนไว้แล้วหรือยัง จากบริษัทใดหรือช่องทางใดก็ได้ แล้วล็อกกิจกรรมที่ลงไว้ ให้เลือกได้เฉพาะกิจกรรมเพิ่ม
  const unverifiedIdentity = (() => {
    const memNo = currentAttendee?.memberNo?.trim() || '';
    const mail = currentAttendee?.email?.trim().toLowerCase() || '';
    if (memNo) return currentAttendee?.memberCheckStatus === 'expired' ? { memberNo: memNo, email: '' } : null;
    return mail && isValidEmailFormat(mail) ? { memberNo: '', email: mail } : null;
  })();
  const unverifiedIdentityKey = unverifiedIdentity ? `${unverifiedIdentity.memberNo}|${unverifiedIdentity.email}` : '';
  useEffect(() => {
    const meetingId = activeMeeting?.meeting_id;
    if (!unverifiedIdentity || !meetingId) return;
    const attendeeIdx = activeAttendeeIdx;
    const identityKey = unverifiedIdentity.memberNo || unverifiedIdentity.email;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const query = unverifiedIdentity.memberNo
          ? `memberNo=${encodeURIComponent(unverifiedIdentity.memberNo)}`
          : `email=${encodeURIComponent(unverifiedIdentity.email)}`;
        const res = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}/check-registration?${query}`, { cache: 'no-store' });
        const data = await res.json().catch(() => null);
        if (cancelled || !data?.success) return;
        const info = data.isRegistered ? data.addOn || data.priorRegistration || null : null;

        if (regMode === 'individual') {
          setAddOnInfo(data.isRegistered && data.canAddOn && data.addOn ? { ...data.addOn, identityKey } : null);
          setPriorRegInfo(
            data.isRegistered && !data.canAddOn && data.canRegisterSeparately && data.priorRegistration
              ? { ...data.priorRegistration, identityKey }
              : null
          );
        }

        setAttendees(prev => prev.map((att, idx) => {
          if (idx !== attendeeIdx) return att;
          // ข้อมูลเปลี่ยนไปแล้วระหว่างรอผล
          const stillSame = unverifiedIdentity.memberNo
            ? sameMemberNo(att.memberNo, unverifiedIdentity.memberNo)
            : !att.memberNo.trim() && att.email.trim().toLowerCase() === unverifiedIdentity.email;
          if (!stillSame) return att;
          if (!info) {
            return groupAddOnOf(att) ? { ...att, registeredAddOn: null } : att;
          }
          const registeredIds: string[] = (info.registeredActivityIds || []).map(String);
          return {
            ...att,
            registeredAddOn: regMode === 'group'
              ? {
                memberNo: unverifiedIdentity.memberNo,
                email: unverifiedIdentity.email || undefined,
                originalSlipId: info.originalSlipId ?? null,
                ticketCode: info.ticketCode ?? null,
                originalStatus: info.originalStatus ?? null,
                registeredActivityIds: registeredIds,
                registeredActivities: info.registeredActivities || [],
                registeredVia: data.registeredVia ?? null,
                sources: data.sources || [],
              }
              : null,
            selectedPrograms: att.selectedPrograms.filter(id => !registeredIds.includes(String(id))),
          };
        }));
      } catch (err) {
        console.error('Failed to check existing registration:', err);
      }
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unverifiedIdentityKey, activeAttendeeIdx, activeMeeting?.meeting_id, regMode]);

  // แอดมินทำรายการแทนบริษัท: ดึงคูปองปัจจุบันของบริษัทมากรอกและตรวจสอบให้อัตโนมัติ
  // (คูปองใช้ได้ 1 ครั้ง หลังบันทึกระบบจะออกรหัสใหม่ให้ตามสิทธิ์คงเหลือ)
  const [adminCouponQuota, setAdminCouponQuota] = useState<{ remaining: number; total: number } | null>(null);
  useEffect(() => {
    const sponsorId = adminSponsorSession?.sponsorId;
    if (!sponsorId || !activeMeeting?.meeting_id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/sponsors/${sponsorId}/current-coupon?meetingId=${encodeURIComponent(activeMeeting?.meeting_id || '')}`, { cache: 'no-store' });
        const data = await res.json();
        if (cancelled || !data.success) return;
        setAdminCouponQuota({ remaining: data.remainingQuota || 0, total: data.totalQuota || 0 });
        if (data.coupon?.code) {
          setCouponCodeInput(data.coupon.code);
          await handleApplyCoupon(data.coupon.code);
        } else {
          setCouponState(null);
          setCouponCodeInput('');
        }
      } catch (err) {
        console.error('Failed to load sponsor coupon:', err);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminSponsorSession?.sponsorId, activeMeeting?.meeting_id]);

  // ตัวแทนบริษัทเข้าสู่ระบบเอง: กรอกคูปองที่ส่งในอีเมลและตรวจสอบให้อัตโนมัติ
  useEffect(() => {
    if (isAdminMode || specialForm) return;
    const code = sponsorSession?.couponCode;
    if (!code || !activeMeeting?.meeting_id || couponState) return;
    setCouponCodeInput(code);
    handleApplyCoupon(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sponsorSession?.couponCode, activeMeeting?.meeting_id]);

  // ที่นั่งคงเหลือสำหรับผู้ลงทะเบียนที่กำลังแก้ไข (หักผู้ลงทะเบียนคนอื่นในฟอร์มกลุ่มที่เลือกกิจกรรมเดียวกันแล้ว)
  // null = ไม่จำกัดที่นั่ง
  const seatsLeftForCurrent = (act: MeetingActivity): number | null => {
    if (typeof act.remainingSeats !== 'number') return null;
    const takenByOthers = attendees.filter(
      (att, idx) => idx !== activeAttendeeIdx && att.selectedPrograms.includes(act.id)
    ).length;
    return Math.max(0, act.remainingSeats - takenByOthers);
  };

  const toggleProgramForCurrentAttendee = (key: string) => {
    if (currentAddOn?.registeredActivityIds.includes(key)) return; // ลงทะเบียนไว้แล้ว
    const currentProgs = currentAttendee?.selectedPrograms || [];
    let nextProgs: string[];
    if (currentProgs.includes(key)) {
      if (currentProgs.length === 1) return; // keep at least 1
      nextProgs = currentProgs.filter(k => k !== key);
    } else {
      const act = effectiveActivities.find(a => a.id === key);
      if (act && seatsLeftForCurrent(act) === 0) return; // ที่นั่งเต็มแล้ว
      nextProgs = [...currentProgs, key];
    }

    const selectedActs = effectiveActivities.filter(a => nextProgs.includes(a.id));
    const fmtOf = configuredProgramFormat;
    // รูปแบบที่เลือก (attendanceType) เป็นของหลักสูตรที่เปิดทั้งสองแบบ — ถ้าไม่มีหลักสูตรแบบนั้น
    // ให้ตามรูปแบบตายตัวของการประชุมหลัก (หรือของหลักสูตรที่ลง ถ้าไม่ได้ลงการประชุมหลัก)
    let nextAttendType = currentAttendee.attendanceType;
    if (selectedActs.length > 0 && !selectedActs.some(a => fmtOf(a) === 'both')) {
      const fixedMain = selectedActs.find(isMainProgram);
      if (fixedMain) {
        nextAttendType = fmtOf(fixedMain) === 'online' ? 'online' : 'onsite';
      } else {
        nextAttendType = selectedActs.some(a => fmtOf(a) === 'onsite') ? 'onsite' : 'online';
      }
    }

    setAttendees(prev => prev.map((att, idx) => {
      if (idx !== activeAttendeeIdx) return att;
      return { ...att, selectedPrograms: nextProgs, attendanceType: nextAttendType };
    }));
  };

  const setAttendanceTypeForCurrent = (type: 'onsite' | 'online') => {
    setAttendees(prev => prev.map((att, idx) => {
      if (idx !== activeAttendeeIdx) return att;
      return { ...att, attendanceType: type };
    }));
  };

  useEffect(() => {
    if (defaultTab) {
      setActiveTab(defaultTab);
    }
  }, [defaultTab]);

  // Autofill only when explicitly targeted for conference registration
  useEffect(() => {
    if (autofillTarget === 'conference' && (initialGoogleUser?.name || initialGoogleUser?.email)) {
      const { nameTh, nameEn } = parseGoogleName(
        initialGoogleUser.name,
        initialGoogleUser.given_name,
        initialGoogleUser.family_name
      );
      updateCurrentAttendee('nameTh', nameTh || '');
      updateCurrentAttendee('nameEn', nameEn || '');
      updateCurrentAttendee('email', initialGoogleUser.email || '');
      setAutofillSuccess(true);
      const timer = setTimeout(() => setAutofillSuccess(false), 4000);
      return () => clearTimeout(timer);
    }
  }, [initialGoogleUser, autofillTarget]);

  // Tab switching clears form fields across tabs
  const handleTabChange = (tab: 'conference' | 'membership') => {
    setActiveTab(tab);
    handleSponsorLogout();
    setAutofillSuccess(false);
    if (!isAdminMode && typeof window !== 'undefined' && window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  // Expired Member Modal state
  const [expiredModalOpen, setExpiredModalOpen] = useState(false);
  // ค่าตั้งค่าโหลดเสร็จหลังตรวจเลขสมาชิกไปแล้ว -> ปรับข้อความแจ้งสมาชิกหมดอายุให้ตรงกับค่าปัจจุบัน
  useEffect(() => {
    setAttendees(prev => prev.some(att => att.memberCheckStatus === 'expired')
      ? prev.map(att => att.memberCheckStatus === 'expired'
        ? { ...att, memberCheckMessage: expiredMemberMessage(lang, renewalBlocked) }
        : att)
      : prev);
  }, [renewalBlocked, lang]);
  const [expiredMemberInfo, setExpiredMemberInfo] = useState<{
    memberName?: string;
    memberNo?: string;
    statusText?: string;
  } | null>(null);
  const [pendingRegPayload, setPendingRegPayload] = useState<any | null>(null);
  const [verifyingMember, setVerifyingMember] = useState(false);
  // ยินยอมนโยบายความเป็นส่วนตัวก่อนส่งข้อมูล (แอดมินลงแทนไม่ต้องติ๊ก)
  const [privacyConsent, setPrivacyConsent] = useState(false);

  // Change Format Modal state
  const [isChangeFormatOpen, setIsChangeFormatOpen] = useState(false);


  // Inactivity tracking when sponsor session is active (5 minutes timeout)
  useEffect(() => {
    // แอดมินทำรายการแทนบริษัท ไม่ใช้การตัดเซสชันอัตโนมัติ 5 นาที
    if (!sponsorSession || isAdminMode) return;

    // นับต่อจากเวลาที่ใช้งานล่าสุดของรอบนี้ (กลับจากหน้าสรุปชำระเงิน) ถ้าไม่มีถือเป็นการเข้าสู่ระบบใหม่
    const startedAt = isSponsorActivityFresh() ? getSponsorLastActivity()! : Date.now();
    lastSponsorActivityRef.current = startedAt;
    markSponsorActivity(startedAt);
    setSponsorSecondsRemaining(Math.max(0, SPONSOR_INACTIVITY_SECONDS - Math.floor((Date.now() - startedAt) / 1000)));

    let isTerminated = false;

    const checkAndSyncTime = () => {
      if (isTerminated) return;
      const elapsed = Math.floor((Date.now() - lastSponsorActivityRef.current) / 1000);
      const remaining = Math.max(0, SPONSOR_INACTIVITY_SECONDS - elapsed);
      setSponsorSecondsRemaining(remaining);

      if (remaining <= 0) {
        isTerminated = true;
        handleSponsorLogout();
        alert(
          lang === 'th'
            ? 'เซสชันของบริษัทหมดอายุเนื่องจากไม่มีการเคลื่อนไหวนานเกิน 5 นาที กรุณาขอรหัสชั่วคราวใหม่อีกครั้ง'
            : 'Corporate sponsor session has expired due to 5 minutes of inactivity. Please request a new OTP.'
        );
      }
    };

    let lastResetCall = 0;
    const resetActivity = () => {
      if (isTerminated) return;
      const now = Date.now();
      lastSponsorActivityRef.current = now;
      // Throttle updating state to avoid continuous re-rendering on mousemove
      if (now - lastResetCall > 1000) {
        lastResetCall = now;
        markSponsorActivity(now);
        setSponsorSecondsRemaining(SPONSOR_INACTIVITY_SECONDS);
      }
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'click'];
    events.forEach((evt) => window.addEventListener(evt, resetActivity, { passive: true }));
    window.addEventListener('focus', checkAndSyncTime);
    document.addEventListener('visibilitychange', checkAndSyncTime);

    const interval = setInterval(checkAndSyncTime, 1000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, resetActivity));
      window.removeEventListener('focus', checkAndSyncTime);
      document.removeEventListener('visibilitychange', checkAndSyncTime);
      clearInterval(interval);
    };
  }, [sponsorSession, lang, isAdminMode]);

  // Submit conference registration (Individual or Group)
  const handleSubmitRegistration = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!activeMeeting) {
      alert(lang === 'th' ? 'ไม่มีรอบการประชุมที่เปิดรับลงทะเบียน' : 'No active conference available for registration');
      return;
    }

    // ลงทะเบียนแบบกลุ่มต้องมี session บริษัทที่ยังไม่หมดอายุ (เช่น หมดเวลา 5 นาทีหลังกลับมาจากหน้าสรุปชำระเงิน)
    if (regMode === 'group' && !sponsorSession && !isAdminMode) {
      setSponsorAuthModalOpen(true);
      alert(
        lang === 'th'
          ? 'กรุณายืนยันตัวตนบริษัทด้วยรหัสผ่านชั่วคราวก่อนดำเนินการต่อ ข้อมูลผู้ลงทะเบียนที่กรอกไว้ยังอยู่'
          : 'Please verify your company with an OTP before continuing. Your attendee details are kept.'
      );
      return;
    }

    if (!isAdminMode && !privacyConsent) {
      alert(PRIVACY_CONSENT_REQUIRED[lang]);
      return;
    }

    const attendeesToSubmit = regMode === 'individual' ? [attendees[0]] : attendees;

    // ── 1. Validation across all attendees ──────────────────────────────────────
    for (let i = 0; i < attendeesToSubmit.length; i++) {
      const att = attendeesToSubmit[i];
      const personLabel = regMode === 'group' ? (lang === 'th' ? `(ผู้ลงทะเบียนคนที่ ${i + 1})` : `(Attendee #${i + 1})`) : '';

      // ป้องกันการส่งเลขสมาชิกที่ไม่มีอยู่จริง (ทั้งรายบุคคลและกลุ่ม)
      if (att.memberNo && att.memberNo.trim()) {
        if (att.memberCheckStatus === 'checking' || !att.memberCheckStatus || att.memberCheckStatus === 'idle') {
          alert(
            lang === 'th'
              ? `ระบบกำลังตรวจสอบเลขสมาชิก ${personLabel} กรุณารอสักครู่แล้วกดลงทะเบียนอีกครั้ง`
              : `Member No. ${personLabel} is still being verified. Please wait a moment and try again.`
          );
          setActiveAttendeeIdx(i);
          return;
        }
        if (att.memberCheckStatus === 'invalid' && regMode === 'individual') {
          alert(
            lang === 'th'
              ? `เลขสมาชิก "${att.memberNo.trim()}" ไม่สามารถใช้ลงทะเบียนได้: ${(att.memberCheckMessage || '').replace(/^[❌⚠️\s]+/u, '')}`
              : `Member No. "${att.memberNo.trim()}" cannot be used: ${(att.memberCheckMessage || '').replace(/^[❌⚠️\s]+/u, '')}`
          );
          setActiveAttendeeIdx(i);
          return;
        }
      }

      if (regMode === 'group') {
        if (att.memberCheckStatus === 'mismatch' || att.memberCheckStatus === 'invalid') {
          alert(
            lang === 'th'
              ? `เลขสมาชิกและชื่อของผู้ลงทะเบียนคนที่ ${i + 1} ไม่ตรงกับในฐานข้อมูล (${att.memberCheckMessage || ''}) กรุณาตรวจสอบให้ถูกต้อง`
              : `Member ID and Name for Attendee #${i + 1} do not match database. Please verify.`
          );
          setActiveAttendeeIdx(i);
          return;
        }
      }

      if (!att.nameTh.trim()) {
        alert(lang === 'th' ? `กรุณากรอกชื่อ-นามสกุล (ภาษาไทย) ${personLabel}` : `Please enter Full Name (Thai) ${personLabel}`);
        setActiveAttendeeIdx(i);
        return;
      }

      if (!att.nameEn.trim()) {
        alert(lang === 'th' ? `กรุณากรอกชื่อ-นามสกุล (ภาษาอังกฤษ) ${personLabel}` : `Please enter Full Name (English) ${personLabel}`);
        setActiveAttendeeIdx(i);
        return;
      }

      const emailTrimmed = att.email.trim();
      if (!emailTrimmed) {
        alert(lang === 'th' ? `กรุณากรอกอีเมล ${personLabel}` : `Please enter Email ${personLabel}`);
        setActiveAttendeeIdx(i);
        return;
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(emailTrimmed)) {
        alert(lang === 'th' ? `รูปแบบอีเมลไม่ถูกต้อง ${personLabel}` : `Please enter a valid email address ${personLabel}`);
        setActiveAttendeeIdx(i);
        return;
      }

      // ห้ามใช้อีเมลองค์กร ยกเว้นอีเมลที่ดึงมาจากฐานข้อมูลสมาชิก
      const emailFromMemberDb = att.memberCheckStatus === 'valid' && !!att.lockedFields?.includes('email');
      if (!emailFromMemberDb && !isPersonalEmail(emailTrimmed)) {
        alert(`${personalEmailRequiredMessage(lang === 'th' ? 'th' : 'en')} ${personLabel}`);
        setActiveAttendeeIdx(i);
        return;
      }

      if (!att.workplace.trim()) {
        alert(lang === 'th' ? `กรุณากรอกหน่วยงาน/สถานที่ทำงาน ${personLabel}` : `Please enter Workplace / Organization ${personLabel}`);
        setActiveAttendeeIdx(i);
        return;
      }

      if (!att.position.trim()) {
        alert(lang === 'th' ? `กรุณาเลือกตำแหน่ง ${personLabel}` : `Please select Position ${personLabel}`);
        setActiveAttendeeIdx(i);
        return;
      }

      if ((att.position === 'อื่นๆ' || att.position === '0 อื่นๆ') && !att.positionOther.trim()) {
        alert(lang === 'th' ? `กรุณาระบุตำแหน่งอื่นๆ ${personLabel}` : `Please specify other position ${personLabel}`);
        setActiveAttendeeIdx(i);
        return;
      }

      // ตำแหน่ง 1 RM และ 2 Fellow RM ต้องมีเลข ว. (กฎกลาง) — สมาชิกที่ทะเบียนมีแล้วจะถูกเติมและล็อกไว้
      // เจ้าหน้าที่บันทึกรายการแทนเว้นได้ เพราะอาจไม่มีข้อมูลของผู้ลงทะเบียนในมือ
      if (!isAdminMode && !onAdminSubmit && requiresScientistLicense(att.position) && !att.scientistNo.trim()) {
        alert(lang === 'th' ? `กรุณากรอก${MEDICAL_LICENSE_LABEL.th} ${personLabel}` : `Please enter the medical license number ${personLabel}`);
        setActiveAttendeeIdx(i);
        return;
      }

      if (!att.selectedPrograms || att.selectedPrograms.length === 0) {
        alert(lang === 'th' ? `กรุณาเลือกอย่างน้อย 1 หลักสูตร ${personLabel}` : `Please select at least 1 program ${personLabel}`);
        setActiveAttendeeIdx(i);
        return;
      }
    }

    // คนเดียวกันซ้ำในกลุ่ม: เตือนก่อนถึงหน้าชำระเงิน (เซิร์ฟเวอร์ปฏิเสธด้วยกฎเดียวกัน)
    const duplicate = regMode === 'group' ? findDuplicateAttendee(attendeesToSubmit) : null;
    if (duplicate) {
      alert(
        lang === 'th'
          ? `ผู้ลงทะเบียนคนที่ ${duplicate.index + 1} ซ้ำกับคนที่ ${duplicate.firstIndex + 1} กรุณาตรวจสอบเลขสมาชิกหรืออีเมลอีกครั้ง`
          : `Attendee #${duplicate.index + 1} is the same person as #${duplicate.firstIndex + 1}. Please check the member ID or email.`
      );
      setActiveAttendeeIdx(duplicate.index);
      return;
    }

    const receiptError = receiptRequestError(receiptRequest, lang, { isGroup: regMode === 'group' });
    if (receiptError) {
      alert(receiptError);
      return;
    }

    setVerifyingMember(true);

    try {
      // ── 1.1 Check Coupon in input box: auto-apply if entered but user forgot to click "ใช้คูปอง" ──
      // คูปองใช้ได้เฉพาะการลงทะเบียนแบบกลุ่มสำหรับบริษัท
      const rawCoupon = regMode === 'group' ? couponCodeInput.trim().toUpperCase() : '';
      let effectiveCoupon = couponState;

      if (rawCoupon) {
        if (!effectiveCoupon || effectiveCoupon.code !== rawCoupon) {
          const applied = await handleApplyCoupon(rawCoupon);
          if (!applied) {
            alert(
              lang === 'th'
                ? `รหัสคูปอง "${rawCoupon}" ไม่ถูกต้องหรือหมดอายุการใช้งาน กรุณาตรวจสอบรหัสคูปอง หรือลบออกหากไม่ต้องการใช้งาน`
                : `Coupon code "${rawCoupon}" is invalid or expired. Please check the code or remove it to proceed.`
            );
            setVerifyingMember(false);
            return;
          }
          effectiveCoupon = applied;
        }
      } else {
        effectiveCoupon = null;
      }

      // ── 2. Process each attendee (Verify memberNo & Calculate item pricing) ───
      const processedAttendees: any[] = [];
      let groupTotalAmount = 0;

      for (let i = 0; i < attendeesToSubmit.length; i++) {
        const att = attendeesToSubmit[i];
        const rawMemberNo = att.memberNo.trim();
        let isMemberCalculated = false;
        let isExpiredMember = false;
        let memberDataFound: any = null;

        if (rawMemberNo) {
          try {
            const res = await fetch(`/api/members/verify/${encodeURIComponent(rawMemberNo)}`);
            const result = await res.json();

            if (result.success && result.data) {
              memberDataFound = result.data;
              // ใช้สถานะล่าสุดในฐานข้อมูล (membership_status) เป็นหลัก ให้ตรงกับหน้าจัดการสมาชิก
              const active = isActiveMembershipStatus(memberDataFound.membership_status);

              if (!active) {
                isExpiredMember = true;
                isMemberCalculated = false;
              } else {
                isMemberCalculated = true;
              }
            } else {
              // เลขสมาชิกไม่มีอยู่จริง → ไม่อนุญาตให้ลงทะเบียนต่อ
              const personLabel = regMode === 'group' ? (lang === 'th' ? ` (ผู้ลงทะเบียนคนที่ ${i + 1})` : ` (Attendee #${i + 1})`) : '';
              alert(
                lang === 'th'
                  ? `ไม่พบเลขสมาชิก "${rawMemberNo}" ในระบบ${personLabel} กรุณาตรวจสอบเลขสมาชิกให้ถูกต้อง หรือลบเลขสมาชิกออกหากไม่ใช่สมาชิก`
                  : `Member No. "${rawMemberNo}" was not found${personLabel}. Please check it, or clear it if you are not a member.`
              );
              setActiveAttendeeIdx(i);
              setVerifyingMember(false);
              return;
            }
          } catch (err) {
            console.error('Member verification error for attendee', i, err);
          }
        }

        // การประชุมหลักแบบออนไลน์ลงได้เฉพาะสมาชิกสถานะปกติ
        const choosesOnlineMain =
          att.attendanceType === 'online' &&
          effectiveActivities.some(a => isMainProgram(a) && configuredProgramFormat(a) !== 'onsite' && att.selectedPrograms.includes(a.id));
        if (choosesOnlineMain && !(isMemberCalculated && !isExpiredMember)) {
          const personLabel = regMode === 'group' ? (lang === 'th' ? `ผู้ลงทะเบียนคนที่ ${i + 1}: ` : `Attendee #${i + 1}: `) : '';
          alert(
            personLabel + (lang === 'th'
              ? (isExpiredMember
                  ? 'สถานะสมาชิกไม่ปกติ การเข้าร่วมการประชุมหลักแบบออนไลน์สงวนสิทธิ์เฉพาะสมาชิกที่มีสถานะปกติ กรุณาเลือกเข้าร่วมที่งาน'
                  : 'การเข้าร่วมการประชุมหลักแบบออนไลน์สงวนสิทธิ์เฉพาะสมาชิกสมาคมฯ บุคคลทั่วไปกรุณาเลือกเข้าร่วมที่งาน')
              : 'Online attendance for the main program is reserved for active TSRM members. Please choose Onsite.')
          );
          setActiveAttendeeIdx(i);
          setVerifyingMember(false);
          return;
        }

        // Selected activities calculation
        const selectedActivityObjects = effectiveActivities
          .filter(a => att.selectedPrograms.includes(a.id))
          .map(a => {
            // รูปแบบและราคาใช้กฎกลาง (lib/registrationRules.ts) ชุดเดียวกับหน้าชำระเงินและเซิร์ฟเวอร์
            const isMemberUser = isMemberCalculated && !isExpiredMember;
            const chosenFormat = effectiveProgramFormat(a, att.attendanceType);
            const price = programPrice(a, activeMeeting, isMemberUser, chosenFormat);

            return {
              id: a.id,
              name: a.name,
              type: a.type,
              date: a.date,
              format: chosenFormat,
              price,
              memberPrice: a.memberPrice,
              nonMemberPrice: a.nonMemberPrice,
              // ตารางราคาของกิจกรรม ให้หน้าชำระเงินคิดราคาเดียวกัน
              priceTiers: (a as any).priceTiers,
            };
          });

        // แบบกลุ่ม: ผู้ที่ลงทะเบียนแล้วลงได้เฉพาะกิจกรรมเพิ่มเติม
        const groupAddOn = regMode === 'group' ? groupAddOnOf(att) : null;
        if (groupAddOn) {
          const registeredIds = new Set(groupAddOn.registeredActivityIds.map(String));
          const remaining = selectedActivityObjects.filter(a => !registeredIds.has(String(a.id)));
          if (remaining.length === 0) {
            alert(
              lang === 'th'
                ? `ผู้ลงทะเบียนคนที่ ${i + 1} ลงทะเบียนกิจกรรมที่เลือกไว้แล้ว กรุณาเลือกกิจกรรมที่ต้องการลงเพิ่ม หรือลบผู้ลงทะเบียนท่านนี้ออก`
                : `Attendee #${i + 1} is already registered for the selected activities. Please choose additional activities or remove this attendee.`
            );
            setActiveAttendeeIdx(i);
            setVerifyingMember(false);
            return;
          }
          selectedActivityObjects.splice(0, selectedActivityObjects.length, ...remaining);
        }

        const attendeeSubtotal = selectedActivityObjects.reduce((sum, item) => sum + item.price, 0);
        groupTotalAmount += attendeeSubtotal;

        const finalNameTh = (isMemberCalculated && memberDataFound?.fullNameTh) ? memberDataFound.fullNameTh : att.nameTh.trim();
        const finalNameEn = (isMemberCalculated && memberDataFound?.fullNameEn) ? memberDataFound.fullNameEn : att.nameEn.trim();
        const finalEmail = (isMemberCalculated && memberDataFound?.email) ? memberDataFound.email : att.email.trim();
        const finalWorkplace = att.workplace.trim() || (isMemberCalculated && memberDataFound?.workplace) || '';
        const finalPosition = (isMemberCalculated && memberDataFound?.position)
          ? memberDataFound.position
          : ((att.position === 'อื่นๆ' || att.position === '0 อื่นๆ')
            ? (att.positionOther || (lang === 'th' ? 'อื่นๆ' : 'Other'))
            : (att.position || ''));
        // เลข ว.: ใช้ค่าในทะเบียนสมาชิกก่อน ถ้ายังไม่มีจึงใช้ค่าที่กรอกครั้งนี้ (ระบบจะบันทึกให้ครั้งเดียว)
        const memberScientistNo = (isMemberCalculated && memberDataFound?.scientist_reg_no) || '';
        const finalScientistNo = memberScientistNo || att.scientistNo.trim();

        const programLabel = selectedActivityObjects.map(a => a.name).join(' + ');

        processedAttendees.push({
          id: att.id,
          nameTh: finalNameTh,
          nameEn: finalNameEn,
          email: finalEmail,
          workplace: finalWorkplace,
          position: finalPosition,
          positionCode: att.position,
          scientistNo: finalScientistNo,
          ...(memberScientistNo ? { memberScientistNo } : {}),
          memberNo: memberDataFound?.member_no || rawMemberNo,
          isMember: isMemberCalculated,
          isExpiredMember: isExpiredMember,
          memberStatus: isExpiredMember ? 'expired' : (isMemberCalculated ? 'active' : 'non_member'),
          attendanceType: att.attendanceType,
          selectedProgramIds: att.selectedPrograms,
          selectedActivities: selectedActivityObjects,
          programKey: att.selectedPrograms.join(','),
          programNameTh: programLabel || activeMeeting.meeting_name,
          programNameEn: programLabel || activeMeeting.meeting_name,
          subtotal: attendeeSubtotal,
          ...(groupAddOn
            ? {
              isAddOn: true,
              addOnOriginalSlipId: groupAddOn.originalSlipId,
              addOnOriginalTicketCode: groupAddOn.ticketCode,
              registeredActivities: groupAddOn.registeredActivities,
            }
            : {}),
        });
      }


      // แบบกลุ่ม: ยืนยันก่อนส่งเมื่อมีผู้ที่ลงทะเบียนไว้แล้ว (จากบริษัทอื่นหรือช่องทางอื่น)
      // แสดงว่าลงอะไรไว้แล้วผ่านใคร จะลงเพิ่มอะไร และเตือนเมื่อชื่อไม่ตรงกับรายการเดิม
      if (regMode === 'group') {
        const addOnLines = attendeesToSubmit
          .map((att, i) => ({ att, i, info: groupAddOnOf(att), processed: processedAttendees.find(p => p.id === att.id) }))
          .filter(x => x.info && x.processed)
          .map(({ att, i, info, processed }) => {
            const name = processed.nameTh || processed.nameEn || att.email;
            const before = info!.registeredVia || info!.registeredActivities.map(a => a.name).join(', ');
            const adding = processed.selectedActivities.map((a: any) => a.name).join(', ');
            const mismatch = registrationNameMismatch(info!.sources, [processed.nameTh, processed.nameEn]);
            return lang === 'th'
              ? `${i + 1}. ${name}\n   ลงไว้แล้ว: ${before}\n   ลงเพิ่ม: ${adding}${mismatch ? `\n   ⚠️ รายการเดิมเป็นชื่อ "${mismatch}" กรุณาตรวจสอบว่าเป็นคนเดียวกัน` : ''}`
              : `${i + 1}. ${name}\n   Already registered: ${before}\n   Adding: ${adding}${mismatch ? `\n   ⚠️ Existing registration is under "${mismatch}". Please confirm it is the same person.` : ''}`;
          });
        if (addOnLines.length > 0) {
          const proceed = confirm(
            lang === 'th'
              ? `ผู้ลงทะเบียนต่อไปนี้ลงทะเบียนงานประชุมนี้ไว้แล้ว ระบบจะลงทะเบียนเพิ่มเฉพาะกิจกรรมที่ยังไม่ได้ลง\n\n${addOnLines.join('\n\n')}\n\nต้องการดำเนินการต่อหรือไม่`
              : `The following attendees are already registered. Only the activities not yet registered will be added.\n\n${addOnLines.join('\n\n')}\n\nContinue?`
          );
          if (!proceed) {
            setVerifyingMember(false);
            return;
          }
        }
      }

      // If single individual registration, keep backward compatible structure
      if (regMode === 'individual' && processedAttendees.length === 1) {
        let single = processedAttendees[0];

        // Check duplicate — ผู้ที่ลงทะเบียนและได้รับอนุมัติแล้วสามารถลงทะเบียนกิจกรรมเพิ่มเติมได้
        let addOnForSubmit: AddOnInfo | null = null;
        try {
          const checkRes = await fetch(
            `/api/meetings/${encodeURIComponent(activeMeeting.meeting_id)}/check-registration?memberNo=${encodeURIComponent(single.memberNo)}&email=${encodeURIComponent(single.email)}`
          );
          const checkData = await checkRes.json();
          if (checkData.success && checkData.isRegistered && checkData.canRegisterSeparately && checkData.priorRegistration) {
            // ลงไว้แล้วแบบกลุ่ม/เจ้าหน้าที่บันทึกให้: ลงกิจกรรมที่ยังไม่ได้ลงเป็นรายการใหม่ (ห้ามซ้ำ)
            const prior: PriorRegistrationInfo = { ...checkData.priorRegistration, identityKey: addOnIdentityKey(attendeesToSubmit[0]) };
            setPriorRegInfo(prior);
            const registeredIds = new Set(prior.registeredActivityIds.map(String));
            const duplicated = single.selectedActivities.filter((a: any) => registeredIds.has(String(a.id)));
            const remaining = single.selectedActivities.filter((a: any) => !registeredIds.has(String(a.id)));
            const duplicatedNames = duplicated.map((a: any) => a.name).join(', ');
            if (remaining.length === 0) {
              alert(
                lang === 'th'
                  ? `ผู้ลงทะเบียนท่านนี้ลงทะเบียนกิจกรรมที่เลือกไว้แล้ว: ${duplicatedNames}\nกรุณาเลือกกิจกรรมอื่นที่ยังไม่ได้ลงทะเบียน`
                  : `This attendee is already registered for: ${duplicatedNames}\nPlease select other activities.`
              );
              return;
            }
            // ยืนยันทุกครั้งที่ลงไว้แล้ว: แสดงว่าลงอะไรไว้ผ่านใคร และเตือนเมื่อชื่อไม่ตรงกับรายการเดิม
            const remainingNames = remaining.map((a: any) => a.name).join(', ');
            const before = checkData.registeredVia || prior.registeredActivities.map(a => a.name).join(', ');
            const mismatch = registrationNameMismatch(checkData.sources, [single.nameTh, single.nameEn]);
            const proceed = confirm(
              lang === 'th'
                ? `ผู้ลงทะเบียนท่านนี้ลงทะเบียนงานประชุมนี้ไว้แล้ว: ${before}${duplicated.length > 0 ? `\n\nกิจกรรมที่ลงไว้แล้วจะไม่ถูกลงซ้ำ: ${duplicatedNames}` : ''}\n\nระบบจะสร้างรายการลงทะเบียนใหม่เฉพาะ: ${remainingNames}${mismatch ? `\n\n⚠️ รายการเดิมเป็นชื่อ "${mismatch}" กรุณาตรวจสอบว่าเป็นคนเดียวกัน` : ''}\n\nต้องการดำเนินการต่อหรือไม่`
                : `This attendee is already registered: ${before}${duplicated.length > 0 ? `\n\nAlready-registered activities will be skipped: ${duplicatedNames}` : ''}\n\nA new registration will be created for: ${remainingNames}${mismatch ? `\n\n⚠️ Existing registration is under "${mismatch}". Please confirm it is the same person.` : ''}\n\nContinue?`
            );
            if (!proceed) return;
            if (duplicated.length > 0) {
              const remainingLabel = remaining.map((a: any) => a.name).join(' + ');
              single = {
                ...single,
                selectedActivities: remaining,
                selectedProgramIds: remaining.map((a: any) => a.id),
                programKey: remaining.map((a: any) => a.id).join(','),
                programNameTh: remainingLabel,
                programNameEn: remainingLabel,
                subtotal: remaining.reduce((sum: number, a: any) => sum + a.price, 0),
              };
            }
          } else if (checkData.success && checkData.isRegistered) {
            if (!checkData.canAddOn || !checkData.addOn) {
              alert(
                [checkData.message, checkData.addOnMessage].filter(Boolean).join('\n') ||
                (lang === 'th'
                  ? 'ท่านได้ลงทะเบียนเข้าร่วมงานประชุมนี้ในระบบเรียบร้อยแล้ว ไม่สามารถลงทะเบียนซ้ำได้'
                  : 'You have already registered for this conference.')
              );
              return;
            }
            addOnForSubmit = { ...checkData.addOn, identityKey: addOnIdentityKey(attendeesToSubmit[0]) };
            setAddOnInfo(addOnForSubmit);
          }
        } catch (checkErr) {
          console.error('Error checking duplicate:', checkErr);
        }

        if (addOnForSubmit) {
          const registeredIds = new Set(addOnForSubmit.registeredActivityIds);
          const remaining = single.selectedActivities.filter((a: any) => !registeredIds.has(String(a.id)));
          const registeredNames = addOnForSubmit.registeredActivities.map(a => a.name).filter(Boolean).join(', ');
          if (remaining.length === 0) {
            alert(
              lang === 'th'
                ? `ท่านได้ลงทะเบียนกิจกรรมที่เลือกไว้แล้ว: ${registeredNames}\nกรุณาเลือกกิจกรรมอื่นที่ต้องการลงทะเบียนเพิ่มเติม`
                : `You have already registered for: ${registeredNames}\nPlease select other activities to add.`
            );
            return;
          }
          const remainingNames = remaining.map((a: any) => a.name).join(', ');
          const proceed = confirm(
            lang === 'th'
              ? `ท่านลงทะเบียนงานประชุมนี้ไว้แล้ว ${addOnForSubmit.ticketCode ? `รหัส ${addOnForSubmit.ticketCode}` : ''}\n\nระบบจะลงทะเบียนเพิ่มเติมเฉพาะ: ${remainingNames}\nยอดชำระคิดเฉพาะกิจกรรมที่เพิ่ม และจะรวมเข้ากับรายการเดิมหลังเจ้าหน้าที่ตรวจสอบการชำระเงิน\n\nต้องการดำเนินการต่อหรือไม่`
              : `You are already registered ${addOnForSubmit.ticketCode ? `(${addOnForSubmit.ticketCode})` : ''}.\n\nOnly these activities will be added: ${remainingNames}\nYou pay only for the added activities; they will be merged into your registration after payment is verified.\n\nContinue?`
          );
          if (!proceed) return;

          const remainingLabel = remaining.map((a: any) => a.name).join(' + ');
          single = {
            ...single,
            selectedActivities: remaining,
            selectedProgramIds: remaining.map((a: any) => a.id),
            programKey: remaining.map((a: any) => a.id).join(','),
            programNameTh: remainingLabel,
            programNameEn: remainingLabel,
            subtotal: remaining.reduce((sum: number, a: any) => sum + a.price, 0),
          };
        }

        const singlePayload = {
          category: 'conference',
          meetingId: activeMeeting.meeting_id,
          meetingName: activeMeeting.meeting_name,
          meetingDate: activeMeeting.meeting_date,
          meetingLocation: activeMeeting.location,
          pricingTiers: activeMeeting.pricing_tiers,
          basePrice: activeMeeting.base_price,
          selectedProgramIds: single.selectedProgramIds,
          selectedActivities: single.selectedActivities,
          programKey: single.programKey,
          programNameTh: single.programNameTh,
          programNameEn: single.programNameEn,
          attendanceType: single.attendanceType,
          memberNo: single.memberNo,
          isMember: single.isMember,
          isExpiredMember: single.isExpiredMember,
          memberStatus: single.memberStatus,
          nameTh: single.nameTh,
          nameEn: single.nameEn,
          workplace: single.workplace,
          position: single.position,
          positionCode: single.positionCode,
          scientistNo: single.scientistNo,
          ...(single.memberScientistNo ? { memberScientistNo: single.memberScientistNo } : {}),
          email: single.email,
          totalAmount: single.subtotal,
          couponData: effectiveCoupon || undefined,
          receiptRequest: sanitizeReceiptRequest(receiptRequest),
          registeredAt: new Date().toISOString(),
          ...(addOnForSubmit
            ? {
              addOnToSlipId: addOnForSubmit.originalSlipId,
              addOnTicketCode: addOnForSubmit.ticketCode,
              registeredActivities: addOnForSubmit.registeredActivities,
            }
            : {}),
        };

        if (single.isExpiredMember) {
          setExpiredMemberInfo({
            memberName: single.nameTh,
            memberNo: single.memberNo,
            statusText: membershipStatusLabel('Inactive', lang === 'th' ? 'th' : 'en'),
          });
          setPendingRegPayload(singlePayload);
          setExpiredModalOpen(true);
          return;
        }

        if (onAdminSubmit) {
          onAdminSubmit('registration', singlePayload);
          return;
        }
        localStorage.setItem('conference_registration', JSON.stringify(singlePayload));
      } else {
        // สมาชิกหมดอายุ: แนะนำให้ต่ออายุ แต่ลงทะเบียนต่อในอัตราบุคคลทั่วไปได้
        // ผู้ที่ไม่ใช่สมาชิก (รวมสมาชิกหมดอายุ) ลงทะเบียนได้ แต่ไม่ได้รับสิทธิ์คูปองบริษัท
        const namesOf = (list: any[]) => list.map((a) => a.nameTh || a.nameEn).filter(Boolean).join(', ');
        const expiredMembers = processedAttendees.filter((a) => a.isExpiredMember && !a.isAddOn);
        const nonMembers = effectiveCoupon ? processedAttendees.filter((a) => !a.isMember && !a.isAddOn) : [];
        const notices: string[] = [];
        if (expiredMembers.length > 0) {
          notices.push(
            lang === 'th'
              ? `สมาชิกสถานะไม่ปกติ ${expiredMembers.length} ท่าน: ${namesOf(expiredMembers)}\nระบบจะคิดค่าลงทะเบียนในราคาบุคคลทั่วไป${renewalBlocked ? '' : ' หากต้องการราคาสมาชิก แนะนำให้ต่ออายุสมาชิกก่อนลงทะเบียน'}`
              : `${expiredMembers.length} attendee(s) with inactive membership: ${namesOf(expiredMembers)}\nThey will be charged the non-member rate.${renewalBlocked ? '' : ' Renew the membership first to get member pricing.'}`
          );
        }
        if (nonMembers.length > 0) {
          notices.push(
            lang === 'th'
              ? `ผู้ลงทะเบียนที่ไม่ใช่สมาชิกสถานะปกติ ${nonMembers.length} ท่าน: ${namesOf(nonMembers)}\nจะไม่ได้รับสิทธิ์คูปองบริษัท และชำระในราคาบุคคลทั่วไป`
              : `${nonMembers.length} attendee(s) without active membership: ${namesOf(nonMembers)}\nThey are not eligible for the company coupon and will pay the non-member rate.`
          );
        }
        if (notices.length > 0) {
          const proceed = confirm(
            `${notices.join('\n\n')}\n\n${lang === 'th' ? 'ต้องการดำเนินการต่อหรือไม่' : 'Continue?'}`
          );
          if (!proceed) return;
        }

        // Corporate / Group Registration Payload
        const groupPayload = {
          category: 'conference',
          isGroup: true,
          meetingId: activeMeeting.meeting_id,
          meetingName: activeMeeting.meeting_name,
          meetingDate: activeMeeting.meeting_date,
          meetingLocation: activeMeeting.location,
          pricingTiers: activeMeeting.pricing_tiers,
          basePrice: activeMeeting.base_price,
          companyName: sponsorSession?.sponsorName || processedAttendees[0]?.workplace || 'Corporate Registration',
          attendees: processedAttendees,
          totalAmount: groupTotalAmount,
          couponData: effectiveCoupon || undefined,
          receiptRequest: sanitizeReceiptRequest(receiptRequest),
          sponsorSession: sponsorSession || undefined,
          ...(specialForm
            ? {
                specialForm: {
                  id: specialForm.id,
                  slug: specialForm.slug,
                  title: specialForm.title,
                  formType: specialForm.formType,
                  token: specialForm.token,
                },
              }
            : {}),
          groupContact: sponsorSession ? {
            coordinatorEmail: sponsorSession.contactEmail,
            coordinatorName: sponsorSession.contactName || sponsorSession.sponsorName,
            coordinatorPhone: '',
          } : undefined,
          registeredAt: new Date().toISOString(),
        };

        if (onAdminSubmit) {
          onAdminSubmit('registration', groupPayload);
          return;
        }
        localStorage.setItem('conference_registration', JSON.stringify(groupPayload));
      }

      // หน้าสรุปชำระเงินนับ 5 นาทีต่อจากตรงนี้
      if (sponsorSession && !isAdminMode) markSponsorActivity();
      router.push('/payment?type=registration');
    } catch (err) {
      console.error('Submit conference error:', err);
      alert(lang === 'th' ? 'เกิดข้อผิดพลาดในการตรวจสอบข้อมูล กรุณาลองใหม่อีกครั้ง' : 'Registration error. Please try again.');
    } finally {
      setVerifyingMember(false);
    }
  };

  const handleProceedExpiredNonMember = () => {
    if (onAdminSubmit && pendingRegPayload) {
      setExpiredModalOpen(false);
      onAdminSubmit('registration', pendingRegPayload);
      return;
    }
    if (pendingRegPayload) {
      try {
        localStorage.setItem('conference_registration', JSON.stringify(pendingRegPayload));
      } catch (e) {
        console.error('Failed to save registration to localStorage', e);
      }
    }
    setExpiredModalOpen(false);
    router.push('/payment?type=registration');
  };

  const handleRenewMembershipFromModal = () => {
    setExpiredModalOpen(false);
    handleTabChange('membership');
  };

  const handleMembershipComplete = () => {
    router.push('/payment?type=membership');
  };

  return (
    <div className={`flex-1 flex flex-col justify-between animate-fade-in ${hidePublicChrome ? '' : 'min-h-[640px]'}`}>
      {/* Header Blue Card Section — ปุ่มอัปเดต/ค้นหา/ภาษาย้ายไปอยู่ใน LoginNavbar */}
      {!hidePublicChrome && (
      <div className="bg-brand-500 text-white px-4 sm:px-8 lg:px-12 pt-6 sm:pt-9 pb-6 sm:pb-9 rounded-b-[24px] sm:rounded-b-[36px] shadow-xl relative overflow-hidden">

        <div className="max-w-5xl xl:max-w-6xl mx-auto relative z-10 space-y-4 sm:space-y-5">
          <div>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-white leading-tight text-balance">
              {lang === 'th' ? 'ลงทะเบียนและสมัครสมาชิก TSRM' : 'TSRM Registration & Membership'}
            </h2>
            <p className="text-base sm:text-lg text-white/90 leading-relaxed mt-1.5 font-normal text-pretty">
              {lang === 'th'
                ? 'เลือกลงทะเบียนเข้าร่วมงานประชุมวิชาการ หรือ สมัครสมาชิกสมาคมฯ'
                : 'Register for Conference Summit or apply for TSRM membership'}
            </p>
          </div>

          {/* ขั้นตอนง่าย ๆ ให้ผู้ใช้รู้ว่าต้องทำอะไรต่อ */}
          <ol className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
            {(lang === 'th'
              ? ['เลือกเมนูด้านล่าง ลงทะเบียนงานประชุม หรือ สมัครสมาชิก', 'กรอกข้อมูลให้ครบทุกช่องที่มีเครื่องหมาย *', 'ชำระเงินและแนบหลักฐานการโอน']
              : ['Choose below: register for the conference or apply for membership', 'Fill in every field marked with *', 'Pay and attach your transfer slip']
            ).map((step, i) => (
              <li key={i} className="flex items-center gap-3 glass-on-color rounded-2xl px-3.5 py-3">
                <span className="w-9 h-9 rounded-full bg-white text-brand-600 text-lg font-black flex items-center justify-center shrink-0">
                  {i + 1}
                </span>
                <span className="min-w-0 text-[15px] sm:text-base font-semibold text-white leading-snug text-pretty">{step}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
      )}

      {/* Content Body */}
      <div className={`${isAdminMode ? 'px-0 py-1' : 'px-3 xs:px-4 sm:px-8 lg:px-12 py-4 sm:py-7'} flex-1 flex flex-col justify-between max-w-5xl xl:max-w-6xl mx-auto w-full`}>
        <div className="space-y-3.5 sm:space-y-6">

          {/* Main Action Segmented Buttons (Conference vs Membership) */}
          {!isSpecialForm && (
          <div className="relative grid grid-cols-2 p-1 bg-slate-200/80 rounded-2xl border border-slate-200/90 shadow-inner select-none max-w-xl mx-auto w-full">
            <div
              aria-hidden="true"
              className={`absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-xl bg-brand-500 shadow-md shadow-blue-950/25 ring-2 ring-blossom-300/50 transition-transform duration-300 ease-[cubic-bezier(0.25,1,0.5,1)] pointer-events-none will-change-transform ${
                activeTab === 'membership' ? 'translate-x-full' : 'translate-x-0'
              }`}
            />

            <button
              type="button"
              onClick={() => handleTabChange('conference')}
              className={`relative z-10 flex items-center justify-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-2 rounded-xl font-black text-sm sm:text-sm transition-colors duration-200 cursor-pointer active:scale-98 min-h-[44px] ${
                activeTab === 'conference'
                  ? 'text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Ticket
                className={`w-4 h-4 shrink-0 transition-colors duration-200 ${
                  activeTab === 'conference' ? 'text-blossom-300' : 'text-slate-400'
                }`}
              />
              <span className="leading-tight text-center">{lang === 'th' ? 'ลงทะเบียนเข้าร่วมงานประชุม' : 'Register Conference'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleTabChange('membership')}
              className={`relative z-10 flex items-center justify-center gap-1.5 sm:gap-2 py-2.5 sm:py-3 px-2 rounded-xl font-black text-sm sm:text-sm transition-colors duration-200 cursor-pointer active:scale-98 min-h-[44px] ${
                activeTab === 'membership'
                  ? 'text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserPlus
                className={`w-4 h-4 shrink-0 transition-colors duration-200 ${
                  activeTab === 'membership' ? 'text-blossom-300' : 'text-slate-400'
                }`}
              />
              <span className="leading-tight text-center">{lang === 'th' ? 'สมัครสมาชิก TSRM' : 'TSRM Membership'}</span>
            </button>
          </div>
          )}

          {/* View 1: Conference Registration Form (ช่วงปิดปรับปรุงแสดงป้ายแจ้งแทนฟอร์ม) */}
          {activeTab === 'conference' && publicFormsClosed ? (
            <div className="py-4 sm:py-8">
              <MaintenanceClosedNotice variant="conference" />
            </div>
          ) : activeTab === 'conference' ? (
            <div className="bg-white rounded-2xl sm:rounded-3xl p-3.5 xs:p-4.5 sm:p-7 lg:p-8 border border-slate-200/90 shadow-sm space-y-3.5 sm:space-y-5 animate-fade-in">
              {loadingMeeting ? (
                <div className="flex flex-col items-center justify-center py-10 sm:py-14 space-y-3">
                  <div className="w-8 h-8 sm:w-10 sm:h-10 border-4 border-brand-600 border-t-transparent rounded-full animate-spin" />
                  <p className="text-sm sm:text-sm font-bold text-slate-500">
                    {lang === 'th' ? 'กำลังโหลดข้อมูลการประชุมล่าสุด...' : 'Loading latest conference data...'}
                  </p>
                </div>
              ) : !activeMeeting ? (
                <div className="bg-gradient-to-b from-amber-50/90 to-orange-50/40 border border-amber-200/80 rounded-2xl sm:rounded-3xl p-4 sm:p-8 text-center space-y-3 sm:space-y-4">
                  <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto shadow-xs">
                    <CalendarX className="w-5 h-5 sm:w-7 sm:h-7" />
                  </div>
                  <div className="space-y-1 sm:space-y-1.5 max-w-md mx-auto">
                    <h3 className="text-sm xs:text-sm sm:text-lg font-black text-slate-900">
                      {lang === 'th' ? 'ยังไม่มีการประชุมที่เปิดรับลงทะเบียนในขณะนี้' : 'No Active Conference Open for Registration'}
                    </h3>
                    <p className="text-[13px] xs:text-[13px] sm:text-sm text-slate-600 leading-relaxed font-normal">
                      {lang === 'th'
                        ? 'ขณะนี้ยังไม่มีรอบการประชุมวิชาการที่เปิดรับลงทะเบียน กรุณาติดตามข่าวสารจากทางสมาคมฯ หรือเลือกสมัครสมาชิก TSRM เพื่อรับสิทธิประโยชน์ล่วงหน้า'
                        : 'There are currently no active conference registrations available. Please stay tuned for announcements or apply for TSRM membership to receive advance privileges.'}
                    </p>
                  </div>
                  <div className="pt-1 sm:pt-2 flex justify-center">
                    <button
                      type="button"
                      onClick={() => handleTabChange('membership')}
                      className="inline-flex items-center gap-1.5 sm:gap-2 bg-cta text-white font-black text-sm sm:text-sm py-2.5 sm:py-3 px-4 sm:px-6 rounded-xl sm:rounded-2xl shadow-md transition active:scale-98 cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>{lang === 'th' ? 'ไปยังหน้าสมัครสมาชิก TSRM' : 'Go to TSRM Membership'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Latest Meeting Banner */}
                  <div className="bg-gradient-to-r from-blue-50/90 via-indigo-50/60 to-blue-50/90 border border-blue-100/90 rounded-xl sm:rounded-2xl p-3 sm:p-4.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 shadow-2xs">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                        <span className="bg-brand-600 text-white text-xs font-black uppercase tracking-wider px-2 py-0.5 rounded-md">
                          {specialForm ? specialForm.title : lang === 'th' ? 'การประชุมล่าสุด' : 'LATEST CONFERENCE'}
                        </span>
                        <span className="bg-emerald-100 text-emerald-700 text-xs font-bold px-2 py-0.5 rounded-md flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          {lang === 'th' ? 'เปิดรับลงทะเบียน' : 'Open for Registration'}
                        </span>
                      </div>
                      <h2 className="text-sm sm:text-base lg:text-lg font-black text-slate-900 tracking-tight leading-snug" title={activeMeeting.meeting_name}>
                        {activeMeeting.meeting_name}
                      </h2>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 pt-0.5">
                        {(activeMeeting.start_date || activeMeeting.meeting_date) && (
                          <span className="flex items-center gap-1 font-medium">
                            <Calendar className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                            <span>{formatMeetingDateDisplay(activeMeeting, lang)}</span>
                          </span>
                        )}
                        {activeMeeting.location && (
                          <span className="flex items-start gap-1 font-medium min-w-0 sm:max-w-sm" title={activeMeeting.location}>
                            <MapPin className="w-3.5 h-3.5 mt-[0.2em] text-brand-600 shrink-0" />
                            <span className="min-w-0 leading-snug break-keep">{activeMeeting.location}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Mode Selector: Individual vs Group */}
                  <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-2 sm:p-2.5 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                    <div className="grid grid-cols-1 xs:grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
                      {!isAdminMode && !isSpecialForm && (
                      <button
                        type="button"
                        onClick={() => {
                          setRegMode('individual');
                          setActiveAttendeeIdx(0);
                        }}
                        className={`flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl text-sm sm:text-sm font-bold transition-all cursor-pointer min-h-[42px] ${
                          regMode === 'individual'
                            ? 'bg-brand-600 text-white shadow-sm ring-1 ring-blue-900'
                            : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                        }`}
                      >
                        <User className="w-4 h-4 shrink-0" />
                        <span className="whitespace-nowrap">{lang === 'th' ? 'ลงทะเบียนรายบุคคล' : 'Individual'}</span>
                      </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          if (!sponsorSession) {
                            setSponsorAuthModalOpen(true);
                          } else {
                            setRegMode('group');
                          }
                        }}
                        className={`flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl text-sm sm:text-sm font-bold transition-all cursor-pointer min-h-[42px] ${
                          regMode === 'group'
                            ? 'bg-brand-600 text-white shadow-sm ring-1 ring-blue-900'
                            : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200'
                        }`}
                      >
                        <Building2 className={`w-4 h-4 shrink-0 ${regMode === 'group' ? 'text-white' : 'text-blue-600'}`} />
                        <span className="min-w-0 text-center leading-snug text-balance">
                          {sponsorSession
                            ? `${sponsorSession.sponsorName} (${sponsorSession.tier})`
                            : lang === 'th'
                              ? 'ลงทะเบียนกลุ่มบริษัท'
                              : 'Corporate Sponsor'}
                        </span>
                      </button>
                    </div>

                    {regMode === 'group' && (
                      <div className="flex items-center gap-2 w-full sm:w-auto justify-end pt-1 sm:pt-0">
                        <button
                          type="button"
                          onClick={handleCopyWorkplaceToAll}
                          className="text-sm font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-3 py-1.5 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 w-full sm:w-auto min-h-[38px]"
                          title="คัดลอกสถานที่ทำงานไปยังทุกคน"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{lang === 'th' ? 'คัดลอกหน่วยงานให้ทุกคน' : 'Copy Workplace to All'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Corporate Sponsor Active Banner */}
                  {regMode === 'group' && sponsorSession && (
                    <div className="bg-brand-50 border border-blue-200 rounded-xl p-3 flex flex-col xs:flex-row items-start xs:items-center justify-between gap-2.5 animate-fade-in">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm shrink-0">
                          🏢
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-slate-800 leading-snug break-words">
                            {isAdminMode ? 'แอดมินทำรายการในนาม:' : 'เข้าสู่ระบบในนาม:'} <span className="text-blue-700">{sponsorSession.sponsorName}</span> ({sponsorSession.tier} Sponsor)
                          </div>
                          <div className="text-[13px] text-slate-500 leading-snug break-words">
                            ผู้ประสานงาน: {sponsorSession.contactEmail}
                            {isAdminMode && adminCouponQuota
                              ? ` • สิทธิ์คูปองคงเหลือ ${adminCouponQuota.remaining.toLocaleString()}/${adminCouponQuota.total.toLocaleString()} ที่นั่ง`
                              : ' (โควต้าคูปองฟรี)'}
                          </div>
                        </div>
                      </div>
                      {!isAdminMode && (
                        <button
                          type="button"
                          onClick={handleSponsorLogout}
                          className="text-[13px] text-rose-600 hover:text-rose-700 font-semibold px-2.5 py-1 bg-white hover:bg-rose-50 rounded-lg border border-rose-200 transition-colors cursor-pointer self-end xs:self-auto shrink-0"
                        >
                          ออกจากระบบบริษัท
                        </button>
                      )}
                    </div>
                  )}

                  {/* Corporate Coupon Card - Only shown for Corporate / Group Registration */}
                  {regMode === 'group' && (!specialForm || specialForm.allowCoupon) && (
                    <div className="bg-gradient-to-r from-blue-50/80 via-indigo-50/60 to-blue-50/80 border border-blue-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-2 animate-fade-in">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-lg bg-brand-600 text-white flex items-center justify-center text-sm font-black">
                            🎟️
                          </span>
                          <label className="text-sm sm:text-sm font-extrabold text-slate-800">
                            {lang === 'th' ? 'คูปองบริษัท' : 'Company Coupon'}
                          </label>
                        </div>
                        {couponState && (
                          <button
                            type="button"
                            onClick={handleClearCoupon}
                            className="text-[13px] text-rose-600 hover:text-rose-700 font-bold underline cursor-pointer"
                          >
                            {lang === 'th' ? 'ยกเลิกคูปอง' : 'Remove Coupon'}
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <Ticket className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="text"
                            value={couponCodeInput}
                            onChange={(e) => {
                              setCouponCodeInput(e.target.value.toUpperCase());
                              setCouponError('');
                              setCouponSuccessMsg('');
                            }}
                            placeholder={lang === 'th' ? 'กรอกคูปองบริษัท' : 'Enter company coupon'}
                            className="w-full pl-9 pr-3 py-2.5 bg-white text-slate-900 rounded-xl border border-slate-300 text-sm sm:text-sm font-mono font-bold tracking-wider placeholder:font-sans placeholder:tracking-normal placeholder:font-normal placeholder:text-slate-400 focus:ring-2 focus:ring-brand-600 focus:outline-none transition uppercase min-h-[42px]"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyCoupon()}
                          disabled={couponLoading || !couponCodeInput.trim()}
                          className="py-2.5 px-4 rounded-xl bg-cta text-white font-bold text-sm sm:text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 shadow-xs flex items-center gap-1.5 min-h-[42px]"
                        >
                          {couponLoading ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>{lang === 'th' ? 'กำลังตรวจ...' : 'Checking...'}</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{lang === 'th' ? 'ใช้คูปอง' : 'Apply'}</span>
                            </>
                          )}
                        </button>
                      </div>

                      <p className="text-[13px] sm:text-sm text-slate-600 leading-relaxed">
                        {lang === 'th'
                          ? 'คูปองบริษัทใช้ได้เฉพาะผู้ลงทะเบียนที่เป็นสมาชิกสถานะปกติ ผู้ที่ไม่ใช่สมาชิกลงทะเบียนได้ แต่ชำระในราคาบุคคลทั่วไป'
                          : 'Company coupons apply to active members only. Non-members can register but pay the non-member rate.'}
                      </p>

                      {couponError && (
                        <div className="text-[13px] font-semibold text-rose-600 bg-rose-50 border border-rose-200/80 px-2.5 py-1.5 rounded-lg flex items-center gap-1.5 animate-fade-in">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{couponError}</span>
                        </div>
                      )}

                      {couponState && (
                        <div className="text-[13px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200/90 px-3 py-2 rounded-xl flex items-start gap-2 animate-fade-in">
                          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                          <div className="space-y-0.5">
                            <div>
                              <span className="font-bold text-emerald-950">{couponState.companyName}</span>
                              <span className="font-mono font-bold text-blue-800 ml-1.5 bg-blue-100/70 border border-blue-200 px-1.5 py-0.5 rounded text-[13px]">
                                {couponState.code}
                              </span>
                            </div>
                            <div className="text-emerald-700 text-[13px]">
                              {couponState.description} • {lang === 'th' ? 'ระบบจะนำส่วนลดไปหักลบในขั้นตอนสรุปยอดชำระเงินอัตโนมัติ' : 'Discounts will be automatically calculated on the payment step.'}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Multi-Attendee Pagination Header Tabs (When in Group Mode) */}
                  {regMode === 'group' && (
                    <div className="space-y-2 pt-1 border-b border-slate-200/80 pb-3">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <span className="text-sm font-bold text-slate-700 flex items-center gap-1.5">
                          <Layers className="w-3.5 h-3.5 text-brand-600" />
                          <span>{lang === 'th' ? 'รายชื่อผู้ลงทะเบียน (แบ่งหน้าละฟอร์ม):' : 'Attendee Forms (Paginated):'}</span>
                        </span>

                        {attendees.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveAttendee(activeAttendeeIdx)}
                            className="text-sm font-bold text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2.5 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{lang === 'th' ? `ลบคนที่ ${activeAttendeeIdx + 1}` : `Remove #${activeAttendeeIdx + 1}`}</span>
                          </button>
                        )}
                      </div>

                      {/* Pagination Pills */}
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 scrollbar-thin">
                        {attendees.map((att, idx) => {
                          const isActive = idx === activeAttendeeIdx;
                          const isComplete = Boolean(att.nameTh.trim() && att.nameEn.trim() && att.email.trim() && att.workplace.trim() && att.position.trim());
                          const displayName = att.nameTh.trim() ? att.nameTh.trim() : `${lang === 'th' ? 'คนที่' : 'Person'} ${idx + 1}`;

                          return (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() => triggerPersonSwitch(idx)}
                              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-sm font-bold transition-all cursor-pointer shrink-0 border ${
                                isActive
                                  ? 'bg-brand-500 text-white border-blue-900 shadow-md ring-2 ring-blue-400/40 scale-105'
                                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200'
                              }`}
                            >
                              <span className={`w-4 h-4 rounded-full flex items-center justify-center text-[13px] font-black ${isActive ? 'bg-white text-brand-600' : 'bg-slate-300 text-slate-700'}`}>
                                {idx + 1}
                              </span>
                              <span className="whitespace-nowrap">{displayName}</span>
                              {isComplete && (
                                <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-blossom-300' : 'text-emerald-600'}`} />
                              )}
                            </button>
                          );
                        })}

                        {/* + Add Attendee Tab Button */}
                        <button
                          type="button"
                          onClick={handleAddAttendee}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-sm font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 border-dashed transition cursor-pointer shrink-0 active:scale-95 shadow-2xs"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{lang === 'th' ? 'เพิ่มผู้ลงทะเบียน' : 'Add Person'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Active Attendee Form Container with Fast Flash Overlay */}
                  <div className="relative">
                    {/* Fast Switch Pulse & Flash Overlay */}
                    {isSwitchingPerson && (
                      <div className="absolute inset-0 z-40 bg-white/75 backdrop-blur-[2px] rounded-3xl flex items-center justify-center animate-fade-in pointer-events-none transition-all">
                        <div className="bg-brand-600 text-white px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-2.5 text-sm sm:text-sm font-black ring-4 ring-blue-300/50 scale-105 transition-transform animate-pulse">
                          <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-blossom-300 animate-spin" />
                          <span>{lang === 'th' ? `สลับข้อมูลไปยัง ${switchingLabel}...` : `Switching to ${switchingLabel}...`}</span>
                        </div>
                      </div>
                    )}

                    <form onSubmit={handleSubmitRegistration} key={`attendee-form-${currentAttendee.id}`} className="space-y-3 sm:space-y-4 animate-fade-in">
                      {regMode === 'group' && (
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 bg-blue-50/70 border border-blue-100 rounded-2xl px-3.5 py-2.5 text-sm text-blue-900 font-bold shadow-2xs">
                          <span className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-brand-600 animate-pulse" />
                            {lang === 'th' ? `ข้อมูลคนที่ ${activeAttendeeIdx + 1} จากทั้งหมด ${attendees.length} ท่าน` : `Attendee #${activeAttendeeIdx + 1} of ${attendees.length}`}
                          </span>
                          <span className="text-[13px] text-blue-700 font-medium min-w-0 break-words">({currentAttendee.nameTh || (lang === 'th' ? 'ยังไม่ได้ระบุชื่อ' : 'No name')})</span>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5">
                        {/* 1. รหัสสมาชิก - ช่องแรกสุด พร้อมฟังก์ชันออโต้ฟิล */}
                        <div className="sm:col-span-2 bg-gradient-to-r from-blue-50/80 via-indigo-50/60 to-blue-50/80 border border-blue-200/90 rounded-2xl p-3 sm:p-4 shadow-2xs space-y-1.5 sm:space-y-2">
                          <div className="flex items-center justify-between flex-wrap gap-1.5">
                            <label className="text-sm sm:text-sm font-black text-slate-800 flex items-center gap-1.5">
                              <Hash className="w-4 h-4 text-brand-600" />
                              <span>
                                {lang === 'th' ? 'รหัสสมาชิก TSRM' : 'TSRM Member No.'}
                              </span>
                            </label>
                            <span className="text-[13px] sm:text-sm text-blue-700 font-extrabold bg-blue-100/90 border border-blue-200 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                              <Sparkles className="w-3 h-3 text-blue-600" />
                              <span>{lang === 'th' ? 'กรอกเลขสมาชิกเพื่อดึงข้อมูลอัตโนมัติ' : 'Auto-fills profile from Member ID'}</span>
                            </span>
                          </div>
                          <div className="relative">
                            <span className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none font-mono font-bold text-sm">#</span>
                            <input
                              type="text"
                              value={currentAttendee.memberNo}
                              onChange={(e) => updateCurrentAttendee('memberNo', e.target.value)}
                              placeholder={lang === 'th' ? 'เว้นว่างหากไม่ใช่สมาชิก' : 'Leave blank if not a member'}
                              className={`w-full pl-9 sm:pl-10 ${currentAttendee.memberNo ? 'pr-9' : 'pr-3.5'} py-2.5 bg-white text-slate-900 rounded-xl border text-sm font-mono font-bold tracking-wider placeholder:font-sans placeholder:tracking-normal placeholder:font-normal placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:outline-none transition min-h-[44px] ${
                                currentAttendee.memberCheckStatus === 'valid'
                                  ? 'border-emerald-500 focus:ring-emerald-500 ring-1 ring-emerald-400/50'
                                  : currentAttendee.memberCheckStatus === 'mismatch' || currentAttendee.memberCheckStatus === 'invalid'
                                    ? 'border-rose-400 focus:ring-rose-500 ring-1 ring-rose-300'
                                    : currentAttendee.memberCheckStatus === 'expired'
                                      ? 'border-amber-400 focus:ring-amber-500 ring-1 ring-amber-300'
                                      : 'border-slate-300 focus:ring-brand-600'
                              }`}
                            />
                            {currentAttendee.memberNo && (
                              <button
                                type="button"
                                onClick={() => updateCurrentAttendee('memberNo', '')}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition"
                                title={lang === 'th' ? 'ล้างเลขสมาชิกและข้อมูล' : 'Clear Member ID and Data'}
                              >
                                <X className="w-4 h-4" />
                              </button>
                            )}
                          </div>

                          {/* Debounced Member Check Message below input */}
                          {currentAttendee.memberCheckStatus && currentAttendee.memberCheckStatus !== 'idle' && (
                            <div
                              className={`mt-1.5 text-[13px] font-bold flex items-center gap-1.5 transition-all animate-fade-in ${
                                currentAttendee.memberCheckStatus === 'valid'
                                  ? 'text-emerald-800 bg-emerald-100/90 border border-emerald-300/80 px-2.5 py-1 rounded-lg'
                                  : currentAttendee.memberCheckStatus === 'checking'
                                    ? 'text-blue-800 bg-blue-100/90 border border-blue-300/80 px-2.5 py-1 rounded-lg'
                                    : currentAttendee.memberCheckStatus === 'expired'
                                      ? 'text-amber-800 bg-amber-100/90 border border-amber-300/80 px-2.5 py-1 rounded-lg'
                                      : 'text-rose-800 bg-rose-100/90 border border-rose-300/80 px-2.5 py-1 rounded-lg'
                              }`}
                            >
                              <span>{currentAttendee.memberCheckMessage}</span>
                            </div>
                          )}
                        </div>

                        {/* Member Data Lock Notice */}
                        {currentAttendee.memberCheckStatus === 'valid' && (
                          <div className="sm:col-span-2 bg-emerald-50/90 border border-emerald-200/90 rounded-xl px-3 py-2 flex items-center justify-between text-sm text-emerald-900 font-semibold animate-fade-in shadow-2xs">
                            <div className="flex items-center gap-2">
                              <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>{lang === 'th' ? 'ระบบล็อกข้อมูลที่ดึงจากฐานข้อมูลสมาชิกเพื่อความถูกต้อง ช่องที่ยังว่างสามารถกรอกเพิ่มเติมได้' : 'Fields filled from the member profile are locked. Empty fields can still be edited.'}</span>
                            </div>
                          </div>
                        )}

                        {/* 2. ชื่อ-นามสกุล (ไทย) */}
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[13px] sm:text-sm font-bold text-slate-700">
                              {lang === 'th' ? 'ชื่อ-นามสกุล' : 'Full Name (Thai)'} <span className="text-rose-500 font-bold">*</span>
                            </label>
                            {isMemberFieldLocked('nameTh') && (
                              <span className="inline-flex items-center gap-1 text-[13px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                                <Lock className="w-2.5 h-2.5" />
                                {lang === 'th' ? 'ข้อมูลสมาชิก' : 'Member DB'}
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={currentAttendee.nameTh}
                              readOnly={isMemberFieldLocked('nameTh')}
                              onChange={(e) => updateCurrentAttendee('nameTh', e.target.value)}
                              placeholder={lang === 'th' ? 'ชื่อ-นามสกุล' : 'Full Name (Thai)'}
                              className={`w-full pl-9 sm:pl-10 pr-3.5 py-2.5 rounded-xl border text-sm font-medium transition min-h-[44px] ${
                                isMemberFieldLocked('nameTh')
                                  ? 'bg-slate-100/90 text-slate-700 border-slate-200 cursor-not-allowed select-none font-semibold'
                                  : 'bg-slate-50 text-slate-900 border-slate-200 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-brand-600 focus:outline-none'
                              }`}
                            />
                          </div>
                          <NamePrefixHint script="th" />
                        </div>

                        {/* 3. ชื่อ-นามสกุล (อังกฤษ) */}
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[13px] sm:text-sm font-bold text-slate-700">
                              {lang === 'th' ? 'ชื่อ-นามสกุล ภาษาอังกฤษ' : 'Full Name (English)'} <span className="text-rose-500 font-bold">*</span>
                            </label>
                            {isMemberFieldLocked('nameEn') && (
                              <span className="inline-flex items-center gap-1 text-[13px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                                <Lock className="w-2.5 h-2.5" />
                                {lang === 'th' ? 'ข้อมูลสมาชิก' : 'Member DB'}
                              </span>
                            )}
                          </div>
                          <div className="relative">
                            <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={currentAttendee.nameEn}
                              readOnly={isMemberFieldLocked('nameEn')}
                              onChange={(e) => updateCurrentAttendee('nameEn', e.target.value)}
                              placeholder="Full Name (English)"
                              className={`w-full pl-9 sm:pl-10 pr-3.5 py-2.5 rounded-xl border text-sm font-medium transition min-h-[44px] ${
                                isMemberFieldLocked('nameEn')
                                  ? 'bg-slate-100/90 text-slate-700 border-slate-200 cursor-not-allowed select-none font-semibold'
                                  : 'bg-slate-50 text-slate-900 border-slate-200 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-brand-600 focus:outline-none'
                              }`}
                            />
                          </div>
                          <NamePrefixHint script="en" />
                        </div>

                        {/* 4. อีเมล */}
                        <div>
                          <SmartEmailInput
                            value={currentAttendee.email}
                            onChange={(val) => updateCurrentAttendee('email', val)}
                            label={
                              <span className="flex items-center justify-between w-full">
                                <span>{lang === 'th' ? 'อีเมล' : 'Email Address'}</span>
                                {isMemberFieldLocked('email') && (
                                  <span className="inline-flex items-center gap-1 text-[13px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                                    <Lock className="w-2.5 h-2.5" />
                                    {lang === 'th' ? 'ข้อมูลสมาชิก' : 'Member DB'}
                                  </span>
                                )}
                              </span>
                            }
                            helperText={
                              currentAttendee.memberCheckStatus === 'valid'
                                ? (lang === 'th' ? 'ระบบจะส่ง QR Code เข้าร่วมงานไปยังอีเมลสมาชิกนี้' : 'Event QR Code will be sent to this member email.')
                                : (lang === 'th' ? 'กรุณากรอกอีเมลที่มีอยู่จริง เพื่อรับ QR Code เข้าร่วมงาน' : 'Please provide a valid email to receive your Event QR Code.')
                            }
                            disabled={isMemberFieldLocked('email')}
                            required
                            personalOnly
                          />
                        </div>

                        {/* 5. หน่วยงาน */}
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label className="text-[13px] sm:text-sm font-bold text-slate-700">
                              {lang === 'th' ? 'หน่วยงาน / บริษัท' : 'Organization / Workplace'} <span className="text-rose-500 font-bold">*</span>
                            </label>
                          </div>
                          {/* ไม่ล็อคช่องหน่วยงาน: กรอกอัตโนมัติจากข้อมูลเดิมของสมาชิก แต่แก้ไขได้ */}
                          <div className="relative">
                            <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              value={currentAttendee.workplace}
                              onChange={(e) => updateCurrentAttendee('workplace', e.target.value)}
                              placeholder={lang === 'th' ? 'โรงพยาบาล / คลินิก / บริษัท' : 'Hospital / Clinic / Company'}
                              className="w-full pl-9 sm:pl-10 pr-3.5 py-2.5 rounded-xl border text-sm font-medium transition min-h-[44px] bg-slate-50 text-slate-900 border-slate-200 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-brand-600 focus:outline-none"
                            />
                          </div>
                        </div>

                        {/* 6. ตำแหน่ง (Select + Other input) */}
                        <div className="sm:col-span-2">
                          <PositionSelect
                            value={currentAttendee.position}
                            onChange={(val) => updateCurrentAttendee('position', val)}
                            otherValue={currentAttendee.positionOther}
                            onOtherChange={(val) => updateCurrentAttendee('positionOther', val)}
                            required
                            disabled={isMemberFieldLocked('position')}
                            scientistNo={currentAttendee.scientistNo}
                            onScientistNoChange={(val) => updateCurrentAttendee('scientistNo', val)}
                            scientistNoLocked={isMemberFieldLocked('scientistNo')}
                            label={
                              <span className="flex items-center justify-between w-full">
                                <span>{lang === 'th' ? 'ตำแหน่ง' : 'Position'}</span>
                                {isMemberFieldLocked('position') && (
                                  <span className="inline-flex items-center gap-1 text-[13px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                                    <Lock className="w-2.5 h-2.5" />
                                    {lang === 'th' ? 'ข้อมูลสมาชิก' : 'Member DB'}
                                  </span>
                                )}
                              </span>
                            }
                          />
                        </div>
                      </div>

                      {/* Program Selection Cards for Active Attendee */}
                      <div id="activity-list" className="space-y-2 pt-1 sm:pt-2 scroll-mt-36 lg:scroll-mt-24">
                        <div className="flex items-center justify-between">
                          <label className="text-sm sm:text-sm font-black text-slate-800 flex items-center gap-1.5">
                            <Award className="w-4 h-4 text-brand-600" />
                            <span>{lang === 'th' ? 'เลือกหลักสูตรที่ต้องการเข้าร่วม' : 'Select Program / Courses'}</span>
                            <span className="text-rose-500 font-bold">*</span>
                          </label>
                          <span className="text-[13px] xs:text-[13px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                            {lang === 'th' ? `เลือกแล้ว ${currentAttendee.selectedPrograms.length} รายการ` : `${currentAttendee.selectedPrograms.length} selected`}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 gap-2">
                          {currentAddOn && regMode === 'group' && (
                            <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-[13px] sm:text-sm font-semibold leading-relaxed">
                              {lang === 'th'
                                ? `ผู้ลงทะเบียนท่านนี้ลงทะเบียนงานประชุมนี้ไว้แล้ว${currentAddOn.ticketCode ? ` รหัส ${currentAddOn.ticketCode}` : ''} เลือกเฉพาะกิจกรรมที่ต้องการลงเพิ่ม คิดค่าใช้จ่ายเฉพาะกิจกรรมที่เพิ่ม${currentAttendee.memberNo.trim() ? ' หากลงการประชุมหลักเพิ่มจะใช้สิทธิ์คูปองของบริษัทได้' : ''} เมื่อเจ้าหน้าที่อนุมัติ ระบบจะรวมกิจกรรมเข้ากับรายการลงทะเบียนเดิมของผู้ลงทะเบียนท่านนี้`
                                : `This attendee is already registered${currentAddOn.ticketCode ? ` (${currentAddOn.ticketCode})` : ''}. Select only the activities to add; only those are charged${currentAttendee.memberNo.trim() ? ', and adding the Main Program can use the company coupon' : ''}. Once approved, they are merged into this attendee's existing registration.`}
                              {currentRegisteredVia && (
                                <p className="mt-1.5 text-[13px] font-medium text-emerald-900">
                                  {lang === 'th' ? 'ลงไว้แล้ว: ' : 'Already registered: '}{currentRegisteredVia}
                                </p>
                              )}
                            </div>
                          )}
                          {activeAddOn && (
                            <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-[13px] sm:text-sm font-semibold leading-relaxed">
                              {lang === 'th'
                                ? `ท่านลงทะเบียนงานประชุมนี้ไว้แล้ว${activeAddOn.ticketCode ? ` รหัส ${activeAddOn.ticketCode}` : ''}${activeAddOn.originalStatus === 'pending' ? ' ซึ่งอยู่ระหว่างรอเจ้าหน้าที่ตรวจสอบ' : ''} เลือกเฉพาะกิจกรรมที่ต้องการเพิ่ม ยอดชำระคิดเฉพาะกิจกรรมที่เพิ่ม และระบบจะรวมเข้ากับรายการเดิมหลังเจ้าหน้าที่ตรวจสอบการชำระเงิน`
                                : `You are already registered${activeAddOn.ticketCode ? ` (${activeAddOn.ticketCode})` : ''}${activeAddOn.originalStatus === 'pending' ? ', pending staff review' : ''}. Select only the activities you want to add; you pay only for those, and they will be merged into your registration after payment is verified.`}
                              {currentRegisteredVia && (
                                <p className="mt-1.5 text-[13px] font-medium text-emerald-900">
                                  {lang === 'th' ? 'ลงไว้แล้ว: ' : 'Already registered: '}{currentRegisteredVia}
                                </p>
                              )}
                            </div>
                          )}
                          {activePriorReg && (
                            <div className="p-3 rounded-xl border border-sky-200 bg-sky-50 text-sky-800 text-[13px] sm:text-sm font-semibold leading-relaxed">
                              {lang === 'th'
                                ? `ผู้ลงทะเบียนท่านนี้ลงทะเบียนงานประชุมนี้ไว้แล้ว${activePriorReg.ticketCode ? ` รหัส ${activePriorReg.ticketCode}` : ''}${activePriorReg.originalKind === 'group' ? ' แบบกลุ่ม' : ''} เลือกกิจกรรมที่ยังไม่ได้ลงทะเบียน ระบบจะสร้างเป็นรายการลงทะเบียนใหม่แยกจากรายการเดิม`
                                : `This attendee is already registered${activePriorReg.ticketCode ? ` (${activePriorReg.ticketCode})` : ''}. Select activities not yet registered; they will be submitted as a new, separate registration.`}
                              {currentRegisteredVia && (
                                <p className="mt-1.5 text-[13px] font-medium text-sky-900">
                                  {lang === 'th' ? 'ลงไว้แล้ว: ' : 'Already registered: '}{currentRegisteredVia}
                                </p>
                              )}
                            </div>
                          )}
                          {/* เตือนหลังกล่องบริบท: ผู้ใช้รู้ก่อนว่าลงอะไรไว้ แล้วจึงเห็นว่าชื่อไม่ตรง */}
                          {currentNameMismatch && (
                            <div className="p-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-[13px] sm:text-sm font-semibold leading-relaxed">
                              {lang === 'th'
                                ? `⚠️ รายการเดิมลงทะเบียนในชื่อ "${currentNameMismatch}" ซึ่งไม่ตรงกับชื่อที่กรอก กรุณาตรวจสอบว่าเป็นคนเดียวกัน หากไม่ใช่ แสดงว่า${currentAttendee.memberNo.trim() ? 'เลขสมาชิก' : 'อีเมล'}อาจกรอกผิด`
                                : `⚠️ The existing registration is under "${currentNameMismatch}", which differs from the name entered. Please confirm this is the same person; otherwise the ${currentAttendee.memberNo.trim() ? 'member number' : 'email'} may be wrong.`}
                            </div>
                          )}
                          {effectiveActivities.map((act) => {
                            const isAlreadyRegistered = Boolean(currentAddOn?.registeredActivityIds.includes(act.id));
                            const isRegistrationPending = Boolean(
                              currentAddOn?.registeredActivities.find(r => String(r.id) === String(act.id))?.pending
                            );
                            const isSelected = !isAlreadyRegistered && currentAttendee.selectedPrograms.includes(act.id);

                            if (isAlreadyRegistered) {
                              return (
                                <div
                                  key={act.id}
                                  className="p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-slate-200 bg-slate-100/80 text-slate-500 flex items-center justify-between gap-3 cursor-not-allowed"
                                >
                                  <div className="flex-1 min-w-0">
                                    <span className={`inline-block text-xs font-black px-2 py-0.5 rounded border mb-1 ${
                                      isRegistrationPending
                                        ? 'bg-amber-100 text-amber-700 border-amber-200'
                                        : 'bg-emerald-100 text-emerald-700 border-emerald-200'
                                    }`}>
                                      {isRegistrationPending
                                        ? registrationStatusLabel('pending', lang)
                                        : registrationStatusLabel('registered', lang)}
                                    </span>
                                    <h4 className="text-sm sm:text-sm font-bold leading-snug" title={act.name}>
                                      {act.name}
                                    </h4>
                                  </div>
                                  <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                                </div>
                              );
                            }

                            const seatsLeft = seatsLeftForCurrent(act);
                            const isFull = !isSelected && seatsLeft === 0;

                            return (
                              <div
                                key={act.id}
                                className={`rounded-xl sm:rounded-2xl border transition-all relative overflow-hidden ${
                                  isFull
                                    ? 'bg-slate-100/80 border-slate-200 text-slate-400 opacity-70'
                                    : isSelected
                                      ? 'bg-brand-50 border-brand-600 text-slate-900 shadow-2xs ring-1.5 ring-brand-600/30 font-bold'
                                      : 'bg-slate-50/80 border-slate-200 hover:border-slate-300 text-slate-700 font-medium'
                                }`}
                              >
                              <button
                                type="button"
                                disabled={isFull}
                                onClick={() => toggleProgramForCurrentAttendee(act.id)}
                                className={`w-full p-3 sm:p-4 text-left flex items-center justify-between gap-3 ${
                                  isFull ? 'cursor-not-allowed' : 'cursor-pointer active:scale-[0.99]'
                                }`}
                              >
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                                    <span className={`text-xs font-black uppercase tracking-wider px-2 py-0.5 rounded shrink-0 ${
                                      isMainProgram(act)
                                        ? (isSelected ? 'bg-brand-600 text-white' : 'bg-slate-200 text-slate-700')
                                        : (isSelected ? 'bg-indigo-600 text-white' : 'bg-slate-200 text-slate-700')
                                    }`}>
                                      {isMainProgram(act) ? (lang === 'th' ? 'หลักสูตรหลัก' : 'Main') : (lang === 'th' ? 'เวิร์กช็อป' : 'Workshop')}
                                    </span>

                                    {(() => {
                                      const fmt = configuredProgramFormat(act);
                                      return (
                                        <span className={`text-xs font-extrabold px-2 py-0.5 rounded shrink-0 border ${
                                          fmt === 'online'
                                            ? (isSelected ? 'bg-blue-100 text-brand-600 border-blue-300' : 'bg-blue-50 text-blue-700 border-blue-200')
                                            : fmt === 'both'
                                              ? (isSelected ? 'bg-purple-100 text-purple-800 border-purple-300' : 'bg-purple-50 text-purple-700 border-purple-200')
                                              : (isSelected ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-emerald-50 text-emerald-700 border-emerald-200')
                                        }`}>
                                          {fmt === 'online' ? '💻' : fmt === 'both' ? '🌐' : '🏢'} {formatLabel(fmt, lang)}
                                        </span>
                                      );
                                    })()}

                                    {act.date && (
                                      <span className="text-[13px] text-slate-500 flex items-center gap-1">
                                        <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
                                        <span>{localizedDateText(act.date, lang)}</span>
                                      </span>
                                    )}

                                    {seatsLeft !== null && (
                                      <span className={`text-xs font-extrabold px-2 py-0.5 rounded shrink-0 border ${
                                        isFull
                                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                                          : seatsLeft <= 10
                                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                                            : 'bg-slate-50 text-slate-600 border-slate-200'
                                      }`}>
                                        {isFull
                                          ? (lang === 'th' ? 'ที่นั่งเต็มแล้ว' : 'Fully booked')
                                          : (lang === 'th' ? `เหลือ ${seatsLeft} ที่นั่ง` : `${seatsLeft} seats left`)}
                                      </span>
                                    )}
                                  </div>
                                  <h4 className={`text-sm sm:text-sm font-extrabold leading-snug ${isFull ? 'text-slate-500' : 'text-slate-900'}`} title={act.name}>
                                    {act.name}
                                  </h4>
                                </div>

                                <div className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                                  isSelected ? 'bg-brand-600 text-white shadow-2xs' : 'border border-slate-300 bg-white'
                                }`}>
                                  {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                                </div>
                              </button>

                              {/* รูปแบบการเข้าร่วมของหลักสูตรนี้ — รูปแบบที่ไม่ได้เปิดเป็นสีเทาและกดไม่ได้ */}
                              {isSelected && (() => {
                                const fmt = configuredProgramFormat(act);
                                // ออนไลน์ของการประชุมหลักสงวนสิทธิ์เฉพาะสมาชิก
                                const onlineBlocked = isMainProgram(act) && fmt === 'both' && !currentAttendee.memberNo.trim();
                                const chosen = programFormatOf(act, currentAttendee.attendanceType);
                                const formatOptions = [
                                  { value: 'onsite' as const, Icon: MapPin, th: 'เข้าร่วมที่งาน', en: 'Onsite' },
                                  { value: 'online' as const, Icon: Monitor, th: 'เข้าร่วมออนไลน์', en: 'Online' },
                                ];
                                return (
                                  <div className="px-3 sm:px-4 pb-3 sm:pb-4 pt-2.5 border-t border-brand-200/70">
                                    <p className="text-xs font-bold text-slate-500 mb-1.5">
                                      {lang === 'th' ? 'รูปแบบการเข้าร่วม' : 'Attendance Format'}
                                    </p>
                                    <div className="grid grid-cols-2 gap-2 sm:gap-3">
                                      {formatOptions.map(({ value, Icon, th, en }) => {
                                        const allowed = fmt === 'both' ? !(value === 'online' && onlineBlocked) : fmt === value;
                                        const active = allowed && chosen === value;
                                        const selectable = allowed && fmt === 'both';
                                        return (
                                          <button
                                            key={value}
                                            type="button"
                                            disabled={!allowed}
                                            aria-pressed={active}
                                            onClick={() => {
                                              if (selectable) setAttendanceTypeForCurrent(value);
                                            }}
                                            className={`py-2 px-3 sm:px-4 rounded-xl border text-sm font-bold transition-all flex flex-wrap items-center justify-center gap-x-2 gap-y-1 min-h-[42px] ${
                                              !allowed
                                                ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-60'
                                                : active
                                                  ? `bg-white border-brand-600 text-brand-600 shadow-2xs ring-1 ring-brand-600/30 font-black ${selectable ? 'cursor-pointer active:scale-95' : 'cursor-default'}`
                                                  : 'bg-white border-slate-200 hover:border-slate-300 text-slate-600 font-medium cursor-pointer active:scale-95'
                                            }`}
                                          >
                                            <Icon className="w-4 h-4 shrink-0" />
                                            <span className="text-center leading-snug">{lang === 'th' ? th : en}</span>
                                            {value === 'online' && onlineBlocked && (
                                              <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-500 shrink-0">
                                                {lang === 'th' ? 'เฉพาะสมาชิก' : 'Members only'}
                                              </span>
                                            )}
                                          </button>
                                        );
                                      })}
                                    </div>
                                    {/* สาเหตุที่เลือกรูปแบบอื่นไม่ได้ */}
                                    {(fmt !== 'both' || onlineBlocked) && (
                                      <p className="mt-2 flex items-start gap-1.5 text-[13px] font-semibold text-slate-600 leading-relaxed text-pretty">
                                        <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" />
                                        <span>
                                          {fmt !== 'both'
                                            ? (lang === 'th'
                                                ? `${act.name} เปิดเฉพาะ${formatLabel(fmt, lang)}`
                                                : `${act.name} is ${formatLabel(fmt, lang).toLowerCase()} only`)
                                            : (lang === 'th'
                                                ? `${act.name} เข้าร่วมออนไลน์ได้เฉพาะสมาชิกสถานะปกติ กรอกเลขสมาชิกเพื่อเลือกออนไลน์`
                                                : `${act.name} online attendance is for active members only. Enter your member number to choose online`)}
                                        </span>
                                      </p>
                                    )}
                                  </div>
                                );
                              })()}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* คำแนะนำรูปแบบการเข้าร่วม (ปุ่มเลือกรูปแบบอยู่ในการ์ดหลักสูตรแต่ละรายการ) */}
                      {(() => {
                        const selectedActs = effectiveActivities.filter(a => currentAttendee.selectedPrograms.includes(a.id));
                        if (selectedActs.length === 0) return null;
                        const fmtOf = configuredProgramFormat;
                        // รูปแบบที่เลือก (attendanceType) มีค่าเดียวต่อคน หลักสูตรที่เปิดทั้งสองแบบจึงใช้รูปแบบเดียวกัน
                        const sharesChoice = selectedActs.filter(a => fmtOf(a) === 'both').length > 1;

                        return (
                          <div className="space-y-2">
                            {sharesChoice && (
                              <p className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-sky-50 border border-sky-200 text-[13px] font-semibold text-sky-900 leading-relaxed">
                                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-sky-600" />
                                <span>{lang === 'th' ? 'หลักสูตรที่เลือกได้ทั้งสองแบบจะใช้รูปแบบเดียวกัน' : 'Programs offering both formats share the same choice'}</span>
                              </p>
                            )}

                            {/* Format Change Fee Notice */}
                            {(() => {
                              const changeFeeConfig = activeMeeting?.pricing_tiers?.changeFee;
                              const feeAmount = changeFormatFee(activeMeeting);
                              const conditionDate = changeFeeConfig?.conditionDate || '';
                              const customPolicy = (activeMeeting as any)?.change_format_policy || changeFeeConfig?.policyText;

                              let noticeText = '';
                              if (customPolicy && customPolicy.trim()) {
                                noticeText = customPolicy.trim();
                              } else if (lang === 'th') {
                                noticeText = `เปลี่ยนรูปแบบการเข้าร่วมภายหลัง${
                                  conditionDate ? ' หลัง ' + conditionDate : ''
                                } มีค่าธรรมเนียม ${feeAmount.toLocaleString()} บาท`;
                              } else {
                                noticeText = `Changing attendance format later${
                                  conditionDate ? ' after ' + thaiDateTextToEnglish(conditionDate) : ''
                                } fee is ${feeAmount.toLocaleString()} THB`;
                              }

                              return (
                                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 px-3 py-2.5 rounded-xl bg-amber-50 border border-amber-300">
                                  <p className="flex items-start gap-2 flex-1 text-[13px] font-semibold text-amber-900 leading-relaxed">
                                    <Receipt className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                                    <span>{noticeText}</span>
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => setIsChangeFormatOpen(true)}
                                    className="self-start sm:self-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand-600 hover:bg-[#001d8a] text-white text-xs font-bold shadow-sm transition cursor-pointer active:scale-95 whitespace-nowrap"
                                  >
                                    <span>{lang === 'th' ? 'แจ้งเปลี่ยนรูปแบบ' : 'Change Format Request'}</span>
                                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                  </button>
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })()}

                      {/* Pagination Navigation Footer (Previous Person / Next Person) */}
                      {regMode === 'group' && attendees.length > 1 && (
                        <div className="flex items-center justify-between pt-2.5 border-t border-slate-100 gap-2">
                          <button
                            type="button"
                            disabled={activeAttendeeIdx === 0}
                            onClick={() => setActiveAttendeeIdx(Math.max(0, activeAttendeeIdx - 1))}
                            className="px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 disabled:hover:bg-slate-100 text-slate-700 text-sm font-bold rounded-xl flex items-center gap-1 transition cursor-pointer min-h-[40px]"
                          >
                            <ArrowLeft className="w-3.5 h-3.5" />
                            <span>{lang === 'th' ? 'คนก่อนหน้า' : 'Previous Person'}</span>
                          </button>

                          <span className="text-sm font-bold text-slate-500">
                            {activeAttendeeIdx + 1} / {attendees.length}
                          </span>

                          {activeAttendeeIdx < attendees.length - 1 ? (
                            <button
                              type="button"
                              onClick={() => setActiveAttendeeIdx(activeAttendeeIdx + 1)}
                              className="px-3.5 py-2.5 bg-cta text-white text-sm font-bold rounded-xl flex items-center gap-1 transition cursor-pointer shadow-xs min-h-[40px]"
                            >
                              <span>{lang === 'th' ? 'คนถัดไป' : 'Next Person'}</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={handleAddAttendee}
                              className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-xl flex items-center gap-1 transition cursor-pointer shadow-xs min-h-[40px]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>{lang === 'th' ? 'เพิ่มคนถัดไป' : 'Add Next'}</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* คำขอใบเสร็จรับเงิน */}
                      {(() => {
                        const issueOptions = [
                          {
                            value: 'self' as const,
                            th: regMode === 'group' ? 'ออกในนามบริษัท' : 'ออกในนามตนเอง',
                            en: regMode === 'group' ? 'Issue to the company' : 'Issue to myself',
                          },
                          { value: 'other' as const, th: 'ออกในนามอื่น', en: 'Issue to another name' },
                        ];
                        return (
                          <div className={`rounded-xl sm:rounded-2xl border transition-all ${
                            receiptRequest.wanted ? 'bg-sky-50 border-sky-500 ring-1 ring-sky-500/30' : 'bg-sky-50 border-sky-300 hover:border-sky-400'
                          }`}>
                            <label className="flex items-center gap-3 p-3 sm:p-4 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={receiptRequest.wanted}
                                onChange={(e) =>
                                  updateReceiptRequest({
                                    wanted: e.target.checked,
                                    ...(e.target.checked && regMode === 'group' && receiptRequest.issueTo === 'self' && !receiptRequest.name.trim() && sponsorSession?.sponsorName
                                      ? { name: sponsorSession.sponsorName }
                                      : {}),
                                  })
                                }
                                className="w-5 h-5 accent-sky-600 shrink-0"
                              />
                              <Receipt className="w-4 h-4 text-sky-600 shrink-0" />
                              <span className="text-sm font-extrabold text-sky-900 leading-snug">
                                {lang === 'th' ? 'ต้องการใบเสร็จรับเงิน' : 'I need an official receipt'}
                              </span>
                            </label>

                            {receiptRequest.wanted && (
                              <div className="px-3 sm:px-4 pb-3 sm:pb-4 pt-2.5 border-t border-sky-200 space-y-3">
                                <p className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-white border border-sky-200 text-[13px] font-semibold text-sky-900 leading-relaxed text-pretty">
                                  <MapPin className="w-4 h-4 shrink-0 mt-0.5 text-sky-600" />
                                  <span>
                                    {lang === 'th' ? publicSettings.receipt_pickup_note : publicSettings.receipt_pickup_note_en}
                                  </span>
                                </p>
                                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                                  {issueOptions.map(opt => {
                                    const active = receiptRequest.issueTo === opt.value;
                                    return (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() =>
                                          updateReceiptRequest({
                                            issueTo: opt.value,
                                            // ในนามบริษัท: เติมชื่อบริษัทที่ลงทะเบียนให้ก่อน แก้ไขได้
                                            ...(regMode === 'group' && opt.value === 'self' && !receiptRequest.name.trim() && sponsorSession?.sponsorName
                                              ? { name: sponsorSession.sponsorName }
                                              : {}),
                                          })
                                        }
                                        className={`py-2 px-3 sm:px-4 rounded-xl border text-sm font-bold transition-all flex items-center justify-center gap-2 min-h-[42px] cursor-pointer active:scale-95 ${
                                          active
                                            ? 'bg-white border-sky-500 text-sky-700 shadow-2xs ring-1 ring-sky-500/30 font-black'
                                            : 'bg-white border-slate-200 hover:border-slate-300 text-slate-600 font-medium'
                                        }`}
                                      >
                                        <span className="text-center leading-snug text-balance">{lang === 'th' ? opt.th : opt.en}</span>
                                      </button>
                                    );
                                  })}
                                </div>

                                {!receiptNeedsTaxDetails(receiptRequest, regMode === 'group') ? (
                                  <div className="space-y-2.5">
                                    {/* ในนามตนเอง: ชื่อและสถานที่ทำงานใช้ข้อมูลผู้ลงทะเบียนด้านบน */}
                                    <dl className="grid grid-cols-1 sm:grid-cols-[9rem_1fr] gap-x-3 gap-y-1 px-3 py-2.5 rounded-xl bg-white border border-slate-200 text-[13px]">
                                      <dt className="font-bold text-slate-500">{lang === 'th' ? 'ชื่อ-นามสกุลภาษาไทย' : 'Name in Thai'}</dt>
                                      <dd className="font-semibold text-slate-900 break-words">{attendees[0]?.nameTh?.trim() || '-'}</dd>
                                      <dt className="font-bold text-slate-500">{lang === 'th' ? 'ชื่อ-นามสกุลภาษาอังกฤษ' : 'Name in English'}</dt>
                                      <dd className="font-semibold text-slate-900 break-words">{attendees[0]?.nameEn?.trim() || '-'}</dd>
                                      <dt className="font-bold text-slate-500">{lang === 'th' ? 'สถานที่ทำงาน' : 'Workplace'}</dt>
                                      <dd className="font-semibold text-slate-900 break-words">{attendees[0]?.workplace?.trim() || '-'}</dd>
                                    </dl>
                                    <div className="space-y-1">
                                      <label className="text-xs font-bold text-slate-600 block">
                                        {lang === 'th' ? 'เบอร์โทรศัพท์' : 'Phone number'}&nbsp;<span className="text-rose-500">*</span>
                                      </label>
                                      <input
                                        type="tel"
                                        inputMode="tel"
                                        value={receiptRequest.phone}
                                        onChange={(e) => updateReceiptRequest({ phone: e.target.value })}
                                        maxLength={30}
                                        className={brandInputClass}
                                      />
                                    </div>
                                  </div>
                                ) : (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                                    <div className="sm:col-span-2 space-y-1">
                                      <label className="text-xs font-bold text-slate-600 block">
                                        {regMode === 'group' && receiptRequest.issueTo === 'self'
                                          ? (lang === 'th' ? 'ชื่อบริษัท' : 'Company name')
                                          : (lang === 'th' ? 'ชื่อบุคคลหรือบริษัท' : 'Name or company')}&nbsp;<span className="text-rose-500">*</span>
                                      </label>
                                      <input
                                        type="text"
                                        value={receiptRequest.name}
                                        onChange={(e) => updateReceiptRequest({ name: e.target.value })}
                                        maxLength={255}
                                        className={brandInputClass}
                                      />
                                    </div>
                                    <div className="sm:col-span-2 space-y-1">
                                      <label className="text-xs font-bold text-slate-600 block">
                                        {lang === 'th' ? 'ที่อยู่' : 'Address'}&nbsp;<span className="text-rose-500">*</span>
                                      </label>
                                      <textarea
                                        value={receiptRequest.address}
                                        onChange={(e) => updateReceiptRequest({ address: e.target.value })}
                                        maxLength={500}
                                        rows={2}
                                        className={`${brandInputClass} resize-none leading-relaxed`}
                                      />
                                    </div>
                                    <div className="space-y-1">
                                      <label className="text-xs font-bold text-slate-600 block">
                                        {lang === 'th' ? 'เลขประจำตัวผู้เสียภาษี' : 'Tax ID'}&nbsp;<span className="text-rose-500">*</span>
                                      </label>
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        value={receiptRequest.taxId}
                                        onChange={(e) => updateReceiptRequest({ taxId: normalizeTaxId(e.target.value) })}
                                        placeholder={lang === 'th' ? 'ตัวเลข 13 หลัก' : '13 digits'}
                                        className={brandInputClass}
                                      />
                                    </div>
                                    <div className="space-y-1">
                                      <label className="text-xs font-bold text-slate-600 block">
                                        {lang === 'th' ? 'เบอร์โทรศัพท์' : 'Phone number'}&nbsp;<span className="text-rose-500">*</span>
                                      </label>
                                      <input
                                        type="tel"
                                        inputMode="tel"
                                        value={receiptRequest.phone}
                                        onChange={(e) => updateReceiptRequest({ phone: e.target.value })}
                                        maxLength={30}
                                        className={brandInputClass}
                                      />
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {!isAdminMode && (
                        <div className="mt-3 sm:mt-4">
                          <PrivacyConsentCheckbox
                            checked={privacyConsent}
                            onChange={setPrivacyConsent}
                            onBehalf={regMode === 'group'}
                          />
                        </div>
                      )}

                      {/* High-Impact Call to Action Button to Payment Page */}
                      <button
                        type="submit"
                        disabled={verifyingMember}
                        className={`w-full font-black py-3 sm:py-3.5 px-4 sm:px-6 rounded-xl sm:rounded-2xl shadow-lg sm:shadow-xl transition-all flex items-center justify-center gap-2 sm:gap-3 text-sm sm:text-base border border-blue-400/20 relative overflow-hidden mt-3 sm:mt-4 min-h-[48px] sm:min-h-[52px] ${
                          verifyingMember
                            ? 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                            : 'bg-brand-500 hover:brightness-110 text-white shadow-blue-900/30 hover:shadow-blue-900/40 cursor-pointer active:scale-[0.99] group'
                        }`}
                      >
                        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-blossom-300 to-transparent opacity-90" />

                        {verifyingMember ? (
                          <>
                            <Loader2 className="w-4 h-4 sm:w-5 sm:h-5 animate-spin text-white" />
                            <span className="tracking-wide">
                              {lang === 'th' ? 'กำลังตรวจสอบข้อมูลผู้ลงทะเบียน...' : 'Verifying registration data...'}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="tracking-wide text-center leading-snug text-balance">
                              {regMode === 'group'
                                ? (lang === 'th' ? `ดำเนินการชำระเงินสำหรับ ${attendees.length} ท่าน` : `Proceed to Payment (${attendees.length} Attendees)`)
                                : (lang === 'th' ? 'ดำเนินการต่อไปยังขั้นตอนชำระเงิน' : 'Proceed to Payment')}
                            </span>
                            <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg sm:rounded-xl bg-blossom-300 text-brand-950 flex items-center justify-center shadow-xs group-hover:translate-x-1 transition-transform shrink-0">
                              <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 stroke-[2.5]" />
                            </div>
                          </>
                        )}
                      </button>
                    </form>
                  </div>
                </>
              )}
            </div>
          ) : (
            /* View 2: TSRM Membership Application Form (Embedded cleanly) */
            <div className="w-full animate-fade-in">
              {MEMBERSHIP_SIGNUP_CLOSED && !isAdminMode ? (
                <MembershipClosedBanner />
              ) : (
              <SignupView
                isEmbedded={true}
                adminSponsorSession={adminSponsorSession}
                onNavigateToLogin={() => handleTabChange('conference')}
                onSubmitSignup={onAdminSubmit ? (payload) => onAdminSubmit('membership', payload) : handleMembershipComplete}
              />
              )}
            </div>
          )}
        </div>

        {/* Security Badge */}
        <div className={`${isAdminMode ? 'hidden' : ''} text-center pt-4 sm:pt-6 pb-2 space-y-2`}>
          <div className="flex items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[13px] sm:text-sm font-bold text-slate-500">
              <Shield className="w-3.5 h-3.5 text-brand-600" />
              {t.login.securityBadge}
            </span>
          </div>
        </div>
      </div>

      {/* ข้อมูลสมาคม (จากหน้าตั้งค่าแอดมิน) */}
      {!hidePublicChrome && (() => {
        const contactEmail = contactEmailOf(publicSettings.association_contact);
        const website = contactWebsiteOf(publicSettings.association_contact);
        return (
          <footer className="bg-brand-500 text-white px-3.5 xs:px-5 sm:px-8 lg:px-12 pt-5 sm:pt-7 pb-5 sm:pb-7 rounded-t-[24px] sm:rounded-t-[36px] shadow-xl relative overflow-hidden mt-2">
            <div className="max-w-5xl xl:max-w-6xl mx-auto relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                {/* โลโก้สมาคมแบบเดียวกับแถบส่วนหัว */}
                <TsrmLogo className="shrink-0 w-11 h-11 sm:w-14 sm:h-14" />
                <div className="min-w-0 space-y-1">
                  <p className="text-sm sm:text-base font-extrabold text-white leading-tight text-balance">
                    {lang === 'th' ? publicSettings.association_name_th : publicSettings.association_name_en}
                  </p>
                  {publicSettings.association_address && (
                    <p className="flex items-start gap-1.5 text-sm text-white/85 leading-relaxed text-pretty">
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-1 text-blossom-300" />
                      <span>{publicSettings.association_address}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {website && (
                  <a
                    href={website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-1.5 px-3.5 py-2 glass-on-color hover:bg-white/25 text-white rounded-xl text-sm font-bold transition active:scale-95 min-h-[38px]"
                  >
                    <ExternalLink className="w-4 h-4 text-blossom-300 shrink-0" />
                    <span className="font-semibold break-all">{website.replace(/^https?:\/\//, '')}</span>
                  </a>
                )}
                {contactEmail && (
                  <a
                    href={`mailto:${contactEmail}`}
                    className="flex items-center justify-center gap-1.5 px-3.5 py-2 glass-on-color hover:bg-white/25 text-white rounded-xl text-sm font-bold transition active:scale-95 min-h-[38px]"
                  >
                    <Mail className="w-4 h-4 text-blossom-300 shrink-0" />
                    <span className="font-semibold break-all">{contactEmail}</span>
                  </a>
                )}
              </div>
            </div>
            <PrivacyLinks className="max-w-5xl xl:max-w-6xl mx-auto relative z-10 mt-4 pt-3 border-t border-white/20 text-xs sm:text-sm" linkClassName="text-white/85 hover:text-white font-semibold" />
          </footer>
        );
      })()}

      {/* Expired Member Status Feedback Modal */}
      <ExpiredMemberModal
        isOpen={expiredModalOpen}
        onClose={() => setExpiredModalOpen(false)}
        onProceedNonMember={handleProceedExpiredNonMember}
        onRenewMembership={handleRenewMembershipFromModal}
        renewalBlocked={renewalBlocked}
        memberName={expiredMemberInfo?.memberName}
        memberNo={expiredMemberInfo?.memberNo}
        statusText={expiredMemberInfo?.statusText}      />

      {/* Change Attendance Format Modal */}
      <ChangeFormatModal
        isOpen={isChangeFormatOpen}
        onClose={() => setIsChangeFormatOpen(false)}
        meetingId={activeMeeting?.meeting_id}
        meetingName={activeMeeting?.meeting_name}
        defaultMemberNo={currentAttendee?.memberNo || ''}
      />

      {/* Corporate Sponsor Auth Modal */}
      <SponsorAuthModal
        isOpen={sponsorAuthModalOpen}
        onClose={() => setSponsorAuthModalOpen(false)}
        systemType="registration"
        meetingId={activeMeeting?.meeting_id}
        onSuccess={(sessionData) => {
          lastSponsorActivityRef.current = Date.now();
          setSponsorSecondsRemaining(300);
          setSponsorSession(sessionData);
          setRegMode('group');
        }}
      />
    </div>
  );
}


