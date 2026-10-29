'use client';

import React from 'react';
import { ArrowRight, Check, ChevronRight, Copy, ExternalLink, FileStack, ShieldCheck } from 'lucide-react';
import type { AdminTab } from '@/components/AdminNavbar';
import { ADMIN_FORMS, FORM_AUDIENCES } from './adminFormsCatalog';
import { useFormActions } from './FormsHubPanel';

interface DashboardShortcutsProps {
  onNavigateTab: (tab: AdminTab) => void;
  onShowToast?: (msg: string) => void;
}

/** แดชบอร์ด: ฟอร์มลงทะเบียน และฟอร์มที่แอดมินกรอก (เมนูจัดการอยู่ที่เมนูด้านข้างแล้ว) */
export function DashboardShortcuts({
  onNavigateTab,
  onShowToast,
}: DashboardShortcutsProps) {
  const { copiedId, copyLink, runAction, companyModal } = useFormActions(onNavigateTab, onShowToast);

  const userForms = ADMIN_FORMS.filter((f) => f.audience !== 'admin' && !f.planned && f.href);
  const adminForms = ADMIN_FORMS.filter((f) => f.audience === 'admin');
  const audienceTitle = (id: string) => FORM_AUDIENCES.find((a) => a.id === id)?.shortTitle || '';

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
        {/* ฟอร์มที่ผู้ใช้กรอก */}
        <div className="xl:col-span-3 bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <FileStack className="w-5 h-5 text-brand-600" />
              ฟอร์มลงทะเบียน
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab('forms')}
              className="inline-flex items-center gap-1 text-xs font-bold text-brand-600 hover:underline cursor-pointer"
            >
              ดูฟอร์มทั้งหมด
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <ul className="divide-y divide-slate-100 border border-slate-100 rounded-xl overflow-hidden">
            {userForms.map((form) => (
              <li key={form.id} className="flex items-center gap-3 px-3.5 py-3 hover:bg-slate-50/70">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-800">{form.title}</span>
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                      {audienceTitle(form.audience)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 truncate">{form.access}</p>
                </div>
                <button
                  type="button"
                  onClick={() => copyLink(form.id, form.href!)}
                  title="คัดลอกลิงก์"
                  aria-label={`คัดลอกลิงก์ ${form.title}`}
                  className="shrink-0 w-8 h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 cursor-pointer"
                >
                  {copiedId === form.id ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                </button>
                <a
                  href={form.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="เปิดฟอร์ม"
                  aria-label={`เปิดฟอร์ม ${form.title}`}
                  className="shrink-0 w-8 h-8 inline-flex items-center justify-center rounded-lg bg-cta text-white"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>
              </li>
            ))}
          </ul>
        </div>

        {/* ฟอร์มที่แอดมินกรอก */}
        <div className="xl:col-span-2 bg-white border border-slate-200/90 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
          <h3 className="text-base sm:text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
            ทำรายการโดยแอดมิน
          </h3>
          <div className="space-y-2">
            {adminForms.map((form) => {
              const action = form.actions[0];
              if (!action) return null;
              return (
                <button
                  key={form.id}
                  type="button"
                  onClick={() => runAction(action)}
                  className="w-full flex items-center gap-3 px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-emerald-50/60 hover:border-emerald-200 text-left transition cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-slate-800">{form.title}</div>
                    <div className="text-xs text-slate-500 truncate">{form.description}</div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {companyModal}
    </div>
  );
}
