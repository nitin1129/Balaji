import { signOutAction } from '@/lib/server/auth-actions';

/** Sign out and land on /login. A plain form, so it works without JavaScript. */
export default function SignOutButton({ label = 'Sign out', className = 'auth-btn auth-btn--quiet' }: { label?: string; className?: string }) {
  return (
    <form action={signOutAction}>
      <button className={className} type="submit">
        {label}
      </button>
    </form>
  );
}
