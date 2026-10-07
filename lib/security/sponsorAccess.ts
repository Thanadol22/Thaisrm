import { NextRequest } from 'next/server';
import { getAdminSessionFromRequest } from '@/lib/security/adminAuth';
import { extractOtpSessionFromRequest, type OtpSessionPayload } from '@/lib/security/otpSessionAuth';

/**
 * สิทธิ์ทำรายการในนามบริษัท
 * - แอดมิน (cookie แอดมิน) ทำรายการแทนบริษัทใดก็ได้
 * - ตัวแทนบริษัทต้องมีโทเค็นที่ได้หลังยืนยันรหัสผ่านชั่วคราว (header x-session-token / Authorization: Bearer)
 *   และ sponsorId ในโทเค็นต้องตรงกับบริษัทที่ขอทำรายการ
 */
export const SPONSOR_SESSION_EXPIRED_MESSAGE = 'สิทธิ์การเข้าใช้งานของบริษัทหมดอายุ กรุณายืนยันตัวตนด้วยรหัสผ่านชั่วคราวอีกครั้ง';

/** อายุโทเค็นตัวแทนบริษัท (หน้าเว็บตัดการเข้าใช้งานเองเมื่อไม่มีการใช้งาน 5 นาที) */
export const SPONSOR_SESSION_MAX_AGE_SECONDS = 4 * 60 * 60;

export type SponsorAccess =
  | { ok: true; isAdmin: true; session: null }
  | { ok: true; isAdmin: false; session: OtpSessionPayload & { sponsorId: string } }
  | { ok: false };

export function resolveSponsorAccess(req: NextRequest, sponsorId: unknown, bodyToken?: string): SponsorAccess {
  if (getAdminSessionFromRequest(req)) return { ok: true, isAdmin: true, session: null };
  const id = String(sponsorId || '').trim();
  const session = extractOtpSessionFromRequest(req, bodyToken);
  if (!id || !session || session.userType !== 'sponsor' || !session.sponsorId || session.sponsorId !== id) {
    return { ok: false };
  }
  return { ok: true, isAdmin: false, session: session as OtpSessionPayload & { sponsorId: string } };
}
