import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getMeetingById } from '@/lib/services/meetingService';
import { ReplayPortal } from '@/components/replay/ReplayPortal';
import { decodeMeetingParam } from '@/lib/replayVideos';
import { MaintenanceClosedPage } from '@/components/MaintenanceBanner';
import { PUBLIC_EDITING_CLOSED } from '@/lib/publicEditing';

// หน้ารับชมวิดีโอย้อนหลัง: ไม่มีลิงก์จากหน้าอื่น ผู้ดูแลส่งลิงก์ให้ผู้ลงทะเบียนเอง และไม่ให้เครื่องมือค้นหาเก็บ
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'TSRM | วิดีโอย้อนหลัง',
  robots: { index: false, follow: false },
};

export default async function ReplayPage({ params }: { params: Promise<{ meetingId: string }> }) {
  // ช่วงปิดปรับปรุง: ปิดหน้าดูวิดีโอย้อนหลัง
  if (PUBLIC_EDITING_CLOSED) return <MaintenanceClosedPage />;

  const { meetingId } = await params;
  const meeting = await getMeetingById(decodeMeetingParam(meetingId));
  if (!meeting) notFound();

  return <ReplayPortal meetingId={meeting.meeting_id} meetingName={meeting.meeting_name} />;
}
