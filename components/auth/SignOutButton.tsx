import { signOutAction, signOutToBookingAction } from '@/lib/server/auth-actions';

/** Sign out and land on /login (or /book, from the booking pages). A plain form, so it works without JavaScript. */
export default function SignOutButton({
  label = 'Sign out',
  className = 'auth-btn auth-btn--quiet',
  to = 'login',
}: {
  label?: string;
  className?: string;
  to?: 'login' | 'book';
}) {
  return (
    <form action={to === 'book' ? signOutToBookingAction : signOutAction}>
      <button className={className} type="submit">
        {label}
      </button>
    </form>
  );
}
