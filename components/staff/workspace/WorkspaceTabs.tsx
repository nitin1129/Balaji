'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ChatIcon } from '@/components/chat/icons';
import { InboxIcon, SeatIcon, type Icon } from '@/components/icons';

/* The enquiry workspace's three parts. Wide screens show them side by side (styles/staff/workspace.css);
   below that they are tabs: Enquiry | Seats | Chat. Every part stays mounted, so a half-typed chat
   message or the seats picked on the map survive switching. The address keeps the tab (#seats,
   #chat) so a link from the Chats list opens on the chat; any button with data-tw-go="seats" inside
   switches too ("Go to the seat map"). */

export type TabId = 'enquiry' | 'seats' | 'chat';

const TABS: { id: TabId; label: string; icon: Icon }[] = [
  { id: 'enquiry', label: 'Enquiry', icon: InboxIcon },
  { id: 'seats', label: 'Seats', icon: SeatIcon },
  { id: 'chat', label: 'Chat', icon: ChatIcon },
];

const isTab = (v: string): v is TabId => v === 'enquiry' || v === 'seats' || v === 'chat';

export default function WorkspaceTabs({ enquiry, seats, chat }: { enquiry: React.ReactNode; seats: React.ReactNode; chat: React.ReactNode }) {
  const uid = useId();
  const [tab, setTab] = useState<TabId>('enquiry');
  const rootRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({ enquiry: null, seats: null, chat: null });

  // the address picks the tab on arrival (#chat from the Chats list), and when it changes
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1);
      if (isTab(h)) setTab(h);
    };
    fromHash();
    window.addEventListener('hashchange', fromHash);
    return () => window.removeEventListener('hashchange', fromHash);
  }, []);

  function show(next: TabId, focus = false) {
    setTab(next);
    try {
      window.history.replaceState(window.history.state, '', next === 'enquiry' ? window.location.pathname + window.location.search : `#${next}`);
    } catch {
      // the address is a convenience only
    }
    if (focus) tabRefs.current[next]?.focus();
    // a switch from far down the page lands at the top of the new part, under the tabs
    const top = rootRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) rootRef.current?.scrollIntoView({ block: 'start' });
  }

  function onKey(event: React.KeyboardEvent, i: number) {
    const last = TABS.length - 1;
    const to = event.key === 'ArrowRight' ? (i === last ? 0 : i + 1) : event.key === 'ArrowLeft' ? (i === 0 ? last : i - 1) : event.key === 'Home' ? 0 : event.key === 'End' ? last : -1;
    if (to < 0) return;
    event.preventDefault();
    show(TABS[to].id, true);
  }

  function onClick(event: React.MouseEvent) {
    const go = (event.target as Element).closest<HTMLElement>('[data-tw-go]')?.dataset.twGo ?? '';
    if (isTab(go)) show(go);
  }

  const parts: Record<TabId, React.ReactNode> = { enquiry, seats, chat };

  return (
    <div className="tw-work" data-tab={tab} ref={rootRef} onClick={onClick}>
      <div className="tw-tabs" role="tablist" aria-label="Parts of this enquiry">
        {TABS.map((t, i) => {
          const TabIcon = t.icon;
          return (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`${uid}-tab-${t.id}`}
              className="tw-tab"
              aria-selected={tab === t.id}
              aria-controls={`${uid}-part-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => show(t.id)}
              onKeyDown={(e) => onKey(e, i)}
            >
              <TabIcon />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>
      {TABS.map((t) => (
        <div
          key={t.id}
          className={`tw-col tw-col--${t.id}`}
          id={`${uid}-part-${t.id}`}
          role="tabpanel"
          aria-labelledby={`${uid}-tab-${t.id}`}
          data-on={tab === t.id || undefined}
        >
          {t.id === 'chat' ? <span id="chat" className="tw-anchor" /> : null}
          {parts[t.id]}
        </div>
      ))}
    </div>
  );
}
