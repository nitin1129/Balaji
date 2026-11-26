import {
  ActivityIcon,
  AgentIcon,
  BusIcon,
  CloseIcon,
  CrewIcon,
  FareIcon,
  HomeIcon,
  InboxIcon,
  OverviewIcon,
  ReportIcon,
  RouteIcon,
  ScheduleIcon,
  SeatIcon,
  SettingsIcon,
  StaffIcon,
  TicketIcon,
  TripIcon,
  WalletIcon,
  type Icon,
} from '@/components/icons';
import { ChatIcon } from '@/components/chat/icons';

/* The staff sidebar, one list per area. An item with an `href` is a page that exists; an item
   without one is shown greyed with its tag ("Soon" = this stage, "Later" = a later stage) and is
   not a link. When a page is built, give its item an `href`: the sidebar, the breadcrumb and the
   overview's setup checklist all read it from here. */

export type StaffSection = 'admin' | 'team' | 'conductor' | 'agent';

export type NavKey =
  | 'overview'
  | 'trips'
  | 'bookings'
  | 'buses'
  | 'routes'
  | 'fares'
  | 'schedules'
  | 'staff'
  | 'crew'
  | 'agents'
  | 'upi'
  | 'payments'
  | 'commission'
  | 'reports'
  | 'activity'
  | 'cancellations'
  | 'queue'
  | 'my-trips'
  | 'my-bookings'
  | 'settings'
  | 'home'
  | 'requests'
  | 'chats'
  | 'passengers';

export type NavItem = {
  key: NavKey;
  label: string;
  icon: Icon;
  href?: string;
  /** Other pages that are this item's own lists too (Fares & surcharges: /admin/surcharges). */
  also?: string[];
  tag?: 'Soon' | 'Later';
  /** false: in the sidebar and the drawer, but not one of the phone's tabs (there is room for five). */
  tab?: false;
};
export type NavGroup = { label: string; items: NavItem[] };

export const NAV: Record<StaffSection, NavGroup[]> = {
  admin: [
    {
      label: 'Operations',
      items: [
        { key: 'overview', label: 'Overview', icon: OverviewIcon, href: '/admin' },
        { key: 'trips', label: 'Trips', icon: TripIcon, href: '/admin/trips' },
        { key: 'bookings', label: 'Bookings', icon: TicketIcon, href: '/admin/bookings' },
        { key: 'cancellations', label: 'Cancellations', icon: CloseIcon, href: '/admin/cancellations' },
        { key: 'queue', label: 'Enquiries', icon: InboxIcon, href: '/admin/queue' },
        { key: 'requests', label: 'Seat requests', icon: SeatIcon, href: '/admin/requests' },
      ],
    },
    {
      label: 'Setup',
      items: [
        { key: 'buses', label: 'Buses', icon: BusIcon, href: '/admin/buses' },
        { key: 'routes', label: 'Routes & stops', icon: RouteIcon, href: '/admin/routes' },
        { key: 'fares', label: 'Fares & surcharges', icon: FareIcon, href: '/admin/fares', also: ['/admin/surcharges'] },
        { key: 'schedules', label: 'Schedules', icon: ScheduleIcon, href: '/admin/schedules' },
        { key: 'settings', label: 'Settings', icon: SettingsIcon, href: '/admin/settings' },
      ],
    },
    {
      label: 'People',
      items: [
        { key: 'staff', label: 'Staff', icon: StaffIcon, href: '/admin/staff' },
        { key: 'crew', label: 'Crew', icon: CrewIcon, href: '/admin/crew' },
        { key: 'agents', label: 'Agents', icon: AgentIcon, href: '/admin/agents' },
      ],
    },
    {
      label: 'Money',
      items: [
        { key: 'upi', label: 'UPI & payments', icon: WalletIcon, href: '/admin/upi', also: ['/admin/payments'] },
        { key: 'reports', label: 'Reports', icon: ReportIcon, href: '/admin/reports' },
        { key: 'activity', label: 'Activity', icon: ActivityIcon, href: '/admin/activity' },
      ],
    },
  ],
  team: [
    {
      label: 'Operations',
      items: [
        // the team works mostly on enquiries, so they come straight after Home
        { key: 'home', label: 'Home', icon: HomeIcon, href: '/team' },
        { key: 'queue', label: 'Enquiries', icon: InboxIcon, href: '/team/queue' },
        { key: 'payments', label: 'Payments to check', icon: WalletIcon, href: '/team/payments' },
        { key: 'trips', label: 'Trips', icon: TripIcon, href: '/team/trips' },
        { key: 'bookings', label: 'Bookings', icon: TicketIcon, href: '/team/bookings' },
        { key: 'cancellations', label: 'Cancellations', icon: CloseIcon, href: '/team/cancellations' },
        { key: 'chats', label: 'Chats', icon: ChatIcon, href: '/team/chats' },
        // part-way seat requests the trip's conductor did not answer in time
        { key: 'requests', label: 'Conductor requests', icon: SeatIcon, href: '/team/requests' },
      ],
    },
  ],
  conductor: [
    {
      label: 'Operations',
      items: [
        // the home is his next trip; "All my trips" lists every one still to come
        { key: 'my-trips', label: 'My trips', icon: BusIcon, href: '/conductor', also: ['/conductor/trips'] },
        { key: 'my-bookings', label: 'Bookings', icon: TicketIcon, href: '/conductor/bookings' },
        { key: 'requests', label: 'Seat requests', icon: SeatIcon, href: '/conductor/requests' },
        { key: 'payments', label: 'Payments to check', icon: WalletIcon, href: '/conductor/payments' },
        { key: 'chats', label: 'Chats', icon: ChatIcon, href: '/conductor/chats' },
        { key: 'passengers', label: 'Passenger lists', icon: StaffIcon, href: '/conductor/passengers', tab: false },
      ],
    },
  ],
  agent: [
    {
      label: 'Operations',
      items: [
        { key: 'home', label: 'Home', icon: HomeIcon, href: '/agent' },
        { key: 'trips', label: 'Trips', icon: TripIcon, href: '/agent/trips' },
        { key: 'chats', label: 'Chats', icon: ChatIcon, href: '/agent/chats' },
        { key: 'commission', label: 'Commission', icon: WalletIcon, href: '/agent/commission' },
      ],
    },
  ],
};

/** The page an item opens, or undefined while it is not built yet. */
export function navHref(section: StaffSection, key: NavKey): string | undefined {
  for (const group of NAV[section]) {
    const item = group.items.find((i) => i.key === key);
    if (item) return item.href;
  }
  return undefined;
}

/** Which item a path belongs to: the built item whose page is the longest start of the path. */
export function currentNav(section: StaffSection, pathname: string): { group: NavGroup; item: NavItem } | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  let best: { group: NavGroup; item: NavItem } | null = null;
  let bestLength = 0;
  for (const group of NAV[section]) {
    for (const item of group.items) {
      if (!item.href) continue;
      for (const page of [item.href, ...(item.also ?? [])]) {
        const hit = path === page || path.startsWith(`${page}/`);
        if (hit && (!best || page.length > bestLength)) {
          best = { group, item };
          bestLength = page.length;
        }
      }
    }
  }
  return best;
}

/**
 * Where the back arrow at the top of a page leads: from a page inside a section (Buses > bus_101,
 * Staff > Add staff) to that section's list; from a bus's plan to that bus; from a section's list
 * (or a page no section owns) to the area's home (Overview); and nowhere from the home itself.
 */
export function backLink(section: StaffSection, pathname: string): { href: string; label: string } | null {
  const path = pathname.replace(/\/+$/, '') || '/';
  // a bus's plan goes back to that bus, the same place as its "Bus page" button
  const plan = /^\/admin\/buses\/(\d+)\/plan$/.exec(path);
  if (section === 'admin' && plan) return { href: `/admin/buses/${plan[1]}`, label: 'Bus page' };
  const home = NAV[section][0]?.items.find((i) => i.href);
  if (!home?.href || path === home.href) return null;
  const current = currentNav(section, path);
  const isList = current && (path === current.item.href || current.item.also?.includes(path));
  if (current && current.item.href !== home.href && !isList) {
    return { href: current.item.href!, label: current.item.label };
  }
  return { href: home.href, label: home.label };
}
