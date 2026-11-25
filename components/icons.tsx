/* The staff screens' line icons: one set, drawn on a 20 x 20 grid with a 1.5px round stroke in
   currentColor, so every state (hover, current, disabled) comes from CSS colour alone.
   Decorative by default: give the control beside them the words. */

import type { SVGProps } from 'react';

export type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'>;
export type Icon = (props: IconProps) => React.JSX.Element;

function Svg({ children, className = '', ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={`st-icon ${className}`.trim()}
      {...rest}
    >
      {children}
    </svg>
  );
}

export const OverviewIcon: Icon = (p) => (
  <Svg {...p}>
    <rect x="3" y="3" width="6" height="7" rx="1.5" />
    <rect x="11" y="3" width="6" height="4" rx="1.5" />
    <rect x="3" y="12" width="6" height="5" rx="1.5" />
    <rect x="11" y="9" width="6" height="8" rx="1.5" />
  </Svg>
);

export const TripIcon: Icon = (p) => (
  <Svg {...p}>
    <circle cx="5" cy="15" r="2" />
    <circle cx="15" cy="5" r="2" />
    <path d="M7 15h5.5a2.5 2.5 0 0 0 0-5h-5a2.5 2.5 0 0 1 0-5H13" />
  </Svg>
);

export const TicketIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h11A1.5 1.5 0 0 1 17 6.5V8a2 2 0 0 0 0 4v1.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 13.5V12a2 2 0 0 0 0-4Z" />
    <path d="M12 5v1.5M12 9.25v1.5M12 13.5V15" />
  </Svg>
);

export const BusIcon: Icon = (p) => (
  <Svg {...p}>
    <rect x="3.5" y="2.75" width="13" height="12.5" rx="2.5" />
    <path d="M3.5 9.5h13M6 15.25v2M14 15.25v2" />
    <path d="M6.5 12.5h.01M13.5 12.5h.01" strokeWidth="2" />
    <path d="M7.5 5.5h5" />
  </Svg>
);

export const RouteIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M10 17.25s-5-4.4-5-8.75a5 5 0 0 1 10 0c0 4.35-5 8.75-5 8.75Z" />
    <circle cx="10" cy="8.5" r="1.75" />
  </Svg>
);

export const FareIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M6 4h8M6 7.5h8M6 4h2.5a3.5 3.5 0 0 1 0 7H6l6 5.5" />
  </Svg>
);

export const ScheduleIcon: Icon = (p) => (
  <Svg {...p}>
    <rect x="3" y="4" width="14" height="13" rx="2" />
    <path d="M3 8h14M7 2.5v3M13 2.5v3" />
    <path d="M10 10.5v2.25l1.5 1" />
  </Svg>
);

export const StaffIcon: Icon = (p) => (
  <Svg {...p}>
    <circle cx="7.5" cy="7" r="2.75" />
    <path d="M2.75 16.5a4.75 4.75 0 0 1 9.5 0" />
    <path d="M13 4.5a2.75 2.75 0 0 1 0 5.25M14.5 12.25a4.75 4.75 0 0 1 2.75 4.25" />
  </Svg>
);

/** A steering wheel: the drivers and cleaners who work on the buses. */
export const CrewIcon: Icon = (p) => (
  <Svg {...p}>
    <circle cx="10" cy="10" r="7" />
    <circle cx="10" cy="10" r="1.75" />
    <path d="M3.25 8.75 8.3 9.6M16.75 8.75l-5.05.85M10 11.75V17" />
  </Svg>
);

export const AgentIcon: Icon = (p) => (
  <Svg {...p}>
    <rect x="2.75" y="6" width="14.5" height="10.5" rx="2" />
    <path d="M7.25 6V4.75a1.5 1.5 0 0 1 1.5-1.5h2.5a1.5 1.5 0 0 1 1.5 1.5V6M2.75 10.5h14.5" />
  </Svg>
);

export const WalletIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M15.5 6.5V5a1.5 1.5 0 0 0-1.5-1.5H5A2 2 0 0 0 3 5.5v9A2 2 0 0 0 5 16.5h10.5A1.5 1.5 0 0 0 17 15V8a1.5 1.5 0 0 0-1.5-1.5H5" />
    <path d="M13.5 11.5h.01" strokeWidth="2.25" />
  </Svg>
);

export const ReportIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M3 17h14" />
    <path d="M5.5 13.5V9M10 13.5V5M14.5 13.5v-6" />
  </Svg>
);

export const MenuIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" />
  </Svg>
);

export const CloseIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="m5 5 10 10M15 5 5 15" />
  </Svg>
);

export const CheckIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="m4.5 10.5 3.5 3.5 7.5-8" />
  </Svg>
);

export const ChevronRightIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="m8 5 5 5-5 5" />
  </Svg>
);

export const ArrowRightIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M4 10h12M11 5l5 5-5 5" />
  </Svg>
);

export const RadioIcon: Icon = (p) => (
  <Svg {...p}>
    <rect x="2.75" y="6.5" width="14.5" height="10" rx="2" />
    <path d="m6 6.5 8-3.75" />
    <circle cx="13" cy="11.5" r="2" />
    <path d="M5.5 10h3M5.5 13h3" />
  </Svg>
);

export const SignOutIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M8 3.5H5.5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2H8" />
    <path d="M13 6.5 16.5 10 13 13.5M16.5 10H8" />
  </Svg>
);

export const CalendarIcon: Icon = (p) => (
  <Svg {...p}>
    <rect x="3" y="4" width="14" height="13" rx="2" />
    <path d="M3 8h14M7 2.5v3M13 2.5v3" />
  </Svg>
);

export const ActivityIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M2.75 10h3l2-5 4.5 10 2-5h3" />
  </Svg>
);

export const ImageIcon: Icon = (p) => (
  <Svg {...p}>
    <rect x="3" y="4" width="14" height="12" rx="2" />
    <circle cx="7.5" cy="8.5" r="1.25" />
    <path d="m17 13-3.5-3.5L6 16" />
  </Svg>
);

export const AlertIcon: Icon = (p) => (
  <Svg {...p}>
    <circle cx="10" cy="10" r="7.25" />
    <path d="M10 6.25v4.5" />
    <path d="M10 13.6h.01" strokeWidth="2" />
  </Svg>
);

export const InfoIcon: Icon = (p) => (
  <Svg {...p}>
    <circle cx="10" cy="10" r="7.25" />
    <path d="M10 9.25v4.5" />
    <path d="M10 6.4h.01" strokeWidth="2" />
  </Svg>
);

export const PlusIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M10 4.5v11M4.5 10h11" />
  </Svg>
);

export const SearchIcon: Icon = (p) => (
  <Svg {...p}>
    <circle cx="8.75" cy="8.75" r="5" />
    <path d="m12.5 12.5 4 4" />
  </Svg>
);

export const EyeIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M2.25 10S5 4.75 10 4.75 17.75 10 17.75 10 15 15.25 10 15.25 2.25 10 2.25 10Z" />
    <circle cx="10" cy="10" r="2.5" />
  </Svg>
);

export const EyeOffIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M8.2 5a7.6 7.6 0 0 1 1.8-.25c5 0 7.75 5.25 7.75 5.25a13 13 0 0 1-1.9 2.6M5.4 6.4A12.7 12.7 0 0 0 2.25 10S5 15.25 10 15.25a7.4 7.4 0 0 0 3.6-.9" />
    <path d="M8.25 8.25a2.5 2.5 0 0 0 3.5 3.5M3 3l14 14" />
  </Svg>
);

export const CopyIcon: Icon = (p) => (
  <Svg {...p}>
    <rect x="7" y="7" width="9.75" height="9.75" rx="2" />
    <path d="M13 7V5.25a2 2 0 0 0-2-2H5.25a2 2 0 0 0-2 2V11a2 2 0 0 0 2 2H7" />
  </Svg>
);

export const KeyIcon: Icon = (p) => (
  <Svg {...p}>
    <circle cx="6.75" cy="13.25" r="3.5" />
    <path d="m9.25 10.75 7-7M14 6l2 2M12 8l1.5 1.5" />
  </Svg>
);

export const ArrowLeftIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M15.5 10h-11M9 5.5 4.5 10 9 14.5" />
  </Svg>
);

export const ArrowUpIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M10 15.5v-11M5.5 9 10 4.5 14.5 9" />
  </Svg>
);

export const ArrowDownIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M10 4.5v11M5.5 11 10 15.5 14.5 11" />
  </Svg>
);

export const TrashIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M3.75 5.75h12.5M8 5.75V4.25h4v1.5M5.25 5.75l.7 9.6a1.5 1.5 0 0 0 1.5 1.4h5.1a1.5 1.5 0 0 0 1.5-1.4l.7-9.6M8.5 9v4.75M11.5 9v4.75" />
  </Svg>
);

export const LockIcon: Icon = (p) => (
  <Svg {...p}>
    <rect x="4" y="8.75" width="12" height="8.5" rx="2" />
    <path d="M6.75 8.75V6.5a3.25 3.25 0 0 1 6.5 0v2.25" />
  </Svg>
);

export const FileIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M11.25 2.75H6a1.75 1.75 0 0 0-1.75 1.75v11A1.75 1.75 0 0 0 6 17.25h8a1.75 1.75 0 0 0 1.75-1.75V7.25Z" />
    <path d="M11.25 2.75v4.5h4.5M7.5 11h5M7.5 14h3.5" />
  </Svg>
);

export const PencilIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M12.5 4.5 15.5 7.5" />
    <path d="M4 16l.75-3.5 8.5-8.5a1.77 1.77 0 0 1 2.5 2.5l-8.5 8.5L4 16Z" />
  </Svg>
);

export const PhoneIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M6.5 3.5h-2a1 1 0 0 0-1 1.05A12.5 12.5 0 0 0 15.45 16.5a1 1 0 0 0 1.05-1v-2l-3-1.25-1.5 1.5a8.5 8.5 0 0 1-4.75-4.75L8.75 7.5 7.5 4.5Z" />
  </Svg>
);

export const PersonIcon: Icon = (p) => (
  <Svg {...p}>
    <circle cx="10" cy="7" r="3" />
    <path d="M4 16.5a6 6 0 0 1 12 0" />
  </Svg>
);

export const ClockIcon: Icon = (p) => (
  <Svg {...p}>
    <circle cx="10" cy="10" r="7" />
    <path d="M10 6v4l2.5 1.5" />
  </Svg>
);

export const ShieldIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M10 2.75 4 5v4.5c0 3.75 2.5 6.25 6 7.75 3.5-1.5 6-4 6-7.75V5Z" />
    <path d="m7.5 10 1.75 1.75L12.75 8" />
  </Svg>
);

export const PinIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M10 17.25s5.25-4.75 5.25-9a5.25 5.25 0 0 0-10.5 0c0 4.25 5.25 9 5.25 9Z" />
    <circle cx="10" cy="8.25" r="1.75" />
  </Svg>
);

export const SeatIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M6 3.5h6a1.5 1.5 0 0 1 1.5 1.5v6.5h-9V5A1.5 1.5 0 0 1 6 3.5Z" />
    <path d="M3.5 9v4.5h13V9M6 13.5v3M14 13.5v3" />
  </Svg>
);

export const PowerIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M10 3v6.5" />
    <path d="M6 5.5a6 6 0 1 0 8 0" />
  </Svg>
);

export const SettingsIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M4 6h6M14 6h2M4 14h2M10 14h6" />
    <circle cx="12" cy="6" r="2" />
    <circle cx="8" cy="14" r="2" />
  </Svg>
);

export const HomeIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M3.5 9 10 3.5 16.5 9" />
    <path d="M5 7.75v8.75h3.5V12.5h3v4H15V7.75" />
  </Svg>
);

export const InboxIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M3 11.5 5 4.5h10l2 7v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z" />
    <path d="M3 11.5h4l1 2h4l1-2h4" />
  </Svg>
);
