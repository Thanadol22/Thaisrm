import type { Metadata } from 'next';
import { PrivacyPolicyView } from '@/components/privacy/PrivacyPolicyView';

export const metadata: Metadata = {
  title: 'TSRM | นโยบายความเป็นส่วนตัว',
};

export default function PrivacyPage() {
  return <PrivacyPolicyView />;
}
