/** The music bar: now playing, previous / play / next, seek, volume, the music chooser and the
 *  ticket. The YouTube player itself is kept out of sight (audio only). */
export default function PlayerBar() {
  return (
    <>
      <div className="tv" id="tv" aria-hidden="true"><div id="yt" /></div>

      <section className="bar" aria-label="Music player">
        <div className="bar__body">
          <div className="np">
            <div className="np__art" id="art" aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element -- filled by the player with the song's cover */}
              <img id="art-img" alt="" />
              <span className="np__live">Live</span>
            </div>
            <div className="np__text" aria-live="polite">
              <p className="np__title">
                <span className="eq" aria-hidden="true"><i /><i /><i /></span>
                <span id="title">Tap play to start the bus</span>
              </p>
              <p className="np__artist" id="artist">Old songs, on the road</p>
            </div>
          </div>

          <div className="deck">
            <button className="deck__btn" id="prev" type="button" aria-label="Previous">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h2.4v14H6zM19 5.6v12.8a.8.8 0 0 1-1.25.66L9 13.1a1.3 1.3 0 0 1 0-2.2l8.75-5.96A.8.8 0 0 1 19 5.6z" /></svg>
            </button>
            <button className="deck__play" id="play" type="button" aria-label="Play">
              <svg className="i-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.2v13.6a.8.8 0 0 0 1.22.68l11-6.8a.8.8 0 0 0 0-1.36l-11-6.8A.8.8 0 0 0 8 5.2z" /></svg>
              <svg className="i-pause" viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1" /><rect x="13.5" y="5" width="4" height="14" rx="1" /></svg>
            </button>
            <button className="deck__btn" id="next" type="button" aria-label="Next">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.6 5H18v14h-2.4zM5 5.6v12.8a.8.8 0 0 0 1.25.66L15 13.1a1.3 1.3 0 0 0 0-2.2L6.25 4.94A.8.8 0 0 0 5 5.6z" /></svg>
            </button>
          </div>

          <div className="seek" id="seek-row">
            <span className="seek__time" id="pos">0:00</span>
            <input className="range" id="seek" type="range" min="0" max="1000" defaultValue="0" aria-label="Seek" disabled />
            <span className="seek__time" id="dur">0:00</span>
          </div>

          <div className="tools">
            <label className="vol" title="Volume">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.2L12 5.6v12.8l-4.8-3.9H4z" /><path d="M15.2 8.6a4.8 4.8 0 0 1 0 6.8M17.8 6a8.4 8.4 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
              <input className="range" id="vol" type="range" min="0" max="100" defaultValue="80" aria-label="Volume" />
            </label>
            <button className="chip" id="source-btn" type="button" aria-haspopup="dialog" aria-controls="sheet" aria-expanded="false">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><path d="M16 15v6l5-3z" /></svg>
              <span id="source-label">Songs</span>
            </button>
            <button className="chip chip--icon js-shuffle" type="button" aria-pressed="false" aria-label="Shuffle songs" title="Shuffle">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h3.5c2 0 3.2 1 4.3 2.6l2.4 3.8c1.1 1.6 2.3 2.6 4.3 2.6H21M3 17h3.5c1.4 0 2.4-.5 3.3-1.4M14.2 8.4c.9-.9 1.9-1.4 3.3-1.4H21M18 4l3 3-3 3M18 14l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <button className="chip chip--ticket" id="share" type="button">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6z" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M14 5.5v13" stroke="currentColor" strokeWidth="1.6" strokeDasharray="2 2" /></svg>
              <span>Share ticket</span>
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
