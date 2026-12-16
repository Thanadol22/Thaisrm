import type { Metadata } from 'next';
import { AccountPortal } from '@/components/account/AccountPortal';
import { MaintenanceClosedPage } from '@/components/MaintenanceBanner';
import { PUBLIC_EDITING_CLOSED } from '@/lib/publicEditing';

export const metadata: Metadata = {
  title: 'TSRM | บัญชีของฉัน',
};

export default function AccountPage() {
  // ช่วงปิดปรับปรุง: ปิดหน้าบัญชีที่ใช้แก้ไขข้อมูลสมาชิกและแนบสลิปของบริษัท
  if (PUBLIC_EDITING_CLOSED) return <MaintenanceClosedPage />;
  return <AccountPortal />;
}
