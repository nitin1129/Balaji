import type { Metadata } from 'next';
import BookingsPage, { type BookingsSearch } from '@/components/staff/bookings/BookingsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Bookings · Bus Radio ticket team' };

export default async function TeamBookings({ searchParams }: { searchParams: Promise<Partial<BookingsSearch>> }) {
  const me = await requireRole('team');
  return <BookingsPage me={me} base="/team/bookings" search={await searchParams} />;
}
