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
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, CheckCircle2, Info, Loader2 } from 'lucide-react';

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
