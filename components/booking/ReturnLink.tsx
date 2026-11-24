'use client';

/**
 * Log in or Sign up, coming back to this very page afterwards: the address is read just before the
 * link is used, so a results list filtered after it loaded comes back filtered.
 */
export default function ReturnLink({ to, fallback, className, id, children }: { to: '/login' | '/signup'; fallback: string; className?: string; id?: string; children: React.ReactNode }) {
  const refresh = (a: HTMLAnchorElement) => {
    a.href = `${to}?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
  };
  return (
    <a
      id={id}
      className={className}
      href={`${to}?next=${encodeURIComponent(fallback)}`}
      onPointerDown={(e) => refresh(e.currentTarget)}
      onFocus={(e) => refresh(e.currentTarget)}
      onClick={(e) => refresh(e.currentTarget)}
    >
      {children}
    </a>
  );
}
