'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { AdminPageHeader, HeaderButton } from './AdminPageHeader';
import { Btn, StatGrid, StatCard, Toolbar, SearchInput, Segmented, FilterSelect, SortSelect } from './ui';
import { useListSort } from '@/lib/listSort';
import { MEETING_SORTS } from './MeetingsExportDialog';
import { MeetingItem, SlipItem, AttendeeItem } from './types';
import { RevenueAnalyticsDeck, registrationSummary } from './RevenueAnalyticsDeck';
import { RevenueExportDialog } from './RevenueExportDialog';
import type { MeetingProgramRevenue } from '@/lib/services/programRevenueService';
import { cancelledFromText, slipRevenueStatus, wasPaidBeforeCancel } from './slipMoney';
import { REVENUE_BUCKET, revenueBucketOf } from '@/lib/revenueStatus';
import {
  DollarSign,
  TrendingUp,
  Users,
  CalendarDays,
  Filter,
  ChevronDown,
  FileSpreadsheet,
  Layers,
  CheckCircle2,
  Clock,
  XCircle,
  X,
  Receipt,
  RotateCcw,
  Check,
  ClipboardList,
  Ban,
} from 'lucide-react';

/* ─── 2. REVENUE REPORT PANEL ────────────────────────────────────────────── */

export interface RevenueReportProps {
  meetings: MeetingItem[];
  slips: SlipItem[];
  attendees?: AttendeeItem[];
  initialMeetingId?: string;
}

export function RevenueReportPanel({ meetings, slips: allSlips, attendees = [], initialMeetingId }: RevenueReportProps) {
  // บันทึกแยกสำหรับผู้ดูแลระบบ และรายการเพิ่มเติมที่รวมเข้ารายการเดิมแล้ว (ยอดรวมอยู่ในบิลอื่นแล้ว) ไม่นับรายได้ซ้ำ
  const slips = useMemo(() => allSlips.filter((s) => !s.isAdminLedger && s.status !== 'merged'), [allSlips]);
  const [selectedMeetingId, setSelectedMeetingId] = useState<string>(initialMeetingId || 'all');

  useEffect(() => {
    if (initialMeetingId) {
      setSelectedMeetingId(initialMeetingId);
    }
  }, [initialMeetingId]);
  const [filterType, setFilterType] = useState<'all' | 'hybrid' | 'onsite' | 'online'>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'ongoing' | 'upcoming' | 'completed'>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [txFilter, setTxFilter] = useState<'all' | 'approved' | 'pending' | 'cancelled'>('all');
  const [openAdjustmentRow, setOpenAdjustmentRow] = useState<string | null>(null);

  // รายได้แยกตามหลักสูตรที่คำนวณจากทุกบิล (รวมบิลกลุ่มบริษัท) ฝั่ง server
  const [programRevenue, setProgramRevenue] = useState<Record<string, MeetingProgramRevenue>>({});
  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/revenue/programs')
      .then((res) => res.json())
      .then((json) => {
        if (!cancelled && json.success && json.data) setProgramRevenue(json.data);
      })
      .catch((err) => console.error('Failed to load program revenue:', err));
    return () => {
      cancelled = true;
    };
    // คำนวณใหม่เมื่อรายการสลิปเปลี่ยน (เช่น อนุมัติสลิปแล้วกลับมาหน้านี้)
  }, [allSlips]);

  const { sort: sortMeetings, sortProps } = useListSort('revenue-meetings', MEETING_SORTS);

  // Filtered Meetings based on comprehensive filters (เรียงตามที่เลือก)
  const filteredMeetings = useMemo(() => {
    return sortMeetings(
      meetings.filter((m) => {
        const matchType = filterType === 'all' || m.type === filterType;
        const matchStatus = filterStatus === 'all' || m.status === filterStatus;
        const q = searchQuery.toLowerCase().trim();
        const matchSearch =
          !q ||
          m.titleTh.toLowerCase().includes(q) ||
          m.titleEn.toLowerCase().includes(q) ||
          m.location.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q);
        return matchType && matchStatus && matchSearch;
      })
    );
  }, [meetings, filterType, filterStatus, searchQuery, sortMeetings]);

  const hasActiveFilters =
    selectedMeetingId !== 'all' || filterType !== 'all' || filterStatus !== 'all' || searchQuery.trim() !== '';

  const resetAllFilters = () => {
    setSelectedMeetingId('all');
    setFilterType('all');
    setFilterStatus('all');
    setSearchQuery('');
  };

  // Helper to compute effective revenue: strictly approved database revenue
  const getMeetingRevenue = useCallback((m: MeetingItem) => {
    return m.revenue || 0;
  }, []);

  // บิลที่รับเงินแล้วตามเกณฑ์กลาง (ไม่นับบิลชำระภายหลังที่ยังไม่จ่าย) ตรงกับสมุดรายได้
  const approvedSlips = useMemo(() => slips.filter((s) => revenueBucketOf(slipRevenueStatus(s)) === 'received'), [slips]);

  // Grand total of approved revenue across all filtered courses/rounds
  const grandTotalRevenue = useMemo(() => {
    return filteredMeetings.reduce((sum, m) => sum + getMeetingRevenue(m), 0);
  }, [filteredMeetings, getMeetingRevenue]);

  // Selected Meeting / Round data
  const currentMeeting = meetings.find((m) => m.id === selectedMeetingId);

  // Active revenue to display (real data only)
  const displayRevenue = useMemo(() => {
    if (selectedMeetingId === 'all') return grandTotalRevenue;
    const target = filteredMeetings.find((m) => m.id === selectedMeetingId) || currentMeeting;
    return target ? getMeetingRevenue(target) : 0;
  }, [selectedMeetingId, grandTotalRevenue, filteredMeetings, currentMeeting, getMeetingRevenue]);

  // ขอบเขตรอบการประชุมของตัวเลขทั้งหน้า (ตามตัวกรอง)
  const scopeMeetingIds = useMemo(
    () => new Set(selectedMeetingId === 'all' ? filteredMeetings.map((m) => m.id) : [selectedMeetingId]),
    [selectedMeetingId, filteredMeetings]
  );
  const scopedApprovedSlips = useMemo(
    () => approvedSlips.filter((s) => scopeMeetingIds.has(s.meetingId)),
    [approvedSlips, scopeMeetingIds]
  );
  const displayPaidCount = scopedApprovedSlips.length;

  // บิลที่แอดมินยกเลิก: ไม่นับในรายได้และยอดค้างรับ แสดงแยกให้เห็นว่าตัดบิลไหนออก
  const scopedCancelledSlips = useMemo(
    () =>
      slips
        .filter((s) => s.status === 'cancelled' && scopeMeetingIds.has(s.meetingId))
        .sort((a, b) => new Date(b.cancelInfo?.at || 0).getTime() - new Date(a.cancelInfo?.at || 0).getTime()),
    [slips, scopeMeetingIds]
  );
  const cancelledSummary = useMemo(() => {
    const paid = scopedCancelledSlips.filter(wasPaidBeforeCancel);
    return {
      count: scopedCancelledSlips.length,
      amount: scopedCancelledSlips.reduce((t, s) => t + (s.amount || 0), 0),
      paidCount: paid.length,
      paidAmount: paid.reduce((t, s) => t + (s.amount || 0), 0),
    };
  }, [scopedCancelledSlips]);

  // ผู้ลงทะเบียนที่ชำระแล้ว นับคนจริงในบิลกลุ่ม (ไม่ใช่จำนวนบิล)
  const registration = useMemo(() => registrationSummary(scopedApprovedSlips), [scopedApprovedSlips]);

  // ยอดของรอบที่เลือก จากการคำนวณฝั่ง server
  const scopedProgramRevenue = useMemo(() => {
    const ids = selectedMeetingId === 'all' ? filteredMeetings.map((m) => m.id) : [selectedMeetingId];
    const sum = { pendingTotal: 0, pendingBills: 0, payLaterApprovedTotal: 0, payLaterPendingTotal: 0, payLaterPendingBills: 0 };
    ids.forEach((id) => {
      const d = programRevenue[id];
      if (!d) return;
      sum.pendingTotal += d.pendingTotal;
      sum.pendingBills += d.pendingBills;
      sum.payLaterApprovedTotal += d.payLaterApprovedTotal;
      sum.payLaterPendingTotal += d.payLaterPendingTotal;
      sum.payLaterPendingBills += d.payLaterPendingBills;
    });
    return sum;
  }, [selectedMeetingId, filteredMeetings, programRevenue]);

  // ยอดรอตรวจสลิป ไม่รวมบิลชำระภายหลังที่ยังไม่แนบสลิป (แสดงแยกในการ์ดชำระภายหลัง)
  const pendingAmount = scopedProgramRevenue.pendingTotal - scopedProgramRevenue.payLaterPendingTotal;
  const pendingCount = scopedProgramRevenue.pendingBills - scopedProgramRevenue.payLaterPendingBills;
  const payLaterAmount = scopedProgramRevenue.payLaterApprovedTotal + scopedProgramRevenue.payLaterPendingTotal;

  // ─── รายได้แยกตามหลักสูตร (แถวทั้งหมดรวมกันเท่ากับยอดสลิปจริง) ───
  const programTableRows = useMemo(() => {
    const targetMeetings =
      selectedMeetingId === 'all'
        ? filteredMeetings
        : filteredMeetings.filter((m) => m.id === selectedMeetingId);

    return targetMeetings.flatMap((m) =>
      (programRevenue[m.id]?.rows || []).map((r) => ({
        id: `${m.id}_${r.key}`,
        meetingId: m.id,
        meetingName: m.titleTh,
        programName: r.name,
        programType: r.kind,
        dateText: r.dateText || m.date,
        approvedRevenue: r.approvedRevenue,
        pendingRevenue: r.pendingRevenue,
        totalInflow: r.approvedRevenue + r.pendingRevenue,
        approvedPeople: r.approvedPeople,
        pendingPeople: r.pendingPeople,
        // แยก 3 ส่วนไม่ซ้ำกัน: รับเงินแล้ว / ชำระภายหลัง / รอตรวจสลิป
        receivedRevenue: r.approvedRevenue - r.payLaterApprovedRevenue,
        payLaterRevenue: r.payLaterApprovedRevenue + r.payLaterPendingRevenue,
        payLaterApprovedRevenue: r.payLaterApprovedRevenue,
        reviewRevenue: r.pendingRevenue - r.payLaterPendingRevenue,
        payLaterPeople: r.payLaterPeople,
        adjustments: r.adjustments || [],
      }))
    );
  }, [filteredMeetings, selectedMeetingId, programRevenue]);

  // เฉพาะหลักสูตรจริง (ใช้กับกราฟแท่งรายหลักสูตร)
  const allCoursePrograms = useMemo(
    () => programTableRows.filter((p) => p.programType === 'main' || p.programType === 'workshop'),
    [programTableRows]
  );

  const programTableTotals = useMemo(() => {
    const meetingIds = new Set(programTableRows.map((p) => p.meetingId));
    let bills = 0;
    meetingIds.forEach((id) => {
      bills += programRevenue[id]?.approvedBills || 0;
    });
    const total = (field: 'receivedRevenue' | 'payLaterRevenue' | 'payLaterApprovedRevenue' | 'reviewRevenue') =>
      programTableRows.reduce((sum, p) => sum + p[field], 0);
    return {
      received: total('receivedRevenue'),
      payLater: total('payLaterRevenue'),
      payLaterApproved: total('payLaterApprovedRevenue'),
      review: total('reviewRevenue'),
      bills,
    };
  }, [programTableRows, programRevenue]);

  // Slips to display in the recent transaction audit section
  const scopedRecentSlips = useMemo(() => {
    let filtered = slips;
    if (selectedMeetingId !== 'all') {
      filtered = filtered.filter((s) => s.meetingId === selectedMeetingId);
    }
    if (txFilter === 'approved') {
      filtered = filtered.filter((s) => s.status === 'approved');
    } else if (txFilter === 'pending') {
      filtered = filtered.filter((s) => s.status === 'pending');
    } else if (txFilter === 'cancelled') {
      filtered = filtered.filter((s) => s.status === 'cancelled');
    }
    return filtered.slice(0, 8);
  }, [slips, selectedMeetingId, txFilter]);

  const showCancelledBills = () => {
    document.getElementById('revenue-cancelled')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const showPendingTransactions = () => {
    setTxFilter('pending');
    document.getElementById('revenue-transactions')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const [isExportOpen, setIsExportOpen] = useState(false);
  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <AdminPageHeader
        tab="revenue-report"
        title="รายงานรายได้จากการลงทะเบียน"
        description="วิเคราะห์รายได้ ยอดชำระเงิน และสถิติทางการเงินทุกหลักสูตรและรอบการประชุม"
        actions={
          <>
            <HeaderButton icon={FileSpreadsheet} onClick={() => setIsExportOpen(true)}>
              ส่งออกข้อมูล
            </HeaderButton>
          </>
        }
      />

      {isExportOpen && (
        <RevenueExportDialog
          onClose={() => setIsExportOpen(false)}
          slips={slips}
          meetings={filteredMeetings}
          initialMeetingId={selectedMeetingId}
          programRevenue={programRevenue}
        />
      )}

      {/* ─── 2. ตัวกรองและรอบการประชุม (กำหนดขอบเขตตัวเลขทั้งหน้า) ─── */}
      <Toolbar
        search={<SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="ค้นหาชื่อการประชุม, สถานที่, หรือรหัสโครงการ..." />}
        sort={<SortSelect {...sortProps} />}
        actions={
          hasActiveFilters && (
            <Btn variant="ghost" icon={RotateCcw} onClick={resetAllFilters}>
              ล้างตัวกรอง
            </Btn>
          )
        }
        filters={
          <>
            <Segmented
              value={filterType}
              onChange={setFilterType}
              options={[
                { id: 'all', label: 'ทุกรูปแบบ' },
                { id: 'hybrid', label: 'ผสมผสาน' },
                { id: 'onsite', label: 'ที่งาน' },
                { id: 'online', label: 'ออนไลน์' },
              ]}
            />
            <FilterSelect
              label="สถานะโครงการ"
              value={filterStatus}
              onChange={(v) => setFilterStatus(v as typeof filterStatus)}
              options={[
                { value: 'all', label: 'ทุกสถานะโครงการ' },
                { value: 'ongoing', label: 'กำลังจัดงาน' },
                { value: 'upcoming', label: 'รอเริ่มงาน' },
                { value: 'completed', label: 'เสร็จสิ้นแล้ว' },
              ]}
            />
          </>
        }
        footer={
          <div className="flex flex-col md:flex-row md:items-center gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-600 shrink-0">
              <Layers className="w-4 h-4 text-brand-600" />
              <span>รอบการประชุม</span>
              <span className="text-[11px] font-semibold text-slate-400">
                ({filteredMeetings.length} จาก {meetings.length})
              </span>
            </div>
            <div className="relative flex-1 min-w-0">
              <CalendarDays className="w-4 h-4 text-brand-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  id="revenue-meeting-select"
                  value={selectedMeetingId}
                  onChange={(e) => setSelectedMeetingId(e.target.value)}
                  className="w-full appearance-none bg-slate-50 hover:bg-slate-100/80 border border-slate-200 text-slate-800 text-xs sm:text-sm font-bold rounded-xl pl-10 pr-10 py-2.5 focus:outline-none focus:ring-2 focus:ring-brand-600/20 focus:border-brand-600 transition cursor-pointer shadow-2xs truncate"
                >
                  <option value="all">
                    🌐 รวมทุกรอบที่กรอง — ฿
                    {grandTotalRevenue >= 1000000
                      ? `${(grandTotalRevenue / 1000000).toFixed(2)}M`
                      : grandTotalRevenue.toLocaleString()}
                  </option>
                  {filteredMeetings.map((m) => {
                    const mRev = getMeetingRevenue(m);
                    return (
                      <option key={m.id} value={m.id}>
                        📅 {m.titleTh} ({m.id}) — ฿
                        {mRev >= 1000000 ? `${(mRev / 1000000).toFixed(2)}M` : mRev.toLocaleString()}
                      </option>
                    );
                  })}
                </select>
              <ChevronDown className="w-4 h-4 text-slate-500 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
            {selectedMeetingId !== 'all' && (
              <Btn variant="ghost" icon={X} onClick={() => setSelectedMeetingId('all')}>
                ดูภาพรวมทุกรอบ
              </Btn>
            )}
          </div>
        }
      />

      {/* ─── 3. ตัวเลขการเงินหลัก ─── */}
      <StatGrid cols={cancelledSummary.count > 0 ? 5 : 4}>
        <StatCard
          label={selectedMeetingId === 'all' ? 'รับเงินแล้ว' : 'รับเงินแล้วรอบนี้'}
          value={`฿${displayRevenue.toLocaleString()}`}
          icon={DollarSign}
          tone="blue"
          active
          hint={selectedMeetingId === 'all' ? `จาก ${filteredMeetings.length} รอบการประชุม` : currentMeeting?.id}
        />
        <StatCard
          label="ค้างชำระและรอตรวจสอบ"
          value={`฿${(payLaterAmount + pendingAmount).toLocaleString()}`}
          hint={`${REVENUE_BUCKET.outstanding.th} ฿${payLaterAmount.toLocaleString()} · ${REVENUE_BUCKET.review.th} ฿${pendingAmount.toLocaleString()}`}
          icon={Clock}
          tone="amber"
          onClick={pendingCount > 0 ? showPendingTransactions : undefined}
        />
        <StatCard
          label="ผู้ชำระค่าลงทะเบียนแล้ว"
          value={registration.people.toLocaleString()}
          unit="คน"
          hint={`จาก ${displayPaidCount.toLocaleString()} บิลที่รับเงินแล้ว`}
          icon={Users}
          tone="green"
        />
        <StatCard
          label="รายได้เฉลี่ยต่อคน"
          value={`฿${registration.avgPerPerson.toLocaleString()}`}
          hint="เฉพาะค่าลงทะเบียน นับคนจริงในบิลกลุ่ม"
          icon={TrendingUp}
          tone="violet"
        />
        {cancelledSummary.count > 0 && (
          <StatCard
            label="บิลที่ยกเลิก"
            value={`฿${cancelledSummary.amount.toLocaleString()}`}
            hint={`${cancelledSummary.count.toLocaleString()} บิล ไม่นับในรายได้แล้ว${
              cancelledSummary.paidCount > 0 ? ` · เคยรับเงิน ฿${cancelledSummary.paidAmount.toLocaleString()}` : ''
            }`}
            icon={Ban}
            tone="slate"
            onClick={showCancelledBills}
          />
        )}
      </StatGrid>

      {/* ─── 4. กราฟวิเคราะห์รายได้ ─── */}
      <RevenueAnalyticsDeck
        meetings={filteredMeetings}
        slips={slips}
        programRevenue={programRevenue}
        selectedMeetingId={selectedMeetingId}
        onSelectMeeting={setSelectedMeetingId}
        onShowPending={showPendingTransactions}
      />

      {/* ─── 5. DEEP-DIVE COURSE BREAKDOWN TABLE ─── */}
      <div className="bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-7 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-50 text-brand-600">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                ตารางสรุปรายได้แยกตามหลักสูตรจริงในฐานข้อมูล
              </h3>
              <p className="text-xs text-slate-500">
                แจกยอดทุกบิลรวมบิลกลุ่มบริษัทตามหลักสูตรที่ผู้ลงทะเบียนแต่ละคนเลือก แยกยอดรับเงินแล้ว ค้างชำระ และรอตรวจสอบ
              </p>
            </div>
          </div>
          <div className="text-xs font-bold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0 self-start sm:self-auto">
            {allCoursePrograms.length} หลักสูตร
          </div>
        </div>

        {/* Breakdown Table Grid */}
        <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
          <table className="w-full min-w-[760px] text-left text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                <th className="py-3 px-3.5 rounded-l-xl">หลักสูตร / โครงการ</th>
                <th className="py-3 px-3">ประเภท</th>
                <th className="py-3 px-3 text-center">ผู้ลงทะเบียนที่อนุมัติ</th>
                <th className="py-3 px-3 text-right">รอตรวจสอบ</th>
                <th className="py-3 px-3 text-right">ค้างชำระ</th>
                <th className="py-3 px-3 text-right">รับเงินแล้ว (บาท)</th>
                <th className="py-3 px-3 text-center rounded-r-xl">สัดส่วนรายได้</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 font-medium">
              {programTableRows.map((p) => {
                const isMain = p.programType === 'main';
                const isCourse = p.programType === 'main' || p.programType === 'workshop';
                const pct =
                  programTableTotals.received > 0
                    ? Number(((p.receivedRevenue / programTableTotals.received) * 100).toFixed(1))
                    : 0;

                const hasAdjustments = p.programType === 'adjustment' && p.adjustments.length > 0;
                const adjustmentOpen = hasAdjustments && openAdjustmentRow === p.id;

                return (
                  <React.Fragment key={p.id}>
                  <tr className="hover:bg-blue-50/30 transition">
                    <td className="py-3.5 px-3.5">
                      <div className="font-extrabold text-slate-900">{p.programName}</div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                        <span className="font-semibold text-slate-700">{p.meetingName}</span>
                        <span>•</span>
                        <span className="text-slate-400">{p.dateText}</span>
                      </div>
                      {hasAdjustments && (
                        <button
                          type="button"
                          onClick={() => setOpenAdjustmentRow(adjustmentOpen ? null : p.id)}
                          className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-brand-600 hover:underline"
                        >
                          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${adjustmentOpen ? 'rotate-180' : ''}`} />
                          {adjustmentOpen ? 'ซ่อนที่มาของยอด' : `ดูที่มาของยอด ${p.adjustments.length} บิล`}
                        </button>
                      )}
                    </td>
                    <td className="py-3.5 px-3">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-bold ${
                          isMain
                            ? 'bg-blue-100 text-brand-600'
                            : isCourse
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isMain ? 'Main Program' : isCourse ? 'Workshop' : 'รายได้อื่น'}
                      </span>
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <span className="font-extrabold text-slate-900">{p.approvedPeople}</span>
                      <span className="text-xs text-slate-500"> คน</span>
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      {p.reviewRevenue > 0 ? (
                        <span className="text-amber-700 font-bold text-xs bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                          +฿{p.reviewRevenue.toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-slate-400 text-xs">-</span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-right">
                      {p.payLaterRevenue > 0 ? (
                        <span className="inline-flex flex-col items-end">
                          <span className="text-rose-700 font-bold text-xs bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                            ฿{p.payLaterRevenue.toLocaleString()}
                          </span>
                          <span className="text-[10px] text-slate-500 mt-0.5">{p.payLaterPeople} คน</span>
                        </span>
                      ) : (
                        <span className="text-slate-400 text-xs">-</span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-right font-black text-slate-900 text-sm sm:text-base">
                      ฿{p.receivedRevenue.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-3 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <div className="w-16 bg-slate-100 rounded-full h-2 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${isMain ? 'bg-brand-600' : isCourse ? 'bg-emerald-500' : 'bg-slate-400'}`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                        <span className="text-xs font-bold text-slate-700 w-10 text-right">{pct}%</span>
                      </div>
                    </td>
                  </tr>
                  {adjustmentOpen && (
                    <tr className="bg-slate-50/70">
                      <td colSpan={7} className="px-3.5 pb-4 pt-1">
                        <p className="text-[11px] text-slate-600 leading-relaxed mb-2.5">
                          ยอดเงินของบิลเหล่านี้ไม่เท่ากับผลรวมราคารายหลักสูตรที่บันทึกไว้ในบิล ระบบลงยอดหลักสูตรตามราคาที่บันทึก
                          แล้วนำส่วนที่ต่างมาไว้ในแถวนี้ เพื่อให้ยอดรวมทุกแถวเท่ากับยอดสลิปจริง ค่าติดลบหมายถึงยอดบิลต่ำกว่าราคาที่บันทึก
                          เช่น มีการแก้ยอดบิลหรือให้ส่วนลดระดับบิลโดยไม่ได้ปรับราคารายคน ค่าบวกหมายถึงยอดบิลสูงกว่าราคาที่บันทึก
                        </p>
                        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
                          <table className="w-full text-[11px] sm:text-xs">
                            <thead>
                              <tr className="text-slate-500 font-bold border-b border-slate-100">
                                <th className="py-2 px-3 text-left">รหัสการลงทะเบียน</th>
                                <th className="py-2 px-3 text-left">ผู้ชำระ</th>
                                <th className="py-2 px-3 text-left">สถานะ</th>
                                <th className="py-2 px-3 text-right">ราคารายหลักสูตรรวม</th>
                                <th className="py-2 px-3 text-right">ยอดบิลจริง</th>
                                <th className="py-2 px-3 text-right">ส่วนต่าง</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {p.adjustments.map((a) => (
                                <tr key={a.slipId}>
                                  <td className="py-2 px-3 font-mono text-slate-700">{a.ticketCode || a.slipId.slice(0, 8)}</td>
                                  <td className="py-2 px-3 text-slate-800 font-semibold">{a.payer}</td>
                                  <td className="py-2 px-3 text-slate-600">
                                    {a.payLater ? REVENUE_BUCKET.outstanding.th : a.approved ? REVENUE_BUCKET.received.th : REVENUE_BUCKET.review.th}
                                  </td>
                                  <td className="py-2 px-3 text-right text-slate-700">฿{a.itemsTotal.toLocaleString()}</td>
                                  <td className="py-2 px-3 text-right text-slate-700">฿{a.billAmount.toLocaleString()}</td>
                                  <td className={`py-2 px-3 text-right font-extrabold ${a.diff < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                                    {a.diff > 0 ? '+' : ''}฿{a.diff.toLocaleString()}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-gradient-to-r from-blue-50/80 to-indigo-50/80 font-black border-t-2 border-brand-600/30">
                <td className="py-3.5 px-3.5 rounded-l-xl text-slate-900">
                  รวมรายได้ทั้งหมด
                </td>
                <td className="py-3.5 px-3 text-xs text-slate-600">ทุกประเภท</td>
                <td className="py-3.5 px-3 text-center text-slate-900">{programTableTotals.bills} บิล</td>
                <td className="py-3.5 px-3 text-right text-amber-800 text-xs">
                  {programTableTotals.review > 0 ? `+฿${programTableTotals.review.toLocaleString()}` : '-'}
                </td>
                <td className="py-3.5 px-3 text-right text-rose-700 text-xs">
                  {programTableTotals.payLater > 0 ? `฿${programTableTotals.payLater.toLocaleString()}` : '-'}
                </td>
                <td className="py-3.5 px-3 text-right text-base sm:text-lg text-brand-600">
                  ฿{programTableTotals.received.toLocaleString()}
                </td>
                <td className="py-3.5 px-3 text-center rounded-r-xl">
                  {programTableTotals.received + programTableTotals.payLaterApproved === displayRevenue ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blossom-300 text-slate-950 text-xs font-black">
                      <Check className="w-3.5 h-3.5" />
                      <span>ตรงกับยอดรวม</span>
                    </span>
                  ) : (
                    <span
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-black"
                      title={`ยอดรายได้รวมของหน้านี้ ฿${displayRevenue.toLocaleString()}`}
                    >
                      ต่างจากยอดรวม ฿{Math.abs(displayRevenue - programTableTotals.received - programTableTotals.payLaterApproved).toLocaleString()}
                    </span>
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* ─── 6. บิลที่ยกเลิก (ไม่นับในรายได้) ─── */}
      {cancelledSummary.count > 0 && (
        <div id="revenue-cancelled" className="scroll-mt-24 bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 lg:p-7 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-slate-100 text-slate-600">
                <Ban className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 text-balance">บิลที่ยกเลิก</h3>
                <p className="text-xs text-slate-500 text-pretty">
                  ยอดของบิลเหล่านี้ไม่นับในรายได้ ยอดค้างรับ และตารางแยกหลักสูตรด้านบน
                  {cancelledSummary.paidCount > 0 &&
                    ` มี ${cancelledSummary.paidCount} บิลที่เคยรับเงินแล้ว รวม ฿${cancelledSummary.paidAmount.toLocaleString()} เรื่องการคืนเงินดำเนินการนอกระบบ`}
                </p>
              </div>
            </div>
            <div className="text-xs font-bold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200 shrink-0 self-start sm:self-auto">
              {cancelledSummary.count} บิล · ฿{cancelledSummary.amount.toLocaleString()}
            </div>
          </div>

          <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
            <table className="w-full min-w-[760px] text-left text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <th className="py-3 px-3.5 rounded-l-xl">รหัสการลงทะเบียน / ผู้ชำระ</th>
                  <th className="py-3 px-3">รอบการประชุม</th>
                  <th className="py-3 px-3">สถานะก่อนยกเลิก</th>
                  <th className="py-3 px-3">ยกเลิกเมื่อ</th>
                  <th className="py-3 px-3">เหตุผล</th>
                  <th className="py-3 px-3 text-right rounded-r-xl">ยอดเงิน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {scopedCancelledSlips.map((s) => {
                  const m = meetings.find((mtg) => mtg.id === s.meetingId);
                  const paid = wasPaidBeforeCancel(s);
                  return (
                    <tr key={s.id} className="hover:bg-slate-50 transition">
                      <td className="py-3 px-3.5">
                        <div className="font-mono text-[11px] text-slate-500">{s.refNo || s.id.slice(0, 8)}</div>
                        <div className="font-extrabold text-slate-900">{s.nameTh}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-slate-800 line-clamp-1">{m ? m.titleTh : s.meetingId}</div>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                            paid ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-slate-50 text-slate-600 border-slate-200'
                          }`}
                        >
                          {cancelledFromText(s)}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-600 whitespace-nowrap">
                        {s.cancelInfo?.at
                          ? new Date(s.cancelInfo.at).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' })
                          : '-'}
                        {s.cancelInfo?.by && <div className="text-slate-400">โดย {s.cancelInfo.by}</div>}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-700 max-w-[240px] text-pretty">{s.cancelInfo?.reason || '-'}</td>
                      <td className="py-3 px-3 text-right font-black text-slate-500 line-through decoration-slate-400">
                        ฿{(s.amount || 0).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ─── 7. RECENT REVENUE TRANSACTIONS LOG ─── */}
      <div id="revenue-transactions" className="scroll-mt-24 bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 lg:p-7 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-50 text-brand-600">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900">
                รายการสลิปและธุรกรรมรายได้ล่าสุด
              </h3>
              <p className="text-xs text-slate-500">
                ตรวจสอบความถูกต้องของรายการโอนเงินและสลิปที่ส่งเข้ามาในรอบที่เลือก
              </p>
            </div>
          </div>

          {/* Quick Filter: All, Approved, Pending */}
          <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold self-start sm:self-auto overflow-x-auto max-w-full">
            <button
              onClick={() => setTxFilter('all')}
              className={`px-3 py-1 rounded-lg transition cursor-pointer whitespace-nowrap ${
                txFilter === 'all' ? 'bg-white text-brand-600 shadow-xs font-black' : 'text-slate-600'
              }`}
            >
              ทั้งหมด
            </button>
            <button
              onClick={() => setTxFilter('approved')}
              className={`px-3 py-1 rounded-lg transition cursor-pointer whitespace-nowrap ${
                txFilter === 'approved' ? 'bg-white text-emerald-700 shadow-xs font-black' : 'text-slate-600'
              }`}
            >
              อนุมัติแล้ว
            </button>
            <button
              onClick={() => setTxFilter('pending')}
              className={`px-3 py-1 rounded-lg transition cursor-pointer whitespace-nowrap ${
                txFilter === 'pending' ? 'bg-white text-amber-700 shadow-xs font-black' : 'text-slate-600'
              }`}
            >
              รอตรวจสอบ
            </button>
            <button
              onClick={() => setTxFilter('cancelled')}
              className={`px-3 py-1 rounded-lg transition cursor-pointer whitespace-nowrap ${
                txFilter === 'cancelled' ? 'bg-white text-slate-800 shadow-xs font-black' : 'text-slate-600'
              }`}
            >
              ยกเลิก
            </button>
          </div>
        </div>

        {scopedRecentSlips.length > 0 ? (
          <div className="overflow-x-auto -mx-4 sm:mx-0 px-4 sm:px-0">
            <table className="w-full min-w-[580px] text-left text-xs sm:text-sm">
              <thead>
                <tr className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                  <th className="py-3 px-3.5 rounded-l-xl">ผู้ชำระเงิน / สมาชิก</th>
                  <th className="py-3 px-3">รอบการประชุม / หลักสูตร</th>
                  <th className="py-3 px-3">ธนาคาร & วันที่โอน</th>
                  <th className="py-3 px-3 text-right">ยอดเงิน</th>
                  <th className="py-3 px-3 text-center rounded-r-xl">สถานะ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-medium">
                {scopedRecentSlips.map((s) => {
                  const m = meetings.find((mtg) => mtg.id === s.meetingId);
                  const isApproved = s.status === 'approved';
                  const isPending = s.status === 'pending';
                  const isCancelled = s.status === 'cancelled';

                  return (
                    <tr key={s.id} className="hover:bg-slate-50 transition">
                      <td className="py-3.5 px-3.5">
                        <div className="font-extrabold text-slate-900">{s.nameTh}</div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5">
                          {s.memberCode && <span className="text-brand-600 font-bold">[{s.memberCode}]</span>}
                          <span>{s.phone}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="font-bold text-slate-800 line-clamp-1">{m ? m.titleTh : s.meetingId}</div>
                        <div className="text-[11px] text-slate-500">{s.ticketType}</div>
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="font-bold text-slate-700">{s.bank || 'ธนาคารพาณิชย์'}</div>
                        <div className="text-[11px] text-slate-400">
                          {s.transferDate} {s.transferTime ? `• ${s.transferTime}` : ''}
                        </div>
                      </td>
                      <td
                        className={`py-3.5 px-3 text-right font-black text-sm sm:text-base ${
                          isCancelled || s.status === 'rejected' ? 'text-slate-400 line-through decoration-slate-400' : 'text-slate-900'
                        }`}
                      >
                        ฿{s.amount.toLocaleString()}
                      </td>
                      <td className="py-3.5 px-3 text-center">
                        {isApproved ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>อนุมัติแล้ว</span>
                          </span>
                        ) : isPending ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-xs font-bold">
                            <Clock className="w-3.5 h-3.5" />
                            <span>รอตรวจสอบ</span>
                          </span>
                        ) : isCancelled ? (
                          <span
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold"
                            title={s.cancelInfo?.reason || undefined}
                          >
                            <Ban className="w-3.5 h-3.5" />
                            <span>ยกเลิก</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold">
                            <XCircle className="w-3.5 h-3.5" />
                            <span>ปฏิเสธ</span>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-8 text-center bg-slate-50/50 rounded-xl border border-dashed border-slate-200 space-y-1">
            <Receipt className="w-6 h-6 text-slate-300 mx-auto" />
            <p className="text-xs font-bold text-slate-600">ไม่มีรายการสลิปในตัวกรองนี้</p>
            <p className="text-[11px] text-slate-400">เลือกรอบการประชุมหรือล้างตัวกรองเพื่อดูรายการทั้งหมด</p>
          </div>
        )}
      </div>
    </div>
  );
}
