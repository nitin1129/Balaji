/** The headline in the visitor's language, the English name and hours, and one row of actions:
 *  book a ticket, know more, and the Spotify and YouTube Music playlists. */
export default function Hero() {
  return (
    <main className="hero">
      <h1 className="headline" data-t="headline">सफ़र का रेडियो</h1>
      <p className="hero__sub">
        <b id="brand">Bus Radio</b>
        <span aria-hidden="true">·</span>
        <span id="hours">On air 24 hours</span>
      </p>

      {/* one row of actions: book and read more first, then the playlists. Book ticket and Know more are
          plain links (full page loads) because the radio engines belong to this page only. */}
      <nav className="actions" aria-label="Book, learn more, or listen elsewhere">
        <a className="action action--book" href="/book">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6z" fill="none" stroke="currentColor" strokeWidth="1.9" /><path d="M14 5.5v13" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 2" /></svg>
          <span data-t="book">Book ticket</span>
        </a>
        <a className="action action--more" href="/about">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.9" /><path d="M12 11v6M12 7.5v.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
          <span data-t="more">Know more</span>
        </a>
        <a className="action action--listen" id="link-spotify" href="#" target="_blank" rel="noopener">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm4.6 14.4a.62.62 0 0 1-.86.2c-2.35-1.43-5.3-1.76-8.79-.96a.62.62 0 1 1-.28-1.22c3.81-.87 7.08-.5 9.72 1.12.3.18.39.57.21.86zm1.22-2.72a.78.78 0 0 1-1.07.26c-2.69-1.65-6.78-2.13-9.96-1.16a.78.78 0 1 1-.45-1.5c3.63-1.1 8.15-.57 11.23 1.33.37.22.48.7.25 1.07zm.1-2.83C14.7 8.94 9.38 8.76 6.3 9.7a.94.94 0 1 1-.54-1.8c3.53-1.07 9.4-.86 13.1 1.33a.94.94 0 0 1-.95 1.62z" /></svg>
          Spotify
        </a>
        <a className="action action--listen" id="link-ytmusic" href="#" target="_blank" rel="noopener">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 15.6a5.6 5.6 0 1 1 0-11.2 5.6 5.6 0 0 1 0 11.2zm0-10.2a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2zM10.2 9.4l4.4 2.6-4.4 2.6z" /></svg>
          YouTube Music
        </a>
      </nav>
    </main>
  );
}
