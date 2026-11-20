/** The simple frame for the inner pages (booking, about): a route-board header, the page body,
 *  and the way back to the radio. Cream paper and red livery, like the bus. */
export default function PageShell({ title, kicker, children }: { title: string; kicker: string; children: React.ReactNode }) {
  return (
    <div className="page">
      <header className="page__head">
        <a className="page__back" href="/">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Back to the radio
        </a>
        <p className="page__brand">Bus Radio</p>
      </header>
      <main className="page__main">
        <div className="page__board">
          <p className="page__kicker">{kicker}</p>
          <h1 className="page__title">{title}</h1>
        </div>
        {children}
      </main>
    </div>
  );
}
