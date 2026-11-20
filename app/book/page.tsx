import type { Metadata } from 'next';
import PageShell from '@/components/pages/PageShell';
import BookingForm from '@/components/booking/BookingForm';

export const metadata: Metadata = { title: 'Book a ticket · Bus Radio' };

export default function BookPage() {
  return (
    <PageShell kicker="Tickets" title="Book a seat on the bus">
      <p className="page__lead">Pick where you are going and when. Booking opens soon; the form is ready for it.</p>
      <BookingForm />
    </PageShell>
  );
}
