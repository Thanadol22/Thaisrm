'use client';

import React, { createContext, useState } from 'react';
import { TsrmLogo } from '@/components/TsrmLogo';
import {
  LayoutDashboard,
  PlusCircle,
  ClipboardList,
  Receipt,
  UserCheck,
  Menu,
  X,
  LogOut,
  ShieldCheck,
  ChevronRight,
  Sparkles,
  Activity,
  FileClock,
  DollarSign,
  BookOpenCheck,
  Users,
  Settings,
  Mail,
  Ticket,
  FileStack,
  Building2,
  History,
  FileSpreadsheet,
  Wrench,
  Award,
  ScrollText,
  UserRound,
  MonitorPlay
} from 'lucide-react';

export type AdminTab = 'dashboard' | 'tools' | 'forms' | 'revenue-ledger' | 'revenue-report' | 'company-revenue' | 'members' | 'registration-history' | 'add-meeting' | 'meeting-history' | 'sponsors' | 'coupons' | 'verify-slip' | 'verify-attendees' | 'export-history' | 'receipt-requests' | 'fellows' | 'emails' | 'audit-log' | 'settings' | 'replay-videos';

interface AdminNavbarProps {
  activeTab: AdminTab;
  onTabChange: (tab: AdminTab) => void;
  onLogout?: () => void;
  pendingSlipsCount?: number;
  totalAttendeesCount?: number;
  checkedInCount?: number;
  membersCount?: number;
  couponsCount?: number;
  /** คำขอใบเสร็จที่ยังไม่พิมพ์ */
  receiptRequestsCount?: number;
  /** ชื่อบัญชีแอดมินที่เข้าสู่ระบบอยู่ */
  adminName?: string;
}

/** ตัวเลขแจ้งเตือนบนเมนู: slips / receipts = งานที่รอดำเนินการ (สีฟ้า) */
type BadgeKey = 'slips' | 'receipts' | 'attendees' | 'members' | 'coupons';

/** หน้าย่อยในเมนูที่รวมหลายหน้า สลับด้วยแท็บบนแถบหัวของหน้า */
export type NavSubTab = { id: AdminTab; labelTh: string; icon: React.ElementType };

type NavItem = {
  /** หน้าที่เปิดเมื่อกดเมนู */
  id: AdminTab;
  labelTh: string;
  labelEn: string;
  icon: React.ElementType;
  badgeKey?: BadgeKey;
  /** หน้าที่อยู่ในเมนูเดียวกัน (หน้าแรกคือ id) */
  subTabs?: NavSubTab[];
};

/** เมนูแยกตามประเภทงาน */
export const navGroups: { title: string; items: NavItem[] }[] = [
  {
    title: 'ภาพรวม',
    items: [
      { id: 'tools', labelTh: 'กล่องเครื่องมือ', labelEn: 'Toolbox', icon: Wrench },
      { id: 'dashboard', labelTh: 'ภาพรวมแดชบอร์ด', labelEn: 'Overview Dashboard', icon: LayoutDashboard },
      { id: 'forms', labelTh: 'ฟอร์มลงทะเบียน', labelEn: 'Registration Forms', icon: FileStack },
    ],
  },
  {
    title: 'งานประชุม',
    items: [
      {
        id: 'meeting-history',
        labelTh: 'การประชุม',
        labelEn: 'Meetings',
        icon: ClipboardList,
        subTabs: [
          { id: 'meeting-history', labelTh: 'รายการประชุม', icon: ClipboardList },
          { id: 'add-meeting', labelTh: 'เพิ่มการประชุม', icon: PlusCircle },
        ],
      },
      {
        id: 'verify-attendees',
        labelTh: 'ผู้เข้าร่วม',
        labelEn: 'Attendees',
        icon: UserCheck,
        badgeKey: 'attendees',
        subTabs: [
          { id: 'verify-attendees', labelTh: 'ตรวจสอบและเช็คอิน', icon: UserCheck },
          { id: 'export-history', labelTh: 'ส่งออกรายชื่อ', icon: FileSpreadsheet },
        ],
      },
      { id: 'registration-history', labelTh: 'ค้นหาประวัติการลงทะเบียน', labelEn: 'Registration History', icon: History },
      { id: 'replay-videos', labelTh: 'วิดีโอย้อนหลัง', labelEn: 'Replay Videos', icon: MonitorPlay },
    ],
  },
  {
    title: 'การเงิน',
    items: [
      { id: 'verify-slip', labelTh: 'ตรวจสอบการชำระเงิน', labelEn: 'Payment Verification', icon: Receipt, badgeKey: 'slips' },
      { id: 'receipt-requests', labelTh: 'คำขอใบเสร็จ', labelEn: 'Receipt Requests', icon: FileClock, badgeKey: 'receipts' },
      {
        id: 'revenue-ledger',
        labelTh: 'รายงานรายได้',
        labelEn: 'Revenue Report',
        icon: DollarSign,
        subTabs: [
          { id: 'revenue-ledger', labelTh: 'สมุดรายได้', icon: BookOpenCheck },
          { id: 'revenue-report', labelTh: 'ตามการประชุม', icon: DollarSign },
          { id: 'company-revenue', labelTh: 'ยอดรวมรายบริษัท', icon: Building2 },
        ],
      },
    ],
  },
  {
    title: 'สมาชิกและบริษัท',
    items: [
      { id: 'members', labelTh: 'จัดการสมาชิก', labelEn: 'Member Management', icon: Users, badgeKey: 'members' },
      { id: 'sponsors', labelTh: 'จัดการบริษัท', labelEn: 'Companies', icon: Building2 },
      { id: 'coupons', labelTh: 'จัดการคูปอง', labelEn: 'Coupons', icon: Ticket, badgeKey: 'coupons' },
      { id: 'fellows', labelTh: 'Fellow', labelEn: 'Fellows', icon: Award },
    ],
  },
  {
    title: 'ระบบ',
    items: [
      { id: 'emails', labelTh: 'ระบบจัดการอีเมล', labelEn: 'Email Center', icon: Mail },
      { id: 'audit-log', labelTh: 'บันทึกการใช้งาน', labelEn: 'Audit Log', icon: ScrollText },
      { id: 'settings', labelTh: 'ตั้งค่าระบบ', labelEn: 'System Settings', icon: Settings },
    ],
  },
];

const navItems: NavItem[] = navGroups.flatMap((g) => g.items);

/** เมนูที่หน้านี้สังกัด */
export function navItemOf(tab: AdminTab): NavItem | undefined {
  return navItems.find((n) => n.id === tab || n.subTabs?.some((t) => t.id === tab));
}

/** ตัวสลับหน้าของแอดมิน ให้แท็บหน้าย่อยบนแถบหัวเปลี่ยนหน้าได้ */
export const AdminTabNavContext = createContext<((tab: AdminTab) => void) | null>(null);

export function AdminNavbar({
  activeTab,
  onTabChange,
  onLogout,
  pendingSlipsCount = 0,
  totalAttendeesCount = 0,
  checkedInCount = 0,
  membersCount,
  couponsCount,
  receiptRequestsCount = 0,
  adminName,
}: AdminNavbarProps) {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const activeNavId = navItemOf(activeTab)?.id;

  const getBadge = (key?: BadgeKey) => {
    if (key === 'slips') return pendingSlipsCount > 0 ? pendingSlipsCount : undefined;
    if (key === 'receipts') return receiptRequestsCount > 0 ? receiptRequestsCount : undefined;
    if (key === 'attendees') return totalAttendeesCount > 0 ? `${checkedInCount}/${totalAttendeesCount}` : undefined;
    if (key === 'members' && typeof membersCount === 'number') return membersCount;
    if (key === 'coupons' && typeof couponsCount === 'number') return couponsCount;
    return undefined;
  };

  const handleSelect = (id: AdminTab) => {
    onTabChange(id);
    setIsMobileOpen(false);
  };

  return (
    <>
      {/* ─── Desktop Sidebar (พื้นชมพู ไฮไลต์ขาว) ─── */}
      <aside className="hidden lg:flex flex-col w-72 h-screen fixed inset-y-0 left-0 z-40 bg-brand-500 text-white shadow-xl shadow-brand-900/20 select-none">
        {/* Brand */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-white/20 shrink-0">
          <div className="w-10 h-10 rounded-2xl bg-white p-1.5 flex items-center justify-center shrink-0 glass-on-light">
            <TsrmLogo className="w-full h-full object-contain" />
          </div>
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-black text-white/90 tracking-wider truncate">
                TSRM
              </span>
              <span className="inline-flex items-center gap-0.5 text-[9.5px] font-black text-brand-600 bg-white px-1.5 py-0.5 rounded-md uppercase tracking-wider">
                <ShieldCheck className="w-3 h-3 text-brand-500" />
                ADMIN
              </span>
            </div>
            <span className="text-base font-black text-white leading-tight flex items-center gap-1.5 mt-0.5">
              ระบบแอดมิน
              <span className="w-2 h-2 rounded-full bg-white"></span>
            </span>
          </div>
        </div>

        {/* Live System Stats Pill */}
        <div className="mx-4 mt-3.5 px-3.5 py-2.5 rounded-xl glass-on-color flex items-center justify-between text-xs font-medium shrink-0">
          <div className="flex items-center gap-2 text-white/90">
            <Activity className="w-4 h-4 text-white" />
            <span>สถานะระบบ:</span>
          </div>
          <div className="flex items-center gap-1.5 text-white font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-300 ring-2 ring-white/40"></span>
            <span>พร้อมใช้งาน</span>
          </div>
        </div>

        {/* Navigation Items (Scrollable when screen height is short) */}
        <nav className="flex-1 px-3.5 py-3 space-y-1 overflow-y-auto overflow-x-hidden scrollbar-thin">
          {navGroups.map((group, groupIdx) => (
          <div key={group.title} className={`space-y-1 ${groupIdx > 0 ? 'pt-2.5 mt-1 border-t border-white/20' : ''}`}>
          <div className="text-[11px] font-extrabold text-white/70 uppercase tracking-wider px-3 py-1 flex items-center justify-between">
            <span>{group.title}</span>
            {groupIdx === 0 && <Sparkles className="w-3.5 h-3.5 text-white/70" />}
          </div>
          {group.items.map((item) => {
            const Icon = item.icon;
            const isActive = activeNavId === item.id;
            const badge = getBadge(item.badgeKey);

            // High-visibility badge color based on badge type
            const getBadgeClass = () => {
              if (isActive) {
                return 'bg-brand-500 text-white shadow-xs';
              }
              switch (item.badgeKey) {
                case 'slips':
                case 'receipts':
                  return 'bg-sky-600 text-white ring-1 ring-sky-300';
                case 'attendees':
                  return 'bg-white text-brand-600';
                case 'members':
                  return 'bg-white text-brand-600';
                default:
                  return 'bg-white text-brand-600';
              }
            };

            return (
              <button
                key={item.id}
                onClick={() => handleSelect(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-bold transition-all group relative cursor-pointer ${
                  isActive
                    ? 'bg-white text-brand-600 glass-on-light font-black'
                    : 'text-white hover:bg-white/15'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {/* Left accent marker for active tab */}
                  <div
                    className={`w-1 h-5 rounded-full transition-all shrink-0 ${
                      isActive ? 'bg-brand-500' : 'bg-transparent'
                    }`}
                  />
                  <div className={`p-1.5 rounded-lg transition-all shrink-0 ${
                    isActive
                      ? 'bg-brand-500 text-white glass-on-color'
                      : 'glass-on-color text-white group-hover:bg-white/20'
                  }`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <span className="truncate text-left">{item.labelTh}</span>
                </div>
                {badge && (
                  <span className={`text-[11px] font-black px-2.5 py-0.5 rounded-full shrink-0 transition-all ${getBadgeClass()}`}>
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
          </div>
          ))}
        </nav>

        {/* Quick summary footer (Pinned at bottom, never cut off) */}
        <div className="px-4 py-3.5 border-t border-white/20 bg-brand-800/30 space-y-2.5 shrink-0">
          <div className="px-3 py-2 rounded-xl glass-on-color flex items-center justify-between text-xs">
            <span className="text-white font-medium">สลิปรอตรวจสอบ:</span>
            <span className={`font-bold px-2 py-0.5 rounded-md ${pendingSlipsCount > 0 ? 'bg-sky-600 text-white font-black' : 'bg-emerald-400 text-slate-950 font-black'}`}>
              {pendingSlipsCount} รายการ
            </span>
          </div>
          {adminName && (
            <div className="px-3 py-2 rounded-xl glass-on-color flex items-center gap-2 text-xs text-white font-bold min-w-0">
              <UserRound className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate" title={adminName}>{adminName}</span>
            </div>
          )}
          {onLogout && (
            <button
              onClick={onLogout}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-brand-700 bg-white hover:bg-brand-50 transition-all cursor-pointer glass-on-light"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>ออกจากระบบ</span>
            </button>
          )}
        </div>
      </aside>

      {/* ─── Mobile / Tablet Top Bar (Primary Theme) ──────────────────── */}
      <header className="lg:hidden w-full bg-brand-500 text-white sticky top-0 z-50 shadow-md">
        <div className="flex items-center justify-between px-4 py-3">
          {/* Brand */}
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-white p-1 flex items-center justify-center shrink-0 glass-on-light">
              <TsrmLogo className="w-full h-full object-contain" />
            </div>
            <div className="flex flex-col">
              <span className="text-sm font-black text-white leading-tight">TSRM Admin</span>
              <span className="text-[10px] font-bold text-white/85 flex items-center gap-1">
                <span>ระบบแอดมิน</span>
                <span className="w-1.5 h-1.5 rounded-full bg-white"></span>
              </span>
            </div>
          </div>

          {/* Current Tab Label */}
          <div className="flex-1 min-w-0 flex justify-center px-1.5 sm:px-2">
            {(() => {
              const current = navItemOf(activeTab);
              const Icon = current?.icon ?? LayoutDashboard;
              return (
                <span className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold px-2 sm:px-2.5 py-1 rounded-lg bg-white text-brand-600 truncate max-w-full glass-on-light">
                  <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-brand-500" />
                  <span className="truncate">{current?.labelTh}</span>
                </span>
              );
            })()}
          </div>

          {/* Hamburger */}
          <button
            onClick={() => setIsMobileOpen(!isMobileOpen)}
            className="w-9 h-9 flex items-center justify-center rounded-xl glass-on-color hover:bg-white/20 text-white transition cursor-pointer"
            aria-label="Toggle Admin Menu"
          >
            {isMobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {/* Mobile Drawer Backdrop & Menu */}
        {isMobileOpen && (
          <>
            <div
              className="fixed inset-0 top-[57px] bg-slate-950/40 z-40 transition-opacity"
              onClick={() => setIsMobileOpen(false)}
            />
            <div className="fixed inset-x-0 top-[57px] z-50 bg-brand-500 text-white border-t border-white/20 p-4 max-h-[calc(100vh-60px)] overflow-y-auto animate-slide-down shadow-2xl space-y-3">
              {navGroups.map((group) => (
              <div key={group.title} className="space-y-1.5">
                <div className="text-[11px] font-extrabold text-white/70 uppercase tracking-wider px-1 pt-1">
                  {group.title}
                </div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeNavId === item.id;
                  const badge = getBadge(item.badgeKey);

                  const getMobileBadgeClass = () => {
                    if (isActive) {
                      return 'bg-brand-500 text-white shadow-xs';
                    }
                    switch (item.badgeKey) {
                      case 'slips':
                      case 'receipts':
                        return 'bg-sky-600 text-white ring-1 ring-sky-300';
                      case 'attendees':
                        return 'bg-white text-brand-600';
                      case 'members':
                        return 'bg-white text-brand-600';
                      default:
                        return 'bg-white text-brand-600';
                    }
                  };

                  return (
                    <button
                      key={item.id}
                      onClick={() => handleSelect(item.id)}
                      className={`w-full flex items-center justify-between gap-3 px-3.5 py-3 rounded-xl text-sm font-bold transition-all cursor-pointer border ${
                        isActive
                          ? 'bg-white text-brand-600 border-white glass-on-light font-black'
                          : 'border-transparent text-white hover:bg-white/15'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div className={`p-2 rounded-lg ${isActive ? 'bg-brand-500 text-white glass-on-color' : 'glass-on-color text-white'}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="text-left">
                          <div className="text-sm font-bold">{item.labelTh}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {badge && (
                          <span className={`text-xs font-black px-2.5 py-0.5 rounded-full ${getMobileBadgeClass()}`}>
                            {badge}
                          </span>
                        )}
                        <ChevronRight className={`w-4 h-4 ${isActive ? 'text-brand-500' : 'text-white/60'}`} />
                      </div>
                    </button>
                  );
                })}
              </div>
              ))}
              {onLogout && (
                <div className="pt-3 border-t border-white/20 space-y-2">
                  {adminName && (
                    <div className="px-3 py-2 rounded-xl glass-on-color flex items-center gap-2 text-xs text-white font-bold min-w-0">
                      <UserRound className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{adminName}</span>
                    </div>
                  )}
                  <button
                    onClick={() => { setIsMobileOpen(false); onLogout?.(); }}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-brand-700 bg-white hover:bg-brand-50 transition cursor-pointer glass-on-light"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>ออกจากระบบ</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </header>
    </>
  );
}


