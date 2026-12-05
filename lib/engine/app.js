import { gsap } from 'gsap';
import qrcode from 'qrcode-generator';
import { listenerDrift } from '../domain/listener-drift';
/* Bus Radio: the page's behaviour.
   Sections: language and place, clock, passengers, player (songs, live radio, pasted links),
   the music sheet, and the shareable ticket. */
export function initApp() {
  const C = window.BUS_CONFIG, D = window.BUS_DATA;
  const $ = (s) => document.querySelector(s);
  const root = document.documentElement;
  const store = {
    get: (k) => { try { return JSON.parse(localStorage.getItem('bus:' + k)); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem('bus:' + k, JSON.stringify(v)); } catch {} },
  };
  let lang = C.defaultLang;
  let place = store.get('place') || null;            // { region, city }

  /* ---------- small helpers ---------- */
  const fmt = (s) => {
    s = Math.max(0, Math.floor(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
  };
  const paint = (r) => r.style.setProperty('--val', ((r.value - r.min) / (r.max - r.min || 1)) * 100 + '%');
  let toastTimer = 0;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  /* ---------- fixed text from the settings ---------- */
  $('#brand').textContent = C.brand;
  $('#hours').textContent = C.hours;
  document.title = C.brand;
  // the support lines come from Admin -> Settings (the page renders them); only fill in what is there
  const sup = C.support || {};
  const em = $('#support-email'), ph = $('#support-phone'), wa = $('#wa');
  if (em && sup.email) { em.textContent = sup.email; em.href = 'mailto:' + sup.email; }
  if (ph && sup.phone) { ph.textContent = sup.phone; ph.href = 'tel:' + (sup.tel || sup.phone.replace(/[^\d+]/g, '')); }
  if (wa && sup.whatsapp) wa.href = `https://wa.me/${sup.whatsapp}?text=${encodeURIComponent(sup.whatsappText + ' ')}`;

  /* ---------- language ---------- */
  const menu = $('#lang-menu'), langBtn = $('#lang-btn');
  for (const [key, L] of Object.entries(C.langs)) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.dataset.lang = key;
    b.innerHTML = `<span></span><span></span>`;
    b.firstChild.textContent = L.name;
    b.lastChild.textContent = { hi: 'Hindi', ta: 'Tamil', te: 'Telugu', ml: 'Malayalam', kn: 'Kannada', en: 'English' }[key] || key;
    b.addEventListener('click', () => { store.set('lang', key); setLang(key, true); openMenu(false); });
    li.append(b); menu.append(li);
  }
  function openMenu(open) {
    menu.hidden = !open;
    langBtn.setAttribute('aria-expanded', String(open));
  }
  langBtn.addEventListener('click', () => openMenu(menu.hidden));
  document.addEventListener('click', (e) => { if (!e.target.closest('.lang')) openMenu(false); });

  function setLang(key, chosen) {
    if (!C.langs[key]) key = C.defaultLang;
    const changed = key !== lang;
    lang = key;
    const L = C.langs[key];
    root.lang = key; root.dataset.lang = key;
    for (const el of document.querySelectorAll('[data-t]')) el.textContent = L[el.dataset.t];
    $('#lang-glyph').textContent = L.short;
    if (window.BusScene && BusScene.name) BusScene.name(C.busName || L.headline);   // hand-painted on the side of the bus
    for (const b of menu.querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.lang === key));
    $('#link-spotify').href = L.spotify;
    $('#link-ytmusic').href = L.ytmusic;
    tick();
    drawLists();
    // choosing a language swaps what is playing to that language's songs or stations
    if (changed && chosen) {
      if (S.mode === 'radio') tuneRadio(0, S.playing || S.want);
      else if (S.mode === 'songs') startSongs(S.playing || S.want);
    }
  }

  // the visitor's state, from their internet address (no permission prompt). Their own choice always wins.
  async function locate() {
    if (place && place.lat != null && Date.now() - place.t < 864e5) return place;
    const tries = [
      ['https://ipwho.is/', (d) => d.success !== false && { region: d.region, city: d.city, country: d.country_code, lat: +d.latitude, lon: +d.longitude }],
      ['https://get.geojs.io/v1/ip/geo.json', (d) => ({ region: d.region, city: d.city, country: d.country_code, lat: +d.latitude, lon: +d.longitude })],
    ];
    for (const [url, read] of tries) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(4000) });
        const p = r.ok && read(await r.json());
        if (p && p.region) { place = { ...p, t: Date.now() }; store.set('place', place); return place; }
      } catch {}
    }
    return null;
  }

  /* ---------- clock ---------- */
  function tick() {
    const now = new Date(), loc = C.langs[lang].locale;
    const parts = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(now);
    const hm = parts.filter((p) => p.type !== 'dayPeriod' && p.type !== 'literal' || p.value === ':').map((p) => p.value).join('');
    const ap = (parts.find((p) => p.type === 'dayPeriod') || {}).value || '';
    // rebuilt only when the minute changes, so the colon keeps its slow blink
    const html = `${hm.replace(':', '<i class="clock__colon">:</i>')}<small>${ap.toUpperCase()}</small>`;
    if (html !== tick.last) { $('#clock-time').innerHTML = html; tick.last = html; }
    $('#clock-date').textContent = new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long' }).format(now);
    $('#clock').dateTime = now.toISOString();
  }
  setInterval(tick, 1000);

  /* ---------- passengers ---------- */
  // Every open radio page checks in (app/api/radio/listeners) every 30 seconds while it is on screen or
  // playing. Everyone sees the real count plus the time's 3-digit drift (the same for all at the same
  // moment); a signed-in admin also gets the real count, shown beside it. Offline, the drift alone shows.
  const ridersFmt = new Intl.NumberFormat('en-IN');
  let rid = '';
  try { rid = sessionStorage.getItem('br-listener') || ''; } catch { /* private mode: a new id per load */ }
  if (!/^[a-z0-9]{12,48}$/.test(rid)) {
    rid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24);
    try { sessionStorage.setItem('br-listener', rid); } catch { /* fine */ }
  }
  const showRiders = (n, real) => {
    $('#riders').textContent = ridersFmt.format(Math.max(1, n));
    window.BusScene?.passengers(n);
    const r = $('#riders-real');
    if (r) {
      r.hidden = typeof real !== 'number';
      if (typeof real === 'number') r.textContent = `${ridersFmt.format(real)} live`;
    }
  };
  function riders() {
    const playing = root.classList.contains('is-playing');
    if (document.hidden && !playing) return;                       // a hidden, silent tab drops off
    fetch(`${C.apiBase || ''}/api/radio/listeners`, { method: 'POST', body: rid, credentials: 'include', headers: { 'Content-Type': 'text/plain' } })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((d) => showRiders(d.count, d.real))
      .catch(() => showRiders(listenerDrift(Date.now())));
  }
  showRiders(listenerDrift(Date.now()));
  riders();
  setInterval(riders, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) riders(); });

  // the TV, the WhatsApp button and the music sheet sit just above the bar, whatever height it has
  new ResizeObserver(([e]) => root.style.setProperty('--bar-h', Math.round(e.target.getBoundingClientRect().height) + 'px')).observe(document.querySelector('.bar__body'));

  /* ---------- the player ---------- */
  const S = { shuffle: !!store.get('shuffle'), hist: [], mode: 'songs', kind: null, playing: false, want: false, pos: 0, dur: 0, qi: -1, ri: -1, item: null, link: null, count: 0, index: 0 };
  const tv = $('#tv'), audio = new Audio();
  audio.preload = 'none';
  const el = {
    title: $('#title'), artist: $('#artist'), img: $('#art-img'), play: $('#play'), prev: $('#prev'), next: $('#next'),
    seek: $('#seek'), pos: $('#pos'), dur: $('#dur'), vol: $('#vol'), body: $('.bar__body'), source: $('#source-label'),
  };
  const songs = () => D.songs[lang] || [];
  const stations = () => D.radio[lang] || [];

  function show(title, artist, img) {
    if (title !== undefined) { el.title.textContent = title; $("#board-song").textContent = title; marquee(); }
    if (artist !== undefined) el.artist.textContent = artist;
    if (img === null) el.img.removeAttribute('src');
    else if (img) el.img.src = img;
  }
  // a long song name scrolls slowly along the route board, like a roller blind being wound
  function marquee() {
    const box = $(".board__song"), txt = $("#board-song");
    requestAnimationFrame(() => {
      const over = txt.scrollWidth - box.clientWidth;
      box.classList.toggle("is-long", over > 4);
      box.style.setProperty("--over", -Math.max(0, over) + "px");
    });
  }
  addEventListener("resize", marquee);
  function render() {
    const live = S.kind === 'radio';
    el.body.classList.toggle('is-playing', S.playing);
    root.classList.toggle('is-playing', S.playing);
    el.body.classList.toggle('is-live', live);
    el.body.dataset.kind = S.kind || '';
    el.play.setAttribute('aria-label', S.playing ? 'Pause' : 'Play');
    el.seek.disabled = !S.kind || live || !S.dur;
    if (!S.dragging) {
      el.seek.value = S.dur ? Math.round((S.pos / S.dur) * 1000) : 0;
      el.pos.textContent = live ? 'LIVE' : fmt(S.pos);
      paint(el.seek);
    }
    el.dur.textContent = live ? '' : fmt(S.dur);
    el.source.textContent = { songs: 'Songs', radio: 'Live radio', link: 'Your link' }[S.mode];
    tv.hidden = S.kind !== 'yt';
    // the bus drives while music plays and rolls to a stop when it pauses
    if (S.playing !== S.wasPlaying) { S.wasPlaying = S.playing; window.BusScene && (S.playing ? BusScene.drive() : BusScene.stop()); }
    for (const b of document.querySelectorAll('.list [data-i]')) {
      const on = (b.closest('#list-songs') && S.mode === 'songs' && +b.dataset.i === S.qi) || (b.closest('#list-radio') && S.mode === 'radio' && +b.dataset.i === S.ri);
      b.setAttribute('aria-current', String(!!on));
    }
    if ('mediaSession' in navigator && S.kind) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: el.title.textContent, artist: el.artist.textContent, album: C.brand, artwork: el.img.src ? [{ src: el.img.src, sizes: '480x360' }] : [] });
      navigator.mediaSession.playbackState = S.playing ? 'playing' : 'paused';
    }
  }

  /* YouTube, through its privacy-enhanced player */
  let yt = null, ytReady = null, watch = 0;
  function loadYT() {
    return (ytReady ||= new Promise((resolve, reject) => {
      window.onYouTubeIframeAPIReady = () => resolve(window.YT);
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => reject(new Error('YouTube did not load'));
      document.head.append(s);
    }));
  }
  function ytPlayer(first) {
    tv.hidden = false;                                   // YouTube needs its player visible
    return loadYT().then((YT) => new Promise((resolve) => {
      if (yt) return resolve(yt);
      const vars = { playsinline: 1, rel: 0, modestbranding: 1, controls: 1, origin: location.origin };
      if (first.list) Object.assign(vars, { listType: 'playlist', list: first.list });
      yt = new YT.Player('yt', {
        host: 'https://www.youtube-nocookie.com', width: '100%', height: '100%',
        videoId: first.id || undefined, playerVars: vars,
        events: {
          onReady: (e) => { e.target.setVolume(+el.vol.value); resolve(yt); },
          onStateChange: ytState,
          onError: () => ytFail(),
        },
      });
      yt._fresh = true;
    }));
  }
  function ytState(e) {
    if (S.kind !== 'yt') return;
    const st = e.data;
    S.playing = st === 1 || st === 3;
    if (st === 1) clearTimeout(watch);
    if (st === 0) return next(true);                     // song finished
    if (S.mode === 'link' && yt.getVideoData) {
      const d = yt.getVideoData();
      S.index = Math.max(0, yt.getPlaylistIndex?.() ?? 0);
      S.count = (yt.getPlaylist?.() || []).length;
      if (d.title) show(d.title, d.author + (S.count > 1 ? ` · ${S.index + 1} of ${S.count}` : ''), `https://i.ytimg.com/vi/${d.video_id}/hqdefault.jpg`);
    }
    render();
  }
  // a song that will not play here: on our own list, skip it quietly; on a pasted link, say why
  function ytFail() {
    clearTimeout(watch);
    if (S.kind !== 'yt') return;
    if (S.mode === 'songs') return next(true, true);
    if (S.mode === 'link' && S.count > 1 && S.index < S.count - 1) { toast('That one only plays on YouTube itself. Skipping.'); return next(true); }
    S.want = false; S.playing = false;
    show(undefined, 'Only plays on YouTube itself. Try another link.');
    render();
  }
  function expectPlay() {
    S.want = true;
    clearTimeout(watch);
    watch = setTimeout(() => {
      if (S.kind !== 'yt' || !S.want || S.playing) return;
      if (yt?.getDuration?.() > 0) ytFail();             // loaded, yet will not start: blocked on this site
      else expectPlay();                                 // still loading
    }, 9000);
  }
  async function playYT(item, autoplay) {
    stopRadio();
    S.kind = 'yt'; S.pos = 0; S.dur = 0; S.playing = false;
    render();
    const p = await ytPlayer(item);
    if (p._fresh) { p._fresh = false; if (autoplay) { expectPlay(); p.playVideo(); } return; }
    if (item.list) autoplay ? p.loadPlaylist({ list: item.list, listType: 'playlist', index: item.index || 0 }) : p.cuePlaylist({ list: item.list, listType: 'playlist' });
    else autoplay ? p.loadVideoById(item.id) : p.cueVideoById(item.id);
    if (autoplay) expectPlay();
  }

  /* our song list */
  function startSongs(autoplay, at) {
    const list = songs();
    if (!list.length) return;
    S.mode = 'songs';
    playSong(at ?? Math.floor(Math.random() * list.length), autoplay);   // start anywhere, like a radio already on
  }
  function playSong(i, autoplay = true) {
    const list = songs();
    S.mode = 'songs';
    S.qi = (i + list.length) % list.length;
    const s = list[S.qi];
    S.item = { k: 'yt', id: s.id, t: s.t, a: s.a };
    show(s.t, s.a, `https://i.ytimg.com/vi/${s.id}/hqdefault.jpg`);
    playYT({ id: s.id }, autoplay);
    store.set('last', { mode: 'songs', lang });
  }

  /* live radio */
  let skips = 0, radioWatch = 0;
  function tuneRadio(i, autoplay = true) {
    const list = stations();
    if (!list.length) return toast('No live stations for this language yet.');
    if (yt?.pauseVideo) yt.pauseVideo();
    S.mode = 'radio'; S.kind = 'radio'; S.pos = 0; S.dur = 0; S.playing = false;
    S.ri = (i + list.length) % list.length;
    const st = list[S.ri];
    S.item = { k: 'radio', u: st.u, t: st.n, a: st.g };
    show(st.n, st.g || 'Live radio', null);
    audio.src = st.u;
    audio.volume = +el.vol.value / 100;
    if (autoplay) {
      S.want = true;
      audio.play().catch(() => {});
      clearTimeout(radioWatch);
      radioWatch = setTimeout(() => { if (S.kind === 'radio' && S.want && !S.playing) offAir(); }, 10000);
    }
    store.set('last', { mode: 'radio', lang });
    render();
  }
  function offAir() {
    if (++skips > 5) { skips = 0; S.want = false; show(undefined, 'No station is answering. Check the connection.'); return render(); }
    tuneRadio(S.ri + 1);
  }
  function stopRadio() {
    clearTimeout(radioWatch);
    if (audio.getAttribute('src')) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
  }
  audio.addEventListener('playing', () => { if (S.kind !== 'radio') return; S.playing = true; skips = 0; clearTimeout(radioWatch); render(); });
  audio.addEventListener('pause', () => { if (S.kind === 'radio') { S.playing = false; render(); } });
  audio.addEventListener('error', () => { if (S.kind === 'radio' && S.want && audio.getAttribute('src')) offAir(); });

  /* a pasted YouTube link */
  function parseYT(raw) {
    const text = String(raw || '').trim();
    if (/^[\w-]{11}$/.test(text)) return { id: text };
    const m = text.match(/https?:\/\/\S+/) || (/^[\w.-]+\.(com|be)\//.test(text) ? ['https://' + text] : null);
    if (!m) return null;
    let u; try { u = new URL(m[0]); } catch { return null; }
    const host = u.hostname.replace(/^(www|m|music)\./, '');
    if (!['youtu.be', 'youtube.com', 'youtube-nocookie.com'].includes(host)) return null;
    let id = host === 'youtu.be' ? u.pathname.slice(1).split('/')[0] : u.searchParams.get('v');
    const p = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/);
    if (p) id = p[1];
    if (id && !/^[\w-]{11}$/.test(id)) id = null;
    const list = u.searchParams.get('list');
    return id || list ? { id, list, url: u.href } : null;
  }
  function playLink(raw) {
    const link = typeof raw === 'string' ? parseYT(raw) : raw;
    const msg = $('#paste-msg');
    if (!link) { msg.textContent = 'That is not a YouTube link. Copy it from YouTube\'s Share button.'; msg.classList.add('is-error'); return false; }
    msg.textContent = 'You can also press Ctrl+V anywhere on the page.'; msg.classList.remove('is-error');
    S.mode = 'link'; S.count = 0; S.index = 0; S.link = link;
    S.item = { k: 'yt', id: link.id, list: link.list, t: 'YouTube', a: '' };
    show('Loading…', link.list ? 'YouTube playlist' : 'YouTube', link.id ? `https://i.ytimg.com/vi/${link.id}/hqdefault.jpg` : null);
    if (link.id) {
      fetch('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + link.id))
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((d) => { if (S.link === link) { show(d.title, d.author_name); S.item.t = d.title; S.item.a = d.author_name; render(); } })
        .catch(() => {});
    }
    playYT(link, true);
    return true;
  }

  /* controls */
  function next(auto, quiet) {
    if (S.mode === 'radio') return tuneRadio(S.ri + 1);
    if (S.mode === 'songs') {
      if (S.shuffle && songs().length > 1) {         // shuffle: any other song, and remember the way back
        let i; do { i = Math.floor(Math.random() * songs().length); } while (i === S.qi);
        if (S.qi >= 0) S.hist.push(S.qi);
        return playSong(i, true);
      }
      return playSong(S.qi + 1, true);
    }
    if (S.mode === 'link' && yt) {
      if (S.count > 1 && S.index < S.count - 1) { yt.nextVideo(); expectPlay(); }
      else if (auto) { S.playing = false; render(); }
    }
  }
  function prev() {
    if (S.mode === 'radio') return tuneRadio(S.ri - 1);
    if (S.kind === 'yt' && yt && S.pos > 4) return yt.seekTo(0, true);
    if (S.mode === 'songs') return playSong(S.shuffle && S.hist.length ? S.hist.pop() : S.qi - 1, true);
    if (S.mode === 'link' && yt && S.index > 0) yt.previousVideo();
  }
  // shuffle: the button beside the songs list and the one inside the music sheet stay in step
  function syncShuffle() { document.querySelectorAll('.js-shuffle').forEach((b) => b.setAttribute('aria-pressed', String(S.shuffle))); }
  document.querySelectorAll('.js-shuffle').forEach((b) => b.addEventListener('click', () => {
    S.shuffle = !S.shuffle; S.hist = [];
    store.set('shuffle', S.shuffle); syncShuffle();
    toast(S.shuffle ? 'Shuffle on' : 'Shuffle off');
  }));
  syncShuffle();
  function toggle() {
    S.touched = true;
    if (!S.kind) return S.mode === 'radio' ? tuneRadio(Math.max(0, S.ri)) : startSongs(true, S.qi >= 0 ? S.qi : undefined);
    if (S.kind === 'radio') {
      if (S.playing) { S.want = false; audio.pause(); } else tuneRadio(S.ri);   // live: resume at live
      return;
    }
    if (!yt) return;
    if (S.playing) { S.want = false; yt.pauseVideo(); } else { expectPlay(); yt.playVideo(); }
  }
  el.play.addEventListener('click', toggle);
  el.next.addEventListener('click', () => { S.touched = true; next(); });
  el.prev.addEventListener('click', () => { S.touched = true; prev(); });
  el.seek.addEventListener('input', () => { S.dragging = true; paint(el.seek); el.pos.textContent = fmt((el.seek.value / 1000) * S.dur); });
  el.seek.addEventListener('change', () => {
    S.dragging = false;
    const t = (el.seek.value / 1000) * S.dur;
    if (S.kind === 'yt' && yt) { yt.seekTo(t, true); S.pos = t; }
    render();
  });
  el.vol.addEventListener('input', () => {
    paint(el.vol);
    audio.volume = +el.vol.value / 100;
    if (yt?.setVolume) { yt.unMute(); yt.setVolume(+el.vol.value); }
    store.set('vol', +el.vol.value);
  });
  el.vol.value = store.get('vol') ?? 80; paint(el.vol);
  setInterval(() => {
    if (S.kind === 'yt' && yt?.getCurrentTime) { S.pos = yt.getCurrentTime() || 0; S.dur = yt.getDuration() || 0; render(); }
  }, 300);
  if ('mediaSession' in navigator) {
    for (const [a, fn] of [['play', toggle], ['pause', toggle], ['previoustrack', prev], ['nexttrack', () => next()]]) {
      try { navigator.mediaSession.setActionHandler(a, fn); } catch {}
    }
  }
  // browsers keep sound off until the visitor touches the page, so the first touch anywhere starts the bus
  const firstTouch = (e) => {
    if (S.touched || e.target.closest('button, a, input, dialog, .lang, .sheet')) return;
    S.touched = true;
    if (!S.playing) toggle();
  };
  addEventListener('pointerdown', firstTouch, { once: false });
  addEventListener('keydown', (e) => { if (e.key === ' ' && !e.target.closest('input, button, a')) { e.preventDefault(); toggle(); } });

  /* ---------- the music sheet ---------- */
  const sheet = $('#sheet'), sourceBtn = $('#source-btn');
  function openSheet(open, tab) {
    sheet.hidden = !open;
    sourceBtn.setAttribute('aria-expanded', String(open));
    if (open) setTab(tab || ({ songs: 'songs', radio: 'radio', link: 'link' }[S.mode]));
  }
  function setTab(tab) {
    for (const b of sheet.querySelectorAll('[role="tab"]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    for (const p of sheet.querySelectorAll('[data-panel]')) p.hidden = p.dataset.panel !== tab;
    if (tab === 'link' && matchMedia('(pointer: fine)').matches) setTimeout(() => $('#link').focus(), 40);
  }
  sourceBtn.addEventListener('click', () => openSheet(sheet.hidden));
  $('#sheet-close').addEventListener('click', () => openSheet(false));
  for (const b of sheet.querySelectorAll('[role="tab"]')) b.addEventListener('click', () => setTab(b.dataset.tab));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { openSheet(false); openMenu(false); } });
  document.addEventListener('pointerdown', (e) => { if (!sheet.hidden && !e.target.closest('.sheet, #source-btn')) openSheet(false); });

  function row(i, t, s, onPick) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.i = i;
    const a = document.createElement('span'); a.className = 'list__t'; a.textContent = t;
    const c = document.createElement('span'); c.className = 'list__s'; c.textContent = s;
    b.append(a, c);
    b.addEventListener('click', () => { S.touched = true; onPick(i); openSheet(false); });
    li.append(b);
    return li;
  }
  function drawLists() {
    const ls = $('#list-songs'), lr = $('#list-radio');
    ls.replaceChildren(...songs().map((s, i) => row(i, s.t, s.a, (n) => playSong(n, true))));
    lr.replaceChildren(...stations().map((s, i) => row(i, s.n, s.g || 'Live radio', (n) => tuneRadio(n, true))));
    if (!songs().length) ls.innerHTML = '<li class="list__empty">No songs for this language yet.</li>';
    if (!stations().length) lr.innerHTML = '<li class="list__empty">No live stations for this language yet.</li>';
    render();
  }

  $('#paste').addEventListener('submit', (e) => {
    e.preventDefault();
    S.touched = true;
    if (playLink($('#link').value)) { $('#link').value = ''; openSheet(false); }
  });
  document.addEventListener('paste', (e) => {
    if (e.target.closest('input, textarea')) return;
    const text = e.clipboardData?.getData('text');
    if (parseYT(text)) { e.preventDefault(); S.touched = true; playLink(text); toast('Playing your link'); }
  });

  /* ---------- the ticket ---------- */
  // A picture of an old Indian bus ticket. Sharing sends the website's own address, never a song link.
  const dlg = $('#ticket'), cv = $('#ticket-canvas');
  const siteUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');
  const JOURNEY = { hi: 'शुभ यात्रा', ta: 'இனிய பயணம்', te: 'శుభ ప్రయాణం', ml: 'ശുഭയാത്ര', kn: 'ಶುಭ ಪ್ರಯಾಣ', en: 'Happy journey' };
  let current = null;

  function makeTicket() {
    const now = Date.now();
    const it = S.item;
    return {
      t: it?.t || 'Bus Radio', a: it?.a || '', k: it?.k, id: it?.id,
      l: lang, f: place?.city || place?.region || '',
      n: String(now % 10000000).padStart(7, '0'),
      series: 'BR' + String.fromCharCode(65 + (now % 26)),
      seat: 1 + (now % 52), d: now,
    };
  }

  async function drawTicket(t) {
    const L = C.langs[t.l] || C.langs[lang];
    const head = getComputedStyle(root).getPropertyValue('--f-head').split(',')[0].trim();
    await Promise.all([`800 60px ${head}`, `600 30px ${head}`, '800 40px "Anek Latin"', '600 20px "Anek Latin"'].map((f) => document.fonts.load(f).catch(() => {})));
    const g = cv.getContext('2d'), W = cv.width, H = cv.height;
    const paper = '#f3e4c2', ink = '#3b2f6b', inkSoft = 'rgba(59,47,107,.62)', red = '#b8262a';
    const mono = (w, s) => `${w} ${s}px "Anek Latin"`;
    g.clearRect(0, 0, W, H);
    g.save();

    // torn paper: ragged top and bottom edges, punched notch on the sides
    g.beginPath();
    let seedT = Number(t.n);
    const jag = () => ((seedT = (seedT * 9301 + 49297) % 233280) / 233280) * 7;
    g.moveTo(0, 14);
    for (let x = 0; x <= W; x += 10) g.lineTo(x, 8 + jag());
    g.lineTo(W, H - 14);
    for (let x = W; x >= 0; x -= 10) g.lineTo(x, H - 8 - jag());
    g.closePath();
    g.fillStyle = paper; g.fill();
    g.clip();
    // fibres and age
    for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(120,80,30,${Math.random() * 0.06})`; g.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2, 1); }
    const age = g.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.75);
    age.addColorStop(0, 'rgba(0,0,0,0)'); age.addColorStop(1, 'rgba(120,80,20,.16)');
    g.fillStyle = age; g.fillRect(0, 0, W, H);
    // a fold across the middle
    const fold = g.createLinearGradient(0, H * 0.52 - 6, 0, H * 0.52 + 6);
    fold.addColorStop(0, 'rgba(0,0,0,0)'); fold.addColorStop(0.5, 'rgba(90,60,20,.14)'); fold.addColorStop(1, 'rgba(255,255,255,.18)');
    g.fillStyle = fold; g.fillRect(0, H * 0.52 - 6, W, 12);

    // everything is printed in the purple ink old ticket machines used
    g.fillStyle = ink; g.strokeStyle = ink;
    g.textAlign = 'center';
    g.font = mono(700, 20); g.fillText('★  ' + C.brand.toUpperCase() + ' TRANSPORT  ★', W / 2, 62);
    g.font = `800 58px ${head}`; g.fillText(L.headline, W / 2, 130, W - 70);
    g.font = mono(600, 18); g.fillText('ORDINARY · ALL STOPS · 24 HOURS', W / 2, 162);
    g.lineWidth = 2; g.beginPath(); g.moveTo(36, 182); g.lineTo(W - 36, 182); g.stroke();

    // series and number, large, the way they were stamped
    g.textAlign = 'left'; g.font = mono(600, 18); g.fillText('SERIES', 40, 222);
    g.textAlign = 'right'; g.fillText('TICKET No.', W - 40, 222);
    g.textAlign = 'left'; g.font = mono(800, 42); g.fillText(t.series, 40, 266);
    g.textAlign = 'right'; g.font = mono(800, 48); g.fillStyle = red; g.fillText(t.n, W - 40, 268); g.fillStyle = ink;

    const dash = (y) => { g.setLineDash([6, 6]); g.lineWidth = 1.5; g.beginPath(); g.moveTo(36, y); g.lineTo(W - 36, y); g.stroke(); g.setLineDash([]); };
    dash(292);

    // from / to
    g.textAlign = 'left'; g.font = mono(600, 17); g.fillText('FROM', 40, 330); g.fillText('TO', W / 2 + 10, 330);
    g.font = mono(800, 30);
    g.fillText(fit(g, (t.f || 'Your town').toUpperCase(), W / 2 - 60), 40, 368);
    g.fillText(fit(g, 'ANYWHERE', W / 2 - 50), W / 2 + 10, 368);
    g.font = mono(800, 26); g.fillText('→', W / 2 - 22, 366);
    dash(394);

    // what the ticket is good for (no song: the ticket is for the bus, not for one track)
    g.font = mono(600, 17); g.fillText('VALID FOR', 40, 432);
    g.font = mono(800, 34); g.fillText(fit(g, 'ALL SONGS · ALL ROUTES', W - 230), 40, 478);
    g.fillStyle = inkSoft; g.font = mono(600, 21);
    g.fillText('Day and night, in your own language.', 40, 520);
    g.fillText('No sign-up. No fare. Just get on.', 40, 552);
    g.fillStyle = ink;
    dash(588);

    // fare table, as printed on the old tickets
    const cells = [['ADULT', '1'], ['SEAT', String(t.seat).padStart(2, '0')], ['FARE ₹', '0.00']];
    cells.forEach(([k, v], i) => {
      const cx = 40 + i * ((W - 80) / 3);
      g.strokeRect(cx, 606, (W - 80) / 3 - 10, 78);
      g.textAlign = 'left'; g.font = mono(600, 16); g.fillText(k, cx + 12, 630);
      g.font = mono(800, 34); g.fillText(v, cx + 12, 670);
    });

    // fare stages 1 to 24; the conductor punched where you got on
    g.textAlign = 'center';
    const punched = 1 + (Number(t.n) % 24);
    for (let i = 0; i < 24; i++) {
      const col = i % 12, row = Math.floor(i / 12), bx = 40 + col * 46.6, by = 708 + row * 50;
      g.lineWidth = 1.2; g.strokeRect(bx, by, 40, 42);
      g.font = mono(600, 16); g.fillText(String(i + 1), bx + 20, by + 27);
      if (i + 1 === punched) {
        g.save(); g.globalCompositeOperation = 'destination-out';
        g.beginPath(); g.arc(bx + 20, by + 21, 14, 0, Math.PI * 2); g.fill();
        g.restore();
      }
    }

    // date and time
    const d = new Date(t.d);
    g.textAlign = 'left'; g.font = mono(600, 17);
    g.fillText('DATE', 40, 838); g.fillText('TIME', 260, 838);
    g.font = mono(800, 26);
    g.fillText(new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(d).toUpperCase(), 40, 870);
    g.fillText(new Intl.DateTimeFormat('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }).format(d).toUpperCase(), 260, 870);
    dash(894);

    // QR code to the website
    let qrDrawn = false;
    if (window.qrcode) {
      const qr = qrcode(0, 'M'); qr.addData(siteUrl()); qr.make();
      const n = qr.getModuleCount(), size = 150, cell = size / n, qx = W - 40 - size, qy = 916;
      g.fillStyle = paper; g.fillRect(qx - 6, qy - 6, size + 12, size + 12);
      g.fillStyle = ink;
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(qx + c * cell, qy + r * cell, Math.ceil(cell), Math.ceil(cell));
      qrDrawn = true;
    }
    g.textAlign = 'left';
    g.font = `600 30px ${head}`; g.fillText(fit(g, JOURNEY[t.l] || JOURNEY.en, qrDrawn ? W - 260 : W - 80), 40, 950);
    g.font = mono(600, 18); g.fillStyle = inkSoft;
    g.fillText(qrDrawn ? 'Scan to board the bus' : 'Board the bus at', 40, 990);
    g.fillStyle = ink; g.font = mono(800, 22);
    g.fillText(fit(g, siteUrl().replace(/^https?:\/\//, '').replace(/\/$/, ''), qrDrawn ? W - 270 : W - 80), 40, 1022);
    g.fillStyle = inkSoft; g.font = mono(600, 15);
    g.fillText('Not transferable. Valid for every song.', 40, 1060);

    // the conductor's stamp, slightly crooked and uneven
    g.save();
    g.translate(W - 112, 500); g.rotate(-0.2);
    g.globalAlpha = 0.78; g.strokeStyle = red; g.fillStyle = red; g.lineWidth = 4;
    g.beginPath(); g.arc(0, 0, 70, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 1.6; g.beginPath(); g.arc(0, 0, 60, 0, Math.PI * 2); g.stroke();
    g.textAlign = 'center'; g.font = mono(800, 26); g.fillText('ON AIR', 0, 8);
    g.font = mono(700, 12); g.fillText('FREE · NO SIGN-UP', 0, -26); g.fillText(new Date(t.d).getFullYear(), 0, 36);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 90; i++) { g.globalAlpha = Math.random() * 0.5; g.fillRect(-75 + Math.random() * 150, -75 + Math.random() * 150, 3, 2); }
    g.restore();
    g.restore();
  }
  function wrap(g, text, x, y, w, lh, lines) {
    const words = String(text || '').split(/\s+/);
    let line = '', n = 0;
    for (let i = 0; i < words.length; i++) {
      const test = line ? line + ' ' + words[i] : words[i];
      if (g.measureText(test).width > w && line) {
        if (++n >= lines) { g.fillText(fit(g, line + ' ' + words.slice(i).join(' '), w), x, y); return; }
        g.fillText(line, x, y); y += lh; line = words[i];
      } else line = test;
    }
    g.fillText(fit(g, line, w), x, y);
  }
  function fit(g, s, w) { s = String(s); if (g.measureText(s).width <= w) return s; while (s.length && g.measureText(s + '…').width > w) s = s.slice(0, -1); return s + '…'; }

  const shareText = () => `I'm riding ${C.brand}: old songs, all day, free. Hop on:`;
  async function openTicket() {
    current = makeTicket();
    $('#ticket-wa').href = 'https://wa.me/?text=' + encodeURIComponent(`${shareText()} ${siteUrl()}`);
    dlg.showModal();
    await drawTicket(current);
  }
  $('#share').addEventListener('click', openTicket);
  $('#ticket-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  const blob = () => new Promise((r) => cv.toBlob(r, 'image/png'));
  $('#ticket-share').addEventListener('click', async () => {
    const url = siteUrl();
    try {
      const file = new File([await blob()], 'bus-ticket.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], text: `${shareText()} ${url}` });
      if (navigator.share) return await navigator.share({ title: C.brand, text: shareText(), url });
    } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); toast('Website link copied'); } catch { prompt('Copy this link', url); }
  });
  $('#ticket-save').addEventListener('click', async () => {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(await blob()), download: `bus-ticket-${current.n}.png` });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });

  /* ---------- start ---------- */
  const q = new URLSearchParams(location.search);
  let picked = false;
  const chosen = store.get('lang');
  setLang(chosen || C.defaultLang, false);
  // the same rough location sets the real sunrise and sunset, and the local weather
  const placed = (p) => {
    if (!p || !isFinite(p.lat) || !isFinite(p.lon)) return;
    if (window.BusScene && BusScene.setPlace) BusScene.setPlace(p.lat, p.lon, p.city || p.region);
    if (window.BusWeather) BusWeather.start(p.lat, p.lon);
  };
  if (!chosen) {
    locate().then((p) => {
      placed(p);
      // in India: the state's language, else Hindi. Anywhere else: English.
      const key = !p ? null : p.country === 'IN' ? C.stateLang[p.region] || C.defaultLang : C.abroadLang;
      if (key && key !== lang) setLang(key, false);
      firstPick();
    });
  } else {
    locate().then(placed);
    firstPick();
  }
  function firstPick() {
    if (picked) return;
    picked = true;
    const last = store.get('last');
    if (last?.mode === 'radio') { S.mode = 'radio'; S.ri = 0; show(stations()[0]?.n || 'Live radio', 'Live radio · tap play', null); }
    else {
      S.mode = 'songs';
      S.qi = Math.floor(Math.random() * Math.max(1, songs().length));
      const s = songs()[S.qi];
      if (s) { S.item = { k: 'yt', id: s.id, t: s.t, a: s.a }; show(s.t, s.a, `https://i.ytimg.com/vi/${s.id}/hqdefault.jpg`); }
    }
    render();
  }
  setTimeout(firstPick, 4500);                          // if the location lookup is slow, do not wait for it
}
