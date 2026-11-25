import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import SettingsBooking from '@/components/staff/SettingsBooking';
import { requireRole } from '@/lib/server/guard';
import { getSettings } from '@/lib/server/settings';

export const metadata: Metadata = { title: 'Settings · Bus Radio admin' };

/* The admin's settings, one card per subject. Booking (the hold time) comes first; payments and
   messages get their cards in later steps. */
export default async function SettingsPage() {
  await requireRole('admin');
  const settings = await getSettings();
  return (
    <div className="sf-page set-page">
      <PageHeader title="Settings" description="How booking works for everyone selling seats." />
      <SettingsBooking holdMinutes={settings.holdMinutes} />
    </div>
  );
}
