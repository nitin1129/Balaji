import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { baseAuthConfig } from '@/lib/auth.config';
import { logActivity } from '@/lib/server/activity';
import { logError } from '@/lib/server/log';
import { MAX_PASSWORD, verifyLogin } from '@/lib/server/users';

/*
 * One sign-in for every role (admin, ticket team, conductor, agent, customer): email or phone,
 * and a password. Sessions are signed cookies (JWT), so no database adapter is needed.
 * Google sign-in for customers comes later, when the client provides the keys.
 */
export const { handlers, auth, signIn, signOut } = NextAuth(() => {
  const base = baseAuthConfig();
  return {
    ...base,
    providers: [
      Credentials({
        id: 'credentials',
        name: 'Bus Radio',
        credentials: {
          identifier: { label: 'Email or phone', type: 'text' },
          password: { label: 'Password', type: 'password' },
        },
        async authorize(credentials) {
          const identifier = typeof credentials?.identifier === 'string' ? credentials.identifier : '';
          const password = typeof credentials?.password === 'string' ? credentials.password : '';
          if (identifier.length > 191 || password.length > MAX_PASSWORD) return null;
          const user = await verifyLogin(identifier, password);
          if (!user) return null;
          // a missing log line must never stop someone signing in
          await logActivity(user.id, 'sign_in', 'user', user.id).catch((error) => {
            logError('Could not log the sign-in', error);
          });
          return { id: String(user.id), role: user.role, name: user.name, busId: user.busId, sessionVersion: user.sessionVersion };
        },
      }),
    ],
  };
});
