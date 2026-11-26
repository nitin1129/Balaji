import { describe, expect, it } from 'vitest';
import { NAV, backLink, currentNav } from '@/components/staff/nav';

describe('backLink', () => {
  it('leads from a page inside a section to its list', () => {
    expect(backLink('admin', '/admin/buses/1')).toEqual({ href: '/admin/buses', label: 'Buses' });
    expect(backLink('admin', '/admin/staff/new')).toEqual({ href: '/admin/staff', label: 'Staff' });
    expect(backLink('admin', '/admin/crew/3')).toEqual({ href: '/admin/crew', label: 'Crew' });
    expect(backLink('admin', '/admin/routes/2/')).toEqual({ href: '/admin/routes', label: 'Routes & stops' });
  });

  it('leads from a section list to the overview, and the overview has none', () => {
    expect(backLink('admin', '/admin/buses')).toEqual({ href: '/admin', label: 'Overview' });
    expect(backLink('admin', '/admin/crew/')).toEqual({ href: '/admin', label: 'Overview' });
    expect(backLink('admin', '/admin')).toBeNull();
    expect(backLink('admin', '/admin/')).toBeNull();
  });

  it('leads from a page no section owns to the overview, and gives none to the other areas’ home pages', () => {
    expect(backLink('admin', '/admin/unknown')).toEqual({ href: '/admin', label: 'Overview' });
    expect(backLink('team', '/team')).toBeNull();
    expect(backLink('conductor', '/conductor')).toBeNull();
    expect(backLink('agent', '/agent')).toBeNull();
  });
});

describe('fares and surcharges', () => {
  it('are one sidebar item, live at /admin/fares and /admin/surcharges', () => {
    expect(currentNav('admin', '/admin/fares')?.item.key).toBe('fares');
    expect(currentNav('admin', '/admin/surcharges')?.item.key).toBe('fares');
  });

  it('both lead back to the overview, as section lists do', () => {
    expect(backLink('admin', '/admin/fares')).toEqual({ href: '/admin', label: 'Overview' });
    expect(backLink('admin', '/admin/surcharges')).toEqual({ href: '/admin', label: 'Overview' });
  });
});

describe('schedules and trips', () => {
  it('are live: a schedule leads back to the list, the lists to the overview', () => {
    expect(currentNav('admin', '/admin/schedules/new')?.item.key).toBe('schedules');
    expect(backLink('admin', '/admin/schedules/4')).toEqual({ href: '/admin/schedules', label: 'Schedules' });
    expect(backLink('admin', '/admin/schedules')).toEqual({ href: '/admin', label: 'Overview' });
    expect(currentNav('admin', '/admin/trips')?.item.key).toBe('trips');
    expect(backLink('admin', '/admin/trips')).toEqual({ href: '/admin', label: 'Overview' });
  });
});

describe('one trip and a bus’s plan', () => {
  it('lead back to Trips and to Buses', () => {
    expect(currentNav('admin', '/admin/trips/new')?.item.key).toBe('trips');
    expect(backLink('admin', '/admin/trips/new')).toEqual({ href: '/admin/trips', label: 'Trips' });
    expect(currentNav('admin', '/admin/buses/3/plan')?.item.key).toBe('buses');
    // the plan goes back to its bus, like its Bus page button
    expect(backLink('admin', '/admin/buses/3/plan')).toEqual({ href: '/admin/buses/3', label: 'Bus page' });
    expect(backLink('admin', '/admin/buses/3/plan/')).toEqual({ href: '/admin/buses/3', label: 'Bus page' });
  });
});

describe('bookings, settings and the team and conductor areas', () => {
  it('opens Bookings and Settings for the admin', () => {
    expect(currentNav('admin', '/admin/bookings')?.item.key).toBe('bookings');
    expect(currentNav('admin', '/admin/bookings/5')?.item.key).toBe('bookings');
    expect(backLink('admin', '/admin/bookings/5')).toEqual({ href: '/admin/bookings', label: 'Bookings' });
    expect(currentNav('admin', '/admin/settings')?.item.key).toBe('settings');
    expect(currentNav('admin', '/admin/settings')?.group.label).toBe('Setup');
  });

  it('puts a trip’s desk under Trips', () => {
    expect(currentNav('admin', '/admin/trips/3')?.item.key).toBe('trips');
    expect(backLink('admin', '/admin/trips/3')).toEqual({ href: '/admin/trips', label: 'Trips' });
  });

  it('gives the team a home, trips and bookings', () => {
    expect(currentNav('team', '/team')?.item.key).toBe('home');
    expect(currentNav('team', '/team/trips')?.item.key).toBe('trips');
    expect(currentNav('team', '/team/trips/3')?.item.key).toBe('trips');
    expect(currentNav('team', '/team/bookings/7')?.item.key).toBe('bookings');
    expect(backLink('team', '/team/trips/3')).toEqual({ href: '/team/trips', label: 'Trips' });
    expect(backLink('team', '/team/bookings')).toEqual({ href: '/team', label: 'Home' });
  });

  it('leads the conductor back to My trips', () => {
    expect(currentNav('conductor', '/conductor/trips/3')?.item.key).toBe('my-trips');
    expect(backLink('conductor', '/conductor/trips/3')).toEqual({ href: '/conductor', label: 'My trips' });
    expect(backLink('conductor', '/conductor/trips')).toEqual({ href: '/conductor', label: 'My trips' });
    // a booking opened from his Bookings list goes back to that list
    expect(backLink('conductor', '/conductor/bookings/9')).toEqual({ href: '/conductor/bookings', label: 'Bookings' });
  });

  it('has Seat requests live in every staff area', () => {
    for (const section of ['admin', 'team', 'conductor'] as const) {
      const items = NAV[section].flatMap((g) => g.items);
      const item = items.find((i) => i.key === 'requests');
      // the team's list is the part-way requests the conductor did not answer in time
      const label = section === 'team' ? 'Conductor requests' : 'Seat requests';
      expect(item).toMatchObject({ label, href: `/${section}/requests` });
      expect(item?.tag).toBeUndefined();
      expect(currentNav(section, `/${section}/requests`)?.item.key).toBe('requests');
    }
  });
});

describe('agents, the enquiry queue and the agent area (step 6)', () => {
  it('make Agents and Enquiries live for admin, and Enquiries for the team', () => {
    expect(currentNav('admin', '/admin/agents/4')?.item.key).toBe('agents');
    expect(backLink('admin', '/admin/agents/4')).toEqual({ href: '/admin/agents', label: 'Agents' });
    expect(currentNav('admin', '/admin/queue/9')?.item.key).toBe('queue');
    expect(currentNav('team', '/team/queue')?.item.key).toBe('queue');
    const admin = NAV.admin.flatMap((g) => g.items);
    expect(admin.find((i) => i.key === 'agents')?.tag).toBeUndefined();
    expect(admin.find((i) => i.key === 'queue')?.tag).toBeUndefined();
  });

  it('give agents Home and Trips', () => {
    expect(currentNav('agent', '/agent')?.item.key).toBe('home');
    expect(currentNav('agent', '/agent/trips')?.item.key).toBe('trips');
    expect(backLink('agent', '/agent/enquiries/3')).toEqual({ href: '/agent', label: 'Home' });
  });
});
