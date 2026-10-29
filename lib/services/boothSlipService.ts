import prisma from '@/lib/prisma';

/**
 * สลิปค่าบูธของบริษัท (ตาราง sponsor_booth_slips)
 * ผูกกับการประชุมที่เปิดอยู่ล่าสุดโดยอัตโนมัติ แอดมินตรวจแล้วอนุมัติหรือตีกลับพร้อมเหตุผล
 */

export type BoothSlipStatus = 'pending' | 'approved' | 'rejected';

export const BOOTH_SLIP_STATUS_LABEL: Record<BoothSlipStatus, string> = {
  pending: 'รอตรวจสอบ',
  approved: 'อนุมัติแล้ว',
  rejected: 'ส่งกลับให้แก้ไข',
};

/** รับเฉพาะไฟล์ที่อัปโหลดผ่านระบบ: Vercel Blob (เว็บจริง) หรือโฟลเดอร์ในเครื่อง (dev) */
export function isUploadedSlipUrl(raw: unknown): boolean {
  const value = String(raw ?? '').trim();
  if (/^\/uploads\/slips\/[\w.-]+$/.test(value)) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.endsWith('.blob.vercel-storage.com') && url.pathname.startsWith('/slips/');
  } catch {
    return false;
  }
}

/** การประชุมที่รับสลิปค่าบูธ: การประชุมที่ยังไม่จบล่าสุด หากไม่มีใช้การประชุมล่าสุด */
export async function currentBoothMeeting() {
  const select = { meeting_id: true, meeting_name: true } as const;
  return (
    (await prisma.meetings.findFirst({ where: { status: { in: ['upcoming', 'ongoing'] } }, orderBy: { meeting_date: 'desc' }, select })) ||
    (await prisma.meetings.findFirst({ orderBy: { meeting_date: 'desc' }, select }))
  );
}

export function serializeBoothSlip(s: {
  id: string;
  sponsor_id: string;
  meeting_id: string;
  slip_url: string;
  status: string;
  rejection_reason: string | null;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  created_at: Date;
  meeting?: { meeting_name: string } | null;
  sponsor?: { name: string; contact_email: string } | null;
}) {
  const status = (['pending', 'approved', 'rejected'].includes(s.status) ? s.status : 'pending') as BoothSlipStatus;
  return {
    id: s.id,
    sponsorId: s.sponsor_id,
    sponsorName: s.sponsor?.name ?? null,
    sponsorEmail: s.sponsor?.contact_email ?? null,
    meetingId: s.meeting_id,
    meetingName: s.meeting?.meeting_name ?? s.meeting_id,
    slipUrl: s.slip_url,
    status,
    statusLabel: BOOTH_SLIP_STATUS_LABEL[status],
    rejectionReason: s.rejection_reason,
    reviewedBy: s.reviewed_by,
    reviewedAt: s.reviewed_at,
    createdAt: s.created_at,
  };
}

export type BoothSlipDto = ReturnType<typeof serializeBoothSlip>;
