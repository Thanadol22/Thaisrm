'use client';

import React from 'react';
import { ExportDialog, type ExportColumn, type ExportFilter, type ExportSelections } from './ExportDialog';
import type { ExportChart, ExportSummaryTable, ExportTone } from '@/lib/export/tableExport';
import type { MeetingProgramRevenue } from '@/lib/services/programRevenueService';
import { MeetingItem, SlipItem, slipRevenueAmount } from './types';

/* ─── ส่งออกรายงานรายได้: รายการบิลชำระเงิน + สรุปรายได้แยกรอบและแยกหลักสูตร ───────
 * แบ่งสถานะการเงินแบบเดียวกับหน้ารายงานรายได้: รับเงินแล้ว / ชำระภายหลัง / รอตรวจสลิป
 */

type MoneyStatus = 'received' | 'payLater' | 'review' | 'rejected';

const MONEY_TEXT: Record<MoneyStatus, string> = {
  received: 'รับเงินแล้ว',
  payLater: 'ชำระภายหลัง',
  review: 'รอตรวจสลิป',
  rejected: 'ไม่อนุมัติ',
};
const MONEY_TONE: Record<MoneyStatus, ExportTone> = { received: 'green', payLater: 'violet', review: 'amber', rejected: 'red' };

// เกณฑ์เดียวกับการคำนวณรายได้ฝั่ง server (programRevenueService)
const NO_SLIP_URLS = new Set(['PAY_LATER', 'pay_later_pending', '/placeholder-slip.png', 'GROUP_REGISTRATION', 'GROUP_MEMBERSHIP']);
const isUnpaidPayLater = (s: SlipItem) => {
  const url = s.slipUrl || '';
  const hasActualSlip = Boolean(url) && !NO_SLIP_URLS.has(url) && !url.startsWith('TEMP_');
  const payLater =
    url === 'PAY_LATER' ||
    url === 'pay_later_pending' ||
    (typeof s.bank === 'string' && (s.bank.includes('ชำระเงินภายหลัง') || s.bank.toLowerCase().includes('pay later')));
  return payLater && !hasActualSlip && Number(s.amount) > 0;
};

const moneyStatus = (s: SlipItem): MoneyStatus => {
  if (s.status === 'rejected') return 'rejected';
  if (isUnpaidPayLater(s)) return 'payLater';
  return s.status === 'approved' ? 'received' : 'review';
};

type BillType = 'person' | 'group' | 'membership' | 'addOn' | 'formatChange';
const BILL_TYPE_TEXT: Record<BillType, string> = {
  person: 'ลงทะเบียนรายบุคคล',
  group: 'ลงทะเบียนกลุ่มบริษัท',
  membership: 'สมัครสมาชิก',
  addOn: 'ลงทะเบียนเพิ่มเติม',
  formatChange: 'เปลี่ยนรูปแบบการเข้าร่วม',
};
const billType = (s: SlipItem): BillType => {
  if (s.isGroupConference) return 'group';
  if (s.isMembershipRegistration || s.isGroupMembership) return 'membership';
  if (s.isFormatChange) return 'formatChange';
  if (s.isAddOn) return 'addOn';
  return 'person';
};

const slipDate = (s: SlipItem) => {
  if (s.transferDate) return [s.transferDate, s.transferTime].filter(Boolean).join(' ');
  return s.createdAt ? new Date(s.createdAt).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' }) : '-';
};

export interface RevenueExportDialogProps {
  onClose: () => void;
  /** บิลทั้งหมด (ไม่รวมบันทึกแยกของผู้ดูแลระบบ) */
  slips: SlipItem[];
  /** รอบการประชุมตามตัวกรองของหน้า เรียงแบบเดียวกับหน้าจอ */
  meetings: MeetingItem[];
  initialMeetingId: string;
  programRevenue: Record<string, MeetingProgramRevenue>;
}

export function RevenueExportDialog({ onClose, slips, meetings, initialMeetingId, programRevenue }: RevenueExportDialogProps) {
  const meetingIds = new Set(meetings.map((m) => m.id));
  const rows = slips.filter((s) => meetingIds.has(s.meetingId));
  const meetingName = (id: string) => meetings.find((m) => m.id === id)?.titleTh || id;

  const filters: ExportFilter<SlipItem>[] = [
    {
      id: 'meeting',
      display: 'dropdown',
      label: 'รอบการประชุม',
      multi: true,
      allLabel: 'ทุกรอบ',
      // แสดงทุกรอบ รอบที่ไม่มีบิลจะเป็น 0 และเลือกไม่ได้
      options: meetings.map((m) => ({ value: m.id, label: m.titleTh })),
      test: (s, v) => s.meetingId === v,
    },
    {
      id: 'money',
      label: 'สถานะการเงิน',
      multi: true,
      allLabel: 'ทุกสถานะ',
      options: (['received', 'payLater', 'review', 'rejected'] as const).map((k) => ({ value: k, label: MONEY_TEXT[k] })),
      test: (s, v) => moneyStatus(s) === v,
    },
    {
      id: 'type',
      label: 'ประเภทรายการ',
      multi: true,
      allLabel: 'ทุกประเภท',
      options: (['person', 'group', 'addOn', 'membership', 'formatChange'] as const).map((k) => ({ value: k, label: BILL_TYPE_TEXT[k] })),
      test: (s, v) => billType(s) === v,
    },
  ];

  const text = (v?: string | null) => ({ text: v || '-' });
  const columns: ExportColumn<SlipItem>[] = [
    { key: 'no', label: 'ลำดับ', width: 7, align: 'center', locked: true, cell: (_, i) => ({ text: String(i + 1), num: i + 1 }) },
    { key: 'date', label: 'วันที่ชำระ', width: 18, cell: (s) => text(slipDate(s)) },
    { key: 'refNo', label: 'เลขอ้างอิง', width: 16, cell: (s) => text(s.refNo) },
    { key: 'name', label: 'ชื่อผู้ชำระ', width: 28, locked: true, cell: (s) => text(s.nameTh) },
    { key: 'workplace', label: 'หน่วยงาน', width: 28, wrap: true, defaultOn: false, cell: (s) => text(s.workplace) },
    { key: 'meeting', label: 'การประชุม', width: 28, wrap: true, cell: (s) => text(meetingName(s.meetingId)) },
    { key: 'type', label: 'ประเภทรายการ', width: 20, cell: (s) => text(BILL_TYPE_TEXT[billType(s)]) },
    {
      key: 'items',
      label: 'รายการที่ชำระ',
      width: 40,
      wrap: true,
      cell: (s) => text((s.selectedActivities || []).map((a) => a.name).filter(Boolean).join(', ') || s.ticketType),
    },
    { key: 'people', label: 'จำนวนคน', width: 10, align: 'center', defaultOn: false, cell: (s) => ({ text: String(s.headcount || 1), num: s.headcount || 1 }) },
    { key: 'amount', label: 'ยอดเงิน บาท', width: 14, align: 'right', numFmt: '#,##0', locked: true, cell: (s) => ({ text: (s.amount || 0).toLocaleString('th-TH'), num: s.amount || 0 }) },
    { key: 'bank', label: 'ช่องทางชำระ', width: 20, defaultOn: false, cell: (s) => text(s.bank) },
    {
      key: 'money',
      label: 'สถานะการเงิน',
      width: 16,
      align: 'center',
      locked: true,
      cell: (s) => {
        const k = moneyStatus(s);
        return { text: MONEY_TEXT[k], tone: MONEY_TONE[k] };
      },
    },
    { key: 'email', label: 'อีเมล', width: 28, defaultOn: false, cell: (s) => text(s.email) },
    { key: 'phone', label: 'โทรศัพท์', width: 15, defaultOn: false, cell: (s) => text(s.phone) },
  ];

  const sumBy = (list: SlipItem[], k: MoneyStatus) => list.filter((s) => moneyStatus(s) === k).reduce((t, s) => t + slipRevenueAmount(s), 0);

  const stats = (list: SlipItem[]) => {
    const rejected = sumBy(list, 'rejected');
    return [
      { label: 'รับเงินแล้ว บาท', value: sumBy(list, 'received'), tone: 'green' as const },
      { label: 'ชำระภายหลัง บาท', value: sumBy(list, 'payLater'), tone: 'violet' as const },
      { label: 'รอตรวจสลิป บาท', value: sumBy(list, 'review'), tone: 'amber' as const },
      ...(rejected ? [{ label: 'ไม่อนุมัติ บาท', value: rejected, tone: 'red' as const }] : []),
    ];
  };

  const tables = (list: SlipItem[], sel: ExportSelections): ExportSummaryTable[] => {
    const ids = [...new Set(list.map((s) => s.meetingId))];
    const byMeeting = meetings
      .filter((m) => ids.includes(m.id))
      .map((m) => {
        const ms = list.filter((s) => s.meetingId === m.id);
        return [m.titleTh, ms.length, sumBy(ms, 'received'), sumBy(ms, 'payLater'), sumBy(ms, 'review'), ms.reduce((t, s) => t + slipRevenueAmount(s), 0)];
      });
    const total = (i: number) => byMeeting.reduce((t, r) => t + Number(r[i] || 0), 0);
    const result: ExportSummaryTable[] = [
      {
        title: 'รายได้แยกตามรอบการประชุม',
        headers: ['การประชุม', 'จำนวนบิล', 'รับเงินแล้ว บาท', 'ชำระภายหลัง บาท', 'รอตรวจสลิป บาท', 'รวม บาท'],
        rows: byMeeting,
        total: ['รวม', total(1), total(2), total(3), total(4), total(5)],
      },
    ];

    // แยกหลักสูตรใช้ยอดที่แบ่งตามหลักสูตรจากฝั่ง server (ตัวเลขเดียวกับตารางในหน้า) จึงแสดงเมื่อไม่ได้กรองประเภทรายการ
    if (!(sel.type?.length > 0)) {
      const programRows = ids.flatMap((id) =>
        (programRevenue[id]?.rows || []).map((r) => [
          r.name,
          meetingName(id),
          r.approvedRevenue - r.payLaterApprovedRevenue,
          r.payLaterApprovedRevenue + r.payLaterPendingRevenue,
          r.pendingRevenue - r.payLaterPendingRevenue,
          r.approvedPeople,
        ])
      );
      if (programRows.length > 0) {
        const pt = (i: number) => programRows.reduce((t, r) => t + Number(r[i] || 0), 0);
        result.push({
          title: 'รายได้แยกตามหลักสูตร',
          headers: ['หลักสูตร', 'การประชุม', 'รับเงินแล้ว บาท', 'ชำระภายหลัง บาท', 'รอตรวจสลิป บาท', 'ผู้ชำระแล้ว คน'],
          rows: programRows,
          total: ['รวม', '', pt(2), pt(3), pt(4), pt(5)],
        });
      }
    }
    return result;
  };

  const charts = (list: SlipItem[], sel: ExportSelections): ExportChart[] => {
    const ids = [...new Set(list.map((s) => s.meetingId))];
    const result: ExportChart[] = [
      {
        title: 'ยอดเงินตามสถานะการเงิน',
        unit: 'บาท',
        bars: (['received', 'payLater', 'review', 'rejected'] as const)
          .map((k) => ({ label: MONEY_TEXT[k], value: sumBy(list, k), tone: MONEY_TONE[k] }))
          .filter((b) => b.value > 0 || b.tone !== 'red'),
      },
      {
        title: 'ยอดเงินตามประเภทรายการ',
        unit: 'บาท',
        bars: (['person', 'group', 'addOn', 'membership', 'formatChange'] as const)
          .map((k) => ({ label: BILL_TYPE_TEXT[k], value: list.filter((s) => billType(s) === k && moneyStatus(s) !== 'rejected').reduce((t, s) => t + slipRevenueAmount(s), 0) }))
          .filter((b) => b.value > 0),
      },
    ];
    if (ids.length > 1) {
      result.push({
        title: 'รายได้รับเงินแล้วแยกตามรอบการประชุม',
        unit: 'บาท',
        bars: meetings.filter((m) => ids.includes(m.id)).map((m) => ({ label: m.titleTh, value: sumBy(list.filter((s) => s.meetingId === m.id), 'received') })),
      });
    }
    if (!(sel.type?.length > 0)) {
      const programBars = ids.flatMap((id) =>
        (programRevenue[id]?.rows || [])
          .map((r) => ({ label: ids.length > 1 ? `${r.name} · ${meetingName(id)}` : r.name, value: r.approvedRevenue - r.payLaterApprovedRevenue }))
          .filter((b) => b.value > 0)
      );
      if (programBars.length > 0) result.push({ title: 'รายได้รับเงินแล้วแยกตามหลักสูตร', unit: 'บาท', bars: programBars });
    }
    return result;
  };

  const time = (s: SlipItem) => new Date(s.createdAt || s.transferDate || 0).getTime() || 0;

  return (
    <ExportDialog
      onClose={onClose}
      title="รายงานรายได้จากการลงทะเบียน"
      rows={rows}
      rowKey={(s) => s.id}
      filters={filters}
      initial={{ meeting: initialMeetingId === 'all' ? [] : [initialMeetingId] }}
      columns={columns}
      sorts={[
        { id: 'newest', label: 'ล่าสุดก่อน', compare: (a, b) => time(b) - time(a) },
        { id: 'oldest', label: 'เก่าสุดก่อน', compare: (a, b) => time(a) - time(b) },
        { id: 'amount', label: 'ยอดเงินมากไปน้อย', compare: (a, b) => (b.amount || 0) - (a.amount || 0) },
      ]}
      stats={stats}
      tables={tables}
      charts={charts}
      fileSlug="revenue_report"
      sheetName="รายการชำระเงิน"
      unit="บิล"
    />
  );
}
