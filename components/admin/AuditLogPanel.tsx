'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, RefreshCw, ScrollText, UserRound, Zap, Boxes } from 'lucide-react';
import { AdminPageHeader, HeaderButton } from './AdminPageHeader';
import { EmptyState, FilterSelect, SearchInput, Toolbar, inputCls } from './ui';
import { BrandAlert, BrandCard } from '@/components/ui/brand';
import { PaginationControls } from '@/components/PaginationControls';
import {
  ADMIN_AUDIT_ACTIONS,
  ADMIN_AUDIT_TARGETS,
  auditActionLabel,
  auditTargetLabel,
} from '@/lib/adminAuditLabels';

interface AuditLogRow {
  id: string;
  actorUsername: string;
  actorName: string;
  sessionId: string | null;
  action: string;
  target: string;
  targetId: string | null;
  summary: string | null;
  detail: unknown;
  path: string | null;
  method: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

const ALL = 'all';

/** สีตามความหมาย: เขียว = สำเร็จ-อนุมัติ, เหลือง = คืนสถานะหรือไม่สำเร็จ, แดง = ลบ-ปฏิเสธ */
const ACTION_TONE: Record<string, string> = {
  approve: 'bg-emerald-100 text-emerald-800',
  create: 'bg-emerald-100 text-emerald-800',
  checkin: 'bg-emerald-100 text-emerald-800',
  import: 'bg-emerald-100 text-emerald-800',
  reset: 'bg-amber-100 text-amber-800',
  undo_checkin: 'bg-amber-100 text-amber-800',
  login_failed: 'bg-amber-100 text-amber-800',
  reject: 'bg-rose-100 text-rose-800',
  delete: 'bg-rose-100 text-rose-800',
  cancel: 'bg-rose-100 text-rose-800',
};
const DEFAULT_TONE = 'bg-slate-100 text-slate-700';

const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const toOptions = (all: string, labels: Record<string, string>) => [
  { value: ALL, label: all },
  ...Object.entries(labels).map(([value, label]) => ({ value, label })),
];
const ACTION_OPTIONS = toOptions('ทุกการกระทำ', ADMIN_AUDIT_ACTIONS);
const TARGET_OPTIONS = toOptions('ทุกประเภทรายการ', ADMIN_AUDIT_TARGETS);

export function AuditLogPanel() {
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [actors, setActors] = useState<{ username: string; name: string }[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [actor, setActor] = useState(ALL);
  const [action, setAction] = useState(ALL);
  const [target, setTarget] = useState(ALL);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const requestSeq = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (actor !== ALL) params.set('actor', actor);
    if (action !== ALL) params.set('action', action);
    if (target !== ALL) params.set('target', target);
    if (debouncedSearch) params.set('q', debouncedSearch);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    try {
      const res = await fetch(`/api/admin/audit-logs?${params}`);
      const json = await res.json();
      if (seq !== requestSeq.current) return;
      if (!json.success) throw new Error(json.error);
      setLogs(json.data.logs);
      setActors(json.data.actors);
      setTotal(json.data.total);
    } catch {
      if (seq === requestSeq.current) setError('โหลดบันทึกการใช้งานไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [page, pageSize, actor, action, target, debouncedSearch, from, to]);

  useEffect(() => {
    load();
  }, [load]);

  /** เปลี่ยนตัวกรองแล้วกลับไปหน้าแรก */
  const filterSetter = (setter: (v: string) => void) => (value: string) => {
    setter(value);
    setPage(1);
  };

  return (
    <div className="space-y-5 animate-fade-in">
      <AdminPageHeader
        tab="audit-log"
        description="ดูว่าแอดมินคนไหนเข้าระบบ เพิ่ม ลบ แก้ไข หรืออนุมัติอะไร เมื่อไร บันทึกนี้แก้ไขหรือลบจากระบบไม่ได้"
        actions={
          <HeaderButton icon={RefreshCw} onClick={load}>
            โหลดใหม่
          </HeaderButton>
        }
      />

      <Toolbar
        search={<SearchInput value={search} onChange={setSearch} placeholder="ค้นหาจากชื่อรายการหรือรหัสรายการ" />}
        filters={
          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect
              icon={UserRound}
              value={actor}
              onChange={filterSetter(setActor)}
              options={[{ value: ALL, label: 'ทุกบัญชี' }, ...actors.map((a) => ({ value: a.username, label: a.name }))]}
            />
            <FilterSelect icon={Zap} value={action} onChange={filterSetter(setAction)} options={ACTION_OPTIONS} />
            <FilterSelect icon={Boxes} value={target} onChange={filterSetter(setTarget)} options={TARGET_OPTIONS} />
            <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
              ตั้งแต่
              <input type="date" value={from} max={to || undefined} onChange={(e) => filterSetter(setFrom)(e.target.value)} className={`${inputCls} w-auto`} />
            </label>
            <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
              ถึง
              <input type="date" value={to} min={from || undefined} onChange={(e) => filterSetter(setTo)(e.target.value)} className={`${inputCls} w-auto`} />
            </label>
          </div>
        }
      />

      {error && <BrandAlert type="error">{error}</BrandAlert>}

      <BrandCard bodyClassName="p-0">
        {!loading && logs.length === 0 ? (
          <EmptyState icon={ScrollText} title="ไม่พบบันทึกการใช้งาน" description="ลองเปลี่ยนตัวกรองหรือช่วงวันที่" />
        ) : (
          <ul className={`divide-y divide-slate-100 ${loading ? 'opacity-60' : ''}`}>
            {logs.map((log) => (
              <AuditLogItem
                key={log.id}
                log={log}
                expanded={expandedId === log.id}
                onToggle={() => setExpandedId(expandedId === log.id ? null : log.id)}
              />
            ))}
          </ul>
        )}
      </BrandCard>

      <PaginationControls
        currentPage={page}
        totalItems={total}
        pageSize={pageSize}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
        pageSizeOptions={[20, 50, 100]}
      />
    </div>
  );
}

function AuditLogItem({ log, expanded, onToggle }: { log: AuditLogRow; expanded: boolean; onToggle: () => void }) {
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return (
    <li>
      <button type="button" onClick={onToggle} aria-expanded={expanded} className="w-full text-left px-4 py-3 hover:bg-slate-50 transition cursor-pointer flex items-start gap-3">
        <Chevron className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
        <div className="flex-1 min-w-0 grid gap-x-4 gap-y-1 md:grid-cols-[11rem_12rem_1fr] md:items-start">
          <span className="text-xs text-slate-500 tabular-nums">{formatDateTime(log.createdAt)}</span>
          <span className="text-sm font-bold text-slate-800 truncate" title={log.actorUsername}>{log.actorName}</span>
          <span className="min-w-0 flex items-start gap-2">
            <span className={`shrink-0 px-2 py-0.5 rounded-md text-xs font-black ${ACTION_TONE[log.action] || DEFAULT_TONE}`}>
              {auditActionLabel(log.action)}
            </span>
            <span className="text-sm text-slate-700 min-w-0 break-words text-pretty">{log.summary || auditTargetLabel(log.target)}</span>
          </span>
        </div>
      </button>
      {expanded && (
        <div className="px-4 pb-4 pl-11 space-y-3">
          <dl className="grid gap-x-6 gap-y-1.5 text-xs sm:grid-cols-2">
            <DetailRow label="บัญชี" value={log.actorUsername} />
            <DetailRow label="ประเภทรายการ" value={auditTargetLabel(log.target)} />
            <DetailRow label="รหัสรายการ" value={log.targetId} />
            <DetailRow label="ที่อยู่ไอพี" value={log.ipAddress} />
            <DetailRow label="รหัสการเข้าสู่ระบบ" value={log.sessionId} />
            <DetailRow label="คำสั่ง" value={log.path ? `${log.method} ${log.path}` : null} />
            <DetailRow label="อุปกรณ์" value={log.userAgent} />
          </dl>
          {log.detail != null && (
            <div>
              <div className="text-xs font-bold text-slate-500 mb-1">ข้อมูลที่ส่งมา</div>
              <pre className="text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 overflow-auto max-h-80 whitespace-pre-wrap break-words">
                {JSON.stringify(log.detail, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function DetailRow({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="flex gap-2 min-w-0">
      <dt className="text-slate-500 shrink-0">{label}:</dt>
      <dd className="text-slate-800 font-medium break-all">{value}</dd>
    </div>
  );
}
