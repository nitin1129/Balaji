'use client';

import '@/styles/staff/notices.css';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { BellIcon } from '@/components/chat/icons';
import { badgeText } from '@/lib/domain/chat';
import { formatTimeAgo } from '@/lib/format';
import { setNoticeCount, useBadges } from './badges';

/* The bell in the staff top bar: a 40 px button with the unread count (capped "9+"), opening the
   latest 20 notices below it. Escape or a click outside closes it and focus goes back to the bell.
   Opening a notice marks it read; "Mark all read" clears the count. */

type Notice = { id: number; kind: string; text: string; href: string; at: string; read: boolean };

const post = (body: unknown) =>
  fetch('/api/notifications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
    keepalive: true,
  });

export default function Bell({ pathname }: { pathname: string }) {
  const { notices } = useBadges(pathname);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notice[] | null>(null);
  const [failed, setFailed] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const titleId = useId();

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch('/api/notifications', { cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { items: Notice[]; unread: number };
      setItems(data.items);
      setNoticeCount(data.unread);
    } catch {
      setFailed(true);
    }
  }, []);

  const close = useCallback((focus = true) => {
    setOpen(false);
    if (focus) requestAnimationFrame(() => buttonRef.current?.focus());
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  // a page change closes it
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    };
    const onDown = (event: PointerEvent) => {
      const t = event.target as Node;
      if (!panelRef.current?.contains(t) && !buttonRef.current?.contains(t)) close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open, close]);

  const readAll = async () => {
    setItems((list) => list?.map((n) => ({ ...n, read: true })) ?? list);
    setNoticeCount(0);
    try {
      await post({ all: true });
    } catch {
      // the next poll puts the right count back
    }
  };

  const openOne = (n: Notice) => {
    if (n.read) return;
    setNoticeCount(notices - 1);
    void post({ ids: [n.id] }).catch(() => {});
  };

  const label = notices > 0 ? `Notices, ${notices} unread` : 'Notices';
  const now = new Date();
  const unreadHere = items?.some((n) => !n.read) ?? notices > 0;

  return (
    <div className="st-bell">
      <button
        ref={buttonRef}
        type="button"
        className="st-iconbtn st-bell__btn"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={label}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <BellIcon />
        {notices > 0 ? (
          <span className="st-bell__count" aria-hidden="true">
            {badgeText(notices)}
          </span>
        ) : null}
        <span className="st-tip st-bell__tip" aria-hidden="true">
          Notices
        </span>
      </button>

      {open ? (
        <div ref={panelRef} id={panelId} className="st-bell__panel" role="region" aria-labelledby={titleId}>
          <div className="st-bell__head">
            <h2 className="st-bell__title" id={titleId}>
              Notices
            </h2>
            {unreadHere ? (
              <button type="button" className="st-bell__all" onClick={readAll}>
                Mark all read
              </button>
            ) : null}
          </div>
          {failed ? (
            <p className="st-bell__empty">
              Notices did not load.{' '}
              <button type="button" className="st-bell__all" onClick={() => void load()}>
                Try again
              </button>
            </p>
          ) : items === null ? (
            <p className="st-bell__empty" role="status">
              Loading notices…
            </p>
          ) : items.length === 0 ? (
            <p className="st-bell__empty">Nothing yet. New enquiries, chat messages and requests that need you show here.</p>
          ) : (
            <ul className="st-bell__list">
              {items.map((n) => (
                <li key={n.id}>
                  <Link className="st-bell__item" data-unread={!n.read || undefined} href={n.href} onClick={() => openOne(n)}>
                    <span className="st-bell__dot" aria-hidden="true" />
                    <span className="st-bell__what">
                      <span className="st-bell__text">
                        {!n.read ? <span className="sr-only">Unread: </span> : null}
                        {n.text}
                      </span>
                      <time className="st-bell__when" dateTime={n.at}>
                        {formatTimeAgo(new Date(n.at), now)}
                      </time>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
