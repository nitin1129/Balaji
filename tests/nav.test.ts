import { describe, expect, it } from 'vitest';
import { backLink, currentNav } from '@/components/staff/nav';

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
