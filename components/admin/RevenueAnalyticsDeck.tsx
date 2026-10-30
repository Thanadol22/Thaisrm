'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronDown, Clock, Minus } from 'lucide-react';
import { MeetingItem, SlipItem } from './types';
import { slipRevenueStatus } from './slipMoney';
import { REVENUE_BUCKET, revenueBucketOf } from '@/lib/revenueStatus';
import type { MeetingProgramRevenue } from '@/lib/services/programRevenueService';

/* ─── Revenue Analytics Deck: กราฟภาพรวมรายได้แบบแดชบอร์ด ───────────────── */

// สีกราฟ (ผ่านการตรวจสอบ CVD/ความสว่างบนพื้นขาว) — ลำดับคงที่ ไม่วนสี
const C_MAIN = '#cc2a6e';
const C_LIGHT = '#ffa1c9';
const C_PENDING = '#d97706';
const PENDING_TEXTURE = `repeating-linear-gradient(135deg, ${C_PENDING} 0 3px, #fbbf24 3px 6px)`;
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';

const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

type Granularity = 'day' | 'week' | 'month';
const GRAN_OPTIONS: Array<{ id: Granularity; label: string; count: number }> = [
  { id: 'day', label: 'รายวัน', count: 30 },
  { id: 'week', label: 'รายสัปดาห์', count: 16 },
  { id: 'month', label: 'รายเดือน', count: 12 },
];

/* ─── ที่มาของรายได้ ─── */

type ChannelId = 'member' | 'nonmember' | 'group' | 'membership' | 'other';
const CHANNELS: Array<{ id: ChannelId; label: string; color: string; unit: 'คน' | 'รายการ' }> = [
  { id: 'member', label: 'สมาชิกลงทะเบียนเอง', color: '#cc2a6e', unit: 'คน' },
  { id: 'nonmember', label: 'บุคคลทั่วไปลงทะเบียนเอง', color: '#ffa1c9', unit: 'คน' },
  { id: 'group', label: 'กลุ่มบริษัท', color: '#0d9488', unit: 'คน' },
  { id: 'membership', label: 'ค่าสมัครสมาชิก', color: '#7c3aed', unit: 'คน' },
  { id: 'other', label: 'ลงทะเบียนเพิ่มและเปลี่ยนรูปแบบ', color: '#db2777', unit: 'รายการ' },
];

function channelOf(s: SlipItem): ChannelId {
  const t = s.ticketType || '';
  if (s.isMembershipRegistration || t.startsWith('Membership') || t.startsWith('Group Membership')) return 'membership';
  if (s.isFormatChange || s.isAddOn || t.startsWith('🔄') || t.startsWith('➕')) return 'other';
  if (s.isGroupConference || t.startsWith('Group ')) return 'group';
  return s.isMember || s.memberCode || t === 'Member Pass' ? 'member' : 'nonmember';
}

/** ผู้ลงทะเบียนที่ชำระแล้ว (นับคนจริงในบิลกลุ่ม) และรายได้ค่าลงทะเบียนของคนกลุ่มนี้ */
export function registrationSummary(approvedSlips: SlipItem[]) {
  let people = 0;
  let revenue = 0;
  approvedSlips.forEach((s) => {
    const id = channelOf(s);
    if (id !== 'member' && id !== 'nonmember' && id !== 'group') return;
    people += (s.headcount ?? 1);
    revenue += s.amount || 0;
  });
  return { people, revenue, avgPerPerson: people > 0 ? Math.round(revenue / people) : 0 };
}

/* ─── Helpers ─── */

function fmtCompact(n: number) {
  const a = Math.abs(n);
  if (a >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (a >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  return Math.round(n).toLocaleString();
}

const baht = (n: number) => `฿${Math.round(n).toLocaleString()}`;

function niceMax(v: number) {
  if (v <= 0) return 1000;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nf * exp;
}

function toGregorian(y: number) {
  return y > 2400 ? y - 543 : y;
}

// วันที่ของสลิป: ใช้วันที่โอนก่อน (รองรับ ISO และรูปแบบไทย วว/ดด/ปปปป) แล้วจึงใช้วันที่ส่งสลิป
function slipDate(s: SlipItem): Date | null {
  const t = (s.transferDate || '').trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(toGregorian(+m[1]), +m[2] - 1, +m[3]);
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return new Date(toGregorian(+m[3]), +m[2] - 1, +m[1]);
  if (s.createdAt) {
    const d = new Date(s.createdAt);
    if (!isNaN(d.getTime())) return d;
  }
  return null;
}

function bucketStart(d: Date, g: Granularity) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (g === 'week') x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  if (g === 'month') x.setDate(1);
  return x;
}

function shiftBucket(d: Date, g: Granularity, n: number) {
  const x = new Date(d);
  if (g === 'day') x.setDate(x.getDate() + n);
  else if (g === 'week') x.setDate(x.getDate() + 7 * n);
  else x.setMonth(x.getMonth() + n);
  return x;
}

function bucketLabels(d: Date, g: Granularity) {
  const mon = TH_MONTHS[d.getMonth()];
  const yy = d.getFullYear() + 543;
  if (g === 'day') return { short: `${d.getDate()} ${mon}`, full: `${d.getDate()} ${mon} ${yy}` };
  if (g === 'week') {
    const end = shiftBucket(d, 'day', 6);
    return { short: `${d.getDate()} ${mon}`, full: `${d.getDate()} ${mon} – ${end.getDate()} ${TH_MONTHS[end.getMonth()]} ${yy}` };
  }
  return { short: `${mon} ${String(yy).slice(2)}`, full: `${mon} ${yy}` };
}

// เส้นโค้งแบบ monotone ไม่ล้นเหมือน Catmull-Rom (เหมาะกับยอดสะสมที่ไม่ลดลง)
function monotonePath(pts: Array<{ x: number; y: number }>) {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M${pts[0].x},${pts[0].y}`;
  const dx: number[] = [];
  const ms: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1].x - pts[i].x;
    ms[i] = (pts[i + 1].y - pts[i].y) / dx[i];
  }
  const t: number[] = new Array(n);
  t[0] = ms[0];
  t[n - 1] = ms[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = ms[i - 1] * ms[i] <= 0 ? 0 : (ms[i - 1] + ms[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (ms[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / ms[i];
    const b = t[i + 1] / ms[i];
    const s = a * a + b * b;
    if (s > 9) {
      const tau = 3 / Math.sqrt(s);
      t[i] = tau * a * ms[i];
      t[i + 1] = tau * b * ms[i];
    }
  }
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${pts[i].x + h},${pts[i].y + t[i] * h} ${pts[i + 1].x - h},${pts[i + 1].y - t[i + 1] * h} ${pts[i + 1].x},${pts[i + 1].y}`;
  }
  return d;
}

/* ─── Hooks ─── */

function useCountUp(target: number, duration = 900) {
  const [val, setVal] = useState(0);
  const fromRef = useRef(0);
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = fromRef.current;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = reduce ? 1 : Math.min(1, (now - start) / duration);
      const v = from + (target - from) * (1 - Math.pow(1 - p, 3));
      fromRef.current = v;
      setVal(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return val;
}

function useReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setReady(true)));
    return () => cancelAnimationFrame(id);
  }, []);
  return ready;
}

function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/* ─── Shared UI ─── */

function Card({
  className = '',
  delay = 0,
  title,
  subtitle,
  action,
  children,
}: {
  className?: string;
  delay?: number;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      className={`bg-white border border-slate-200/90 rounded-2xl p-4 sm:p-6 shadow-xs flex flex-col min-w-0 transition-shadow duration-300 hover:shadow-md animate-fade-in ${className}`}
      style={{ animationDelay: `${delay}ms`, opacity: 0 }}
    >
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 tracking-tight">{title}</h3>
          {subtitle && <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Hero({ value, tone = 'text-brand-600' }: { value: number; tone?: string }) {
  const shown = useCountUp(value);
  return (
    <div className="flex items-baseline gap-1 min-w-0">
      <span className={`text-sm font-extrabold ${tone}`}>฿</span>
      <span className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight tabular-nums truncate">
        {Math.round(shown).toLocaleString()}
      </span>
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex-1 min-h-[160px] mt-4 flex items-center justify-center text-center text-xs text-slate-400 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4">
      {children}
    </div>
  );
}

/* ─── Props ─── */

export interface RevenueAnalyticsDeckProps {
  /** รอบการประชุมที่ผ่านตัวกรองแล้ว */
  meetings: MeetingItem[];
  slips: SlipItem[];
  programRevenue: Record<string, MeetingProgramRevenue>;
  selectedMeetingId: string;
  onSelectMeeting: (id: string) => void;
  onShowPending: () => void;
}

export function RevenueAnalyticsDeck({
  meetings,
  slips,
  programRevenue,
  selectedMeetingId,
  onSelectMeeting,
  onShowPending,
}: RevenueAnalyticsDeckProps) {
  const scopeIds = useMemo(
    () => (selectedMeetingId === 'all' ? meetings.map((m) => m.id) : [selectedMeetingId]),
    [meetings, selectedMeetingId]
  );

  // บิลที่รับเงินแล้วในขอบเขตตัวกรองปัจจุบัน (เกณฑ์กลาง lib/revenueStatus.ts ไม่นับบิลชำระภายหลังที่ยังไม่จ่าย)
  const approvedSlips = useMemo(() => {
    const ids = new Set(scopeIds);
    return slips.filter((s) => ids.has(s.meetingId) && revenueBucketOf(slipRevenueStatus(s)) === 'received');
  }, [slips, scopeIds]);

  // ยอดรวมจากการคำนวณฝั่ง server (ชุดเดียวกับตารางหลักสูตร)
  const totals = useMemo(() => {
    const t = { approved: 0, pending: 0, approvedBills: 0, pendingBills: 0, plApproved: 0, plPending: 0, plBills: 0, plPendingBills: 0 };
    scopeIds.forEach((id) => {
      const d = programRevenue[id];
      if (!d) return;
      t.approved += d.approvedTotal;
      t.pending += d.pendingTotal;
      t.approvedBills += d.approvedBills;
      t.pendingBills += d.pendingBills;
      t.plApproved += d.payLaterApprovedTotal;
      t.plPending += d.payLaterPendingTotal;
      t.plBills += d.payLaterBills;
      t.plPendingBills += d.payLaterPendingBills;
    });
    return t;
  }, [scopeIds, programRevenue]);

  const roundBars = useMemo(
    () =>
      meetings
        .map((m) => ({
          id: m.id,
          title: m.titleTh,
          // รับเงินแล้ว / ค้างชำระและรอตรวจ (เกณฑ์เดียวกับการ์ดสถานะการรับเงิน)
          approved: programRevenue[m.id] ? programRevenue[m.id].approvedTotal - programRevenue[m.id].payLaterApprovedTotal : m.revenue ?? 0,
          pending: programRevenue[m.id] ? programRevenue[m.id].pendingTotal + programRevenue[m.id].payLaterApprovedTotal : 0,
        }))
        .filter((r) => r.approved + r.pending > 0),
    [meetings, programRevenue]
  );
  const showRounds = selectedMeetingId === 'all' && roundBars.length >= 2;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5">
      <CumulativeCard className="xl:col-span-8" slips={approvedSlips} />
      <CollectionCard className="xl:col-span-4" totals={totals} onShowPending={onShowPending} />
      <ProgramCard
        className="xl:col-span-7"
        meetings={meetings.filter((m) => scopeIds.includes(m.id))}
        programRevenue={programRevenue}
        multiRound={scopeIds.length > 1}
      />
      <ChannelCard className="xl:col-span-5" slips={approvedSlips} />
      {showRounds && (
        <RoundsCard
          className="xl:col-span-12"
          rounds={roundBars}
          selectedMeetingId={selectedMeetingId}
          onSelectMeeting={onSelectMeeting}
        />
      )}
    </div>
  );
}

/* ─── 1. ยอดรายได้สะสม: เส้นเดียว อ่านจังหวะการขายได้ทันที ─── */

function CumulativeCard({ className, slips }: { className: string; slips: SlipItem[] }) {
  const [gran, setGran] = useState<Granularity>('week');
  const [wrapRef, width] = useElementWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const uid = useId().replace(/:/g, '');

  const series = useMemo(() => {
    const count = GRAN_OPTIONS.find((o) => o.id === gran)!.count;
    const dated = slips.map((s) => ({ s, d: slipDate(s) }));
    const latest = dated.reduce<Date>((acc, x) => (x.d && x.d > acc ? x.d : acc), new Date());
    const end = bucketStart(latest, gran);
    const first = shiftBucket(end, gran, 1 - count);
    const buckets = Array.from({ length: count }, (_, i) => {
      const start = shiftBucket(end, gran, i - count + 1);
      return { start, amount: 0, bills: 0, cumulative: 0, ...bucketLabels(start, gran) };
    });
    const index = new Map(buckets.map((b, i) => [b.start.getTime(), i]));
    // ยอดก่อนช่วงที่แสดง (และสลิปที่ไม่มีวันที่) นับเป็นยอดตั้งต้น เพื่อให้จุดสุดท้ายเท่ายอดรวมจริง
    let base = 0;
    dated.forEach(({ s, d }) => {
      const i = d ? index.get(bucketStart(d, gran).getTime()) : undefined;
      if (i === undefined || (d && d < first)) {
        base += s.amount || 0;
        return;
      }
      buckets[i].amount += s.amount || 0;
      buckets[i].bills += 1;
    });
    let run = base;
    buckets.forEach((b) => {
      run += b.amount;
      b.cumulative = run;
    });
    return buckets;
  }, [slips, gran]);

  const total = series.length ? series[series.length - 1].cumulative : 0;
  const last = series[series.length - 1];
  const H = 250;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const plotH = 190;
  const W = Math.max(width, 280);
  const yMax = niceMax(total * 1.08);
  const stepX = series.length > 1 ? (W - padL - padR) / (series.length - 1) : 0;
  const pts = series.map((b, i) => ({ x: padL + i * stepX, y: padT + plotH - (b.cumulative / yMax) * plotH }));
  const line = monotonePath(pts);
  const area = pts.length > 1 ? `${line} L${pts[pts.length - 1].x},${padT + plotH} L${pts[0].x},${padT + plotH} Z` : '';
  const signature = `${gran}-${total}-${series.length}`;
  const labelEvery = Math.ceil(series.length / Math.max(2, Math.floor((W - padL) / 64)));
  const lastIdx = series.length - 1;
  const active = hover;

  const handleMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect();
    const i = stepX > 0 ? Math.round((e.clientX - rect.left - padL) / stepX) : 0;
    setHover(Math.max(0, Math.min(lastIdx, i)));
  };

  const periodName = gran === 'day' ? 'วันนี้' : gran === 'week' ? 'สัปดาห์นี้' : 'เดือนนี้';

  return (
    <Card
      className={className}
      title="ยอดรายได้สะสม"
      subtitle="ยอดที่รับเงินแล้วสะสมตามวันที่โอน ช่วยดูจังหวะการลงทะเบียนก่อนวันงาน"
      action={
        <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70 text-[11px] font-bold">
          {GRAN_OPTIONS.map((o) => (
            <button
              key={o.id}
              type="button"
              onClick={() => setGran(o.id)}
              className={`px-2.5 py-1 rounded-lg transition-all duration-300 cursor-pointer whitespace-nowrap ${
                gran === o.id ? 'bg-white text-brand-600 shadow-xs' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              {o.label}
            </button>
          ))}
        </div>
      }
    >
      <div className="flex items-end justify-between gap-3 mt-3 flex-wrap">
        <Hero value={total} />
        {last && (
          <span
            className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full ${
              last.amount > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'
            }`}
          >
            {last.amount > 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}
            {last.amount > 0 ? `${periodName} +${baht(last.amount)}` : `${periodName}ยังไม่มียอดใหม่`}
          </span>
        )}
      </div>

      <div ref={wrapRef} className="relative mt-3 select-none" style={{ height: H }}>
        {width > 0 && slips.length > 0 && (
          <svg width={W} height={H} className="block overflow-visible" role="img" aria-label="กราฟยอดรายได้สะสม">
            <defs>
              <linearGradient id={`area-${uid}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={C_MAIN} stopOpacity="0.2" />
                <stop offset="100%" stopColor={C_MAIN} stopOpacity="0" />
              </linearGradient>
              <clipPath id={`reveal-${uid}`}>
                <rect key={signature} x="0" y="0" width={W} height={H} className="chart-reveal" />
              </clipPath>
            </defs>

            {[0, 1, 2, 3, 4].map((i) => {
              const y = padT + (plotH * i) / 4;
              return (
                <g key={i}>
                  <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="#e2e8f0" strokeDasharray={i === 4 ? '' : '3 5'} />
                  <text x={padL - 8} y={y + 3.5} textAnchor="end" className="fill-slate-400 text-[10px] font-medium tabular-nums">
                    {fmtCompact((yMax * (4 - i)) / 4)}
                  </text>
                </g>
              );
            })}

            <g clipPath={`url(#reveal-${uid})`}>
              <path d={area} fill={`url(#area-${uid})`} />
              <path d={line} fill="none" stroke={C_MAIN} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            </g>

            {series.map((b, i) =>
              i % labelEvery === lastIdx % labelEvery ? (
                <text
                  key={i}
                  x={pts[i].x}
                  y={padT + plotH + 22}
                  textAnchor="middle"
                  className={`text-[10px] font-bold transition-colors duration-200 ${
                    active === i || (active === null && i === lastIdx) ? 'fill-brand-600' : 'fill-slate-400'
                  }`}
                >
                  {b.short}
                </text>
              ) : null
            )}

            {active !== null && pts[active] && (
              <line x1={pts[active].x} x2={pts[active].x} y1={padT} y2={padT + plotH} stroke="#94a3b8" strokeDasharray="3 3" />
            )}

            {active === null && pts[lastIdx] && (
              <g key={`pulse-${signature}`} className="animate-fade-in" style={{ animationDelay: '1.2s', opacity: 0 }}>
                <circle cx={pts[lastIdx].x} cy={pts[lastIdx].y} r={10} fill={C_MAIN} opacity={0.18} className="chart-pulse" />
                <circle cx={pts[lastIdx].x} cy={pts[lastIdx].y} r={5} fill="#fff" stroke={C_MAIN} strokeWidth={2.5} />
              </g>
            )}
            {active !== null && pts[active] && (
              <circle
                cx={pts[active].x}
                cy={pts[active].y}
                r={5.5}
                fill="#fff"
                stroke={C_MAIN}
                strokeWidth={2.5}
                style={{ transition: `cx 180ms ${EASE}, cy 180ms ${EASE}` }}
              />
            )}

            <rect
              x={padL - stepX / 2}
              y={0}
              width={W - padL - padR + stepX}
              height={padT + plotH + 28}
              fill="transparent"
              onPointerMove={handleMove}
              onPointerLeave={() => setHover(null)}
              className="cursor-crosshair"
            />
          </svg>
        )}
        {slips.length === 0 && <Empty>ยังไม่มียอดที่รับเงินแล้วในขอบเขตนี้</Empty>}

        {active !== null && pts[active] && (
          <div
            className="absolute pointer-events-none z-10 -translate-x-1/2 -translate-y-full"
            style={{
              left: Math.min(Math.max(pts[active].x, 90), W - 90),
              top: pts[active].y - 14,
              transition: `left 180ms ${EASE}, top 180ms ${EASE}`,
            }}
          >
            <div className="bg-slate-900/95 backdrop-blur text-white rounded-xl px-3 py-2 shadow-lg whitespace-nowrap">
              <div className="text-[10px] text-slate-300 font-medium">{series[active].full}</div>
              <div className="text-sm font-black tabular-nums">ยอดสะสม {baht(series[active].cumulative)}</div>
              <div className="text-[11px] text-emerald-300 font-bold tabular-nums">
                {series[active].amount > 0
                  ? `+${baht(series[active].amount)} จาก ${series[active].bills} บิล`
                  : 'ไม่มียอดใหม่ในช่วงนี้'}
              </div>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

/* ─── 2. สถานะการรับเงิน: แถบเดียวแบ่ง 3 ส่วนไม่ซ้ำกัน ─── */

function CollectionCard({
  className,
  totals,
  onShowPending,
}: {
  className: string;
  totals: { approved: number; pending: number; approvedBills: number; pendingBills: number; plApproved: number; plPending: number; plBills: number; plPendingBills: number };
  onShowPending: () => void;
}) {
  const ready = useReady();
  const [hover, setHover] = useState<number | null>(null);
  const expected = totals.approved + totals.pending;
  const parts = [
    {
      label: 'รับเงินแล้ว',
      note: 'อนุมัติสลิปแล้ว',
      value: totals.approved - totals.plApproved,
      bills: totals.approvedBills - (totals.plBills - totals.plPendingBills),
      bg: C_MAIN,
    },
    {
      label: REVENUE_BUCKET.outstanding.th,
      note: 'ชำระภายหลัง ยังไม่แนบสลิป',
      value: totals.plApproved + totals.plPending,
      bills: totals.plBills,
      bg: C_LIGHT,
    },
    {
      label: REVENUE_BUCKET.review.th,
      note: 'ยังไม่นับเป็นรายได้',
      value: totals.pending - totals.plPending,
      bills: totals.pendingBills - totals.plPendingBills,
      bg: PENDING_TEXTURE,
    },
  ];
  const rate = expected > 0 ? Math.round((parts[0].value / expected) * 100) : 0;
  const shownRate = useCountUp(rate, 1200);
  const reviewBills = parts[2].bills;

  return (
    <Card className={className} delay={80} title="สถานะการรับเงิน" subtitle="แยกยอดที่ได้รับจริงออกจากยอดที่ยังค้างอยู่">
      <div className="flex items-end justify-between gap-3 mt-3">
        <Hero value={parts[0].value} />
        <div className="text-right shrink-0">
          <div className="text-xl font-black text-slate-900 tabular-nums">{Math.round(shownRate)}%</div>
          <div className="text-[10px] font-medium text-slate-400">ของยอดทั้งหมด {baht(expected)}</div>
        </div>
      </div>

      <div className="flex w-full h-3.5 rounded-full overflow-hidden bg-slate-100 mt-4 gap-[2px]">
        {parts.map((p, i) =>
          p.value > 0 ? (
            <div
              key={p.label}
              className="h-full first:rounded-l-full last:rounded-r-full"
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
              style={{
                width: ready && expected > 0 ? `${(p.value / expected) * 100}%` : '0%',
                background: p.bg,
                opacity: hover === null || hover === i ? 1 : 0.35,
                transition: `width 1100ms ${EASE} ${i * 120}ms, opacity 200ms`,
              }}
            />
          ) : null
        )}
      </div>

      <ul className="mt-4 space-y-1 flex-1">
        {parts.map((p, i) => (
          <li
            key={p.label}
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover(null)}
            className={`flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl transition-colors duration-200 ${
              hover === i ? 'bg-slate-50' : ''
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: p.bg }} />
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold text-slate-800">{p.label}</div>
                <div className="text-[10px] text-slate-400">
                  {p.note} · {p.bills.toLocaleString()} บิล
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-sm font-black text-slate-900 tabular-nums">{baht(p.value)}</div>
              <div className="text-[10px] font-bold text-slate-400 tabular-nums">
                {expected > 0 ? `${((p.value / expected) * 100).toFixed(1)}%` : '0%'}
              </div>
            </div>
          </li>
        ))}
      </ul>

      {reviewBills > 0 ? (
        <button
          type="button"
          onClick={onShowPending}
          className="mt-3 w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold transition-all duration-200 hover:-translate-y-0.5 cursor-pointer"
        >
          <Clock className="w-3.5 h-3.5" />
          ตรวจสลิปที่ค้าง {reviewBills} บิล
        </button>
      ) : (
        <div className="mt-3 text-center text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl py-2.5">
          ตรวจสลิปครบทุกรายการแล้ว
        </div>
      )}
    </Card>
  );
}

/* ─── 3. รายได้แยกตามหลักสูตร: แท่งแนวนอนเรียงจากมากไปน้อย ─── */

function ProgramCard({
  className,
  meetings,
  programRevenue,
  multiRound,
}: {
  className: string;
  meetings: MeetingItem[];
  programRevenue: Record<string, MeetingProgramRevenue>;
  multiRound: boolean;
}) {
  const ready = useReady();
  const [hover, setHover] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const rows = useMemo(
    () =>
      meetings
        .flatMap((m) =>
          (programRevenue[m.id]?.rows || [])
            .filter((r) => r.kind === 'main' || r.kind === 'workshop')
            .map((r) => ({ ...r, id: `${m.id}_${r.key}`, meetingId: m.id }))
        )
        .sort((a, b) => b.approvedRevenue + b.pendingRevenue - (a.approvedRevenue + a.pendingRevenue)),
    [meetings, programRevenue]
  );
  const withRevenue = rows.filter((r) => r.approvedRevenue + r.pendingRevenue > 0);
  const LIMIT = 8;
  const shown = expanded ? withRevenue : withRevenue.slice(0, LIMIT);
  const max = niceMax(Math.max(...withRevenue.map((r) => r.approvedRevenue + r.pendingRevenue), 0));

  return (
    <Card
      className={className}
      delay={160}
      title="รายได้แยกตามหลักสูตร"
      subtitle="แจกยอดทุกบิลรวมบิลกลุ่มบริษัทตามหลักสูตรที่ผู้ลงทะเบียนเลือก"
      action={
        <div className="flex items-center gap-3 text-[11px] font-bold text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: C_MAIN }} />
            หลักสูตรหลัก
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: C_LIGHT }} />
            เวิร์กช็อป
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm" style={{ background: PENDING_TEXTURE }} />
            รอตรวจ
          </span>
        </div>
      }
    >
      {withRevenue.length === 0 ? (
        <Empty>ยังไม่มีรายได้ของหลักสูตรในขอบเขตนี้</Empty>
      ) : (
        <ul className="mt-5 space-y-3.5">
          {shown.map((r, i) => {
            const isMain = r.kind === 'main';
            const color = isMain ? C_MAIN : C_LIGHT;
            const dim = hover !== null && hover !== r.id;
            return (
              <li
                key={r.id}
                onPointerEnter={() => setHover(r.id)}
                onPointerLeave={() => setHover(null)}
                className="relative transition-opacity duration-200"
                style={{ opacity: dim ? 0.45 : 1 }}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <div className="min-w-0 flex items-baseline gap-2">
                    <span className="text-xs sm:text-sm font-bold text-slate-800 truncate" title={r.name}>
                      {r.name}
                    </span>
                    {multiRound && <span className="text-[10px] font-bold text-slate-400 shrink-0">{r.meetingId}</span>}
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <span className="text-xs sm:text-sm font-black text-slate-900">{baht(r.approvedRevenue)}</span>
                    {r.pendingRevenue > 0 && (
                      <span className="text-[10px] font-bold text-amber-700 ml-1.5">+{fmtCompact(r.pendingRevenue)}</span>
                    )}
                  </div>
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden flex gap-[2px]">
                    {r.approvedRevenue > 0 && (
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: ready ? `${(r.approvedRevenue / max) * 100}%` : '0%',
                          background: color,
                          transition: `width 1000ms ${EASE} ${i * 60}ms`,
                        }}
                      />
                    )}
                    {r.pendingRevenue > 0 && (
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: ready ? `${(r.pendingRevenue / max) * 100}%` : '0%',
                          background: PENDING_TEXTURE,
                          transition: `width 1000ms ${EASE} ${i * 60 + 150}ms`,
                        }}
                      />
                    )}
                  </div>
                  <span className="w-12 text-right text-[10px] font-bold text-slate-400 tabular-nums shrink-0">
                    {r.approvedPeople} คน
                  </span>
                </div>
                {hover === r.id && (
                  <div className="absolute right-0 bottom-full mb-1 z-10 bg-slate-900/95 text-white rounded-lg px-2.5 py-1.5 text-[10px] whitespace-nowrap shadow-lg pointer-events-none animate-fade-in">
                    <div className="font-bold text-slate-200">
                      {isMain ? 'หลักสูตรหลัก' : 'เวิร์กช็อป'} · {r.meetingId}
                    </div>
                    <div>
                      อนุมัติ {baht(r.approvedRevenue)} · {r.approvedPeople} คน
                    </div>
                    {r.approvedPeople > 0 && <div className="text-slate-300">เฉลี่ย {baht(r.approvedRevenue / r.approvedPeople)} ต่อคน</div>}
                    {r.pendingRevenue > 0 && (
                      <div className="text-amber-300">
                        รอตรวจ {baht(r.pendingRevenue)} · {r.pendingPeople} คน
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {(withRevenue.length > LIMIT || rows.length > withRevenue.length) && (
        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-3 text-[11px]">
          <span className="text-slate-400">
            {rows.length > withRevenue.length ? `อีก ${rows.length - withRevenue.length} หลักสูตรยังไม่มีรายได้` : ''}
          </span>
          {withRevenue.length > LIMIT && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 font-bold text-brand-600 hover:underline cursor-pointer"
            >
              {expanded ? 'แสดงน้อยลง' : `ดูทั้งหมด ${withRevenue.length} หลักสูตร`}
              <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-300 ${expanded ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
      )}
    </Card>
  );
}

/* ─── 4. ที่มาของรายได้: รายบุคคล กลุ่มบริษัท ค่าสมาชิก ─── */

function ChannelCard({ className, slips }: { className: string; slips: SlipItem[] }) {
  const ready = useReady();
  const [hover, setHover] = useState<ChannelId | null>(null);

  const data = useMemo(() => {
    const map = new Map<ChannelId, { amount: number; bills: number; people: number }>();
    slips.forEach((s) => {
      const id = channelOf(s);
      const cur = map.get(id) || { amount: 0, bills: 0, people: 0 };
      cur.amount += s.amount || 0;
      cur.bills += 1;
      cur.people += id === 'other' ? 1 : (s.headcount ?? 1);
      map.set(id, cur);
    });
    return CHANNELS.map((c) => ({ ...c, ...(map.get(c.id) || { amount: 0, bills: 0, people: 0 }) })).filter((c) => c.bills > 0);
  }, [slips]);

  const total = data.reduce((s, c) => s + c.amount, 0);
  const registrants = data.filter((c) => c.id === 'member' || c.id === 'nonmember' || c.id === 'group').reduce((s, c) => s + c.people, 0);
  const people = useCountUp(registrants);

  return (
    <Card className={className} delay={240} title="ที่มาของรายได้" subtitle="แยกตามช่องทางการลงทะเบียนจากบิลที่รับเงินแล้ว">
      {data.length === 0 ? (
        <Empty>ยังไม่มีบิลที่รับเงินแล้วในขอบเขตนี้</Empty>
      ) : (
        <>
          <div className="flex items-baseline gap-1.5 mt-3">
            <span className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums">{Math.round(people).toLocaleString()}</span>
            <span className="text-xs font-bold text-slate-500">คนที่ชำระค่าลงทะเบียนแล้ว</span>
          </div>

          <div className="flex w-full h-3.5 rounded-full overflow-hidden bg-slate-100 mt-4 gap-[2px]">
            {data.map((c, i) => (
              <div
                key={c.id}
                className="h-full first:rounded-l-full last:rounded-r-full"
                onPointerEnter={() => setHover(c.id)}
                onPointerLeave={() => setHover(null)}
                style={{
                  width: ready && total > 0 ? `${(c.amount / total) * 100}%` : '0%',
                  background: c.color,
                  opacity: hover === null || hover === c.id ? 1 : 0.35,
                  transition: `width 1100ms ${EASE} ${i * 100}ms, opacity 200ms`,
                }}
              />
            ))}
          </div>

          <ul className="mt-4 space-y-1">
            {data.map((c) => {
              const pct = total > 0 ? (c.amount / total) * 100 : 0;
              return (
                <li
                  key={c.id}
                  onPointerEnter={() => setHover(c.id)}
                  onPointerLeave={() => setHover(null)}
                  className={`flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl transition-colors duration-200 ${
                    hover === c.id ? 'bg-slate-50' : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: c.color }} />
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-slate-800 truncate">{c.label}</div>
                      <div className="text-[10px] text-slate-400 tabular-nums">
                        {c.id === 'group'
                          ? `${c.bills} บิล · ${c.people} คน · เฉลี่ย ${baht(c.amount / Math.max(1, c.people))} ต่อคน`
                          : c.unit === 'คน'
                            ? `${c.people} คน · เฉลี่ย ${baht(c.amount / Math.max(1, c.people))} ต่อคน`
                            : `${c.bills} รายการ`}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-black text-slate-900 tabular-nums">{baht(c.amount)}</div>
                    <div className="text-[10px] font-bold text-slate-400 tabular-nums">{pct.toFixed(1)}%</div>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Card>
  );
}

/* ─── 5. รายได้แยกตามรอบการประชุม (แสดงเมื่อมีหลายรอบที่มีรายได้) ─── */

function RoundsCard({
  className,
  rounds,
  selectedMeetingId,
  onSelectMeeting,
}: {
  className: string;
  rounds: Array<{ id: string; title: string; approved: number; pending: number }>;
  selectedMeetingId: string;
  onSelectMeeting: (id: string) => void;
}) {
  const ready = useReady();
  const max = niceMax(Math.max(...rounds.map((r) => r.approved + r.pending), 0));

  return (
    <Card className={className} delay={320} title="รายได้แยกตามรอบการประชุม" subtitle="กดที่รอบเพื่อดูรายละเอียดเฉพาะรอบนั้น">
      <ul className="mt-5 grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-3.5">
        {rounds.map((r, i) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onSelectMeeting(selectedMeetingId === r.id ? 'all' : r.id)}
              className="w-full text-left group cursor-pointer"
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs sm:text-sm font-bold text-slate-800 truncate group-hover:text-brand-600 transition-colors">
                  {r.title} <span className="text-[10px] text-slate-400">{r.id}</span>
                </span>
                <span className="text-xs sm:text-sm font-black text-slate-900 tabular-nums shrink-0">{baht(r.approved)}</span>
              </div>
              <div className="mt-1.5 h-2.5 rounded-full bg-slate-100 overflow-hidden flex gap-[2px]">
                <div
                  className="h-full rounded-full group-hover:brightness-110"
                  style={{ width: ready ? `${(r.approved / max) * 100}%` : '0%', background: C_MAIN, transition: `width 1000ms ${EASE} ${i * 70}ms` }}
                />
                {r.pending > 0 && (
                  <div
                    className="h-full rounded-full"
                    style={{ width: ready ? `${(r.pending / max) * 100}%` : '0%', background: PENDING_TEXTURE, transition: `width 1000ms ${EASE} ${i * 70 + 150}ms` }}
                  />
                )}
              </div>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
