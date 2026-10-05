'use client';

import React, { useEffect, useState } from 'react';
import { ExportDialog, type ExportColumn, type ExportFilter } from './ExportDialog';
import { statusLabelTh } from '@/lib/statusLabels';
import type { ApiResponse, Member } from '@/types/member';

/* ─── ส่งออกข้อมูลสมาชิก (ดึงสมาชิกทุกหน้า ไม่ใช่เฉพาะหน้าที่แสดงอยู่) ──────────── */

const PAGE_LIMIT = 100;

interface AttendanceIndex {
  meetings: { id: string; name: string }[];
  attendance: Record<string, string[]>;
}

/** สมาชิกแต่ละคนลงทะเบียนรอบไหนบ้าง */
async function fetchAttendanceIndex(): Promise<AttendanceIndex> {
  const res = await fetch('/api/admin/members/meeting-attendance', { cache: 'no-store' });
  const json = await res.json();
  if (!res.ok || !json.success) throw new Error(json.error || 'ไม่สามารถดึงข้อมูลการลงทะเบียนได้');
  return { meetings: json.meetings || [], attendance: json.attendance || {} };
}

async function fetchAllMembers(): Promise<Member[]> {
  const all: Member[] = [];
  for (let page = 1; ; page++) {
    const res = await fetch(`/api/members?page=${page}&limit=${PAGE_LIMIT}&sort_by=member_no&order=asc`, { cache: 'no-store' });
    const json: ApiResponse<Member[]> = await res.json();
    if (!res.ok || !json.success) throw new Error(json.error || 'ไม่สามารถดึงข้อมูลสมาชิกได้');
    all.push(...(json.data || []));
    if (page >= (json.pagination?.total_pages || 1)) return all;
  }
}

const statusKey = (m: Member) => ((m.membership_status || 'Active').toLowerCase() === 'active' ? 'Active' : 'Inactive');
const typeKey = (m: Member) => (m.membership_type === 'Lifelong' ? 'Lifelong' : 'Regular');
const jobOf = (m: Member) => (m.job_category || m.position || '').trim();

export function MembersExportDialog({
  onClose,
  initialStatus = 'all',
  initialType = 'all',
}: {
  onClose: () => void;
  initialStatus?: string;
  initialType?: string;
}) {
  const [rows, setRows] = useState<Member[] | null>(null);
  const [index, setIndex] = useState<AttendanceIndex>({ meetings: [], attendance: {} });
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    Promise.all([fetchAllMembers(), fetchAttendanceIndex()])
      .then(([list, idx]) => {
        if (cancelled) return;
        setIndex(idx);
        setRows(list);
      })
      .catch((err) => !cancelled && setError(err instanceof Error ? err.message : 'ไม่สามารถดึงข้อมูลสมาชิกได้'));
    return () => {
      cancelled = true;
    };
  }, []);

  const jobs = [...new Set((rows || []).map(jobOf).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th', { numeric: true }));

  const meetingsOf = (m: Member) => index.attendance[m.member_no || m.code] || [];
  const filters: ExportFilter<Member>[] = [
    {
      id: 'meeting',
      display: 'dropdown',
      label: 'ลงทะเบียนรอบการประชุม',
      multi: true,
      allLabel: 'ไม่จำกัดรอบ',
      options: index.meetings.map((mt) => ({ value: mt.id, label: mt.name })),
      test: (m, v) => meetingsOf(m).includes(v),
    },
    {
      id: 'status',
      label: 'สถานะสมาชิก',
      allLabel: 'ทุกสถานะ',
      options: [
        { value: 'Active', label: statusLabelTh('active') },
        { value: 'Inactive', label: statusLabelTh('inactive') },
      ],
      test: (m, v) => statusKey(m) === v,
    },
    {
      id: 'type',
      label: 'ประเภทสมาชิก',
      allLabel: 'ทุกประเภท',
      options: [
        { value: 'Regular', label: 'สมาชิกสามัญ' },
        { value: 'Lifelong', label: 'สมาชิกตลอดชีพ' },
      ],
      test: (m, v) => typeKey(m) === v,
    },
    {
      id: 'job',
      label: 'สาขาวิชาชีพ',
      multi: true,
      allLabel: 'ทุกสาขา',
      options: jobs.map((j) => ({ value: j, label: j })),
      test: (m, v) => jobOf(m) === v,
    },
  ];

  const text = (v?: string | null) => ({ text: v || '-' });
  const columns: ExportColumn<Member>[] = [
    { key: 'no', label: 'ลำดับ', width: 7, align: 'center', locked: true, cell: (_, i) => ({ text: String(i + 1), num: i + 1 }) },
    { key: 'memberNo', label: 'รหัสสมาชิก', width: 12, locked: true, cell: (m) => text(m.member_no || m.code) },
    { key: 'nameTh', label: 'ชื่อ-นามสกุล', width: 30, locked: true, cell: (m) => text(m.full_name_th) },
    { key: 'nameEn', label: 'ชื่อภาษาอังกฤษ', width: 28, defaultOn: false, cell: (m) => text(m.full_name_en) },
    { key: 'job', label: 'สาขาวิชาชีพ', width: 22, cell: (m) => text(jobOf(m)) },
    {
      key: 'type',
      label: 'ประเภทสมาชิก',
      width: 16,
      align: 'center',
      cell: (m) => ({ text: typeKey(m) === 'Lifelong' ? 'สมาชิกตลอดชีพ' : 'สมาชิกสามัญ', tone: typeKey(m) === 'Lifelong' ? 'amber' : 'blue' }),
    },
    {
      key: 'status',
      label: 'สถานะสมาชิก',
      width: 14,
      align: 'center',
      cell: (m) => ({ text: statusLabelTh(statusKey(m)), tone: statusKey(m) === 'Active' ? 'green' : 'red' }),
    },
    { key: 'workplace', label: 'สถานที่ทำงาน', width: 32, wrap: true, cell: (m) => text(m.workplace) },
    { key: 'mobile', label: 'เบอร์โทรศัพท์', width: 15, cell: (m) => text(m.mobile) },
    { key: 'email', label: 'อีเมล', width: 28, cell: (m) => text(m.email) },
    { key: 'lineId', label: 'ไลน์ไอดี', width: 16, defaultOn: false, cell: (m) => text(m.line_id) },
    { key: 'address', label: 'ที่อยู่', width: 40, wrap: true, defaultOn: false, cell: (m) => text(m.address) },
    {
      key: 'meetings',
      label: 'รอบที่ลงทะเบียน',
      width: 36,
      wrap: true,
      defaultOn: false,
      cell: (m) => ({ text: index.meetings.filter((mt) => meetingsOf(m).includes(mt.id)).map((mt) => mt.name).join(', ') || '-' }),
    },
    { key: 'createdAt', label: 'วันที่สมัคร', width: 15, cell: (m) => text(m.created_at ? new Date(m.created_at).toLocaleDateString('th-TH') : '') },
  ];

  const count = (list: Member[], fn: (m: Member) => boolean) => list.filter(fn).length;

  return (
    <ExportDialog
      onClose={onClose}
      title="ข้อมูลสมาชิก"
      subtitle="สมาคมเวชศาสตร์การเจริญพันธุ์ไทย"
      rows={rows}
      loadError={error}
      rowKey={(m, i) => m.member_no || m.member_id || String(i)}
      filters={filters}
      initial={{
        status: initialStatus === 'all' ? [] : [initialStatus],
        type: initialType === 'all' ? [] : [initialType],
      }}
      columns={columns}
      sorts={[
        { id: 'memberNo', label: 'ตามรหัสสมาชิก' },
        { id: 'name', label: 'ตามชื่อ ก-ฮ', compare: (a, b) => (a.full_name_th || '').localeCompare(b.full_name_th || '', 'th') },
      ]}
      stats={(list) => [
        { label: statusLabelTh('active'), value: count(list, (m) => statusKey(m) === 'Active'), tone: 'green' },
        { label: statusLabelTh('inactive'), value: count(list, (m) => statusKey(m) === 'Inactive'), tone: 'red' },
        { label: 'สมาชิกสามัญ', value: count(list, (m) => typeKey(m) === 'Regular'), tone: 'blue' },
        { label: 'สมาชิกตลอดชีพ', value: count(list, (m) => typeKey(m) === 'Lifelong'), tone: 'amber' },
      ]}
      tables={(list) => {
        const byJob = new Map<string, Member[]>();
        list.forEach((m) => byJob.set(jobOf(m) || 'ไม่ระบุ', [...(byJob.get(jobOf(m) || 'ไม่ระบุ') || []), m]));
        const data = [...byJob.entries()]
          .sort(([a], [b]) => a.localeCompare(b, 'th', { numeric: true }))
          .map(([job, ms]) => [job, ms.length, count(ms, (m) => statusKey(m) === 'Active'), count(ms, (m) => typeKey(m) === 'Lifelong')]);
        return [
          {
            title: 'แยกตามสาขาวิชาชีพ',
            headers: ['สาขาวิชาชีพ', 'ทั้งหมด', statusLabelTh('active'), 'สมาชิกตลอดชีพ'],
            rows: data,
            total: ['รวม', list.length, count(list, (m) => statusKey(m) === 'Active'), count(list, (m) => typeKey(m) === 'Lifelong')],
          },
        ];
      }}
      charts={(list) => {
        const jobsCount = new Map<string, number>();
        list.forEach((m) => jobsCount.set(jobOf(m) || 'ไม่ระบุ', (jobsCount.get(jobOf(m) || 'ไม่ระบุ') || 0) + 1));
        return [
          {
            title: 'สถานะสมาชิก',
            unit: 'คน',
            bars: [
              { label: statusLabelTh('active'), value: count(list, (m) => statusKey(m) === 'Active'), tone: 'green' as const },
              { label: statusLabelTh('inactive'), value: count(list, (m) => statusKey(m) === 'Inactive'), tone: 'red' as const },
            ],
          },
          {
            title: 'ประเภทสมาชิก',
            unit: 'คน',
            bars: [
              { label: 'สมาชิกสามัญ', value: count(list, (m) => typeKey(m) === 'Regular') },
              { label: 'สมาชิกตลอดชีพ', value: count(list, (m) => typeKey(m) === 'Lifelong') },
            ],
          },
          {
            title: 'สมาชิกแยกตามสาขาวิชาชีพ',
            unit: 'คน',
            bars: [...jobsCount.entries()]
              .sort(([a], [b]) => a.localeCompare(b, 'th', { numeric: true }))
              .map(([label, value]) => ({ label, value })),
          },
        ];
      }}
      fileSlug="tsrm_members"
      sheetName="ข้อมูลสมาชิก"
      unit="คน"
    />
  );
}
