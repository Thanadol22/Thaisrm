'use client';

/**
 * หน้ารับชมวิดีโอย้อนหลังของการประชุมหนึ่งรอบ
 * ยังไม่เข้าสู่ระบบ: เห็นชื่องานกับหน้าต่างเข้าสู่ระบบ (รายการวิดีโอโหลดหลังเข้าสู่ระบบเท่านั้น)
 * เข้าสู่ระบบแล้ว: ตัวเล่นวิดีโอ + รายการวิดีโอจัดกลุ่มตามช่วงของงาน
 * สิทธิ์ตรวจที่เซิร์ฟเวอร์ทุกครั้งที่โหลดรายการ (ดู lib/services/replayVideoService.ts)
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock, ListVideo, Loader2, Lock, LogIn, LogOut, MonitorPlay, Play, RotateCw, Search, UserRound } from 'lucide-react';
import { TsrmLogo } from '@/components/TsrmLogo';
import { BrandAlert, BrandBadge, BrandButton, BrandCard, BrandHeader, BrandPage, brandInputClass } from '@/components/ui/brand';
import { ReplayLoginModal } from '@/components/replay/ReplayLoginModal';
import { groupBySession, toEmbedUrl, toThumbnailUrl, type ReplayVideo } from '@/lib/replayVideos';

/** ภาพตัวอย่างในรายการวิดีโอ: ภาพจากคลิปจริง ถ้าไม่มีหรือโหลดไม่ได้ใช้กรอบสีชมพู */
function VideoThumb({ video, active }: { video: ReplayVideo; active: boolean }) {
  const src = toThumbnailUrl(video.videoUrl);
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;
  return (
    <span
      className={`relative w-24 aspect-video shrink-0 overflow-hidden rounded-lg flex items-center justify-center ${
        active ? 'bg-brand-600' : 'bg-brand-400'
      } ${active && showImage ? 'ring-2 ring-brand-600' : ''}`}
      aria-hidden="true"
    >
      {showImage && (
        // eslint-disable-next-line @next/next/no-img-element -- ภาพจาก Drive/YouTube โดยตรง ไม่ผ่านตัวปรับภาพของ Next
        <img
          src={src!}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}
      <Play className={`relative w-5 h-5 text-white fill-white/90 ${showImage ? 'drop-shadow-md' : ''}`} />
      {video.duration && <DurationTag value={video.duration} />}
    </span>
  );
}

interface Viewer {
  email: string;
  name: string;
}

type Phase = 'checking' | 'locked' | 'ready' | 'error';

export function ReplayPortal({ meetingId, meetingName }: { meetingId: string; meetingName: string }) {
  const apiBase = `/api/replay/${encodeURIComponent(meetingId)}`;
  const [phase, setPhase] = useState<Phase>('checking');
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [videos, setVideos] = useState<ReplayVideo[]>([]);
  const [loginOpen, setLoginOpen] = useState(false);
  const [notice, setNotice] = useState('');

  const loadVideos = useCallback(async () => {
    setPhase('checking');
    try {
      const res = await fetch(`${apiBase}/videos`, { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setViewer(null);
        setVideos([]);
        setPhase('locked');
        setLoginOpen(true);
        return;
      }
      if (!res.ok || !data.success) throw new Error(data.message);
      setViewer(data.viewer);
      setVideos(data.videos);
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, [apiBase]);

  useEffect(() => {
    loadVideos();
  }, [loadVideos]);

  const logout = async () => {
    await fetch(`${apiBase}/logout`, { method: 'POST' }).catch(() => {});
    setViewer(null);
    setVideos([]);
    setNotice('ออกจากระบบแล้ว');
    setPhase('locked');
  };

  return (
    <BrandPage className="flex flex-col">
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        <BrandHeader
          icon={MonitorPlay}
          eyebrow={
            <span className="inline-flex items-center gap-2">
              <TsrmLogo className="w-6 h-6 rounded-lg p-0.5 shadow-none" />
              สมาคมเวชศาสตร์การเจริญพันธุ์ไทย · วิดีโอย้อนหลัง
            </span>
          }
          title={meetingName}
          description={
            phase === 'ready'
              ? `ทั้งหมด ${videos.length} วิดีโอ สำหรับสมาชิกที่ลงทะเบียนการประชุมนี้`
              : 'สำหรับสมาชิกสถานะปกติที่ลงทะเบียนการประชุมหลักของการประชุมนี้'
          }
          actions={
            viewer ? (
              <>
                <span className="hidden md:inline-flex items-center gap-1.5 text-sm font-semibold text-white/90 max-w-64 min-w-0" title={viewer.email}>
                  <UserRound className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{viewer.email}</span>
                </span>
                <BrandButton variant="glass" size="md" icon={LogOut} onClick={logout}>
                  ออกจากระบบ
                </BrandButton>
              </>
            ) : phase === 'locked' ? (
              <BrandButton variant="glass" size="md" icon={LogIn} onClick={() => setLoginOpen(true)}>
                เข้าสู่ระบบ
              </BrandButton>
            ) : null
          }
        />

        {phase === 'checking' && (
          <div className="flex items-center justify-center gap-2 py-16 text-sm font-semibold text-slate-500" role="status">
            <Loader2 className="w-5 h-5 animate-spin text-brand-600" aria-hidden="true" />
            กำลังโหลด
          </div>
        )}
        {phase === 'error' && (
          <div className="space-y-3 max-w-xl">
            <BrandAlert type="error">โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง</BrandAlert>
            <BrandButton variant="secondary" size="md" icon={RotateCw} onClick={loadVideos}>
              ลองอีกครั้ง
            </BrandButton>
          </div>
        )}
        {phase === 'locked' && (
          <>
            {notice && <BrandAlert type="success">{notice}</BrandAlert>}
            <LockedNotice onLogin={() => setLoginOpen(true)} />
          </>
        )}
        {phase === 'ready' && <ReplayLibrary videos={videos} />}
      </main>

      <footer className="py-6 text-center text-xs text-slate-500 font-medium">
        สมาคมเวชศาสตร์การเจริญพันธุ์ไทย © {new Date().getFullYear()} · วิดีโอสำหรับสมาชิกที่ลงทะเบียนเท่านั้น กรุณาไม่เผยแพร่ต่อ
      </footer>

      <ReplayLoginModal
        isOpen={loginOpen && phase === 'locked'}
        meetingId={meetingId}
        meetingName={meetingName}
        onClose={() => setLoginOpen(false)}
        onLoggedIn={() => {
          setLoginOpen(false);
          setNotice('');
          loadVideos();
        }}
      />
    </BrandPage>
  );
}

/* ─── ยังไม่เข้าสู่ระบบ ─────────────────────────────────────────────── */

function LockedNotice({ onLogin }: { onLogin: () => void }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-4 p-5 sm:p-6 rounded-3xl bg-white border border-slate-200 shadow-sm">
      <div className="w-12 h-12 rounded-2xl bg-brand-50 border border-brand-100 flex items-center justify-center shrink-0">
        <Lock className="w-6 h-6 text-brand-600" aria-hidden="true" />
      </div>
      <div className="flex-1 min-w-0 space-y-1">
        <h2 className="text-lg font-extrabold text-slate-900 leading-tight">เข้าสู่ระบบเพื่อรับชม</h2>
        <p className="text-sm text-slate-600 leading-relaxed text-pretty">สำหรับสมาชิกสถานะปกติที่ลงทะเบียนการประชุมหลัก ใช้อีเมลในบัญชีสมาชิกของท่าน ระบบจะส่งรหัส 6 หลักไปที่อีเมล</p>
      </div>
      <BrandButton variant="cta" size="lg" icon={LogIn} onClick={onLogin} className="sm:shrink-0">
        เข้าสู่ระบบ
      </BrandButton>
    </div>
  );
}

/* ─── เข้าสู่ระบบแล้ว: ตัวเล่น + รายการ ─────────────────────────────────── */

function ReplayLibrary({ videos }: { videos: ReplayVideo[] }) {
  const [currentId, setCurrentId] = useState(videos[0]?.id ?? '');
  const [query, setQuery] = useState('');
  const current = videos.find((v) => v.id === currentId) ?? videos[0];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter((v) => [v.title, v.speaker, v.session].some((s) => s.toLowerCase().includes(q)));
  }, [videos, query]);
  const groups = groupBySession(filtered);

  if (!current) {
    return (
      <BrandCard>
        <div className="py-10 text-center space-y-2">
          <MonitorPlay className="w-10 h-10 mx-auto text-slate-300" aria-hidden="true" />
          <p className="font-bold text-slate-700">ยังไม่มีวิดีโอย้อนหลังของการประชุมนี้</p>
          <p className="text-sm text-slate-500">สมาคมฯ จะเพิ่มวิดีโอหลังจบงาน กรุณากลับมาอีกครั้ง</p>
        </div>
      </BrandCard>
    );
  }

  const embed = toEmbedUrl(current.videoUrl);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] items-start">
      {/* ตัวเล่น */}
      <section className="space-y-4 lg:sticky lg:top-6" aria-label="กำลังเล่น">
        <div className="rounded-3xl overflow-hidden bg-slate-950 shadow-xl aspect-video">
          {embed ? (
            <iframe
              key={current.id}
              src={embed}
              title={current.title}
              className="w-full h-full"
              allow="encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-center px-6 bg-brand-500">
              <span className="w-16 h-16 rounded-full glass-on-color flex items-center justify-center">
                <Play className="w-8 h-8 text-white fill-white" aria-hidden="true" />
              </span>
              <p className="text-white font-bold">วิดีโอนี้ยังเปิดดูไม่ได้ กรุณาติดต่อสมาคมฯ</p>
            </div>
          )}
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {current.session && <BrandBadge tone="brand">{current.session}</BrandBadge>}
            {current.duration && (
              <BrandBadge tone="neutral">
                <Clock /> {current.duration}
              </BrandBadge>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 leading-tight text-balance">{current.title}</h2>
          {current.speaker && (
            <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600">
              <UserRound className="w-4 h-4" aria-hidden="true" />
              {current.speaker}
            </p>
          )}
          {current.description && <p className="text-sm text-slate-600 leading-relaxed text-pretty whitespace-pre-line">{current.description}</p>}
        </div>
      </section>

      {/* รายการวิดีโอ */}
      <BrandCard title="รายการวิดีโอ" icon={ListVideo} bodyClassName="p-0">
        <div className="p-3 border-b border-slate-100">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นหาหัวข้อหรือวิทยากร"
              aria-label="ค้นหาวิดีโอ"
              className={`${brandInputClass} pl-10`}
            />
          </div>
        </div>
        {groups.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-500">ไม่พบวิดีโอที่ตรงกับคำค้นหา</p>
        ) : (
          <div className="max-h-none lg:max-h-[calc(100dvh-12rem)] lg:overflow-y-auto">
            {groups.map((g) => (
              <section key={g.session} aria-label={g.session}>
                <h3 className="sticky top-0 z-10 px-4 py-2 bg-slate-50 border-y border-slate-100 text-xs font-extrabold text-slate-600">
                  {g.session}
                </h3>
                <ul>
                  {g.videos.map((v) => {
                    const active = v.id === current.id;
                    return (
                      <li key={v.id}>
                        <button
                          type="button"
                          onClick={() => setCurrentId(v.id)}
                          aria-current={active ? 'true' : undefined}
                          className={`w-full flex items-start gap-3 px-4 py-3 text-left transition cursor-pointer focus-visible:outline-2 focus-visible:outline-brand-600 focus-visible:-outline-offset-2 ${
                            active ? 'bg-brand-50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <VideoThumb video={v} active={active} />
                          <span className="min-w-0 space-y-0.5">
                            {active && <span className="block text-[11px] font-black text-brand-600">กำลังเล่น</span>}
                            <span className={`block text-sm font-bold leading-snug text-pretty ${active ? 'text-brand-700' : 'text-slate-900'}`}>
                              {v.title}
                            </span>
                            {v.speaker && <span className="block text-xs text-slate-500">{v.speaker}</span>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </BrandCard>
    </div>
  );
}

function DurationTag({ value }: { value: string }) {
  return <span className="absolute bottom-1.5 right-1.5 px-1 py-px rounded-md bg-slate-950/75 text-white text-[10px] font-bold tabular-nums">{value}</span>;
}
