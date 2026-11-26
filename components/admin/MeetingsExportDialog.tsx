'use client';

import React from 'react';
import { ExportDialog, type ExportColumn, type ExportFilter } from './ExportDialog';
import type { ExportTone } from '@/lib/export/tableExport';
import { MeetingItem } from './types';
import { sortAmountDesc, sortCountDesc, sortCustom, sortNameAsc, sortNewest, sortOldest, timeOf } from '@/lib/listSort';

/* ─── ส่งออกรายการการประชุม (หน้าประวัติการประชุม) ───────────────────────────── */

const STATUS_TEXT: Record<MeetingItem['status'], string> = { ongoing: 'กำลังจัดงาน', upcoming: 'รอเริ่มงาน', completed: 'เสร็จสิ้น' };
const STATUS_TONE: Record<MeetingItem['status'], ExportTone> = { ongoing: 'green', upcoming: 'amber', completed: 'slate' };
const TYPE_TEXT: Record<MeetingItem['type'], string> = { onsite: 'ออนไซต์', online: 'ออนไลน์', hybrid: 'ออนไลน์และออนไซต์' };
const TYPE_TONE: Record<MeetingItem['type'], ExportTone> = { onsite: 'blue', online: 'violet', hybrid: 'teal' };

/**
 * วันจัดงานของรอบประชุม ใช้หาว่ารอบไหนล่าสุด
 * ห้ามใช้ตัวเลขในรหัส เพราะรหัสปนกันทั้งปี ค.ศ. (TSRM2023) และเลขรอบ (TSRM34)
 */
const meetingTime = (m: MeetingItem) => timeOf(m.meetingDate);

/** เรียงรอบการประชุมแบบเดียวกับหน้าจอ: กำลังจัด → รอเริ่ม → เสร็จสิ้น แล้ววันจัดงานล่าสุดก่อน */
export function compareMeetings(a: MeetingItem, b: MeetingItem) {
  const STATUS_PRIORITY: Record<string, number> = { ongoing: 1, upcoming: 2, completed: 3 };
  const pA = STATUS_PRIORITY[a.status] || 99;
  const pB = STATUS_PRIORITY[b.status] || 99;
  if (pA !== pB) return pA - pB;
  const tA = meetingTime(a);
  const tB = meetingTime(b);
  if (tA !== tB) {
    if (tA === null) return 1;
    if (tB === null) return -1;
    return tB - tA;
  }
  return b.id.localeCompare(a.id);
}

/** ตัวเลือกการจัดเรียงรายการประชุม ใช้ร่วมกันทุกหน้า */
export const MEETING_SORTS = [
  sortCustom<MeetingItem>('status', 'กำลังจัดก่อน', compareMeetings),
  sortNewest<MeetingItem>(meetingTime),
  sortOldest<MeetingItem>(meetingTime),
  sortNameAsc<MeetingItem>((m) => m.titleTh),
  sortCountDesc<MeetingItem>((m) => m.registered, 'ผู้ลงทะเบียนมากสุด'),
  sortAmountDesc<MeetingItem>((m) => m.revenue, 'รับเงินแล้วมากสุด'),
];

export interface MeetingsExportDialogProps {
  onClose: () => void;
  title: string;
  meetings: MeetingItem[];
  initialStatus?: string;
  initialType?: string;
  search?: { text: string; match: (m: MeetingItem) => boolean };
  fileSlug: string;
}

export function MeetingsExportDialog({
  onClose,
  title,
  meetings,
  initialStatus = 'all',
  initialType = 'all',
  search,
  fileSlug,
}: MeetingsExportDialogProps) {
  const filters: ExportFilter<MeetingItem>[] = [
    {
      id: 'meeting',
      display: 'dropdown',
      label: 'รอบการประชุม',
      multi: true,
      allLabel: 'ทุกรอบ',
      options: meetings.map((m) => ({ value: m.id, label: m.titleTh })),
      test: (m, v) => m.id === v,
    },
    {
      id: 'status',
      label: 'สถานะการประชุม',
      multi: true,
      allLabel: 'ทุกสถานะ',
      options: (['ongoing', 'upcoming', 'completed'] as const).map((s) => ({ value: s, label: STATUS_TEXT[s] })),
      test: (m, v) => m.status === v,
    },
    {
      id: 'type',
      label: 'รูปแบบการจัดงาน',
      allLabel: 'ทุกรูปแบบ',
      options: (['onsite', 'online', 'hybrid'] as const).map((t) => ({ value: t, label: TYPE_TEXT[t] })),
      test: (m, v) => m.type === v,
    },
  ];

  const num = (n: number) => ({ text: (n || 0).toLocaleString('th-TH'), num: n || 0 });
  const columns: ExportColumn<MeetingItem>[] = [
    { key: 'no', label: 'ลำดับ', width: 7, align: 'center', locked: true, cell: (_, i) => ({ text: String(i + 1), num: i + 1 }) },
    { key: 'id', label: 'รหัสโครงการ', width: 14, cell: (m) => ({ text: m.id }) },
    { key: 'titleTh', label: 'ชื่อการประชุม', width: 44, wrap: true, locked: true, cell: (m) => ({ text: m.titleTh || '-' }) },
    { key: 'titleEn', label: 'ชื่อภาษาอังกฤษ', width: 40, wrap: true, defaultOn: false, cell: (m) => ({ text: m.titleEn || '-' }) },
    { key: 'type', label: 'รูปแบบ', width: 17, align: 'center', cell: (m) => ({ text: TYPE_TEXT[m.type] || m.type, tone: TYPE_TONE[m.type] }) },
    { key: 'date', label: 'วันที่', width: 22, cell: (m) => ({ text: m.date || '-' }) },
    { key: 'time', label: 'เวลา', width: 16, defaultOn: false, cell: (m) => ({ text: m.time || '-' }) },
    { key: 'location', label: 'สถานที่', width: 30, wrap: true, cell: (m) => ({ text: m.location || '-' }) },
    { key: 'maxSeats', label: 'ที่นั่งสูงสุด', width: 12, align: 'right', numFmt: '#,##0', defaultOn: false, cell: (m) => num(m.maxSeats) },
    { key: 'registered', label: 'ผู้ลงทะเบียน', width: 13, align: 'right', numFmt: '#,##0', cell: (m) => num(m.registered) },
    { key: 'attended', label: 'เช็คอิน', width: 11, align: 'right', numFmt: '#,##0', cell: (m) => num(m.attended) },
    { key: 'revenue', label: 'รับเงินแล้ว บาท', width: 15, align: 'right', numFmt: '#,##0', cell: (m) => num(m.revenue) },
    { key: 'status', label: 'สถานะ', width: 14, align: 'center', cell: (m) => ({ text: STATUS_TEXT[m.status], tone: STATUS_TONE[m.status] }) },
  ];

  const sum = (rows: MeetingItem[], key: 'registered' | 'attended' | 'revenue') => rows.reduce((s, m) => s + (m[key] || 0), 0);

  const initial = {
    status: initialStatus === 'all' ? [] : [initialStatus],
    type: initialType === 'all' ? [] : [initialType],
  };

  return (
    <ExportDialog
      onClose={onClose}
      title={title}
      rows={meetings}
      rowKey={(m) => m.id}
      filters={filters}
      initial={initial}
      search={search}
      columns={columns}
      stats={(rows) => [
        { label: 'ผู้ลงทะเบียนรวม', value: sum(rows, 'registered'), tone: 'blue' },
        { label: 'เช็คอินรวม', value: sum(rows, 'attended'), tone: 'green' },
        { label: 'รับเงินแล้วรวม บาท', value: sum(rows, 'revenue'), tone: 'teal' },
        { label: 'เสร็จสิ้นแล้ว', value: rows.filter((m) => m.status === 'completed').length, tone: 'slate' },
      ]}
      tables={(rows) => [
        {
          title: 'สรุปรายรอบการประชุม',
          headers: ['การประชุม', 'ผู้ลงทะเบียน', 'เช็คอิน', 'รับเงินแล้ว บาท'],
          rows: rows.map((m) => [m.titleTh, m.registered || 0, m.attended || 0, m.revenue || 0]),
          total: ['รวม', sum(rows, 'registered'), sum(rows, 'attended'), sum(rows, 'revenue')],
        },
      ]}
      charts={(rows) => [
        { title: 'ผู้ลงทะเบียนแยกตามรอบการประชุม', unit: 'คน', bars: rows.map((m) => ({ label: m.titleTh, value: m.registered || 0 })) },
        { title: 'ผู้เช็คอินแยกตามรอบการประชุม', unit: 'คน', bars: rows.map((m) => ({ label: m.titleTh, value: m.attended || 0, tone: 'green' as const })) },
        { title: 'ยอดรับเงินแล้วแยกตามรอบการประชุม', unit: 'บาท', bars: rows.map((m) => ({ label: m.titleTh, value: m.revenue || 0, tone: 'teal' as const })) },
      ]}
      fileSlug={fileSlug}
      sheetName="รายการประชุม"
      unit="โครงการ"
    />
  );
}
