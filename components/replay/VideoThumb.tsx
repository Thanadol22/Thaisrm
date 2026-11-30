'use client';

import React, { useState } from 'react';
import { Play } from 'lucide-react';
import { toThumbnailUrl } from '@/lib/replayVideos';

/**
 * ภาพตัวอย่างของวิดีโอย้อนหลัง ใช้ร่วมกันทั้งหน้ารับชมและหน้าแอดมิน
 * ภาพจากคลิปจริง (Drive/YouTube) ถ้าไม่มีหรือโหลดไม่ได้ใช้กรอบสีตาม fallbackClass
 */
export function VideoThumb({
  videoUrl,
  duration,
  className,
  fallbackClass,
  iconClass = 'w-5 h-5',
  muted = false,
}: {
  videoUrl: string;
  duration?: string;
  /** ขนาดและมุมโค้ง เช่น w-24 rounded-lg */
  className: string;
  /** สีพื้นเมื่อไม่มีภาพ เช่น bg-brand-400 */
  fallbackClass: string;
  iconClass?: string;
  /** ซีดภาพ (วิดีโอที่ซ่อนอยู่) */
  muted?: boolean;
}) {
  const src = toThumbnailUrl(videoUrl);
  // จำลิงก์ที่โหลดไม่ได้ เปลี่ยนลิงก์แล้วจะลองโหลดใหม่
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = Boolean(src) && failedSrc !== src;
  return (
    <span
      className={`relative aspect-video shrink-0 overflow-hidden flex items-center justify-center ${fallbackClass} ${className}`}
      aria-hidden="true"
    >
      {showImage && (
        // eslint-disable-next-line @next/next/no-img-element -- ภาพจาก Drive/YouTube โดยตรง ไม่ผ่านตัวปรับภาพของ Next
        <img
          src={src!}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailedSrc(src)}
          className={`absolute inset-0 h-full w-full object-cover ${muted ? 'grayscale opacity-60' : ''}`}
        />
      )}
      <Play className={`relative text-white fill-white/90 ${showImage ? 'drop-shadow-md' : ''} ${iconClass}`} />
      {duration && (
        <span className="absolute bottom-1.5 right-1.5 px-1 py-px rounded-md bg-slate-950/75 text-white text-[10px] font-bold tabular-nums">
          {duration}
        </span>
      )}
    </span>
  );
}
