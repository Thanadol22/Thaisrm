import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { getClientIp, checkRateLimit } from '@/lib/security/rateLimiter';
import { PUBLIC_EDITING_CLOSED, PUBLIC_EDITING_CLOSED_MESSAGE } from '@/lib/publicEditing';

export const dynamic = 'force-dynamic';

// ขนาดไฟล์สูงสุดที่อนุญาต: 10 MB
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

// MIME types ที่อนุญาต
const ALLOWED_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'application/pdf',
];

// โฟลเดอร์ที่ผู้ใช้ทั่วไปอัปโหลดได้ (สลิป รูปโปรไฟล์ เอกสารสมัครสมาชิก)
const PUBLIC_UPLOAD_FOLDERS = new Set(['slips', 'avatars', 'documents']);

export async function POST(request: NextRequest): Promise<NextResponse> {
  // นอก production (dev ในเครื่อง) ห้ามอัปโหลดเข้า Blob store ของเว็บจริง เว้นแต่ตั้ง ALLOW_REAL_BLOB_IN_DEV=true อย่างจงใจ
  if (process.env.NODE_ENV !== 'production' && process.env.ALLOW_REAL_BLOB_IN_DEV !== 'true') {
    console.warn('[DEV BLOB GUARD] Blocked upload to production Blob store outside production');
    return NextResponse.json(
      { error: 'ปิดการอัปโหลดไฟล์ในโหมดทดสอบ เพื่อไม่ให้ไฟล์เข้าไปในระบบจริง' },
      { status: 503 }
    );
  }

  // ─── Rate Limiting (สูงสุด 30 คำขอ / 1 นาที ต่อ IP) ──────────────────────
  const clientIp = getClientIp(request);
  const rateLimitRes = checkRateLimit(`upload_blob:${clientIp}`, {
    maxRequests: 30,
    windowSeconds: 60,
    banDurationSeconds: 300,
    maxViolationsBeforeBan: 3,
  });

  if (!rateLimitRes.success) {
    return NextResponse.json(
      { error: 'มีการอัปโหลดไฟล์ถี่เกินไป กรุณารอสักครู่แล้วลองใหม่' },
      { status: 429, headers: { 'Retry-After': String(rateLimitRes.retryAfterSeconds) } }
    );
  }

  // ─── Source Tracking ─────────────────────────────────────────────────
  // ระบุผู้ส่ง: แอดมิน หรือผู้ลงทะเบียนทั่วไป
  const adminSession = getAdminSessionFromRequest(request);
  const uploaderIdentifier = adminSession ? 'admin' : 'guest_or_applicant';
  // ─────────────────────────────────────────────────────────────────────

  const body = (await request.json()) as HandleUploadBody;

  try {
    if (!process.env.BLOB_READ_WRITE_TOKEN) {
      console.warn('BLOB_READ_WRITE_TOKEN is not configured in environment variables.');
    }

    const jsonResponse = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        // ตรวจสอบขนาดไฟล์จาก Content-Length (ถ้ามี)
        const contentLength = request.headers.get('content-length');
        if (contentLength && parseInt(contentLength, 10) > MAX_FILE_SIZE_BYTES) {
          throw new Error('ขนาดไฟล์เกินกำหนด (สูงสุด 10 MB)');
        }

        // ช่วงปิดปรับปรุง: ผู้ลงทะเบียนอัปโหลดไฟล์ไม่ได้ (แอดมินยังอัปโหลดได้)
        if (PUBLIC_EDITING_CLOSED && !adminSession) {
          throw new Error(PUBLIC_EDITING_CLOSED_MESSAGE);
        }

        // อัปโหลดได้เฉพาะโฟลเดอร์ที่ระบบใช้ / โฟลเดอร์ตารางกิจกรรม (แสดงบนหน้าเว็บ) เฉพาะแอดมิน
        const folder = pathname.split('/')[0];
        if (!PUBLIC_UPLOAD_FOLDERS.has(folder) && !(folder === 'programs' && adminSession)) {
          throw new Error('ปลายทางการอัปโหลดไม่ถูกต้อง');
        }
        if (pathname.includes('..')) {
          throw new Error('ปลายทางการอัปโหลดไม่ถูกต้อง');
        }

        return {
          allowedContentTypes: ALLOWED_CONTENT_TYPES,
          maximumSizeInBytes: MAX_FILE_SIZE_BYTES,
          // ต่อท้ายชื่อไฟล์ด้วยค่าสุ่ม: ลิงก์สลิป/เอกสารเดาไม่ได้จากเวลาและชื่อไฟล์
          addRandomSuffix: true,
          tokenPayload: JSON.stringify({
            uploadedAt: new Date().toISOString(),
            uploadedBy: uploaderIdentifier,
          }),
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        console.log('Blob upload completed:', blob.url);
      },
    });

    return NextResponse.json(jsonResponse);
  } catch (error: any) {
    console.error('Error handling blob upload:', error);
    return NextResponse.json(
      { error: 'ไม่สามารถอัปโหลดไฟล์ได้ กรุณาลองใหม่อีกครั้ง' },
      { status: 400 }
    );
  }
}
