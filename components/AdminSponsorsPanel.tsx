'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AdminPageHeader, HeaderButton, HeaderTabs } from '@/components/admin/AdminPageHeader';
import { invalidateSystemCompanies } from '@/components/admin/useSystemCompanies';
import { DEFAULT_TIER_QUOTAS, sponsorMeetingView, tierWeight, type SponsorTier, type TierQuotas } from '@/lib/sponsorTier';
import { SponsorTierSettings, fetchTierSettings } from '@/components/admin/SponsorTierSettings';
import { Btn, IconBtn, EmptyState, StatGrid, StatCard, Toolbar, SearchInput, Segmented, SortSelect, FilterSelect } from '@/components/admin/ui';
import { sortCountDesc, sortCustom, sortNameAsc, sortNewest, timeOf, useListSort } from '@/lib/listSort';
import {
  Building2,
  ChevronDown,
  Users,
  Ticket,
  Plus,
  PlusCircle,
  Filter,
  CheckCircle2,
  AlertCircle,
  RotateCw,
  History,
  Copy,
  Check,
  Mail,
  Calendar,
  Sparkles,
  CalendarDays,
  ShieldCheck,
  ChevronRight,
  Eye,
  X,
  Award,
  Crown,
  Medal,
  Pencil,
  Trash2,
  MoreVertical,
  SlidersHorizontal,
  ToggleLeft,
  ToggleRight,
  AlertTriangle,
  Layers,
  FileSpreadsheet,
  Tag,
  Power,
  TrendingUp,
  UserCheck,
  FileCheck2,
  KeyRound,
} from 'lucide-react';
import { createPortal } from 'react-dom';
import { BrandPagination, usePagedList } from '@/components/ui/brand';
import { CouponModal, CouponItem } from '@/components/CouponModal';
import { CouponUsagesModal } from '@/components/CouponUsagesModal';
import { SponsorCouponHistoryModal } from '@/components/SponsorCouponHistoryModal';
import { PaginationControls } from '@/components/PaginationControls';
import { AdminCompanyMemberModal } from '@/components/AdminCompanyMemberModal';
import SponsorRegistrationsSheet from '@/components/admin/SponsorRegistrationsSheet';

import { deriveRegistrationStatus, registrationStatusBadge, registrationStatusLabel } from '@/lib/registrationStatus';
import { COUPON_STATUS_LABEL, couponStatusOf } from '@/lib/statusLabels';
interface SponsorQuota {
  id?: string;
  sponsor_id?: string;
  meeting_id: string;
  tier?: string | null;
  quota_seats: number;
  used_seats?: number;
  meeting?: {
    meeting_id: string;
    meeting_name: string;
    meeting_date?: string;
  };
}

interface SponsorItem {
  id: string;
  name: string;
  /** ระดับของการประชุมล่าสุดที่กำหนด (sponsors.tier) ระดับรายการประชุมดูที่ quotas */
  tier: SponsorTier;
  contact_name?: string | null;
  contact_email: string;
  is_active: boolean;
  total_allocated_quota: number;
  total_used_seats: number;
  total_registered_members: number;
  /** จำนวนผู้ลงทะเบียนแยกตามรหัสการประชุม */
  registered_by_meeting?: Record<string, number>;
  quotas?: SponsorQuota[];
}

/** แถวในตารางบริษัท: ระดับ โควต้า และประวัติของการประชุมที่เลือก */
type MeetingSponsor = Omit<SponsorItem, 'tier'> & { tier: SponsorTier | null; source: SponsorItem };

interface MeetingOption {
  id?: string;
  meeting_id?: string;
  titleTh?: string;
  meeting_name?: string;
  meeting_date?: string;
  date?: string;
  status?: string;
  activities?: any[];
}

interface AdminSponsorsPanelProps {
  meetings?: MeetingOption[];
  /** เมนูที่เปิด: coupons = จัดการคูปอง, companies = จัดการบริษัท (บริษัท และประวัติการลงทะเบียน) */
  section?: 'companies' | 'coupons';
  initialTab?: 'sponsors' | 'coupons' | 'history';
  /** คำสั่งที่เลือกมาจากกล่องเครื่องมือ: create-coupon | create-sponsor | company-member */
  initialAction?: string;
  onNotification?: (msg: string) => void;
}

// ค่าเริ่มต้นคงลำดับเดิมของระบบ (ระดับสปอนเซอร์ แล้วลำดับบริษัท)
const COUPON_SORTS = [
  sortCustom<CouponItem>('tier', 'ระดับสปอนเซอร์', () => 0),
  sortNewest<CouponItem>((c) => timeOf(c.created_at || c.updated_at)),
  sortNameAsc<CouponItem>((c) => c.company_name, 'ชื่อบริษัท ก–ฮ'),
  sortCountDesc<CouponItem>((c) => c.used_count, 'ใช้สิทธิ์มากสุด'),
];
const SPONSOR_SORTS = [
  sortCustom<MeetingSponsor>('tier', 'ระดับสปอนเซอร์', (a, b) => tierWeight(a.tier) - tierWeight(b.tier)),
  sortNameAsc<MeetingSponsor>((sp) => sp.name, 'ชื่อบริษัท ก–ฮ'),
  sortCountDesc<MeetingSponsor>((sp) => sp.total_allocated_quota, 'โควต้ามากสุด'),
  sortCountDesc<MeetingSponsor>((sp) => sp.total_used_seats, 'ใช้สิทธิ์มากสุด', 'used-desc'),
];

export default function AdminSponsorsPanel({
  meetings: propsMeetings = [],
  section = 'companies',
  initialTab = section === 'coupons' ? 'coupons' : 'sponsors',
  initialAction,
  onNotification,
}: AdminSponsorsPanelProps) {
  // ─── Sub-Tab State: 'coupons' | 'sponsors' | 'history' ───
  const [activeSubTab, setActiveSubTab] = useState<'coupons' | 'sponsors' | 'history'>(initialTab);

  // ─── Shared States ───
  const [sponsors, setSponsors] = useState<SponsorItem[]>([]);
  const [meetings, setMeetings] = useState<MeetingOption[]>(propsMeetings);
  const [sponsorsLoading, setSponsorsLoading] = useState(true);
  const [sponsorSearch, setSponsorSearch] = useState('');
  const [selectedTier, setSelectedTier] = useState<string>('all');
  const [copiedCouponCode, setCopiedCouponCode] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // ─── Coupon Tab States ───
  const [coupons, setCoupons] = useState<CouponItem[]>([]);
  const [couponsLoading, setCouponsLoading] = useState(true);
  // ว่าง = ยังไม่รู้รอบล่าสุด รอโหลดรายการประชุมก่อนค่อยดึงคูปอง
  const [selectedCouponMeeting, setSelectedCouponMeeting] = useState<string>('');
  const couponRequestRef = useRef(0);
  const [couponSearchQuery, setCouponSearchQuery] = useState<string>('');
  const [couponPage, setCouponPage] = useState(1);
  const [couponPageSize, setCouponPageSize] = useState(10);

  // Coupon Modals
  const [couponModalOpen, setCouponModalOpen] = useState(initialAction === 'create-coupon');
  const [couponToEdit, setCouponToEdit] = useState<CouponItem | null>(null);
  const [couponPrefilledCompany, setCouponPrefilledCompany] = useState<string>('');
  const [couponUsagesModalOpen, setCouponUsagesModalOpen] = useState(false);
  const [selectedCouponForUsages, setSelectedCouponForUsages] = useState<CouponItem | null>(null);

  // ─── Sponsor Modals (History, Add, Edit, Delete) ───
  const [historyModalOpen, setHistoryModalOpen] = useState(false);
  const [selectedSponsorForHistory, setSelectedSponsorForHistory] = useState<SponsorItem | null>(null);
  const [historyList, setHistoryList] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [addSponsorOpen, setAddSponsorOpen] = useState(initialAction === 'create-sponsor');
  const [companyMemberOpen, setCompanyMemberOpen] = useState(initialAction === 'company-member');
  const [newSponsorForm, setNewSponsorForm] = useState({
    name: '',
    tier: '' as SponsorTier | '',
    contactEmail: '',
    contactName: '',
    meetingId: '',
    initialQuota: '0',
  });
  const [addingSponsor, setAddingSponsor] = useState(false);
  const [addSponsorError, setAddSponsorError] = useState('');

  const [editSponsorOpen, setEditSponsorOpen] = useState(false);
  const [editingSponsor, setEditingSponsor] = useState<SponsorItem | null>(null);
  const [editSponsorForm, setEditSponsorForm] = useState({
    id: '',
    name: '',
    tier: '' as SponsorTier | '',
    contactEmail: '',
    contactName: '',
    isActive: true,
    meetingId: '',
    quotaSeats: '0',
  });
  const [savingEdit, setSavingEdit] = useState(false);
  const [editSponsorError, setEditSponsorError] = useState('');

  const [deleteSponsorOpen, setDeleteSponsorOpen] = useState(false);
  const [sponsorToDelete, setSponsorToDelete] = useState<SponsorItem | null>(null);
  const [deletingSponsor, setDeletingSponsor] = useState(false);

  // ─── Temporary Login Code (สำหรับบริษัทที่หาอีเมล OTP ไม่เจอ) ───
  const [tempCodeSponsor, setTempCodeSponsor] = useState<SponsorItem | null>(null);
  const [tempCodeResult, setTempCodeResult] = useState<{ code: string; email: string; expiresAt: string } | null>(null);
  const [issuingTempCode, setIssuingTempCode] = useState(false);
  const [tempCodeError, setTempCodeError] = useState('');
  const [tempCodeCopied, setTempCodeCopied] = useState(false);

  // ─── Sponsor Coupon History Modal ───
  const [sponsorCouponHistoryOpen, setSponsorCouponHistoryOpen] = useState(false);
  const [selectedSponsorForCoupons, setSelectedSponsorForCoupons] = useState<{
    name: string;
    tier?: string;
    coupons: CouponItem[];
  } | null>(null);


  // SSR Mounted
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ text, type });
    if (onNotification) onNotification(text);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // รอบที่ยังไม่จัด (upcoming) ขึ้นก่อน นอกนั้นคงลำดับจาก API (ใหม่สุดก่อน)
  const sortedMeetings = useMemo(() => {
    return [...meetings].sort((a, b) => {
      const isUpcomingA = a.status === 'upcoming';
      const isUpcomingB = b.status === 'upcoming';
      if (isUpcomingA && !isUpcomingB) return -1;
      if (!isUpcomingA && isUpcomingB) return 1;
      return 0;
    });
  }, [meetings]);

  const handleOpenTempCode = (sponsor: SponsorItem) => {
    setTempCodeSponsor(sponsor);
    setTempCodeResult(null);
    setTempCodeError('');
    setTempCodeCopied(false);
  };

  const handleIssueTempCode = async () => {
    if (!tempCodeSponsor) return;
    setIssuingTempCode(true);
    setTempCodeError('');
    setTempCodeCopied(false);
    try {
      const res = await fetch(`/api/admin/sponsors/${tempCodeSponsor.id}/temp-code`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setTempCodeError(data.error || 'ไม่สามารถออกรหัสผ่านชั่วคราวได้');
        return;
      }
      setTempCodeResult({ code: data.code, email: data.email, expiresAt: data.expiresAt });
    } catch {
      setTempCodeError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    } finally {
      setIssuingTempCode(false);
    }
  };

  const handleCopyTempCode = () => {
    if (!tempCodeResult) return;
    navigator.clipboard.writeText(tempCodeResult.code);
    setTempCodeCopied(true);
    setTimeout(() => setTempCodeCopied(false), 2000);
  };

  // ─── Fetch Meetings List ───
  const fetchMeetings = useCallback(async () => {
    try {
      const res = await fetch('/api/meetings?limit=50');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const mapped = json.data.map((m: any) => ({
          id: m.meeting_id || m.id,
          meeting_id: m.meeting_id || m.id,
          meeting_name: m.meeting_name || m.titleTh,
          titleTh: m.titleTh || m.meeting_name,
          meeting_date: m.meeting_date || m.date,
          date: m.date || m.meeting_date,
          status: m.status,
          activities: m.activities,
        }));
        setMeetings(mapped);
        const latestMId = mapped[0]?.meeting_id || '';
        setSelectedCouponMeeting(latestMId || 'all');
        // ไม่ทับงานที่แอดมินเลือกไว้แล้ว (เปิดฟอร์มจากกล่องเครื่องมือได้ก่อนรายการงานโหลดเสร็จ เคยทำให้บริษัทผูกผิดงาน)
        setNewSponsorForm((prev) => (prev.meetingId ? prev : { ...prev, meetingId: latestMId }));
      } else {
        setSelectedCouponMeeting('all');
      }
    } catch (err) {
      console.error('Failed to load meetings:', err);
      setSelectedCouponMeeting('all');
    }
  }, []);

  // ─── Fetch Sponsors List ───
  const fetchSponsors = async () => {
    setSponsorsLoading(true);
    try {
      const res = await fetch('/api/sponsors');
      const data = await res.json();
      if (res.ok && data.success) {
        setSponsors(data.sponsors || []);
        // เพิ่ม แก้ หรือลบบริษัทแล้ว ให้ตัวเลือกบริษัทของหน้าอื่นโหลดรายชื่อใหม่
        invalidateSystemCompanies();
      }
    } catch (err) {
      console.error('Failed to load sponsors:', err);
    } finally {
      setSponsorsLoading(false);
    }
  };

  // ─── Fetch Coupons List ───
  const fetchCoupons = async () => {
    if (!selectedCouponMeeting) return;
    // ผลของคำขอเก่า (เช่น รอบที่เลือกไว้ก่อนเปลี่ยน) ห้ามทับผลของรอบที่เลือกล่าสุด
    const requestId = ++couponRequestRef.current;
    setCouponsLoading(true);
    try {
      let url = '/api/coupons';
      const params = new URLSearchParams();
      if (selectedCouponMeeting && selectedCouponMeeting !== 'all') {
        params.append('meetingId', selectedCouponMeeting);
      }
      if (couponSearchQuery.trim()) {
        params.append('search', couponSearchQuery.trim());
      }
      if (params.toString()) {
        url += `?${params.toString()}`;
      }

      const res = await fetch(url);
      const json = await res.json();
      if (requestId !== couponRequestRef.current) return;
      if (json.success && Array.isArray(json.data)) {
        setCoupons(json.data);
      } else {
        setCoupons([]);
      }
    } catch (err) {
      console.error('Failed to load coupons:', err);
      showToast('ไม่สามารถดึงข้อมูลคูปองได้', 'error');
    } finally {
      if (requestId === couponRequestRef.current) setCouponsLoading(false);
    }
  };

  useEffect(() => {
    fetchSponsors();
    fetchMeetings();
  }, [fetchMeetings]);

  // คูปองโหลดเมื่อรู้รอบประชุมแล้ว และทุกครั้งที่เปลี่ยนรอบ
  useEffect(() => {
    fetchCoupons();
  }, [selectedCouponMeeting]);

  useEffect(() => {
    if (activeSubTab === 'sponsors') fetchSponsors();
  }, [activeSubTab]);

  // Sponsors Map for fast coupon lookup (sorted newest first)
  const couponsByCompany = useMemo(() => {
    const map = new Map<string, CouponItem[]>();
    const sorted = [...coupons].sort((a, b) => {
      const timeA = new Date(a.created_at || a.updated_at || 0).getTime();
      const timeB = new Date(b.created_at || b.updated_at || 0).getTime();
      return timeB - timeA;
    });

    for (const c of sorted) {
      const key = (c.company_name || '').toLowerCase().trim();
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(c);
    }
    return map;
  }, [coupons]);

  // Group coupons to show ONLY the latest coupon per company and meeting
  const latestCoupons = useMemo(() => {
    const latestMap = new Map<string, CouponItem>();
    
    // Sort all coupons by created_at / updated_at desc first
    const sortedByDate = [...coupons].sort((a, b) => {
      const timeA = new Date(a.created_at || a.updated_at || 0).getTime();
      const timeB = new Date(b.created_at || b.updated_at || 0).getTime();
      return timeB - timeA;
    });

    for (const c of sortedByDate) {
      const key = `${(c.company_name || '').toLowerCase().trim()}_${c.meeting_id || ''}`;
      if (!latestMap.has(key)) {
        latestMap.set(key, c);
      }
    }

    return Array.from(latestMap.values());
  }, [coupons]);

  const couponSort = useListSort('coupons', COUPON_SORTS);
  const sponsorSort = useListSort('sponsors', SPONSOR_SORTS);
  const { sort: sortCouponList } = couponSort;
  const { sort: sortSponsorList } = sponsorSort;

  // การประชุมที่ดูในตารางบริษัท (ระดับ โควต้า และประวัติผูกกับการประชุม) ไม่มีตัวเลือกทุกงาน จึงใช้รอบล่าสุดแทน
  const viewMeetingId =
    selectedCouponMeeting && selectedCouponMeeting !== 'all' ? selectedCouponMeeting : sortedMeetings[0]?.meeting_id || sortedMeetings[0]?.id || '';
  const viewMeetingName = (() => {
    const m = meetings.find((x) => (x.meeting_id || x.id) === viewMeetingId);
    return m?.meeting_name || m?.titleTh || viewMeetingId;
  })();
  const meetingSponsors = useMemo(
    () =>
      sponsors.map((sp): MeetingSponsor => {
        const view = sponsorMeetingView(sp, viewMeetingId);
        return {
          ...sp,
          tier: view.tier,
          total_allocated_quota: view.quotaSeats,
          total_used_seats: view.usedSeats,
          total_registered_members: view.registeredMembers,
          source: sp,
        };
      }),
    [sponsors, viewMeetingId]
  );

  // โควต้าเริ่มต้นของแต่ละระดับ แยกตามงานประชุม (เลือกระดับในฟอร์มบริษัทแล้วเติมโควต้าให้)
  const [tierQuotaMap, setTierQuotaMap] = useState<Record<string, TierQuotas>>({});
  const tierQuotasOf = (mId: string) => tierQuotaMap[mId] ?? DEFAULT_TIER_QUOTAS;
  const defaultSeatsFor = (mId: string, tier: SponsorTier | '') => (tier ? String(tierQuotasOf(mId)[tier]) : '0');
  const formMeetingIds = [addSponsorOpen ? newSponsorForm.meetingId : '', editSponsorOpen ? editSponsorForm.meetingId : ''].join('|');
  useEffect(() => {
    formMeetingIds
      .split('|')
      .filter((mId) => mId && !tierQuotaMap[mId])
      .forEach((mId) =>
        fetchTierSettings(mId).then((settings) => {
          if (settings) setTierQuotaMap((prev) => ({ ...prev, [mId]: settings.quotas }));
        })
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formMeetingIds]);

  // เลือกระดับจากตาราง: บันทึกทันที แล้วอัปเดตแถวโควต้าของงานนี้ในรายการ (ไม่ต้องโหลดบริษัททั้งหมดใหม่)
  const [tierSavingId, setTierSavingId] = useState<string | null>(null);
  const handleChangeTier = async (sponsor: SponsorItem, tier: SponsorTier | '') => {
    if (!viewMeetingId) return;
    setTierSavingId(sponsor.id);
    try {
      const res = await fetch('/api/admin/sponsors/tiers', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId: viewMeetingId, sponsorId: sponsor.id, tier }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error);
      setSponsors((prev) =>
        prev.map((sp) =>
          sp.id !== sponsor.id
            ? sp
            : {
                ...sp,
                quotas: [
                  ...(sp.quotas || []).filter((q) => q.meeting_id !== viewMeetingId),
                  { ...(sp.quotas || []).find((q) => q.meeting_id === viewMeetingId), ...data.quota },
                ],
              }
        )
      );
      showToast(tier ? `ตั้ง ${sponsor.name} เป็น ${tier} โควต้า ${data.quota.quota_seats} ที่นั่ง` : `ยกเลิกระดับของ ${sponsor.name} แล้ว`);
    } catch (err) {
      showToast(err instanceof Error && err.message ? err.message : 'บันทึกระดับไม่สำเร็จ', 'error');
    } finally {
      setTierSavingId(null);
    }
  };

  // Filtered Sponsors
  const filteredSponsors = useMemo(() => {
    return sortSponsorList(meetingSponsors.filter((sp) => {
      const matchesTier = selectedTier === 'all' || (selectedTier === 'none' ? !sp.tier : sp.tier === selectedTier);
      const matchesSearch =
        !sponsorSearch ||
        sp.name.toLowerCase().includes(sponsorSearch.toLowerCase()) ||
        sp.contact_email.toLowerCase().includes(sponsorSearch.toLowerCase()) ||
        (sp.contact_name && sp.contact_name.toLowerCase().includes(sponsorSearch.toLowerCase()));
      return matchesTier && matchesSearch;
    }));
  }, [meetingSponsors, selectedTier, sponsorSearch, sortSponsorList]);

  // แบ่งหน้าตารางบริษัท เริ่มที่ 10 บริษัทต่อหน้า เปลี่ยนตัวกรอง/การเรียง/งานประชุมแล้วกลับหน้า 1
  const { anchorRef: sponsorListRef, ...sponsorPager } = usePagedList(filteredSponsors, {
    pageSize: 10,
    resetKey: JSON.stringify([viewMeetingId, selectedTier, sponsorSearch, sponsorSort.sortId]),
  });

  // Sponsor & Quota Stats (ของการประชุมที่เลือก)
  const sponsorStats = useMemo(() => {
    const list = meetingSponsors;
    const total = list.length;
    const platinum = list.filter((s) => s.tier === 'Platinum').length;
    const gold = list.filter((s) => s.tier === 'Gold').length;
    const silver = list.filter((s) => s.tier === 'Silver').length;
    const none = list.filter((s) => !s.tier).length;
    const totalQuota = list.reduce((sum, s) => sum + (s.total_allocated_quota || 0), 0);
    const totalUsed = list.reduce((sum, s) => sum + (s.total_used_seats || 0), 0);
    return { total, platinum, gold, silver, none, totalQuota, totalUsed };
  }, [meetingSponsors]);

  // Coupon Stats (based on latest coupons)
  const couponStats = useMemo(() => {
    const total = latestCoupons.length;
    const active = latestCoupons.filter((c) => c.is_active).length;
    // สิทธิ์ต่อบริษัทต่อการประชุมจาก API (โควต้า หรือรวมทุกรหัสที่หมุนแล้ว) ไม่ใช่เฉพาะรหัสล่าสุด
    const totalUses = latestCoupons.reduce((sum, c) => sum + (c.used_seats ?? c.used_count ?? 0), 0);
    const maxUses = latestCoupons.reduce((sum, c) => sum + (c.quota_seats ?? c.max_uses ?? 0), 0);
    return { total, active, totalUses, maxUses };
  }, [latestCoupons]);

  // Sort latest coupons by sponsor tier and company order to match the sponsor page exactly
  const sortedCoupons = useMemo(() => {
    const sponsorMap = new Map<string, { sponsor: SponsorItem; index: number }>();
    sponsors.forEach((sp, idx) => {
      sponsorMap.set(sp.name.toLowerCase().trim(), { sponsor: sp, index: idx });
    });
    // ระดับของบริษัทในการประชุมของคูปองนั้น
    const couponTier = (c: CouponItem, sp?: { sponsor: SponsorItem }) =>
      tierWeight(sp ? sponsorMeetingView(sp.sponsor, c.meeting_id).tier : null);

    const byTier = [...latestCoupons].sort((a, b) => {
      const nameA = (a.company_name || '').toLowerCase().trim();
      const nameB = (b.company_name || '').toLowerCase().trim();

      const spA = sponsorMap.get(nameA);
      const spB = sponsorMap.get(nameB);

      const tierA = couponTier(a, spA);
      const tierB = couponTier(b, spB);

      if (tierA !== tierB) return tierA - tierB;

      const idxA = spA?.index ?? 999;
      const idxB = spB?.index ?? 999;
      if (idxA !== idxB) return idxA - idxB;

      return (a.company_name || '').localeCompare(b.company_name || '', 'th');
    });
    return sortCouponList(byTier);
  }, [latestCoupons, sponsors, sortCouponList]);

  // Paginated Coupons
  const paginatedCoupons = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(sortedCoupons.length / couponPageSize));
    const validPage = Math.min(Math.max(1, couponPage), totalPages);
    const start = (validPage - 1) * couponPageSize;
    return sortedCoupons.slice(start, start + couponPageSize);
  }, [sortedCoupons, couponPage, couponPageSize]);

  // Copy Coupon Code
  const handleCopyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCouponCode(code);
    showToast(`คัดลอกรหัสคูปอง "${code}" แล้ว`);
    setTimeout(() => setCopiedCouponCode(null), 2500);
  };

  // Toggle Coupon Active
  const handleToggleCouponActive = async (coupon: CouponItem) => {
    try {
      const res = await fetch(`/api/coupons/${coupon.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !coupon.is_active }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast(`คูปอง ${coupon.code} ${!coupon.is_active ? 'เปิดใช้งานแล้ว' : 'ปิดการใช้งานแล้ว'}`);
        fetchCoupons();
      }
    } catch (err) {
      showToast('ไม่สามารถเปลี่ยนสถานะคูปองได้', 'error');
    }
  };

  // Delete Coupon
  const handleDeleteCoupon = async (id: string, code: string) => {
    if (!window.confirm(`คุณแน่ใจหรือไม่ว่าต้องการลบรหัสคูปอง "${code}"?`)) return;
    try {
      const res = await fetch(`/api/coupons/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (res.ok && data.success) {
        showToast(`ลบคูปอง "${code}" สำเร็จ`);
        fetchCoupons();
      } else {
        showToast(data.error || 'ลบคูปองไม่สำเร็จ', 'error');
      }
    } catch (err) {
      showToast('เกิดข้อผิดพลาดในการลบคูปอง', 'error');
    }
  };

  // ─── Sponsor CRUD Handlers ───
  const handleOpenHistory = async (sponsor: SponsorItem) => {
    setSelectedSponsorForHistory(sponsor);
    setHistoryModalOpen(true);
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/sponsors/${sponsor.id}/history`);
      const data = await res.json();
      if (res.ok && data.success) {
        // แสดงเฉพาะประวัติของการประชุมที่กำลังดู
        setHistoryList((data.history || []).filter((row: { meetingId?: string }) => !viewMeetingId || row.meetingId === viewMeetingId));
      }
    } catch (err) {
      console.error('Failed to fetch history:', err);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleOpenEditSponsor = (sponsor: SponsorItem) => {
    setEditingSponsor(sponsor);
    // เปิดที่การประชุมที่กำลังดูในตาราง
    const view = sponsorMeetingView(sponsor, viewMeetingId);

    setEditSponsorForm({
      id: sponsor.id,
      name: sponsor.name,
      tier: view.tier || '',
      contactEmail: sponsor.contact_email,
      contactName: sponsor.contact_name || '',
      isActive: sponsor.is_active,
      meetingId: viewMeetingId,
      quotaSeats: String(view.quotaSeats),
    });
    setEditSponsorError('');
    setEditSponsorOpen(true);
  };

  const handleSubmitEditSponsor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editSponsorForm.name.trim() || !editSponsorForm.contactEmail.trim()) {
      setEditSponsorError('กรุณาระบุชื่อบริษัทและอีเมลตัวแทน');
      return;
    }
    setSavingEdit(true);
    setEditSponsorError('');
    try {
      const res = await fetch(`/api/sponsors/${editSponsorForm.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editSponsorForm),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setEditSponsorError(data.message || 'ไม่สามารถบันทึกการแก้ไขได้');
        return;
      }
      setEditSponsorOpen(false);
      showToast('บันทึกการแก้ไขข้อมูลบริษัทเรียบร้อยแล้ว');
      fetchSponsors();
      fetchCoupons();
    } catch (err) {
      setEditSponsorError('เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmDeleteSponsor = async () => {
    if (!sponsorToDelete) return;
    setDeletingSponsor(true);
    try {
      const res = await fetch(`/api/sponsors/${sponsorToDelete.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showToast(data.message || 'ไม่สามารถลบข้อมูลบริษัทได้', 'error');
        return;
      }
      setDeleteSponsorOpen(false);
      setSponsorToDelete(null);
      showToast(`ลบข้อมูล ${sponsorToDelete.name} เรียบร้อยแล้ว`);
      fetchSponsors();
      fetchCoupons();
    } catch (err) {
      showToast('เกิดข้อผิดพลาดในการลบข้อมูล', 'error');
    } finally {
      setDeletingSponsor(false);
    }
  };

  const handleAddSponsorSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSponsorForm.name.trim() || !newSponsorForm.contactEmail.trim()) {
      setAddSponsorError('กรุณาระบุชื่อบริษัทและอีเมลตัวแทน');
      return;
    }
    setAddingSponsor(true);
    setAddSponsorError('');
    try {
      const res = await fetch('/api/sponsors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newSponsorForm),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setAddSponsorError(data.message || 'ไม่สามารถเพิ่มบริษัทได้');
        return;
      }
      setAddSponsorOpen(false);
      const quotaNum = parseInt(newSponsorForm.initialQuota || '0', 10);
      showToast(
        quotaNum > 0
          ? `เพิ่มบริษัท ${newSponsorForm.name} และสร้างรหัสคูปองฟรี Main Program (${quotaNum} สิทธิ์) สำเร็จ`
          : `เพิ่มบริษัท ${newSponsorForm.name} เรียบร้อยแล้ว`
      );
      setNewSponsorForm({
        name: '',
        tier: '',
        contactEmail: '',
        contactName: '',
        meetingId: viewMeetingId,
        initialQuota: '0',
      });
      fetchSponsors();
      fetchCoupons();
    } catch (err) {
      setAddSponsorError('เกิดข้อผิดพลาดในการเชื่อมต่อ');
    } finally {
      setAddingSponsor(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      {/* Toast Notification (Rule 9 compliant) */}
      {mounted &&
        toastMessage &&
        createPortal(
          <div className="fixed bottom-6 right-6 z-[10000] animate-fade-in flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-2xl border bg-slate-900 text-white text-xs font-semibold backdrop-blur-md">
            {toastMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-400" />
            )}
            <span>{toastMessage.text}</span>
          </div>,
          document.body
        )}

      <AdminPageHeader
        tab={section === 'coupons' ? 'coupons' : 'sponsors'}
        description={
          section === 'coupons'
            ? 'จัดการรหัสคูปองและโควต้าสิทธิ์ฟรี ที่เชื่อมโยงกับบริษัทและรอบการประชุม'
            : 'จัดการบริษัทสปอนเซอร์ อีเมลตัวแทน โควต้า และประวัติการลงทะเบียนของบริษัท'
        }
        actions={
          // ปุ่มคำสั่งตามแท็บที่เปิดอยู่
          activeSubTab === 'coupons' ? (
            <HeaderButton
              variant="primary"
              icon={PlusCircle}
              onClick={() => {
                setCouponToEdit(null);
                setCouponPrefilledCompany('');
                setCouponModalOpen(true);
              }}
            >
              สร้างรหัสคูปองใหม่
            </HeaderButton>
          ) : activeSubTab === 'sponsors' || activeSubTab === 'history' ? (
            <>
              {activeSubTab === 'sponsors' && (
                <HeaderButton
                  variant="primary"
                  icon={Building2}
                  onClick={() => {
                    setAddSponsorError('');
                    // เพิ่มบริษัทเข้างานประชุมที่กำลังดูในตาราง
                    setNewSponsorForm((prev) => ({ ...prev, meetingId: viewMeetingId }));
                    setAddSponsorOpen(true);
                  }}
                >
                  เพิ่มบริษัท
                </HeaderButton>
              )}
              <HeaderButton icon={UserCheck} onClick={() => setCompanyMemberOpen(true)}>
                เพิ่มสมาชิกบริษัท
              </HeaderButton>
            </>
          ) : undefined
        }
      >
        {/* เมนูคูปองมีหน้าเดียว ไม่ต้องมีแท็บ */}
        {section === 'companies' && (
          <HeaderTabs
            value={activeSubTab}
            onChange={setActiveSubTab}
            options={[
              { id: 'sponsors', label: 'บริษัทสปอนเซอร์', icon: Building2, count: sponsorStats.total },
              { id: 'history', label: 'ประวัติการลงทะเบียนของบริษัท', icon: History },
            ]}
          />
        )}
      </AdminPageHeader>

      {/* ========================================================================= */}
      {/* 1. PRIMARY TAB: COUPONS & FREE QUOTAS LIST */}
      {/* ========================================================================= */}
      {activeSubTab === 'coupons' && (
        <div className="space-y-6">
          <StatGrid>
            <StatCard
              label="คูปองทั้งหมด"
              value={couponStats.total}
              unit="รหัส"
              hint={`เปิดใช้งานอยู่ ${couponStats.active} รหัส`}
              icon={Ticket}
              tone="blue"
            />
            <StatCard
              label="สิทธิ์ที่ใช้ไปแล้ว"
              value={couponStats.totalUses}
              unit="สิทธิ์"
              hint={`จากทั้งหมด ${couponStats.maxUses} สิทธิ์`}
              icon={CheckCircle2}
              tone="green"
            />
            <StatCard
              label="สิทธิ์คงเหลือ"
              value={Math.max(0, couponStats.maxUses - couponStats.totalUses)}
              unit="สิทธิ์"
              hint="พร้อมใช้ลงทะเบียน"
              icon={Sparkles}
              tone="violet"
            />
            <StatCard
              label="บริษัทสปอนเซอร์"
              value={sponsorStats.total}
              unit="บริษัท"
              hint="บริษัทในระบบทั้งหมด"
              icon={Building2}
              tone="slate"
            />
          </StatGrid>

          <Toolbar
            search={
              <SearchInput
                value={couponSearchQuery}
                onChange={(v) => {
                  setCouponSearchQuery(v);
                  setCouponPage(1);
                }}
                placeholder="ค้นหารหัสคูปอง หรือชื่อบริษัท..."
              />
            }
            sort={
              <SortSelect
                {...couponSort.sortProps}
                onChange={(v) => {
                  couponSort.setSortId(v);
                  setCouponPage(1);
                }}
              />
            }
            actions={
              <IconBtn
                icon={RotateCw}
                label="รีเฟรชข้อมูล"
                tone="blue"
                onClick={fetchCoupons}
                className={`w-10 h-10 rounded-xl ${couponsLoading ? '[&_svg]:animate-spin' : ''}`}
              />
            }
            filters={
              <FilterSelect
                value={selectedCouponMeeting}
                onChange={(v) => {
                  setSelectedCouponMeeting(v);
                  setCouponPage(1);
                }}
                icon={CalendarDays}
                label="งานประชุม"
                options={[
                  { value: 'all', label: `ทุกงานประชุม (${meetings.length})` },
                  ...sortedMeetings.map((m) => {
                    const mId = m.meeting_id || m.id || '';
                    const mName = m.meeting_name || m.titleTh || mId;
                    const isLatest = mId === (sortedMeetings[0]?.meeting_id || sortedMeetings[0]?.id);
                    return { value: mId, label: `${isLatest ? 'รอบล่าสุด · ' : ''}${mName} (${mId})` };
                  }),
                ]}
              />
            }
          />

          {/* Coupons Table */}
          <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
            {couponsLoading ? (
              <div className="py-16 text-center text-xs text-slate-500 flex items-center justify-center gap-2.5">
                <RotateCw className="w-5 h-5 animate-spin text-blue-600" />
                <span>กำลังโหลดข้อมูลคูปอง...</span>
              </div>
            ) : coupons.length === 0 ? (
              <EmptyState
                icon={Ticket}
                title="ไม่พบคูปองตามรอบการประชุมที่เลือก"
                description="สร้างรหัสคูปองใหม่เพื่อมอบสิทธิ์ให้บริษัทสปอนเซอร์"
                action={
                  <Btn
                    variant="primary"
                    icon={PlusCircle}
                    onClick={() => {
                      setCouponToEdit(null);
                      setCouponPrefilledCompany('');
                      setCouponModalOpen(true);
                    }}
                  >
                    สร้างรหัสคูปองใหม่
                  </Btn>
                }
              />
            ) : (
              <div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700 min-w-[980px]">
                    <thead className="bg-slate-50 text-slate-600 text-xs font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-3.5 px-4 whitespace-nowrap min-w-[170px]">รหัสคูปอง</th>
                        <th className="py-3.5 px-4 whitespace-nowrap min-w-[200px]">บริษัทสปอนเซอร์</th>
                        <th className="py-3.5 px-4 whitespace-nowrap min-w-[150px]">วัตถุประสงค์</th>
                        <th className="py-3.5 px-4 whitespace-nowrap min-w-[150px]">งานประชุม</th>
                        <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[110px]">ประเภทสิทธิ์</th>
                        <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[100px]">สิทธิ์การใช้</th>
                        <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[90px]">สถานะ</th>
                        <th className="py-3.5 px-4 text-right whitespace-nowrap min-w-[90px]">การจัดการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium">
                      {paginatedCoupons.map((coupon) => {
                        const isCopied = copiedCouponCode === coupon.code;
                        const isExpired = coupon.expire_date && new Date(coupon.expire_date) < new Date();
                        const isFull = coupon.used_count >= coupon.max_uses;
                        const matchingSponsor = sponsors.find(
                          (s) => s.name.toLowerCase().trim() === (coupon.company_name || '').toLowerCase().trim()
                        );
                        // ระดับของบริษัทในการประชุมของคูปองนี้
                        const couponTier = matchingSponsor ? sponsorMeetingView(matchingSponsor, coupon.meeting_id).tier : null;

                        return (
                          <tr key={coupon.id} className="hover:bg-slate-50/80 transition-colors">
                            {/* Code */}
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <div className="flex items-center gap-1.5 whitespace-nowrap">
                                <span className="font-mono font-black text-xs sm:text-sm text-brand-600 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200/80 tracking-wider whitespace-nowrap">
                                  {coupon.code}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyCode(coupon.code)}
                                  className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer shrink-0"
                                  title="คัดลอกรหัสคูปอง"
                                >
                                  {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                            </td>

                            {/* Company Name */}
                            <td className="py-3.5 px-4">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-900 text-sm whitespace-nowrap">{coupon.company_name}</span>
                                {couponTier && (
                                  <span
                                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-extrabold border whitespace-nowrap ${
                                      couponTier === 'Platinum'
                                        ? 'bg-purple-50 text-purple-700 border-purple-200'
                                        : couponTier === 'Gold'
                                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                                        : 'bg-slate-100 text-slate-700 border-slate-200'
                                    }`}
                                  >
                                    {couponTier === 'Platinum' && <Crown className="w-2.5 h-2.5 text-purple-600" />}
                                    {couponTier === 'Gold' && <Award className="w-2.5 h-2.5 text-amber-600" />}
                                    {couponTier}
                                  </span>
                                )}
                              </div>
                              {coupon.remarks && (
                                <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                                  {(() => {
                                    try {
                                      if (coupon.remarks.startsWith('{')) {
                                        const parsed = JSON.parse(coupon.remarks);
                                        const progText = parsed.allPrograms ? '🌐 ทุกโปรแกรม' : (parsed.programs?.join(', ') || '🎯 การประชุมหลัก');
                                        return `${progText}${parsed.note ? ` • ${parsed.note}` : ''}`;
                                      }
                                    } catch (e) {}
                                    return coupon.remarks;
                                  })()}
                                </div>
                              )}
                            </td>

                            {/* Scope / Purpose */}
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              {coupon.applicable_type === 'membership' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-[11px] font-bold border border-blue-200 whitespace-nowrap">
                                  🪪 สมัคร/ต่ออายุสมาชิก
                                </span>
                              ) : coupon.applicable_type === 'all' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 text-[11px] font-bold border border-purple-200 whitespace-nowrap">
                                  🌐 ทุกประเภท
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold border border-slate-200 whitespace-nowrap">
                                  🎟️ ลงทะเบียนงานประชุม
                                </span>
                              )}
                            </td>

                            {/* Meeting */}
                            <td className="py-3.5 px-4 whitespace-nowrap">
                              <span className="font-semibold text-slate-800 whitespace-nowrap">
                                {coupon.meetings?.meeting_name || coupon.meeting_id}
                              </span>
                            </td>

                            {/* Discount Type */}
                            <td className="py-3.5 px-4 text-center whitespace-nowrap">
                              {coupon.discount_type === 'free' ? (
                                <span className="inline-block px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                  🎁 ฟรี 100%
                                </span>
                              ) : (
                                <span className="inline-block px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
                                  ลด ฿{coupon.discount_value.toLocaleString()}
                                </span>
                              )}
                            </td>

                            {/* Usages */}
                            <td className="py-3.5 px-4 text-center whitespace-nowrap">
                              {(() => {
                                // API คำนวณสิทธิ์ต่อบริษัทต่อการประชุมไว้แล้ว (ไม่ใช้โควต้าของรอบอื่น)
                                const effectiveUsed = coupon.used_seats ?? coupon.used_count;
                                const effectiveQuota = coupon.quota_seats ?? coupon.max_uses;

                                return (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedCouponForUsages(coupon);
                                      setCouponUsagesModalOpen(true);
                                    }}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-800 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                                    title="ดูรายชื่อสมาชิกที่ใช้คูปองนี้"
                                  >
                                    <Users className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                    <span>{effectiveUsed} / {effectiveQuota}</span>
                                  </button>
                                );
                              })()}
                            </td>

                            {/* Status */}
                            <td className="py-3.5 px-4 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => handleToggleCouponActive(coupon)}
                                className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold border transition cursor-pointer whitespace-nowrap ${
                                  coupon.is_active && !isExpired && !isFull
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-slate-100 text-slate-500 border-slate-200'
                                }`}
                              >
                                {COUPON_STATUS_LABEL[couponStatusOf({ isFull, isExpired: Boolean(isExpired), isActive: coupon.is_active })]}
                              </button>
                            </td>

                            {/* Actions */}
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5 justify-end">
                                <IconBtn
                                  icon={History}
                                  label="ดูประวัติรหัสคูปองของบริษัทนี้"
                                  tone="blue"
                                  onClick={() => {
                                    const compCoupons = couponsByCompany.get((coupon.company_name || '').toLowerCase().trim()) || [coupon];
                                    setSelectedSponsorForCoupons({
                                      name: coupon.company_name,
                                      tier: couponTier ?? undefined,
                                      coupons: compCoupons,
                                    });
                                    setSponsorCouponHistoryOpen(true);
                                  }}
                                />
                                <IconBtn
                                  icon={Pencil}
                                  label="แก้ไขคูปอง"
                                  tone="amber"
                                  onClick={() => {
                                    setCouponToEdit(coupon);
                                    setCouponModalOpen(true);
                                  }}
                                />
                                <IconBtn icon={Trash2} label="ลบคูปอง" tone="rose" onClick={() => handleDeleteCoupon(coupon.id, coupon.code)} />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination */}
                {/* นับจากรายการที่แสดงจริง (คูปองล่าสุดของแต่ละบริษัท) ไม่ใช่คูปองทั้งหมดที่เคยออก */}
                {sortedCoupons.length > 5 && (
                  <div className="border-t border-slate-100">
                    <PaginationControls
                      currentPage={couponPage}
                      pageSize={couponPageSize}
                      totalItems={sortedCoupons.length}
                      onPageChange={setCouponPage}
                      onPageSizeChange={setCouponPageSize}
                      itemLabel="คูปอง"
                      className="rounded-none border-0 bg-slate-50/70 px-4 sm:px-6 py-4"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. SUB-TAB: CORPORATE SPONSORS (TIER & QUOTA OVERVIEW) */}
      {/* ========================================================================= */}
      {activeSubTab === 'sponsors' && (
        <div className="space-y-6">
          {viewMeetingId && (
            <SponsorTierSettings
              meetingId={viewMeetingId}
              meetingName={viewMeetingName}
              onSaved={(quotas) => setTierQuotaMap((prev) => ({ ...prev, [viewMeetingId]: quotas }))}
              onCopied={fetchSponsors}
              notify={showToast}
            />
          )}
          <StatGrid>
            <StatCard
              label="บริษัททั้งหมด"
              value={sponsorStats.total}
              unit="บริษัท"
              icon={Building2}
              tone="blue"
              active={selectedTier === 'all'}
              onClick={() => setSelectedTier('all')}
            />
            <StatCard
              label="ระดับ Platinum"
              value={sponsorStats.platinum}
              unit="บริษัท"
              hint={`โควต้าเริ่มต้น ${tierQuotasOf(viewMeetingId).Platinum} ที่นั่ง`}
              icon={Crown}
              tone="violet"
              active={selectedTier === 'Platinum'}
              onClick={() => setSelectedTier(selectedTier === 'Platinum' ? 'all' : 'Platinum')}
            />
            <StatCard
              label="ระดับ Gold"
              value={sponsorStats.gold}
              unit="บริษัท"
              hint={`โควต้าเริ่มต้น ${tierQuotasOf(viewMeetingId).Gold} ที่นั่ง`}
              icon={Award}
              tone="amber"
              active={selectedTier === 'Gold'}
              onClick={() => setSelectedTier(selectedTier === 'Gold' ? 'all' : 'Gold')}
            />
            <StatCard
              label="โควต้าที่ใช้ไป"
              value={sponsorStats.totalUsed}
              unit={`/ ${sponsorStats.totalQuota} สิทธิ์`}
              hint={`คงเหลือ ${Math.max(0, sponsorStats.totalQuota - sponsorStats.totalUsed)} สิทธิ์`}
              icon={Ticket}
              tone="green"
            >
              <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden mt-2.5">
                <div
                  className="h-full bg-emerald-500 rounded-full"
                  style={{ width: `${sponsorStats.totalQuota > 0 ? Math.min(100, Math.round((sponsorStats.totalUsed / sponsorStats.totalQuota) * 100)) : 0}%` }}
                />
              </div>
            </StatCard>
          </StatGrid>

          <Toolbar
            search={<SearchInput value={sponsorSearch} onChange={setSponsorSearch} placeholder="ค้นหาชื่อบริษัท, ผู้ประสานงาน, หรืออีเมล..." />}
            sort={<SortSelect {...sponsorSort.sortProps} />}
            actions={
              <IconBtn
                icon={RotateCw}
                label="รีเฟรชข้อมูล"
                tone="blue"
                onClick={fetchSponsors}
                className={`w-10 h-10 rounded-xl ${sponsorsLoading ? '[&_svg]:animate-spin' : ''}`}
              />
            }
            filters={
              <>
                {/* ระดับ โควต้า และประวัติในตาราง เป็นของงานประชุมที่เลือก */}
                <FilterSelect
                  value={viewMeetingId}
                  onChange={setSelectedCouponMeeting}
                  icon={CalendarDays}
                  label="งานประชุม"
                  options={sortedMeetings.map((m, i) => {
                    const mId = m.meeting_id || m.id || '';
                    const mName = m.meeting_name || m.titleTh || mId;
                    return { value: mId, label: `${i === 0 ? 'รอบล่าสุด · ' : ''}${mName} (${mId})` };
                  })}
                />
                <Segmented
                  value={selectedTier}
                  onChange={setSelectedTier}
                  options={[
                    { id: 'all', label: 'ทั้งหมด', count: sponsorStats.total },
                    { id: 'Platinum', label: 'Platinum', count: sponsorStats.platinum },
                    { id: 'Gold', label: 'Gold', count: sponsorStats.gold },
                    { id: 'Silver', label: 'Silver', count: sponsorStats.silver },
                    { id: 'none', label: 'ยังไม่กำหนด', count: sponsorStats.none },
                  ]}
                />
              </>
            }
          />

          {/* Sponsors Table */}
          <div ref={sponsorListRef} className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-xs">
            {sponsorsLoading ? (
              <div className="py-16 text-center text-xs text-slate-500 flex items-center justify-center gap-2.5">
                <RotateCw className="w-5 h-5 animate-spin text-blue-600" />
                <span>กำลังโหลดรายชื่อบริษัทสปอนเซอร์...</span>
              </div>
            ) : filteredSponsors.length === 0 ? (
              <EmptyState icon={Building2} title="ไม่พบบริษัทสปอนเซอร์ตามเงื่อนไขที่ค้นหา" description="ลองเปลี่ยนคำค้นหาหรือระดับสปอนเซอร์" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs text-slate-700 min-w-[900px]">
                  <thead className="bg-slate-50 text-slate-600 text-xs font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-3.5 px-4 whitespace-nowrap min-w-[130px]">ระดับสปอนเซอร์</th>
                      <th className="py-3.5 px-4 whitespace-nowrap min-w-[180px]">ชื่อบริษัท</th>
                      <th className="py-3.5 px-4 whitespace-nowrap min-w-[200px]">รหัสคูปองฟรีที่ผูกอยู่</th>
                      <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[100px]">โควต้าสิทธิ์</th>
                      <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[100px]">ใช้ไปแล้ว</th>
                      <th className="py-3.5 px-4 text-center whitespace-nowrap min-w-[110px]">ประวัติสมาชิก</th>
                      <th className="py-3.5 px-4 text-right whitespace-nowrap min-w-[90px]">การจัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium">
                    {sponsorPager.pageItems.map((sp) => {
                      const tierBadgeStyle =
                        sp.tier === 'Platinum'
                          ? 'bg-purple-50 text-purple-700 border-purple-200'
                          : sp.tier === 'Gold'
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : sp.tier === 'Silver'
                          ? 'bg-slate-100 text-slate-700 border-slate-200'
                          : 'bg-white text-slate-400 border-dashed border-slate-300';

                      const matchingCoupons = couponsByCompany.get(sp.name.toLowerCase().trim()) || [];

                      return (
                        <tr key={sp.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            {/* เลือกระดับในงานที่ดูอยู่ บันทึกทันที โควต้าเป็นค่าเริ่มต้นของระดับ */}
                            <div className="relative inline-flex items-center">
                              <select
                                value={sp.tier || ''}
                                disabled={tierSavingId === sp.id}
                                onChange={(e) => handleChangeTier(sp.source, e.target.value as SponsorTier | '')}
                                aria-label={`ระดับสปอนเซอร์ของ ${sp.name}`}
                                className={`appearance-none pl-2.5 pr-7 py-1 rounded-lg text-[11px] font-extrabold border cursor-pointer focus:outline-none focus:ring-2 focus:ring-brand-600/20 disabled:opacity-60 disabled:cursor-wait ${tierBadgeStyle}`}
                              >
                                <option value="">ยังไม่กำหนด</option>
                                <option value="Platinum">Platinum</option>
                                <option value="Gold">Gold</option>
                                <option value="Silver">Silver</option>
                              </select>
                              <ChevronDown className="w-3 h-3 absolute right-2 pointer-events-none opacity-70" />
                            </div>
                          </td>

                          <td className="py-3.5 px-4">
                            <div className="font-bold text-slate-900 text-sm whitespace-nowrap">{sp.name}</div>
                            {sp.contact_name && (
                              <div className="text-[11px] text-slate-500 font-normal">ผู้ติดต่อ: {sp.contact_name}</div>
                            )}
                          </td>

                          {/* Matching Latest Coupon Code */}
                          <td className="py-3.5 px-4">
                            {matchingCoupons.length > 0 ? (
                              <button
                                key={matchingCoupons[0].id}
                                type="button"
                                onClick={() => handleCopyCode(matchingCoupons[0].code)}
                                className="font-mono font-bold text-xs bg-blue-50 hover:bg-blue-100 text-brand-600 px-2.5 py-1 rounded-lg border border-blue-200 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 shadow-2xs"
                                title="คลิกเพื่อคัดลอกรหัสคูปองล่าสุดนี้"
                              >
                                <span>{matchingCoupons[0].code}</span>
                                <Copy className="w-3 h-3 text-blue-500" />
                              </button>
                            ) : (
                              <button
                                onClick={() => {
                                  setCouponToEdit(null);
                                  setCouponPrefilledCompany(sp.name);
                                  setCouponModalOpen(true);
                                }}
                                className="text-xs font-semibold text-blue-600 hover:text-blue-800 underline cursor-pointer whitespace-nowrap"
                              >
                                + สร้างคูปองให้บริษัทนี้
                              </button>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            <span className="font-bold text-sm text-slate-900">
                              {sp.total_allocated_quota || 0}
                            </span>
                            <span className="text-slate-400 ml-1 text-[11px]">สิทธิ์</span>
                          </td>

                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            <span className="font-bold text-sm text-blue-600">
                              {sp.total_used_seats || 0}
                            </span>
                            <span className="text-slate-400 ml-1 text-[11px]">คน</span>
                          </td>

                          <td className="py-3.5 px-4 text-center whitespace-nowrap">
                            <button
                              onClick={() => handleOpenHistory(sp.source)}
                              className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                              title="ดูรายชื่อสมาชิกที่บริษัทนี้เคยส่งลงทะเบียน"
                            >
                              <History className="w-3.5 h-3.5 text-blue-600" />
                              <span>{sp.total_registered_members || 0} คน</span>
                            </button>
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5 justify-end">
                              <IconBtn
                                icon={History}
                                label="ดูประวัติรหัสคูปองทั้งหมดของบริษัทนี้"
                                tone="blue"
                                onClick={() => {
                                  setSelectedSponsorForCoupons({
                                    name: sp.name,
                                    tier: sp.tier ?? undefined,
                                    coupons: matchingCoupons,
                                  });
                                  setSponsorCouponHistoryOpen(true);
                                }}
                              />
                              <IconBtn
                                icon={KeyRound}
                                label="ออกรหัสผ่านชั่วคราว กรณีตัวแทนหาอีเมลไม่เจอ"
                                tone="green"
                                onClick={() => handleOpenTempCode(sp.source)}
                              />
                              <IconBtn icon={Pencil} label="แก้ไขข้อมูลบริษัทและโควต้า" tone="amber" onClick={() => handleOpenEditSponsor(sp.source)} />
                              <IconBtn
                                icon={Trash2}
                                label="ลบข้อมูลบริษัทสปอนเซอร์"
                                tone="rose"
                                onClick={() => {
                                  setSponsorToDelete(sp.source);
                                  setDeleteSponsorOpen(true);
                                }}
                              />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {!sponsorsLoading && (
            <BrandPagination
              page={sponsorPager.page}
              pageSize={sponsorPager.pageSize}
              total={sponsorPager.total}
              setPage={sponsorPager.setPage}
              setPageSize={sponsorPager.setPageSize}
              itemLabel="บริษัท"
            />
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. SUB-TAB: ALL COMPANY REGISTRATIONS (EVERY BILL IN ONE SHEET) */}
      {/* ========================================================================= */}
      {activeSubTab === 'history' && <SponsorRegistrationsSheet sponsors={sponsors} />}


      {/* ======================================================= */}
      {/* MODAL: MEMBER HISTORY OF SPONSOR */}
      {/* ======================================================= */}
      {mounted &&
        historyModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in">
            <div className="bg-white border border-slate-200 rounded-3xl max-w-4xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
              <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-slate-50 to-blue-50/50">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center shadow-sm">
                    <History className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-slate-900">
                      รายชื่อสมาชิกที่ {selectedSponsorForHistory?.name} ส่งลงทะเบียน
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {viewMeetingName} · อีเมลตัวแทน: <span className="font-mono font-medium text-slate-700">{selectedSponsorForHistory?.contact_email}</span>
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setHistoryModalOpen(false)}
                  className="text-slate-400 hover:text-slate-600 p-2 rounded-xl hover:bg-white transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 overflow-y-auto flex-1 bg-white">
                {historyLoading ? (
                  <div className="py-12 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                    <RotateCw className="w-5 h-5 animate-spin text-blue-600" />
                    <span>กำลังโหลดประวัติสมาชิก...</span>
                  </div>
                ) : historyList.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    <Users className="w-10 h-10 text-slate-300 mx-auto mb-2" />
                    <p className="font-semibold text-slate-700">ยังไม่มีประวัติสมาชิกที่บริษัทนี้เคยส่งลงทะเบียน</p>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                    <table className="w-full text-left text-xs text-slate-700">
                      <thead className="bg-slate-50 text-slate-600 uppercase text-[10px] font-bold tracking-wider border-b border-slate-200">
                        <tr>
                          <th className="py-3 px-3.5">เลขสมาชิก</th>
                          <th className="py-3 px-3.5">ชื่อและอีเมล</th>
                          <th className="py-3 px-3.5">งานประชุม</th>
                          <th className="py-3 px-3.5">รหัส Ticket</th>
                          <th className="py-3 px-3.5">วันที่ทำรายการ</th>
                          <th className="py-3 px-3.5 text-center">สถานะ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium">
                        {historyList.map((row) => (
                          <tr key={row.id} className="hover:bg-slate-50/70">
                            <td className="py-3 px-3.5 font-mono font-bold text-blue-600">{row.memberNo}</td>
                            <td className="py-3 px-3.5">
                              <div className="font-bold text-slate-900">{row.attendeeName}</div>
                              <div className="text-[11px] text-slate-500">{row.attendeeEmail}</div>
                            </td>
                            <td className="py-3 px-3.5 text-slate-700">{row.meetingName || row.meetingId}</td>
                            <td className="py-3 px-3.5 font-mono text-amber-600 font-bold">{row.ticketCode || '-'}</td>
                            <td className="py-3 px-3.5 text-slate-500">
                              {new Date(row.registeredAt).toLocaleDateString('th-TH')}
                            </td>
                            <td className="py-3 px-3.5 text-center">
                              <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${registrationStatusBadge(row.registrationStatus || deriveRegistrationStatus({ attendanceStatus: row.attendanceStatus }))}`}>
                                {registrationStatusLabel(row.registrationStatus || deriveRegistrationStatus({ attendanceStatus: row.attendanceStatus }))}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex justify-end">
                <button
                  onClick={() => setHistoryModalOpen(false)}
                  className="px-5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer shadow-sm transition-colors"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL: ADMIN ADDS COMPANY MEMBERS (REGISTER / MEMBERSHIP) */}
      <AdminCompanyMemberModal
        isOpen={companyMemberOpen}
        onClose={() => setCompanyMemberOpen(false)}
        companies={sponsors}
        onSuccess={(msg) => {
          showToast(msg);
          fetchSponsors();
        }}
      />

      {/* ======================================================= */}
      {/* MODAL: ADD NEW SPONSOR */}
      {/* ======================================================= */}
      {mounted &&
        addSponsorOpen &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in">
            <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full shadow-2xl overflow-hidden">
              <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-slate-50 to-blue-50/50">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shadow-sm">
                    <Plus className="w-5 h-5" />
                  </div>
                  <h3 className="font-bold text-base text-slate-900">เพิ่มข้อมูลบริษัทสปอนเซอร์ใหม่</h3>
                </div>
                <button
                  onClick={() => setAddSponsorOpen(false)}
                  className="text-slate-400 hover:text-slate-600 p-2 rounded-xl hover:bg-white transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleAddSponsorSubmit} className="p-6 space-y-4 bg-white">
                {addSponsorError && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>{addSponsorError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ชื่อบริษัทสปอนเซอร์ <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={newSponsorForm.name}
                    onChange={(e) => setNewSponsorForm({ ...newSponsorForm, name: e.target.value })}
                    placeholder="ระบุชื่อบริษัทสปอนเซอร์"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-blue-500 transition-colors"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      ระดับสปอนเซอร์ในงานที่เลือก
                    </label>
                    <select
                      value={newSponsorForm.tier}
                      onChange={(e) => {
                        // เลือกระดับ = เติมโควต้าเริ่มต้นของระดับในงานที่เลือก (แก้ได้)
                        const t = e.target.value as SponsorTier | '';
                        setNewSponsorForm({ ...newSponsorForm, tier: t, initialQuota: defaultSeatsFor(newSponsorForm.meetingId, t) });
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-blue-500 transition-colors cursor-pointer"
                    >
                      <option value="">ยังไม่กำหนด</option>
                      <option value="Platinum">💎 Platinum · {tierQuotasOf(newSponsorForm.meetingId).Platinum} ที่นั่ง</option>
                      <option value="Gold">🥇 Gold · {tierQuotasOf(newSponsorForm.meetingId).Gold} ที่นั่ง</option>
                      <option value="Silver">🥈 Silver · {tierQuotasOf(newSponsorForm.meetingId).Silver} ที่นั่ง</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      จำนวนโควต้าสิทธิ์ฟรี (ที่นั่ง)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={newSponsorForm.initialQuota}
                      onChange={(e) => setNewSponsorForm({ ...newSponsorForm, initialQuota: e.target.value })}
                      placeholder="0"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-blue-500 transition-colors"
                    />
                  </div>
                </div>

                {meetings.length > 0 && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      ผูกระดับและโควต้ากับงานประชุม
                    </label>
                    <select
                      value={newSponsorForm.meetingId}
                      onChange={(e) => setNewSponsorForm({ ...newSponsorForm, meetingId: e.target.value })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-blue-500 transition-colors cursor-pointer"
                    >
                      {sortedMeetings.map((m) => {
                        const mId = m.meeting_id || m.id || '';
                        const mName = m.meeting_name || m.titleTh || mId;
                        return (
                          <option key={mId} value={mId}>
                            {mName} ({mId})
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    อีเมลตัวแทนผู้ประสานงาน <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    value={newSponsorForm.contactEmail}
                    onChange={(e) => setNewSponsorForm({ ...newSponsorForm, contactEmail: e.target.value })}
                    placeholder="youremail@example.com"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-blue-500 transition-colors"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ชื่อผู้ประสานงาน (ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    value={newSponsorForm.contactName}
                    onChange={(e) => setNewSponsorForm({ ...newSponsorForm, contactName: e.target.value })}
                    placeholder="ชื่อผู้ประสานงาน"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-blue-500 transition-colors"
                  />
                </div>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setAddSponsorOpen(false)}
                    className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer transition-colors"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={addingSponsor}
                    className="px-5 py-2 rounded-xl bg-cta text-white text-xs font-bold shadow-md shadow-blue-900/20 transition-all disabled:opacity-50 cursor-pointer"
                  >
                    {addingSponsor ? 'กำลังบันทึก...' : 'บันทึกข้อมูลบริษัท'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* ======================================================= */}
      {/* MODAL: EDIT SPONSOR */}
      {/* ======================================================= */}
      {mounted &&
        editSponsorOpen &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in">
            <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full shadow-2xl overflow-hidden">
              <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-amber-50/60 to-slate-50">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shadow-sm">
                    <Pencil className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-base text-slate-900">แก้ไขข้อมูลบริษัทสปอนเซอร์</h3>
                    <p className="text-xs text-slate-500">ID: {editSponsorForm.id}</p>
                  </div>
                </div>
                <button
                  onClick={() => setEditSponsorOpen(false)}
                  className="text-slate-400 hover:text-slate-600 p-2 rounded-xl hover:bg-white transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSubmitEditSponsor} className="p-6 space-y-4 bg-white">
                {editSponsorError && (
                  <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>{editSponsorError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ชื่อบริษัทสปอนเซอร์ <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={editSponsorForm.name}
                    onChange={(e) => setEditSponsorForm({ ...editSponsorForm, name: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-blue-500 transition-colors"
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      ระดับสปอนเซอร์ในงานที่เลือก
                    </label>
                    <select
                      value={editSponsorForm.tier}
                      onChange={(e) => {
                        // เลือกระดับ = เติมโควต้าเริ่มต้นของระดับในงานที่เลือก (แก้ได้)
                        const t = e.target.value as SponsorTier | '';
                        setEditSponsorForm({
                          ...editSponsorForm,
                          tier: t,
                          quotaSeats: t ? defaultSeatsFor(editSponsorForm.meetingId, t) : editSponsorForm.quotaSeats,
                        });
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-blue-500 transition-colors cursor-pointer"
                    >
                      <option value="">ยังไม่กำหนด</option>
                      <option value="Platinum">💎 Platinum · {tierQuotasOf(editSponsorForm.meetingId).Platinum} ที่นั่ง</option>
                      <option value="Gold">🥇 Gold · {tierQuotasOf(editSponsorForm.meetingId).Gold} ที่นั่ง</option>
                      <option value="Silver">🥈 Silver · {tierQuotasOf(editSponsorForm.meetingId).Silver} ที่นั่ง</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      สถานะการใช้งาน
                    </label>
                    <select
                      value={editSponsorForm.isActive ? 'true' : 'false'}
                      onChange={(e) => setEditSponsorForm({ ...editSponsorForm, isActive: e.target.value === 'true' })}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-blue-500 transition-colors cursor-pointer"
                    >
                      <option value="true">✅ เปิดใช้งาน</option>
                      <option value="false">🚫 ระงับการใช้งาน</option>
                    </select>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-100 space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900">
                    <Ticket className="w-4 h-4 text-blue-600" />
                    <span>ระดับและโควต้าของแต่ละงานประชุม</span>
                  </div>

                  {meetings.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          เลือกงานประชุม
                        </label>
                        <select
                          value={editSponsorForm.meetingId}
                          onChange={(e) => {
                            const mId = e.target.value;
                            // เปลี่ยนงาน = ระดับและโควต้าของงานนั้น (ยังไม่กำหนด = เริ่มใหม่)
                            const view = sponsorMeetingView(editingSponsor || {}, mId);
                            setEditSponsorForm((prev) => ({
                              ...prev,
                              meetingId: mId,
                              tier: view.tier || '',
                              quotaSeats: String(view.quotaSeats),
                            }));
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-900 text-xs focus:outline-none focus:border-blue-500"
                        >
                          {sortedMeetings.map((m) => {
                            const mId = m.meeting_id || m.id || '';
                            const mName = m.meeting_name || m.titleTh || mId;
                            return (
                              <option key={mId} value={mId}>
                                {mName} ({mId})
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          จำนวนโควต้าสิทธิ์ฟรี (ที่นั่ง)
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={editSponsorForm.quotaSeats}
                          onChange={(e) => setEditSponsorForm({ ...editSponsorForm, quotaSeats: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-slate-900 text-xs focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    อีเมลตัวแทนผู้ประสานงาน <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="email"
                    value={editSponsorForm.contactEmail}
                    onChange={(e) => setEditSponsorForm({ ...editSponsorForm, contactEmail: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-blue-500 transition-colors"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    ชื่อผู้ประสานงาน
                  </label>
                  <input
                    type="text"
                    value={editSponsorForm.contactName}
                    onChange={(e) => setEditSponsorForm({ ...editSponsorForm, contactName: e.target.value })}
                    placeholder="ชื่อผู้ประสานงาน"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-blue-500 transition-colors"
                  />
                </div>

                <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditSponsorOpen(false)}
                    className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold cursor-pointer transition-colors"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-5 py-2 rounded-xl bg-cta text-white text-xs font-bold shadow-md shadow-blue-900/20 transition-all disabled:opacity-50 cursor-pointer"
                  >
                    {savingEdit ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* ======================================================= */}
      {/* MODAL: DELETE SPONSOR CONFIRMATION */}
      {/* ======================================================= */}
      {mounted &&
        deleteSponsorOpen &&
        sponsorToDelete &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in">
            <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full shadow-2xl overflow-hidden">
              <div className="p-6 text-center space-y-4">
                <div className="w-14 h-14 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto shadow-sm">
                  <AlertTriangle className="w-7 h-7" />
                </div>

                <div>
                  <h3 className="text-lg font-black text-slate-900">
                    ยืนยันการลบข้อมูลบริษัทสปอนเซอร์?
                  </h3>
                  <p className="text-xs text-slate-500 mt-1.5">
                    คุณกำลังจะลบข้อมูลบริษัท <span className="font-bold text-slate-900">{sponsorToDelete.name}</span> ({sponsorToDelete.contact_email})
                  </p>
                </div>

                {sponsorToDelete.total_registered_members > 0 && (
                  <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-800 text-left">
                    <span className="font-bold">⚠️ หมายเหตุ:</span> บริษัทนี้มีประวัติการส่งสมาชิกลงทะเบียนแล้วจำนวน{' '}
                    <span className="font-bold text-amber-900">{sponsorToDelete.total_registered_members} คน</span>
                  </div>
                )}

                <div className="pt-2 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setDeleteSponsorOpen(false)}
                    disabled={deletingSponsor}
                    className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer transition-colors"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDeleteSponsor}
                    disabled={deletingSponsor}
                    className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-md shadow-red-600/20 transition-all disabled:opacity-50 cursor-pointer"
                  >
                    {deletingSponsor ? 'กำลังลบ...' : 'ยืนยันลบข้อมูล'}
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ======================================================= */}
      {/* MODAL: ISSUE TEMPORARY LOGIN CODE */}
      {/* ======================================================= */}
      {mounted &&
        tempCodeSponsor &&
        createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in">
            <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full shadow-2xl overflow-hidden">
              <div className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center shadow-sm shrink-0">
                      <KeyRound className="w-5 h-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-slate-900">ออกรหัสผ่านชั่วคราว</h3>
                      <p className="text-xs text-slate-500 mt-0.5">{tempCodeSponsor.name}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTempCodeSponsor(null)}
                    className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {!tempCodeResult ? (
                  <>
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1.5">
                      <p>
                        ใช้กรณีตัวแทนบริษัทหาอีเมลรหัสผ่านชั่วคราวไม่เจอ ระบบจะสร้างรหัส 6 หลักให้ผู้ดูแลแจ้งตัวแทนทางโทรศัพท์หรือ LINE
                      </p>
                      <p>
                        อีเมลที่ใช้เข้าสู่ระบบ: <span className="font-bold text-slate-900">{tempCodeSponsor.contact_email}</span>
                      </p>
                      <p className="text-amber-700">รหัสเดิมที่ยังไม่ได้ใช้ของอีเมลนี้จะถูกยกเลิก</p>
                    </div>

                    {tempCodeError && (
                      <div className="p-3 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{tempCodeError}</span>
                      </div>
                    )}

                    <div className="pt-1 flex items-center justify-end gap-3">
                      <button
                        type="button"
                        onClick={() => setTempCodeSponsor(null)}
                        disabled={issuingTempCode}
                        className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer transition-colors"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="button"
                        onClick={handleIssueTempCode}
                        disabled={issuingTempCode}
                        className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-all disabled:opacity-50 cursor-pointer"
                      >
                        {issuingTempCode ? 'กำลังออกรหัส...' : 'ออกรหัสผ่านชั่วคราว'}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-center space-y-2">
                      <p className="text-xs text-emerald-700 font-semibold">รหัสผ่านชั่วคราว</p>
                      <p className="text-4xl font-black tracking-[0.3em] text-emerald-800 font-mono">{tempCodeResult.code}</p>
                      <button
                        type="button"
                        onClick={handleCopyTempCode}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold cursor-pointer transition-colors"
                      >
                        {tempCodeCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {tempCodeCopied ? 'คัดลอกแล้ว' : 'คัดลอกรหัส'}
                      </button>
                    </div>
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 space-y-1.5">
                      <p>
                        ให้ตัวแทนกรอกอีเมล <span className="font-bold text-slate-900">{tempCodeResult.email}</span> ที่หน้าเข้าสู่ระบบ แล้วใช้รหัสนี้แทนรหัสจากอีเมล
                      </p>
                      <p>
                        ใช้ได้ 1 ครั้ง หมดอายุเวลา{' '}
                        <span className="font-bold text-slate-900">
                          {new Date(tempCodeResult.expiresAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.
                        </span>
                      </p>
                      <p className="text-amber-700">หากตัวแทนกดขอรหัสทางอีเมลใหม่ รหัสนี้จะถูกยกเลิก</p>
                    </div>
                    <div className="pt-1 flex items-center justify-end gap-3">
                      <button
                        type="button"
                        onClick={handleIssueTempCode}
                        disabled={issuingTempCode}
                        className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer transition-colors disabled:opacity-50"
                      >
                        {issuingTempCode ? 'กำลังออกรหัส...' : 'ออกรหัสใหม่'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setTempCodeSponsor(null)}
                        className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
                      >
                        เสร็จสิ้น
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ======================================================= */}
      {/* MODAL: CREATE / EDIT COUPON */}
      {/* ======================================================= */}
      <CouponModal
        isOpen={couponModalOpen}
        onClose={() => setCouponModalOpen(false)}
        couponToEdit={couponToEdit}
        meetings={sortedMeetings}
        sponsors={sponsors}
        prefilledCompanyName={couponPrefilledCompany}
        onSaveSuccess={() => {
          showToast(couponToEdit ? 'แก้ไขข้อมูลคูปองเรียบร้อยแล้ว' : 'สร้างคูปองใหม่สำเร็จ');
          fetchCoupons();
        }}
      />

      {/* ======================================================= */}
      {/* MODAL: COUPON USAGES DETAIL */}
      {/* ======================================================= */}
      <CouponUsagesModal
        isOpen={couponUsagesModalOpen}
        onClose={() => setCouponUsagesModalOpen(false)}
        coupon={selectedCouponForUsages}
        onQuotaRefunded={() => {
          fetchCoupons();
          fetchSponsors();
        }}
      />

      {/* ======================================================= */}
      {/* MODAL: SPONSOR COUPON GENERATION HISTORY */}
      {/* ======================================================= */}
      <SponsorCouponHistoryModal
        isOpen={sponsorCouponHistoryOpen}
        onClose={() => setSponsorCouponHistoryOpen(false)}
        sponsorName={selectedSponsorForCoupons?.name || ''}
        sponsorTier={selectedSponsorForCoupons?.tier}
        coupons={selectedSponsorForCoupons?.coupons || []}
        onSelectCouponForUsages={(coupon) => {
          setSelectedCouponForUsages(coupon);
          setCouponUsagesModalOpen(true);
        }}
        onEditCoupon={(coupon) => {
          setSponsorCouponHistoryOpen(false);
          setCouponToEdit(coupon);
          setCouponModalOpen(true);
        }}
        onDeleteCoupon={(couponId, couponCode) => {
          handleDeleteCoupon(couponId, couponCode);
          setSponsorCouponHistoryOpen(false);
        }}
        onQuotaRefunded={() => {
          fetchCoupons();
          fetchSponsors();
        }}
      />
    </div>
  );
}
