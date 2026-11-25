import type { Metadata } from 'next';
import BookingsPage, { type BookingsSearch } from '@/components/staff/bookings/BookingsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Bookings · Bus Radio admin' };

export default async function AdminBookings({ searchParams }: { searchParams: Promise<Partial<BookingsSearch>> }) {
  const me = await requireRole('admin');
  return <BookingsPage me={me} base="/admin/bookings" search={await searchParams} />;
}
