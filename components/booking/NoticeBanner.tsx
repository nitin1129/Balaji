import type { PublicSettings } from '@/lib/domain/settings';
import { InfoIcon } from './icons';

/**
 * The admin's notice to customers (Settings, Booking site), over the search on /book and the
 * results on /search: "Pongal rush: book early, buses fill fast." Shown only when switched on and
 * not blank. Plain words: React prints them as text, and Settings refuses < and >.
 */
export function NoticeBanner({ settings, className }: { settings: Pick<PublicSettings, 'noticeOn' | 'noticeText'>; className?: string }) {
  const text = settings.noticeOn ? settings.noticeText?.trim() : '';
  if (!text) return null;
  return (
    // a named aside, not a live region: it is on the page from the start, it is not news
    <aside className={`bk-notice ${className ?? ''}`.trim()} aria-label="Notice">
      <InfoIcon className="bk-notice__icon" />
      <p className="bk-notice__text">{text}</p>
    </aside>
  );
}

export default NoticeBanner;
