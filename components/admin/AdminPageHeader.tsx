'use client';

import React, { useContext } from 'react';
import { ChevronRight } from 'lucide-react';
import { AdminTabNavContext, navGroups, type AdminTab } from '@/components/AdminNavbar';
import { BrandButton, BrandHeader, BrandTabs, type BrandTabOption } from '@/components/ui/brand';
import { cn } from '@/lib/utils';

/** หาชื่อกลุ่มเมนู ชื่อเมนู และไอคอนจากเมนูด้านข้าง เพื่อให้ส่วนหัวตรงกับเมนูเสมอ */
function findNavMeta(tab: AdminTab) {
  for (const group of navGroups) {
    const item = group.items.find((i) => i.id === tab || i.subTabs?.some((t) => t.id === tab));
    if (item) {
      const sub = item.subTabs?.find((t) => t.id === tab);
      return { group: group.title, title: sub?.labelTh || item.labelTh, section: item.labelTh, icon: sub?.icon || item.icon, subTabs: item.subTabs };
    }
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
  /**
   * มุมมองย่อยภายในหน้านี้ แสดงต่อท้ายแท็บของหน้านี้ในแถวเดียวกับแท็บเมนู
   * value = มุมมองที่เปิดอยู่ (null = มุมมองหลักของหน้า) · กดแท็บของหน้านี้เองเรียก onChange(null)
   */
  viewTabs?: { options: BrandTabOption<string>[]; value: string | null; onChange: (id: string | null) => void };
}

/** ส่วนหัวมาตรฐานของทุกหน้าในระบบผู้ดูแล (BrandHeader + เส้นทางหน้าจากเมนู) */
export function AdminPageHeader({ tab, title, description, icon, actions, children, viewTabs }: AdminPageHeaderProps) {
  const meta = findNavMeta(tab);
  const navigate = useContext(AdminTabNavContext);
  // เมนูที่รวมหลายหน้า: แท็บสลับหน้าอยู่บนสุดของแถบล่าง (มุมมองย่อยของหน้านี้ต่อท้ายแท็บของหน้านี้)
  const navOptions: BrandTabOption<string>[] = (meta?.subTabs || []).map((t) => ({ id: t.id, label: t.labelTh, icon: t.icon }));
  const viewIds = new Set((viewTabs?.options || []).map((o) => o.id));
  const at = navOptions.findIndex((o) => o.id === tab);
  const tabOptions = viewTabs
    ? [...navOptions.slice(0, at + 1), ...viewTabs.options, ...navOptions.slice(at + 1)]
    : navOptions;
  const subTabs =
    tabOptions.length > 0 && (navigate || viewTabs) ? (
      <BrandTabs
        options={tabOptions}
        value={viewTabs?.value ?? tab}
        onChange={(id) => {
          if (viewIds.has(id)) return viewTabs?.onChange(id);
          if (id === tab) return viewTabs?.onChange(null);
          navigate?.(id as AdminTab);
        }}
      />
    ) : null;

  return (
    <BrandHeader
      title={title || meta?.title}
      description={description}
      icon={icon || meta?.icon}
      actions={actions}
      eyebrow={
        meta && (
          <nav aria-label="ตำแหน่งหน้า" className="flex items-center gap-1.5 flex-wrap">
            <span>ผู้ดูแลระบบ</span>
            <ChevronRight className="w-3 h-3 text-white/50" />
            <span>{meta.group}</span>
            <ChevronRight className="w-3 h-3 text-white/50" />
            {/* เมนูที่รวมหลายหน้า: หน้าย่อยดูจากแท็บด้านล่าง ไม่ต้องซ้ำในเส้นทาง */}
            <span aria-current="page" className="text-white">
              {meta.subTabs ? meta.section : meta.title}
            </span>
          </nav>
        )
      }
    >
      {subTabs && children ? (
        <div className="space-y-4">
          {subTabs}
          {children}
        </div>
      ) : (
        subTabs || children
      )}
    </BrandHeader>
  );
}

type HeaderButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: React.ElementType;
  variant?: 'primary' | 'secondary';
};

/** ปุ่มบนส่วนหัว: primary = ปุ่มฟ้าชวนกด, secondary = ปุ่มแก้วโปร่งแสง */
export function HeaderButton({ icon, variant = 'secondary', className = '', children, ...rest }: HeaderButtonProps) {
  return (
    <BrandButton
      variant={variant === 'primary' ? 'cta' : 'glass'}
      size="md"
      icon={icon}
      className={cn('text-xs sm:text-sm', variant === 'primary' && 'font-black', className)}
      {...rest}
    >
      {children}
    </BrandButton>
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
export const HeaderTabs = BrandTabs;
