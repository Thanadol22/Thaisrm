import { NextRequest, NextResponse } from 'next/server';
import { clearReplayCookie } from '@/lib/security/replaySession';
import { decodeMeetingParam } from '@/lib/replayVideos';

export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ meetingId: string }> };

// POST /api/replay/[meetingId]/logout - ออกจากหน้ารับชมของรอบนี้
export async function POST(_req: NextRequest, { params }: Ctx) {
  const res = NextResponse.json({ success: true });
  clearReplayCookie(res, decodeMeetingParam((await params).meetingId));
  return res;
}
