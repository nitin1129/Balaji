import type { SessionUser } from '@/lib/roles';
import { getPublicSettings } from '@/lib/server/settings';
import FooterView from './FooterView';

/** The foot of the booking pages, with the admin's business details (FooterView draws it). */
export default async function BookingFooter({ me }: { me: SessionUser | null }) {
  return <FooterView me={me} settings={await getPublicSettings()} />;
}
