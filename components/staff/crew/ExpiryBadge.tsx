import Badge from '../Badge';
import type { DocumentStatus } from '@/lib/domain/documents';

/* How near a crew document is to running out, in words: red "Expired", amber "Expires in 12 days",
   green "Valid". No expiry date, no badge. */

export function expiryLabel(s: DocumentStatus): string | null {
  if (s.status === 'expired') return 'Expired';
  if (s.status === 'soon') return s.days === 0 ? 'Expires today' : s.days === 1 ? 'Expires tomorrow' : `Expires in ${s.days} days`;
  if (s.status === 'ok') return 'Valid';
  return null;
}

export default function ExpiryBadge({ status }: { status: DocumentStatus }) {
  const label = expiryLabel(status);
  if (!label) return null;
  const tone = status.status === 'expired' ? 'danger' : status.status === 'soon' ? 'warning' : 'success';
  return <Badge tone={tone}>{label}</Badge>;
}
