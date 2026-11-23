'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { CloseIcon, SearchIcon } from '@/components/icons';

/**
 * Search the staff list by name, phone or email (or the crew list, with its own label and words). A plain GET form underneath, so Enter works
 * before the page's script has loaded; once it has, the list follows the typing after a short
 * pause, keeping the role filter, without adding a history entry per letter.
 */
export default function StaffSearch({
  role,
  status,
  label = 'Search staff',
  placeholder = 'Name, phone or email',
}: {
  role?: string;
  /** Kept with the search, like the role (the crew list's "Disabled" view). */
  status?: string;
  label?: string;
  placeholder?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [value, setValue] = useState(params.get('q') ?? '');
  const [busy, startTransition] = useTransition();
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const go = (q: string) => {
    const next = new URLSearchParams();
    if (role) next.set('role', role);
    if (status) next.set('status', status);
    if (q.trim()) next.set('q', q.trim());
    const query = next.toString();
    startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  };

  return (
    <form
      className="sf-search"
      role="search"
      action={pathname}
      onSubmit={(event) => {
        event.preventDefault();
        window.clearTimeout(timer.current);
        go(value);
      }}
    >
      {role ? <input type="hidden" name="role" value={role} /> : null}
      {status ? <input type="hidden" name="status" value={status} /> : null}
      <label className="sr-only" htmlFor="sf-q">
        {label}
      </label>
      <span className="sf-search__icon" aria-hidden="true">
        {busy ? <span className="st-btn__spinner" /> : <SearchIcon />}
      </span>
      <input
        id="sf-q"
        className="st-input sf-search__input"
        type="search"
        name="q"
        value={value}
        placeholder={placeholder}
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        maxLength={100}
        onChange={(event) => {
          const q = event.target.value;
          setValue(q);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => go(q), 250);
        }}
      />
      {value ? (
        <button
          type="button"
          className="sf-search__clear"
          onClick={() => {
            setValue('');
            window.clearTimeout(timer.current);
            go('');
            document.getElementById('sf-q')?.focus();
          }}
        >
          <CloseIcon />
          <span className="sr-only">Clear search</span>
        </button>
      ) : null}
    </form>
  );
}
