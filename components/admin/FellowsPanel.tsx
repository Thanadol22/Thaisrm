'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  CalendarDays,
  FileText,
  History,
  Loader2,
  Pencil,
  PlusCircle,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { AdminPageHeader, HeaderButton } from './AdminPageHeader';
import { Btn, EmptyState, Field, FilterSelect, IconBtn, SearchInput, SortSelect, StatCard, StatGrid, Toolbar, inputCls } from './ui';
import type { MeetingItem } from './types';
import { BrandAlert } from '@/components/ui/brand';
import { PaginationControls } from '@/components/PaginationControls';
import { compareValues, sortCustom, sortNameAsc, sortNameDesc, sortNewest, sortOldest, timeOf, useListSort } from '@/lib/listSort';
import { uploadImageToStorage } from '@/lib/blobUpload';

/* ─── ชนิดข้อมูลจาก API ─────────────────────────────────────────────── */

type FellowSource = 'manual' | 'signup' | 'history';

interface FellowRegistration {
  meetingId: string;
  meetingName: string;
  ticketCode: string;
  status: string;
  programs: string[];
  fellowPrice: boolean;
  companyName: string;
}

interface FellowRow {
  id: string;
  memberNo: string;
  fullNameTh: string;
  fullNameEn: string;
  email: string;
  source: FellowSource;
  proofDoc: string;
  note: string;
  isActive: boolean;
  verifiedBy: string;
  createdAt: string;
  registrations: FellowRegistration[];
}

interface UnpricedRow {
  meetingName: string;
  ticketCode: string;
  companyName: string;
  currentAmount: number;
  fellowAmount: number;
}

const baht = (n: number) => `${n.toLocaleString()} บาท`;

async function readJson(res: Response) {
  return res.json().catch(() => ({ success: false, error: 'เกิดข้อผิดพลาด' }));
}

/** ตัวกรองรอบประชุม: ทุกคน / ยังไม่ได้ลงทะเบียน / รหัสการประชุม */
const ALL_MEETINGS = 'all';
const NOT_REGISTERED = 'none';

/* ─── หน้าหลัก: รายชื่อ รายการที่ลง และรอบประชุม ────────────────────────── */

export function FellowsPanel({
  meetings,
  initialAction,
  onShowToast,
}: {
  meetings: MeetingItem[];
  initialAction?: string;
  onShowToast?: (msg: string) => void;
}) {
  const [fellows, setFellows] = useState<FellowRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<FellowRow | 'new' | null>(initialAction === 'create' ? 'new' : null);

  const loadFellows = useCallback(async () => {
    setLoading(true);
    try {
      const json = await readJson(await fetch('/api/admin/fellows'));
      setFellows(json.success ? json.data : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFellows();
  }, [loadFellows]);

  return (
    <div className="space-y-5 animate-fade-in">
      <AdminPageHeader
        tab="fellows"
        description="รายชื่อ Fellow ที่ตรวจสอบแล้ว พร้อมรายการที่ลงทะเบียนแต่ละรอบ ระบบใช้รายชื่อนี้คิดราคา Fellow อัตโนมัติ ราคาตั้งในตารางราคาของแต่ละหลักสูตร"
        actions={
          <HeaderButton icon={PlusCircle} variant="primary" onClick={() => setEditing('new')}>
            เพิ่มรายชื่อ
          </HeaderButton>
        }
      />

      <FellowListView
        fellows={fellows}
        meetings={meetings}
        loading={loading}
        onReload={loadFellows}
        onCreate={() => setEditing('new')}
        onEdit={(f) => setEditing(f)}
        onShowToast={onShowToast}
      />

      {editing && (
        <FellowFormModal
          fellow={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null);
            loadFellows();
            onShowToast?.(msg);
          }}
        />
      )}
    </div>
  );
}

/* ─── ตารางรายชื่อ ──────────────────────────────────────────────────── */

const FELLOW_SORTS = [
  sortNameAsc<FellowRow>((f) => f.fullNameTh),
  sortNameDesc<FellowRow>((f) => f.fullNameTh),
  sortNewest<FellowRow>((f) => timeOf(f.createdAt), 'เพิ่มล่าสุดก่อน'),
  sortOldest<FellowRow>((f) => timeOf(f.createdAt), 'เพิ่มก่อนสุดก่อน'),
  sortCustom<FellowRow>('member-asc', 'เลขสมาชิก น้อยไปมาก', (a, b) =>
    compareValues(a.memberNo ? Number(a.memberNo) : null, b.memberNo ? Number(b.memberNo) : null)
  ),
];

function StatusBadge({ active }: { active: boolean }) {
  return active ? (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-black bg-emerald-50 text-emerald-800 border border-emerald-300 whitespace-nowrap">
      <span className="w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-emerald-200" />
      มีสิทธิ์
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-300 whitespace-nowrap">
      <span className="w-2 h-2 rounded-full bg-slate-400" />
      ปิดสิทธิ์
    </span>
  );
}

function MemberNoBadge({ memberNo }: { memberNo: string }) {
  return memberNo ? (
    <span className="font-mono text-xs font-black text-brand-600 px-1.5 rounded bg-brand-50 border border-brand-200">#{memberNo}</span>
  ) : (
    <span className="text-[11px] font-bold text-amber-700 px-1.5 rounded bg-amber-50 border border-amber-200">ไม่ใช่สมาชิก</span>
  );
}

const thCls = 'py-3 px-3 sm:px-4 whitespace-nowrap';
const tdCls = 'py-3 px-3 sm:px-4 align-top';

function FellowListView({
  fellows,
  meetings,
  loading,
  onReload,
  onCreate,
  onEdit,
  onShowToast,
}: {
  fellows: FellowRow[];
  meetings: MeetingItem[];
  loading: boolean;
  onReload: () => void;
  onCreate: () => void;
  onEdit: (f: FellowRow) => void;
  onShowToast?: (msg: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | 'active' | 'inactive'>('active');
  const [meetingFilter, setMeetingFilter] = useState(ALL_MEETINGS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [importing, setImporting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { sort, sortProps, setSortId } = useListSort('fellows', FELLOW_SORTS);

  const activeCount = fellows.filter((f) => f.isActive).length;
  const hasFilters = Boolean(search.trim()) || status !== 'active' || meetingFilter !== ALL_MEETINGS;

  // ตัวเลือกรอบประชุม: รอบที่มี Fellow ลงทะเบียน (เรียงตามรายการประชุมในระบบ)
  const meetingOptions = useMemo(() => {
    const used = new Map<string, string>();
    for (const f of fellows) for (const r of f.registrations) used.set(r.meetingId, r.meetingName);
    const ordered = meetings.filter((m) => used.has(m.id)).map((m) => ({ value: m.id, label: m.titleTh }));
    const extra = [...used.entries()].filter(([id]) => !meetings.some((m) => m.id === id)).map(([value, label]) => ({ value, label }));
    return [
      { value: ALL_MEETINGS, label: 'ทุกรอบประชุม' },
      ...ordered,
      ...extra,
      { value: NOT_REGISTERED, label: 'ยังไม่ได้ลงทะเบียน' },
    ];
  }, [fellows, meetings]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sort(
      fellows.filter(
        (f) =>
          (status === 'all' || (status === 'active') === f.isActive) &&
          (meetingFilter === ALL_MEETINGS ||
            (meetingFilter === NOT_REGISTERED ? f.registrations.length === 0 : f.registrations.some((r) => r.meetingId === meetingFilter))) &&
          (!q ||
            [f.fullNameTh, f.fullNameEn, f.email, f.memberNo, ...f.registrations.flatMap((r) => [r.ticketCode, ...r.programs])].some((v) =>
              v.toLowerCase().includes(q)
            ))
      )
    );
  }, [fellows, search, status, meetingFilter, sort]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const changeStatus = (v: typeof status) => {
    setStatus(v);
    setPage(1);
  };
  const resetFilters = () => {
    setSearch('');
    setStatus('active');
    setMeetingFilter(ALL_MEETINGS);
    setPage(1);
  };

  const importHistory = async () => {
    if (!confirm('เพิ่มทุกคนที่เคยได้ราคา Fellow จากรายการลงทะเบียนเข้ารายชื่อ คนที่มีอยู่แล้วจะข้ามไป ต้องการดำเนินการต่อหรือไม่')) return;
    setImporting(true);
    try {
      const json = await readJson(await fetch('/api/admin/fellows/import-history', { method: 'POST' }));
      if (!json.success) return alert(json.error || 'นำเข้าไม่สำเร็จ');
      onShowToast?.(`เพิ่มรายชื่อ ${json.data.added} คน ข้าม ${json.data.skipped} คนที่มีอยู่แล้วหรือไม่มีข้อมูลจับคู่`);
      onReload();
    } finally {
      setImporting(false);
    }
  };

  const toggleActive = async (f: FellowRow) => {
    if (f.isActive && !confirm(`ปิดสิทธิ์ Fellow ของ ${f.fullNameTh} การลงทะเบียนครั้งต่อไปจะคิดราคาปกติ`)) return;
    setBusyId(f.id);
    try {
      const json = await readJson(
        await fetch(`/api/admin/fellows/${f.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ isActive: !f.isActive }),
        })
      );
      if (!json.success) return alert(json.error || 'บันทึกไม่สำเร็จ');
      onReload();
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (f: FellowRow) => {
    if (!confirm(`ลบ ${f.fullNameTh} ออกจากรายชื่อ ใช้กรณีเพิ่มผิดเท่านั้น ถ้าแค่หมดสิทธิ์ให้กดปิดสิทธิ์แทน`)) return;
    setBusyId(f.id);
    try {
      await fetch(`/api/admin/fellows/${f.id}`, { method: 'DELETE' });
      onReload();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <StatGrid cols={3}>
        <StatCard label="รายชื่อทั้งหมด" value={fellows.length} icon={Users} tone="blue" active={status === 'all'} onClick={() => changeStatus('all')} />
        <StatCard label="มีสิทธิ์ราคา Fellow" value={activeCount} icon={UserCheck} tone="green" active={status === 'active'} onClick={() => changeStatus('active')} />
        <StatCard
          label="ปิดสิทธิ์แล้ว"
          value={fellows.length - activeCount}
          icon={UserX}
          tone="slate"
          active={status === 'inactive'}
          onClick={() => changeStatus('inactive')}
        />
      </StatGrid>

      <Toolbar
        search={
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="ค้นหาชื่อ เลขสมาชิก อีเมล หรือรายการที่ลง..."
          />
        }
        sort={
          <SortSelect
            {...sortProps}
            onChange={(v) => {
              setSortId(v);
              setPage(1);
            }}
          />
        }
        actions={
          <>
            {hasFilters && (
              <Btn variant="ghost" icon={X} onClick={resetFilters}>
                ล้างตัวกรอง
              </Btn>
            )}
            <IconBtn
              icon={RefreshCw}
              label="รีเฟรชข้อมูล"
              tone="blue"
              onClick={onReload}
              disabled={loading}
              className={`w-10 h-10 rounded-xl ${loading ? '[&_svg]:animate-spin' : ''}`}
            />
          </>
        }
        filters={
          <>
            <FilterSelect
              label="รอบประชุม"
              icon={CalendarDays}
              value={meetingFilter}
              onChange={(v) => {
                setMeetingFilter(v);
                setPage(1);
              }}
              options={meetingOptions}
            />
            <FilterSelect
              label="สถานะ"
              icon={ShieldCheck}
              value={status}
              onChange={(v) => changeStatus(v as typeof status)}
              options={[
                { value: 'all', label: 'ทุกสถานะ' },
                { value: 'active', label: 'มีสิทธิ์' },
                { value: 'inactive', label: 'ปิดสิทธิ์' },
              ]}
            />
            <Btn icon={History} loading={importing} onClick={importHistory} className="sm:ml-auto">
              นำเข้าจากรายการเดิม
            </Btn>
          </>
        }
      />

      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        {loading && fellows.length === 0 ? (
          <div className="p-16 text-center space-y-3">
            <Loader2 className="w-8 h-8 text-brand-600 animate-spin mx-auto" />
            <div className="text-xs font-bold text-slate-600">กำลังโหลดรายชื่อ Fellow...</div>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Award}
            title={fellows.length === 0 ? 'ยังไม่มีรายชื่อ Fellow' : 'ไม่พบรายชื่อที่ตรงกับเงื่อนไข'}
            description={
              fellows.length === 0 ? 'เพิ่มรายชื่อหลังตรวจสอบจากภายนอก หรือนำเข้าคนที่เคยได้ราคา Fellow' : 'ลองเปลี่ยนคำค้นหาหรือล้างตัวกรอง'
            }
            action={
              hasFilters && fellows.length > 0 ? (
                <Btn variant="primary" icon={X} onClick={resetFilters}>
                  ล้างตัวกรองทั้งหมด
                </Btn>
              ) : (
                <Btn variant="primary" icon={PlusCircle} onClick={onCreate}>
                  เพิ่มรายชื่อ
                </Btn>
              )
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto w-full">
              <table className="w-full text-left border-collapse min-w-[880px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-600">
                    <th className={`${thCls} min-w-[220px]`}>ชื่อ</th>
                    <th className={`${thCls} min-w-[260px]`}>รายการที่ลง</th>
                    <th className={`${thCls} min-w-[180px]`}>รอบประชุม</th>
                    <th className={`${thCls} text-center min-w-[90px]`}>สถานะ</th>
                    <th className={`${thCls} text-right min-w-[150px]`}>จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {pageRows.map((f) => {
                    // รอบที่กรองอยู่: แสดงเฉพาะรายการของรอบนั้น
                    const regs =
                      meetingFilter === ALL_MEETINGS || meetingFilter === NOT_REGISTERED
                        ? f.registrations
                        : f.registrations.filter((r) => r.meetingId === meetingFilter);
                    const lines = regs.length > 0 ? regs : [null];
                    return lines.map((r, i) => (
                      <tr
                        key={`${f.id}-${r?.ticketCode || 'none'}-${i}`}
                        className={`hover:bg-brand-50/40 transition ${f.isActive ? '' : 'bg-slate-50/60'} ${i > 0 ? 'border-t border-dashed border-slate-100' : ''}`}
                      >
                        {i === 0 && (
                          <td className={tdCls} rowSpan={lines.length}>
                            <div className="space-y-0.5 min-w-0">
                              <MemberNoBadge memberNo={f.memberNo} />
                              <div className={`font-bold truncate max-w-[240px] ${f.isActive ? 'text-slate-900' : 'text-slate-500'}`}>{f.fullNameTh}</div>
                              {f.fullNameEn && <div className="text-xs text-slate-400 truncate max-w-[240px]">{f.fullNameEn}</div>}
                              {f.email && <div className="text-xs text-slate-400 truncate max-w-[240px]">{f.email}</div>}
                            </div>
                          </td>
                        )}
                        <td className={`${tdCls} text-xs text-slate-700`}>
                          {r ? (
                            <div className="space-y-1">
                              <p className="font-semibold text-pretty max-w-[300px]">{r.programs.join(', ') || '-'}</p>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[11px] text-slate-400">{r.ticketCode}</span>
                                {r.fellowPrice ? (
                                  <span className="text-[11px] font-bold px-1.5 rounded border bg-violet-50 text-violet-700 border-violet-200">ราคา Fellow</span>
                                ) : (
                                  <span className="text-[11px] font-bold px-1.5 rounded border bg-slate-50 text-slate-500 border-slate-200">ราคาปกติ</span>
                                )}
                                {r.companyName && <span className="text-[11px] text-slate-500">ส่งโดย {r.companyName}</span>}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-400">ยังไม่ได้ลงทะเบียน</span>
                          )}
                        </td>
                        <td className={`${tdCls} text-xs text-slate-700`}>
                          {r ? (
                            <div className="flex items-start gap-1.5 max-w-[220px]">
                              <CalendarDays className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-px" />
                              <span className="text-pretty">{r.meetingName}</span>
                            </div>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                        {i === 0 && (
                          <>
                            <td className={`${tdCls} text-center`} rowSpan={lines.length}>
                              <StatusBadge active={f.isActive} />
                            </td>
                            <td className={`${tdCls} text-right`} rowSpan={lines.length}>
                              <div className="flex items-center justify-end gap-1.5">
                                {f.proofDoc && (
                                  <a
                                    href={f.proofDoc}
                                    target="_blank"
                                    rel="noreferrer"
                                    title="ดูหลักฐาน"
                                    aria-label="ดูหลักฐาน"
                                    className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-brand-600 hover:bg-brand-50 hover:border-brand-200 transition"
                                  >
                                    <FileText className="w-4 h-4" />
                                  </a>
                                )}
                                <IconBtn
                                  icon={f.isActive ? UserX : UserCheck}
                                  label={f.isActive ? 'ปิดสิทธิ์' : 'เปิดสิทธิ์'}
                                  tone={f.isActive ? 'slate' : 'green'}
                                  disabled={busyId === f.id}
                                  onClick={() => toggleActive(f)}
                                />
                                <IconBtn icon={Pencil} label="แก้ไขข้อมูล" tone="amber" onClick={() => onEdit(f)} />
                                <IconBtn icon={Trash2} label="ลบรายชื่อ" tone="rose" disabled={busyId === f.id} onClick={() => remove(f)} />
                              </div>
                            </td>
                          </>
                        )}
                      </tr>
                    ));
                  })}
                </tbody>
              </table>
            </div>
            <div className="border-t border-slate-100">
              <PaginationControls
                currentPage={currentPage}
                totalItems={filtered.length}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={(n) => {
                  setPageSize(n);
                  setPage(1);
                }}
                pageSizeOptions={[5, 10, 20, 50]}
                itemLabel="รายชื่อ"
                className="rounded-none border-0 shadow-none bg-slate-50/70 px-4 sm:px-6 py-4"
              />
            </div>
          </>
        )}
      </div>
    </>
  );
}

/* ─── ฟอร์มเพิ่ม/แก้ไขรายชื่อ ──────────────────────────────────────────── */

function FellowFormModal({
  fellow,
  onClose,
  onSaved,
}: {
  fellow: FellowRow | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [form, setForm] = useState({
    memberNo: fellow?.memberNo || '',
    fullNameTh: fellow?.fullNameTh || '',
    fullNameEn: fellow?.fullNameEn || '',
    email: fellow?.email || '',
    note: fellow?.note || '',
  });
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [lookup, setLookup] = useState<{ state: 'idle' | 'loading' | 'found' | 'error'; message?: string }>({ state: 'idle' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [unpriced, setUnpriced] = useState<UnpricedRow[] | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // กรอกเลขสมาชิกแล้วดึงชื่อและอีเมลจากทะเบียนสมาชิก
  useEffect(() => {
    const raw = form.memberNo.trim();
    if (!raw || raw === fellow?.memberNo) return setLookup({ state: 'idle' });
    setLookup({ state: 'loading' });
    const timer = setTimeout(async () => {
      try {
        const json = await readJson(await fetch(`/api/members/verify/${encodeURIComponent(raw)}`));
        const m = json?.success ? json.data : null;
        if (!m) return setLookup({ state: 'error', message: `ไม่พบเลขสมาชิก ${raw} ในระบบ` });
        setForm((prev) => ({
          ...prev,
          fullNameTh: m.full_name_th || prev.fullNameTh,
          fullNameEn: m.full_name_en || prev.fullNameEn,
          email: m.email || prev.email,
        }));
        setLookup({ state: 'found', message: `สมาชิกเลขที่ ${m.member_no} ${m.full_name_th || ''}` });
      } catch {
        setLookup({ state: 'error', message: 'ค้นหาสมาชิกไม่สำเร็จ' });
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [form.memberNo, fellow?.memberNo]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      let proofDoc = '';
      if (proofFile) proofDoc = (await uploadImageToStorage(proofFile, 'documents')).url;
      const res = await fetch(fellow ? `/api/admin/fellows/${fellow.id}` : '/api/admin/fellows', {
        method: fellow ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, proofDoc }),
      });
      const json = await readJson(res);
      if (!json.success) return setError(json.error || 'บันทึกไม่สำเร็จ');
      const name = json.data?.fullNameTh || form.fullNameTh;
      // รับรองทีหลัง: มีรายการที่ลงไว้แล้วในราคาปกติ แจ้งก่อนปิด
      if (Array.isArray(json.unpriced) && json.unpriced.length > 0) return setUnpriced(json.unpriced);
      onSaved(fellow ? `บันทึกข้อมูล ${name} แล้ว` : `เพิ่ม ${name} เข้ารายชื่อ Fellow แล้ว`);
    } catch (err: any) {
      setError(err?.message || 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
      <div className="bg-white rounded-2xl sm:rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-100 max-h-[92vh] overflow-y-auto space-y-4">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-brand-50 flex items-center justify-center text-brand-600">
              <Award className="w-5 h-5" />
            </div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 text-balance">
              {fellow ? 'แก้ไขรายชื่อ Fellow' : 'เพิ่มรายชื่อ Fellow'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {unpriced ? (
          <div className="space-y-3">
            <BrandAlert type="info">
              เพิ่ม {form.fullNameTh} เข้ารายชื่อแล้ว แต่มีรายการที่ลงทะเบียนไว้ก่อนในราคาปกติ ระบบไม่ปรับบิลให้เอง ถ้าต้องการปรับให้แก้ที่เมนูตรวจสอบการชำระเงิน
            </BrandAlert>
            <ul className="space-y-2">
              {unpriced.map((u) => (
                <li key={`${u.ticketCode}-${u.meetingName}`} className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-0.5">
                  <p className="font-bold">
                    {u.meetingName} · รหัส {u.ticketCode}
                    {u.companyName && ` · ${u.companyName}`}
                  </p>
                  <p>
                    ราคาที่ลงไว้ {baht(u.currentAmount)} ราคา Fellow {baht(u.fellowAmount)} ส่วนต่าง{' '}
                    <span className="font-extrabold">{baht(u.currentAmount - u.fellowAmount)}</span>
                  </p>
                </li>
              ))}
            </ul>
            <div className="flex justify-end">
              <Btn variant="primary" onClick={() => onSaved(`เพิ่ม ${form.fullNameTh} เข้ารายชื่อ Fellow แล้ว`)}>
                รับทราบ
              </Btn>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3.5">
            <Field label="เลขสมาชิก" hint="เป็นสมาชิกให้กรอกเลขสมาชิก ระบบดึงชื่อและอีเมลให้ ไม่ใช่สมาชิกเว้นว่างแล้วกรอกอีเมล">
              <input
                type="text"
                inputMode="numeric"
                value={form.memberNo}
                onChange={(e) => setForm({ ...form, memberNo: e.target.value.replace(/\s/g, '').slice(0, 20) })}
                placeholder="เช่น 0123"
                className={`${inputCls} font-mono font-bold`}
              />
            </Field>
            {lookup.state !== 'idle' && (
              <p
                className={`text-xs font-bold px-2.5 py-1 rounded-lg border ${
                  lookup.state === 'found'
                    ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                    : lookup.state === 'error'
                      ? 'text-rose-800 bg-rose-50 border-rose-200'
                      : 'text-brand-800 bg-brand-50 border-brand-200'
                }`}
              >
                {lookup.state === 'loading' ? 'กำลังตรวจสอบเลขสมาชิก...' : lookup.message}
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="ชื่อ-นามสกุล">
                <input type="text" value={form.fullNameTh} onChange={(e) => setForm({ ...form, fullNameTh: e.target.value })} className={inputCls} />
              </Field>
              <Field label="ชื่อ-นามสกุล ภาษาอังกฤษ">
                <input type="text" value={form.fullNameEn} onChange={(e) => setForm({ ...form, fullNameEn: e.target.value })} className={inputCls} />
              </Field>
            </div>
            <Field label="อีเมล" hint="ใช้จับคู่ตอนลงทะเบียนเมื่อไม่มีเลขสมาชิก">
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} />
            </Field>
            <Field label="หมายเหตุ" hint="เช่น ตรวจสอบจากหนังสือรับรองของโรงพยาบาล">
              <textarea rows={2} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} className={inputCls} />
            </Field>
            <Field label="หลักฐาน" hint={fellow?.proofDoc ? 'มีหลักฐานเดิมแล้ว เลือกไฟล์ใหม่ถ้าต้องการเปลี่ยน' : 'ไม่บังคับ รองรับรูปภาพหรือ PDF'}>
              <label className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-sm text-slate-600 cursor-pointer hover:border-brand-300">
                <Upload className="w-4 h-4 shrink-0" />
                <span className="truncate">{proofFile ? proofFile.name : 'เลือกไฟล์'}</span>
                <input type="file" accept="image/*,.pdf" className="hidden" onChange={(e) => setProofFile(e.target.files?.[0] || null)} />
              </label>
            </Field>
            {error && <BrandAlert type="error">{error}</BrandAlert>}
            <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
              <Btn onClick={onClose}>ยกเลิก</Btn>
              <Btn type="submit" variant="primary" icon={Save} loading={saving} disabled={lookup.state === 'loading'}>
                บันทึก
              </Btn>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body
  );
}
