'use client';

import React, { useEffect, useState } from 'react';
import { Award, Copy, Crown, Layers, Medal, Save } from 'lucide-react';
import { Btn, Field, Panel, inputCls } from '@/components/admin/ui';
import { DEFAULT_TIER_QUOTAS, SPONSOR_TIERS, type SponsorTier, type TierQuotas } from '@/lib/sponsorTier';

export type TierSettingsDto = {
  meetingId: string;
  quotas: TierQuotas;
  source: 'saved' | 'inherited' | 'default';
  inheritedFrom: { id: string; name: string } | null;
  previousMeeting: { id: string; name: string } | null;
};

/** โหลดการตั้งค่าระดับของงานประชุม (ใช้ทั้งการ์ดตั้งค่าและฟอร์มบริษัท) */
export async function fetchTierSettings(meetingId: string): Promise<TierSettingsDto | null> {
  if (!meetingId) return null;
  try {
    const res = await fetch(`/api/admin/sponsors/tiers?meetingId=${encodeURIComponent(meetingId)}`, { cache: 'no-store' });
    const data = await res.json();
    return res.ok && data.success ? data.settings : null;
  } catch {
    return null;
  }
}

const TIER_ICON: Record<SponsorTier, React.ElementType> = { Platinum: Crown, Gold: Award, Silver: Medal };

/**
 * ระดับสปอนเซอร์ของงานประชุม: โควต้าเริ่มต้นของแต่ละระดับ (งานที่ยังไม่ตั้งใช้ของรอบก่อน)
 * และปุ่มคัดลอกระดับของทุกบริษัทจากรอบก่อนมาใส่งานนี้
 */
export function SponsorTierSettings({
  meetingId,
  meetingName,
  onSaved,
  onCopied,
  notify,
}: {
  meetingId: string;
  meetingName: string;
  onSaved: (quotas: TierQuotas) => void;
  onCopied: () => void;
  notify: (msg: string, type?: 'success' | 'error') => void;
}) {
  const [settings, setSettings] = useState<TierSettingsDto | null>(null);
  const [draft, setDraft] = useState<Record<SponsorTier, string>>({ Platinum: '', Gold: '', Silver: '' });
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);

  const apply = (s: TierSettingsDto) => {
    setSettings(s);
    setDraft({ Platinum: String(s.quotas.Platinum), Gold: String(s.quotas.Gold), Silver: String(s.quotas.Silver) });
    onSaved(s.quotas);
  };

  useEffect(() => {
    let alive = true;
    fetchTierSettings(meetingId).then((s) => {
      if (alive && s) apply(s);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  const quotas = settings?.quotas ?? DEFAULT_TIER_QUOTAS;
  const dirty = SPONSOR_TIERS.some((t) => draft[t] !== String(quotas[t]));
  const invalid = SPONSOR_TIERS.some((t) => draft[t] === '' || !(Number(draft[t]) >= 0));

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/sponsors/tiers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, quotas: Object.fromEntries(SPONSOR_TIERS.map((t) => [t, Number(draft[t])])) }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error);
      apply(data.settings);
      notify('บันทึกโควต้าเริ่มต้นของแต่ละระดับแล้ว');
    } catch (err) {
      notify(err instanceof Error && err.message ? err.message : 'บันทึกการตั้งค่าระดับไม่สำเร็จ', 'error');
    } finally {
      setSaving(false);
    }
  };

  const copyFromPrevious = async () => {
    const from = settings?.previousMeeting;
    if (!from) return;
    if (!window.confirm(`คัดลอกระดับของทุกบริษัทจาก ${from.name} มาใส่ ${meetingName}?\nบริษัทที่กำหนดระดับในงานนี้แล้วจะไม่ถูกเปลี่ยน`)) return;
    setCopying(true);
    try {
      const res = await fetch('/api/admin/sponsors/tiers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error);
      notify(
        data.copied > 0
          ? `คัดลอกระดับ ${data.copied} บริษัทจาก ${from.name} แล้ว${data.skipped ? ` (ข้าม ${data.skipped} บริษัทที่กำหนดไว้แล้ว)` : ''}`
          : 'ทุกบริษัทกำหนดระดับในงานนี้แล้ว ไม่มีรายการให้คัดลอก'
      );
      onCopied();
    } catch (err) {
      notify(err instanceof Error && err.message ? err.message : 'คัดลอกระดับบริษัทไม่สำเร็จ', 'error');
    } finally {
      setCopying(false);
    }
  };

  const sourceNote =
    settings?.source === 'saved'
      ? 'ตั้งค่าไว้สำหรับงานนี้แล้ว'
      : settings?.source === 'inherited'
      ? `ใช้ค่าของ ${settings.inheritedFrom?.name} กดบันทึกเพื่อใช้กับงานนี้`
      : 'ใช้ค่าเริ่มต้นของระบบ กดบันทึกเพื่อใช้กับงานนี้';

  return (
    <Panel
      icon={Layers}
      title={`ระดับสปอนเซอร์ของ ${meetingName}`}
      description={`โควต้าเริ่มต้นเมื่อเลือกระดับให้บริษัท แก้โควต้ารายบริษัทได้จากปุ่มแก้ไข · ${sourceNote}`}
      actions={
        settings?.previousMeeting && (
          <Btn size="sm" icon={Copy} loading={copying} onClick={copyFromPrevious} title={`คัดลอกระดับของทุกบริษัทจาก ${settings.previousMeeting.name}`}>
            คัดลอกระดับบริษัทจากรอบก่อน
          </Btn>
        )
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="grid grid-cols-3 gap-3 flex-1">
          {SPONSOR_TIERS.map((t) => {
            const Icon = TIER_ICON[t];
            return (
              <Field
                key={t}
                label={
                  <span className="inline-flex items-center gap-1.5">
                    <Icon className="w-3.5 h-3.5 text-brand-500" />
                    {t}
                  </span>
                }
              >
                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    inputMode="numeric"
                    value={draft[t]}
                    onChange={(e) => setDraft((d) => ({ ...d, [t]: e.target.value }))}
                    className={`${inputCls} pr-14`}
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none">ที่นั่ง</span>
                </div>
              </Field>
            );
          })}
        </div>
        <Btn variant="primary" icon={Save} loading={saving} disabled={invalid || (!dirty && settings?.source === 'saved')} onClick={save}>
          บันทึก
        </Btn>
      </div>
    </Panel>
  );
}
