'use server';

import { AuthError } from 'next-auth';
import { signIn, signOut } from '@/lib/auth';
import { safeNext } from '@/lib/roles';
import { logError } from '@/lib/server/log';
import { formatPhone } from '@/lib/format';
import { loginBlock, SignupError, signUpCustomer, type SignupField } from '@/lib/server/users';

export type SignInState = { error: string | null; identifier: string };

const NO_MATCH = 'That email or phone and password don’t match. Check both and try again.';

/**
 * The /login form. On success the browser goes back to /login, which now sees the session and
 * sends the person on: to `next` if it was given, else to the home of their role.
 * Every failure gets the same message, so it never tells which half was wrong.
 */
export async function signInAction(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const identifier = String(formData.get('identifier') ?? '').trim();
  const password = String(formData.get('password') ?? '');
  const next = safeNext(formData.get('next'));

  if (!identifier || !password) {
    return { error: 'Type your email or phone, and your password.', identifier };
  }

  try {
    await signIn('credentials', {
      identifier,
      password,
      redirectTo: next ? `/login?next=${encodeURIComponent(next)}` : '/login',
    });
  } catch (error) {
    // a wrong password comes back as an AuthError; the redirect on success must go through
    if (error instanceof AuthError) {
      // an agent with the right password who is waiting for approval, or switched off, is told why
      const block = await loginBlock(identifier, password).catch(() => null);
      if (block?.kind === 'pending') {
        return { error: `Your agent account is waiting for approval. We will call you on ${formatPhone(block.phone)}.`, identifier };
      }
      if (block?.kind === 'disabled') return { error: 'Your agent account is switched off. Call Bus Radio.', identifier };
      return { error: NO_MATCH, identifier };
    }
    throw error;
  }
  return { error: null, identifier };
}

export type SignUpState = {
  errors: Partial<Record<SignupField | 'form', string>>;
  values: { name: string; phone: string; email: string };
};

/**
 * The /signup form: create the customer, sign them straight in, and send them back to `next`
 * (where they were going) or to /book. The password is never sent back to the form.
 */
export async function signUpAction(_prev: SignUpState, formData: FormData): Promise<SignUpState> {
  const values = {
    name: String(formData.get('name') ?? '').slice(0, 191),
    phone: String(formData.get('phone') ?? '').slice(0, 32),
    email: String(formData.get('email') ?? '').slice(0, 191),
  };
  const password = String(formData.get('password') ?? '');
  const next = safeNext(formData.get('next'));

  try {
    await signUpCustomer({ ...values, password });
  } catch (error) {
    if (error instanceof SignupError) return { errors: { [error.field]: error.message }, values };
    logError('Sign-up failed', error);
    return { errors: { form: 'We couldn’t create your account just now. Try again in a minute.' }, values };
  }

  try {
    await signIn('credentials', { identifier: values.email, password, redirectTo: next ?? '/book' });
  } catch (error) {
    // the account exists; only the automatic sign-in failed, so send them to sign in by hand
    if (error instanceof AuthError) {
      return { errors: { form: 'Your account is ready. Sign in with your email and password.' }, values };
    }
    throw error;
  }
  return { errors: {}, values };
}

/** Staff sign out to the login page. */
export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: '/login' });
}

/** From the booking pages: back to the booking front page, signed out. */
export async function signOutToBookingAction(): Promise<void> {
  await signOut({ redirectTo: '/book' });
}
