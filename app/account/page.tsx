import type { Metadata } from 'next';
import { AccountPortal } from '@/components/account/AccountPortal';

export const metadata: Metadata = {
  title: 'TSRM | บัญชีของฉัน',
};

export default function AccountPage() {
  return <AccountPortal />;
}
