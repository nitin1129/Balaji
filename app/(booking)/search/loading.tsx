import Wordmark from '@/components/auth/Wordmark';

/** While a search runs: the page's own shape in placeholder blocks, so nothing jumps when the list lands. */
export default function SearchLoading() {
  return (
    <div className="bk bk--search" aria-busy="true">
      <div className="bk-night bk-night--short">
        <header className="bk-head">
          <div className="bk-head__in">
            <Wordmark tone="night" className="bk-head__wm" />
          </div>
        </header>
        <div className="bk-sr__top">
          <div className="bk-mod">
            <div className="bk-mod__head">
              <span className="bk-sk bk-sk--night bk-sk--title" />
              <span className="bk-sk bk-sk--night bk-sk--sub" />
            </div>
          </div>
        </div>
      </div>
      <main className="bk-sr">
        <p className="sr-only" role="status">
          Finding buses
        </p>
        <div className="bk-days">
          <span className="bk-sk bk-sk--days" />
        </div>
        <div className="bk-sr__layout">
          <aside className="bk-sr__side" aria-hidden="true">
            <span className="bk-sk bk-sk--side" />
          </aside>
          <div className="bk-sr__list" aria-hidden="true">
            <div className="bk-sr__bar">
              <span className="bk-sk bk-sk--count" />
            </div>
            <ol className="bk-results">
              {[0, 1, 2, 3].map((i) => (
                <li key={i} className="bk-results__item">
                  <div className="bk-rc bk-rc--sk">
                    <div className="bk-rc__main">
                      <div className="bk-rc__bus">
                        <span className="bk-sk bk-rc__photo" />
                        <div className="bk-rc__id">
                          <span className="bk-sk bk-sk--line" />
                          <span className="bk-sk bk-sk--short" />
                        </div>
                      </div>
                      <span className="bk-sk bk-sk--times" />
                    </div>
                    <div className="bk-rc__stub">
                      <span className="bk-sk bk-sk--price" />
                      <span className="bk-sk bk-sk--short" />
                      <span className="bk-sk bk-sk--btn" />
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </main>
    </div>
  );
}
