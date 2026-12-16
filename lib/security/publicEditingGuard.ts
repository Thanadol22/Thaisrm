import { NextRequest, NextResponse } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { PUBLIC_EDITING_CLOSED, PUBLIC_EDITING_CLOSED_MESSAGE } from '@/lib/publicEditing';

/** true เมื่อคำขอนี้ต้องถูกปฏิเสธเพราะปิดการแก้ไขข้อมูลฝั่งผู้ลงทะเบียน (แอดมินผ่านได้เสมอ) */
export function isBlockedByPublicEditingClosed(req: NextRequest): boolean {
  return PUBLIC_EDITING_CLOSED && !getAdminSessionFromRequest(req);
}

/**
 * ใส่ไว้บรรทัดแรกของ API ฝั่งผู้ลงทะเบียนที่บันทึกหรือแก้ไขข้อมูล
 * คืน 503 พร้อมข้อความแจ้งเมื่อปิดปรับปรุง หรือ null เมื่อทำต่อได้
 */
export function rejectWhilePublicEditingClosed(req: NextRequest): NextResponse | null {
  if (!isBlockedByPublicEditingClosed(req)) return null;
  return NextResponse.json(
    { success: false, error: PUBLIC_EDITING_CLOSED_MESSAGE, message: PUBLIC_EDITING_CLOSED_MESSAGE, code: 'PUBLIC_EDITING_CLOSED' },
    { status: 503 }
  );
}
