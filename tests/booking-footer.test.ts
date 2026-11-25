import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import FooterView from '@/components/booking/FooterView';
import { NoticeBanner } from '@/components/booking/NoticeBanner';
import { SETTING_DEFAULTS } from '@/lib/domain/settings';

const footer = (over: Partial<typeof SETTING_DEFAULTS>) => renderToStaticMarkup(createElement(FooterView, { me: null, settings: { ...SETTING_DEFAULTS, ...over } }));

describe('the booking footer', () => {
  it('shows no "Need help?" while neither a phone nor an email is set', () => {
    const html = footer({ officeAddress: '12 Anna Salai, Chennai' });
    expect(html).not.toContain('Need help?');
    expect(html).not.toContain('Anna Salai');
  });

  it('shows the phone as a tel: link and the email as a mailto: link', () => {
    const html = footer({ supportPhone: '9840012345', supportEmail: 'help@busradio.in', officeAddress: '12 Anna Salai\nChennai', gstin: '33ABCDE1234F1Z5' });
    expect(html).toContain('Need help?');
    expect(html).toContain('href="tel:+919840012345"');
    expect(html).toContain('98400 12345');
    expect(html).toContain('href="mailto:help@busradio.in"');
    expect(html).toContain('Anna Salai');
    expect(html).toContain('GSTIN 33ABCDE1234F1Z5');
  });

  it('shows a phone alone', () => {
    const html = footer({ supportPhone: '9840012345' });
    expect(html).toContain('Need help?');
    expect(html).not.toContain('mailto:');
  });
});

describe('the booking site notice', () => {
  it('shows only when switched on with words in it', () => {
    const banner = (over: Partial<typeof SETTING_DEFAULTS>) => renderToStaticMarkup(createElement(NoticeBanner, { settings: { ...SETTING_DEFAULTS, ...over } }));
    expect(banner({ noticeOn: false, noticeText: 'Pongal rush: book early.' })).toBe('');
    expect(banner({ noticeOn: true, noticeText: null })).toBe('');
    const html = banner({ noticeOn: true, noticeText: 'Pongal rush: book early & buses fill fast.' });
    expect(html).toContain('Pongal rush: book early &amp; buses fill fast.');
    // an aside with a name, not a live region: it is there when the page opens, it is not news
    expect(html).toContain('<aside');
    expect(html).toContain('aria-label="Notice"');
    expect(html).not.toContain('role="status"');
  });
});
