'use client';

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { AdminNavbar, AdminTab } from '@/components/AdminNavbar';
import { ReceiptData, groupAttendeeReceiptKey } from '@/types/receipt';
import { generateReceiptNo, DEFAULT_RECEIPT_START_SEQ } from '@/lib/receiptNumber';
import { ReceiptManagementPanel } from '@/components/ReceiptManagementPanel';
import { ReceiptModal } from '@/components/ReceiptModal';
import { MemberManagementPanel } from '@/components/MemberManagementPanel';
import { ToastNotification } from '@/components/ToastNotification';
import { MeetingEditModal } from '@/components/MeetingEditModal';
import { AdminSlipsView } from '@/components/views/AdminSlipsView';
import { AdminLoginView } from '@/components/views/AdminLoginView';
import { AdminCouponsPanel } from '@/components/AdminCouponsPanel';
import { AdminSettingsPanel } from '@/components/AdminSettingsPanel';
import { AdminEmailCenterPanel, type EmailSubTab } from '@/components/AdminEmailCenterPanel';
import AdminSponsorsPanel from '@/components/AdminSponsorsPanel';
import { TsrmLogo } from '@/components/TsrmLogo';
import { type SystemSettings, DEFAULT_SYSTEM_SETTINGS } from '@/lib/systemSettingsDefaults';
import { effectiveProgramFormat, programPrice } from '@/lib/registrationRules';

// Extracted Sub-Panels & Types
import {
  MeetingItem,
  SlipItem,
  AttendeeItem,
  MeetingPricingTiers,
  DEFAULT_PRICING_TIERS,
  isCheckedInToday,
} from '@/components/admin/types';
import { formatBangkokDate } from '@/lib/services/dailyCheckinService';
import { DashboardOverviewPanel } from '@/components/admin/DashboardOverviewPanel';
import { FormsHubPanel } from '@/components/admin/FormsHubPanel';
import { RevenueReportPanel } from '@/components/admin/RevenueReportPanel';
import { CompanyRevenuePanel } from '@/components/admin/CompanyRevenuePanel';
import { ReceiptRequestsPanel } from '@/components/admin/ReceiptRequestsPanel';
import { AddMeetingPanel } from '@/components/admin/AddMeetingPanel';
import { MeetingHistoryPanel } from '@/components/admin/MeetingHistoryPanel';
import { VerifyAttendeesPanel } from '@/components/admin/VerifyAttendeesPanel';
import { AdminCheckInResultModal, type AdminCheckInPopup } from '@/components/admin/AdminCheckInResultModal';
import { ExportHistoryPanel } from '@/components/admin/ExportHistoryPanel';
import { RegistrationHistoryPanel } from '@/components/admin/RegistrationHistoryPanel';
import { ToolsHubPanel, ToolHintBanner } from '@/components/admin/ToolsHubPanel';
import type { AdminTool } from '@/components/admin/adminToolsCatalog';
import { isGroupConferenceTicket } from '@/lib/slipKind';

export type { MeetingItem, SlipItem, AttendeeItem, MeetingPricingTiers };
export { DEFAULT_PRICING_TIERS };

const INITIAL_MEETINGS: MeetingItem[] = [];
const INITIAL_SLIPS: SlipItem[] = [];
const INITIAL_ATTENDEES: AttendeeItem[] = [];
const INITIAL_RECEIPTS: ReceiptData[] = [];

/* ─── MAIN ADMIN ROOT COMPONENT ───────────────────────────────────────────── */

const VALID_ADMIN_TABS: AdminTab[] = [
  'dashboard',
  'tools',
  'forms',
  'revenue-report',
  'company-revenue',
  'members',
  'registration-history',
  'add-meeting',
  'meeting-history',
  'sponsors',
  'coupons',
  'verify-slip',
  'verify-attendees',
  'export-history',
  'receipts',
  'receipt-requests',
  'emails',
  'settings',
];

/**
 * สลับแท็บกลับมาภายในเวลานี้ ใช้ข้อมูลที่โหลดไว้แล้ว ไม่ดึงจากฐานข้อมูลซ้ำ (รายชื่อผู้เข้าร่วมทุกรอบมีขนาดหลาย MB)
 * ยกเว้นเพิ่งออกจากแท็บที่แก้ไขข้อมูลได้เอง เช่น ตรวจสลิป ซึ่งอาจเพิ่มหรือเปลี่ยนรายชื่อ จึงดึงใหม่ทุกครั้ง
 */
const TAB_REFRESH_MS = 60 * 1000;
/** คำขอที่เพิ่งส่งไปภายในเวลานี้ถือว่าใหม่อยู่แล้ว (แผงย่อยขอรายชื่อของรอบที่เปิดก่อน effect ของหน้าจะทำงาน) */
const JUST_FETCHED_MS = 3000;
/** รีเฟรชแดชบอร์ดอัตโนมัติ: ระหว่างมีงานที่กำลังจัดถี่กว่า หลังจบงานแล้วห่างขึ้นเพื่อประหยัดปริมาณข้อมูล */
const DASHBOARD_POLL_ONGOING_MS = 3 * 60 * 1000;
const DASHBOARD_POLL_IDLE_MS = 10 * 60 * 1000;
/** ตรวจว่ามีสลิป/ผู้ลงทะเบียนใหม่ (ทุกแท็บ): ระหว่างมีงานที่กำลังจัดถี่ หลังจบงานห่างขึ้น — เรียกแค่ตัวนับ ข้อมูลน้อย */
const LIVE_POLL_ONGOING_MS = 30 * 1000;
const LIVE_POLL_IDLE_MS = 2 * 60 * 1000;
const TABS_KEEPING_DATA_FRESH: AdminTab[] = ['tools', 'dashboard', 'verify-attendees', 'export-history', 'revenue-report', 'receipts'];

/** เวลาที่ไม่ได้ใช้งานนานเกินนี้ รีเฟรชแล้วจะกลับไปเริ่มที่กล่องเครื่องมือ */
const ADMIN_RESUME_IDLE_MS = 30 * 60 * 1000;
const ADMIN_LAST_ACTIVE_KEY = 'admin_last_active_at';

/** รีเฟรชหรือย้อนกลับในแท็บเดิม ภายในเวลาที่กำหนด ให้อยู่หน้าเดิม ส่วนการเปิดใหม่เริ่มที่กล่องเครื่องมือ */
function shouldResumeAdminTab(): boolean {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (nav?.type !== 'reload' && nav?.type !== 'back_forward') return false;
    const lastActive = Number(sessionStorage.getItem(ADMIN_LAST_ACTIVE_KEY));
    return Number.isFinite(lastActive) && lastActive > 0 && Date.now() - lastActive < ADMIN_RESUME_IDLE_MS;
  } catch {
    return false;
  }
}

export default function AdminPage() {
  const [activeTab, setActiveTab] = useState<AdminTab>('tools');
  const [selectedAttendeeMeetingId, setSelectedAttendeeMeetingId] = useState<string>('default');
  const [selectedRevenueMeetingId, setSelectedRevenueMeetingId] = useState<string>('all');
  const [meetings, setMeetings] = useState<MeetingItem[]>(INITIAL_MEETINGS);
  const [slips, setSlips] = useState<SlipItem[]>(INITIAL_SLIPS);
  const [attendees, setAttendees] = useState<AttendeeItem[]>(INITIAL_ATTENDEES);
  const [receipts, setReceipts] = useState<ReceiptData[]>(INITIAL_RECEIPTS);
  const [membersCount, setMembersCount] = useState<number>(0);
  const [systemSettings, setSystemSettings] = useState<SystemSettings>(DEFAULT_SYSTEM_SETTINGS);
  /** เครื่องมือที่เลือกจากกล่องเครื่องมือ ใช้เปิดคำสั่งและแสดงคำแนะนำในหน้าปลายทาง */
  const [activeTool, setActiveTool] = useState<AdminTool | null>(null);
  const [showToolHint, setShowToolHint] = useState(false);

  const handleTabChange = useCallback((tab: AdminTab, meetingId?: string, replace = false) => {
    if (!VALID_ADMIN_TABS.includes(tab)) return;
    setActiveTab(tab);
    setActiveTool(null);
    if (meetingId) {
      if (tab === 'verify-attendees') {
        setSelectedAttendeeMeetingId(meetingId);
      } else if (tab === 'revenue-report') {
        setSelectedRevenueMeetingId(meetingId);
      }
    }

    try {
      localStorage.setItem('admin_active_tab', tab);
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      if (meetingId) {
        url.searchParams.set('meetingId', meetingId);
      } else {
        url.searchParams.delete('meetingId');
      }

      if (replace) {
        window.history.replaceState(null, '', url.toString());
      } else {
        window.history.pushState(null, '', url.toString());
      }
    } catch (err) {
      console.error('Failed to persist active tab:', err);
    }
  }, []);

  const handleNavigateTab = (tab: AdminTab, meetingId?: string) => {
    handleTabChange(tab, meetingId);
  };

  const handleOpenTool = (tool: AdminTool) => {
    handleTabChange(tool.tab);
    setActiveTool(tool);
    setShowToolHint(Boolean(tool.hint));
    window.scrollTo({ top: 0 });
  };

  // Restore tab on mount & handle browser Back/Forward (popstate)
  useEffect(() => {
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const tabParam = searchParams.get('tab') as AdminTab | null;
      const meetingIdParam = searchParams.get('meetingId');
      // เปิดหน้าผู้ดูแลใหม่ หรือรีเฟรชหลังไม่ได้ใช้งานนาน เริ่มที่กล่องเครื่องมือ (ยังเข้าสู่ระบบอยู่)
      // ยกเว้นรีเฟรชระหว่างใช้งาน หรือลิงก์ที่ระบุรายการโดยตรง เช่น ?tab=verify-slip&slipId= จากหน้าประวัติการลงทะเบียน
      const keepTab = searchParams.has('slipId') || shouldResumeAdminTab();
      const targetTab = (keepTab && tabParam && VALID_ADMIN_TABS.includes(tabParam)) ? tabParam : 'tools';

      setActiveTab(targetTab);
      if (meetingIdParam) {
        if (targetTab === 'verify-attendees') {
          setSelectedAttendeeMeetingId(meetingIdParam);
        } else if (targetTab === 'revenue-report') {
          setSelectedRevenueMeetingId(meetingIdParam);
        }
      }

      // Sync URL & localStorage to match current tab cleanly
      localStorage.setItem('admin_active_tab', targetTab);
      const url = new URL(window.location.href);
      url.searchParams.set('tab', targetTab);
      if (meetingIdParam) {
        url.searchParams.set('meetingId', meetingIdParam);
      }
      window.history.replaceState(null, '', url.toString());
    } catch (e) {
      console.error('Failed to restore active tab from URL or localStorage:', e);
    }

    const handlePopState = () => {
      try {
        const searchParams = new URLSearchParams(window.location.search);
        const tabParam = searchParams.get('tab') as AdminTab | null;
        if (tabParam && VALID_ADMIN_TABS.includes(tabParam)) {
          setActiveTab(tabParam);
          setActiveTool(null);
          const meetingIdParam = searchParams.get('meetingId');
          if (meetingIdParam) {
            if (tabParam === 'verify-attendees') setSelectedAttendeeMeetingId(meetingIdParam);
            if (tabParam === 'revenue-report') setSelectedRevenueMeetingId(meetingIdParam);
          }
        }
      } catch (e) {
        // ignore
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // บันทึกเวลาใช้งานล่าสุดของแท็บนี้ ใช้ตัดสินว่ารีเฟรชแล้วจะอยู่หน้าเดิมหรือกลับกล่องเครื่องมือ
  useEffect(() => {
    let lastWrite = 0;
    const markActive = (e?: Event) => {
      // ปุ่มรีเฟรชไม่นับเป็นการใช้งาน ไม่งั้นกด F5 หลังไม่ได้ใช้งานนานจะยังอยู่หน้าเดิม
      if (e instanceof KeyboardEvent && (e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r'))) return;
      const now = Date.now();
      if (now - lastWrite < 10000) return;
      lastWrite = now;
      try {
        sessionStorage.setItem(ADMIN_LAST_ACTIVE_KEY, String(now));
      } catch {
        // ignore
      }
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    markActive();
    events.forEach((e) => window.addEventListener(e, markActive, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, markActive));
  }, []);

  // ─── Admin Authentication State ───
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState<boolean>(true);
  const [adminUser, setAdminUser] = useState<{ username: string; role: string } | null>(null);

  // Check Admin Session on mount
  useEffect(() => {
    let isMounted = true;
    async function checkAuth() {
      try {
        const res = await fetch('/api/admin/auth/me');
        if (res.ok) {
          const data = await res.json();
          if (data.success && data.authenticated && isMounted) {
            setIsAuthenticated(true);
            setAdminUser(data.user);
          }
        }
      } catch (e) {
        console.error('Failed to verify admin auth:', e);
      } finally {
        if (isMounted) setIsCheckingAuth(false);
      }
    }
    checkAuth();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/auth/logout', { method: 'POST' });
    } catch (e) {
      console.error('Failed to logout admin:', e);
    }
    try {
      localStorage.removeItem('admin_active_tab');
      const url = new URL(window.location.href);
      url.searchParams.delete('tab');
      url.searchParams.delete('meetingId');
      window.history.replaceState(null, '', url.toString());
    } catch (e) {
      // ignore
    }
    setIsAuthenticated(false);
    setAdminUser(null);
    setActiveTab('tools');
    setActiveTool(null);
  };

  // Fetch System Settings on mount
  useEffect(() => {
    fetch('/api/admin/settings')
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data) {
          setSystemSettings(json.data);
        }
      })
      .catch((err) => console.error('Failed to load system settings in admin page:', err));
  }, []);

  // เวลาที่เริ่มดึงข้อมูลแต่ละชุดล่าสุด (นับตั้งแต่เริ่มส่งคำขอ เพื่อไม่ให้ดึงซ้ำระหว่างที่คำขอแรกยังไม่เสร็จ)
  const lastFetchedAtRef = useRef<Record<'meetings' | 'slips' | 'receipts', number>>({
    meetings: 0,
    slips: 0,
    receipts: 0,
  });
  // รายชื่อผู้เข้าร่วมโหลดเฉพาะรอบที่เปิดดู: รอบที่โหลดแล้ว ('all' = ทุกรอบ) → เวลาที่เริ่มดึงล่าสุด
  const attendeeScopesRef = useRef<Map<string, number>>(new Map());

  // ─── 1. Fetch meetings from API on mount ───
  const fetchMeetings = useCallback(async () => {
    lastFetchedAtRef.current.meetings = Date.now();
    try {
      const res = await fetch('/api/meetings?limit=100&sort_by=meeting_date&order=desc');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const formatRangeFromDates = (start?: string | null, end?: string | null) => {
          if (!start) return '';
          const dStart = new Date(start);
          if (isNaN(dStart.getTime())) return '';
          const yStart = dStart.getUTCFullYear() + 543;
          const mStart = dStart.getUTCMonth();
          const dayStart = dStart.getUTCDate();

          const THAI_MONTHS_FULL = [
            'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
            'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
          ];

          if (!end) {
            return `${dayStart} ${THAI_MONTHS_FULL[mStart]} ${yStart}`;
          }

          const dEnd = new Date(end);
          if (isNaN(dEnd.getTime()) || dStart.toISOString().slice(0, 10) === dEnd.toISOString().slice(0, 10)) {
            return `${dayStart} ${THAI_MONTHS_FULL[mStart]} ${yStart}`;
          }

          const yEnd = dEnd.getUTCFullYear() + 543;
          const mEnd = dEnd.getUTCMonth();
          const dayEnd = dEnd.getUTCDate();

          if (yStart === yEnd && mStart === mEnd) {
            return `${dayStart} - ${dayEnd} ${THAI_MONTHS_FULL[mStart]} ${yStart}`;
          } else if (yStart === yEnd) {
            return `${dayStart} ${THAI_MONTHS_FULL[mStart]} - ${dayEnd} ${THAI_MONTHS_FULL[mEnd]} ${yStart}`;
          } else {
            return `${dayStart} ${THAI_MONTHS_FULL[mStart]} ${yStart} - ${dayEnd} ${THAI_MONTHS_FULL[mEnd]} ${yEnd}`;
          }
        };

        const mapped: MeetingItem[] = json.data.map((m: Record<string, unknown>) => ({
          id: m.meeting_id as string,
          titleTh: m.meeting_name as string,
          titleEn: m.meeting_name as string,
          date: (m.pricing_tiers as any)?.dateRange?.formatted
            || formatRangeFromDates((m.start_date || m.meeting_date) as string, m.end_date as string)
            || (m.meeting_date ? new Date(m.meeting_date as string).toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }) : ''),
          time: (m.meeting_time as string) || '08:30 - 17:00 น.',
          location: (m.location as string) || '',
          type: ((m.meeting_type as string) || 'onsite') as 'hybrid' | 'onsite' | 'online',
          staffCode: (m.staff_code as string) || '',
          maxSeats: (m.max_seats as number) || 0,
          basePrice: (m.base_price as number) || 0,
          pricingTiers: m.pricing_tiers as MeetingPricingTiers | undefined,
          activities: (m.activities as any[]) || undefined,
          description: (m.description as string) || '',
          registered: ((m._count as Record<string, number>)?.meeting_attendances) || 0,
          attended: (m.attended_count as number) || 0,
          revenue: (m.approved_revenue as number) || 0,
          status: ((m.status as string) || 'upcoming') as 'upcoming' | 'ongoing' | 'completed',
        }));
        // Sort by status priority (ongoing -> upcoming -> completed) then newest sequence
        const STATUS_PRIORITY: Record<string, number> = { ongoing: 1, upcoming: 2, completed: 3 };
        mapped.sort((a, b) => {
          const pA = STATUS_PRIORITY[a.status] || 99;
          const pB = STATUS_PRIORITY[b.status] || 99;
          if (pA !== pB) return pA - pB;
          const numA = parseInt((a.id.match(/\d+/) || ['0'])[0], 10);
          const numB = parseInt((b.id.match(/\d+/) || ['0'])[0], 10);
          if (numA !== numB) return numB - numA;
          return b.id.localeCompare(a.id);
        });
        setMeetings(mapped);
      }
    } catch (err) {
      console.error('Failed to fetch meetings:', err);
    }
  }, []);

  // ─── 2. Fetch slips from API ───
  const fetchSlips = useCallback(async () => {
    lastFetchedAtRef.current.slips = Date.now();
    try {
      const res = await fetch('/api/admin/slips');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const mapped: SlipItem[] = json.data.map((s: any) => ({
          id: s.id,
          refNo: s.refNo,
          nameTh: s.nameTh,
          nameEn: s.nameEn || '',
          email: s.email,
          phone: s.phone,
          memberCode: s.memberNo || undefined,
          workplace: s.workplace,
          ticketType: s.ticketType,
          meetingId: s.meetingId,
          amount: s.amount,
          bank: s.bank,
          transferDate: s.transferDate,
          transferTime: s.transferTime,
          slipUrl: s.slipUrl,
          status: s.status,
          rejectionReason: s.notes,
          createdAt: s.createdAt,
          isAdminLedger: Boolean(s.isAdminLedger),
          selectedActivities: s.selectedActivities || [],
          isMember: Boolean(s.isMember),
          isGroupConference: Boolean(s.isGroupConference),
          isGroupMembership: Boolean(s.isGroupMembership),
          isMembershipRegistration: Boolean(s.isMembershipRegistration),
          isFormatChange: Boolean(s.isFormatChange),
          isAddOn: Boolean(s.isAddOn),
          isPayLater: Boolean(s.isPayLater),
          // บิลกลุ่ม: นับเฉพาะคนใหม่ (ผู้ที่ลงเพิ่มหลักสูตรเป็นคนเดิมที่ลงทะเบียนไว้แล้ว)
          headcount: Array.isArray(s.groupPayload?.attendees)
            ? s.groupPayload.attendees.filter((a: any) => !a?.isAddOn).length
            : s.groupPayload?.applicants?.length || 1,
        }));
        setSlips(mapped);
      }
    } catch (err) {
      console.error('Failed to fetch slips:', err);
    }
  }, []);

  // ─── 3. Fetch attendees from real DB API ───
  // ระบุ meetingId เพื่อดึงเฉพาะรอบนั้นแล้วแทนที่เฉพาะรายการของรอบนั้น (ลดปริมาณข้อมูลจากฐานข้อมูล)
  const fetchAttendees = useCallback(async (meetingId?: string) => {
    attendeeScopesRef.current.set(meetingId || 'all', Date.now());
    try {
      const query = meetingId ? `?meetingId=${encodeURIComponent(meetingId)}` : '';
      const res = await fetch(`/api/admin/attendees${query}`);
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        if (meetingId) {
          setAttendees((prev) => [...json.data, ...prev.filter((a) => a.meetingId !== meetingId)]);
        } else {
          setAttendees(json.data);
        }
      }
    } catch (err) {
      console.error('Failed to fetch attendees:', err);
    }
  }, []);

  /** แผงที่แสดงรายชื่อขอรอบที่เปิดดู ('all' = ทุกรอบ) ดึงเฉพาะรอบที่ยังไม่เคยโหลด */
  const requestAttendees = useCallback((meetingId: string) => {
    const scopes = attendeeScopesRef.current;
    if (!meetingId || scopes.has('all') || scopes.has(meetingId)) return;
    fetchAttendees(meetingId === 'all' ? undefined : meetingId);
  }, [fetchAttendees]);

  /** ดึงรายชื่อของทุกรอบที่โหลดไว้ใหม่ (force = ไม่สนเวลาที่ดึงล่าสุด ยกเว้นคำขอที่เพิ่งส่ง) */
  const refreshLoadedAttendees = useCallback((force: boolean) => {
    const now = Date.now();
    const scopes = attendeeScopesRef.current;
    const entries = scopes.has('all') ? [['all', scopes.get('all') as number] as const] : [...scopes.entries()];
    for (const [scope, at] of entries) {
      const age = now - at;
      if (age < JUST_FETCHED_MS || (!force && age < TAB_REFRESH_MS)) continue;
      fetchAttendees(scope === 'all' ? undefined : scope);
    }
  }, [fetchAttendees]);

  // ─── 4. Fetch total members count from DB ───
  const fetchMembersCount = useCallback(async () => {
    try {
      const res = await fetch('/api/members?limit=1');
      const json = await res.json();
      if (json.success) {
        setMembersCount(json.stats?.total || json.pagination?.total || 0);
      }
    } catch (err) {
      console.error('Failed to fetch members count:', err);
    }
  }, []);

  // ─── 4.5 Fetch Receipts from DB ───
  const fetchReceipts = useCallback(async (): Promise<ReceiptData[] | null> => {
    lastFetchedAtRef.current.receipts = Date.now();
    try {
      const res = await fetch('/api/admin/receipts');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setReceipts(json.data);
        return json.data;
      }
    } catch (err) {
      console.error('Failed to fetch receipts from DB:', err);
    }
    return null;
  }, []);

  // รายชื่อผู้เข้าร่วมไม่โหลดที่นี่: แผงที่เปิดและตัวนับบนเมนูขอเฉพาะรอบที่ใช้ (requestAttendees)
  useEffect(() => {
    fetchMeetings();
    fetchSlips();
    fetchMembersCount();
    fetchReceipts();
  }, [fetchMeetings, fetchSlips, fetchMembersCount, fetchReceipts]);

  // Sync data when switching tabs (e.g. between slip verification and attendee checkin)
  const prevTabRef = useRef<AdminTab>(activeTab);
  useEffect(() => {
    const prevTab = prevTabRef.current;
    prevTabRef.current = activeTab;
    const keptFresh = TABS_KEEPING_DATA_FRESH.includes(prevTab);
    const isStale = (key: keyof typeof lastFetchedAtRef.current) =>
      !keptFresh || Date.now() - lastFetchedAtRef.current[key] >= TAB_REFRESH_MS;

    if (activeTab === 'verify-attendees' || activeTab === 'export-history' || activeTab === 'dashboard') {
      refreshLoadedAttendees(!keptFresh);
      if (isStale('meetings')) fetchMeetings();
    } else if (activeTab === 'verify-slip') {
      if (isStale('slips')) fetchSlips();
    } else if (activeTab === 'receipts') {
      if (isStale('receipts')) fetchReceipts();
    }
  }, [activeTab, refreshLoadedAttendees, fetchMeetings, fetchSlips, fetchReceipts]);

  // Global Receipt Modal for quick print from attendees/slips
  const [globalReceipt, setGlobalReceipt] = useState<ReceiptData | null>(null);
  const [isGlobalReceiptOpen, setIsGlobalReceiptOpen] = useState(false);

  // Find current ongoing meeting for global badges
  const currentOngoingMeeting = useMemo(() => {
    return meetings.find((m) => m.status === 'ongoing') || meetings.find((m) => m.status === 'upcoming') || meetings[0];
  }, [meetings]);
  const pollMeetingId = currentOngoingMeeting?.id;
  const hasOngoingMeeting = meetings.some((m) => m.status === 'ongoing');

  // ตัวนับบนเมนูใช้รายชื่อของรอบปัจจุบัน
  useEffect(() => {
    if (pollMeetingId) requestAttendees(pollMeetingId);
  }, [pollMeetingId, requestAttendees]);

  // รีเฟรชแดชบอร์ดอัตโนมัติ เฉพาะผู้เข้าร่วมรอบปัจจุบัน และหยุดเมื่อหน้าถูกซ่อน
  // (สลิปไม่รีเฟรชอัตโนมัติ — ดึงใหม่เมื่อเปิดแท็บตรวจสลิป) เพื่อประหยัดปริมาณข้อมูลจาก Neon
  useEffect(() => {
    if (activeTab !== 'dashboard' || !isAuthenticated) return;

    const DASHBOARD_POLL_MS = hasOngoingMeeting ? DASHBOARD_POLL_ONGOING_MS : DASHBOARD_POLL_IDLE_MS;
    let lastRefresh = Date.now();
    const refresh = () => {
      lastRefresh = Date.now();
      fetchMeetings();
      fetchAttendees(pollMeetingId);
      fetchMembersCount();
    };

    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, DASHBOARD_POLL_MS);
    // กลับมาที่หน้านี้หลังซ่อนไปนานเกินรอบ ให้รีเฟรชทันทีหนึ่งครั้ง
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRefresh >= DASHBOARD_POLL_MS) refresh();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeTab, isAuthenticated, pollMeetingId, hasOngoingMeeting, fetchMeetings, fetchAttendees, fetchMembersCount]);

  const ongoingAttendees = useMemo(() => {
    if (!currentOngoingMeeting) return attendees;
    return attendees.filter(
      (a) => a.meetingId === currentOngoingMeeting.id || a.meetingTitle === currentOngoingMeeting.titleTh
    );
  }, [attendees, currentOngoingMeeting]);

  // ตรวจข้อมูลใหม่เป็นระยะทุกแท็บ (เฉพาะตอนเปิดหน้าอยู่): มีคนลงทะเบียน/ส่งสลิประหว่างงาน
  // เลขแจ้งเตือนตรวจสอบการชำระและรายชื่อในหน้าตรวจสอบอัปเดตเอง ดึงรายการเต็มเฉพาะเมื่อมีการเปลี่ยนแปลง
  const liveVersionsRef = useRef<{ slips?: string; attendees?: string }>({});
  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const query = pollMeetingId ? `?meetingId=${encodeURIComponent(pollMeetingId)}` : '';
        const json = await (await fetch(`/api/admin/live-status${query}`)).json();
        if (!active || !json.success) return;
        const prev = liveVersionsRef.current;
        const slipsChanged = prev.slips !== undefined && prev.slips !== json.slipsVersion;
        const attendeesChanged = prev.attendees !== undefined && prev.attendees !== json.attendeesVersion;
        liveVersionsRef.current = { slips: json.slipsVersion, attendees: json.attendeesVersion };
        if (slipsChanged) fetchSlips();
        // อนุมัติสลิปแล้วผู้ลงทะเบียนจึงเข้ารายชื่อ จึงดึงรายชื่อใหม่ด้วยเมื่อสลิปเปลี่ยน
        if (slipsChanged || attendeesChanged) {
          refreshLoadedAttendees(true);
          fetchMeetings();
        }
      } catch {
        // เครือข่ายขัดข้องชั่วคราว: ลองใหม่รอบถัดไป
      }
    };
    check();
    const interval = setInterval(check, hasOngoingMeeting ? LIVE_POLL_ONGOING_MS : LIVE_POLL_IDLE_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isAuthenticated, pollMeetingId, hasOngoingMeeting, fetchSlips, fetchMeetings, refreshLoadedAttendees]);

  const pendingSlipsCount = slips.filter((s) => s.status === 'pending').length;
  const ongoingCheckedInCount = ongoingAttendees.filter((a) => a.checkInStatus === 'checked_in').length;

  // ผลการเช็คอินจากแอดมิน (สิทธิ์รับเอกสาร / เช็คอินแบบเด็ดขาด)
  const [checkInPopup, setCheckInPopup] = useState<AdminCheckInPopup | null>(null);
  const [checkInBusy, setCheckInBusy] = useState(false);
  const closeCheckInPopup = useCallback(() => setCheckInPopup(null), []);

  const submitCheckIn = async (attendeeId: string, action: 'checkin' | 'force_checkin' | 'checkout', programId?: string) => {
    const targetAttendee = attendees.find((a) => a.id === attendeeId);
    if (!targetAttendee) return;
    setCheckInBusy(true);
    try {
      const res = await fetch('/api/admin/attendees', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attendanceId: attendeeId, action, programId }),
      });
      const json = await res.json();
      if (!json.success) {
        setCheckInPopup(null);
        setGlobalToastMessage(json.error || 'บันทึกการเช็คอินไม่สำเร็จ');
        setTimeout(() => setGlobalToastMessage(null), 4000);
        return;
      }
      const d = json.data;
      setAttendees((prev) =>
        prev.map((a) =>
          a.id === attendeeId && d.result !== 'blocked'
            ? {
                ...a,
                checkInStatus: d.checkInStatus,
                checkInTime: d.checkInTime,
                checkedInToday: Boolean(d.checkedInToday),
                todayCheckInTime: d.todayCheckInTime,
                programCheckins: d.programCheckins ?? a.programCheckins,
                // เช็คอินแบบเด็ดขาดไม่มีบัตร ใช้วันที่ของเวลาเข้างานแยกรายวัน
                checkInDateKey: d.checkInStatus === 'checked_in' ? a.checkInDateKey || formatBangkokDate() : undefined,
              }
            : a
        )
      );
      const person = {
        attendeeId,
        name: targetAttendee.nameTh || targetAttendee.nameEn,
        memberNo: targetAttendee.memberNo,
        memberStatus: d.memberStatus,
      };
      if (d.result === 'blocked') {
        setCheckInPopup({ ...person, result: { kind: 'blocked', reason: d.reason } });
      } else if (d.result === 'already') {
        setCheckInPopup({ ...person, result: { kind: 'already', programNames: d.programNames || [], checkInTime: d.checkInTime } });
      } else if (d.result === 'checked_in') {
        setCheckInPopup({
          ...person,
          result: {
            kind: 'checked_in',
            via: d.via,
            documentEligible: Boolean(d.documentEligible),
            programNames: d.programNames || [],
            checkInTime: d.checkInTime,
          },
        });
      } else {
        setCheckInPopup(null);
        if (d.message) {
          setGlobalToastMessage(d.message);
          setTimeout(() => setGlobalToastMessage(null), 4000);
        }
      }
      if (d.result !== 'blocked') fetchMeetings();
    } catch (err) {
      console.error('Failed to update check-in in DB:', err);
      setGlobalToastMessage('บันทึกการเช็คอินไม่สำเร็จ กรุณาลองใหม่');
      setTimeout(() => setGlobalToastMessage(null), 4000);
    } finally {
      setCheckInBusy(false);
    }
  };

  const handleToggleCheckIn = (attendeeId: string, programId?: string) => {
    if (checkInBusy) return;
    const targetAttendee = attendees.find((a) => a.id === attendeeId);
    if (!targetAttendee) return;
    // เช็คอินแยกรายวัน: เช็คอินวันก่อนแล้วยังเช็คอินของวันนี้ได้ ยกเลิกได้เฉพาะของวันนี้
    // ระบุรายการ (คนที่ลงหลายรายการ): ดูเฉพาะการเช็คอินของรายการนั้นในวันนี้
    const checkedToday = programId
      ? !!targetAttendee.programCheckins?.some((c) => c.programId === programId && c.dateKey === formatBangkokDate())
      : isCheckedInToday(targetAttendee);
    submitCheckIn(attendeeId, checkedToday ? 'checkout' : 'checkin', programId);
  };

  const handleAddAttendee = async (newAttendee: AttendeeItem) => {
    // Optimistic UI update
    setAttendees((prev) => [newAttendee, ...prev]);

    // Persist to real DB
    try {
      const res = await fetch('/api/admin/attendees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          meetingId: newAttendee.meetingId,
          memberNo: newAttendee.memberNo || undefined,
          isFellow: Boolean(newAttendee.isFellow),
          nameTh: newAttendee.nameTh,
          nameEn: newAttendee.nameEn,
          phone: newAttendee.phone,
          email: newAttendee.email,
          workplace: newAttendee.workplace,
          memberType: newAttendee.memberType,
          ticketType: newAttendee.ticketType,
          position: newAttendee.position,
          programs: newAttendee.programs || [],
          attendanceType: newAttendee.attendanceType || 'onsite',
          amount: newAttendee.amount,
          paymentStatus: newAttendee.paymentStatus,
          checkInNow: newAttendee.checkInStatus === 'checked_in',
          slipUrl: newAttendee.slipUrl || undefined,
          isFree: Boolean(newAttendee.isFree),
          isPayLater: Boolean(newAttendee.isPayLater),
          overrideSeatLimit: Boolean(newAttendee.overrideSeatLimit),
        }),
      });
      const json = await res.json();
      if (json.success) {
        fetchAttendees(newAttendee.meetingId || undefined);
        fetchMeetings();
        fetchSlips();
        setGlobalToastMessage(`บันทึกการลงทะเบียน "${newAttendee.nameTh}" ลงฐานข้อมูลเรียบร้อยแล้ว!`);
        setTimeout(() => setGlobalToastMessage(null), 4000);
      } else {
        setAttendees((prev) => prev.filter((a) => a.id !== newAttendee.id));
        alert(json.error || 'ไม่สามารถบันทึกการลงทะเบียนได้');
      }
    } catch (err) {
      console.error('Failed to save attendee registration to DB:', err);
      setAttendees((prev) => prev.filter((a) => a.id !== newAttendee.id));
    }
  };

  const handleUpdatePaymentStatus = async (
    attendeeId: string,
    newPaymentStatus: 'paid' | 'pending' | 'rejected',
    reason?: string
  ) => {
    const attendeeMeetingId = attendees.find((a) => a.id === attendeeId)?.meetingId || undefined;
    // Optimistic UI update
    setAttendees((prev) =>
      prev.map((a) =>
        a.id === attendeeId
          ? {
            ...a,
            paymentStatus: newPaymentStatus,
            rejectionReason: newPaymentStatus === 'rejected' ? (reason || 'สลิปถูกปฏิเสธโดยเจ้าหน้าที่') : undefined,
          }
          : a
      )
    );

    try {
      const res = await fetch('/api/admin/attendees', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attendanceId: attendeeId,
          // รายการที่แสดงบนแถวนี้ ให้เปลี่ยนสถานะตรงรายการ (คนเดียวอาจมีหลายรายการ)
          slipId: attendees.find((a) => a.id === attendeeId)?.slipId || undefined,
          action: 'update_payment_status',
          paymentStatus: newPaymentStatus,
          rejectionReason: reason,
        }),
      });
      const json = await res.json();
      if (json.success) {
        fetchAttendees(attendeeMeetingId);
        fetchSlips();
        fetchMeetings();
        setGlobalToastMessage(json.data?.message || 'ปรับปรุงสถานะการชำระเงินเรียบร้อยแล้ว');
        setTimeout(() => setGlobalToastMessage(null), 4000);
      } else {
        setGlobalToastMessage(json.error || 'เกิดข้อผิดพลาดในการปรับปรุงสถานะ');
        setTimeout(() => setGlobalToastMessage(null), 4000);
        fetchAttendees(attendeeMeetingId);
      }
    } catch (err) {
      console.error('Failed to update payment status:', err);
      fetchAttendees(attendeeMeetingId);
    }
  };

  const handleUpdateMeetingStatus = async (meetingId: string, status: 'upcoming' | 'ongoing' | 'completed') => {
    // Optimistic update
    setMeetings((prev) =>
      prev.map((m) => (m.id === meetingId ? { ...m, status } : m))
    );
    // Sync to API
    try {
      await fetch(`/api/meetings/${meetingId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      fetchMeetings();
    } catch (err) {
      console.error('Failed to update meeting status:', err);
    }
  };

  const handleDeleteMeeting = async (meetingId: string) => {
    // Optimistic update
    setMeetings((prev) => prev.filter((m) => m.id !== meetingId));
    // Sync to API
    try {
      await fetch(`/api/meetings/${meetingId}`, { method: 'DELETE' });
      fetchMeetings();
    } catch (err) {
      console.error('Failed to delete meeting:', err);
    }
  };

  const handleMeetingCreated = (newMeeting: MeetingItem) => {
    setMeetings((prev) => [newMeeting, ...prev]);
    fetchMeetings();
  };

  // Receipt Handlers
  const handleSaveReceipt = async (receipt: ReceiptData) => {
    try {
      const res = await fetch('/api/admin/receipts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(receipt),
      });
      const json = await res.json();
      if (json.success && json.data) {
        await fetchReceipts();
        setGlobalToastMessage('บันทึกใบเสร็จรับเงินลงฐานข้อมูลเรียบร้อยแล้ว');
        setTimeout(() => setGlobalToastMessage(null), 4000);
      } else {
        setGlobalToastMessage(json.error || 'ไม่สามารถบันทึกใบเสร็จรับเงินได้');
        setTimeout(() => setGlobalToastMessage(null), 4000);
      }
    } catch (err) {
      console.error('Error saving receipt:', err);
      setGlobalToastMessage('เกิดข้อผิดพลาดในการบันทึกใบเสร็จรับเงิน');
      setTimeout(() => setGlobalToastMessage(null), 4000);
    }
  };

  const handleDeleteReceipt = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/receipts?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (json.success) {
        await fetchReceipts();
        setGlobalToastMessage('ลบใบเสร็จรับเงินออกจากฐานข้อมูลเรียบร้อยแล้ว');
        setTimeout(() => setGlobalToastMessage(null), 4000);
      } else {
        setGlobalToastMessage(json.error || 'ไม่สามารถลบใบเสร็จรับเงินได้');
        setTimeout(() => setGlobalToastMessage(null), 4000);
      }
    } catch (err) {
      console.error('Error deleting receipt:', err);
      setGlobalToastMessage('เกิดข้อผิดพลาดในการลบใบเสร็จรับเงิน');
      setTimeout(() => setGlobalToastMessage(null), 4000);
    }
  };

  const handlePrintAttendeeReceipt = async (attendee: AttendeeItem) => {
    // 1. Check if an existing receipt is linked to this attendee or slip
    // ผู้ลงทะเบียนในบิลกลุ่มใช้ใบเสร็จรายคนของตัวเอง ไม่ใช่ใบเสร็จบริษัท
    const slipId = attendee.slipId;
    // รายการผู้เข้าประชุมเก็บเลขสมาชิกไว้ที่ code (บุคคลทั่วไปขึ้นต้น G-)
    const memberNo = attendee.memberNo || (attendee.code && !attendee.code.startsWith('G-') ? attendee.code : '');
    const ownKeys = slipId
      ? [
          memberNo && groupAttendeeReceiptKey(slipId, { memberNo }, 0),
          attendee.email && groupAttendeeReceiptKey(slipId, { email: attendee.email }, 0),
        ].filter(Boolean)
      : [];
    const findOwn = (list: ReceiptData[]) => list.find((r) => r.isGroupAttendee && !!r.attendeeId && ownKeys.includes(r.attendeeId));
    let ownGroupReceipt = findOwn(receipts);
    // รายการที่โหลดไว้อาจเก่ากว่าใบเสร็จรายคนที่เพิ่งออก ดึงใหม่ก่อนถอยไปใช้ใบเสร็จบริษัท
    if (!ownGroupReceipt && /^(GRP|MEMGRP)/.test(attendee.ticketCode || '')) {
      const fresh = await fetchReceipts();
      if (fresh) ownGroupReceipt = findOwn(fresh);
    }
    const existing = ownGroupReceipt || receipts.find(
      (r) =>
        !r.isGroupAttendee &&
        ((r.attendeeId && r.attendeeId === attendee.id) ||
        (attendee.slipId && r.slipId === attendee.slipId) ||
        (attendee.ticketCode && r.items?.some((it) => it.subDetails?.some((sd) => sd.includes(attendee.ticketCode)))) ||
        (r.meetingId === attendee.meetingId && r.payerName === attendee.nameTh))
    );

    if (existing) {
      setGlobalReceipt(existing);
      setIsGlobalReceiptOpen(true);
      return;
    }

    // 2. Generate a new receipt if not found
    const m = meetings.find((mtg) => mtg.id === attendee.meetingId || mtg.titleTh === attendee.meetingTitle);

    // ยอดใบเสร็จ: ยอดที่ชำระจริงของรายการ (ยอดบิล) ก่อน ถ้าไม่มีจึงคิดจากราคาที่ตั้งในงานประชุมด้วยกฎกลาง
    const slipAmount = attendee.slipId ? slips.find((s) => s.id === attendee.slipId)?.amount : undefined;
    const isMemberRate = !(attendee.ticketType.includes('Non-Member') || attendee.memberType?.includes('บุคคลทั่วไป'));
    const priceFromMeeting = () => {
      if (!m) return 0;
      const acts: any[] = Array.isArray(m.activities) ? m.activities : [];
      const progs = attendee.programs && attendee.programs.length > 0 ? attendee.programs : [{ id: 'main', name: '', format: attendee.attendanceType }];
      return progs.reduce((sum, p) => {
        const act = acts.find((a) => String(a?.id) === String(p.id)) || (p.id === 'main' ? { id: 'main', type: 'main' } : null);
        if (!act) return sum;
        const format = effectiveProgramFormat(act, p.format || attendee.attendanceType || 'onsite');
        return sum + programPrice(act, m, isMemberRate, format);
      }, 0);
    };
    const amount = Number(attendee.amount ?? slipAmount ?? priceFromMeeting()) || 0;

    let maxSeq = DEFAULT_RECEIPT_START_SEQ - 1;
    let maxId = 0;
    receipts.forEach((r) => {
      const match = r.receiptNo?.match(/-(\d+)$/);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxSeq) maxSeq = num;
      }
      const numId = parseInt(r.id, 10);
      if (!isNaN(numId) && numId > maxId) maxId = numId;
    });

    const isCompanyAttendee = isGroupConferenceTicket(attendee.ticketCode) || Boolean(attendee.workplace && (attendee.workplace.includes('บริษัท') || attendee.workplace.includes('Co.,') || attendee.workplace.includes('Ltd.')));
    const payerName = attendee.nameTh || 'ผู้ลงทะเบียน';

    const newReceipt: ReceiptData = {
      id: String(maxId + 1),
      receiptNo: generateReceiptNo(new Date(), maxSeq + 1),
      receiptDate: new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' }),
      purposeText: systemSettings.receipt_tpl1_purpose || DEFAULT_SYSTEM_SETTINGS.receipt_tpl1_purpose,
      payerType: isCompanyAttendee ? 'company' : 'individual',
      payerName: isCompanyAttendee ? (attendee.workplace || payerName) : payerName,
      payerAddressLine1: attendee.workplace || '',
      payerAddressLine2: '',
      payerPhone: attendee.phone || '',
      payerTaxId: '',
      items: [
        {
          id: `item-${Date.now()}`,
          itemNumber: 1,
          title: systemSettings.receipt_tpl1_title || DEFAULT_SYSTEM_SETTINGS.receipt_tpl1_title,
          subDetails: [
            m?.titleTh || attendee.meetingTitle || '',
            m?.date ? `จัดขึ้นวันที่ ${m.date}` : '',
            m?.location || '',
            isCompanyAttendee
              ? (attendee.workplace || payerName)
              : `ผู้เข้าร่วม: ${attendee.nameTh}${attendee.code ? ` (รหัสสมาชิก ${attendee.code})` : ''}`,
            !isCompanyAttendee && attendee.ticketCode ? `รหัสตั๋ว: ${attendee.ticketCode}` : '',
          ].filter(Boolean),
          amount: amount,
        },
      ],
      totalAmount: amount,
      payerSignerRole: 'ผู้จ่ายเงิน',
      authorizedSignerName: systemSettings.receipt_authorized_signer || DEFAULT_SYSTEM_SETTINGS.receipt_authorized_signer,
      authorizedSignerRole: systemSettings.receipt_authorized_role || DEFAULT_SYSTEM_SETTINGS.receipt_authorized_role,
      preparedByName: systemSettings.receipt_prepared_by || DEFAULT_SYSTEM_SETTINGS.receipt_prepared_by,
      preparedByRole: systemSettings.receipt_prepared_role || DEFAULT_SYSTEM_SETTINGS.receipt_prepared_role,
      associationNameTh: systemSettings.association_name_th,
      associationNameEn: systemSettings.association_name_en,
      associationAddress: systemSettings.association_address,
      associationContact: systemSettings.association_contact,
      associationTaxId: systemSettings.association_tax_id,
      meetingId: attendee.meetingId,
      attendeeId: attendee.id,
      slipId: attendee.slipId || undefined,
      createdAt: new Date().toISOString().split('T')[0],
      status: 'issued',
    };

    setReceipts((prev) => [newReceipt, ...prev.filter((r) => r.id !== newReceipt.id)]);
    setGlobalReceipt(newReceipt);
    setIsGlobalReceiptOpen(true);

    fetch('/api/admin/receipts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newReceipt),
    })
      .then(() => fetchReceipts())
      .catch((e) => console.warn('Could not persist attendee receipt to DB:', e));
  };

  // Meeting Edit Modal State
  const [editingMeeting, setEditingMeeting] = useState<MeetingItem | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [globalToastMessage, setGlobalToastMessage] = useState<string | null>(null);

  const handleEditMeeting = (m: MeetingItem) => {
    setEditingMeeting(m);
    setIsEditModalOpen(true);
  };

  const handleSaveEditedMeeting = (updatedMeeting: MeetingItem) => {
    setMeetings((prev) =>
      prev.map((m) => (m.id === updatedMeeting.id ? updatedMeeting : m))
    );
    fetchMeetings();
    setGlobalToastMessage(`บันทึกการแก้ไขการประชุม "${updatedMeeting.titleTh}" สำเร็จเรียบร้อยแล้ว!`);
    setTimeout(() => setGlobalToastMessage(null), 5000);
  };

  const showGlobalToast = (msg: string) => {
    setGlobalToastMessage(msg);
    setTimeout(() => setGlobalToastMessage(null), 4000);
  };

  const toolAction = activeTool?.tab === activeTab ? activeTool.action : undefined;
  const toolSubTab = activeTool?.tab === activeTab ? activeTool.subTab : undefined;

  const renderActivePanel = () => {
    switch (activeTab) {
      case 'dashboard':
        return (
          <DashboardOverviewPanel
            onNavigateTab={handleNavigateTab}
            meetings={meetings}
            slips={slips}
            attendees={attendees}
            onRequestAttendees={requestAttendees}
            onEditMeeting={handleEditMeeting}
            onShowToast={showGlobalToast}
          />
        );
      case 'tools':
        return <ToolsHubPanel onOpenTool={handleOpenTool} pendingSlipsCount={pendingSlipsCount} />;
      case 'forms':
        return <FormsHubPanel onNavigateTab={handleNavigateTab} onShowToast={showGlobalToast} meetings={meetings} />;
      case 'members':
        return <MemberManagementPanel initialAction={toolAction} />;
      case 'registration-history':
        return <RegistrationHistoryPanel />;
      case 'revenue-report':
        return (
          <RevenueReportPanel
            meetings={meetings}
            slips={slips}
            attendees={attendees}
            initialMeetingId={selectedRevenueMeetingId}
          />
        );
      case 'company-revenue':
        return <CompanyRevenuePanel />;
      case 'receipts':
        return (
          <ReceiptManagementPanel
            receipts={receipts}
            meetings={meetings}
            onSaveReceipt={handleSaveReceipt}
            onDeleteReceipt={handleDeleteReceipt}
            initialAction={toolAction}
          />
        );
      case 'receipt-requests':
        return <ReceiptRequestsPanel onNavigateTab={handleNavigateTab} onNotification={showGlobalToast} />;
      case 'add-meeting':
        return <AddMeetingPanel meetings={meetings} onMeetingCreated={handleMeetingCreated} onNavigateTab={handleNavigateTab} />;
      case 'meeting-history':
        return (
          <MeetingHistoryPanel
            meetings={meetings}
            onNavigateTab={handleNavigateTab}
            onUpdateStatus={handleUpdateMeetingStatus}
            onDeleteMeeting={handleDeleteMeeting}
            onEditMeeting={handleEditMeeting}
            initialAction={toolAction}
          />
        );
      case 'verify-slip':
        return (
          <AdminSlipsView
            initialStatusFilter={toolSubTab === 'pending' ? 'pending' : 'all'}
            initialCategoryFilter={toolSubTab === 'corporate' ? 'corporate' : toolSubTab === 'individual' ? 'individual' : 'all'}
          />
        );
      case 'verify-attendees':
        return (
          <VerifyAttendeesPanel
            attendees={attendees}
            onRequestAttendees={requestAttendees}
            meetings={meetings}
            initialMeetingId={selectedAttendeeMeetingId}
            onToggleCheckIn={handleToggleCheckIn}
            onPrintReceipt={handlePrintAttendeeReceipt}
            onAddAttendee={handleAddAttendee}
            onUpdatePaymentStatus={handleUpdatePaymentStatus}
            initialAction={toolAction}
            pendingSlips={slips.filter((s) => s.status === 'pending')}
            onOpenSlipReview={() => handleTabChange('verify-slip')}
          />
        );
      case 'export-history':
        return <ExportHistoryPanel attendees={attendees} meetings={meetings} onRequestAttendees={requestAttendees} />;
      case 'sponsors':
      case 'coupons':
        return (
          <AdminSponsorsPanel
            meetings={meetings}
            initialTab={
              toolSubTab === 'coupons' || toolSubTab === 'sponsors' || toolSubTab === 'history'
                ? toolSubTab
                : activeTab === 'coupons' ? 'coupons' : 'sponsors'
            }
            initialAction={toolAction}
            onNotification={(msg: string) => {
              setGlobalToastMessage(msg);
              setTimeout(() => setGlobalToastMessage(null), 4000);
            }}
          />
        );
      case 'emails':
        return (
          <AdminEmailCenterPanel
            initialSubTab={toolSubTab as EmailSubTab | undefined}
            onShowToast={(msg) => {
              setGlobalToastMessage(msg);
              setTimeout(() => setGlobalToastMessage(null), 4000);
            }}
          />
        );
      case 'settings':
        return (
          <AdminSettingsPanel
            initialSection={toolSubTab}
            onShowToast={(msg) => {
              setGlobalToastMessage(msg);
              setTimeout(() => setGlobalToastMessage(null), 4000);
            }}
          />
        );
      default:
        return null;
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center text-white font-sans">
        <div className="w-14 h-14 rounded-2xl glass-on-color p-2.5 flex items-center justify-center animate-pulse mb-4">
          <TsrmLogo className="w-full h-full object-contain" />
        </div>
        <div className="flex items-center gap-2 text-slate-400 text-xs sm:text-sm font-medium">
          <span className="w-2 h-2 rounded-full bg-blossom-300 animate-ping" />
          <span>กำลังตรวจสอบสิทธิ์การเข้าถึงระบบผู้ดูแล...</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <AdminLoginView
        onLoginSuccess={(user) => {
          setIsAuthenticated(true);
          setAdminUser(user);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen app-canvas text-slate-800 font-sans selection:bg-brand-600 selection:text-white">
      {/* Global Toast Notification */}
      <ToastNotification message={globalToastMessage} />

      {/* Navigation Sidebar (desktop) & Top bar (mobile) */}
      <AdminNavbar
        activeTab={activeTab}
        onTabChange={handleTabChange}
        pendingSlipsCount={pendingSlipsCount}
        totalAttendeesCount={ongoingAttendees.length}
        checkedInCount={ongoingCheckedInCount}
        receiptsCount={receipts.length}
        membersCount={membersCount}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <main className="lg:pl-72 min-h-screen transition-all duration-300">
        <div className="px-4 sm:px-6 lg:px-8 py-6 sm:py-8 max-w-7xl mx-auto">
          {activeTool?.hint && showToolHint && activeTool.tab === activeTab && (
            <ToolHintBanner
              title={activeTool.title}
              hint={activeTool.hint}
              onBack={() => handleTabChange('tools')}
              onClose={() => setShowToolHint(false)}
            />
          )}
          {renderActivePanel()}
        </div>
      </main>

      {/* Quick Print Receipt Modal */}
      <ReceiptModal
        receipt={globalReceipt}
        isOpen={isGlobalReceiptOpen}
        onClose={() => setIsGlobalReceiptOpen(false)}
        onEdit={() => {
          setIsGlobalReceiptOpen(false);
          handleTabChange('receipts');
        }}
      />

      <AdminCheckInResultModal
        popup={checkInPopup}
        busy={checkInBusy}
        onClose={closeCheckInPopup}
        onForceCheckIn={(id) => submitCheckIn(id, 'force_checkin')}
      />

      {/* Meeting Edit Modal */}
      <MeetingEditModal
        isOpen={isEditModalOpen}
        onClose={() => {
          setIsEditModalOpen(false);
          setEditingMeeting(null);
        }}
        meeting={editingMeeting}
        onSave={handleSaveEditedMeeting}
      />
    </div>
  );
}
