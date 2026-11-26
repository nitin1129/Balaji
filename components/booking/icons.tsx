/* Line icons for the booking pages: one set, 24 x 24, 1.75px stroke, currentColor. Decorative:
   every one sits next to words that say the same thing. */

/** `size` sets the width and height attributes too, for places that must not depend on CSS. */
type P = { className?: string; size?: number };

function Svg({ className, size, children }: P & { children: React.ReactNode }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/** Where you board: an open stop. */
export function FromIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <circle cx="12" cy="12" r="5.5" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/** Where you get off: a map pin. */
export function ToIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21Z" />
      <circle cx="12" cy="10" r="2.25" />
    </Svg>
  );
}

export function CalendarIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4" />
    </Svg>
  );
}

/** Two arrows passing each other: swap From and To. */
export function SwapIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M7 4v15M3.5 7.5 7 4l3.5 3.5M17 20V5M13.5 16.5 17 20l3.5-3.5" />
    </Svg>
  );
}

export function SearchIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </Svg>
  );
}

/** A bus seat, side on. */
export function SeatIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M7 4h4a1.5 1.5 0 0 1 1.5 1.5V13H8.5A1.5 1.5 0 0 1 7 11.5Z" />
      <path d="M5 13h11.5a1.5 1.5 0 0 1 1.5 1.5V17H6.5A1.5 1.5 0 0 1 5 15.5Z" />
      <path d="M8 17v3M16 17v3" />
    </Svg>
  );
}

/** A speech bubble: send an enquiry. */
export function EnquiryIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17A2.5 2.5 0 0 1 4 14.5Z" />
      <path d="M8.5 9h7M8.5 12.5h4.5" />
    </Svg>
  );
}

/** A ticket with a notch on each side. */
export function TicketIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5V10a2 2 0 0 0 0 4v3.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5V14a2 2 0 0 0 0-4Z" />
      <path d="M14.5 5.5v2M14.5 11v2M14.5 16.5v2" />
    </Svg>
  );
}

/** A small bus, front on. */
export function BusIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <rect x="5" y="3.5" width="14" height="15" rx="3" />
      <path d="M5 11.5h14M8 18.5V21M16 18.5V21M9.5 6.5h5" />
      <circle cx="8.5" cy="15" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="15" r="0.9" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/** A conductor's live signal: a dot with waves. */
export function LiveIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
      <path d="M8.2 15.8a5.4 5.4 0 0 1 0-7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.4 18.6a9.3 9.3 0 0 1 0-13.2M18.6 5.4a9.3 9.3 0 0 1 0 13.2" />
    </Svg>
  );
}

/** A phone showing a QR: pay by UPI, ticket on your phone. */
export function PhoneQrIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
      <path d="M9 7h2.5v2.5H9ZM12.5 7H15v2.5h-2.5ZM9 10.5h2.5V13H9ZM13.5 11.5h1.5V13h-1.5Z" strokeWidth="1.25" />
      <path d="M10.5 18.5h3" />
    </Svg>
  );
}

export function UserIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <circle cx="12" cy="8.5" r="3.75" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </Svg>
  );
}

export function PhoneIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M6.5 3.5h2.8l1.4 4.2-2 1.4a11 11 0 0 0 6.2 6.2l1.4-2 4.2 1.4v2.8a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2Z" />
    </Svg>
  );
}

export function MailIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
      <path d="m4.5 7 7.5 6 7.5-6" />
    </Svg>
  );
}

export function InfoIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5" />
      <circle cx="12" cy="8" r="1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/* ---------- the bus list ---------- */

/** Three sliders: filters. */
export function FilterIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9M4 12h3M11 12h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
      <circle cx="9" cy="12" r="2" />
    </Svg>
  );
}

export function CloseIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M6 6l12 12M18 6 6 18" />
    </Svg>
  );
}

export function ChevronIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="m9 6 6 6-6 6" />
    </Svg>
  );
}

/** A sleeper berth, side on: a bed with a pillow. */
export function BerthIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <rect x="3" y="9" width="18" height="7" rx="2" />
      <rect x="5" y="10.5" width="4" height="4" rx="1.25" />
      <path d="M5 16v3M19 16v3" />
    </Svg>
  );
}

/** The bus list's amenity icons, by the names the Add-a-bus form offers; others get a plain tick. */
export function AmenityIcon({ name, className, size }: P & { name: string }) {
  switch (name.toLowerCase()) {
    case 'charging point':
      return (
        <Svg className={className} size={size}>
          <path d="M9 3v4M15 3v4M6.5 7h11v4a5.5 5.5 0 0 1-11 0Z" />
          <path d="M12 16.5V21" />
        </Svg>
      );
    case 'water bottle':
      return (
        <Svg className={className} size={size}>
          <path d="M10 2.5h4M10.5 2.5v2.5L8.5 8v11.5A1.5 1.5 0 0 0 10 21h4a1.5 1.5 0 0 0 1.5-1.5V8l-2-3V2.5" />
          <path d="M8.5 12h7" />
        </Svg>
      );
    case 'blanket':
      return (
        <Svg className={className} size={size}>
          <path d="M4 5.5h16v10H4Z" />
          <path d="M4 15.5c0 2 1.5 3 3.5 3H20v-3" />
          <path d="M8 9h8M8 12h5" />
        </Svg>
      );
    case 'reading light':
      return (
        <Svg className={className} size={size}>
          <path d="M8 4h8l2.5 7h-13Z" />
          <path d="M12 14v2M7.5 15.5 6.5 17M16.5 15.5l1 1.5M12 19v1.5" />
        </Svg>
      );
    case 'cctv':
      return (
        <Svg className={className} size={size}>
          <path d="M3.5 7.5 17 4l1.5 5.5L5 13Z" />
          <path d="m15 10 1.5 4H20M5 13v6M3 19h4" />
        </Svg>
      );
    case 'gps tracking':
    case 'track my bus':
      return (
        <Svg className={className} size={size}>
          <circle cx="12" cy="12" r="6.5" />
          <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
          <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
        </Svg>
      );
    case 'emergency exit':
      return (
        <Svg className={className} size={size}>
          <path d="M4 4h9v16H4Z" />
          <path d="M16 12h5M18.5 9.5 21 12l-2.5 2.5M10 12h.5" />
        </Svg>
      );
    case 'fire extinguisher':
      return (
        <Svg className={className} size={size}>
          <rect x="8" y="8" width="7" height="13" rx="2.5" />
          <path d="M11.5 8V5.5M9 5.5h6l3-1.5M15 5.5v1" />
        </Svg>
      );
    case 'toilet':
      return (
        <Svg className={className} size={size}>
          <path d="M6 4h5v7H6ZM4 11h14a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5Z" />
          <path d="M9 16l-1 4h8l-1-4" />
        </Svg>
      );
    default:
      return (
        <Svg className={className} size={size}>
          <circle cx="12" cy="12" r="8.5" />
          <path d="m8.5 12.5 2.5 2.5 4.5-5" />
        </Svg>
      );
  }
}

/** Done: a tick. */
export function CheckIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="m5 12.5 4.5 4.5L19 7.5" strokeWidth="2.25" />
    </Svg>
  );
}

/** Two speech bubbles: a conversation. */
export function ChatIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M3.5 6A2.5 2.5 0 0 1 6 3.5h8A2.5 2.5 0 0 1 16.5 6v5A2.5 2.5 0 0 1 14 13.5H8.5L5 16.5v-3A2.5 2.5 0 0 1 3.5 11Z" />
      <path d="M19 8.5a1.5 1.5 0 0 1 1.5 1.5v5a2.5 2.5 0 0 1-1.5 2.3v2.7l-3.2-2.5H11" />
    </Svg>
  );
}

/** A clipboard with ticks: following where something stands. */
export function TrackIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <rect x="5" y="4.5" width="14" height="16" rx="2.5" />
      <path d="M9 3.5h6v2.5H9Z" />
      <path d="m8.5 11 1.5 1.5 2.5-2.5M8.5 16l1.5 1.5 2.5-2.5M14.5 11.5h1.5M14.5 16.5h1.5" />
    </Svg>
  );
}

/** A clock face. */
export function ClockIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </Svg>
  );
}

/** An arrow pointing on, for "View seats" style links. */
export function ArrowIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Svg>
  );
}

/** A shield with a tick. */
export function ShieldIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M12 3.5 5 6v5.5c0 4.2 2.9 7.6 7 9 4.1-1.4 7-4.8 7-9V6Z" />
      <path d="m9 12 2.2 2.2L15.5 10" />
    </Svg>
  );
}

/** A door with an arrow out. */
export function SignOutIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <path d="M14 4.5H7A1.5 1.5 0 0 0 5.5 6v12A1.5 1.5 0 0 0 7 19.5h7" />
      <path d="M11 12h9M17 8.5l3.5 3.5-3.5 3.5" />
    </Svg>
  );
}

/** A rupee sign on a coin. */
export function RupeeIcon({ className, size }: P) {
  return (
    <Svg className={className} size={size}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9 8h6M9 10.5h6M10.5 8c2.5 0 2.5 5-1.5 5l4.5 4" />
    </Svg>
  );
}
