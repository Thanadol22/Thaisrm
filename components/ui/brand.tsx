'use client';

/**
 * ชุดดีไซน์กลางของระบบ TSRM — หน้าใหม่ทุกหน้าต้องประกอบจากส่วนนี้ (ดูกฎข้อ 12 ใน AGENTS.md)
 *
 * สี: ชมพู (brand-*) = สีหลักของหน้า/แถบหัว, ฟ้า (sky-*, bg-cta) = ปุ่มชวนกด,
 *     ขาว = การ์ดและไฮไลต์บนพื้นชมพู, เขียว/เหลือง/แดง = สถานะเท่านั้น
 * ลาย: พื้นออโรรา (BrandPage), ขอบแก้ว (glass-on-color / glass-on-light), ไม่ใช้ backdrop-blur กับพื้นผิว
 * ห้ามไล่สีชมพู→ฟ้า: ใช้สองสีแยกกันเป็นสีทึบ
 */

import * as React from 'react';
import { createPortal } from 'react-dom';
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Info, Loader2, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { BackgroundGradientGlow } from '@/components/ui/background-gradient-glow';
import { LiquidButton } from '@/components/ui/liquid-glass-button';

/* ─── พื้นหน้า ───────────────────────────────────────────────────── */

/** พื้นหลังออโรราเต็มจอของทุกหน้า */
export const BrandPage = BackgroundGradientGlow;

/* ─── ปุ่ม ───────────────────────────────────────────────────────── */

export const brandButtonVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-xl font-bold transition active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        /** ปุ่มชวนกดหลัก (บันทึก ยืนยัน ส่ง ลงทะเบียน) — ฟ้าจากโลโก้ หน้าละ 1 ปุ่มเด่น */
        cta: 'bg-cta text-white',
        /** ปุ่มหลักสีชมพู ใช้เมื่อมีปุ่มชวนกดอยู่แล้วหรือเป็นการเลือก */
        primary: 'bg-brand-600 hover:bg-brand-700 text-white shadow-sm',
        /** ปุ่มรองบนพื้นขาว */
        secondary: 'bg-white hover:bg-brand-50 text-brand-700 border border-brand-200',
        /** ปุ่มบนพื้นชมพู/พื้นสี (แถบหัว) */
        glass: 'glass-on-color hover:bg-white/20 text-white',
        /** ลบ/ยกเลิกถาวร */
        danger: 'bg-white hover:bg-rose-50 text-rose-600 border border-rose-200',
        /** อนุมัติ/ผ่าน */
        success: 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-sm',
        ghost: 'text-slate-600 hover:bg-slate-100',
      },
      size: {
        sm: 'min-h-9 px-3.5 text-xs sm:text-sm',
        md: 'min-h-[42px] px-4 text-sm',
        lg: 'min-h-[46px] px-5 text-sm sm:text-base',
        xl: 'min-h-[52px] px-6 text-base sm:text-lg font-black',
      },
      block: { true: 'w-full', false: '' },
    },
    defaultVariants: { variant: 'cta', size: 'lg', block: false },
  }
);

export type BrandButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof brandButtonVariants> & {
    icon?: React.ElementType;
    loading?: boolean;
  };

export const BrandButton = React.forwardRef<HTMLButtonElement, BrandButtonProps>(
  ({ className, variant, size, block, icon: Icon, loading = false, disabled, children, type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cn(brandButtonVariants({ variant, size, block }), className)}
      {...props}
    >
      {loading ? <Loader2 className="animate-spin" /> : Icon ? <Icon /> : null}
      {children}
    </button>
  )
);
BrandButton.displayName = 'BrandButton';

/* ─── ช่องกรอก ──────────────────────────────────────────────────── */

export const brandInputClass =
  'w-full text-sm sm:text-base py-2.5 px-3.5 rounded-xl border border-slate-300 bg-white outline-none transition focus:border-brand-600 focus:ring-2 focus:ring-brand-100 font-medium text-slate-900 placeholder:text-slate-400 disabled:bg-slate-100';

/* ─── แถบหัวหน้า ────────────────────────────────────────────────── */

export interface BrandHeaderProps {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ElementType;
  /** บรรทัดเล็กเหนือหัวข้อ เช่น เส้นทางหน้า */
  eyebrow?: React.ReactNode;
  /** ปุ่มด้านขวา (BrandButton variant="glass" หรือ "cta") */
  actions?: React.ReactNode;
  /** แถบล่าง เช่น BrandTabs หรือตัวเลขสรุป */
  children?: React.ReactNode;
  className?: string;
}

/** แถบหัวชมพูมาตรฐานของทุกหน้า: กล่องไอคอนแก้ว หัวข้อขาว และแถบล่างสำหรับแท็บ */
export function BrandHeader({ title, description, icon: Icon, eyebrow, actions, children, className }: BrandHeaderProps) {
  return (
    <header className={cn('relative overflow-hidden rounded-3xl bg-brand-500 text-white shadow-xl shadow-brand-600/10', className)}>
      <div className="relative z-10 p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start gap-4 min-w-0">
          {Icon && (
            <div className="hidden sm:flex w-14 h-14 shrink-0 items-center justify-center rounded-2xl glass-on-color">
              <Icon className="w-7 h-7 text-white" />
            </div>
          )}
          <div className="min-w-0 space-y-1.5">
            {eyebrow && <div className="text-[11px] sm:text-xs font-bold text-white/75">{eyebrow}</div>}
            <h1 className="text-2xl sm:text-[28px] font-black leading-tight text-white text-balance">{title}</h1>
            {description && (
              <p className="text-xs sm:text-sm text-white/90 leading-relaxed font-medium max-w-3xl text-pretty">{description}</p>
            )}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
      </div>
      {children && <div className="relative z-10 border-t border-white/20 bg-brand-600/40 px-5 sm:px-7 py-4">{children}</div>}
    </header>
  );
}

/* ─── แท็บบนพื้นชมพู ─────────────────────────────────────────────── */

export interface BrandTabOption<T extends string> {
  id: T;
  label: React.ReactNode;
  count?: number;
  icon?: React.ElementType;
}

/** แท็บปุ่มแก้วสำหรับวางในแถบหัวชมพู: แท็บที่เลือกเป็นพื้นขาว ตัวชมพู */
export function BrandTabs<T extends string>({
  options,
  value,
  onChange,
  gridClassName,
}: {
  options: BrandTabOption<T>[];
  value: T;
  onChange: (id: T) => void;
  /** จัดเป็นตารางปุ่มกว้างเท่ากัน เช่น "grid-cols-2 sm:grid-cols-4" */
  gridClassName?: string;
}) {
  return (
    <div className={gridClassName ? `grid gap-2 ${gridClassName}` : 'flex flex-wrap gap-2'}>
      {options.map((opt) => {
        const active = opt.id === value;
        const Icon = opt.icon;
        return (
          <LiquidButton
            key={opt.id}
            type="button"
            surface="color"
            onClick={() => onChange(opt.id)}
            className={`h-auto min-h-10 gap-1.5 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold hover:scale-[1.03] ${gridClassName ? 'w-full min-w-0' : ''} ${
              active ? 'bg-white text-brand-600 shadow-md' : 'text-white'
            }`}
          >
            {Icon && <Icon className={`w-4 h-4 ${active ? 'text-brand-600' : 'text-white'}`} />}
            <span>{opt.label}</span>
            {typeof opt.count === 'number' && (
              <span
                className={`ml-0.5 min-w-5 px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums ${
                  active ? 'bg-brand-600 text-white' : 'bg-white/15 text-white'
                }`}
              >
                {opt.count}
              </span>
            )}
          </LiquidButton>
        );
      })}
    </div>
  );
}

/* ─── การ์ด ──────────────────────────────────────────────────────── */

/** การ์ดขาวมาตรฐาน มีหัวการ์ด (ไอคอนชมพู + หัวข้อ + ปุ่ม) ได้ */
export function BrandCard({
  title,
  icon: Icon,
  actions,
  children,
  className = '',
  bodyClassName = 'p-4 sm:p-5',
}: {
  title?: React.ReactNode;
  icon?: React.ElementType;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn('bg-white rounded-2xl border border-slate-200 shadow-sm', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-slate-100">
          {title && (
            <h2 className="flex items-center gap-2 text-base sm:text-lg font-extrabold text-slate-900 leading-tight">
              {Icon && <Icon className="w-5 h-5 text-brand-600 shrink-0" />}
              <span>{title}</span>
            </h2>
          )}
          {actions}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

/* ─── ป้ายสถานะ ───────────────────────────────────────────────────── */

/**
 * ป้ายสั้นบนการ์ด/รายการ
 * brand = ชมพู (ประเภทหลัก), sky = ฟ้า (ประเภทรอง/คู่ตรงข้าม), neutral = เทา (ข้อมูลประกอบ เช่น ช่องทาง)
 * success / warning / danger = สถานะเท่านั้น (สำเร็จ / รอตรวจ / ผิดพลาด)
 */
export const brandBadgeVariants = cva(
  'inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-bold whitespace-nowrap [&_svg]:size-3 [&_svg]:shrink-0',
  {
    variants: {
      tone: {
        brand: 'bg-brand-50 text-brand-700 border-brand-200',
        sky: 'bg-sky-50 text-sky-700 border-sky-200',
        neutral: 'bg-slate-50 text-slate-600 border-slate-200',
        success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        warning: 'bg-amber-50 text-amber-800 border-amber-200',
        danger: 'bg-rose-50 text-rose-700 border-rose-200',
      },
    },
    defaultVariants: { tone: 'neutral' },
  }
);

export function BrandBadge({
  tone,
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof brandBadgeVariants>) {
  return <span className={cn(brandBadgeVariants({ tone }), className)} {...props} />;
}

/* ─── แจ้งเตือนในหน้า ─────────────────────────────────────────────── */

export function BrandAlert({ type, children }: { type: 'error' | 'success' | 'info'; children: React.ReactNode }) {
  const tone =
    type === 'error'
      ? 'bg-rose-50 border-rose-200 text-rose-800'
      : type === 'success'
        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
        : 'bg-sky-50 border-sky-200 text-sky-900';
  const Icon = type === 'success' ? CheckCircle2 : type === 'info' ? Info : AlertCircle;
  return (
    <div className={`flex items-start gap-2 p-3 rounded-xl border text-sm ${tone}`} role={type === 'error' ? 'alert' : 'status'}>
      <Icon className="w-4 h-4 shrink-0 mt-0.5" />
      <div className="min-w-0 leading-relaxed">{children}</div>
    </div>
  );
}

/* ─── สวิตช์เปิด/ปิด ─────────────────────────────────────────────── */

/** สวิตช์เปิด/ปิดบนพื้นขาว (เปิด = ชมพู); locked = เปิดค้างไว้ เปลี่ยนไม่ได้ เช่น คุกกี้ที่จำเป็น */
export function BrandSwitch({
  checked,
  onChange,
  locked = false,
  label,
}: {
  checked: boolean;
  onChange?: (checked: boolean) => void;
  locked?: boolean;
  /** ชื่อสำหรับโปรแกรมอ่านหน้าจอ */
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={locked}
      onClick={() => onChange?.(!checked)}
      className={cn(
        'relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition cursor-pointer disabled:cursor-not-allowed',
        checked ? 'bg-brand-600' : 'bg-slate-300',
        locked && 'opacity-60'
      )}
    >
      <span
        className={cn('inline-block h-5 w-5 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-6' : 'translate-x-1')}
      />
    </button>
  );
}

/* ─── รายการยาว: ตัวกรอง การเรียง และการแบ่งหน้า ─────────────────────── */

/**
 * แบ่งหน้ารายการฝั่งหน้าเว็บ: resetKey เปลี่ยน (เช่น ตัวกรองหรือการเรียงเปลี่ยน) จะกลับไปหน้า 1
 * anchorRef ใส่ไว้ที่ต้นรายการ เปลี่ยนหน้าแล้วเลื่อนกลับมาต้นรายการ (มือถือไม่ต้องเลื่อนขึ้นเอง)
 */
export function usePagedList<T>(items: T[], { pageSize: initialPageSize = 10, resetKey = '' }: { pageSize?: number; resetKey?: string } = {}) {
  const [page, setPageState] = React.useState(1);
  const [pageSize, setPageSizeState] = React.useState(initialPageSize);
  const [lastResetKey, setLastResetKey] = React.useState(resetKey);
  // เก็บ element ต้นรายการด้วย callback ref จึงใส่ได้ทั้ง div, ol และ ul
  const [anchorEl, anchorRef] = React.useState<HTMLElement | null>(null);

  if (lastResetKey !== resetKey) {
    setLastResetKey(resetKey);
    setPageState(1);
  }

  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, totalPages);
  const offset = (current - 1) * pageSize;

  const scrollToList = () =>
    requestAnimationFrame(() => {
      if (anchorEl && anchorEl.getBoundingClientRect().top < 80) anchorEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

  return {
    page: current,
    pageSize,
    total: items.length,
    offset,
    pageItems: items.slice(offset, offset + pageSize),
    anchorRef,
    setPage: (next: number) => {
      setPageState(next);
      scrollToList();
    },
    setPageSize: (next: number) => {
      setPageSizeState(next);
      setPageState(1);
      scrollToList();
    },
  };
}

/** ช่องเลือกพร้อมหัวข้อเหนือช่อง (ผู้ใช้สูงอายุอ่านหัวข้อได้โดยไม่ต้องเดาจากไอคอน) */
export function BrandFilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0 space-y-1">
      <span className="block text-xs sm:text-sm font-bold text-slate-600">{label}</span>
      {children}
    </label>
  );
}

export function BrandSelect({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={cn(brandInputClass, 'cursor-pointer pr-8', className)} />;
}

export function BrandSearchInput({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <span className="relative block">
      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input type="search" {...props} className={cn(brandInputClass, 'pl-9', className)} />
    </span>
  );
}

/**
 * แถบตัวกรองเหนือรายการ: ช่อง pinned (เช่น ค้นหา) แสดงเสมอ ตัวกรองและการเรียงอยู่ในตาราง
 * มือถือพับตัวกรองไว้หลังปุ่มที่มีข้อความ (ไม่ให้แถบสูงจนดันรายการลงไป) จอใหญ่แสดงตลอด
 */
export function BrandFilterBar({
  pinned,
  children,
  resultText,
  onReset,
  activeCount = 0,
  className,
}: {
  /** ช่องที่แสดงเสมอแม้บนมือถือ เช่น ช่องค้นหา หรือการเลือกการประชุมที่จำเป็นต้องเลือก */
  pinned?: React.ReactNode;
  /** ช่องตัวกรองและการเรียง (BrandFilterField + BrandSelect) */
  children?: React.ReactNode;
  /** เช่น "พบ 12 รายการ" */
  resultText?: React.ReactNode;
  /** ส่งมาเมื่อมีตัวกรองที่ไม่ใช่ค่าเริ่มต้น */
  onReset?: () => void;
  /** จำนวนตัวกรองที่เลือกอยู่ (ไม่นับช่องค้นหา) แสดงบนปุ่มพับของมือถือ */
  activeCount?: number;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className={cn('rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4 space-y-3', className)}>
      {pinned}
      {children && (
        <>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="sm:hidden w-full flex items-center gap-2 min-h-[44px] px-3.5 rounded-xl border border-brand-200 bg-white text-sm font-bold text-brand-700 cursor-pointer"
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" />
            <span className="flex-1 text-left">{open ? 'ซ่อนตัวกรอง' : 'ตัวกรองและการเรียง'}</span>
            {activeCount > 0 && (
              <span className="px-2 py-0.5 rounded-md bg-brand-600 text-white text-xs font-black whitespace-nowrap">เลือกอยู่ {activeCount}</span>
            )}
            <ChevronDown className={cn('w-4 h-4 shrink-0 transition-transform', open && 'rotate-180')} />
          </button>
          <div className={cn(open ? 'grid' : 'hidden', 'sm:grid grid-cols-1 sm:grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-3')}>{children}</div>
        </>
      )}
      {(resultText || onReset) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {resultText && <span className="text-sm font-semibold text-slate-700">{resultText}</span>}
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg text-sm font-bold text-brand-700 hover:bg-brand-50 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              ล้างตัวกรอง
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * ตัวแบ่งหน้า: ปุ่มก่อนหน้า/ถัดไปมีข้อความเสมอ มือถือเลือกเลขหน้าจากช่องกลาง จอใหญ่มีปุ่มเลขหน้า
 * ซ่อนตัวเองเมื่อรายการไม่เกินตัวเลือกจำนวนต่อหน้าที่เล็กที่สุด
 */
export function BrandPagination({
  page,
  pageSize,
  total,
  setPage,
  setPageSize,
  pageSizeOptions = [5, 10, 20, 50],
  itemLabel = 'รายการ',
  className,
}: {
  page: number;
  pageSize: number;
  total: number;
  setPage: (page: number) => void;
  setPageSize?: (size: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  className?: string;
}) {
  if (total <= Math.min(pageSize, ...pageSizeOptions)) return null;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  const pages = Array.from({ length: totalPages }, (_, i) => i + 1).filter((p) => p === 1 || p === totalPages || Math.abs(p - page) <= 1);
  const navButton = cn(brandButtonVariants({ variant: 'secondary', size: 'md' }), 'px-3 whitespace-nowrap');

  return (
    // จอเล็ก: แถวบน = จำนวนที่แสดง (ซ้าย) + หน้าละ (ขวา), แถวล่าง = ปุ่มเปลี่ยนหน้า
    // จอใหญ่: แถวเดียว จำนวนที่แสดงชิดซ้าย ปุ่มเปลี่ยนหน้าอยู่กลาง หน้าละชิดขวา
    <nav
      aria-label="เปลี่ยนหน้ารายการ"
      className={cn('rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-3', className)}
    >
      <span className="row-start-1 col-start-1 text-sm text-slate-600">
        แสดง <strong className="text-slate-900">{start.toLocaleString('th-TH')}</strong>–
        <strong className="text-slate-900">{end.toLocaleString('th-TH')}</strong> จาก{' '}
        <strong className="text-slate-900">{total.toLocaleString('th-TH')}</strong> {itemLabel}
      </span>
      {setPageSize && (
        <label className="row-start-1 col-start-2 lg:col-start-3 justify-self-end inline-flex items-center gap-2">
          <span className="text-sm font-semibold text-slate-600 whitespace-nowrap">หน้าละ</span>
          <select
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-800 cursor-pointer outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-100"
          >
            {pageSizeOptions.map((n) => (
              <option key={n} value={n}>
                {n} {itemLabel}
              </option>
            ))}
          </select>
        </label>
      )}
      {/* จอแคบ: ช่องเลือกหน้าอยู่บน ปุ่มก่อนหน้า/ถัดไปอยู่ล่างคนละครึ่ง / จอกว้างขึ้นเรียงแถวเดียว */}
      {totalPages > 1 && (
        <div className="row-start-2 col-span-2 lg:row-start-1 lg:col-start-2 lg:col-span-1 grid grid-cols-2 min-[400px]:grid-cols-[1fr_auto_1fr] sm:flex sm:items-center sm:justify-center gap-2">
          <button type="button" onClick={() => setPage(page - 1)} disabled={page <= 1} className={navButton}>
            <ChevronLeft />
            ก่อนหน้า
          </button>
          {/* มือถือ: เลือกเลขหน้าจากช่องกลาง */}
          <label className="sm:hidden col-span-2 min-[400px]:col-span-1 order-first min-[400px]:order-none flex items-center">
            <span className="sr-only">เลือกหน้า</span>
            <select
              value={page}
              onChange={(e) => setPage(Number(e.target.value))}
              className="w-full min-h-[42px] rounded-xl border border-brand-200 bg-brand-50 px-2 text-sm font-bold text-brand-700 cursor-pointer outline-none focus:ring-2 focus:ring-brand-100"
            >
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                <option key={p} value={p}>
                  หน้า {p}/{totalPages}
                </option>
              ))}
            </select>
          </label>
          {/* จอใหญ่: ปุ่มเลขหน้า */}
          <div className="hidden sm:flex items-center gap-1.5">
            {pages.map((p, i) => (
              <React.Fragment key={p}>
                {i > 0 && p - pages[i - 1] > 1 && <span className="px-1 text-slate-400">…</span>}
                <button
                  type="button"
                  onClick={() => setPage(p)}
                  aria-current={p === page ? 'page' : undefined}
                  className={cn(
                    'min-w-[42px] min-h-[42px] px-2 rounded-xl text-sm font-bold transition cursor-pointer',
                    p === page ? 'bg-brand-600 text-white shadow-sm' : 'border border-slate-200 bg-white text-slate-700 hover:bg-brand-50'
                  )}
                >
                  {p}
                </button>
              </React.Fragment>
            ))}
          </div>
          <button type="button" onClick={() => setPage(page + 1)} disabled={page >= totalPages} className={navButton}>
            ถัดไป
            <ChevronRight />
          </button>
        </div>
      )}
    </nav>
  );
}

/* ─── หน้าต่าง (Modal) ─────────────────────────────────────────────── */

/**
 * หน้าต่างมาตรฐาน mount ที่ document.body ผ่าน createPortal พร้อม SSR mounted guard และ backdrop ตามกฎข้อ 9
 * - default: หัวชมพู (ไอคอน + หัวข้อ + บรรทัดรอง) เนื้อหาเลื่อนได้ และแถบปุ่มด้านล่าง
 * - plain: การ์ดขาวขนาดเล็ก มีแค่ปุ่มปิดมุมขวา เนื้อหาจัดเอง (เช่น หน้าต่างเข้าสู่ระบบ) title ใช้เป็นชื่อสำหรับโปรแกรมอ่านหน้าจอ
 * ปิดได้ด้วยปุ่มปิด กด Esc หรือคลิกพื้นหลัง ระหว่างเปิดหน้าด้านหลังเลื่อนไม่ได้
 */
export function BrandModal({
  isOpen,
  title,
  subtitle,
  icon: Icon,
  onClose,
  footer,
  children,
  className,
  variant = 'default',
}: {
  isOpen: boolean;
  variant?: 'default' | 'plain';
  title: string;
  subtitle?: React.ReactNode;
  icon?: React.ElementType;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => {
    setMounted(true);
  }, []);
  React.useEffect(() => {
    if (!isOpen) return;
    // Esc ที่ช่องกรอกใช้ไปแล้ว (ปิดตัวเลือกวันที่/รายการ) หรือระหว่างพิมพ์ภาษา ไม่ปิดหน้าต่าง
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing) onClose();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  if (!isOpen || !mounted) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      {variant === 'plain' ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className={cn(
            'relative w-full max-w-md max-h-[92dvh] overflow-y-auto bg-white rounded-3xl border border-slate-200 shadow-2xl p-6 sm:p-8',
            className,
          )}
        >
          <BrandButton
            variant="ghost"
            size="md"
            icon={X}
            onClick={onClose}
            aria-label="ปิด"
            className="absolute top-3 right-3 w-11 min-h-11 px-0"
          />
          {children}
        </div>
      ) : (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className={cn('w-full max-w-2xl max-h-[92dvh] flex flex-col bg-white rounded-3xl shadow-2xl overflow-hidden', className)}
        >
          <header className="flex items-center justify-between gap-3 px-5 sm:px-6 py-4 bg-brand-500 text-white">
            <div className="min-w-0">
              <h2 className="flex items-center gap-2.5 text-lg font-black leading-tight">
                {Icon && <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />}
                <span className="text-balance">{title}</span>
              </h2>
              {subtitle && <p className="mt-0.5 text-xs font-semibold text-white/85 truncate">{subtitle}</p>}
            </div>
            <BrandButton variant="glass" size="md" icon={X} onClick={onClose} aria-label="ปิด" className="w-11 px-0 shrink-0" />
          </header>
          <div className="flex-1 overflow-y-auto p-5 sm:p-6">{children}</div>
          {footer && (
            <footer className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 px-5 sm:px-6 py-4 border-t border-slate-100 bg-slate-50">
              {footer}
            </footer>
          )}
        </div>
      )}
    </div>,
    document.body,
  );
}
