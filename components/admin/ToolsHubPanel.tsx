'use client';

import React, { useMemo, useState } from 'react';
import { ArrowLeft, LayoutGrid, Lightbulb, SearchX, X } from 'lucide-react';
import { AdminPageHeader, HeaderTabs } from './AdminPageHeader';
import { SearchInput } from './ui';
import { TOOL_GROUPS, AdminTool, ToolHint, ToolTone } from './adminToolsCatalog';

const TONE: Record<ToolTone, { icon: string; ring: string; chip: string; heading: string }> = {
  green: {
    icon: 'bg-emerald-50 text-emerald-700 border-emerald-100 group-hover:bg-emerald-600 group-hover:text-white',
    ring: 'hover:border-emerald-300 hover:shadow-emerald-500/10',
    chip: 'bg-emerald-100 text-emerald-700',
    heading: 'text-emerald-700',
  },
  amber: {
    icon: 'bg-amber-50 text-amber-700 border-amber-100 group-hover:bg-amber-500 group-hover:text-white',
    ring: 'hover:border-amber-300 hover:shadow-amber-500/10',
    chip: 'bg-amber-100 text-amber-800',
    heading: 'text-amber-700',
  },
  rose: {
    icon: 'bg-rose-50 text-rose-700 border-rose-100 group-hover:bg-rose-600 group-hover:text-white',
    ring: 'hover:border-rose-300 hover:shadow-rose-500/10',
    chip: 'bg-rose-100 text-rose-700',
    heading: 'text-rose-700',
  },
  blue: {
    icon: 'bg-blue-50 text-brand-600 border-blue-100 group-hover:bg-brand-600 group-hover:text-white',
    ring: 'hover:border-brand-600/40 hover:shadow-brand-600/10',
    chip: 'bg-blue-100 text-brand-600',
    heading: 'text-brand-600',
  },
  violet: {
    icon: 'bg-violet-50 text-violet-700 border-violet-100 group-hover:bg-violet-600 group-hover:text-white',
    ring: 'hover:border-violet-300 hover:shadow-violet-500/10',
    chip: 'bg-violet-100 text-violet-700',
    heading: 'text-violet-700',
  },
  sky: {
    icon: 'bg-sky-50 text-sky-700 border-sky-100 group-hover:bg-sky-600 group-hover:text-white',
    ring: 'hover:border-sky-300 hover:shadow-sky-500/10',
    chip: 'bg-sky-100 text-sky-700',
    heading: 'text-sky-700',
  },
  slate: {
    icon: 'bg-slate-100 text-slate-700 border-slate-200 group-hover:bg-slate-700 group-hover:text-white',
    ring: 'hover:border-slate-400 hover:shadow-slate-500/10',
    chip: 'bg-slate-200 text-slate-700',
    heading: 'text-slate-700',
  },
};

interface ToolsHubPanelProps {
  onOpenTool: (tool: AdminTool) => void;
  pendingSlipsCount?: number;
}

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, '');


/** กล่องเครื่องมือ: รวมคำสั่งเพิ่ม แก้ไข ลบ และงานอื่นๆ ของแอดมินเป็นปุ่มไอคอนในหน้าเดียว */
export function ToolsHubPanel({ onOpenTool, pendingSlipsCount = 0 }: ToolsHubPanelProps) {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<string>('all');

  const visibleGroups = useMemo(() => {
    const q = normalize(search);
    return TOOL_GROUPS.filter((g) => groupFilter === 'all' || g.id === groupFilter)
      .map((g) => ({
        ...g,
        tools: q
          ? g.tools.filter((t) => normalize(`${t.title}${t.description}${t.keywords || ''}${g.title}`).includes(q))
          : g.tools,
      }))
      .filter((g) => g.tools.length > 0);
  }, [search, groupFilter]);

  const badgeFor = (tool: AdminTool) =>
    tool.badgeKey === 'pendingSlips' && pendingSlipsCount > 0 ? pendingSlipsCount : null;

  return (
    <div className="space-y-6 animate-fade-in pb-12">
      <AdminPageHeader
        tab="tools"
        description="รวมทุกคำสั่งของระบบไว้ที่เดียว เลือกสิ่งที่ต้องการทำ ระบบจะพาไปยังหน้านั้นและเปิดคำสั่งให้ทันที"
      >
        <HeaderTabs
          value={groupFilter}
          onChange={setGroupFilter}
          gridClassName="grid-cols-2 sm:grid-cols-4"
          options={[
            { id: 'all', label: 'ทั้งหมด', icon: LayoutGrid },
            ...TOOL_GROUPS.map((g) => ({ id: g.id, label: g.title, icon: g.icon, count: g.tools.length })),
          ]}
        />
      </AdminPageHeader>

      <div className="bg-white border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-xs">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="พิมพ์สิ่งที่ต้องการทำ เช่น แก้ไขสมาชิก ลบคูปอง ส่งออก"
          className="lg:max-w-none"
        />
      </div>

      {visibleGroups.length === 0 && (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 flex flex-col items-center text-center gap-2">
          <SearchX className="w-10 h-10 text-slate-300" />
          <p className="text-sm font-bold text-slate-700">ไม่พบเครื่องมือที่ค้นหา</p>
          <p className="text-xs text-slate-500">ลองพิมพ์คำอื่น เช่น สมาชิก ประชุม ใบเสร็จ</p>
        </div>
      )}

      {visibleGroups.map((group) => {
        const tone = TONE[group.tone];
        const GroupIcon = group.icon;
        return (
          <section key={group.id} className="space-y-3">
            <div className="flex items-center gap-3 px-1">
              <span className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${tone.chip}`}>
                <GroupIcon className="w-5 h-5" />
              </span>
              <div className="min-w-0">
                <h2 className={`text-base sm:text-lg font-black ${tone.heading}`}>{group.title}</h2>
                <p className="text-xs text-slate-500 truncate">{group.description}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
              {group.tools.map((tool) => {
                const Icon = tool.icon;
                const badge = badgeFor(tool);
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => onOpenTool(tool)}
                    className={`group relative min-h-[200px] flex flex-col items-center justify-start text-center gap-2.5 px-3 py-5 rounded-2xl bg-white border border-slate-200/90 shadow-xs hover:shadow-lg hover:-translate-y-0.5 transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600/40 ${tone.ring}`}
                  >
                    {badge !== null && (
                      <span className="absolute top-2.5 right-2.5 min-w-6 h-6 px-1.5 rounded-full bg-amber-400 text-slate-950 text-[11px] font-black flex items-center justify-center tabular-nums shadow-sm">
                        {badge}
                      </span>
                    )}
                    <span className={`w-16 h-16 rounded-2xl border flex items-center justify-center transition ${tone.icon}`}>
                      <Icon className="w-8 h-8" strokeWidth={1.75} />
                    </span>
                    <span className="text-sm font-extrabold text-slate-800 leading-snug text-balance">{tool.title}</span>
                    <span className="text-[11px] sm:text-xs text-slate-500 leading-snug text-pretty line-clamp-2">
                      {tool.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** แถบคำแนะนำที่แสดงในหน้าปลายทาง เมื่อเปิดมาจากกล่องเครื่องมือ */
export function ToolHintBanner({
  title,
  hint,
  onBack,
  onClose,
}: {
  title: string;
  hint: ToolHint;
  onBack: () => void;
  onClose: () => void;
}) {
  const Icon = hint.icon;
  return (
    <div className="mb-5 flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 shadow-xs">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <span className="w-10 h-10 rounded-xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0">
          <Lightbulb className="w-5 h-5" />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-black text-amber-900">{title}</div>
          <div className="text-xs sm:text-sm text-amber-900/90 flex items-center gap-1.5 flex-wrap">
            <span>{hint.text}</span>
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-white border border-amber-300 text-amber-700">
              <Icon className="w-3.5 h-3.5" />
            </span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-amber-300 text-xs font-bold text-amber-900 hover:bg-amber-100 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          กลับกล่องเครื่องมือ
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="ปิดคำแนะนำ"
          className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-amber-800 hover:bg-amber-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
