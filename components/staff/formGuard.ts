'use client';

import { useEffect, useRef, useState } from 'react';

/* What every staff form shares besides its look:
   - Unsaved changes are never lost by accident. While any form on the page has changes, a click on
     an in-app link (the sidebar, the back arrow, the breadcrumbs, the tabs, Cancel) asks first, and
     closing or reloading the tab gets the browser's own warning. Code that moves on its own (the
     fares route picker) asks through confirmLeave().
   - Ctrl+S (Cmd+S on a Mac) saves the form the cursor is in when it has changes, or the only form
     with changes; with nothing to save the key is left to the browser.
   - "Saved" stays on a form for a moment after it saves, even when the page reloads its data and
     the form starts afresh. */

export const LEAVE_MESSAGE = 'You have unsaved changes. Leave without saving?';

type Entry = { dirty: boolean; root: () => HTMLElement | null; submit: () => void };

const entries = new Set<Entry>();
/** Set once someone has agreed to leave, so a full page load after it does not ask a second time. */
let leaving = false;

const anyDirty = () => [...entries].some((e) => e.dirty);

/** Whether a form inside `el` holds changes not saved yet (an edit card checks before it closes). */
export function dirtyWithin(el: HTMLElement | null): boolean {
  if (!el) return false;
  return [...entries].some((e) => {
    const root = e.root();
    return e.dirty && root !== null && el.contains(root);
  });
}

/** For code that navigates by itself: true when there is nothing to lose or the person agrees. */
export function confirmLeave(): boolean {
  if (!anyDirty()) return true;
  if (!window.confirm(LEAVE_MESSAGE)) return false;
  agreeToLeave();
  return true;
}

function agreeToLeave() {
  leaving = true;
  // a client-side move keeps this page's script: forget the answer once the move is under way
  window.setTimeout(() => {
    leaving = false;
  }, 1500);
}

function onClick(event: MouseEvent) {
  if (!anyDirty() || event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; // a new tab or window: nothing is lost
  const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
  if (!link || link.hasAttribute('download')) return;
  if (link.target && link.target !== '_self') return;
  let to: URL;
  try {
    to = new URL(link.href, window.location.href);
  } catch {
    return;
  }
  // somewhere else entirely: the browser's own warning covers it
  if (to.origin !== window.location.origin) return;
  // a jump within this page (the section links)
  if (to.pathname === window.location.pathname && to.search === window.location.search) return;
  if (window.confirm(LEAVE_MESSAGE)) {
    agreeToLeave();
    return;
  }
  // stay: stop the browser and keep the click from reaching next/link's handler
  event.preventDefault();
  event.stopPropagation();
}

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!anyDirty() || leaving) return;
  event.preventDefault();
  // older browsers want a value here to show the warning
  event.returnValue = '';
}

function onKeyDown(event: KeyboardEvent) {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
  if (event.isComposing) return;
  const active = document.activeElement;
  const here = [...entries].find((e) => {
    const root = e.root();
    return root !== null && active !== null && root.contains(active);
  });
  const dirty = [...entries].filter((e) => e.dirty);
  // the form the cursor is in, if it has changes; else the only form with changes
  const target = here ? (here.dirty ? here : undefined) : dirty.length === 1 ? dirty[0] : undefined;
  // nothing to save: the key is the browser's again
  if (!target) return;
  event.preventDefault();
  // holding the keys down saves once
  if (event.repeat) return;
  target.submit();
}

function listen(on: boolean) {
  const how = on ? 'addEventListener' : 'removeEventListener';
  window[how]('click', onClick as EventListener, true);
  window[how]('beforeunload', onBeforeUnload as EventListener);
  window[how]('keydown', onKeyDown as EventListener);
}

/**
 * Register a form with the page: `dirty` while it holds changes, `root` the element it lives in
 * (for Ctrl+S), `submit` what Ctrl+S does (usually the form's requestSubmit).
 */
export function useFormGuard({ dirty, root, submit }: { dirty: boolean; root: React.RefObject<HTMLElement | null>; submit?: () => void }) {
  const entry = useRef<Entry | null>(null);
  const submitRef = useRef(submit);
  useEffect(() => {
    submitRef.current = submit;
  });

  useEffect(() => {
    const e: Entry = {
      dirty: false,
      root: () => root.current,
      submit: () => {
        if (submitRef.current) submitRef.current();
        else if (root.current instanceof HTMLFormElement) root.current.requestSubmit();
      },
    };
    entry.current = e;
    if (entries.size === 0) listen(true);
    entries.add(e);
    return () => {
      entries.delete(e);
      if (entries.size === 0) listen(false);
    };
  }, [root]);

  useEffect(() => {
    if (entry.current) entry.current.dirty = dirty;
  }, [dirty]);
}

/* ---------- "Saved", for a moment ---------- */

const SAVED_FOR = 2600;
const savedAt = new Map<string, number>();

/**
 * `[saved, markSaved]`: `saved` is true for a couple of seconds after `markSaved()`. Keyed, so a
 * form that is rebuilt with the saved values (its page refreshed) still shows it.
 */
export function useSavedFlash(key: string): [boolean, () => void] {
  const [saved, setSaved] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const show = (left: number) => {
    setSaved(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaved(false), left);
  };

  useEffect(() => {
    const at = savedAt.get(key);
    const left = at === undefined ? 0 : SAVED_FOR - (Date.now() - at);
    // a form rebuilt right after its own save picks the moment up where it was
    if (left > 200) {
      const start = window.setTimeout(() => show(left), 0);
      return () => window.clearTimeout(start);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, [key]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return [
    saved,
    () => {
      savedAt.set(key, Date.now());
      show(SAVED_FOR);
    },
  ];
}

/** "Ctrl S" or "⌘ S", for the hint in the action bar; empty until the browser is known. */
export function useSaveKeyLabel(): string {
  const [label, setLabel] = useState('');
  useEffect(() => {
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    const id = window.setTimeout(() => setLabel(mac ? '⌘ S' : 'Ctrl S'), 0);
    return () => window.clearTimeout(id);
  }, []);
  return label;
}
