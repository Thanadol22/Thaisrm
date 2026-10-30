import { NextRequest, NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { listEmailPreviews, renderEmailPreview } from '@/lib/services/emailPreviewCatalog';

export const dynamic = 'force-dynamic';

// GET /api/email/previews          - รายการอีเมลทุกฉบับของระบบ
// GET /api/email/previews?id=<id>  - หัวข้อและเนื้อหาตัวอย่าง (ข้อมูลสมมติ)
export async function GET(req: NextRequest) {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const id = new URL(req.url).searchParams.get('id');
    if (!id) return NextResponse.json({ success: true, data: listEmailPreviews() });

    const preview = await renderEmailPreview(id);
    if (!preview) return NextResponse.json({ success: false, error: 'ไม่พบตัวอย่างอีเมลนี้' }, { status: 404 });
    return NextResponse.json({ success: true, data: preview });
  } catch (error) {
    console.error('API /api/email/previews GET error:', error);
    return NextResponse.json({ success: false, error: 'สร้างตัวอย่างอีเมลไม่สำเร็จ' }, { status: 500 });
  }
}
