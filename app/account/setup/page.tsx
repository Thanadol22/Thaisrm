import type { Metadata } from 'next';
import { AccountPortal } from '@/components/account/AccountPortal';

export const metadata: Metadata = {
  title: 'TSRM | ตั้งรหัสผ่าน',
};

// ลิงก์สำหรับตั้งรหัสผ่านครั้งแรก: อีเมล → รหัสยืนยันทางอีเมล → ตั้งรหัสผ่าน
export default function AccountSetupPage() {
  return <AccountPortal entry="setup" />;
}
