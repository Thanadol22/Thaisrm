'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarDays,
  CheckCircle2,
  Eye,
  Mail,
  MailX,
  QrCode,
  RefreshCw,
  Send,
  UserCheck,
  UserX,
} from 'lucide-react';
import { Btn, IconBtn, Panel, SearchInput, SortSelect, StatCard, StatGrid } from '@/components/admin/ui';
import { compareValues, sortCountDesc, sortCustom, sortNameAsc, useListSort } from '@/lib/listSort';
import { PaginationControls } from '@/components/PaginationControls';
import { EmailPreviewModal } from '@/components/EmailPreviewModal';
import { renderEventPassEmail } from '@/lib/emailTemplates/eventPassTemplate';
import { renderMeetingReminderEmail } from '@/lib/emailTemplates/meetingReminderTemplate';
import { eventHeaderFromMeeting } from '@/lib/emailTemplates/components';
import { emailQuotaWarning } from '@/lib/emailQuotaClient';

interface MeetingOption {
  meeting_id: string;
  meeting_name: string;
  meeting_date: string;
  start_date?: string | null;
  end_date?: string | null;
  meeting_time?: string | null;
  location?: string;
}

interface ProgramSummary {
  key: string;
  programName: string;
  date: string;
  dateLabel: string;
  total: number;
  sent: number;
  unsent: number;
  noEmail: number;
  attended: number;
}

interface PersonPass {
  id: string;
  code: string;
  programName: string;
  date: string;
  dateLabel: string;
  status: 'pending' | 'attended' | 'void';
  emailSentAt: string | null;
  checkinTime: string | null;
}

interface Person {
  attendanceId: string;
  name: string;
  memberNo: string | null;
  email: string;
  ticketCode: string | null;
  passes: PersonPass[];
}

const PERSON_SORTS = [
  sortCustom<Person>('list', 'ตามลำดับรายชื่อ', () => 0),
  sortNameAsc<Person>((p) => p.name),
  sortCustom<Person>('code', 'เลขสมาชิก', (a, b) => compareValues(a.memberNo, b.memberNo)),
  sortCountDesc<Person>((p) => p.passes.filter((x) => x.status !== 'void' && !x.emailSentAt).length, 'ยังไม่ส่งบัตรก่อน', 'unsent-first'),
];

interface ReminderSummary {
  dateLabel: string;
  total: number;
  onsite: number;
  online: number;
  sent: number;
  unsent: number;
  noEmail: number;
  sample: { name: string; programs: Array<{ name: string; date: string; format: 'onsite' | 'online' }> } | null;
}

interface Summary {
  meeting: { id: string; name: string };
  programs: ProgramSummary[];
  /** อีเมลเชิญชวนก่อนเริ่มการประชุม 1 วัน ถึงผู้ลงทะเบียนสำเร็จทุกคน (นับเป็นคน) */
  reminder: ReminderSummary;
  totals: { people: number; onlineOnly: number; passes: number; sent: number; toSend: number; noEmail: number; attended: number };
  noEmailPeople: Person[];
  unmatchedRegistrants: Array<{ name: string; memberNo: string | null; email: string; ticketCode: string | null }>;
  people: Person[];
}

type SendKind = 'pass' | 'reminder';

interface SendProgress {
  running: boolean;
  kind: SendKind;
  date: string;
  label: string;
  sent: number;
  total: number;
  /** id = รหัสบัตร (ส่งบัตร) หรือ attendance_id (ส่งแจ้งเตือน) */
  failed: Array<{ id: string; name: string; email: string; error?: string; fallback?: boolean }>;
}

const SEND_CONFIG: Record<SendKind, { endpoint: string; title: string; done: string }> = {
  pass: { endpoint: '/api/admin/event-passes/send', title: 'บัตรเข้างาน', done: 'ส่งอีเมลบัตรเข้างานสำเร็จ' },
  reminder: { endpoint: '/api/admin/event-passes/remind', title: 'อีเมลแจ้งเตือนการประชุม', done: 'ส่งอีเมลแจ้งเตือนการประชุมสำเร็จ' },
};

interface EventPassPanelProps {
  meetings: MeetingOption[];
  meetingId: string;
  onMeetingChange: (id: string) => void;
  notify: (msg: string) => void;
}

/**
 * ส่งบัตรเข้างาน QR รายหลักสูตร: ระบบคำนวณจากรายการลงทะเบียนว่าใครได้บัตรใบไหน
 * แอดมินกดส่งเป็นรายวัน ระบบส่งเฉพาะบัตรของวันนั้นที่ยังไม่เคยส่ง (1 อีเมลต่อ 1 บัตร)
 */
export function EventPassPanel({ meetings, meetingId, onMeetingChange, notify }: EventPassPanelProps) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [progress, setProgress] = useState<SendProgress | null>(null);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);

  const load = useCallback(async () => {
    if (!meetingId) return;
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch(`/api/admin/event-passes?meetingId=${encodeURIComponent(meetingId)}`);
      const json = await res.json();
      if (!json.success) throw new Error(json.error || 'โหลดข้อมูลไม่สำเร็จ');
      setSummary(json.data);
    } catch (err: any) {
      setLoadError(err?.message || 'โหลดข้อมูลไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }, [meetingId]);

  useEffect(() => {
    load();
  }, [load]);

  const programsByDate = useMemo(() => {
    const map = new Map<string, ProgramSummary[]>();
    for (const p of summary?.programs || []) map.set(p.date, [...(map.get(p.date) || []), p]);
    return [...map.entries()];
  }, [summary]);

  const { sort: sortPeople, sortProps } = useListSort('event-pass-people', PERSON_SORTS);

  const filteredPeople = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = summary?.people || [];
    if (!q) return sortPeople(list);
    return sortPeople(list.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.memberNo || '').includes(q) ||
        p.email.toLowerCase().includes(q) ||
        p.passes.some((x) => x.code.toLowerCase() === q || x.programName.toLowerCase().includes(q))
    ));
  }, [summary, search, sortPeople]);
  const pagedPeople = filteredPeople.slice((page - 1) * pageSize, page * pageSize);

  // ส่งบัตรของวันที่เลือกเท่านั้น (ส่งเป็นรายวัน) — 1 อีเมลต่อ 1 รายการ
  const handleSendDay = async (date: string, list: ProgramSummary[]) => {
    const toSend = list.reduce((s, p) => s + p.unsent, 0);
    if (toSend === 0) return;
    const detail = list.filter((p) => p.unsent > 0).map((p) => `• ${p.programName} ${p.unsent} ฉบับ`).join('\n');
    const quota = await emailQuotaWarning(toSend);
    if (!window.confirm(`ยืนยันส่งบัตรเข้างานของ${list[0].dateLabel} ${toSend} ฉบับ?\n${detail}\n\nบัตรของวันอื่นจะยังไม่ถูกส่ง${quota ? `\n\n${quota}` : ''}`)) return;
    await runSend('pass', date, list[0].dateLabel, toSend);
  };

  // เชิญชวนและเตือนความจำก่อนเริ่มการประชุม 1 วัน: ผู้ลงทะเบียนสำเร็จทุกคน คนละ 1 ฉบับ
  const handleRemind = async () => {
    const toSend = summary?.reminder.unsent || 0;
    if (toSend === 0) return;
    const quota = await emailQuotaWarning(toSend);
    if (!window.confirm(`ยืนยันส่งอีเมลแจ้งเตือนการประชุมถึงผู้ลงทะเบียนสำเร็จ ${toSend} คน?\nทั้งผู้เข้าร่วมแบบออนไซต์และออนไลน์ คนละ 1 ฉบับ ผู้ที่ได้รับแล้วจะไม่ได้รับซ้ำ${quota ? `\n\n${quota}` : ''}`)) return;
    await runSend('reminder', '', '', toSend);
  };

  const runSend = async (kind: SendKind, date: string, label: string, toSend: number) => {
    const config = SEND_CONFIG[kind];
    const failed: SendProgress['failed'] = [];
    let sent = 0;
    let rateLimitMessage = '';
    setProgress({ running: true, kind, date, label, sent: 0, total: toSend, failed: [] });
    try {
      // ส่งทีละชุดจนกว่าจะครบ รายการที่ส่งไม่สำเร็จไม่ลองซ้ำในรอบนี้
      for (let round = 0; round < 200; round++) {
        const res = await fetch(config.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ meetingId, date, excludeIds: failed.map((f) => f.id) }),
        });
        const json = await res.json();
        if (!json.success) throw new Error(json.error || 'ส่งอีเมลไม่สำเร็จ');
        sent += json.sent;
        type FailedRow = Omit<SendProgress['failed'][number], 'id'> & { passId?: string; attendanceId?: string };
        failed.push(...(json.failed as FailedRow[]).map((f) => ({ ...f, id: String(f.passId ?? f.attendanceId) })));
        setProgress({
          running: true,
          kind,
          date,
          label,
          sent,
          total: Math.max(toSend, sent + failed.length + json.remaining),
          failed: [...failed],
        });
        // เซิร์ฟเวอร์อีเมลจำกัดการส่ง หรือถึงเพดานโควตา: หยุดทันที ไม่เรียกรอบถัดไป
        if (json.stopped) {
          rateLimitMessage = json.message || 'ระบบหยุดส่งไว้ก่อน กรุณารอสักพักแล้วกดส่งอีกครั้ง';
          break;
        }
        if (json.remaining === 0 || json.sent + json.failed.length === 0) break;
      }
      if (rateLimitMessage) {
        notify(`ส่งสำเร็จ ${sent} ฉบับ แล้วหยุดไว้ก่อน: ${rateLimitMessage}`);
      } else {
        notify(failed.length > 0 ? `ส่งสำเร็จ ${sent} ฉบับ ไม่สำเร็จ ${failed.length} ฉบับ` : `${config.done} ${sent} ฉบับ`);
      }
    } catch (err: any) {
      notify(`เกิดข้อผิดพลาด: ${err?.message || 'ส่งอีเมลไม่สำเร็จ'} (ส่งสำเร็จไปแล้ว ${sent} ฉบับ กดส่งอีกครั้งเพื่อส่งต่อ)`);
    } finally {
      setProgress((p) => (p ? { ...p, running: false } : p));
      load();
    }
  };

  const handleResend = async (person: Person, askEmail: boolean) => {
    let toEmail: string | undefined;
    if (askEmail) {
      const input = window.prompt(`ส่งบัตรของ ${person.name} ไปที่อีเมล`, person.email || '');
      if (input === null) return;
      toEmail = input.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(toEmail)) {
        notify('รูปแบบอีเมลไม่ถูกต้อง');
        return;
      }
    } else if (!window.confirm(`ส่งบัตรเข้างานทั้ง ${person.passes.length} ใบ ของ ${person.name} ไปที่ ${person.email} อีกครั้ง?`)) {
      return;
    }
    setResendingId(person.attendanceId);
    try {
      const res = await fetch('/api/admin/event-passes/resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, attendanceId: person.attendanceId, toEmail }),
      });
      const json = await res.json();
      notify(json.success ? `ส่งบัตรของ ${person.name} แล้ว ${json.sent} ฉบับ` : `ส่งไม่สำเร็จ: ${json.error || '-'}`);
      load();
    } catch (err: any) {
      notify(`เกิดข้อผิดพลาด: ${err?.message || 'ส่งไม่สำเร็จ'}`);
    } finally {
      setResendingId(null);
    }
  };

  // ตัวอย่างอีเมลแจ้งเตือนการประชุม ใช้ผู้เข้าร่วมจริงที่ลงทะเบียนหลายรายการเป็นตัวอย่าง
  const handlePreviewReminder = () => {
    const meeting = meetings.find((m) => m.meeting_id === meetingId);
    const meetingName = summary?.meeting.name || meeting?.meeting_name || 'การประชุมวิชาการ';
    const sample = summary?.reminder.sample;
    const html = renderMeetingReminderEmail({
      recipientName: sample?.name || 'ชื่อผู้เข้าร่วม',
      meetingName,
      dateLabel: summary?.reminder.dateLabel || '-',
      timeLabel: meeting?.meeting_time || undefined,
      location: meeting?.location,
      programs: sample?.programs,
      layout: { event: eventHeaderFromMeeting(meeting) },
    });
    setPreview({ subject: `[ตัวอย่าง] ขอเชิญเข้าร่วมการประชุมวันพรุ่งนี้ ${meetingName}`, html });
  };

  // ตัวอย่างอีเมลบัตรของรายการที่เลือก ใช้ผู้เข้าร่วมที่มีบัตรรายการนี้ (เลือกคนที่มีบัตรหลายใบ เพื่อให้เห็นรายการบัตรทั้งหมด)
  const handlePreview = (program: ProgramSummary) => {
    const isThis = (x: PersonPass) => x.date === program.date && x.programName === program.programName;
    const sample = [...(summary?.people || [])]
      .filter((p) => p.passes.some(isThis))
      .sort((a, b) => b.passes.length - a.passes.length)[0];
    const meeting = meetings.find((m) => m.meeting_id === meetingId);
    const html = renderEventPassEmail({
      recipientName: sample?.name || 'ชื่อผู้เข้าร่วม',
      meetingName: summary?.meeting.name || meeting?.meeting_name || 'การประชุมวิชาการ',
      programName: program.programName,
      dateLabel: program.dateLabel,
      location: meeting?.location,
      passCode: 'K7M2QX',
      qrCodeUrl: 'https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=K7M2QX&color=0026b3',
      allPasses: (sample?.passes || []).map((p) => ({ dateLabel: p.dateLabel, programName: p.programName, current: isThis(p) })),
      timeLabel: meeting?.meeting_time || undefined,
      layout: { event: eventHeaderFromMeeting(meeting) },
    });
    setPreview({ subject: `[ตัวอย่าง] บัตรเข้างาน ${program.programName} ${program.dateLabel}`, html });
  };

  const totals = summary?.totals;
  const progressPct = progress ? Math.round(((progress.sent + progress.failed.length) / Math.max(progress.total, 1)) * 100) : 0;

  return (
    <div className="space-y-5">
      <Panel
        icon={QrCode}
        title="ส่งบัตรเข้างาน QR Code"
        description="ระบบคำนวณจากรายการลงทะเบียนว่าแต่ละคนได้บัตรหลักสูตรใด วันใด เฉพาะผู้เข้าร่วมแบบออนไซต์ บัตร 1 ใบใช้ได้ 1 หลักสูตร 1 วัน และสแกนได้ครั้งเดียว"
        actions={
          <>
            <Btn variant="secondary" size="sm" icon={RefreshCw} onClick={load} loading={loading}>
              รีเฟรช
            </Btn>
          </>
        }
      >
        <div className="space-y-4">
          <select
            value={meetingId}
            onChange={(e) => {
              setSummary(null);
              setProgress(null);
              onMeetingChange(e.target.value);
            }}
            className="w-full md:w-96 px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            {meetings.map((m) => (
              <option key={m.meeting_id} value={m.meeting_id}>
                {m.meeting_name}
              </option>
            ))}
          </select>

          {loadError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">{loadError}</div>
          )}

          {totals && (
            <StatGrid cols={4}>
              <StatCard label="ผู้ได้รับบัตร" value={totals.people} unit="คน" icon={UserCheck} hint={`ออนไลน์อย่างเดียว ${totals.onlineOnly} คน ไม่มีบัตร QR`} />
              <StatCard label="บัตรทั้งหมด" value={totals.passes} unit="ใบ" icon={QrCode} tone="violet" hint={`เช็คอินแล้ว ${totals.attended} ใบ`} />
              <StatCard label="ส่งอีเมลแล้ว" value={totals.sent} unit="ใบ" icon={CheckCircle2} tone="green" />
              <StatCard
                label="รอส่ง"
                value={totals.toSend}
                unit="ใบ"
                icon={Mail}
                tone={totals.toSend > 0 ? 'amber' : 'slate'}
                hint={totals.noEmail > 0 ? `ไม่มีอีเมล ${totals.noEmail} ใบ` : undefined}
              />
            </StatGrid>
          )}

          {totals && (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
              ส่งบัตรเป็นรายวัน: กดปุ่มส่งในการ์ดของวันนั้นด้านล่าง ระบบจะส่งเฉพาะบัตรของรายการที่จัดในวันนั้น
              1 อีเมลต่อ 1 รายการ พร้อมชื่อรายการ วันที่ และวิธีเช็คอิน ผู้ที่ได้รับแล้วจะไม่ได้รับซ้ำ
              หากมีผู้ลงทะเบียนเพิ่ม กดรีเฟรชแล้วกดส่งวันเดิมอีกครั้ง ระบบจะส่งให้เฉพาะคนใหม่
              การ์ดแจ้งเตือนการประชุมใช้ส่งก่อนเริ่มการประชุม 1 วัน ถึงผู้ลงทะเบียนสำเร็จทุกคนทั้งออนไซต์และออนไลน์ คนละ 1 ฉบับ
            </div>
          )}

          {progress && (
            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2">
              <div className="flex items-center justify-between text-xs font-black text-slate-700">
                <span>
                  {progress.running ? 'กำลังส่ง' : 'ผลการส่ง'}
                  {SEND_CONFIG[progress.kind].title}
                  {progress.label ? `ของ${progress.label}` : ''}
                </span>
                <span>
                  สำเร็จ {progress.sent} · ไม่สำเร็จ {progress.failed.length} · ทั้งหมด {progress.total}
                </span>
              </div>
              <div className="w-full bg-slate-200 rounded-full h-2.5 overflow-hidden">
                <div className="bg-emerald-600 h-2.5 rounded-full transition-all duration-500" style={{ width: `${progressPct}%` }} />
              </div>
              {progress.failed.length > 0 && (
                <ul className="text-[11px] text-rose-700 space-y-0.5 max-h-40 overflow-y-auto">
                  {progress.failed.map((f) => (
                    <li key={f.id}>
                      {f.name} ({f.email}): {f.error}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </Panel>

      {/* สรุปรายหลักสูตร แยกตามวัน */}
      {programsByDate.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {summary && (() => {
            const r = summary.reminder;
            const reminding = progress?.running && progress.kind === 'reminder';
            return (
              <Panel
                icon={BellRing}
                title="แจ้งเตือนการประชุมล่วงหน้า 1 วัน"
                footer={
                  <Btn
                    variant={r.unsent > 0 ? 'primary' : 'secondary'}
                    icon={r.unsent > 0 ? Send : CheckCircle2}
                    onClick={handleRemind}
                    loading={reminding}
                    disabled={r.unsent === 0 || loading || progress?.running}
                    className="w-full"
                  >
                    {reminding ? 'กำลังส่ง...' : r.unsent > 0 ? `ส่งแจ้งเตือนการประชุม จำนวน ${r.unsent} ฉบับ` : 'ส่งแจ้งเตือนครบแล้ว'}
                  </Btn>
                }
              >
                <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-black text-slate-900 leading-snug">ผู้ลงทะเบียนสำเร็จทั้งหมด</div>
                      <div className="text-[11px] text-slate-500 font-bold">
                        ออนไซต์ {r.onsite} คน · ออนไลน์ {r.online} คน
                      </div>
                    </div>
                    <Btn variant="soft" size="sm" icon={Eye} onClick={handlePreviewReminder} className="shrink-0">
                      ตัวอย่างอีเมล
                    </Btn>
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-1 text-center">
                    {[
                      { label: 'ผู้รับ', value: r.total, cls: 'text-slate-900' },
                      { label: 'ส่งแล้ว', value: r.sent, cls: 'text-emerald-700' },
                      { label: 'รอส่ง', value: r.unsent, cls: r.unsent > 0 ? 'text-amber-700' : 'text-slate-400' },
                      { label: 'ไม่มีอีเมล', value: r.noEmail, cls: r.noEmail > 0 ? 'text-rose-600' : 'text-slate-400' },
                    ].map((s) => (
                      <div key={s.label}>
                        <div className={`text-base font-black tabular-nums ${s.cls}`}>{s.value}</div>
                        <div className="text-[10px] text-slate-500 font-bold">{s.label}</div>
                      </div>
                    ))}
                  </div>
                </div>
                <p className="mt-3 text-[11px] text-slate-500 leading-relaxed">
                  อีเมลเชิญชวนและเตือนความจำให้มาเข้าร่วมการประชุม {r.dateLabel} พร้อมรายการทั้งหมดที่แต่ละคนลงทะเบียน ส่งก่อนเริ่มการประชุม 1 วัน
                </p>
              </Panel>
            );
          })()}
          {programsByDate.map(([date, list]) => {
            const dayUnsent = list.reduce((s, p) => s + p.unsent, 0);
            const sendingThisDay = progress?.running && progress.kind === 'pass' && progress.date === date;
            return (
            <Panel
              key={date}
              icon={CalendarDays}
              title={list[0].dateLabel}
              footer={
                <Btn
                  variant={dayUnsent > 0 ? 'primary' : 'secondary'}
                  icon={dayUnsent > 0 ? Send : CheckCircle2}
                  onClick={() => handleSendDay(date, list)}
                  loading={sendingThisDay}
                  disabled={dayUnsent === 0 || loading || progress?.running}
                  className="w-full"
                >
                  {sendingThisDay
                    ? 'กำลังส่ง...'
                    : dayUnsent > 0
                      ? `ส่งบัตรรายการวันที่ ${Number(date.slice(8, 10))} จำนวน ${dayUnsent} ฉบับ`
                      : 'ส่งบัตรครบแล้ว'}
                </Btn>
              }
            >
              <div className="space-y-3">
                {list.map((p) => (
                  <div key={p.key} className="p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-sm font-black text-slate-900 leading-snug">{p.programName}</div>
                      <Btn variant="soft" size="sm" icon={Eye} onClick={() => handlePreview(p)} className="shrink-0">
                        ตัวอย่างบัตรเข้างาน
                      </Btn>
                    </div>
                    <div className="mt-2 grid grid-cols-4 gap-1 text-center">
                      {[
                        { label: 'บัตร', value: p.total, cls: 'text-slate-900' },
                        { label: 'ส่งแล้ว', value: p.sent, cls: 'text-emerald-700' },
                        { label: 'รอส่ง', value: p.unsent, cls: p.unsent > 0 ? 'text-amber-700' : 'text-slate-400' },
                        { label: 'เช็คอิน', value: p.attended, cls: 'text-brand-600' },
                      ].map((s) => (
                        <div key={s.label}>
                          <div className={`text-base font-black tabular-nums ${s.cls}`}>{s.value}</div>
                          <div className="text-[10px] text-slate-500 font-bold">{s.label}</div>
                        </div>
                      ))}
                    </div>
                    {p.noEmail > 0 && (
                      <div className="mt-2 text-[11px] font-bold text-rose-600">ไม่มีอีเมล {p.noEmail} คน ต้องเช็คอินด้วยชื่อที่หน้างาน</div>
                    )}
                  </div>
                ))}
              </div>
            </Panel>
            );
          })}
        </div>
      )}

      {/* รายการที่ต้องตรวจสอบ */}
      {summary && (summary.noEmailPeople.length > 0 || summary.unmatchedRegistrants.length > 0) && (
        <Panel icon={AlertTriangle} tone="amber" title="รายการที่ต้องตรวจสอบก่อนวันงาน">
          <div className="space-y-4 text-xs">
            {summary.noEmailPeople.length > 0 && (
              <div className="space-y-2">
                <div className="font-black text-slate-800 flex items-center gap-1.5">
                  <MailX className="w-4 h-4 text-rose-600" />
                  ไม่มีอีเมลในระบบ {summary.noEmailPeople.length} คน: ส่งบัตรไม่ได้ เจ้าหน้าที่ค้นหาด้วยชื่อเพื่อเช็คอินได้ หรือกดส่งไปอีเมลที่ได้รับมา
                </div>
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {summary.noEmailPeople.map((p) => (
                    <li key={p.attendanceId} className="flex items-center justify-between gap-2 px-3 py-2">
                      <span className="text-slate-700">
                        <strong>{p.name}</strong>
                        {p.memberNo ? ` · สมาชิก ${p.memberNo}` : ''} · {p.passes.map((x) => `${x.programName} ${x.dateLabel}`).join(', ')}
                      </span>
                      <Btn size="sm" variant="soft" icon={Send} loading={resendingId === p.attendanceId} onClick={() => handleResend(p, true)}>
                        ส่งไปอีเมลอื่น
                      </Btn>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {summary.unmatchedRegistrants.length > 0 && (
              <div className="space-y-2">
                <div className="font-black text-slate-800 flex items-center gap-1.5">
                  <UserX className="w-4 h-4 text-amber-600" />
                  มีชื่อในรายการลงทะเบียนที่อนุมัติแล้ว แต่ไม่มีสิทธิ์เข้าร่วมในระบบ {summary.unmatchedRegistrants.length} คน: ยังไม่ได้รับบัตร
                  กรุณาตรวจสอบที่หน้ารายการลงทะเบียน
                </div>
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
                  {summary.unmatchedRegistrants.map((r, i) => (
                    <li key={`${r.ticketCode}-${i}`} className="px-3 py-2 text-slate-700">
                      <strong>{r.name || '-'}</strong>
                      {r.memberNo ? ` · สมาชิก ${r.memberNo}` : ''}
                      {r.email ? ` · ${r.email}` : ''}
                      {r.ticketCode ? ` · รายการ ${r.ticketCode}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Panel>
      )}

      {/* รายชื่อผู้ได้รับบัตร */}
      {summary && (
        <Panel
          icon={UserCheck}
          title={`รายชื่อผู้ได้รับบัตร ${filteredPeople.length} คน`}
          padded={false}
          actions={
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <SearchInput
                value={search}
                onChange={(v) => {
                  setSearch(v);
                  setPage(1);
                }}
                placeholder="ค้นหาชื่อ เลขสมาชิก อีเมล หรือรหัสบัตร"
                className="sm:w-72"
              />
              <SortSelect
                {...sortProps}
                onChange={(v) => {
                  sortProps.onChange(v);
                  setPage(1);
                }}
              />
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 font-bold">
                <tr>
                  <th className="text-left px-4 py-2.5">ผู้เข้าร่วม</th>
                  <th className="text-left px-4 py-2.5">บัตรเข้างาน</th>
                  <th className="text-right px-4 py-2.5">ส่งอีกครั้ง</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedPeople.map((p) => (
                  <tr key={p.attendanceId} className="align-top">
                    <td className="px-4 py-3 min-w-[200px]">
                      <div className="font-bold text-slate-900">{p.name}</div>
                      <div className="text-slate-500">
                        {p.memberNo ? `สมาชิก ${p.memberNo} · ` : ''}
                        {p.email || <span className="text-rose-600 font-bold">ไม่มีอีเมล</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {p.passes.map((x) => (
                          <span
                            key={x.id}
                            title={x.emailSentAt ? `ส่งอีเมลแล้ว ${new Date(x.emailSentAt).toLocaleString('th-TH')}` : 'ยังไม่ได้ส่งอีเมล'}
                            className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border font-bold ${
                              x.status === 'attended'
                                ? 'bg-blue-50 border-blue-200 text-brand-600'
                                : x.emailSentAt
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : 'bg-amber-50 border-amber-200 text-amber-800'
                            }`}
                          >
                            <span>{x.dateLabel}</span>
                            <span className="font-medium">{x.programName}</span>
                            <span className="font-mono tracking-wider">{x.code}</span>
                            <span className="font-medium">
                              {x.status === 'attended' ? `เช็คอิน ${x.checkinTime || ''}` : x.emailSentAt ? 'ส่งแล้ว' : 'รอส่ง'}
                            </span>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1.5">
                        <IconBtn
                          icon={Send}
                          label="ส่งบัตรทั้งหมดอีกครั้ง"
                          tone="blue"
                          disabled={!p.email || resendingId === p.attendanceId}
                          onClick={() => handleResend(p, false)}
                        />
                        <IconBtn
                          icon={Mail}
                          label="ส่งไปอีเมลอื่น"
                          tone="violet"
                          disabled={resendingId === p.attendanceId}
                          onClick={() => handleResend(p, true)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls
            currentPage={page}
            totalItems={filteredPeople.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(n) => {
              setPageSize(n);
              setPage(1);
            }}
            itemLabel="คน"
          />
        </Panel>
      )}

      <EmailPreviewModal
        isOpen={!!preview}
        onClose={() => setPreview(null)}
        subject={preview?.subject || ''}
        htmlContent={preview?.html || ''}
      />
    </div>
  );
}
