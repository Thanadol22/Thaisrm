'use client';

import { configuredProgramFormat, formatLabel, programFormatOf } from '@/lib/services/attendanceFormatService';
import { effectiveProgramFormat, hasFellowPrice, isMainProgram, programPrice, resolveAttendanceType } from '@/lib/registrationRules';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { AdminPageHeader, HeaderButton } from './AdminPageHeader';
import { OnlineAttendeesPanel } from './OnlineAttendeesPanel';
import { Btn, IconBtn, EmptyState, ContextBar, StatGrid, StatCard, Toolbar, SearchInput, Segmented, FilterSelect, SortSelect } from './ui';
import { compareValues, sortCustom, sortNameAsc, useListSort, type SortOption } from '@/lib/listSort';
import { createPortal } from 'react-dom';
import { AttendeeItem, MeetingItem, SlipItem, isCheckedInToday } from './types';
import type { ExportProgram } from './AttendeeExportModal';
import { ProgramCheckInButtons, type ProgramCheckInItem } from './ProgramCheckInButtons';
import { CheckInEditModal } from './CheckInEditModal';
import {
  attendeeCheckedInProgram,
  attendeeHasProgram,
  buildListPlaces,
  defaultMeetingOf,
  fetchPrintBatches,
  latestMeetingOf,
  parseListKey,
  paymentGroupLabel,
  paymentGroupOf,
  type PrintBatchMap,
} from './exportHistory';
import { attendeeNameTh, attendeeSubName, compareListNames } from '@/lib/attendeeListOrder';
import { PaginationControls } from '@/components/PaginationControls';
import { SmartEmailInput } from '@/components/SmartEmailInput';
import { PositionSelect, POSITION_CATEGORY_OPTIONS } from '@/components/PositionSelect';
import { uploadImageToStorage } from '@/lib/blobUpload';
import { matchesAttendeeSearch } from '@/lib/attendeeSearch';
import { formatBangkokDate, formatThaiDate } from '@/lib/services/dailyCheckinService';
import { isPersonalEmail, personalEmailRequiredMessage } from '@/lib/validators/emailPolicy';
import {
  UserCheck,
  PlusCircle,
  Filter,
  CalendarDays,
  ChevronDown,
  MapPin,
  X,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  Pencil,
  Eye,
  RefreshCw,
  Check,
  Users,
  TrendingUp,
  Upload,
  ImageIcon,
  Trash2,
  Monitor,
  Laptop,
  Hash,
  User,
  Building2,
  Lock,
  Award,
} from 'lucide-react';
import NamePrefixHint from '@/components/NamePrefixHint';
import { CHECKIN_STATUS_LABEL, MEMBERSHIP_STATUS } from '@/lib/statusLabels';

/* ─── 5. VERIFY ATTENDEES PANEL (Light Theme with Round Filter) ───────────── */

// ประเภทสมาชิกเดียวกับที่ระบบใช้แสดงผลผู้เข้าร่วม (สามัญ / ตลอดชีพ / บุคคลทั่วไป)
const ADMIN_REG_MEMBER_TYPES = ['บุคคลทั่วไป', 'สมาชิกสามัญ', 'สมาชิกตลอดชีพ'];

// ช่องกรอกแบบเดียวกับฟอร์มลงทะเบียนหน้าแรก (มีไอคอนด้านซ้าย)
const adminRegInputClass =
  'w-full pl-9 sm:pl-10 pr-3.5 py-2.5 rounded-xl border text-sm font-medium transition min-h-[44px] bg-slate-50 text-slate-900 border-slate-200 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-brand-600 focus:outline-none';
const adminRegLockedInputClass =
  'w-full pl-9 sm:pl-10 pr-3.5 py-2.5 rounded-xl border text-sm transition min-h-[44px] bg-slate-100/90 text-slate-700 border-slate-200 cursor-not-allowed select-none font-semibold';

function AdminRegMemberBadge() {
  return (
    <span className="inline-flex items-center gap-1 text-[13px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
      <Lock className="w-2.5 h-2.5" />
      ข้อมูลสมาชิก
    </span>
  );
}

export interface VerifyAttendeesPanelProps {
  attendees: AttendeeItem[];
  meetings: MeetingItem[];
  initialMeetingId?: string;
  /** programId = เช็คอิน/ยกเลิกเฉพาะรายการนั้น (คนที่ลงหลายรายการ) */
  onToggleCheckIn: (id: string, programId?: string) => void;
  onAddAttendee?: (newAttendee: AttendeeItem) => void;
  onUpdatePaymentStatus?: (
    attendeeId: string,
    paymentStatus: 'paid' | 'pending' | 'rejected',
    rejectionReason?: string
  ) => Promise<void>;
  /** คำสั่งที่เลือกมาจากกล่องเครื่องมือ: add | export */
  initialAction?: string;
  /** แจ้งรอบที่กำลังแสดง ('all' = ทุกรอบ) ให้หน้าหลักโหลดรายชื่อของรอบนั้น */
  onRequestAttendees?: (meetingId: string) => void;
  /** สลิปที่รอตรวจสอบ — ผู้ลงทะเบียนที่ยังไม่อนุมัติบางรายการยังไม่อยู่ในรายชื่อ จึงแจ้งให้ไปตรวจ */
  pendingSlips?: SlipItem[];
  onOpenSlipReview?: () => void;
  /** แก้ไขการเช็คอินจากหน้าต่างดินสอแล้ว ให้หน้าหลักโหลดรายชื่อของรอบนั้นใหม่ */
  onCheckInsChanged?: (meetingId?: string) => void;
}

export function VerifyAttendeesPanel({
  attendees,
  meetings,
  initialMeetingId,
  onToggleCheckIn,
  onAddAttendee,
  onUpdatePaymentStatus,
  initialAction,
  onRequestAttendees,
  pendingSlips = [],
  onOpenSlipReview,
  onCheckInsChanged,
}: VerifyAttendeesPanelProps) {
  // Find current ongoing meeting (or first upcoming, or fallback to first meeting)
  const currentOngoingMeeting = useMemo(() => defaultMeetingOf(meetings), [meetings]);

  const [selectedMeetingId, setSelectedMeetingId] = useState<string>(initialMeetingId || 'default');

  useEffect(() => {
    if (initialMeetingId) {
      setSelectedMeetingId(initialMeetingId);
    }
  }, [initialMeetingId]);

  const activeMeetingId =
    selectedMeetingId === 'default'
      ? currentOngoingMeeting
        ? currentOngoingMeeting.id
        : 'all'
      : selectedMeetingId;

  const currentMeeting = meetings.find((m) => m.id === activeMeetingId);

  const [search, setSearch] = useState('');
  const [filterCheckIn, setFilterCheckIn] = useState<'all' | 'checked_in' | 'not_checked_in' | 'no_pass'>('all');
  const [filterPayment, setFilterPayment] = useState<'all' | 'paid' | 'pending' | 'rejected'>('all');
  const [filterProgram, setFilterProgram] = useState<string>('all');
  const [filterAttendanceType, setFilterAttendanceType] = useState<'all' | 'onsite' | 'online'>('all');
  // วันที่ที่ดูการเช็คอิน (YYYY-MM-DD) — 'auto' = วันนี้ถ้าเป็นวันงาน, 'all' = รวมทุกวัน
  const [filterDay, setFilterDay] = useState<string>('auto');
  const [selectedAttendee, setSelectedAttendee] = useState<AttendeeItem | null>(null);
  // มุมมองรายชื่อ: ผู้เข้าร่วมทั้งหมด หรือ รายชื่อผู้ลงทะเบียนออนไลน์
  const [view, setView] = useState<'all' | 'online'>('all');

  // โหลดรายชื่อของรอบที่เลือก หน้าต่างส่งออกเลือกรอบอื่นได้ จึงขอทุกรอบเมื่อเปิด
  // (ยังไม่มีรายการประชุม = ยังไม่รู้รอบเริ่มต้น อย่าเพิ่งขอทุกรอบ)
  useEffect(() => {
    if (meetings.length > 0) onRequestAttendees?.(activeMeetingId);
  }, [meetings.length, activeMeetingId, onRequestAttendees]);

  // Status Edit Modal State
  const [editingStatusAttendee, setEditingStatusAttendee] = useState<AttendeeItem | null>(null);
  // ปุ่มดินสอ = แก้ไขการเช็คอิน (เช็คอินย้อนหลัง / ยกเลิกของวันใดก็ได้)
  const [editingCheckInAttendee, setEditingCheckInAttendee] = useState<AttendeeItem | null>(null);
  const [editStatusValue, setEditStatusValue] = useState<'paid' | 'pending' | 'rejected'>('paid');
  const [editRejectionReason, setEditRejectionReason] = useState<string>('');
  const [isSavingStatus, setIsSavingStatus] = useState<boolean>(false);

  // Pagination state (default: 5 items per page to reduce heavy DOM loads)
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(5);

  // Registration modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(initialAction === 'add');
  const [adminRegData, setAdminRegData] = useState({
    memberNo: '',
    isFellow: false,
    nameTh: '',
    nameEn: '',
    id4Digits: '',
    phone: '',
    email: '',
    workplace: '',
    // แบบฟอร์มลงทะเบียนเริ่มที่รอบล่าสุดเสมอ (แอดมินเปลี่ยนเองได้)
    meetingId: latestMeetingOf(meetings)?.id || '',
    memberType: ADMIN_REG_MEMBER_TYPES[0],
    position: '',
    positionOther: '',
    selectedPrograms: [] as string[],
    attendanceType: 'onsite' as 'onsite' | 'online',
    // pay_later = ชำระภายหลัง ยังไม่แนบสลิป (บันทึกเป็นลงทะเบียนแล้ว รอชำระเงิน)
    paymentStatus: 'pending' as 'paid' | 'pending' | 'pay_later',
    isFree: false,
    // ลงเกินจำนวนที่นั่งของเวิร์กช็อป (รายการพิเศษที่แอดมินเพิ่มเอง)
    overrideSeatLimit: false,
    checkInNow: false,
  });

  // Slip upload state
  const [slipFile, setSlipFile] = useState<File | null>(null);
  const [slipPreview, setSlipPreview] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const slipInputRef = useRef<HTMLInputElement>(null);

  const adminRegMeeting = meetings.find((m) => m.id === adminRegData.meetingId) || latestMeetingOf(meetings);

  // รายการรอบโหลดเสร็จหลังเปิดหน้า หรือรอบที่เลือกไว้ถูกลบ: ตั้งเป็นรอบล่าสุด ให้ช่องเลือกตรงกับรอบที่ใช้คิดราคา
  const latestMeetingId = latestMeetingOf(meetings)?.id || '';
  useEffect(() => {
    setAdminRegData((prev) =>
      prev.meetingId && meetings.some((m) => m.id === prev.meetingId) ? prev : { ...prev, meetingId: latestMeetingId }
    );
  }, [meetings, latestMeetingId]);

  // ค้นหาสมาชิกจากเลขสมาชิกแล้วเติมข้อมูลอัตโนมัติ
  const [linkedMember, setLinkedMember] = useState<{ memberNo: string; nameTh: string; status: string; isActive: boolean } | null>(null);
  const [memberLookup, setMemberLookup] = useState<{ state: 'idle' | 'loading' | 'error'; message?: string }>({ state: 'idle' });
  // ลงทะเบียนรอบนี้ไว้แล้ว (จากบริษัทใดหรือช่องทางใดก็ได้): ลงเพิ่มได้เฉพาะกิจกรรมที่ยังไม่ได้ลง
  const [priorReg, setPriorReg] = useState<{ registeredIds: string[]; registeredVia: string | null } | null>(null);

  const checkAdminRegRegistration = async (meetingId: string, identity: { memberNo?: string; email?: string }) => {
    const query = identity.memberNo
      ? `memberNo=${encodeURIComponent(identity.memberNo)}`
      : identity.email
        ? `email=${encodeURIComponent(identity.email)}`
        : '';
    if (!meetingId || !query) return setPriorReg(null);
    try {
      const res = await fetch(`/api/meetings/${encodeURIComponent(meetingId)}/check-registration?${query}`);
      const data = await res.json().catch(() => null);
      if (!data?.isRegistered) return setPriorReg(null);
      const info = data.addOn || data.priorRegistration;
      const registeredIds: string[] = (info?.registeredActivityIds || []).map(String);
      setPriorReg({ registeredIds, registeredVia: data.registeredVia || null });
      setAdminRegData((prev) => ({
        ...prev,
        selectedPrograms: prev.selectedPrograms.filter((id) => !registeredIds.includes(id)),
      }));
    } catch {
      setPriorReg(null);
    }
  };

  // บุคคลทั่วไป (ไม่ได้ผูกเลขสมาชิก): ตรวจจากอีเมลว่าลงทะเบียนรอบนี้ไว้แล้วหรือยัง
  useEffect(() => {
    if (linkedMember) return;
    const mail = adminRegData.email.trim().toLowerCase();
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail);
    const timer = setTimeout(
      () => (valid ? checkAdminRegRegistration(adminRegData.meetingId, { email: mail }) : setPriorReg(null)),
      valid ? 600 : 0
    );
    return () => clearTimeout(timer);
  }, [adminRegData.email, adminRegData.meetingId, linkedMember]);

  const unlinkAdminRegMember = () => {
    setLinkedMember(null);
    setPriorReg(null);
    setMemberLookup({ state: 'idle' });
  };

  // ได้รับมาแค่ชื่อ: ค้นชื่อในข้อมูลสมาชิก เพื่อให้รู้ว่าเป็นสมาชิกหรือไม่แล้วผูกได้ทันที
  const [nameMatches, setNameMatches] = useState<
    Array<{ memberNo: string; nameTh: string; nameEn: string; email: string; workplace: string; status: string }>
  >([]);
  const [nameMatchLoading, setNameMatchLoading] = useState(false);
  const nameQuery = (adminRegData.nameTh.trim() || adminRegData.nameEn.trim()).replace(/\s+/g, ' ');
  useEffect(() => {
    if (linkedMember || !isAddModalOpen || nameQuery.replace(/[\s.]/g, '').length < 3) {
      setNameMatches([]);
      setNameMatchLoading(false);
      return;
    }
    let cancelled = false;
    setNameMatchLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/members/search?q=${encodeURIComponent(nameQuery)}`);
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        const rows: any[] = json?.success && Array.isArray(json.data) ? json.data : [];
        setNameMatches(
          rows.slice(0, 5).map((r) => ({
            memberNo: String(r.memberId || ''),
            nameTh: r.nameTh?.text || '',
            nameEn: r.nameEn?.text || '',
            email: r.email?.text || '',
            workplace: r.workplace?.text || '',
            status: r.membershipStatus?.text || '',
          }))
        );
      } catch {
        if (!cancelled) setNameMatches([]);
      } finally {
        if (!cancelled) setNameMatchLoading(false);
      }
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [nameQuery, linkedMember, isAddModalOpen]);

  const handleLookupAdminRegMember = async (memberNoOverride?: string) => {
    const raw = (memberNoOverride ?? adminRegData.memberNo).trim();
    if (!raw) return;
    setMemberLookup({ state: 'loading' });
    setPriorReg(null);
    try {
      const res = await fetch(`/api/members/verify/${encodeURIComponent(raw)}`);
      const result = await res.json().catch(() => null);
      const m = result?.success ? result.data : null;
      if (!m) {
        setLinkedMember(null);
        setMemberLookup({ state: 'error', message: `ไม่พบเลขสมาชิก ${raw} ในระบบ` });
        return;
      }
      const status = String(m.membership_status || '').trim();
      const isActive = status === '' || status.toLowerCase() === 'active';
      const memberNo = String(m.member_no || raw);
      const jobText = String(m.job_category || m.position || '').trim();
      const posOption = POSITION_CATEGORY_OPTIONS.find(
        (o) =>
          o.value === jobText ||
          o.value.slice(2).toLowerCase() === jobText.toLowerCase() ||
          o.labelTh === jobText
      );
      setAdminRegData((prev) => ({
        ...prev,
        memberNo,
        nameTh: m.full_name_th || prev.nameTh,
        nameEn: m.full_name_en || prev.nameEn,
        phone: String(m.mobile || prev.phone).replace(/\D/g, '').slice(0, 10),
        id4Digits: m.id_last4 || prev.id4Digits,
        email: m.email || prev.email,
        workplace: m.workplace || prev.workplace,
        // สมาชิกหมดอายุคิดราคาบุคคลทั่วไป
        memberType: !isActive
          ? 'บุคคลทั่วไป'
          : String(m.membership_type || '').toLowerCase() === 'lifelong'
            ? 'สมาชิกตลอดชีพ'
            : 'สมาชิกสามัญ',
        position: posOption ? posOption.value : jobText ? '0 อื่นๆ' : prev.position,
        positionOther: posOption ? '' : jobText || prev.positionOther,
      }));
      setLinkedMember({ memberNo, nameTh: m.full_name_th || '', status, isActive });
      setMemberLookup({ state: 'idle' });
      checkAdminRegRegistration(adminRegData.meetingId, { memberNo });
    } catch {
      setMemberLookup({ state: 'error', message: 'ค้นหาสมาชิกไม่สำเร็จ กรุณาลองใหม่' });
    }
  };

  // อยู่ในรายชื่อ Fellow (เมนู Fellow) หรือไม่: ติ๊กราคา Fellow ให้อัตโนมัติ
  const [fellowListed, setFellowListed] = useState<boolean | null>(null);
  const fellowMemberNo = linkedMember?.memberNo || '';
  const fellowEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminRegData.email.trim()) ? adminRegData.email.trim().toLowerCase() : '';
  useEffect(() => {
    if (!isAddModalOpen || (!fellowMemberNo && !fellowEmail)) {
      setFellowListed(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/fellows/check?memberNo=${encodeURIComponent(fellowMemberNo)}&email=${encodeURIComponent(fellowEmail)}`);
        const json = await res.json().catch(() => null);
        if (cancelled || !json?.success) return;
        setFellowListed(Boolean(json.isFellow));
        setAdminRegData((prev) => ({ ...prev, isFellow: Boolean(json.isFellow) }));
      } catch {
        if (!cancelled) setFellowListed(null);
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isAddModalOpen, fellowMemberNo, fellowEmail]);

  // กรอกเลขสมาชิกแล้วค้นหาอัตโนมัติ เหมือนฟอร์มลงทะเบียนหน้าแรก
  useEffect(() => {
    const raw = adminRegData.memberNo.trim();
    if (!isAddModalOpen || !raw || linkedMember) return;
    const timer = setTimeout(() => handleLookupAdminRegMember(raw), 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adminRegData.memberNo, isAddModalOpen, linkedMember]);
  const adminRegActivities = useMemo<any[]>(
    () => (Array.isArray(adminRegMeeting?.activities) ? adminRegMeeting.activities.filter((a: any) => a && a.id) : []),
    [adminRegMeeting]
  );
  const adminRegIsMember = adminRegData.memberType !== 'บุคคลทั่วไป';
  const adminRegMainAct = adminRegActivities.find(isMainProgram);
  const adminRegSelectedActs = adminRegActivities.filter((a) => adminRegData.selectedPrograms.includes(String(a.id)));
  // ออนไลน์สงวนสิทธิ์เฉพาะสมาชิกสถานะปกติ (ต้องผูกเลขสมาชิกก่อน) และต้องมีหลักสูตรที่เปิดออนไลน์
  const adminRegCanOnline = Boolean(linkedMember?.isActive);
  const adminRegAttendanceType = resolveAttendanceType(adminRegData.attendanceType, adminRegSelectedActs, adminRegCanOnline);
  // รูปแบบและราคาใช้กฎกลางชุดเดียวกับหน้าลงทะเบียน (lib/registrationRules.ts)
  const getAdminRegPrice = (act: any) =>
    programPrice(act, adminRegMeeting, adminRegIsMember, effectiveProgramFormat(act, adminRegAttendanceType), {
      fellow: adminRegData.isFellow,
    });
  // ราคา Fellow ของหลักสูตรที่เลือก จากตารางราคาที่ตั้งตอนสร้างการประชุม (แถว Fellow ว่าง = ใช้ราคาปกติ)
  // ช่อง Fellow ที่เว้นว่าง = ไม่มีราคา Fellow ของกรณีนั้น จึงแสดงเฉพาะหลักสูตรที่ราคา Fellow ต่างจากราคาปกติ
  const adminRegFellowPrices = adminRegSelectedActs
    .filter((a) => hasFellowPrice(a, adminRegMeeting))
    .map((a) => {
      const format = effectiveProgramFormat(a, adminRegAttendanceType);
      return {
        name: String(a.name || a.id),
        price: programPrice(a, adminRegMeeting, adminRegIsMember, format, { fellow: true }),
        normal: programPrice(a, adminRegMeeting, adminRegIsMember, format),
      };
    })
    .filter((f) => f.price !== f.normal);
  const adminRegFullTotal = adminRegSelectedActs.reduce((sum, a) => sum + getAdminRegPrice(a), 0);
  const adminRegTotal = adminRegData.isFree ? 0 : adminRegFullTotal;
  // ที่นั่งคงเหลือของหลักสูตรที่จำกัดจำนวน (null = ไม่จำกัด)
  const adminRegRemainingSeats = (act: { maxSeats?: unknown; remainingSeats?: unknown }): number | null =>
    Number(act?.maxSeats) > 0 && typeof act?.remainingSeats === 'number' ? Math.max(0, act.remainingSeats) : null;
  const adminRegHasLimitedSelection = adminRegSelectedActs.some((a) => Number(a?.maxSeats) > 0);
  const adminRegFullSelected = adminRegSelectedActs.filter((a) => adminRegRemainingSeats(a) === 0);

  // เปลี่ยนรอบการประชุม: เลือกหลักสูตรหลักของรอบนั้นไว้ให้ก่อน
  const adminRegMainId = adminRegMainAct?.id;
  useEffect(() => {
    setAdminRegData((prev) => ({ ...prev, selectedPrograms: adminRegMainId ? [String(adminRegMainId)] : [] }));
  }, [adminRegMeeting?.id, adminRegMainId]);

  const toggleAdminRegProgram = (id: string) => {
    setAdminRegData((prev) => ({
      ...prev,
      selectedPrograms: prev.selectedPrograms.includes(id)
        ? prev.selectedPrograms.filter((p) => p !== id)
        : [...prev.selectedPrograms, id],
    }));
  };

  const handleSlipFileChange = (file: File | null) => {
    if (!file) {
      setSlipFile(null);
      setSlipPreview(null);
      return;
    }
    const isImage = file.type.startsWith('image/');
    const isPdf = file.type === 'application/pdf';
    if (!isImage && !isPdf) {
      alert('รองรับเฉพาะไฟล์รูปภาพ (JPG, PNG, WEBP) หรือ PDF เท่านั้น');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      alert('ไฟล์ต้องมีขนาดไม่เกิน 10 MB');
      return;
    }
    setSlipFile(file);
    if (isImage) {
      const reader = new FileReader();
      reader.onload = (ev) => setSlipPreview(ev.target?.result as string);
      reader.readAsDataURL(file);
    } else {
      setSlipPreview(null);
    }
  };

  const handleCreateAdminReg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (memberLookup.state === 'loading') {
      alert('กำลังตรวจสอบเลขสมาชิก กรุณารอสักครู่');
      return;
    }
    // ไม่บังคับกรอก: เลขสมาชิกที่ไม่พบในระบบให้แอดมินยืนยันว่าบันทึกเป็นบุคคลทั่วไป
    if (
      adminRegData.memberNo.trim() &&
      !linkedMember &&
      !confirm(`ไม่พบเลขสมาชิก ${adminRegData.memberNo.trim()} ในระบบ

บันทึกเป็นบุคคลทั่วไปหรือไม่`)
    ) {
      return;
    }
    if (priorReg) {
      const who = linkedMember ? `สมาชิกเลขที่ ${linkedMember.memberNo}` : `อีเมล ${adminRegData.email.trim()}`;
      const adding = adminRegSelectedActs.filter((a) => !priorReg.registeredIds.includes(String(a.id)));
      if (adding.length === 0) {
        alert(`${who} ลงทะเบียนการประชุมรอบนี้แล้ว กรุณาเลือกกิจกรรมที่ต้องการลงเพิ่ม`);
        return;
      }
      const proceed = confirm(
        `${who} ลงทะเบียนการประชุมรอบนี้ไว้แล้ว${priorReg.registeredVia ? `: ${priorReg.registeredVia}` : ''}\n\nระบบจะบันทึกเพิ่มเฉพาะ: ${adding.map((a) => a.name || a.id).join(', ')}\n\nต้องการดำเนินการต่อหรือไม่`
      );
      if (!proceed) return;
    }
    // แอดมินไม่บังคับกรอกข้อมูล ตรวจเฉพาะรูปแบบอีเมลเมื่อกรอกมา
    const emailTrimmed = adminRegData.email.trim();
    if (emailTrimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      alert('รูปแบบอีเมลไม่ถูกต้อง');
      return;
    }
    if (emailTrimmed && !linkedMember && !isPersonalEmail(emailTrimmed)) {
      alert(personalEmailRequiredMessage('th'));
      return;
    }
    // ติ๊ก Fellow ให้คนที่ไม่อยู่ในรายชื่อ: ถามว่าจะเพิ่มเข้ารายชื่อด้วยไหม (ครั้งหน้าระบบจะคิดราคา Fellow ให้เอง)
    if (adminRegData.isFellow && fellowListed !== true && (linkedMember || emailTrimmed)) {
      const who = adminRegData.nameTh.trim() || adminRegData.nameEn.trim() || emailTrimmed;
      if (confirm(`${who} ยังไม่อยู่ในรายชื่อ Fellow

เพิ่มเข้ารายชื่อด้วยหรือไม่ (ตรวจสอบแล้วว่าเป็น Fellow)`)) {
        const res = await fetch('/api/admin/fellows', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            memberNo: linkedMember?.memberNo || '',
            fullNameTh: adminRegData.nameTh.trim(),
            fullNameEn: adminRegData.nameEn.trim(),
            email: emailTrimmed,
            note: 'เพิ่มจากการลงทะเบียนผู้เข้าร่วมโดยแอดมิน',
          }),
        }).catch(() => null);
        const json = await res?.json().catch(() => null);
        if (!json?.success && res?.status !== 409) alert(`เพิ่มเข้ารายชื่อ Fellow ไม่สำเร็จ: ${json?.error || 'เกิดข้อผิดพลาด'} การลงทะเบียนครั้งนี้ยังใช้ราคา Fellow`);
        else setFellowListed(true);
      }
    }
    const isOtherPosition = adminRegData.position === '0 อื่นๆ';

    setIsSubmitting(true);

    const isPayLater = !adminRegData.isFree && adminRegData.paymentStatus === 'pay_later';

    // Upload slip file if provided (ลงทะเบียนฟรีและชำระภายหลังไม่ต้องมีสลิป)
    let uploadedSlipUrl = '';
    if (slipFile && !adminRegData.isFree && !isPayLater) {
      try {
        setIsUploading(true);
        const result = await uploadImageToStorage(slipFile, 'slips');
        uploadedSlipUrl = result.url;
      } catch (err: any) {
        alert(`อัพโหลดสลิปไม่สำเร็จ: ${err?.message || 'เกิดข้อผิดพลาด'}`);
        setIsUploading(false);
        setIsSubmitting(false);
        return;
      } finally {
        setIsUploading(false);
      }
    }

    const meeting = adminRegMeeting;
    const programs = adminRegSelectedActs.map((a) => ({
      id: String(a.id),
      name: String(a.name || a.id),
      format: effectiveProgramFormat(a, adminRegAttendanceType),
    }));
    const position = isOtherPosition
      ? adminRegData.positionOther.trim()
      : POSITION_CATEGORY_OPTIONS.find((o) => o.value === adminRegData.position)?.labelTh || adminRegData.position;
    const newAttendee: AttendeeItem = {
      id: `ATT-${Date.now()}`,
      code: linkedMember?.memberNo || Math.floor(100100 + Math.random() * 9000).toString(),
      memberNo: linkedMember?.memberNo,
      isFellow: adminRegData.isFellow,
      nameTh: adminRegData.nameTh.trim(),
      nameEn: adminRegData.nameEn.trim(),
      id4Digits: adminRegData.id4Digits || adminRegData.phone.slice(-4),
      email: emailTrimmed,
      phone: adminRegData.phone,
      workplace: adminRegData.workplace.trim(),
      memberType: adminRegData.memberType,
      ticketType: programs.map((p) => p.name).join(', ') || adminRegData.memberType,
      position,
      programs,
      attendanceType: adminRegAttendanceType,
      amount: adminRegTotal,
      ticketCode: `TSRM-2026-${Math.floor(1000 + Math.random() * 9000)}`,
      meetingId: meeting?.id || '',
      meetingTitle: meeting?.titleTh || 'การประชุมวิชาการประจำปี TSRM Congress 2026',
      registeredDate: new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }),
      // ลงทะเบียนฟรีถือว่าชำระแล้ว / ชำระภายหลังอนุมัติสิทธิ์แล้ว (ลงทะเบียนแล้ว รอชำระเงิน)
      paymentStatus: adminRegData.isFree || isPayLater ? 'paid' : adminRegData.paymentStatus === 'paid' ? 'paid' : 'pending',
      isFree: adminRegData.isFree,
      isPayLater,
      overrideSeatLimit: adminRegData.overrideSeatLimit && adminRegHasLimitedSelection,
      checkInStatus: adminRegData.checkInNow ? 'checked_in' : 'not_checked_in',
      checkInTime: adminRegData.checkInNow ? new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }) + ' น.' : undefined,
      slipUrl: uploadedSlipUrl || undefined,
    };

    onAddAttendee?.(newAttendee);
    setIsAddModalOpen(false);
    unlinkAdminRegMember();
    setSlipFile(null);
    setSlipPreview(null);
    setIsSubmitting(false);
    setAdminRegData((prev) => ({
      ...prev,
      memberNo: '',
      isFellow: false,
      nameTh: '',
      nameEn: '',
      id4Digits: '',
      phone: '',
      email: '',
      workplace: '',
      memberType: ADMIN_REG_MEMBER_TYPES[0],
      position: '',
      positionOther: '',
      selectedPrograms: adminRegMainId ? [String(adminRegMainId)] : [],
      attendanceType: 'onsite',
      paymentStatus: 'pending',
      isFree: false,
      overrideSeatLimit: false,
      checkInNow: false,
    }));
  };

  const handleSaveStatusChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStatusAttendee || !onUpdatePaymentStatus) return;
    setIsSavingStatus(true);
    try {
      await onUpdatePaymentStatus(editingStatusAttendee.id, editStatusValue, editRejectionReason);
      setEditingStatusAttendee(null);
    } finally {
      setIsSavingStatus(false);
    }
  };

  // Filter attendees by selected round first
  const roundAttendees = useMemo(() => {
    if (activeMeetingId === 'all') return attendees;
    return attendees.filter(
      (a) =>
        a.meetingId === activeMeetingId ||
        (currentMeeting && a.meetingTitle === currentMeeting.titleTh)
    );
  }, [attendees, activeMeetingId, currentMeeting]);

  // Programs (activities) of the selected round
  const meetingPrograms = useMemo<Array<{ id: string; name: string; type?: string; format?: string; maxSeats?: number }>>(() => {
    if (!currentMeeting || !Array.isArray(currentMeeting.activities)) return [];
    return currentMeeting.activities
      .filter((act: any) => act && act.id)
      .map((act: any) => ({
        id: String(act.id),
        name: String(act.name || act.id),
        type: act.type,
        format: act.format,
        maxSeats: Number(act.maxSeats) || 0,
      }));
  }, [currentMeeting]);

  useEffect(() => {
    setFilterProgram('all');
    setFilterDay('auto');
  }, [activeMeetingId]);

  const getAttendeeProgramNames = (a: AttendeeItem): string[] => {
    if (meetingPrograms.length > 0) {
      return meetingPrograms.filter((prog) => attendeeHasProgram(a, prog)).map((prog) => prog.name);
    }
    return (a.programs || []).map((p) => p.name || p.id).filter(Boolean);
  };

  const selectedProgram = meetingPrograms.find((p) => p.id === filterProgram);

  // ─── ลำดับรายชื่อ: ชุดเดียวกับไฟล์ส่งออกและหน้าสแกน (ล็อกเลขเมื่อส่งออก คนที่ยังไม่ส่งออกต่อท้ายตามชื่อ A-Z) ───
  const [printBatches, setPrintBatches] = useState<PrintBatchMap>({});
  useEffect(() => {
    let active = true;
    fetchPrintBatches()
      .then((b) => active && setPrintBatches(b))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const listPlaces = useMemo(
    () => (currentMeeting ? buildListPlaces(roundAttendees, meetingPrograms, printBatches[currentMeeting.id] || []) : new Map()),
    [currentMeeting, roundAttendees, meetingPrograms, printBatches]
  );
  const listPlaceOf = (a: AttendeeItem, prog: { id: string }) => listPlaces.get(`${a.id}|${prog.id}`);
  // เรียงตามรายการของโปรแกรมที่เลือก (ไม่เลือก = การประชุมหลัก): ออนไซต์ก่อนออนไลน์ สมาชิกก่อนบุคคลทั่วไป แล้วตามลำดับ
  const orderProgram = selectedProgram || meetingPrograms.find(isMainProgram) || meetingPrograms[0];
  const listRank = (key: string) => {
    const parts = parseListKey(key);
    return (parts.format === 'online' ? 2 : 0) + (parts.member === 'non_member' ? 1 : 0);
  };
  const compareListOrder = (x: AttendeeItem, y: AttendeeItem) => {
    const px = orderProgram && listPlaceOf(x, orderProgram);
    const py = orderProgram && listPlaceOf(y, orderProgram);
    if (!px || !py) return Number(!px) - Number(!py) || compareListNames(x, y);
    return listRank(px.key) - listRank(py.key) || px.key.localeCompare(py.key) || px.no - py.no || compareListNames(x, y);
  };

  // ลำดับบัญชีรายชื่อขึ้นกับโปรแกรมที่เลือกและเลขที่ล็อกไว้ (listPlaces) สร้างตัวเลือกใหม่เมื่อสองค่านี้เปลี่ยน
  const attendeeSorts = useMemo<SortOption<AttendeeItem>[]>(
    () => [
      sortCustom<AttendeeItem>('list', 'ตามบัญชีรายชื่อ', compareListOrder),
      sortCustom<AttendeeItem>('name-en', 'ชื่อ A–Z', compareListNames),
      sortNameAsc<AttendeeItem>((a) => attendeeNameTh(a)),
      sortCustom<AttendeeItem>('code', 'เลขสมาชิก', (x, y) => compareValues(x.memberNo || x.code, y.memberNo || y.code)),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orderProgram, listPlaces]
  );
  const { sort: sortAttendees, sortProps } = useListSort('verify-attendees', attendeeSorts);

  const getAttendanceType = (a: AttendeeItem) => a.attendanceType || 'onsite';
  // รูปแบบการเข้าร่วมของผู้ลงทะเบียนเป็นค่าของการประชุมหลัก — โปรแกรมที่เปิดรูปแบบเดียวใช้รูปแบบของโปรแกรมนั้น
  const getProgramAttendanceType = (a: AttendeeItem, prog: { id: string; type?: string; format?: string }) =>
    programFormatOf(prog, getAttendanceType(a));
  // เมื่อกรองตามโปรแกรม ให้แสดงรูปแบบของโปรแกรมนั้น
  const getViewAttendanceType = (a: AttendeeItem, prog: ExportProgram | undefined = selectedProgram) =>
    prog ? getProgramAttendanceType(a, prog) : getAttendanceType(a);
  // โปรแกรมที่ลงทะเบียนพร้อมรูปแบบของแต่ละโปรแกรม (Main ออนไลน์ + WS ออนไซต์ได้)
  const getAttendeeProgramFormats = (a: AttendeeItem) =>
    meetingPrograms
      .filter((prog) => attendeeHasProgram(a, prog))
      .map((prog) => ({ name: prog.name, format: getProgramAttendanceType(a, prog), checkins: programCheckinsOf(a, prog) }));
  // บัตรที่เช็คอินแล้วของโปรแกรมนี้ (โปรแกรมหลายวันมีได้หลายใบ) — แยกให้รู้ว่าคนที่ลงหลายรายการเช็คอินรายการไหนแล้ว
  const programCheckinsOf = (a: AttendeeItem, prog: { id?: string; name: string }) =>
    (a.programCheckins || []).filter((c) => (prog.id ? c.programId === prog.id : !!c.programName && c.programName === prog.name));
  const checkinText = (list: Array<{ date: string; time: string }>) =>
    list.map((c) => [c.date, c.time].filter(Boolean).join(' ')).join(', ');
  // เช็คอินแล้วแต่ไม่มีบัตรที่สแกน = เช็คอินแบบเด็ดขาด ซึ่งบันทึกเฉพาะเวลา ไม่ระบุรายการ
  const isUnlinkedCheckin = (a: AttendeeItem) => a.checkInStatus === 'checked_in' && !(a.programCheckins || []).length;
  const FORMAT_TEXT = { onsite: 'ออนไซต์', online: 'ออนไลน์' } as const;
  const getPaymentGroup = paymentGroupOf;
  // วันที่ของการเช็คอินที่ผ่านมา เช่น "20 ต.ค. 69" (เช็คอินแบบเด็ดขาดไม่มีบัตร จึงใช้เวลาเข้างานแทน)
  const earlierCheckinLabel = (a: AttendeeItem) => {
    const dates = [...new Set((a.programCheckins || []).map((c) => c.date).filter(Boolean))];
    return dates.length > 0 ? dates.join(', ') : a.checkInTime || '';
  };

  // ─── เช็คอินแยกรายวัน: บางคนมาวันแรกแต่ไม่มาวันที่สอง จึงดู Main วันที่ 21 กับ 22 แยกกัน ───
  const todayDateKey = formatBangkokDate();
  const eventDays = useMemo(
    () => (currentMeeting ? [...new Set(roundAttendees.flatMap((a) => (a.passDays || []).map((p) => p.date)))].sort() : []),
    [roundAttendees, currentMeeting]
  );
  const activeDay =
    filterDay === 'auto' ? (eventDays.includes(todayDateKey) ? todayDateKey : 'all') : eventDays.includes(filterDay) ? filterDay : 'all';
  const dayLabel = (day: string) => formatThaiDate(day, true).replace(/\s*\d{4}$/, '');
  const dayCheckinsOf = (a: AttendeeItem, day: string, prog?: { id: string }) =>
    (a.programCheckins || []).filter((c) => c.dateKey === day && (!prog || c.programId === prog.id));
  // เช็คอินแบบเด็ดขาดไม่มีบัตร นับเป็นของวันที่ตามเวลาเข้างาน (ไม่ระบุโปรแกรม จึงนับให้ทุกโปรแกรม)
  const checkedInOnDay = (a: AttendeeItem, day: string, prog?: { id: string }) =>
    dayCheckinsOf(a, day, prog).length > 0 || (isUnlinkedCheckin(a) && a.checkInDateKey === day);
  const hasPassOnDay = (a: AttendeeItem, day: string, prog?: { id: string }) =>
    (a.passDays || []).some((p) => p.date === day && (!prog || p.programId === prog.id));
  // ผู้ที่ต้องมาในวันนั้น = มีบัตรของวันนั้น (หรือเช็คอินไว้แล้ว)
  const expectedOnDay = (a: AttendeeItem, day: string, prog?: { id: string }) => hasPassOnDay(a, day, prog) || checkedInOnDay(a, day, prog);
  /**
   * สถานะเช็คอินตามวันที่เลือก (รายวัน = เฉพาะวันนั้น, ทุกวัน = วันใดวันหนึ่ง) และโปรแกรมที่ระบุ
   * no_pass = ไม่มีบัตรเข้างาน (ออนไลน์ / ยังไม่อนุมัติ / ลงวันอื่น) จึงไม่นับเป็น "ยังไม่เช็คอิน"
   */
  type CheckInState = 'checked_in' | 'not_checked_in' | 'no_pass';
  // บัตรที่เช็คอินแล้ว / วันที่ของบัตร ตามวันที่และโปรแกรมที่เลือก (ใช้แสดงในคอลัมน์สถานะ)
  const viewCheckinsOf = (a: AttendeeItem, prog?: { id: string }) =>
    (a.programCheckins || []).filter((c) => (activeDay === 'all' || c.dateKey === activeDay) && (!prog || c.programId === prog.id));
  const viewPassDatesOf = (a: AttendeeItem, prog?: { id: string }) => [
    ...new Set(
      (a.passDays || []).filter((d) => (activeDay === 'all' || d.date === activeDay) && (!prog || d.programId === prog.id)).map((d) => d.date)
    ),
  ];
  const checkInStateOf = (a: AttendeeItem, prog?: { id: string }): CheckInState => {
    if (activeDay !== 'all') {
      if (checkedInOnDay(a, activeDay, prog)) return 'checked_in';
      return hasPassOnDay(a, activeDay, prog) ? 'not_checked_in' : 'no_pass';
    }
    const checkedIn = prog ? attendeeCheckedInProgram(a, prog) || isUnlinkedCheckin(a) : a.checkInStatus === 'checked_in';
    if (checkedIn) return 'checked_in';
    return (a.passDays || []).some((p) => !prog || p.programId === prog.id) ? 'not_checked_in' : 'no_pass';
  };
  // ลงออนไลน์และไม่มีบัตรออนไซต์ของวันนี้ = ไม่ต้องเช็คอินที่หน้างาน (ปุ่มเช็คอินใช้กับบัตรของวันนี้)
  // คนที่ลงหลายรายการแบบออนไซต์: แยกปุ่มเช็คอินรายรายการ รายการที่เช็คอินแล้วของวันนี้เป็นสีเทา
  // (ปุ่มเช็คอิน/ยกเลิกใช้กับบัตรของวันนี้เสมอ จึงไม่ดูตามวันที่เลือกดูอยู่)
  const programDoneToday = (a: AttendeeItem, prog: { id: string }) => dayCheckinsOf(a, todayDateKey, prog).length > 0;
  // เช็คอินรายการนี้วันก่อนแล้ว และวันนี้ไม่มีบัตรของรายการนี้ให้เช็คอินอีก (Main หลายวันยังเช็คอินวันถัดไปได้)
  const programDoneEarlier = (a: AttendeeItem, prog: { id: string; name: string }) =>
    (programCheckinsOf(a, prog).length > 0 || isUnlinkedCheckin(a)) && !hasPassOnDay(a, todayDateKey, prog);
  // ปุ่มเช็คอินรายรายการของทุกคน (ระบบกลางเดียวกันทุกแถว) — ไม่มีข้อมูลรายการ = ปุ่มเดียวเช็คอินทุกรายการของวันนี้
  const checkInItemsOf = (a: AttendeeItem): ProgramCheckInItem[] => {
    const progs = meetingPrograms.filter((p) => attendeeHasProgram(a, p));
    if (progs.length === 0) {
      return [
        {
          label: 'ทุกรายการ',
          fullName: 'ทุกรายการ',
          state: isOnlineNoPassToday(a)
            ? 'online'
            : isCheckedInToday(a)
              ? 'done'
              : a.checkInStatus === 'checked_in' && !hasPassOnDay(a, todayDateKey)
                ? 'done_earlier'
                : 'todo',
          checkedInText: earlierCheckinLabel(a),
        },
      ];
    }
    return progs.map((p) => ({
      programId: p.id,
      label: p.name,
      fullName: p.name,
      state:
        getProgramAttendanceType(a, p) === 'online'
          ? 'online'
          : programDoneToday(a, p)
            ? 'done'
            : programDoneEarlier(a, p)
              ? 'done_earlier'
              : 'todo',
      checkedInText: checkinText(programCheckinsOf(a, p)) || a.checkInTime,
    }));
  };
  const isOnlineNoPassToday = (a: AttendeeItem) =>
    getAttendanceType(a) === 'online' && !hasPassOnDay(a, todayDateKey) && !isCheckedInToday(a);

  const matchesSearch = (a: AttendeeItem) => matchesAttendeeSearch(a, search);

  // สลิปที่รอตรวจสอบของรอบนี้ (ผู้ลงทะเบียนระหว่างงาน): บางรายการจะเข้ารายชื่อหลังอนุมัติ จึงแจ้งไว้ไม่ให้เสียเวลาหา
  const roundPendingSlips = pendingSlips.filter((sl) => activeMeetingId === 'all' || sl.meetingId === activeMeetingId);
  const pendingSearchMatches = (() => {
    const q = search.trim().toLowerCase().replace(/\s+/g, '');
    if (!q) return [];
    return roundPendingSlips.filter((sl) =>
      [sl.nameTh, sl.nameEn, sl.email, sl.phone, sl.refNo, sl.memberCode]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().replace(/\s+/g, '').includes(q))
    );
  })();

  // ตัวกรองทุกตัว ยกเว้นตัวที่ระบุใน skip — ใช้นับจำนวนของแต่ละตัวเลือกตามตัวกรองอื่นที่เลือกอยู่
  type FilterKey = 'search' | 'checkIn' | 'program' | 'attendanceType' | 'payment';
  const matchesFilters = (a: AttendeeItem, skip?: FilterKey | FilterKey[]) => {
    const skips = Array.isArray(skip) ? skip : skip ? [skip] : [];
    const use = (key: FilterKey) => !skips.includes(key);
    if (use('program') && selectedProgram && !attendeeHasProgram(a, selectedProgram)) return false;
    if (use('checkIn') && filterCheckIn !== 'all' && checkInStateOf(a, selectedProgram) !== filterCheckIn) return false;
    if (use('attendanceType') && filterAttendanceType !== 'all' && getViewAttendanceType(a) !== filterAttendanceType) return false;
    if (use('payment') && filterPayment !== 'all' && getPaymentGroup(a) !== filterPayment) return false;
    if (use('search') && !matchesSearch(a)) return false;
    return true;
  };

  // ค้นหาแล้วไม่พบเพราะตัวกรอง/รอบการประชุมที่เลือกอยู่ซ่อนไว้ (ค้นในหน้าประวัติเจอแต่หน้านี้ไม่เจอ)
  const hiddenSearchMatches = search.trim() ? attendees.filter((a) => matchesSearch(a)).length : 0;
  const clearFiltersKeepSearch = () => {
    setSelectedMeetingId('all');
    setFilterDay('all');
    setFilterProgram('all');
    setFilterCheckIn('all');
    setFilterAttendanceType('all');
    setFilterPayment('all');
  };

  const filteredAttendees = useMemo(
    () => sortAttendees(roundAttendees.filter((a) => matchesFilters(a))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roundAttendees, activeDay, selectedProgram, filterCheckIn, filterAttendanceType, filterPayment, search, listPlaces, sortAttendees]
  );

  // จำนวนของแต่ละตัวเลือกในตัวกรอง (นับตามตัวกรองอื่นที่เลือกอยู่)
  const facetCounts = useMemo(() => {
    const byCheckIn = roundAttendees.filter((a) => matchesFilters(a, 'checkIn'));
    const byType = roundAttendees.filter((a) => matchesFilters(a, 'attendanceType'));
    const byPayment = roundAttendees.filter((a) => matchesFilters(a, 'payment'));
    const byProgram = roundAttendees.filter((a) => matchesFilters(a, 'program'));
    // การ์ดโปรแกรม: กรองรูปแบบตามรูปแบบของโปรแกรมนั้นเอง (Main ออนไลน์ไม่ทำให้ WS ออนไซต์ถูกนับเป็นออนไลน์)
    // ไม่ใช้ตัวกรองเช็คอิน เพราะการ์ดแสดงยอดเช็คอินของโปรแกรมเอง
    const byProgramAnyFormat = roundAttendees.filter((a) => matchesFilters(a, ['program', 'attendanceType', 'checkIn']));
    const checkInStates = byCheckIn.map((a) => checkInStateOf(a, selectedProgram));
    return {
      checkIn: {
        all: byCheckIn.length,
        checked_in: checkInStates.filter((st) => st === 'checked_in').length,
        not_checked_in: checkInStates.filter((st) => st === 'not_checked_in').length,
        no_pass: checkInStates.filter((st) => st === 'no_pass').length,
      },
      attendanceType: {
        all: byType.length,
        online: byType.filter((a) => getViewAttendanceType(a) === 'online').length,
      },
      payment: {
        all: byPayment.length,
        paid: byPayment.filter((a) => getPaymentGroup(a) === 'paid').length,
        pending: byPayment.filter((a) => getPaymentGroup(a) === 'pending').length,
        rejected: byPayment.filter((a) => getPaymentGroup(a) === 'rejected').length,
      },
      programAll: byProgram.length,
      programs: meetingPrograms.map((prog) => {
        const list = byProgramAnyFormat.filter(
          (a) =>
            attendeeHasProgram(a, prog) &&
            (filterAttendanceType === 'all' || getProgramAttendanceType(a, prog) === filterAttendanceType)
        );
        const states = list.map((a) => checkInStateOf(a, prog));
        return {
          ...prog,
          total: list.length,
          onsite: list.filter((a) => getProgramAttendanceType(a, prog) === 'onsite').length,
          online: list.filter((a) => getProgramAttendanceType(a, prog) === 'online').length,
          checkedIn: states.filter((st) => st === 'checked_in').length,
          // ผู้มีบัตรของโปรแกรมนี้ (ของวันที่เลือก) = ฐานของยอดเช็คอิน
          passHolders: states.filter((st) => st !== 'no_pass').length,
          // รายวัน: ซ่อนโปรแกรมที่ไม่มีบัตรของวันนั้นเลย (เช่น เวิร์กช็อปวันอื่น)
          onDay: activeDay === 'all' || roundAttendees.some((a) => expectedOnDay(a, activeDay, prog)),
          paid: list.filter((a) => getPaymentGroup(a) === 'paid').length,
          pending: list.filter((a) => getPaymentGroup(a) === 'pending').length,
        };
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundAttendees, activeDay, meetingPrograms, selectedProgram, filterCheckIn, filterAttendanceType, filterPayment, search]);

  // Total pages and Paginated Slice (5 items per page default)
  const totalPages = Math.max(1, Math.ceil(filteredAttendees.length / pageSize));

  // Reset current page when filters change or if current page exceeds total pages
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedMeetingId, activeDay, filterCheckIn, filterAttendanceType, filterPayment, filterProgram, search, pageSize]);

  const paginatedAttendees = useMemo(() => {
    const validPage = Math.min(Math.max(1, currentPage), totalPages);
    const startIndex = (validPage - 1) * pageSize;
    return filteredAttendees.slice(startIndex, startIndex + pageSize);
  }, [filteredAttendees, currentPage, pageSize, totalPages]);

  // Statistics for the selected round
  // เช็คอินแล้ว / ยังไม่เช็คอิน / อัตรา นับจากผู้มีบัตรเข้างาน (ของวันที่เลือก) ไม่รวมออนไลน์และผู้ไม่มีบัตร
  const roundStates = roundAttendees.map((a) => checkInStateOf(a));
  const totalInRound = roundAttendees.length;
  const passHoldersInRound = roundStates.filter((st) => st !== 'no_pass').length;
  const checkedInInRound = roundStates.filter((st) => st === 'checked_in').length;
  const notCheckedInInRound = passHoldersInRound - checkedInInRound;
  const rateInRound = passHoldersInRound > 0 ? Math.round((checkedInInRound / passHoldersInRound) * 100) : 0;

  // ยังไม่ถึงวันงาน: ไม่แสดงอัตรา 0% หรือสีเตือน เพราะยังเช็คอินไม่ได้
  const notStarted = currentMeeting?.status === 'upcoming' && checkedInInRound === 0;

  // ตัวเลขแยกรายโปรแกรมในการ์ด (ที่นั่งจำกัดเป็นของแต่ละโปรแกรม ไม่ใช่ของทั้งรอบ)
  const programStats = useMemo(
    () =>
      meetingPrograms.map((prog) => {
        const states = roundAttendees.filter((a) => attendeeHasProgram(a, prog)).map((a) => checkInStateOf(a, prog));
        const list = states.filter((st) => st !== 'no_pass');
        const checkedIn = list.filter((st) => st === 'checked_in').length;
        return {
          id: prog.id,
          name: prog.name.replace(/\s+/g, ' ').trim(),
          total: list.length,
          checkedIn,
          notCheckedIn: list.length - checkedIn,
          rate: list.length > 0 ? Math.round((checkedIn / list.length) * 100) : 0,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roundAttendees, activeDay, meetingPrograms]
  );

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <AdminPageHeader
        tab="verify-attendees"
        title="ตรวจสอบผู้เข้าร่วมประชุม"
        description="ค้นหาข้อมูลสมาชิก ตรวจสอบการลงทะเบียน และบันทึกการเช็คอินแยกตามรอบการประชุม"
        actions={
          <HeaderButton variant="primary" icon={PlusCircle} onClick={() => setIsAddModalOpen(true)}>
            ลงทะเบียนผู้เข้าร่วม
          </HeaderButton>
        }
        viewTabs={{
          options: [{ id: 'online', label: 'ผู้ลงทะเบียนออนไลน์', icon: Laptop }],
          value: view === 'online' ? 'online' : null,
          onChange: (id) => setView(id === 'online' ? 'online' : 'all'),
        }}
      />

      {roundPendingSlips.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-amber-900">
                มีการลงทะเบียนรอตรวจสอบการชำระ {roundPendingSlips.length} รายการ
              </p>
              <p className="text-xs text-amber-800">
                ผู้ลงทะเบียนที่ยังไม่อนุมัติบางรายการจะยังไม่แสดงในหน้านี้ ตรวจสอบและอนุมัติก่อนจึงเช็คอินได้
              </p>
            </div>
          </div>
          {onOpenSlipReview && <Btn size="sm" variant="warning" onClick={onOpenSlipReview}>ไปตรวจสอบการชำระ</Btn>}
        </div>
      )}

      <ContextBar
        icon={Filter}
        label={
          <>
            <span>{currentMeeting ? currentMeeting.titleTh : 'รวมทุกรอบการประชุม'}</span>
            {currentMeeting && (
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                  currentMeeting.status === 'ongoing'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : currentMeeting.status === 'upcoming'
                      ? 'bg-amber-50 text-amber-700 border-amber-200'
                      : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {currentMeeting.status === 'ongoing' ? 'กำลังดำเนินการ' : currentMeeting.status === 'upcoming' ? 'รอเริ่มงาน' : 'เสร็จสิ้น'}
              </span>
            )}
          </>
        }
        description={
          currentMeeting ? (
            <span className="inline-flex items-center gap-3 flex-wrap">
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="w-3.5 h-3.5 text-brand-600" /> {currentMeeting.date} ({currentMeeting.time})
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-brand-600" /> {currentMeeting.location}
              </span>
            </span>
          ) : (
            `${meetings.length} รอบการประชุม`
          )
        }
      >
        <div className="relative">
              <select
                value={activeMeetingId}
                onChange={(e) => setSelectedMeetingId(e.target.value)}
                className="w-full appearance-none bg-slate-50 border border-slate-300 text-slate-900 text-xs sm:text-sm font-bold rounded-xl pl-10 pr-10 py-2.5 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-brand-600/20 focus:border-brand-600 transition cursor-pointer shadow-xs"
              >
                {meetings.map((m) => {
                  const isOngoing = m.status === 'ongoing';
                  const isUpcoming = m.status === 'upcoming';
                  const mAttendees = attendees.filter((a) => a.meetingId === m.id || a.meetingTitle === m.titleTh);
                  // รอบที่ยังไม่ได้โหลดรายชื่อ ใช้ยอดสรุปจากรายการประชุม
                  const mChecked = mAttendees.length
                    ? mAttendees.filter((a) => a.checkInStatus === 'checked_in').length
                    : m.attended;
                  return (
                    <option key={m.id} value={m.id}>
                      {isOngoing ? '🟢 [รอบปัจจุบัน] ' : isUpcoming ? '🟡 [เร็วๆ นี้] ' : '📅 '}
                      [{m.id}] {m.titleTh} ({m.date}) — เช็คอิน {mChecked}/{mAttendees.length || m.registered} คน
                    </option>
                  );
                })}
                <option value="all">🌐 รวมทุกรอบการประชุม</option>
              </select>
          <CalendarDays className="w-4 h-4 text-brand-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <ChevronDown className="w-4 h-4 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>
      </ContextBar>

      {view === 'online' ? (
        <OnlineAttendeesPanel
          key={activeMeetingId}
          meetingId={activeMeetingId}
          meetingName={currentMeeting?.titleTh || ''}
          attendees={roundAttendees}
          programs={meetingPrograms}
        />
      ) : (
      <>
      <StatGrid>
        <StatCard
          label="ผู้ลงทะเบียน"
          value={totalInRound.toLocaleString()}
          unit="คน"
          hint={`มีบัตรเข้างาน${activeDay !== 'all' ? `วันที่ ${dayLabel(activeDay)}` : ''} ${passHoldersInRound.toLocaleString()} คน`}
          icon={Users}
          tone="blue"
        />
        <StatCard
          label="เช็คอินแล้ว"
          value={checkedInInRound.toLocaleString()}
          unit="คน"
          hint={notStarted ? 'ยังไม่ถึงวันงาน' : activeDay !== 'all' ? `วันที่ ${dayLabel(activeDay)}` : undefined}
          icon={UserCheck}
          tone={notStarted ? 'slate' : 'green'}
          active={filterCheckIn === 'checked_in'}
          onClick={() => setFilterCheckIn(filterCheckIn === 'checked_in' ? 'all' : 'checked_in')}
        />
        <StatCard
          label={CHECKIN_STATUS_LABEL.not_checked_in}
          value={notCheckedInInRound.toLocaleString()}
          unit="คน"
          hint={notStarted ? 'เช็คอินได้ในวันงาน' : activeDay !== 'all' ? `วันที่ ${dayLabel(activeDay)}` : undefined}
          icon={Clock}
          tone={notStarted ? 'slate' : 'amber'}
          active={filterCheckIn === 'not_checked_in'}
          onClick={() => setFilterCheckIn(filterCheckIn === 'not_checked_in' ? 'all' : 'not_checked_in')}
        />
        <StatCard
          label="อัตราเช็คอิน"
          value={notStarted ? '-' : `${rateInRound}%`}
          hint={notStarted ? 'เริ่มนับเมื่อถึงวันงาน' : `${checkedInInRound.toLocaleString()} จากผู้มีบัตร ${passHoldersInRound.toLocaleString()} คน`}
          icon={TrendingUp}
          tone={notStarted ? 'slate' : 'violet'}
        >
          {!notStarted && (
            <>
              <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden mt-2.5">
                <div
                  className="h-full bg-gradient-to-r from-brand-600 to-blossom-300 rounded-full transition-all duration-500"
                  style={{ width: `${rateInRound}%` }}
                />
              </div>
              <ProgramBreakdown
                rows={programStats.map((p) => ({ id: p.id, name: p.name, value: `${p.checkedIn} จาก ${p.total} คน`, bar: p.rate }))}
              />
            </>
          )}
        </StatCard>
      </StatGrid>

      {/* ค้นหาเด่นกว่าหน้าอื่น เพราะใช้หาคนหน้าจุดเช็คอิน */}
      <Toolbar
        search={
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="ค้นหาชื่อ, เลขสมาชิก, อีเมล, เบอร์โทร, สังกัด, บริษัท, รหัสการลงทะเบียน..."
            className="[&>svg]:w-5 [&>svg]:h-5 [&>svg]:left-4 [&>svg]:text-brand-600 [&_input]:h-12 [&_input]:pl-12 [&_input]:text-[15px] [&_input]:font-medium [&_input]:bg-white [&_input]:border-2 [&_input]:border-brand-600/25 [&_input]:placeholder:text-slate-500 [&_input:hover]:border-brand-600/45 [&_input:focus]:border-brand-600"
          />
        }
        sort={<SortSelect {...sortProps} />}
        filters={
          <>
            {eventDays.length > 1 && (
              <Segmented
                value={activeDay}
                onChange={setFilterDay}
                options={[
                  { id: 'all', label: 'ทุกวัน', icon: CalendarDays },
                  ...eventDays.map((day) => ({
                    id: day,
                    label: `${dayLabel(day)}${day === todayDateKey ? ' · วันนี้' : ''}`,
                    count: roundAttendees.filter((a) => expectedOnDay(a, day, selectedProgram)).length,
                  })),
                ]}
              />
            )}
            <Segmented
              value={filterCheckIn}
              onChange={setFilterCheckIn}
              options={[
                { id: 'all', label: 'ทั้งหมด', count: facetCounts.checkIn.all },
                { id: 'checked_in', label: CHECKIN_STATUS_LABEL.checked_in, count: facetCounts.checkIn.checked_in },
                { id: 'not_checked_in', label: CHECKIN_STATUS_LABEL.not_checked_in, count: facetCounts.checkIn.not_checked_in },
                { id: 'no_pass', label: 'ออนไลน์/ไม่มีบัตร', count: facetCounts.checkIn.no_pass },
              ]}
            />
            {meetingPrograms.length > 0 && (
              <FilterSelect
                label="โปรแกรม"
                value={filterProgram}
                onChange={setFilterProgram}
                options={[
                  { value: 'all', label: `ทุกโปรแกรม · ${facetCounts.programAll} คน` },
                  ...facetCounts.programs.map((prog) => ({
                    value: prog.id,
                    label: `${prog.name} · ${prog.total} คน`,
                  })),
                ]}
              />
            )}
            <FilterSelect
              label="รูปแบบการเข้าร่วม"
              value={filterAttendanceType}
              onChange={(v) => setFilterAttendanceType(v as typeof filterAttendanceType)}
              options={[
                { value: 'all', label: `ทุกรูปแบบ · ${facetCounts.attendanceType.all} คน` },
                { value: 'onsite', label: `ออนไซต์ · ${facetCounts.attendanceType.all - facetCounts.attendanceType.online} คน` },
                { value: 'online', label: `ออนไลน์ · ${facetCounts.attendanceType.online} คน` },
              ]}
            />
            <FilterSelect
              label="สถานะการลงทะเบียน"
              value={filterPayment}
              onChange={(v) => setFilterPayment(v as typeof filterPayment)}
              options={[
                { value: 'all', label: `ทุกสถานะการลงทะเบียน · ${facetCounts.payment.all} คน` },
                { value: 'paid', label: `${paymentGroupLabel('paid')} · ${facetCounts.payment.paid} คน` },
                { value: 'pending', label: `${paymentGroupLabel('pending')} · ${facetCounts.payment.pending} คน` },
                { value: 'rejected', label: `${paymentGroupLabel('rejected')} · ${facetCounts.payment.rejected} คน` },
              ]}
            />
          </>
        }
      />

      {/* ─── Breakdown by program / attendance type ──────────────────────── */}
      {facetCounts.programs.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white shadow-xs p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="text-sm font-bold text-slate-800">สรุปผู้ลงทะเบียนแยกตามโปรแกรม</h3>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
              {([
                { id: 'onsite', label: 'ออนไซต์', count: facetCounts.attendanceType.all - facetCounts.attendanceType.online, cls: 'bg-blue-50 text-brand-600 border-blue-200' },
                { id: 'online', label: 'ออนไลน์', count: facetCounts.attendanceType.online, cls: 'bg-violet-50 text-violet-700 border-violet-200' },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilterAttendanceType(filterAttendanceType === t.id ? 'all' : t.id)}
                  className={`px-2.5 py-1 rounded-full border transition cursor-pointer ${t.cls} ${
                    filterAttendanceType === t.id ? 'ring-2 ring-offset-1 ring-brand-600/40' : 'hover:shadow-sm'
                  }`}
                >
                  {t.label} {t.count} คน
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {facetCounts.programs.filter((prog) => prog.onDay).map((prog) => {
              const active = filterProgram === prog.id;
              const paidPct = prog.total > 0 ? Math.round((prog.paid / prog.total) * 100) : 0;
              return (
                <button
                  key={prog.id}
                  type="button"
                  onClick={() => setFilterProgram(active ? 'all' : prog.id)}
                  className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                    active ? 'border-brand-600 bg-blue-50/60 ring-2 ring-brand-600/15' : 'border-slate-200 hover:border-slate-300 hover:shadow-sm'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs sm:text-[13px] font-bold text-slate-800 leading-snug line-clamp-2">{prog.name}</span>
                    <span
                      className={`shrink-0 text-lg font-black tabular-nums leading-none ${
                        prog.maxSeats && prog.total > prog.maxSeats ? 'text-rose-600' : 'text-brand-600'
                      }`}
                    >
                      {prog.total}
                      <span className="text-[10px] font-bold text-slate-500 ml-0.5">
                        {prog.maxSeats ? `/ ${prog.maxSeats} ที่นั่ง` : 'คน'}
                      </span>
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1 text-[10px] font-bold">
                    <span className="px-1.5 py-0.5 rounded-md bg-blue-50 text-brand-600">ออนไซต์ {prog.onsite}</span>
                    <span className="px-1.5 py-0.5 rounded-md bg-violet-50 text-violet-700">ออนไลน์ {prog.online}</span>
                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700">
                      เช็คอิน{activeDay !== 'all' ? ` ${dayLabel(activeDay)}` : ''} {prog.checkedIn}/{prog.passHolders}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600">{paymentGroupLabel('paid')} {prog.paid}</span>
                    {prog.pending > 0 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-amber-50 text-amber-700">{paymentGroupLabel('pending')} {prog.pending}</span>
                    )}
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-1 overflow-hidden mt-2">
                    <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${paidPct}%` }} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ─── Attendees Table ─────────────────────────────────────────────── */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 shadow-xs bg-white">
        <table className="w-full min-w-[920px] text-left">
          <thead>
            <tr className="bg-slate-50 text-slate-600 border-b border-slate-200 text-xs font-bold">
              <th className="px-5 py-3.5 whitespace-nowrap w-16">ลำดับ</th>
              <th className="px-5 py-3.5 whitespace-nowrap min-w-[220px]">ชื่อและสังกัด</th>
              <th className="px-5 py-3.5 whitespace-nowrap min-w-[220px]">รอบการประชุม</th>
              <th className="px-5 py-3.5 whitespace-nowrap min-w-[150px]">ประเภทและการชำระเงิน</th>
              <th className="px-5 py-3.5 whitespace-nowrap min-w-[130px]">สถานะเช็คอิน</th>
              <th className="px-5 py-3.5 text-right whitespace-nowrap">การจัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {filteredAttendees.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  <EmptyState
                    icon={UserCheck}
                    title="ไม่พบผู้เข้าร่วมตามเงื่อนไขที่เลือก"
                    description={
                      hiddenSearchMatches > 0
                        ? `พบ "${search.trim()}" ${hiddenSearchMatches} คน แต่ถูกซ่อนด้วยตัวกรองหรือรอบการประชุมที่เลือกอยู่`
                        : pendingSearchMatches.length > 0
                          ? `พบ "${search.trim()}" ในรายการรอตรวจสอบการชำระ ${pendingSearchMatches.length} รายการ ได้แก่ ${pendingSearchMatches
                              .slice(0, 3)
                              .map((sl) => sl.nameTh || sl.nameEn)
                              .join(", ")} ต้องอนุมัติก่อนจึงแสดงในหน้านี้`
                          : 'ลองเปลี่ยนคำค้นหา ตัวกรอง หรือรอบการประชุม'
                    }
                    action={
                      pendingSearchMatches.length > 0 && hiddenSearchMatches === 0 && onOpenSlipReview ? (
                        <Btn onClick={onOpenSlipReview}>ไปตรวจสอบการชำระ</Btn>
                      ) : // รอบอื่นอาจยังไม่ได้โหลดรายชื่อ จึงให้ค้นทุกรอบได้เสมอเมื่อมีคำค้นหา
                      hiddenSearchMatches > 0 || (search.trim() && activeMeetingId !== 'all') ? (
                        <Btn onClick={clearFiltersKeepSearch}>ล้างตัวกรองและค้นหาทุกรอบ</Btn>
                      ) : undefined
                    }
                  />
                </td>
              </tr>
            ) : (
              paginatedAttendees.map((a) => {
                const meeting = meetings.find((m) => m.id === a.meetingId || m.titleTh === a.meetingTitle);

                return (
                  <tr key={a.id} className="hover:bg-slate-50/80 transition group">
                    <td className="px-5 py-4 whitespace-nowrap">
                      {(() => {
                        // แสดงเลขเดียว: รายการของโปรแกรมที่ใช้เรียง (ไม่ได้ลงโปรแกรมนั้น = โปรแกรมแรกที่ลง)
                        const prog = [orderProgram, ...meetingPrograms].find((p) => p && listPlaceOf(a, p));
                        const place = prog && listPlaceOf(a, prog);
                        if (!place) return <span className="text-slate-300">-</span>;
                        return (
                          <span
                            className={`font-mono font-bold ${place.printed ? 'text-slate-900' : 'text-slate-400'}`}
                            title={
                              place.printed
                                ? `${place.label} · ลำดับที่ ${place.no} ในรายชื่อที่ส่งออก`
                                : `${place.label} · ยังไม่ได้ส่งออก ลำดับจะยืนยันเมื่อส่งออกรายชื่อ`
                            }
                          >
                            {place.no}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="px-5 py-4 min-w-[220px]">
                      <div className="leading-snug font-bold text-slate-900 group-hover:text-brand-600 transition whitespace-nowrap">{attendeeNameTh(a)}</div>
                      {attendeeSubName(a) && (
                        <div className="text-xs font-semibold text-slate-500 whitespace-nowrap">{attendeeSubName(a)}</div>
                      )}
                      <div className="text-xs font-mono font-bold text-slate-600 whitespace-nowrap mt-0.5">
                        {a.code}
                        {a.id4Digits && <span className="font-normal text-slate-400"> · ID4: {a.id4Digits}</span>}
                      </div>
                      <div className="text-xs text-slate-500 truncate max-w-[240px]" title={a.workplace}>{a.workplace}</div>
                    </td>
                    <td className="px-5 py-4 min-w-[200px]">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg bg-blue-50 text-brand-600 border border-blue-200 whitespace-nowrap max-w-full">
                        <CalendarDays className="w-3 h-3 shrink-0 text-brand-600" />
                        <span className="truncate">{meeting ? meeting.titleTh : a.meetingTitle}</span>
                      </span>
                      {getAttendeeProgramNames(a).length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1.5 max-w-[240px]">
                          {(meetingPrograms.length > 0
                            ? getAttendeeProgramFormats(a)
                            : getAttendeeProgramNames(a).map((name) => ({ name, format: null, checkins: programCheckinsOf(a, { name }) }))
                          ).map(({ name, format, checkins }) => (
                            <span
                              key={name}
                              className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md border max-w-full ${
                                checkins.length > 0
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                  : 'bg-slate-50 text-slate-600 border-slate-200'
                              } ${selectedProgram?.name === name ? 'ring-2 ring-brand-600/30' : ''}`}
                              title={checkins.length > 0 ? `${name} · ${CHECKIN_STATUS_LABEL.checked_in} ${checkinText(checkins)}` : `${name} · ${CHECKIN_STATUS_LABEL.not_checked_in}`}
                            >
                              {checkins.length > 0 && <CheckCircle2 className="w-3 h-3 shrink-0" />}
                              <span className="truncate">{name}</span>
                              {format && (
                                <span className={`shrink-0 font-bold ${format === 'online' ? 'text-violet-700' : 'text-sky-700'}`}>
                                  · {FORMAT_TEXT[format]}
                                </span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap min-w-[150px]">
                      <div className="text-slate-700 font-semibold whitespace-nowrap">{a.memberType}</div>
                      <div className="text-xs text-brand-600 font-mono font-medium whitespace-nowrap tracking-wide mt-0.5">{a.ticketCode}</div>
                      <div className="flex items-center gap-1.5 whitespace-nowrap mt-1.5">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full whitespace-nowrap ${
                            a.paymentStatus === 'paid'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : a.paymentStatus === 'rejected'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {a.paymentStatus === 'paid' ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" /> {paymentGroupLabel('paid')}
                            </>
                          ) : a.paymentStatus === 'rejected' ? (
                            <>
                              <XCircle className="w-3 h-3" /> {paymentGroupLabel('rejected')}
                            </>
                          ) : (
                            <>
                              <Clock className="w-3 h-3" /> {paymentGroupLabel('pending')}
                            </>
                          )}
                        </span>
                      </div>
                      {a.paymentStatus === 'rejected' && a.rejectionReason && (
                        <div
                          className="text-[11px] text-rose-500 mt-0.5 truncate max-w-[170px]"
                          title={a.rejectionReason}
                        >
                          {a.rejectionReason}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap min-w-[130px]">
                      {checkInStateOf(a, selectedProgram) === 'no_pass' ? (
                        // ไม่มีบัตรเข้างาน: บอกเหตุผลแทน "ยังไม่เช็คอิน" เพื่อไม่ให้นับเป็นคนที่ยังไม่มา
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full border whitespace-nowrap ${
                            getAttendanceType(a) === 'online'
                              ? 'bg-violet-50 text-violet-700 border-violet-200'
                              : 'bg-slate-50 text-slate-500 border-slate-200'
                          }`}
                        >
                          {getAttendanceType(a) === 'online'
                            ? 'ออนไลน์'
                            : getPaymentGroup(a) !== 'paid'
                              ? paymentGroupLabel(getPaymentGroup(a))
                              : activeDay !== 'all'
                                ? `ไม่มีรายการวันที่ ${dayLabel(activeDay)}`
                                : 'ไม่มีบัตรเข้างาน'}
                        </span>
                      ) : selectedProgram || (activeDay !== 'all' && activeDay !== todayDateKey) ? (
                        // เลือกโปรแกรม หรือดูวันอื่น: แสดงเฉพาะการเช็คอินของโปรแกรม/วันนั้น
                        // (ไม่ใช้การเช็คอินของวันนี้ เช่น เช็คอิน Main วันนี้ แต่ไม่ได้สแกนบัตรเวิร์กช็อปเมื่อวาน)
                        checkInStateOf(a, selectedProgram) === 'checked_in' ? (
                          <div>
                            <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5" /> {CHECKIN_STATUS_LABEL.checked_in}
                            </span>
                            <div className="text-xs text-slate-500 mt-0.5 whitespace-nowrap">
                              {(activeDay === 'all'
                                ? checkinText(viewCheckinsOf(a, selectedProgram))
                                : viewCheckinsOf(a, selectedProgram)
                                    .map((c) => c.time)
                                    .filter(Boolean)
                                    .join(', ')) || a.checkInTime}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                              <Clock className="w-3.5 h-3.5" />{' '}
                              {viewPassDatesOf(a, selectedProgram).every((d) => d < todayDateKey) ? CHECKIN_STATUS_LABEL.missed : CHECKIN_STATUS_LABEL.not_checked_in}
                            </span>
                            <div className="text-xs text-slate-500 mt-0.5 whitespace-nowrap">
                              บัตรวันที่ {viewPassDatesOf(a, selectedProgram).map(dayLabel).join(', ')}
                            </div>
                            {a.checkInStatus === 'checked_in' && (
                              <div className="text-[11px] text-amber-700 mt-0.5 whitespace-nowrap">เช็คอินรายการอื่นแล้ว</div>
                            )}
                          </div>
                        )
                      ) : isCheckedInToday(a) ? (
                        <div>
                          <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5" /> {CHECKIN_STATUS_LABEL.checked_in}
                          </span>
                          <div className="text-xs text-slate-500 mt-0.5 whitespace-nowrap">{a.todayCheckInTime || a.checkInTime}</div>
                          {isUnlinkedCheckin(a) && (
                            <div className="text-[11px] text-amber-700 mt-0.5 whitespace-nowrap">เช็คอินแบบเด็ดขาด ไม่ระบุรายการ</div>
                          )}
                        </div>
                      ) : a.checkInStatus === 'checked_in' && a.hasPassToday === false ? (
                        // เช็คอินครบแล้ว ไม่มีรายการของวันนี้ (เช่น ลงแค่เวิร์กช็อปเมื่อวาน)
                        <div>
                          <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5" /> {CHECKIN_STATUS_LABEL.checked_in}
                          </span>
                          <div className="text-xs text-slate-500 mt-0.5 whitespace-nowrap">{earlierCheckinLabel(a)}</div>
                        </div>
                      ) : a.checkInStatus === 'checked_in' ? (
                        // เช็คอินของวันก่อนแล้ว (เช่น เวิร์กช็อป) แต่ยังไม่เช็คอินรายการของวันนี้
                        <div>
                          <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
                            <Clock className="w-3.5 h-3.5" /> วันนี้{CHECKIN_STATUS_LABEL.not_checked_in}
                          </span>
                          <div className="text-xs text-slate-500 mt-0.5 whitespace-nowrap">
                            เช็คอินแล้ว {earlierCheckinLabel(a)}
                          </div>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                          <XCircle className="w-3.5 h-3.5" /> {CHECKIN_STATUS_LABEL.not_checked_in}
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-4 text-right whitespace-nowrap min-w-[180px]">
                      <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
                        <ProgramCheckInButtons
                          items={checkInItemsOf(a)}
                          onToggle={(programId) => onToggleCheckIn(a.id, programId)}
                          dayText={dayLabel(todayDateKey)}
                        />
                        <IconBtn icon={Eye} label="ดูรายละเอียด" tone="blue" onClick={() => setSelectedAttendee(a)} />
                        <IconBtn icon={Pencil} label="แก้ไขการเช็คอิน" tone="amber" onClick={() => setEditingCheckInAttendee(a)} />
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* ─── Pagination Controls Bar (Default 5 items) ───────────────────── */}
      <PaginationControls
        currentPage={currentPage}
        totalItems={filteredAttendees.length}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
        pageSizeOptions={[5, 10, 20, 50]}
        itemLabel="รายชื่อ"
      />
      </>
      )}

      {/* ─── Edit Payment Status Modal ────────────────────────────────────── */}
      <CheckInEditModal
        key={editingCheckInAttendee?.id || 'none'}
        attendee={editingCheckInAttendee}
        onClose={() => setEditingCheckInAttendee(null)}
        onChanged={(meetingId) => onCheckInsChanged?.(meetingId)}
      />

      {editingStatusAttendee &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
            <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Pencil className="w-5 h-5 text-brand-600" />
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900">แก้ไขสถานะการลงทะเบียน</h3>
                </div>
                <button
                  onClick={() => setEditingStatusAttendee(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-1 text-xs">
                <div className="font-bold text-sm text-slate-900">{editingStatusAttendee.nameTh}</div>
                <div className="text-slate-500">
                  รหัสสมาชิก: <span className="font-bold text-brand-600">{editingStatusAttendee.code}</span> |
                  รหัสตั๋ว: <span className="font-mono">{editingStatusAttendee.ticketCode}</span>
                </div>
                <div className="text-slate-500 truncate">รอบ: {editingStatusAttendee.meetingTitle}</div>
              </div>

              <form onSubmit={handleSaveStatusChange} className="space-y-4">
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700">เลือกสถานะใหม่:</label>

                  <div className="space-y-2">
                    <label
                      className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition ${
                        editStatusValue === 'paid'
                          ? 'bg-emerald-50/70 border-emerald-500 text-emerald-900 ring-1 ring-emerald-500'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="payment_status_radio"
                        value="paid"
                        checked={editStatusValue === 'paid'}
                        onChange={() => setEditStatusValue('paid')}
                        className="text-emerald-600 focus:ring-emerald-500"
                      />
                      <div className="flex-1">
                        <div className="font-bold text-xs flex items-center gap-1.5 text-emerald-700">
                          <CheckCircle2 className="w-4 h-4" /> {paymentGroupLabel('paid')}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          อนุมัติสิทธิ์การเข้าร่วมงานแล้ว
                        </div>
                      </div>
                    </label>

                    <label
                      className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition ${
                        editStatusValue === 'pending'
                          ? 'bg-amber-50/70 border-amber-500 text-amber-900 ring-1 ring-amber-500'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="payment_status_radio"
                        value="pending"
                        checked={editStatusValue === 'pending'}
                        onChange={() => setEditStatusValue('pending')}
                        className="text-amber-600 focus:ring-amber-500"
                      />
                      <div className="flex-1">
                        <div className="font-bold text-xs flex items-center gap-1.5 text-amber-700">
                          <Clock className="w-4 h-4" /> {paymentGroupLabel('pending')}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          อยู่ระหว่างรอแนบสลิปหรือรอเจ้าหน้าที่ตรวจสอบ
                        </div>
                      </div>
                    </label>

                    <label
                      className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition ${
                        editStatusValue === 'rejected'
                          ? 'bg-rose-50/70 border-rose-500 text-rose-900 ring-1 ring-rose-500'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="payment_status_radio"
                        value="rejected"
                        checked={editStatusValue === 'rejected'}
                        onChange={() => setEditStatusValue('rejected')}
                        className="text-rose-600 focus:ring-rose-500"
                      />
                      <div className="flex-1">
                        <div className="font-bold text-xs flex items-center gap-1.5 text-rose-700">
                          <XCircle className="w-4 h-4" /> สลิปถูกปฏิเสธ
                        </div>
                        <div className="text-[11px] text-slate-500">
                          หลักฐานไม่ถูกต้อง หรือยอดเงินไม่ตรง แจ้งให้แนบใหม่
                        </div>
                      </div>
                    </label>
                  </div>
                </div>

                {editStatusValue === 'rejected' && (
                  <div className="space-y-1.5 animate-fade-in">
                    <label className="text-xs font-bold text-slate-700">
                      ระบุเหตุผลในการปฏิเสธ (ไม่บังคับ):
                    </label>
                    <textarea
                      value={editRejectionReason}
                      onChange={(e) => setEditRejectionReason(e.target.value)}
                      placeholder="เช่น ยอดเงินไม่ถูกต้อง, สลิปไม่ชัดเจน, วันที่โอนไม่ตรง..."
                      className="w-full text-xs p-2.5 border border-slate-300 rounded-xl focus:outline-none focus:border-brand-600 resize-none h-20"
                    />
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setEditingStatusAttendee(null)}
                    className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingStatus}
                    className="px-4 py-2 rounded-xl bg-cta text-white font-bold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {isSavingStatus ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>กำลังบันทึก...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>บันทึกสถานะ</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* ─── Attendee Details Modal ──────────────────────────────────────── */}
      {selectedAttendee &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
            <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-brand-600" />
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900">รายละเอียดข้อมูลผู้เข้าร่วม</h3>
                </div>
                <button
                  onClick={() => setSelectedAttendee(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-sm">
                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                  <div className="text-lg font-extrabold text-slate-900">{selectedAttendee.nameTh}</div>
                  <div className="text-xs text-slate-500">{selectedAttendee.nameEn}</div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 text-xs sm:text-sm">
                    <div>
                      <span className="text-slate-500">รหัสสมาชิก:</span>{' '}
                      <span className="font-bold text-brand-600">{selectedAttendee.code}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">ID 4 ตัวท้าย:</span>{' '}
                      <span className="font-bold text-slate-800">{selectedAttendee.id4Digits}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">โทรศัพท์:</span>{' '}
                      <span className="text-slate-800 font-medium">{selectedAttendee.phone}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">อีเมล:</span>{' '}
                      <span className="text-slate-800 truncate font-medium">{selectedAttendee.email}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex justify-between">
                    <span className="text-slate-500">รอบการประชุม:</span>
                    <span className="text-brand-600 font-bold text-right max-w-[260px]">
                      {selectedAttendee.meetingTitle}
                    </span>
                  </div>
                  {getAttendeeProgramNames(selectedAttendee).length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-slate-500">โปรแกรมที่ลงทะเบียนและการเช็คอิน:</span>
                      <ul className="space-y-1">
                        {(meetingPrograms.length > 0
                          ? getAttendeeProgramFormats(selectedAttendee)
                          : getAttendeeProgramNames(selectedAttendee).map((name) => ({
                              name,
                              format: null,
                              checkins: programCheckinsOf(selectedAttendee, { name }),
                            }))
                        ).map(({ name, format, checkins }) => (
                          <li key={name} className="flex items-start justify-between gap-3 bg-white rounded-xl border border-slate-200 px-3 py-2">
                            <span className="text-slate-800 font-bold">
                              {name}
                              {format && <span className="font-semibold text-slate-500"> · {FORMAT_TEXT[format]}</span>}
                            </span>
                            {checkins.length > 0 ? (
                              <span className="shrink-0 text-right text-xs font-bold text-emerald-700">
                                <span className="inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> {CHECKIN_STATUS_LABEL.checked_in}
                                </span>
                                <span className="block font-medium text-slate-500">{checkinText(checkins)}</span>
                              </span>
                            ) : (
                              <span className="shrink-0 text-xs font-bold text-slate-400">{CHECKIN_STATUS_LABEL.not_checked_in}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                      {isUnlinkedCheckin(selectedAttendee) && (
                        <p className="text-xs text-amber-700">
                          เช็คอินแบบเด็ดขาดเมื่อ {selectedAttendee.checkInTime} ไม่มีบัตรที่สแกน จึงไม่ระบุว่าเป็นรายการใด
                        </p>
                      )}
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span className="text-slate-500">สถานที่ทำงาน:</span>
                    <span className="text-slate-800 font-bold">{selectedAttendee.workplace}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">ประเภทสมาชิก:</span>
                    <span className="text-slate-800 font-bold">{selectedAttendee.memberType}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">ประเภทบัตร:</span>
                    <span className="text-emerald-700 font-bold">{selectedAttendee.ticketType}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">รหัสตั๋ว:</span>
                    <span className="font-mono font-bold text-brand-600">{selectedAttendee.ticketCode}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">สถานะการลงทะเบียน:</span>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-bold text-xs px-2.5 py-0.5 rounded-full ${
                          selectedAttendee.paymentStatus === 'paid'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : selectedAttendee.paymentStatus === 'rejected'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                        }`}
                      >
                        {paymentGroupLabel(getPaymentGroup(selectedAttendee))}
                      </span>
                      {onUpdatePaymentStatus && (
                        <button
                          onClick={() => {
                            const target = selectedAttendee;
                            setSelectedAttendee(null);
                            setEditingStatusAttendee(target);
                            setEditStatusValue(
                              target.paymentStatus === 'paid'
                                ? 'paid'
                                : target.paymentStatus === 'rejected'
                                  ? 'rejected'
                                  : 'pending'
                            );
                            setEditRejectionReason(target.rejectionReason || '');
                          }}
                          className="text-xs text-brand-600 hover:underline font-bold"
                        >
                          แก้ไขสถานะ
                        </button>
                      )}
                    </div>
                  </div>
                  {selectedAttendee.paymentStatus === 'rejected' && selectedAttendee.rejectionReason && (
                    <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800">
                      <span className="font-bold">สาเหตุที่ปฏิเสธ:</span> {selectedAttendee.rejectionReason}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-500">เช็คอินของวันนี้</span>
                  <button
                    onClick={() => {
                      const target = selectedAttendee;
                      setSelectedAttendee(null);
                      setEditingCheckInAttendee(target);
                    }}
                    className="text-xs text-brand-600 hover:underline font-bold cursor-pointer"
                  >
                    แก้ไขการเช็คอิน
                  </button>
                </div>
                <ProgramCheckInButtons
                  size="md"
                  items={checkInItemsOf(selectedAttendee)}
                  onToggle={(programId) => {
                    onToggleCheckIn(selectedAttendee.id, programId);
                    setSelectedAttendee(null);
                  }}
                  dayText={dayLabel(todayDateKey)}
                />
              </div>

              <div className="flex flex-wrap justify-end gap-2.5 pt-2">
                <button
                  onClick={() => setSelectedAttendee(null)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-sm cursor-pointer"
                >
                  ปิด
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Registration Modal */}
      {isAddModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
            <div className="bg-white rounded-2xl sm:rounded-3xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-blue-50 flex items-center justify-center text-brand-600">
                    <PlusCircle className="w-5 h-5" />
                  </div>
                  <h3 className="text-base sm:text-lg font-extrabold text-slate-900">ลงทะเบียนผู้เข้าร่วม</h3>
                </div>
                <button
                  onClick={() => { setIsAddModalOpen(false); setSlipFile(null); setSlipPreview(null); }}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateAdminReg} noValidate className="space-y-3.5 sm:space-y-4 text-xs sm:text-sm">
                <div>
                  <label className="block text-[13px] sm:text-sm font-bold text-slate-700 mb-1">รอบการประชุมที่ลงทะเบียน</label>
                  <div className="relative">
                    <CalendarDays className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      value={adminRegData.meetingId}
                      onChange={(e) => {
                        setAdminRegData({ ...adminRegData, meetingId: e.target.value });
                        if (linkedMember) checkAdminRegRegistration(e.target.value, { memberNo: linkedMember.memberNo });
                      }}
                      className={`${adminRegInputClass} pr-3.5 cursor-pointer`}
                    >
                      {meetings.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.titleTh} ({m.date})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5">
                  {/* 1. รหัสสมาชิก: กรอกแล้วระบบดึงข้อมูลอัตโนมัติ เหมือนหน้าลงทะเบียน */}
                  <div className="sm:col-span-2 bg-brand-50/70 border border-brand-200 rounded-2xl p-3 sm:p-4 space-y-1.5 sm:space-y-2">
                    <div className="flex items-center justify-between flex-wrap gap-1.5">
                      <label className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                        <Hash className="w-4 h-4 text-brand-600" />
                        <span>รหัสสมาชิก TSRM</span>
                      </label>
                      <span className="text-[13px] text-brand-700 font-extrabold bg-white border border-brand-200 px-2.5 py-0.5 rounded-full">
                        กรอกเลขสมาชิกเพื่อดึงข้อมูลอัตโนมัติ
                      </span>
                    </div>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none font-mono font-bold text-sm text-slate-400">#</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={adminRegData.memberNo}
                        onChange={(e) => {
                          const value = e.target.value.replace(/\s/g, '').slice(0, 20);
                          if (linkedMember && value !== linkedMember.memberNo) unlinkAdminRegMember();
                          setAdminRegData({ ...adminRegData, memberNo: value });
                          if (memberLookup.state === 'error') setMemberLookup({ state: 'idle' });
                        }}
                        placeholder="กรอกเลขสมาชิก เว้นว่างหากไม่ใช่สมาชิก"
                        className={`w-full pl-9 sm:pl-10 ${adminRegData.memberNo ? 'pr-9' : 'pr-3.5'} py-2.5 bg-white text-slate-900 rounded-xl border text-sm font-mono font-bold tracking-wider placeholder:font-sans placeholder:tracking-normal placeholder:font-normal placeholder:text-slate-400 focus:ring-2 focus:outline-none transition min-h-[44px] ${
                          linkedMember
                            ? linkedMember.isActive
                              ? 'border-emerald-500 ring-1 ring-emerald-400/50 focus:ring-emerald-500'
                              : 'border-amber-400 ring-1 ring-amber-300 focus:ring-amber-500'
                            : memberLookup.state === 'error'
                              ? 'border-rose-400 ring-1 ring-rose-300 focus:ring-rose-500'
                              : 'border-slate-300 focus:ring-brand-600'
                        }`}
                      />
                      {adminRegData.memberNo && (
                        <button
                          type="button"
                          onClick={() => {
                            unlinkAdminRegMember();
                            setAdminRegData({ ...adminRegData, memberNo: '' });
                          }}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                          title="ล้างเลขสมาชิก"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    {memberLookup.state === 'loading' && (
                      <p className="text-[13px] font-bold text-brand-800 bg-brand-100/80 border border-brand-200 px-2.5 py-1 rounded-lg flex items-center gap-1.5">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                        กำลังตรวจสอบเลขสมาชิก...
                      </p>
                    )}
                    {memberLookup.state === 'error' && (
                      <p className="text-[13px] font-bold text-rose-800 bg-rose-100/90 border border-rose-300/80 px-2.5 py-1 rounded-lg">
                        {memberLookup.message}
                      </p>
                    )}
                    {linkedMember && (
                      <p
                        className={`text-[13px] font-bold px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${
                          linkedMember.isActive
                            ? 'text-emerald-800 bg-emerald-100/90 border-emerald-300/80'
                            : 'text-amber-800 bg-amber-100/90 border-amber-300/80'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        {linkedMember.isActive
                          ? `สมาชิกเลขที่ ${linkedMember.memberNo} ${linkedMember.nameTh} เติมข้อมูลจากฐานข้อมูลแล้ว`
                          : `สมาชิกเลขที่ ${linkedMember.memberNo} ${linkedMember.nameTh} สถานะไม่ปกติ คิดราคาบุคคลทั่วไป`}
                      </p>
                    )}
                  </div>

                  {linkedMember && (
                    <div className="sm:col-span-2 bg-emerald-50/90 border border-emerald-200/90 rounded-xl px-3 py-2 flex items-center gap-2 text-[13px] sm:text-sm text-emerald-900 font-semibold">
                      <Lock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>ชื่อใช้ตามข้อมูลสมาชิก ล้างเลขสมาชิกเพื่อแก้ไข ช่องอื่นแก้ไขได้</span>
                    </div>
                  )}

                  {/* 2. ชื่อ-นามสกุล (ไทย) */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[13px] sm:text-sm font-bold text-slate-700">ชื่อ-นามสกุล</label>
                      {linkedMember && <AdminRegMemberBadge />}
                    </div>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        readOnly={!!linkedMember}
                        value={adminRegData.nameTh}
                        onChange={(e) =>
                          setAdminRegData({
                            ...adminRegData,
                            nameTh: e.target.value.replace(/[^฀-๿\s\.\-]/g, ''),
                          })
                        }
                        placeholder="ชื่อ-นามสกุล"
                        className={linkedMember ? adminRegLockedInputClass : adminRegInputClass}
                      />
                    </div>
                    <NamePrefixHint script="th" />
                  </div>

                  {/* 3. ชื่อ-นามสกุล (อังกฤษ) */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[13px] sm:text-sm font-bold text-slate-700">ชื่อ-นามสกุล ภาษาอังกฤษ</label>
                    </div>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={adminRegData.nameEn}
                        onChange={(e) =>
                          setAdminRegData({ ...adminRegData, nameEn: e.target.value.replace(/[^a-zA-Z\s\.\-']/g, '') })
                        }
                        placeholder="Full Name (English)"
                        className={adminRegInputClass}
                      />
                    </div>
                    <NamePrefixHint script="en" />
                  </div>

                  {!linkedMember && (nameMatchLoading || nameMatches.length > 0) && (
                    <div className="sm:col-span-2 rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2">
                      <p className="flex items-center gap-1.5 text-[13px] font-bold text-amber-900">
                        <Search className="w-3.5 h-3.5 shrink-0" />
                        {nameMatchLoading && nameMatches.length === 0
                          ? 'กำลังค้นหาชื่อในข้อมูลสมาชิก...'
                          : `พบสมาชิกที่ชื่อใกล้เคียง ${nameMatches.length} คน ตรวจสอบแล้วกดผูกเพื่อคิดราคาสมาชิก`}
                      </p>
                      {nameMatches.map((m) => {
                        const st = m.status.toLowerCase();
                        const isActive = st === '' || st === 'active';
                        return (
                          <div
                            key={m.memberNo}
                            className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-white px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-slate-900 truncate">
                                {m.nameTh || m.nameEn}
                                {m.nameTh && m.nameEn && <span className="ml-1.5 font-semibold text-slate-500">{m.nameEn}</span>}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                เลขสมาชิก <span className="font-mono font-bold text-slate-700">{m.memberNo}</span>
                                {' · '}
                                <span className={isActive ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
                                  สถานะ{isActive ? MEMBERSHIP_STATUS.active.th : MEMBERSHIP_STATUS.inactive.th}
                                </span>
                                {m.workplace && ` · ${m.workplace}`}
                                {m.email && ` · ${m.email}`}
                              </p>
                            </div>
                            <Btn
                              variant="primary"
                              icon={Check}
                              loading={memberLookup.state === 'loading'}
                              onClick={() => handleLookupAdminRegMember(m.memberNo)}
                            >
                              ผูก
                            </Btn>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 4. อีเมล */}
                  <div>
                    <SmartEmailInput
                      value={adminRegData.email}
                      onChange={(val) => setAdminRegData({ ...adminRegData, email: val })}
                      label="อีเมล"
                      helperText={
                        linkedMember
                          ? 'ระบบจะส่ง QR Code เข้าร่วมงานไปยังอีเมลสมาชิกนี้'
                          : 'กรุณากรอกอีเมลที่มีอยู่จริง เพื่อรับ QR Code เข้าร่วมงาน'
                      }
                      personalOnly={!linkedMember}
                    />
                  </div>

                  {/* 5. หน่วยงาน */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[13px] sm:text-sm font-bold text-slate-700">หน่วยงาน / บริษัท</label>
                    </div>
                    <div className="relative">
                      <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={adminRegData.workplace}
                        onChange={(e) => setAdminRegData({ ...adminRegData, workplace: e.target.value })}
                        placeholder="โรงพยาบาล / คลินิก / บริษัท"
                        className={adminRegInputClass}
                      />
                    </div>
                  </div>

                  {/* 6. ตำแหน่ง */}
                  <div className="sm:col-span-2">
                    <PositionSelect
                      value={adminRegData.position}
                      onChange={(val) => setAdminRegData({ ...adminRegData, position: val })}
                      otherValue={adminRegData.positionOther}
                      onOtherChange={(val) => setAdminRegData({ ...adminRegData, positionOther: val })}
                      label="ตำแหน่ง"
                    />
                  </div>
                </div>

                {/* ประเภทสมาชิกและ Fellow: ใช้คิดราคา (ผูกเลขสมาชิกแล้วระบบเลือกให้) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3.5">
                  <div>
                    <label className="block text-[13px] sm:text-sm font-bold text-slate-700 mb-1">ประเภทสมาชิก</label>
                    <div className="grid grid-cols-3 gap-2">
                      {ADMIN_REG_MEMBER_TYPES.map((type) => {
                        const isActive = adminRegData.memberType === type;
                        return (
                          <button
                            key={type}
                            type="button"
                            onClick={() => setAdminRegData({ ...adminRegData, memberType: type })}
                            className={`px-2 py-2 rounded-xl border text-xs font-bold transition cursor-pointer min-h-[42px] ${
                              isActive
                                ? 'bg-white border-brand-600 text-brand-600 ring-1 ring-brand-600/30'
                                : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300'
                            }`}
                          >
                            {type}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <label
                    className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer transition self-end ${
                      adminRegData.isFellow ? 'border-violet-400 bg-violet-50 ring-1 ring-violet-300' : 'border-slate-200 bg-slate-50 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={adminRegData.isFellow}
                      onChange={(e) => setAdminRegData({ ...adminRegData, isFellow: e.target.checked })}
                      className="mt-0.5 w-4 h-4 accent-violet-600 cursor-pointer"
                    />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 flex-wrap text-xs font-bold text-slate-800">
                        ลงทะเบียนเป็น Fellow
                        {fellowListed && (
                          <span className="text-[11px] font-bold px-1.5 py-0.5 rounded border bg-emerald-50 text-emerald-700 border-emerald-200">อยู่ในรายชื่อ Fellow</span>
                        )}
                      </span>
                      <span className="block text-[11px] text-slate-500 text-pretty">
                        {adminRegSelectedActs.length === 0
                          ? 'เลือกหลักสูตรก่อน ระบบจะแสดงราคา Fellow ที่ตั้งไว้ในการประชุม'
                          : adminRegFellowPrices.length > 0
                          ? `ราคา Fellow ${adminRegIsMember ? 'สมาชิก' : 'บุคคลทั่วไป'} ${adminRegFellowPrices.map((f) => `${f.name} ${f.price.toLocaleString()} บาท`).join(' · ')}`
                          : `หลักสูตรที่เลือกไม่มีราคา Fellow สำหรับ${adminRegIsMember ? 'สมาชิก' : 'บุคคลทั่วไป'} จะคิดราคาปกติ`}
                      </span>
                    </span>
                  </label>
                </div>

                {/* เลือกหลักสูตร: การ์ดแบบเดียวกับหน้าลงทะเบียน เลือกรูปแบบการเข้าร่วมในการ์ด */}
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-black text-slate-800 flex items-center gap-1.5">
                      <Award className="w-4 h-4 text-brand-600" />
                      <span>เลือกหลักสูตรที่ต้องการเข้าร่วม</span>
                    </label>
                    {adminRegActivities.length > 0 && (
                      <span className="text-[13px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-md">
                        เลือกแล้ว {adminRegSelectedActs.length} รายการ
                      </span>
                    )}
                  </div>

                  {priorReg && (
                    <div className="p-3 rounded-xl border border-amber-300 bg-amber-50 text-[13px] font-semibold text-amber-900 leading-relaxed">
                      {linkedMember ? 'สมาชิกคนนี้' : 'อีเมลนี้'}ลงทะเบียนการประชุมรอบนี้ไว้แล้ว
                      {priorReg.registeredVia ? `: ${priorReg.registeredVia}` : ''} เลือกได้เฉพาะกิจกรรมที่ยังไม่ได้ลง ระบบจะบันทึกเป็นรายการเพิ่ม
                    </div>
                  )}
                  {adminRegActivities.length === 0 ? (
                    <p className="text-sm text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5">
                      รอบการประชุมนี้ยังไม่มีรายการโปรแกรม
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2">
                      {adminRegActivities.map((act) => {
                        const id = String(act.id);
                        const isRegistered = Boolean(priorReg?.registeredIds.includes(id));
                        const isSelected = !isRegistered && adminRegData.selectedPrograms.includes(id);
                        const price = getAdminRegPrice(act);
                        const remainingSeats = adminRegRemainingSeats(act);
                        const fmt = configuredProgramFormat(act);

                        if (isRegistered) {
                          return (
                            <div
                              key={id}
                              className="p-3 sm:p-4 rounded-xl sm:rounded-2xl border border-slate-200 bg-slate-100/80 text-slate-500 flex items-center justify-between gap-3 cursor-not-allowed"
                            >
                              <div className="flex-1 min-w-0">
                                <span className="inline-block text-xs font-black px-2 py-0.5 rounded border mb-1 bg-emerald-100 text-emerald-700 border-emerald-200">
                                  ลงไว้แล้ว
                                </span>
                                <h4 className="text-sm font-bold leading-snug">{act.name || id}</h4>
                              </div>
                              <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                            </div>
                          );
                        }

                        // ออนไลน์ของหลักสูตรที่เปิดทั้งสองแบบสงวนสิทธิ์เฉพาะสมาชิกสถานะปกติ
                        const onlineBlocked = fmt === 'both' && !adminRegCanOnline;
                        const chosen = programFormatOf(act, adminRegAttendanceType);

                        return (
                          <div
                            key={id}
                            className={`rounded-xl sm:rounded-2xl border transition-all overflow-hidden ${
                              isSelected
                                ? 'bg-brand-50 border-brand-600 ring-1 ring-brand-600/30'
                                : 'bg-slate-50/80 border-slate-200 hover:border-slate-300'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleAdminRegProgram(id)}
                              className="w-full p-3 sm:p-4 text-left flex items-center justify-between gap-3 cursor-pointer active:scale-[0.99]"
                            >
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 mb-1 flex-wrap">
                                  <span
                                    className={`text-xs font-black px-2 py-0.5 rounded shrink-0 ${
                                      isSelected
                                        ? isMainProgram(act)
                                          ? 'bg-brand-600 text-white'
                                          : 'bg-indigo-600 text-white'
                                        : 'bg-slate-200 text-slate-700'
                                    }`}
                                  >
                                    {isMainProgram(act) ? 'หลักสูตรหลัก' : 'เวิร์กช็อป'}
                                  </span>
                                  <span
                                    className={`text-xs font-extrabold px-2 py-0.5 rounded shrink-0 border ${
                                      fmt === 'online'
                                        ? 'bg-sky-50 text-sky-700 border-sky-200'
                                        : fmt === 'both'
                                          ? 'bg-purple-50 text-purple-700 border-purple-200'
                                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    }`}
                                  >
                                    {formatLabel(fmt, 'th')}
                                  </span>
                                  {act.date && (
                                    <span className="text-[13px] text-slate-500 flex items-center gap-1">
                                      <CalendarDays className="w-3 h-3 text-slate-400 shrink-0" />
                                      <span className="truncate">{act.date}</span>
                                    </span>
                                  )}
                                  {remainingSeats !== null && (
                                    <span
                                      className={`text-xs font-extrabold px-2 py-0.5 rounded shrink-0 border ${
                                        remainingSeats === 0
                                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                                          : remainingSeats <= 10
                                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                                            : 'bg-slate-50 text-slate-600 border-slate-200'
                                      }`}
                                    >
                                      {remainingSeats === 0 ? 'ที่นั่งเต็มแล้ว' : `เหลือ ${remainingSeats} ที่นั่ง`}
                                    </span>
                                  )}
                                </div>
                                <h4 className="text-sm font-extrabold leading-snug text-slate-900">{act.name || id}</h4>
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0">
                                <span className="text-sm font-extrabold text-slate-700">
                                  {price > 0 ? `${price.toLocaleString()} บาท` : 'ฟรี'}
                                </span>
                                <div
                                  className={`w-5 h-5 sm:w-6 sm:h-6 rounded-full flex items-center justify-center ${
                                    isSelected ? 'bg-brand-600 text-white' : 'border border-slate-300 bg-white'
                                  }`}
                                >
                                  {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                                </div>
                              </div>
                            </button>

                            {/* รูปแบบการเข้าร่วมของหลักสูตรนี้: รูปแบบที่ไม่ได้เปิดเป็นสีเทาและกดไม่ได้ */}
                            {isSelected && (
                              <div className="px-3 sm:px-4 pb-3 sm:pb-4 pt-2.5 border-t border-brand-200/70">
                                <p className="text-xs font-bold text-slate-500 mb-1.5">รูปแบบการเข้าร่วม</p>
                                <div className="grid grid-cols-2 gap-2 sm:gap-3">
                                  {([
                                    { value: 'onsite' as const, Icon: MapPin, label: 'เข้าร่วมที่งาน' },
                                    { value: 'online' as const, Icon: Monitor, label: 'เข้าร่วมออนไลน์' },
                                  ]).map(({ value, Icon, label }) => {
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
                                          if (selectable) setAdminRegData({ ...adminRegData, attendanceType: value });
                                        }}
                                        className={`py-2 px-3 sm:px-4 rounded-xl border text-sm font-bold transition-all flex items-center justify-center gap-2 min-h-[42px] ${
                                          !allowed
                                            ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-60'
                                            : active
                                              ? `bg-white border-brand-600 text-brand-600 ring-1 ring-brand-600/30 font-black ${selectable ? 'cursor-pointer' : 'cursor-default'}`
                                              : 'bg-white border-slate-200 hover:border-slate-300 text-slate-600 font-medium cursor-pointer'
                                        }`}
                                      >
                                        <Icon className="w-4 h-4 shrink-0" />
                                        <span className="truncate">{label}</span>
                                        {value === 'online' && onlineBlocked && (
                                          <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-500 shrink-0">
                                            เฉพาะสมาชิก
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                                {(fmt !== 'both' || onlineBlocked) && (
                                  <p className="mt-2 flex items-start gap-1.5 text-[13px] font-semibold text-slate-600 leading-relaxed text-pretty">
                                    <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" />
                                    <span>
                                      {fmt !== 'both'
                                        ? `${act.name || id} เปิดเฉพาะ${formatLabel(fmt, 'th')}`
                                        : `${act.name || id} เข้าร่วมออนไลน์ได้เฉพาะสมาชิกสถานะปกติ กรอกเลขสมาชิกเพื่อเลือกออนไลน์`}
                                    </span>
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {adminRegSelectedActs.filter((a) => configuredProgramFormat(a) === 'both').length > 1 && (
                        <p className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-sky-50 border border-sky-200 text-[13px] font-semibold text-sky-900 leading-relaxed">
                          หลักสูตรที่เลือกได้ทั้งสองแบบจะใช้รูปแบบเดียวกัน
                        </p>
                      )}
                      <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-sm font-bold text-slate-600">ยอดชำระรวม</span>
                        <span className="text-base font-extrabold text-brand-600">
                          {adminRegData.isFree && adminRegFullTotal > 0 && (
                            <span className="mr-2 text-xs font-bold text-slate-400 line-through">
                              {adminRegFullTotal.toLocaleString()} บาท
                            </span>
                          )}
                          {adminRegData.isFree ? 'ฟรี' : `${adminRegTotal.toLocaleString()} บาท`}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* ลงเกินจำนวนที่นั่ง: รายการพิเศษที่แอดมินเพิ่มเอง ไม่ตรวจที่นั่งคงเหลือของเวิร์กช็อป */}
                {adminRegHasLimitedSelection && (
                  <label
                    className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                      adminRegData.overrideSeatLimit
                        ? 'bg-amber-50/80 border-amber-300'
                        : adminRegFullSelected.length > 0
                        ? 'bg-rose-50/80 border-rose-300'
                        : 'bg-slate-50/80 border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={adminRegData.overrideSeatLimit}
                      onChange={(e) => setAdminRegData({ ...adminRegData, overrideSeatLimit: e.target.checked })}
                      className="mt-0.5 w-4 h-4 accent-amber-600 cursor-pointer"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-slate-800">ลงเกินจำนวนที่นั่ง</span>
                      <span className="block text-[11px] text-slate-500">
                        {adminRegFullSelected.length > 0 && !adminRegData.overrideSeatLimit
                          ? `${adminRegFullSelected.map((a) => a.name || a.id).join(', ')} ที่นั่งเต็มแล้ว เลือกข้อนี้เพื่อลงเป็นรายการพิเศษเกินจำนวนที่นั่ง`
                          : 'สำหรับรายการพิเศษที่ได้รับอนุญาต ระบบจะไม่ตรวจที่นั่งคงเหลือของเวิร์กช็อปที่เลือก'}
                      </span>
                    </span>
                  </label>
                )}

                {/* ลงทะเบียนฟรี: ไม่มีค่าใช้จ่าย ไม่ต้องแนบสลิป และถือว่าชำระแล้ว */}
                <label
                  className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                    adminRegData.isFree ? 'bg-emerald-50/80 border-emerald-300' : 'bg-slate-50/80 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={adminRegData.isFree}
                    onChange={(e) => {
                      const isFree = e.target.checked;
                      setAdminRegData({ ...adminRegData, isFree });
                      if (isFree) {
                        setSlipFile(null);
                        setSlipPreview(null);
                        if (slipInputRef.current) slipInputRef.current.value = '';
                      }
                    }}
                    className="mt-0.5 w-4 h-4 accent-emerald-600 cursor-pointer"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-bold text-slate-800">ลงทะเบียนฟรี</span>
                    <span className="block text-[11px] text-slate-500">
                      ไม่มีค่าใช้จ่าย ไม่ต้องแนบสลิป และบันทึกเป็นลงทะเบียนสำเร็จทันที
                    </span>
                  </span>
                </label>

                {/* ชำระภายหลัง: ยังไม่ต้องแนบสลิป */}
                {!adminRegData.isFree && adminRegData.paymentStatus === 'pay_later' && (
                  <div className="flex items-start gap-2.5 p-3 rounded-xl border bg-rose-50/70 border-rose-200">
                    <Clock className="w-4 h-4 text-rose-600 mt-0.5 shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-rose-700">ชำระภายหลัง</span>
                      <span className="block text-[11px] text-slate-600">
                        ยังไม่ต้องแนบสลิป ระบบบันทึกเป็นลงทะเบียนแล้ว รอชำระเงิน แนบสลิปภายหลังได้ที่เมนูตรวจสอบสลิป
                      </span>
                    </span>
                  </div>
                )}

                {/* อัพโหลดสลิปการชำระเงิน */}
                {!adminRegData.isFree && adminRegData.paymentStatus !== 'pay_later' && (
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">สลิปหลักฐานการชำระเงิน</label>
                  <div
                    className={`relative rounded-xl border-2 border-dashed transition p-4 ${
                      slipFile
                        ? 'border-emerald-300 bg-emerald-50/40'
                        : 'border-slate-300 bg-slate-50/60 hover:border-brand-600/40 hover:bg-blue-50/30'
                    }`}
                    onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleSlipFileChange(file);
                    }}
                  >
                    {slipFile ? (
                      <div className="flex items-center gap-3">
                        {slipPreview ? (
                          <img
                            src={slipPreview}
                            alt="ตัวอย่างสลิป"
                            className="w-16 h-16 object-cover rounded-lg border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                            <ImageIcon className="w-6 h-6 text-slate-400" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-bold text-slate-800 truncate">{slipFile.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {(slipFile.size / 1024).toFixed(0)} KB
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => { setSlipFile(null); setSlipPreview(null); if (slipInputRef.current) slipInputRef.current.value = ''; }}
                          className="p-1.5 rounded-lg text-rose-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
                          title="ลบสลิป"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => slipInputRef.current?.click()}
                        className="w-full flex flex-col items-center gap-1.5 cursor-pointer text-center"
                      >
                        <Upload className="w-7 h-7 text-slate-400" />
                        <span className="text-xs font-bold text-slate-600">คลิกเพื่อเลือกไฟล์ หรือลากไฟล์มาวางที่นี่</span>
                        <span className="text-[11px] text-slate-400">รองรับ JPG, PNG, WEBP, PDF ขนาดไม่เกิน 10 MB</span>
                      </button>
                    )}
                    <input
                      ref={slipInputRef}
                      type="file"
                      accept="image/*,.pdf"
                      className="hidden"
                      onChange={(e) => handleSlipFileChange(e.target.files?.[0] || null)}
                    />
                  </div>
                  {isUploading && (
                    <div className="flex items-center gap-2 text-xs text-brand-600 font-bold">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>กำลังอัพโหลดสลิป...</span>
                    </div>
                  )}
                </div>
                )}

                <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  {adminRegData.isFree ? (
                    <span className="text-xs font-bold text-emerald-700">{paymentGroupLabel('paid')}</span>
                  ) : (
                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="paymentStatus"
                        checked={adminRegData.paymentStatus === 'paid'}
                        onChange={() => setAdminRegData({ ...adminRegData, paymentStatus: 'paid' })}
                        className="accent-brand-600"
                      />
                      <span className="text-xs font-bold text-emerald-700">{paymentGroupLabel('paid')}</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="paymentStatus"
                        checked={adminRegData.paymentStatus === 'pending'}
                        onChange={() => setAdminRegData({ ...adminRegData, paymentStatus: 'pending' })}
                        className="accent-brand-600"
                      />
                      <span className="text-xs font-bold text-amber-700">{paymentGroupLabel('pending')}</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="radio"
                        name="paymentStatus"
                        checked={adminRegData.paymentStatus === 'pay_later'}
                        onChange={() => {
                          setAdminRegData({ ...adminRegData, paymentStatus: 'pay_later' });
                          setSlipFile(null);
                          setSlipPreview(null);
                          if (slipInputRef.current) slipInputRef.current.value = '';
                        }}
                        className="accent-brand-600"
                      />
                      <span className="text-xs font-bold text-rose-700">ชำระภายหลัง</span>
                    </label>
                  </div>
                  )}

                  <label className="flex items-center gap-2 cursor-pointer bg-blue-50/80 px-3 py-1.5 rounded-xl border border-blue-200/60">
                    <input
                      type="checkbox"
                      checked={adminRegData.checkInNow}
                      onChange={(e) => setAdminRegData({ ...adminRegData, checkInNow: e.target.checked })}
                      className="rounded accent-brand-600 w-4 h-4"
                    />
                    <span className="text-xs font-bold text-brand-600">เช็คอินเข้างานทันที</span>
                  </label>
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => { setIsAddModalOpen(false); setSlipFile(null); setSlipPreview(null); }}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs sm:text-sm cursor-pointer"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || isUploading}
                    className="px-5 py-2.5 rounded-xl bg-cta text-white font-bold text-xs sm:text-sm shadow-md shadow-brand-600/20 transition cursor-pointer flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>กำลังบันทึก...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4 text-blossom-300" />
                        <span>บันทึกการลงทะเบียน</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}

/* ─── ตัวเลขแยกรายโปรแกรมภายในการ์ดสถิติ ─── */
function ProgramBreakdown({
  rows,
}: {
  rows: Array<{ id: string; name: string; value: string; bar?: number }>;
}) {
  if (rows.length === 0) return null;
  return (
    <ul className="mt-3 pt-2.5 border-t border-slate-100 space-y-1.5">
      {rows.map((r) => (
        <li key={r.id} className="text-[11px] leading-tight">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-slate-500 font-medium truncate" title={r.name}>
              {r.name}
            </span>
            <span className="shrink-0 font-extrabold text-slate-800 tabular-nums">{r.value}</span>
          </div>
          {r.bar !== undefined && (
            <div className="w-full bg-slate-100 rounded-full h-1 overflow-hidden mt-1">
              <div className="h-full bg-violet-500 rounded-full transition-all duration-500" style={{ width: `${r.bar}%` }} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
