import type { BookingChannel, BookingStatus } from '@/lib/domain/booking';

/* The Bookings list's address: its filters and page. Shared by the filters (in the browser) and the
   list's pages (on the server). */

export type BookingFilterValues = {
  q: string;
  date: string;
  status: BookingStatus | '';
  channel: BookingChannel | '';
  route: number | '';
  bus: number | '';
};

export function bookingsHref(base: string, f: Partial<BookingFilterValues>, page = 1): string {
  const p = new URLSearchParams();
  if (f.q) p.set('q', f.q);
  if (f.date) p.set('date', f.date);
  if (f.status) p.set('status', f.status);
  if (f.channel) p.set('channel', f.channel);
  if (f.route) p.set('route', String(f.route));
  if (f.bus) p.set('bus', String(f.bus));
  if (page > 1) p.set('page', String(page));
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}

