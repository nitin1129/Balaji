import { describe, expect, it } from 'vitest';
import { routeBySite } from '@/lib/site-routing';

const APP = 'https://shrijaibalaji.com';
const RADIO = 'https://busradio.shrijaibalaji.com';
const go = (host: string | null, path: string, search = '', radioUrl: string | null = RADIO) =>
  routeBySite({ host, path, search, appUrl: APP, radioUrl: radioUrl ?? undefined });

describe('two addresses', () => {
  it('keeps the radio pages on the radio address', () => {
    expect(go('busradio.shrijaibalaji.com', '/')).toEqual({ kind: 'next' });
    expect(go('busradio.shrijaibalaji.com', '/about')).toEqual({ kind: 'next' });
  });

  it('sends everything else on the radio address to the booking site, path and query kept', () => {
    expect(go('busradio.shrijaibalaji.com', '/book')).toEqual({ kind: 'redirect', url: `${APP}/book` });
    expect(go('busradio.shrijaibalaji.com', '/search', '?from=Chennai')).toEqual({ kind: 'redirect', url: `${APP}/search?from=Chennai` });
    expect(go('busradio.shrijaibalaji.com', '/login')).toEqual({ kind: 'redirect', url: `${APP}/login` });
  });

  it('opens the booking home at the main address', () => {
    expect(go('shrijaibalaji.com', '/')).toEqual({ kind: 'rewrite', path: '/book' });
    expect(go('shrijaibalaji.com', '/book')).toEqual({ kind: 'next' });
    expect(go('shrijaibalaji.com', '/admin')).toEqual({ kind: 'next' });
  });

  it('sends the About page and "back to the radio" to the radio address', () => {
    expect(go('shrijaibalaji.com', '/about')).toEqual({ kind: 'redirect', url: `${RADIO}/about` });
    expect(go('shrijaibalaji.com', '/radio')).toEqual({ kind: 'redirect', url: `${RADIO}/` });
  });

  it('matches the address whatever its case', () => {
    expect(go('BusRadio.ShriJaiBalaji.com', '/book')).toEqual({ kind: 'redirect', url: `${APP}/book` });
  });

  it('leaves any other address alone', () => {
    expect(go('localhost:3000', '/')).toEqual({ kind: 'next' });
    expect(go(null, '/book')).toEqual({ kind: 'next' });
  });
});

describe('one address (no RADIO_URL)', () => {
  it('changes nothing, and /radio goes home to the radio', () => {
    expect(go('shrijaibalaji.com', '/', '', null)).toEqual({ kind: 'next' });
    expect(go('shrijaibalaji.com', '/about', '', null)).toEqual({ kind: 'next' });
    expect(go('shrijaibalaji.com', '/radio', '', null)).toEqual({ kind: 'redirect', url: '/' });
  });

  it('treats RADIO_URL equal to APP_URL as one address', () => {
    expect(go('shrijaibalaji.com', '/', '', APP)).toEqual({ kind: 'next' });
  });
});
