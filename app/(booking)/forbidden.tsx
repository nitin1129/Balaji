import type { Metadata } from 'next';
import ForbiddenView from '@/components/auth/ForbiddenView';

export const metadata: Metadata = { title: 'Not your page · Bus Radio', robots: { index: false } };

/** requireRole() sends someone here when they are signed in but the page (say /account) is for another role. */
export default function Forbidden() {
  return <ForbiddenView />;
}
