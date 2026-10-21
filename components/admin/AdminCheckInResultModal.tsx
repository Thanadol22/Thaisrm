'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, FileText, ShieldAlert } from 'lucide-react';

export type AdminCheckInResult =
  | {
      kind: 'checked_in';
      via: 'pass' | 'override';
      documentEligible: boolean;
      programNames: string[];
      checkInTime?: string;
    }
  | { kind: 'already'; programNames: string[]; checkInTime?: string }
  | { kind: 'blocked'; reason: string };

/** สมาชิก (สถานะปกติ) / สมาชิกสถานะไม่ปกติ / บุคคลทั่วไป */
const MEMBER_STATUS_LABEL = {
  member: { text: 'สมาชิก', cls: 'bg-blue-100 text-blue-900 border-blue-300' },
  inactive_member: { text: 'สมาชิกสถานะไม่ปกติ', cls: 'bg-orange-100 text-orange-800 border-orange-300' },
  non_member: { text: 'บุคคลทั่วไป', cls: 'bg-slate-200 text-slate-800 border-slate-400' },
} as const;

function MemberStatusLabel({ status, memberNo }: { status: keyof typeof MEMBER_STATUS_LABEL; memberNo?: string }) {
  const label = MEMBER_STATUS_LABEL[status];
  return (
    <p className={`inline-block text-sm font-black border px-3 py-1 rounded-lg ${label.cls}`}>
      {label.text}
      {status !== 'non_member' && memberNo ? ` ${memberNo}` : ''}
    </p>
  );
}

export interface AdminCheckInPopup {
  attendeeId: string;
  name: string;
  memberNo?: string;
  memberStatus?: keyof typeof MEMBER_STATUS_LABEL;
  result: AdminCheckInResult;
}

/** ผลการเช็คอินจากเมนูแอดมิน: แจ้งสิทธิ์รับเอกสารแบบเดียวกับเจ้าหน้าที่ หรือให้เลือกเช็คอินแบบเด็ดขาด */
export function AdminCheckInResultModal({
  popup,
  busy,
  onClose,
  onForceCheckIn,
}: {
  popup: AdminCheckInPopup | null;
  busy: boolean;
  onClose: () => void;
  onForceCheckIn: (attendeeId: string) => void;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  useEffect(() => {
    if (!popup) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [popup, onClose]);

  if (!popup || !mounted) return null;
  const { result } = popup;

  const eligible = result.kind === 'checked_in' && result.documentEligible;
  const tone = eligible
    ? { head: 'from-emerald-500 to-emerald-700', ring: 'ring-[#4ade80]', icon: FileText, iconCls: 'text-emerald-600' }
    : result.kind === 'blocked'
      ? { head: 'from-amber-500 to-amber-600', ring: 'ring-amber-300', icon: AlertTriangle, iconCls: 'text-amber-600' }
      : result.kind === 'checked_in' && result.via === 'override'
        ? { head: 'from-slate-600 to-slate-800', ring: 'ring-slate-300', icon: ShieldAlert, iconCls: 'text-slate-700' }
        : { head: 'from-[#0026b3] to-[#001a7a]', ring: 'ring-blue-200', icon: CheckCircle2, iconCls: 'text-[#0026b3]' };
  const Icon = tone.icon;

  const title = eligible
    ? 'มีสิทธิ์รับเอกสาร'
    : result.kind === 'blocked'
      ? 'เช็คอินด้วยบัตรเข้างานไม่ได้'
      : result.kind === 'already'
        ? 'เช็คอินไปแล้ว'
        : result.via === 'override'
          ? 'เช็คอินแบบเด็ดขาดแล้ว'
          : 'เช็คอินสำเร็จ';

  const subtitle = eligible
    ? 'สมาชิกสถานะปกติ เช็คอินการประชุมหลักสำเร็จ'
    : result.kind === 'blocked'
      ? result.reason
      : result.kind === 'already'
        ? `เช็คอินที่จุดลงทะเบียนแล้ว${result.checkInTime ? `เมื่อ ${result.checkInTime}` : ''} ไม่ต้องมอบเอกสารซ้ำ`
        : 'ไม่มีสิทธิ์รับเอกสาร';

  const programNames = result.kind === 'blocked' ? [] : result.programNames.filter(Boolean);

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-md animate-fade-in"
      onClick={onClose}
      role="alertdialog"
      aria-modal="true"
    >
      <div
        className={`w-full max-w-sm rounded-[28px] overflow-hidden bg-white shadow-2xl ring-4 ${tone.ring} animate-scale-up`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={`bg-gradient-to-b ${tone.head} px-6 pt-7 pb-6 text-center text-white`}>
          <div className="w-20 h-20 mx-auto rounded-full bg-white flex items-center justify-center shadow-lg ring-8 ring-white/30">
            <Icon className={`w-10 h-10 ${tone.iconCls} stroke-[2.5]`} />
          </div>
          <h2 className="mt-4 text-2xl sm:text-3xl font-black leading-tight tracking-tight drop-shadow">{title}</h2>
          <p className="mt-2 text-sm font-bold text-white/90">{subtitle}</p>
        </div>
        <div className="px-6 py-5 space-y-3 text-center">
          {popup.name && <p className="text-xl font-black text-slate-900 leading-snug">{popup.name}</p>}
          <MemberStatusLabel status={popup.memberStatus || (popup.memberNo ? 'member' : 'non_member')} memberNo={popup.memberNo} />
          {programNames.length > 0 && <p className="text-sm font-bold text-[#0026b3]">{programNames.join(' · ')}</p>}
          {result.kind === 'checked_in' && !result.documentEligible && (
            <p className="text-xs text-slate-500">สิทธิ์รับเอกสารให้เฉพาะสมาชิกสถานะปกติที่เช็คอินการประชุมหลักด้วยบัตรของวันนี้</p>
          )}

          {result.kind === 'blocked' ? (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="py-3 rounded-2xl border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-50 cursor-pointer transition"
              >
                ปิด
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onForceCheckIn(popup.attendeeId)}
                className="py-3 rounded-2xl bg-slate-900 text-white font-black hover:bg-slate-800 disabled:opacity-60 cursor-pointer transition"
              >
                {busy ? 'กำลังบันทึก...' : 'เช็คอินแบบเด็ดขาด'}
              </button>
              <p className="col-span-2 text-xs text-slate-500">เช็คอินแบบเด็ดขาดจะบันทึกการเข้าร่วม แต่ไม่ได้รับสิทธิ์รับเอกสาร</p>
            </div>
          ) : (
            <button
              type="button"
              onClick={onClose}
              autoFocus
              className={`w-full mt-1 py-3.5 rounded-2xl text-base font-black shadow-md cursor-pointer active:scale-[0.98] transition ${
                eligible ? 'bg-[#4ade80] hover:bg-[#3ec424] text-[#061d08]' : 'bg-[#0026b3] hover:bg-[#001a7a] text-white'
              }`}
            >
              {eligible ? 'มอบเอกสารแล้ว' : 'ตกลง'}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
