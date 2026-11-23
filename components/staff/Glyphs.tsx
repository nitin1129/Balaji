/* Small line drawings for the big choices on the add pages (the "ticket counters"): a seat, a
   berth, a seat and a berth, the AC snowflake, a fan, the conductor's badge and ticket punch, a
   steering wheel, a broom, a headset, a key. Drawn on a 48 x 48 grid in currentColor with a 1.5px
   stroke, like the icons; the parts in `.gl-accent` take the brand red once the card is chosen.
   Always decorative: the card's own words say what it is. */

export type GlyphName = 'seat' | 'berth' | 'mixed' | 'ac' | 'fan' | 'conductor' | 'wheel' | 'broom' | 'team' | 'admin';

function G({ children }: { children: React.ReactNode }) {
  return (
    <svg
      className="gl"
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export default function Glyph({ name }: { name: GlyphName }) {
  switch (name) {
    case 'seat':
      return (
        <G>
          <path d="M16 8h13a3 3 0 0 1 3 3v15H15V11a3 3 0 0 1 1-3Z" />
          <path className="gl-accent" d="M18 12h10M18 16h10" />
          <path d="M10 22v11h28V22M14 33v7M34 33v7" />
          <path d="M10 26h4M34 26h4" />
        </G>
      );
    case 'berth':
      return (
        <G>
          <rect x="9" y="8" width="16" height="32" rx="3" />
          <rect className="gl-accent" x="12" y="11" width="10" height="6" rx="2" />
          <rect x="29" y="8" width="10" height="32" rx="3" strokeDasharray="2.5 2.5" />
          <path d="M9 30h16" />
        </G>
      );
    case 'mixed':
      return (
        <G>
          <rect x="8" y="8" width="13" height="32" rx="3" />
          <rect className="gl-accent" x="10.75" y="11" width="7.5" height="5" rx="1.75" />
          <rect x="26" y="9" width="6" height="6" rx="1.5" />
          <rect x="34" y="9" width="6" height="6" rx="1.5" />
          <rect x="26" y="19" width="6" height="6" rx="1.5" />
          <rect x="34" y="19" width="6" height="6" rx="1.5" />
          <rect x="26" y="29" width="6" height="6" rx="1.5" />
          <rect x="34" y="29" width="6" height="6" rx="1.5" />
        </G>
      );
    case 'ac':
      return (
        <G>
          <path d="M24 7v34M9.3 15.5l29.4 17M9.3 32.5l29.4-17" />
          <path className="gl-accent" d="M20 9.5l4 3.5 4-3.5M20 38.5l4-3.5 4 3.5M8.6 20.5l5.3 1-1.8 5.1M39.4 27.5l-5.3-1 1.8-5.1M12.1 21.4l1.8 5.1M35.9 26.6l-1.8-5.1" />
        </G>
      );
    case 'fan':
      return (
        <G>
          <circle cx="24" cy="22" r="15" />
          <circle className="gl-accent" cx="24" cy="22" r="2.5" />
          <path d="M24 19.5c-1-4 0-8 4-9 3 3 1 7-2 9.5M26.2 23.2c3.5 2.2 5.8 5.6 4.2 9.3-4.1.5-5.9-3.6-6-7.4M21.7 23.4c-3 2.9-6.9 4.1-9.9 1.4.9-4 5.3-4.6 8.9-3.4" />
          <path d="M18 37l-2 4h16l-2-4" />
        </G>
      );
    case 'conductor':
      return (
        <G>
          <path d="M14 10h20a2 2 0 0 1 2 2v9H12v-9a2 2 0 0 1 2-2Z" />
          <path d="M10 21h28" />
          <circle className="gl-accent" cx="24" cy="15.5" r="2.5" />
          <path d="M13 26h22l-2 14H15Z" />
          <path className="gl-accent" d="M20 30h8M20 34h8" />
        </G>
      );
    case 'wheel':
      return (
        <G>
          <circle cx="24" cy="24" r="16" />
          <circle cx="24" cy="24" r="4" />
          <path className="gl-accent" d="M8.5 21c5-2 10-2.5 11.5 1M39.5 21c-5-2-10-2.5-11.5 1M24 28v12" />
        </G>
      );
    case 'broom':
      return (
        <G>
          <path d="M30 6 22 24" />
          <path d="M17 22.5l12 5.25-2 4.5L15 27Z" />
          <path className="gl-accent" d="M15 27l-5 12 4 1.75M18 28.5l-3 13M21 30l-1.5 12.5M24 31.25l-.5 11.25M27 32.25l1.75 9.25" />
        </G>
      );
    case 'team':
      return (
        <G>
          <path d="M11 26v-3a13 13 0 0 1 26 0v3" />
          <rect x="8" y="25" width="6" height="10" rx="2" />
          <rect x="34" y="25" width="6" height="10" rx="2" />
          <path d="M37 35c0 3-3 5-8 5h-2" />
          <rect className="gl-accent" x="21" y="38" width="6" height="4" rx="1.5" />
        </G>
      );
    case 'admin':
      return (
        <G>
          <circle cx="17" cy="24" r="8" />
          <circle className="gl-accent" cx="17" cy="24" r="2.5" />
          <path d="M25 24h16v6M35 24v5" />
        </G>
      );
  }
}
