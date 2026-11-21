/* Line icons for the booking pages: one set, 24 x 24, 1.75px stroke, currentColor. Decorative:
   every one sits next to words that say the same thing. */

type P = { className?: string };

function Svg({ className, children }: P & { children: React.ReactNode }) {
  return (
    <svg
      className={className}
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
export function FromIcon({ className }: P) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="5.5" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/** Where you get off: a map pin. */
export function ToIcon({ className }: P) {
  return (
    <Svg className={className}>
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21Z" />
      <circle cx="12" cy="10" r="2.25" />
    </Svg>
  );
}

export function CalendarIcon({ className }: P) {
  return (
    <Svg className={className}>
      <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
      <path d="M3.5 9.5h17M8 3v4M16 3v4" />
    </Svg>
  );
}

/** Two arrows passing each other: swap From and To. */
export function SwapIcon({ className }: P) {
  return (
    <Svg className={className}>
      <path d="M7 4v15M3.5 7.5 7 4l3.5 3.5M17 20V5M13.5 16.5 17 20l3.5-3.5" />
    </Svg>
  );
}

export function SearchIcon({ className }: P) {
  return (
    <Svg className={className}>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 5 5" />
    </Svg>
  );
}

/** A bus seat, side on. */
export function SeatIcon({ className }: P) {
  return (
    <Svg className={className}>
      <path d="M7 4h4a1.5 1.5 0 0 1 1.5 1.5V13H8.5A1.5 1.5 0 0 1 7 11.5Z" />
      <path d="M5 13h11.5a1.5 1.5 0 0 1 1.5 1.5V17H6.5A1.5 1.5 0 0 1 5 15.5Z" />
      <path d="M8 17v3M16 17v3" />
    </Svg>
  );
}

/** A speech bubble: send an enquiry. */
export function EnquiryIcon({ className }: P) {
  return (
    <Svg className={className}>
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 3.5V17A2.5 2.5 0 0 1 4 14.5Z" />
      <path d="M8.5 9h7M8.5 12.5h4.5" />
    </Svg>
  );
}

/** A ticket with a notch on each side. */
export function TicketIcon({ className }: P) {
  return (
    <Svg className={className}>
      <path d="M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5V10a2 2 0 0 0 0 4v3.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5V14a2 2 0 0 0 0-4Z" />
      <path d="M14.5 5.5v2M14.5 11v2M14.5 16.5v2" />
    </Svg>
  );
}

/** A small bus, front on. */
export function BusIcon({ className }: P) {
  return (
    <Svg className={className}>
      <rect x="5" y="3.5" width="14" height="15" rx="3" />
      <path d="M5 11.5h14M8 18.5V21M16 18.5V21M9.5 6.5h5" />
      <circle cx="8.5" cy="15" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="15" r="0.9" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/** A conductor's live signal: a dot with waves. */
export function LiveIcon({ className }: P) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
      <path d="M8.2 15.8a5.4 5.4 0 0 1 0-7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.4 18.6a9.3 9.3 0 0 1 0-13.2M18.6 5.4a9.3 9.3 0 0 1 0 13.2" />
    </Svg>
  );
}

/** A phone showing a QR: pay by UPI, ticket on your phone. */
export function PhoneQrIcon({ className }: P) {
  return (
    <Svg className={className}>
      <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
      <path d="M9 7h2.5v2.5H9ZM12.5 7H15v2.5h-2.5ZM9 10.5h2.5V13H9ZM13.5 11.5h1.5V13h-1.5Z" strokeWidth="1.25" />
      <path d="M10.5 18.5h3" />
    </Svg>
  );
}

export function UserIcon({ className }: P) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="8.5" r="3.75" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </Svg>
  );
}

export function PhoneIcon({ className }: P) {
  return (
    <Svg className={className}>
      <path d="M6.5 3.5h2.8l1.4 4.2-2 1.4a11 11 0 0 0 6.2 6.2l1.4-2 4.2 1.4v2.8a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2Z" />
    </Svg>
  );
}

export function MailIcon({ className }: P) {
  return (
    <Svg className={className}>
      <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
      <path d="m4.5 7 7.5 6 7.5-6" />
    </Svg>
  );
}

export function InfoIcon({ className }: P) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5" />
      <circle cx="12" cy="8" r="1" fill="currentColor" stroke="none" />
    </Svg>
  );
}
