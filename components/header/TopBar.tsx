import FullscreenButton from './FullscreenButton';

/** Top of the page: the route-board clock (date, time, weather), the passenger count, the
 *  full-screen button and the language button. The app engine keeps the clock and count live and fills the language menu. */
export default function TopBar() {
  return (
    <header className="top">
      <time className="clock" id="clock">
        <span className="clock__date" id="clock-date" />
        <span className="clock__row">
          <span className="clock__time" id="clock-time">--:--</span>
          <span className="clock__wx" id="wx" hidden />
        </span>
      </time>
      <div className="top__right">
        <p className="riders" title="Passengers listening right now">
          <span className="riders__dot" aria-hidden="true" />
          <b id="riders">0</b>{' '}
          {/* the real count, filled in only for a signed-in admin (before the label: CSS styles the label as the last child) */}
          <span className="riders__real" id="riders-real" title="Real listeners right now (only admins see this)" hidden />{' '}
          <span data-t="riders">यात्री सवार</span>
        </p>
        <FullscreenButton />
        <div className="lang">
          <button className="lang__btn" id="lang-btn" type="button" aria-haspopup="true" aria-expanded="false" aria-controls="lang-menu">
            <span className="lang__glyph" id="lang-glyph">हि</span>
            <span className="sr">Change language</span>
            <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <ul className="lang__menu" id="lang-menu" role="menu" hidden />
        </div>
      </div>
    </header>
  );
}
