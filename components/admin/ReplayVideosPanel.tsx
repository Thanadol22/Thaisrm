'use client';

/**
 * จัดการวิดีโอย้อนหลังของแต่ละการประชุม (บันทึกในตาราง meeting_replay_videos ผ่าน /api/admin/replay-videos)
 * วิดีโอผูกกับรอบการประชุมและรายการของรอบนั้น (การประชุมหลัก / เวิร์กช็อป)
 * สมาชิกสถานะปกติที่ลงการประชุมหลักของรอบนั้นดูวิดีโอได้ที่ /replay/<รหัสการประชุม> ซึ่งไม่มีลิงก์จากหน้าอื่น
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  RotateCw,
  Link2,
  MonitorPlay,
  Pencil,
  Play,
  PlusCircle,
  Save,
  Trash2,
  UserRound,
  Users,
} from 'lucide-react';
import { AdminPageHeader, HeaderButton, HeaderStat, HeaderStats } from './AdminPageHeader';
import { EmptyState, Field, IconBtn, Segmented } from './ui';
import type { MeetingItem } from './types';
import {
  BrandAlert,
  BrandBadge,
  BrandButton,
  BrandCard,
  BrandModal,
  BrandSelect,
  BrandSwitch,
  brandButtonVariants,
  brandInputClass,
} from '@/components/ui/brand';
import {
  VIDEO_SOURCE_LABEL,
  detectVideoSource,
  emptyReplayVideo,
  replayProgramsOf,
  toEmbedUrl,
  type ReplayProgram,
  type ReplayVideo,
} from '@/lib/replayVideos';

const ALL_PROGRAMS = 'all';

async function readJson(res: Response) {
  return res.json().catch(() => ({ success: false, error: 'เกิดข้อผิดพลาด' }));
}

const STATUS_LABEL: Record<MeetingItem['status'], { text: string; tone: 'success' | 'warning' | 'neutral' }> = {
  upcoming: { text: 'กำลังจะจัด', tone: 'warning' },
  ongoing: { text: 'กำลังจัด', tone: 'success' },
  completed: { text: 'จบแล้ว', tone: 'neutral' },
};

const formatThaiDate = (iso: string) => {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
};

/** เวลาของรอบประชุม ใช้เรียงหารอบล่าสุด */
const meetingTime = (m: MeetingItem) => {
  const t = new Date(m.meetingDate || m.date).getTime();
  return Number.isNaN(t) ? 0 : t;
};

export function ReplayVideosPanel({
  meetings,
  onShowToast,
}: {
  meetings: MeetingItem[];
  onShowToast?: (msg: string) => void;
}) {
  // เรียงรอบใหม่สุดขึ้นก่อน และเริ่มที่รอบล่าสุด
  const sortedMeetings = useMemo(() => [...meetings].sort((a, b) => meetingTime(b) - meetingTime(a)), [meetings]);
  const latestId = sortedMeetings[0]?.id ?? '';
  const [meetingId, setMeetingId] = useState('');
  const activeMeetingId = meetingId || latestId;
  const meeting = sortedMeetings.find((m) => m.id === activeMeetingId);

  const programs = useMemo(() => replayProgramsOf(meeting?.activities), [meeting]);
  const [programFilter, setProgramFilter] = useState<string>(ALL_PROGRAMS);

  const [videos, setVideos] = useState<ReplayVideo[]>([]);
  const [viewerCount, setViewerCount] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  // รอบที่เปิดอยู่ล่าสุด: คำขอที่ตอบกลับหลังเปลี่ยนรอบแล้วจะไม่เขียนทับรายการของรอบใหม่
  const currentMeetingRef = useRef(activeMeetingId);
  useEffect(() => {
    currentMeetingRef.current = activeMeetingId;
  }, [activeMeetingId]);
  const stillOn = (meetingId: string) => currentMeetingRef.current === meetingId;

  const loadVideos = useCallback(async (id: string, signal?: AbortSignal) => {
    if (!id) return;
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch(`/api/admin/replay-videos?meetingId=${encodeURIComponent(id)}`, { signal, cache: 'no-store' });
      const json = await readJson(res);
      if (signal?.aborted) return;
      if (!res.ok || !json.success) throw new Error(json.error || 'ไม่สามารถดึงรายการวิดีโอได้');
      setVideos(json.data);
      setViewerCount(typeof json.viewerCount === 'number' ? json.viewerCount : null);
    } catch (err) {
      if (signal?.aborted) return;
      setVideos([]);
      setViewerCount(null);
      setLoadError(err instanceof Error ? err.message : 'ไม่สามารถดึงรายการวิดีโอได้');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadVideos(activeMeetingId, controller.signal);
    return () => controller.abort();
  }, [activeMeetingId, loadVideos]);

  const visibleVideos = programFilter === ALL_PROGRAMS ? videos : videos.filter((v) => v.programId === programFilter);
  const programOf = (id: string) => programs.find((p) => p.id === id);

  const [editing, setEditing] = useState<ReplayVideo | null>(null);
  const [deleting, setDeleting] = useState<ReplayVideo | null>(null);
  const [copied, setCopied] = useState(false);

  const changeMeeting = (id: string) => {
    setMeetingId(id);
    setProgramFilter(ALL_PROGRAMS);
  };

  const publishedCount = videos.filter((v) => v.published).length;
  const portalPath = activeMeetingId ? `/replay/${encodeURIComponent(activeMeetingId)}` : '';

  const copyPortalLink = async () => {
    if (!portalPath) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${portalPath}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onShowToast?.('คัดลอกลิงก์ไม่สำเร็จ กรุณาคัดลอกจากช่องลิงก์');
    }
  };

  // เลื่อนลำดับภายในรายการที่กรองอยู่ (สลับกับวิดีโอข้างเคียงที่มองเห็น) แล้วบันทึกลำดับทั้งหมดของรอบ
  const move = async (index: number, delta: -1 | 1) => {
    const a = visibleVideos[index];
    const b = visibleVideos[index + delta];
    if (!a || !b || busyId) return;
    const before = videos;
    const next = [...videos];
    const ia = next.findIndex((v) => v.id === a.id);
    const ib = next.findIndex((v) => v.id === b.id);
    [next[ia], next[ib]] = [next[ib], next[ia]];
    setVideos(next);
    setBusyId(a.id);
    const meetingId = activeMeetingId;
    try {
      const res = await fetch('/api/admin/replay-videos/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meetingId, ids: next.map((v) => v.id) }),
      });
      const json = await readJson(res);
      if (!res.ok || !json.success) throw new Error(json.error || 'ไม่สามารถบันทึกลำดับวิดีโอได้');
      if (stillOn(meetingId)) setVideos(json.data);
    } catch (err) {
      if (!stillOn(meetingId)) return;
      setVideos(before);
      onShowToast?.(err instanceof Error ? err.message : 'ไม่สามารถบันทึกลำดับวิดีโอได้');
      if (err instanceof Error && err.message.includes('โหลดหน้าใหม่')) loadVideos(activeMeetingId);
    } finally {
      setBusyId(null);
    }
  };

  const togglePublished = async (video: ReplayVideo, published: boolean) => {
    if (busyId) return;
    setVideos((list) => list.map((v) => (v.id === video.id ? { ...v, published } : v)));
    setBusyId(video.id);
    try {
      const res = await fetch(`/api/admin/replay-videos/${video.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ published }),
      });
      const json = await readJson(res);
      if (!res.ok || !json.success) throw new Error(json.error || 'ไม่สามารถเปลี่ยนการแสดงผลได้');
      onShowToast?.(published ? 'แสดงวิดีโอในหน้ารับชมแล้ว' : 'ซ่อนวิดีโอจากหน้ารับชมแล้ว');
    } catch (err) {
      setVideos((list) => list.map((v) => (v.id === video.id ? { ...v, published: !published } : v)));
      onShowToast?.(err instanceof Error ? err.message : 'ไม่สามารถเปลี่ยนการแสดงผลได้');
    } finally {
      setBusyId(null);
    }
  };

  /** บันทึกจากหน้าต่างเพิ่ม/แก้ไข คืนข้อความผิดพลาด (null = สำเร็จ) */
  const saveVideo = async (video: ReplayVideo): Promise<string | null> => {
    const isNew = !video.id;
    const meetingId = activeMeetingId;
    try {
      const res = await fetch(isNew ? '/api/admin/replay-videos' : `/api/admin/replay-videos/${video.id}`, {
        method: isNew ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...video, meetingId }),
      });
      const json = await readJson(res);
      if (!res.ok || !json.success) return json.error || 'ไม่สามารถบันทึกวิดีโอได้';
      const saved: ReplayVideo = json.data;
      if (stillOn(meetingId)) setVideos((list) => (isNew ? [...list, saved] : list.map((v) => (v.id === saved.id ? saved : v))));
      setEditing(null);
      onShowToast?.(isNew ? 'เพิ่มวิดีโอแล้ว' : 'บันทึกการแก้ไขวิดีโอแล้ว');
      return null;
    } catch {
      return 'เชื่อมต่อระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
    }
  };

  const deleteVideo = async (video: ReplayVideo) => {
    if (busyId) return;
    setBusyId(video.id);
    try {
      const res = await fetch(`/api/admin/replay-videos/${video.id}`, { method: 'DELETE' });
      const json = await readJson(res);
      if (!res.ok || !json.success) throw new Error(json.error || 'ไม่สามารถลบวิดีโอได้');
      setVideos((list) => list.filter((v) => v.id !== video.id));
      setDeleting(null);
      onShowToast?.('ลบวิดีโอแล้ว');
    } catch (err) {
      onShowToast?.(err instanceof Error ? err.message : 'ไม่สามารถลบวิดีโอได้');
    } finally {
      setBusyId(null);
    }
  };

  const addVideo = () => {
    const programId = programFilter !== ALL_PROGRAMS ? programFilter : programs[0]?.id ?? '';
    setEditing(emptyReplayVideo(programId));
  };

  const sessions = useMemo(() => Array.from(new Set(videos.map((v) => v.session).filter(Boolean))), [videos]);

  const filterOptions = [
    { id: ALL_PROGRAMS, label: 'ทุกรายการ', count: videos.length, icon: Layers },
    ...programs.map((p) => ({ id: p.id, label: p.label, count: videos.filter((v) => v.programId === p.id).length })),
  ];
  const activeProgram = programFilter === ALL_PROGRAMS ? null : programOf(programFilter);
  const status = meeting ? STATUS_LABEL[meeting.status] : null;

  return (
    <div className="space-y-5">
      <AdminPageHeader
        tab="replay-videos"
        description="เพิ่มวิดีโอบันทึกการประชุมแยกตามรอบและรายการ สมาชิกสถานะปกติที่ลงการประชุมหลักของรอบนั้นเข้าดูได้ด้วยอีเมลและรหัสยืนยันทางอีเมล"
        actions={
          <HeaderButton variant="primary" icon={PlusCircle} onClick={addVideo} disabled={!activeMeetingId}>
            เพิ่มวิดีโอ
          </HeaderButton>
        }
      >
        <HeaderStats>
          <HeaderStat label="วิดีโอของรอบนี้" value={videos.length} hint="รายการ" />
          <HeaderStat label="แสดงในหน้ารับชม" value={publishedCount} hint="รายการ" />
          <HeaderStat label="ซ่อนไว้" value={videos.length - publishedCount} hint="รายการ" />
          <HeaderStat label="ผู้มีสิทธิ์รับชม" value={viewerCount === null ? '–' : viewerCount.toLocaleString()} hint="สมาชิกที่ลงการประชุมหลัก" />
        </HeaderStats>
      </AdminPageHeader>

      {/* รอบการประชุม + ลิงก์หน้ารับชม */}
      <BrandCard title="รอบการประชุม" icon={CalendarDays}>
        {sortedMeetings.length === 0 ? (
          <p className="text-sm text-slate-500">ยังไม่มีการประชุมในระบบ เพิ่มการประชุมก่อนจึงจะเพิ่มวิดีโอได้</p>
        ) : (
          <div className="grid gap-x-6 gap-y-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start">
            {/* เลือกรอบ */}
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="replay-meeting" className="block text-sm font-bold text-slate-700">
                การประชุม
              </label>
              <div className="relative">
                <CalendarDays className="w-5 h-5 text-brand-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <BrandSelect
                  id="replay-meeting"
                  value={activeMeetingId}
                  onChange={(e) => changeMeeting(e.target.value)}
                  disabled={busyId !== null}
                  className="appearance-none h-12 pl-11 pr-10 font-bold"
                >
                  {sortedMeetings.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id === latestId ? `${m.titleTh} · รอบล่าสุด` : m.titleTh}
                    </option>
                  ))}
                </BrandSelect>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              </div>
              {meeting && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5 text-xs text-slate-600 font-medium">
                  {status && <BrandBadge tone={status.tone}>{status.text}</BrandBadge>}
                  {meeting.id === latestId && <BrandBadge tone="brand">รอบล่าสุด</BrandBadge>}
                  {meeting.date && (
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                      {meeting.date}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    ลงทะเบียน {meeting.registered.toLocaleString()} คน
                  </span>
                </div>
              )}
            </div>

            {/* ลิงก์หน้ารับชม: ช่องลิงก์กับปุ่มต่อกันเป็นชุดเดียว */}
            <div className="space-y-1.5 min-w-0">
              <label htmlFor="replay-link" className="block text-sm font-bold text-slate-700">
                ลิงก์หน้ารับชมของรอบนี้
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1 min-w-0">
                  <Link2 className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                  <input
                    id="replay-link"
                    readOnly
                    value={portalPath}
                    onFocus={(e) => e.currentTarget.select()}
                    className={`${brandInputClass} h-12 pl-11 font-mono text-sm bg-slate-50 truncate`}
                  />
                </div>
                <div className="grid grid-cols-2 sm:flex gap-2 shrink-0">
                  <BrandButton
                    variant={copied ? 'success' : 'secondary'}
                    size="md"
                    icon={copied ? Check : Copy}
                    onClick={copyPortalLink}
                    className="h-12 whitespace-nowrap sm:min-w-28"
                  >
                    {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
                  </BrandButton>
                  <a
                    href={portalPath}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`${brandButtonVariants({ variant: 'secondary', size: 'md' })} h-12 whitespace-nowrap`}
                  >
                    <ExternalLink />
                    เปิดดู
                  </a>
                </div>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed text-pretty">
                ไม่มีลิงก์จากหน้าอื่นของระบบ ส่งลิงก์นี้ให้ผู้ลงทะเบียนเอง เข้าได้เฉพาะสมาชิกสถานะปกติที่ลงการประชุมหลักของรอบนี้
              </p>
            </div>
          </div>
        )}
      </BrandCard>

      {/* รายการวิดีโอ + ตัวกรองตามรายการของการประชุม */}
      <BrandCard title="รายการวิดีโอ" icon={MonitorPlay} bodyClassName="p-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-100 bg-slate-50/60">
          <div className="min-w-0 space-y-1.5">
            <div className="text-xs font-bold text-slate-600">กรองตามรายการของการประชุม</div>
            <Segmented options={filterOptions} value={programFilter} onChange={setProgramFilter} />
          </div>
          <span className="text-xs font-semibold text-slate-500 md:text-right">เรียงตามลำดับที่แสดงในหน้ารับชม</span>
        </div>

        {activeProgram && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 sm:px-5 py-2.5 border-b border-slate-100 text-xs text-slate-600">
            <span className="font-extrabold text-slate-900">{activeProgram.label}</span>
            {activeProgram.dateText && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                {activeProgram.dateText}
              </span>
            )}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-sm font-semibold text-slate-500" role="status">
            <Loader2 className="w-5 h-5 animate-spin text-brand-600" aria-hidden="true" />
            กำลังโหลดรายการวิดีโอ
          </div>
        ) : loadError ? (
          <div className="p-4 sm:p-5 space-y-3">
            <BrandAlert type="error">{loadError}</BrandAlert>
            <BrandButton variant="secondary" size="md" icon={RotateCw} onClick={() => loadVideos(activeMeetingId)}>
              ลองอีกครั้ง
            </BrandButton>
          </div>
        ) : visibleVideos.length === 0 ? (
          <EmptyState
            icon={MonitorPlay}
            title={activeProgram ? `ยังไม่มีวิดีโอของ${activeProgram.label}` : 'ยังไม่มีวิดีโอของการประชุมนี้'}
            description="เพิ่มลิงก์วิดีโอจาก YouTube, Vimeo หรือ Google Drive"
            action={
              <BrandButton variant="cta" size="md" icon={PlusCircle} onClick={addVideo}>
                เพิ่มวิดีโอ
              </BrandButton>
            }
          />
        ) : (
          <ol className="divide-y divide-slate-100">
            {visibleVideos.map((v, i) => (
              <VideoRow
                key={v.id}
                video={v}
                index={i}
                total={visibleVideos.length}
                program={programOf(v.programId)}
                showProgram={programFilter === ALL_PROGRAMS}
                busy={busyId !== null}
                onToggle={(checked) => togglePublished(v, checked)}
                onMove={(d) => move(i, d)}
                onEdit={() => setEditing(v)}
                onDelete={() => setDeleting(v)}
              />
            ))}
          </ol>
        )}
      </BrandCard>

      <VideoFormModal
        key={editing ? editing.id || 'new' : 'closed'}
        video={editing}
        programs={programs}
        meetingName={meeting?.titleTh ?? ''}
        sessions={sessions}
        onClose={() => setEditing(null)}
        onSave={saveVideo}
      />
      <DeleteVideoModal
        video={deleting}
        onClose={() => setDeleting(null)}
        deleting={deleting !== null && busyId === deleting.id}
        onConfirm={() => deleting && deleteVideo(deleting)}
      />
    </div>
  );
}

/* ─── แถววิดีโอ ─────────────────────────────────────────────────────── */

function VideoRow({
  video: v,
  index,
  total,
  program,
  showProgram,
  busy,
  onToggle,
  onMove,
  onEdit,
  onDelete,
}: {
  video: ReplayVideo;
  index: number;
  total: number;
  program?: ReplayProgram;
  showProgram: boolean;
  busy: boolean;
  onToggle: (checked: boolean) => void;
  onMove: (delta: -1 | 1) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const source = detectVideoSource(v.videoUrl);
  return (
    <li className={`flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 px-4 sm:px-5 py-4 ${v.published ? '' : 'bg-slate-50/70'}`}>
      <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
        <span className="w-6 text-center text-sm font-black text-slate-400 tabular-nums shrink-0">{index + 1}</span>
        <div
          className={`relative w-28 sm:w-36 aspect-video shrink-0 rounded-xl flex items-center justify-center ${v.published ? 'bg-brand-500' : 'bg-slate-300'}`}
          aria-hidden="true"
        >
          <Play className="w-7 h-7 text-white fill-white/90" />
          {v.duration && (
            <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded-md bg-slate-950/75 text-white text-[10px] font-bold tabular-nums">
              {v.duration}
            </span>
          )}
        </div>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {showProgram && (
              <BrandBadge tone="sky">
                <Layers /> {program?.label ?? 'ไม่ระบุรายการ'}
              </BrandBadge>
            )}
            {v.session && <BrandBadge tone="brand">{v.session}</BrandBadge>}
            {v.published ? (
              <BrandBadge tone="success">
                <Eye /> แสดงอยู่
              </BrandBadge>
            ) : (
              <BrandBadge tone="neutral">
                <EyeOff /> ซ่อนไว้
              </BrandBadge>
            )}
            {v.videoUrl ? (
              <BrandBadge tone={source === 'unknown' ? 'warning' : 'neutral'}>{VIDEO_SOURCE_LABEL[source]}</BrandBadge>
            ) : (
              <BrandBadge tone="warning">ยังไม่ใส่ลิงก์</BrandBadge>
            )}
          </div>
          <h3 className="font-extrabold text-slate-900 leading-snug text-pretty">{v.title}</h3>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500 font-medium">
            {v.speaker && (
              <span className="inline-flex items-center gap-1">
                <UserRound className="w-3.5 h-3.5" aria-hidden="true" />
                {v.speaker}
              </span>
            )}
            {v.recordedDate && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
                {formatThaiDate(v.recordedDate)}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-1.5 pl-9 sm:pl-0 shrink-0">
        <BrandSwitch checked={v.published} onChange={busy ? undefined : onToggle} label={v.published ? `ซ่อน ${v.title}` : `แสดง ${v.title}`} />
        <span className="w-px h-6 bg-slate-200 mx-1" aria-hidden="true" />
        <IconBtn icon={ArrowUp} label="เลื่อนขึ้น" onClick={() => onMove(-1)} disabled={busy || index === 0} />
        <IconBtn icon={ArrowDown} label="เลื่อนลง" onClick={() => onMove(1)} disabled={busy || index === total - 1} />
        <IconBtn icon={Pencil} label="แก้ไข" tone="blue" onClick={onEdit} disabled={busy} />
        <IconBtn icon={Trash2} label="ลบ" tone="rose" onClick={onDelete} disabled={busy} />
      </div>
    </li>
  );
}

/* ─── หน้าต่างเพิ่ม/แก้ไขวิดีโอ ─────────────────────────────────────────── */

function VideoFormModal({
  video,
  programs,
  meetingName,
  sessions,
  onClose,
  onSave,
}: {
  video: ReplayVideo | null;
  programs: ReplayProgram[];
  meetingName: string;
  sessions: string[];
  onClose: () => void;
  onSave: (video: ReplayVideo) => Promise<string | null>;
}) {
  const [form, setForm] = useState<ReplayVideo>(video ?? emptyReplayVideo());
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (video) {
      setForm(video);
      setError('');
      setSaving(false);
    }
  }, [video]);

  if (!video) return null;

  const set = <K extends keyof ReplayVideo>(key: K, value: ReplayVideo[K]) => setForm((f) => ({ ...f, [key]: value }));
  const source = detectVideoSource(form.videoUrl);
  const embed = toEmbedUrl(form.videoUrl);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.programId) return setError('กรุณาเลือกรายการของการประชุม');
    if (!form.title.trim()) return setError('กรุณากรอกชื่อวิดีโอ');
    if (!form.videoUrl.trim()) return setError('กรุณาวางลิงก์วิดีโอ');
    if (!embed) return setError('ลิงก์นี้ฝังในหน้ารับชมไม่ได้ กรุณาใช้ลิงก์ YouTube, Vimeo หรือ Google Drive');
    setSaving(true);
    setError('');
    const problem = await onSave({ ...form, title: form.title.trim(), videoUrl: form.videoUrl.trim() });
    setSaving(false);
    if (problem) setError(problem);
  };

  return (
    <BrandModal
      isOpen
      title={video.id ? 'แก้ไขวิดีโอ' : 'เพิ่มวิดีโอ'}
      subtitle={meetingName}
      icon={video.id ? Pencil : PlusCircle}
      onClose={onClose}
      footer={
        <>
          <BrandButton variant="secondary" size="md" onClick={onClose}>
            ยกเลิก
          </BrandButton>
          <BrandButton variant="cta" size="md" icon={Save} type="submit" form="replay-video-form" loading={saving}>
            {video.id ? 'บันทึกการแก้ไข' : 'เพิ่มวิดีโอ'}
          </BrandButton>
        </>
      }
    >
      <form id="replay-video-form" onSubmit={submit} noValidate className="space-y-4">
        {error && <BrandAlert type="error">{error}</BrandAlert>}

        {/* รายการของการประชุม: ปุ่มเลือกแทนดรอปดาวน์ เพราะมีไม่กี่รายการและเห็นครบในครั้งเดียว */}
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-bold text-slate-700">
            รายการของการประชุม<span className="text-rose-600">&nbsp;*</span>
          </legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {programs.map((p) => {
              const active = form.programId === p.id;
              return (
                <label
                  key={p.id}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                    active ? 'border-brand-600 bg-brand-50 ring-2 ring-brand-600/15' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="radio"
                    name="replay-program"
                    value={p.id}
                    checked={active}
                    onChange={() => set('programId', p.id)}
                    className="mt-1 w-4 h-4 accent-brand-600 cursor-pointer"
                  />
                  <span className="min-w-0">
                    <span className={`block text-sm font-extrabold leading-tight ${active ? 'text-brand-700' : 'text-slate-900'}`}>{p.label}</span>
                    {p.dateText && <span className="block text-xs text-slate-500 mt-0.5">{p.dateText}</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <Field label="ลิงก์วิดีโอ" required hint="วางลิงก์จาก YouTube, Vimeo หรือ Google Drive ที่ตั้งค่าให้ผู้มีลิงก์ดูได้">
          <input
            type="url"
            value={form.videoUrl}
            onChange={(e) => set('videoUrl', e.target.value)}
            placeholder="https://www.youtube.com/watch?v=..."
            className={`${brandInputClass} font-mono text-sm`}
          />
        </Field>
        {form.videoUrl.trim() && (
          <div className="rounded-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
              <span>ตัวอย่างที่ผู้ชมจะเห็น</span>
              <BrandBadge tone={embed ? 'sky' : 'warning'}>{VIDEO_SOURCE_LABEL[source]}</BrandBadge>
            </div>
            {embed ? (
              <iframe src={embed} title="ตัวอย่างวิดีโอ" className="w-full aspect-video bg-slate-900" allow="encrypted-media; picture-in-picture; fullscreen" />
            ) : (
              <p className="px-3.5 py-6 text-center text-sm text-amber-800 bg-amber-50">ลิงก์นี้ฝังในหน้ารับชมไม่ได้</p>
            )}
          </div>
        )}

        <Field label="ชื่อวิดีโอ" required>
          <input value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="เช่น หัวข้อบรรยาย" className={brandInputClass} />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="วิทยากร">
            <input value={form.speaker} onChange={(e) => set('speaker', e.target.value)} className={brandInputClass} />
          </Field>
          <Field label="ช่วงของงาน" hint="ใช้จัดกลุ่มในหน้ารับชม">
            <input
              value={form.session}
              onChange={(e) => set('session', e.target.value)}
              list="replay-session-options"
              placeholder="เช่น Main วันที่ 1"
              className={brandInputClass}
            />
            <datalist id="replay-session-options">
              {sessions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
          <Field label="วันที่บันทึก">
            <input type="date" value={form.recordedDate} onChange={(e) => set('recordedDate', e.target.value)} className={brandInputClass} />
          </Field>
          <Field label="ความยาว">
            <div className="relative">
              <Clock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
              <input value={form.duration} onChange={(e) => set('duration', e.target.value)} placeholder="เช่น 45:30" className={`${brandInputClass} pl-10 tabular-nums`} />
            </div>
          </Field>
        </div>

        <Field label="คำอธิบาย">
          <textarea value={form.description} onChange={(e) => set('description', e.target.value)} rows={3} className={`${brandInputClass} leading-relaxed`} />
        </Field>

        <div className="flex items-center justify-between gap-4 p-4 rounded-2xl border border-slate-200 bg-slate-50">
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-slate-900">แสดงในหน้ารับชม</div>
            <div className="text-xs text-slate-500 leading-relaxed">ปิดไว้ก่อนได้ ถ้ายังไม่พร้อมให้ผู้ลงทะเบียนเห็น</div>
          </div>
          <BrandSwitch checked={form.published} onChange={(v) => set('published', v)} label="แสดงในหน้ารับชม" />
        </div>
      </form>
    </BrandModal>
  );
}

function DeleteVideoModal({
  video,
  deleting,
  onClose,
  onConfirm,
}: {
  video: ReplayVideo | null;
  deleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  if (!video) return null;
  return (
    <BrandModal
      isOpen
      className="max-w-lg"
      title="ลบวิดีโอ"
      icon={Trash2}
      onClose={onClose}
      footer={
        <>
          <BrandButton variant="secondary" size="md" onClick={onClose}>
            ยกเลิก
          </BrandButton>
          <BrandButton variant="danger" size="md" icon={Trash2} onClick={onConfirm} loading={deleting}>
            ลบวิดีโอ
          </BrandButton>
        </>
      }
    >
      <p className="text-sm text-slate-700 leading-relaxed text-pretty">
        ลบ <strong className="text-slate-900">{video.title}</strong> ออกจากหน้ารับชม ผู้ลงทะเบียนจะดูวิดีโอนี้ไม่ได้อีก
        ถ้าแค่ต้องการซ่อนชั่วคราว ให้ปิดสวิตช์แสดงในหน้ารับชมแทน
      </p>
    </BrandModal>
  );
}
