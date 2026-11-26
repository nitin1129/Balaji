/* Chat and notice icons, drawn like the staff set (components/icons.tsx): a 20 x 20 grid, a 1.5px
   round stroke in currentColor, decorative (the control beside them carries the words). */

import type { Icon, IconProps } from '@/components/icons';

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

export const ChatIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M4.5 4h11A1.5 1.5 0 0 1 17 5.5v7a1.5 1.5 0 0 1-1.5 1.5H9l-3.5 3v-3h-1A1.5 1.5 0 0 1 3 12.5v-7A1.5 1.5 0 0 1 4.5 4Z" />
    <path d="M6.5 8h7M6.5 10.75h4.5" />
  </Svg>
);

export const BellIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M5.5 13.5V9a4.5 4.5 0 0 1 9 0v4.5l1.25 1.5H4.25Z" />
    <path d="M8.25 16.75a1.9 1.9 0 0 0 3.5 0" />
  </Svg>
);

export const SendIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M3.5 10 16.5 4l-4.5 12.5-2.25-5.25Z" />
    <path d="m9.75 11.25 6.75-7.25" />
  </Svg>
);

export const PhotoIcon: Icon = (p) => (
  <Svg {...p}>
    <rect x="3" y="4" width="14" height="12" rx="2" />
    <circle cx="7.5" cy="8.5" r="1.25" />
    <path d="m17 13-3.5-3.5L6 16" />
  </Svg>
);

export const RetryIcon: Icon = (p) => (
  <Svg {...p}>
    <path d="M15.5 10a5.5 5.5 0 1 1-1.6-3.9" />
    <path d="M15.5 3.75v3.5H12" />
  </Svg>
);
