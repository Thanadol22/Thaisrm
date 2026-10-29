'use client';

import React from 'react';
import { ChevronRight } from 'lucide-react';
import { navGroups, type AdminTab } from '@/components/AdminNavbar';
import { LiquidButton } from '@/components/ui/liquid-glass-button';

/** หาชื่อกลุ่มเมนู ชื่อเมนู และไอคอนจากเมนูด้านข้าง เพื่อให้ส่วนหัวตรงกับเมนูเสมอ */
function findNavMeta(tab: AdminTab) {
  for (const group of navGroups) {
    const item = group.items.find((i) => i.id === tab);
    if (item) return { group: group.title, title: item.labelTh, icon: item.icon };
  }
  return null;
}

export interface AdminPageHeaderProps {
  /** เมนูที่หน้านี้สังกัด ใช้ดึงชื่อกลุ่ม ชื่อหน้า และไอคอนอัตโนมัติ */
  tab: AdminTab;
  /** ใช้แทนชื่อเมนู ถ้าต้องการชื่อหน้าที่ต่างจากเมนู */
  title?: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ElementType;
  /** ปุ่มคำสั่งด้านขวา ใช้ HeaderButton */
  actions?: React.ReactNode;
  /** แถบด้านล่างของส่วนหัว เช่น ตัวเลขสรุป (HeaderStat) หรือแท็บกรอง (HeaderTabs) */
  children?: React.ReactNode;
}

/** ส่วนหัวมาตรฐานของทุกหน้าในระบบผู้ดูแล */
export function AdminPageHeader({ tab, title, description, icon, actions, children }: AdminPageHeaderProps) {
  const meta = findNavMeta(tab);
  const Icon = icon || meta?.icon;

  return (
    <header className="relative overflow-hidden rounded-3xl bg-brand-500 text-white shadow-xl shadow-brand-600/10">

      <div className="relative z-10 p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start gap-4 min-w-0">
          {Icon && (
            <div className="hidden sm:flex w-14 h-14 shrink-0 items-center justify-center rounded-2xl glass-on-color">
              <Icon className="w-7 h-7 text-white" />
            </div>
          )}
          <div className="min-w-0 space-y-1.5">
            {meta && (
              <nav aria-label="ตำแหน่งหน้า" className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-white/75 flex-wrap">
                <span>ผู้ดูแลระบบ</span>
                <ChevronRight className="w-3 h-3 text-white/50" />
                <span>{meta.group}</span>
                <ChevronRight className="w-3 h-3 text-white/50" />
                <span aria-current="page" className="text-white">
                  {meta.title}
                </span>
              </nav>
            )}
            <h1 className="text-2xl sm:text-[28px] font-black tracking-tight leading-tight text-white text-balance">
              {title || meta?.title}
            </h1>
            {description && (
              <p className="text-xs sm:text-sm text-white/90 leading-relaxed font-medium max-w-3xl text-pretty">
                {description}
              </p>
            )}
          </div>
        </div>

        {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
      </div>

      {children && (
        <div className="relative z-10 border-t border-white/20 bg-brand-600/40 px-5 sm:px-7 py-4">{children}</div>
      )}
    </header>
  );
}

type HeaderButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: React.ElementType;
  variant?: 'primary' | 'secondary';
};

/** ปุ่มบนส่วนหัว: primary = ปุ่มฟ้าชวนกด, secondary = ปุ่มแก้วโปร่งแสง */
export function HeaderButton({ icon: Icon, variant = 'secondary', className = '', children, ...rest }: HeaderButtonProps) {
  const base =
    'inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition active:scale-95 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100';
  const style =
    variant === 'primary'
      ? 'bg-cta text-white font-black '
      : 'glass-on-color hover:bg-white/20 text-white';
  return (
    <button type="button" className={`${base} ${style} ${className}`} {...rest}>
      {Icon && <Icon className={`w-4 h-4 ${variant === 'primary' ? 'text-white' : 'text-white'}`} />}
      {children}
    </button>
  );
}

/** ตัวเลขสรุปในแถบล่างของส่วนหัว */
export function HeaderStat({ label, value, hint }: { label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] sm:text-xs font-bold text-white/80 truncate">{label}</div>
      <div className="flex items-baseline gap-1.5 mt-0.5">
        <span className="text-lg sm:text-xl font-black text-white tabular-nums">{value}</span>
        {hint && <span className="text-[11px] sm:text-xs font-semibold text-white/75 truncate">{hint}</span>}
      </div>
    </div>
  );
}

/** แถวตัวเลขสรุป จัดเป็นกริดตามจำนวน */
export function HeaderStats({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-3">{children}</div>;
}

/** แท็บกรองบนส่วนหัว */
export function HeaderTabs<T extends string>({
  options,
  value,
  onChange,
  gridClassName,
}: {
  options: { id: T; label: React.ReactNode; count?: number; icon?: React.ElementType }[];
  value: T;
  onChange: (id: T) => void;
  /** จัดแท็บเป็นตารางปุ่มกว้างเท่ากัน เช่น "grid-cols-2 sm:grid-cols-4" */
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
