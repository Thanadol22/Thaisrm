'use client';

import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronRight, Receipt, X } from 'lucide-react';
import { Btn, EmptyState, SearchInput } from './ui';
import { REVENUE_BUCKET, REVENUE_STATUS, revenueBucketBadge, revenueStatusBadge } from '@/lib/revenueStatus';
import type { RevenueLedgerEntry } from '@/lib/services/revenueLedgerService';

/* ─── รายการบิลจริงของการ์ดในสมุดรายได้ (เปิดเมื่อกดการ์ด) ───────────────── */

const baht = (n: number) => `฿${n.toLocaleString('th-TH')}`;
const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' });
const dateTime = (iso: string) => new Date(iso).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Bangkok' });

const noopSubscribe = () => () => {};

function Badge({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[10px] font-bold whitespace-nowrap ${className}`}>{children}</span>;
}

export function RevenueBucketModal({
  title,
  hint,
  entries,
  onClose,
}: {
  title: string;
  hint: string;
  /** บิลของการ์ดนี้ ตามตัวกรองของหน้า */
  entries: RevenueLedgerEntry[];
  onClose: () => void;
}) {
  // SSR guard: ฝั่ง server เป็น false ฝั่งเบราว์เซอร์เป็น true (แทน useState + useEffect ตามกฎข้อ 9)
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((e) =>
      [e.ticketCode, e.slipId, e.payerName, e.payerEmail, e.companyName, e.couponCode, ...e.persons.flatMap((p) => [p.name, p.memberNo])].some((v) =>
        String(v || '').toLowerCase().includes(q)
      )
    );
  }, [entries, search]);

  const total = visible.reduce((s, e) => s + e.amount, 0);
  const people = visible.reduce((s, e) => s + e.people, 0);
  const th = 'py-2.5 px-3 text-[11px] font-bold text-slate-500 whitespace-nowrap';

  if (!mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in" onClick={onClose}>
      <div
        className="bg-white border border-slate-200 rounded-3xl max-w-5xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-100">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Receipt className="w-5 h-5 text-brand-600 shrink-0" />
              <h3 className="text-base sm:text-lg font-extrabold text-slate-900 text-balance">{title}</h3>
            </div>
            <p className="text-xs text-slate-500 mt-1 text-pretty">
              {visible.length.toLocaleString()} บิล · {people.toLocaleString()} คน · รวม <span className="font-bold text-slate-800">{baht(total)}</span> · {hint}
            </p>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer shrink-0" aria-label="ปิด">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-slate-100">
          <SearchInput value={search} onChange={setSearch} placeholder="ค้นหาเลขบิล ชื่อผู้ชำระ ชื่อผู้ลงทะเบียน เลขสมาชิก บริษัท หรือคูปอง..." />
        </div>

        <div className="overflow-y-auto">
          {visible.length === 0 ? (
            <EmptyState icon={Receipt} title="ไม่พบบิลในกลุ่มนี้" />
          ) : (
            <table className="w-full min-w-[760px] text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th className={th}>บิล</th>
                  <th className={th}>ผู้ชำระ / บริษัท</th>
                  <th className={th}>ประเภท</th>
                  <th className={`${th} text-center`}>คน</th>
                  <th className={`${th} text-right`}>ยอดเงิน</th>
                  <th className={th}>สถานะ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.slice(0, limit).map((e) => {
                  const open = expanded === e.slipId;
                  return (
                    <React.Fragment key={e.slipId}>
                      <tr className="hover:bg-slate-50/60 cursor-pointer align-top" onClick={() => setExpanded(open ? null : e.slipId)}>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5">
                            {open ? <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                            <span className="font-mono text-[11px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                              {e.ticketCode || e.slipId.slice(0, 10)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 mt-1 pl-5">{shortDate(e.createdAt)} · {e.meetingName}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900">{e.companyName || e.payerName}</div>
                          {e.companyName && <div className="text-[11px] text-slate-500">ผู้ส่ง {e.payerName}</div>}
                          {e.couponCode && <div className="text-[11px] text-emerald-700">คูปอง {e.couponCode}</div>}
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge className="bg-brand-50 text-brand-700 border-brand-200">{e.categoryLabel}</Badge>
                        </td>
                        <td className="py-2.5 px-3 text-center tabular-nums text-slate-600">{e.people}</td>
                        <td className={`py-2.5 px-3 text-right tabular-nums font-bold ${e.bucket === 'void' ? 'text-slate-400 line-through' : 'text-slate-900'}`}>{baht(e.amount)}</td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap gap-1">
                            <Badge className={revenueBucketBadge(e.bucket)}>{REVENUE_BUCKET[e.bucket].th}</Badge>
                            {REVENUE_STATUS[e.status].th !== REVENUE_BUCKET[e.bucket].th && <Badge className={revenueStatusBadge(e.status)}>{REVENUE_STATUS[e.status].th}</Badge>}
                          </div>
                          {e.note && <div className="text-[11px] text-slate-500 mt-1 max-w-56 text-pretty">เหตุผล: {e.note}</div>}
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-slate-50/50">
                          <td colSpan={6} className="px-4 sm:px-8 py-3">
                            <BillDetail entry={e} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
          {visible.length > limit && (
            <div className="p-3 text-center border-t border-slate-100">
              <Btn variant="ghost" onClick={() => setLimit((n) => n + 100)}>
                แสดงเพิ่ม อีก {(visible.length - limit).toLocaleString()} บิล
              </Btn>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

/** รายละเอียดบิล: การแจกยอดลงหลักสูตร และรายคนพร้อมเหตุผลของราคา */
function BillDetail({ entry: e }: { entry: RevenueLedgerEntry }) {
  const sumNet = e.persons.reduce((s, p) => s + p.netPrice, 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-slate-500">
        <span>ส่งเข้าระบบ {dateTime(e.createdAt)}</span>
        {e.transferDate && <span>วันที่โอน {e.transferDate}</span>}
        {e.reviewedAt && <span>ตรวจเมื่อ {dateTime(e.reviewedAt)}</span>}
        <span>สถานะที่ผู้ลงทะเบียนเห็น: {e.statusLabel}</span>
        {e.payerEmail && <span>{e.payerEmail}</span>}
      </div>

      {e.lines.length > 0 && (
        <div>
          <div className="text-[11px] font-bold text-slate-600 mb-1">แจกยอดลงหลักสูตร</div>
          <div className="flex flex-wrap gap-1.5">
            {e.lines.map((l) => (
              <span key={`${l.kind}_${l.name}`} className="text-[11px] bg-white border border-slate-200 rounded-lg px-2 py-1 text-slate-700">
                {l.name}
                {l.people > 0 && <span className="text-slate-400"> · {l.people} คน</span>}
                <span className="font-bold tabular-nums"> · {baht(l.amount)}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="overflow-x-auto bg-white border border-slate-200 rounded-xl">
        <table className="w-full min-w-[640px] text-xs">
          <thead>
            <tr className="text-left text-[11px] text-slate-500 border-b border-slate-200">
              <th className="py-2 px-3 w-10">ลำดับ</th>
              <th className="py-2 px-3">ชื่อ</th>
              <th className="py-2 px-3">รายการ</th>
              <th className="py-2 px-3 text-right">ราคา</th>
              <th className="py-2 px-3 text-right">ส่วนลด</th>
              <th className="py-2 px-3 text-right">สุทธิ</th>
              <th className="py-2 px-3">เหตุผลของราคา</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {e.persons.map((p, i) => (
              <tr key={i} className="align-top">
                <td className="py-2 px-3 text-slate-400">{i + 1}</td>
                <td className="py-2 px-3">
                  <div className="font-semibold text-slate-900">{p.name}</div>
                  {p.memberNo && <div className="text-[11px] text-slate-500">เลขสมาชิก {p.memberNo}</div>}
                </td>
                <td className="py-2 px-3 text-slate-600">{p.programs || '-'}</td>
                <td className="py-2 px-3 text-right tabular-nums">{p.originalPrice.toLocaleString('th-TH')}</td>
                <td className="py-2 px-3 text-right tabular-nums text-rose-700">{p.discount ? `-${p.discount.toLocaleString('th-TH')}` : '-'}</td>
                <td className="py-2 px-3 text-right tabular-nums font-bold">{p.netPrice.toLocaleString('th-TH')}</td>
                <td className="py-2 px-3">
                  <div className="font-semibold text-slate-800">{p.priceLabel}</div>
                  {p.priceReason !== p.priceLabel && <div className="text-[11px] text-slate-500 text-pretty">{p.priceReason}</div>}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-200 font-bold">
              <td colSpan={5} className="py-2 px-3 text-right text-slate-600">รวมรายคน</td>
              <td className="py-2 px-3 text-right tabular-nums">{sumNet.toLocaleString('th-TH')}</td>
              <td className={`py-2 px-3 text-[11px] ${sumNet === e.amount ? 'text-emerald-700' : 'text-amber-700'}`}>
                {sumNet === e.amount ? 'ตรงกับยอดบิล' : `ต่างจากยอดบิล ${baht(e.amount - sumNet)}`}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
