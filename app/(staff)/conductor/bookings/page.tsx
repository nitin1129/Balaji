import type { Metadata } from 'next';
import BookingsPage, { type BookingsSearch } from '@/components/staff/bookings/BookingsPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Bookings · Bus Radio conductor' };

/** The bookings on the trips this conductor works, his own sales and the office's (listBookings keeps to his trips). */
export default async function ConductorBookings({ searchParams }: { searchParams: Promise<Partial<BookingsSearch>> }) {
  const me = await requireRole('conductor');
  return (
    <BookingsPage
      me={me}
      base="/conductor/bookings"
      search={await searchParams}
      description="Bookings on your trips, newest first, yours and the office’s. Find one by its code, the phone number or a passenger’s name."
    />
  );
}
