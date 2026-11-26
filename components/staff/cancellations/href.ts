import type { BadgeTone } from '../Badge';

/* The Cancellations list's address (its tab, search, travel day and page), shared by the filters in
   the browser, the list on the server and the detail page's back arrow, which returns to the list
   exactly as it was left. Kept free of server code so the browser can use it. */

export type CxTab = 'requested' | 'approved' | 'done' | 'all';
export type CxStatus = 'requested' | 'approved' | 'declined' | 'refunded';

export const CX_TABS: { id: CxTab; label: string }[] = [
  { id: 'requested', label: 'To decide' },
  { id: 'approved', label: 'Refund to pay' },
  { id: 'done', label: 'Done' },
  { id: 'all', label: 'All' },
];

export const CX_STATUS: Record<CxStatus, { label: string; tone: BadgeTone }> = {
  requested: { label: 'To decide', tone: 'warning' },
  approved: { label: 'Refund to pay', tone: 'info' },
  refunded: { label: 'Refunded', tone: 'success' },
  declined: { label: 'Declined', tone: 'neutral' },
};

export type CxFilter = { tab: CxTab; q: string; date: string };

const isTab = (v: string): v is CxTab => CX_TABS.some((t) => t.id === v);
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** The list's query string, without the "?": the tab only when it is not To decide, page only past 1. */
export function cxQuery(f: Partial<CxFilter>, page = 1): string {
  const p = new URLSearchParams();
  if (f.tab && f.tab !== 'requested') p.set('tab', f.tab);
  if (f.q) p.set('q', f.q);
  if (f.date) p.set('date', f.date);
  if (page > 1) p.set('page', String(page));
  return p.toString();
}

export function cxHref(base: string, f: Partial<CxFilter>, page = 1): string {
  const s = cxQuery(f, page);
  return s ? `${base}?${s}` : base;
}

/** The list's filter and page from an address's values, every one checked. */
export function cxFrom(get: (key: string) => string): { filter: CxFilter; page: number } {
  const tab = get('tab');
  const date = get('date');
  const page = Math.trunc(Number(get('page')));
  return {
    filter: { tab: isTab(tab) ? tab : 'requested', q: get('q').trim().slice(0, 60), date: isDay(date) ? date : '' },
    page: Number.isFinite(page) && page > 1 ? Math.min(page, 10_000) : 1,
  };
}

/** One cancellation's page, carrying the list's view so its back arrow returns to it. */
export function cxDetailHref(base: string, id: number, listQuery: string): string {
  return listQuery ? `${base}/${id}?back=${encodeURIComponent(listQuery)}` : `${base}/${id}`;
}

/** The detail page's back arrow: the list as it was left (only the list's own, checked values). */
export function cxBackHref(base: string, back: string): string {
  const p = new URLSearchParams(back.slice(0, 300));
  const { filter, page } = cxFrom((k) => p.get(k) ?? '');
  return cxHref(base, filter, page);
}
