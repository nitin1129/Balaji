import type { Metadata } from 'next';
import BookingPage from '@/components/staff/bookings/BookingPage';
import { requireRole } from '@/lib/server/guard';

export const metadata: Metadata = { title: 'Booking · Bus Radio admin' };

export default async function AdminBooking({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireRole('admin');
  const { id } = await params;
  return <BookingPage me={me} area="admin" bookingId={id} />;
}
