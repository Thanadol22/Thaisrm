'use client';

import React from 'react';
import type { PriceTier } from '@/lib/registrationRules';

/**
 * ตารางราคามาตรฐานของทุกหลักสูตร (Main Program และเวิร์กช็อป)
 * แถว Participant = ราคาปกติ, แถว Fellow = ราคาของคนในรายชื่อ Fellow (เมนู Fellow)
 * ค่าเริ่มต้นเว้นว่าง: ช่องว่างส่งค่า null ออกไป (ช่อง Fellow ว่าง = ไม่มีราคา Fellow ของกรณีนั้น คิดราคาปกติ, ออนไลน์ของ Participant ว่าง = ใช้ราคาที่งาน)
 */

export type PricingRow = 'participant' | 'fellow';
type PriceField = 'onsiteMember' | 'onsiteNonMember' | 'onlineMember';

const ROWS: { id: PricingRow; label: string; hint: string; dot: string; rowCls: string }[] = [
  { id: 'participant', label: 'Participant', hint: 'ผู้เข้าร่วมทั่วไป / แพทย์', dot: 'bg-brand-600', rowCls: '' },
  { id: 'fellow', label: 'Fellow', hint: 'คนในรายชื่อ Fellow เว้นว่าง = ไม่มีราคา Fellow', dot: 'bg-violet-600', rowCls: 'bg-violet-50/30' },
];

const FIELDS: { id: PriceField; online: boolean }[] = [
  { id: 'onsiteMember', online: false },
  { id: 'onsiteNonMember', online: false },
  { id: 'onlineMember', online: true },
];

/** ตารางราคาของเวิร์กช็อปสำหรับหน้าแก้ไข: ข้อมูลเก่าที่มีแค่ memberPrice / nonMemberPrice แสดงเป็นราคา Participant ที่งาน */
export function workshopTiersOf(act: {
  memberPrice?: number | null;
  nonMemberPrice?: number | null;
  priceTiers?: { participant?: PriceTier; fellow?: PriceTier };
}): { participant: PriceTier; fellow: PriceTier } {
  return {
    participant: act.priceTiers?.participant || { onsiteMember: act.memberPrice ?? null, onsiteNonMember: act.nonMemberPrice ?? null },
    fellow: act.priceTiers?.fellow || {},
  };
}

/** แก้ราคาแถวหนึ่งของเวิร์กช็อป และเก็บ memberPrice / nonMemberPrice ให้ตรงกับราคา Participant ที่งาน (รายงานและหน้าอื่นยังอ่านช่องนี้) */
export function withWorkshopTier<T extends Parameters<typeof workshopTiersOf>[0]>(act: T, row: PricingRow, next: PriceTier): T {
  const tiers = { ...workshopTiersOf(act), [row]: next };
  return {
    ...act,
    priceTiers: tiers,
    memberPrice: Number(tiers.participant.onsiteMember) || 0,
    nonMemberPrice: Number(tiers.participant.onsiteNonMember ?? tiers.participant.onsiteMember) || 0,
  };
}

const display = (v: unknown) => (v === null || v === undefined || v === '' || Number(v) === 0 ? '' : String(v));

export function ProgramPricingTable({
  participant,
  fellow,
  onChange,
  onlineEnabled = true,
}: {
  participant: PriceTier | null | undefined;
  fellow: PriceTier | null | undefined;
  /** ช่องว่าง = null */
  onChange: (row: PricingRow, next: PriceTier) => void;
  /** หลักสูตรที่จัดที่งานอย่างเดียว ไม่ต้องกรอกราคาออนไลน์ */
  onlineEnabled?: boolean;
}) {
  const tiers: Record<PricingRow, PriceTier> = { participant: participant || {}, fellow: fellow || {} };

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-2xs">
      <table className="w-full min-w-[540px] text-left border-collapse text-xs sm:text-sm">
        <thead>
          <tr className="bg-slate-100/80 border-b border-slate-200 text-slate-700 font-bold">
            <th className="py-2.5 px-3 w-[32%] min-w-[140px] text-slate-800">ประเภทผู้เข้าร่วม</th>
            <th colSpan={2} className="py-2 px-3 text-center border-l border-slate-200 bg-emerald-50/70 text-emerald-900">
              เข้าร่วมที่งาน
            </th>
            <th className={`py-2 px-3 text-center border-l border-slate-200 ${onlineEnabled ? 'bg-brand-50/70 text-brand-600' : 'bg-slate-50 text-slate-400'}`}>
              ออนไลน์
            </th>
          </tr>
          <tr className="bg-slate-50 border-b border-slate-200 text-[11px] sm:text-xs text-slate-600 font-bold">
            <th className="py-2 px-3">กลุ่มราคา</th>
            <th className="py-2 px-3 text-center border-l border-slate-200 w-[22%]">สมาชิก</th>
            <th className="py-2 px-3 text-center border-l border-slate-200 w-[22%]">บุคคลทั่วไป</th>
            <th className={`py-2 px-3 text-center border-l border-slate-200 w-[24%] ${onlineEnabled ? 'text-brand-600' : 'text-slate-400'}`}>สมาชิก</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {ROWS.map((row) => (
            <tr key={row.id} className={`hover:bg-slate-50/50 transition ${row.rowCls}`}>
              <td className="py-2.5 px-3 font-extrabold text-slate-900">
                <div className="flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${row.dot}`} />
                  <span>{row.label}</span>
                </div>
                <div className="text-[10px] text-slate-400 font-normal pl-3 leading-tight">{row.hint}</div>
              </td>
              {FIELDS.map((f) => {
                const disabled = f.online && !onlineEnabled;
                return (
                  <td key={f.id} className={`py-2 px-2.5 border-l border-slate-200 ${f.online ? 'bg-brand-50/20' : ''}`}>
                    {disabled ? (
                      <div className="text-center text-xs text-slate-300">-</div>
                    ) : (
                      <div className="relative">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">฿</span>
                        <input
                          type="number"
                          min={0}
                          step={100}
                          inputMode="numeric"
                          value={display(tiers[row.id][f.id])}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const n = raw === '' ? null : Math.max(0, parseInt(raw, 10) || 0);
                            onChange(row.id, { ...tiers[row.id], [f.id]: n });
                          }}
                          className={`w-full bg-slate-50 hover:bg-white focus:bg-white border border-slate-300 rounded-lg pl-6 pr-2 py-1.5 text-xs sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-600/20 focus:border-brand-600 text-right ${
                            f.online ? 'text-brand-600' : 'text-slate-900'
                          }`}
                        />
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
