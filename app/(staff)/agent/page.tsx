import type { Metadata } from 'next';
import Button from '@/components/staff/Button';
import EmptyState from '@/components/staff/EmptyState';
import PageHeader from '@/components/staff/PageHeader';
import DashCard from '@/components/staff/dash/DashCard';
import { MyEnquiries, OpenEnquiries, TripRows } from '@/components/staff/agents/AgentInbox';
import { InboxIcon, TicketIcon, TripIcon } from '@/components/icons';
import { istDateKey } from '@/lib/format';
import { agentBookingStats, agentCity, tripsForAgents } from '@/lib/server/agents';
import { agentInbox } from '@/lib/server/enquiry-queue';
import { requireRole } from '@/lib/server/guard';
import '@/styles/staff/dash.css';

export const metadata: Metadata = { title: 'Home · Bus Radio agent' };

/* The agent's home: new enquiries for their city with the time left before the team takes them,
   their own enquiries by stage, and today's buses through their city with the conductor to call. */
export default async function AgentHome() {
  const me = await requireRole('agent');
  const now = new Date();
  const [inbox, city, stats, trips] = await Promise.all([agentInbox(me, now), agentCity(me.id), agentBookingStats(me.id, now), tripsForAgents(istDateKey(now), now)]);
  const lower = city?.toLowerCase();
  const myTrips = lower ? trips.filter((t) => t.cities.some((c) => c.toLowerCase() === lower)) : trips;

  return (
    <div className="sf-page dsh">
      <PageHeader
        title={`Hello, ${me.name.split(' ')[0]}`}
        description={`${city ? `Enquiries for ${city}` : 'Enquiries for your city'}. Claim one before the time runs out, then arrange the seats with the bus’s conductor.`}
        actions={
          <Button href="/agent/trips" icon={TripIcon}>
            All trips
          </Button>
        }
      />

      <div className="dsh-grid">
        <div className="dsh-grid__main">
          <DashCard id="ag-new" title={city ? `New for ${city}` : 'New for your city'} meta={inbox.open.length ? `${inbox.open.length} to claim` : null}>
            {inbox.open.length === 0 ? (
              <EmptyState compact icon={InboxIcon} title="Nothing new right now">
                When a customer asks for seats boarding or dropping in {city ?? 'your city'}, it shows here first. You have a few minutes to claim it before our team takes it.
              </EmptyState>
            ) : (
              <OpenEnquiries items={inbox.open} now={now} />
            )}
          </DashCard>

          <DashCard id="ag-mine" title="Yours" meta={inbox.mine.length ? `${inbox.mine.length} open` : null}>
            {inbox.mine.length === 0 ? (
              <EmptyState compact icon={TicketIcon} title="No enquiries claimed">
                Enquiries you claim stay here until the ticket is issued. Call the trip’s conductor to hold the seats; you never hold them yourself.
              </EmptyState>
            ) : (
              <MyEnquiries items={inbox.mine} />
            )}
          </DashCard>
        </div>

        <div className="dsh-grid__side">
          <DashCard id="ag-stats" title="Your tickets" meta="Confirmed bookings you referred">
            <dl className="ag-figures">
              <div>
                <dt>This month</dt>
                <dd>{stats.thisMonth}</dd>
              </div>
              <div>
                <dt>All time</dt>
                <dd>{stats.confirmed}</dd>
              </div>
            </dl>
          </DashCard>

          <DashCard id="ag-today" title={city ? `Today through ${city}` : 'Today’s buses'} meta={myTrips.length ? `${myTrips.length} ${myTrips.length === 1 ? 'bus' : 'buses'}` : null} link={{ href: '/agent/trips', label: 'All trips and conductors' }}>
            {myTrips.length === 0 ? (
              <EmptyState compact icon={TripIcon} title="No buses left today">
                Tomorrow’s buses and their conductors are under Trips.
              </EmptyState>
            ) : (
              <TripRows trips={myTrips} city={city} />
            )}
          </DashCard>
        </div>
      </div>
    </div>
  );
}
