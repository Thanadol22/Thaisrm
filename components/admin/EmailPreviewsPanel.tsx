'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Eye, LayoutTemplate, Loader2 } from 'lucide-react';
import { Panel } from '@/components/admin/ui';
import { BrandAlert } from '@/components/ui/brand';
import { EmailPreviewModal } from '@/components/EmailPreviewModal';

interface PreviewEntry {
  id: string;
  group: string;
  label: string;
  when: string;
}

/** ตัวอย่างอีเมลทุกฉบับของระบบ (ข้อมูลสมมติ) รายการมาจาก lib/services/emailPreviewCatalog.ts */
export function EmailPreviewsPanel({ notify }: { notify: (message: string) => void }) {
  const [entries, setEntries] = useState<PreviewEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);

  useEffect(() => {
    fetch('/api/email/previews')
      .then((res) => res.json())
      .then((json) => {
        if (json.success) setEntries(json.data);
        else setError(json.error || 'โหลดรายการอีเมลไม่สำเร็จ');
      })
      .catch(() => setError('โหลดรายการอีเมลไม่สำเร็จ'))
      .finally(() => setLoading(false));
  }, []);

  const groups = useMemo(() => {
    const map = new Map<string, PreviewEntry[]>();
    for (const e of entries) map.set(e.group, [...(map.get(e.group) || []), e]);
    return [...map.entries()];
  }, [entries]);

  const open = async (id: string) => {
    setOpeningId(id);
    try {
      const res = await fetch(`/api/email/previews?id=${encodeURIComponent(id)}`);
      const json = await res.json();
      if (json.success) setPreview({ subject: json.data.subject, html: json.data.html });
      else notify(json.error || 'สร้างตัวอย่างอีเมลไม่สำเร็จ');
    } catch {
      notify('สร้างตัวอย่างอีเมลไม่สำเร็จ');
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <Panel
      title="ตัวอย่างอีเมลทุกฉบับ"
      description="ดูหน้าตาอีเมลที่ระบบส่งจริง ใช้ข้อมูลสมมติ ส่วนหัวและท้ายอีเมลใช้ค่าจากหน้าตั้งค่า"
      icon={LayoutTemplate}
    >
      {loading ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>กำลังโหลดรายการอีเมล</span>
        </div>
      ) : error ? (
        <BrandAlert type="error">{error}</BrandAlert>
      ) : (
        <div className="space-y-6">
          {groups.map(([group, list]) => (
            <div key={group}>
              <h3 className="text-sm font-extrabold text-brand-700 mb-2">
                {group}
                <span className="ml-1.5 text-slate-400 font-bold">({list.length})</span>
              </h3>
              <div className="grid gap-2 sm:grid-cols-2">
                {list.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => open(e.id)}
                    disabled={openingId !== null}
                    className="flex items-start justify-between gap-3 text-left p-3 rounded-xl border border-slate-200 bg-white hover:border-brand-300 hover:bg-brand-50/50 transition cursor-pointer disabled:opacity-60"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 leading-snug text-balance">{e.label}</div>
                      <div className="text-xs text-slate-500 mt-0.5 leading-relaxed text-pretty">{e.when}</div>
                    </div>
                    <span className="flex items-center gap-1 text-xs font-bold text-brand-600 shrink-0 pt-0.5">
                      {openingId === e.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
                      ดูตัวอย่าง
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <EmailPreviewModal
        isOpen={preview !== null}
        onClose={() => setPreview(null)}
        subject={preview?.subject || ''}
        htmlContent={preview?.html || ''}
      />
    </Panel>
  );
}
