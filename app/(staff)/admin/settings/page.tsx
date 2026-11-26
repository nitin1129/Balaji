import type { Metadata } from 'next';
import PageHeader from '@/components/staff/PageHeader';
import CancellationCard from '@/components/staff/settings/CancellationCard';
import AgentsCard from '@/components/staff/settings/AgentsCard';
import RoutingCard from '@/components/staff/settings/RoutingCard';
import PaymentsCard from '@/components/staff/settings/PaymentsCard';
import SettingsCards from '@/components/staff/settings/SettingsCards';
import { istDateKey } from '@/lib/format';
import { requireRole } from '@/lib/server/guard';
import { getSettings } from '@/lib/server/settings';

export const metadata: Metadata = { title: 'Settings · Bus Radio admin' };

const SECTIONS = [
  { id: 'set-business', label: 'Business details' },
  { id: 'set-booking', label: 'Booking rules' },
  { id: 'set-enquiries', label: 'Customer enquiries' },
  { id: 'set-site', label: 'Booking site' },
  { id: 'set-payments', label: 'UPI payments' },
  { id: 'set-routing', label: 'Enquiries to agents' },
  { id: 'set-agents', label: 'Agent commission' },
  { id: 'set-cancellation', label: 'Cancellation refunds' },
  { id: 'set-later', label: 'Coming later' },
];

/* What later steps add here, each in one sentence: no controls until they work. */
const LATER = [
  { title: 'Messages', when: 'Comes with tickets by SMS and email', text: 'The SMS and email that carry tickets, with the Fast2SMS key and the sender’s address.' },
];

/* The admin's settings: one card per subject, each saved on its own with a preview of where it shows. */
export default async function SettingsPage() {
  await requireRole('admin');
  const settings = await getSettings();
  return (
    <div className="sf-page set-page">
      <PageHeader title="Settings" description="How booking works for staff and customers. Each card saves on its own." />
      <div className="set-layout">
        <nav className="set-nav" aria-label="Settings sections">
          <ul>
            {SECTIONS.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`}>{s.label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="set-main">
          <SettingsCards settings={settings} today={istDateKey(new Date())} />
          <PaymentsCard settings={settings} />
          <RoutingCard settings={settings} />
          <AgentsCard settings={settings} />
          <CancellationCard settings={settings} />
          <section className="set-later" id="set-later" aria-labelledby="set-later-title">
            <h2 className="set-later__title" id="set-later-title">
              Coming later
            </h2>
            <ul className="set-later__list">
              {LATER.map((l) => (
                <li key={l.title} className="set-later__row">
                  <p className="set-later__name">{l.title}</p>
                  <p className="set-later__text">{l.text}</p>
                  <p className="set-later__when">{l.when}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
