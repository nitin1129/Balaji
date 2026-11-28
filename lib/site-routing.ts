/*
 * One app, two addresses (optional). With RADIO_URL set, e.g.
 *   APP_URL   = https://shrijaibalaji.com            the booking site, sign-in and the staff areas
 *   RADIO_URL = https://busradio.shrijaibalaji.com   the radio and its About page
 * each address shows only its own half and sends anything else across:
 *   - the radio address keeps /, /about; every other page goes to the same path on APP_URL
 *   - the booking address shows the booking home at / and sends /about to the radio
 *   - /radio, on either, is "back to the radio" (the booking pages link there)
 * Without RADIO_URL everything stays on one address, as before: / is the radio, /radio goes to it.
 */

export type SiteRoute =
  | { kind: 'next' }
  | { kind: 'rewrite'; path: string }
  | { kind: 'redirect'; url: string };

const RADIO_PAGES = new Set(['/', '/about']);

const hostOf = (url: string | undefined): string | null => {
  if (!url) return null;
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return null;
  }
};

const join = (base: string, pathAndSearch: string) => base.replace(/\/+$/, '') + pathAndSearch;

export function routeBySite(input: {
  host: string | null;
  path: string;
  search: string;
  appUrl: string | undefined;
  radioUrl: string | undefined;
}): SiteRoute {
  const { path, search } = input;
  const host = (input.host ?? '').toLowerCase();
  const appHost = hostOf(input.appUrl);
  const radioHost = hostOf(input.radioUrl);
  const split = Boolean(appHost && radioHost && appHost !== radioHost);

  if (path === '/radio' || path === '/radio/') {
    return split ? { kind: 'redirect', url: join(input.radioUrl!, '/') } : { kind: 'redirect', url: '/' };
  }
  if (!split) return { kind: 'next' };

  if (host === radioHost) {
    if (RADIO_PAGES.has(path)) return { kind: 'next' };
    return { kind: 'redirect', url: join(input.appUrl!, path + search) };
  }
  if (host === appHost) {
    if (path === '/') return { kind: 'rewrite', path: '/book' };
    if (path === '/about') return { kind: 'redirect', url: join(input.radioUrl!, '/about') };
  }
  // some other address (the host's own preview link, a bare IP): leave it as it is
  return { kind: 'next' };
}
