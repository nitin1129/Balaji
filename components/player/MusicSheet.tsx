/** Choose music: the language's songs, live radio stations, or any pasted YouTube link. */
export default function MusicSheet() {
  return (
    <div className="sheet" id="sheet" role="dialog" aria-modal="false" aria-label="Choose music" hidden>
      <div className="sheet__head">
        <div className="tabs" role="tablist">
          <button type="button" role="tab" data-tab="songs" aria-selected="true">Songs</button>
          <button type="button" role="tab" data-tab="radio" aria-selected="false">Live radio</button>
          <button type="button" role="tab" data-tab="link" aria-selected="false">Paste a link</button>
        </div>
        <button className="sheet__shuffle js-shuffle" type="button" aria-pressed="false" title="Shuffle">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3.5c2 0 3.2 1 4.3 2.6l2.4 3.8c1.1 1.6 2.3 2.6 4.3 2.6H21M3 17h3.5c1.4 0 2.4-.5 3.3-1.4M14.2 8.4c.9-.9 1.9-1.4 3.3-1.4H21M18 4l3 3-3 3M18 14l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span>Shuffle</span>
        </button>
        <button className="sheet__close" id="sheet-close" type="button" aria-label="Close">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
        </button>
      </div>
      <ol className="list" id="list-songs" data-panel="songs" />
      <ol className="list" id="list-radio" data-panel="radio" hidden />
      <form className="paste" id="paste" data-panel="link" hidden noValidate autoComplete="off">
        <label htmlFor="link">Paste any YouTube song or playlist link</label>
        <div className="paste__row">
          <input id="link" type="text" inputMode="url" placeholder="https://youtu.be/..." spellCheck={false} enterKeyHint="go" />
          <button type="submit">Play</button>
        </div>
        <p className="paste__msg" id="paste-msg" role="status">You can also press Ctrl+V anywhere on the page.</p>
      </form>
    </div>
  );
}
