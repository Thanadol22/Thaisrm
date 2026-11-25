'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Clock, Pencil, RotateCcw, X } from 'lucide-react';
import { Btn, EmptyState, inputCls } from './ui';
import type { AttendeeItem } from './types';
import { CHECKIN_STATUS_LABEL } from '@/lib/statusLabels';

/* ─── หน้าต่างแก้ไขการเช็คอิน (ปุ่มดินสอในหน้าผู้เข้าร่วม) ───
 * แสดงบัตรทุกวันของรายการลงทะเบียน: เช็คอินย้อนหลังพร้อมระบุเวลา หรือยกเลิกการเช็คอินของวันใดก็ได้
 * ปุ่มเช็คอินในแถวยังใช้กับบัตรของวันนี้อย่างเดียว
 */

interface PassDay {
  passId: string;
  programId: string;
  programName: string;
  dateKey: string;
  dateLabel: string;
  status: 'pending' | 'attended';
  checkinTime: string | null;
}

const timeInputCls = inputCls.replace('w-full px-3.5 py-2.5 text-sm', 'w-28 px-2.5 py-1.5 text-xs');

const nowTime = () =>
  new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });

export function CheckInEditModal({
  attendee,
  onClose,
  onChanged,
}: {
  attendee: AttendeeItem | null;
  onClose: () => void;
  /** บันทึกสำเร็จ ให้หน้าหลักโหลดรายชื่อใหม่ */
  onChanged: (meetingId?: string) => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [passes, setPasses] = useState<PassDay[] | null>(null);
  const [override, setOverride] = useState<{ label: string } | null>(null);
  const [today, setToday] = useState('');
  const [times, setTimes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setMounted(true);
  }, []);

  const applyData = useCallback((data: { today: string; passes: PassDay[]; override: { label: string } | null }) => {
    setToday(data.today);
    setOverride(data.override);
    setPasses(data.passes);
    // เวลาเริ่มต้น: วันนี้ = เวลาปัจจุบัน, วันก่อน = 08:00
    setTimes((prev) => {
      const next: Record<string, string> = {};
      for (const p of data.passes) next[p.passId] = prev[p.passId] || (p.dateKey === data.today ? nowTime() : '08:00');
      return next;
    });
  }, []);

  useEffect(() => {
    // หน้าหลักใส่ key ตามผู้เข้าร่วม เปลี่ยนคนแล้ว state เริ่มใหม่เอง
    if (!attendee) return;
    let active = true;
    fetch(`/api/admin/attendees/checkins?attendanceId=${encodeURIComponent(attendee.id)}`)
      .then((r) => r.json())
      .then((json) => {
        if (!active) return;
        if (json.success) applyData(json.data);
        else setError(json.error || 'โหลดข้อมูลการเช็คอินไม่สำเร็จ');
      })
      .catch(() => active && setError('โหลดข้อมูลการเช็คอินไม่สำเร็จ'));
    return () => {
      active = false;
    };
  }, [attendee, applyData]);

  const submit = (pass: PassDay, action: 'checkin' | 'undo') => {
    if (action === 'undo' && !window.confirm(`ยืนยันยกเลิกการเช็คอิน ${pass.programName} วันที่ ${pass.dateLabel}`)) return;
    return save(pass.passId, { passId: pass.passId, action, time: times[pass.passId] });
  };

  const undoOverride = () => {
    if (!window.confirm('ยืนยันยกเลิกการเช็คอินแบบเด็ดขาด')) return;
    return save('override', { action: 'undo_override' });
  };

  const save = async (busyKey: string, payload: Record<string, unknown>) => {
    if (!attendee) return;
    setBusyId(busyKey);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/attendees/checkins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attendanceId: attendee.id, ...payload }),
      });
      const json = await res.json();
      if (!json.success) {
        setError(json.error || 'บันทึกการเช็คอินไม่สำเร็จ');
        return;
      }
      applyData(json.data);
      setNotice(json.data.message);
      onChanged(attendee.meetingId || undefined);
    } catch {
      setError('บันทึกการเช็คอินไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setBusyId(null);
    }
  };

  if (!attendee || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in">
      <div className="bg-white border border-slate-200 rounded-3xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Pencil className="w-5 h-5 text-brand-600" />
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900">แก้ไขการเช็คอิน</h3>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer" aria-label="ปิด">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-1 text-xs">
          <div className="font-bold text-sm text-slate-900">{attendee.nameTh}</div>
          <div className="text-slate-500">
            รหัสสมาชิก: <span className="font-bold text-brand-600">{attendee.code}</span> | รหัสตั๋ว:{' '}
            <span className="font-mono">{attendee.ticketCode}</span>
          </div>
          <div className="text-slate-500 truncate">รอบ: {attendee.meetingTitle}</div>
        </div>

        <p className="text-xs text-slate-500 text-pretty leading-relaxed">
          ใช้เช็คอินย้อนหลังกรณีผู้เข้าร่วมมาจริงแต่ไม่ได้สแกนบัตร หรือยกเลิกการเช็คอินที่บันทึกผิด
        </p>

        {error && <div className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{error}</div>}
        {notice && (
          <div className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">{notice}</div>
        )}

        {override && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
            <div className="flex-1 min-w-0">
              <div className="text-sm font-bold text-slate-900">เช็คอินแบบเด็ดขาด</div>
              <div className="text-xs text-amber-700">บันทึกโดยไม่ใช้บัตร วันที่ {override.label}</div>
            </div>
            <Btn size="sm" variant="danger" icon={RotateCcw} loading={busyId === 'override'} disabled={!!busyId} onClick={undoOverride}>
              ยกเลิกการเช็คอิน
            </Btn>
          </div>
        )}

        {passes === null && !error ? (
          <div className="py-8 text-center text-xs text-slate-500">กำลังโหลด...</div>
        ) : passes && passes.length === 0 ? (
          <EmptyState
            icon={Clock}
            title="ไม่มีบัตรเข้างาน"
            description="รายการนี้ยังไม่มีบัตรเข้างานออนไซต์ เช่น ลงทะเบียนแบบออนไลน์ หรือยังไม่อนุมัติ"
          />
        ) : (
          <div className="space-y-2">
            {(passes || []).map((p) => {
              const future = p.dateKey > today;
              const busy = busyId === p.passId;
              return (
                <div
                  key={p.passId}
                  className={`rounded-2xl border p-3 flex flex-col sm:flex-row sm:items-center gap-2.5 ${
                    p.status === 'attended' ? 'bg-emerald-50/50 border-emerald-200' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate" title={p.programName}>
                      {p.programName}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-1.5 flex-wrap">
                      <span>วันที่ {p.dateLabel}</span>
                      {p.dateKey === today && <span className="font-bold text-brand-600">วันนี้</span>}
                      {p.status === 'attended' ? (
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" /> เช็คอินแล้ว {p.checkinTime}
                        </span>
                      ) : (
                        <span className="font-bold text-slate-500">{future ? CHECKIN_STATUS_LABEL.not_yet : CHECKIN_STATUS_LABEL.not_checked_in}</span>
                      )}
                    </div>
                  </div>
                  {p.status === 'attended' ? (
                    <Btn size="sm" variant="danger" icon={RotateCcw} loading={busy} disabled={!!busyId} onClick={() => submit(p, 'undo')}>
                      ยกเลิกการเช็คอิน
                    </Btn>
                  ) : future ? null : (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="time"
                        value={times[p.passId] || ''}
                        onChange={(e) => setTimes((prev) => ({ ...prev, [p.passId]: e.target.value }))}
                        className={timeInputCls}
                        aria-label={`เวลาเช็คอิน ${p.programName} วันที่ ${p.dateLabel}`}
                      />
                      <Btn
                        size="sm"
                        variant="primary"
                        icon={CheckCircle2}
                        loading={busy}
                        disabled={!!busyId || !times[p.passId]}
                        onClick={() => submit(p, 'checkin')}
                      >
                        {p.dateKey === today ? 'เช็คอิน' : 'เช็คอินย้อนหลัง'}
                      </Btn>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="flex justify-end pt-2 border-t border-slate-100">
          <Btn variant="secondary" onClick={onClose}>
            ปิด
          </Btn>
        </div>
      </div>
    </div>,
    document.body
  );
}
