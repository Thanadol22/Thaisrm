import { NextRequest, NextResponse } from 'next/server';
import { withAdminAudit } from '@/lib/services/adminAuditService';
import { resendLoggedEmail } from '@/lib/email';
import { listEmailLogs, EmailLogStatus } from '@/lib/services/emailLog';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { BULK_EMAIL_BATCH_SIZE, runBulkSend } from '@/lib/services/bulkEmailSender';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const status = (searchParams.get('status') || 'all') as EmailLogStatus | 'all';
    const query = searchParams.get('q') || undefined;
    const days = Number(searchParams.get('days')) || 30;

    const data = await listEmailLogs({ status, query, days });
    return NextResponse.json({ success: true, data });
  } catch (error: any) {
    console.error('API /api/email/logs GET error:', error);
    return NextResponse.json({ success: false, error: error?.message || 'โหลดประวัติการส่งอีเมลไม่สำเร็จ' }, { status: 500 });
  }
}

// ส่งซ้ำอีเมลที่ส่งไม่สำเร็จ: body { ids: string[] }
async function handlePOST(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === 'string') : [];
    if (ids.length === 0) {
      return NextResponse.json({ success: false, error: 'ไม่ได้เลือกอีเมลที่จะส่งซ้ำ' }, { status: 400 });
    }

    // ส่งไม่เกินเพดานโควตา และไม่เกิน 1 ชุดต่อคำขอ ฉบับที่ยังไม่ได้ส่งยังอยู่ในรายการส่งไม่สำเร็จ กดส่งซ้ำต่อได้
    // ไม่ resumable: ฉบับที่โดนจำกัดอีกครั้งยังเก็บเนื้อหาเดิมไว้ให้ส่งซ้ำได้
    const unique = [...new Set(ids)];
    const summary = await runBulkSend(unique.slice(0, BULK_EMAIL_BATCH_SIZE), async (id) => {
      const result = await resendLoggedEmail(id);
      return { ok: result.success && !result.fallback, error: result.error, rateLimited: result.rateLimited };
    });
    const errors = summary.failed.map((f) => f.error);
    const notSent = summary.deferred.length + Math.max(0, unique.length - BULK_EMAIL_BATCH_SIZE);
    if (notSent > 0) {
      errors.push(`ยังไม่ได้ส่ง ${notSent} ฉบับ ${summary.message || 'กรุณากดส่งซ้ำอีกครั้งเพื่อส่งต่อ'}`);
    }

    return NextResponse.json({ success: true, data: { sent: summary.sent.length, failed: summary.failed.length, notSent, errors } });
  } catch (error: any) {
    console.error('API /api/email/logs POST error:', error);
    return NextResponse.json({ success: false, error: error?.message || 'ส่งซ้ำไม่สำเร็จ' }, { status: 500 });
  }
}

export const POST = withAdminAudit(handlePOST, { target: 'email', action: 'send' });
