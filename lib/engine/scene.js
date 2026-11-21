import { gsap } from 'gsap';
/* Bus Radio: the moving scene.
   A side view of the bus driving past layered scenery. Each layer is a seamless strip that slides
   left at its own speed; one GSAP timeline drives them all, so the whole world can speed up and
   slow down together. Playing music: the bus drives. Paused: it rolls to a stop.

   The sky follows the visitor's own clock through six phases, and the sun and moon sit where they
   would at that hour. To use your own generated art for a layer, give it a transparent PNG strip
   whose left and right edges match, via BUS_CONFIG.scene (see config.js). */
export function initScene() {
  const NS = (window.BusScene = {});
  const C = window.BUS_CONFIG || {};
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scene = document.getElementById('scene');
  if (!scene) return;
  const root = document.documentElement;

  /* ---------- time of day: the visitor's clock, and real sunrise and sunset where they are ---------- */
  const q = new URLSearchParams(location.search);
  const here = { lat: null, lon: null, name: '' };

  // sunrise and sunset in local clock hours, from latitude and longitude (accurate to a few minutes)
  function sunTimes(lat, lon, d = new Date()) {
    const n = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
    const rad = Math.PI / 180;
    const decl = 23.44 * Math.sin(rad * (360 / 365) * (284 + n));
    const B = rad * (360 / 364) * (n - 81);
    const eot = 9.87 * Math.sin(2 * B) - 7.53 * Math.cos(B) - 1.5 * Math.sin(B);   // minutes
    const cosH = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(decl * rad)) / (Math.cos(lat * rad) * Math.cos(decl * rad));
    const H = Math.acos(Math.min(1, Math.max(-1, cosH))) / rad;
    const noon = 12 - lon / 15 - eot / 60 - d.getTimezoneOffset() / 60;               // local clock hours
    return { rise: noon - H / 15, set: noon + H / 15 };
  }
  function riseSet() {
    if (here.lat != null) return sunTimes(here.lat, here.lon);
    // until we know where they are: central India if their clock is on Indian time, else a plain 6 to 6
    return new Date().getTimezoneOffset() === -330 ? sunTimes(21, 79) : { rise: 6.1, set: 18.1 };
  }
  // ?time=early|morning|day|evening|dusk|night previews a phase; ?h=17.5 previews an exact hour
  let forcedTime = q.get('time'), forcedHour = q.get('h') ? +q.get('h') : null;
  function hourNow({ rise, set }) {
    if (forcedHour != null) return forcedHour;
    const preview = { early: rise + 0.15, dawn: rise + 0.15, morning: rise + 2, day: 13, noon: 13, evening: set - 0.9, dusk: set + 0.5, night: 22.5 }[forcedTime];
    if (preview != null) return preview;
    const d = new Date();
    return d.getHours() + d.getMinutes() / 60;
  }
  function phaseOf(h, { rise, set }) {
    if (h >= rise - 1.3 && h < rise + 0.45) return 'early';      // first light and sunrise
    if (h >= rise + 0.45 && h < Math.max(10, rise + 2.5)) return 'morning';
    if (h >= Math.max(10, rise + 2.5) && h < set - 2.2) return 'day';
    if (h >= set - 2.2 && h < set + 0.1) return 'evening';        // golden hour into sunset
    if (h >= set + 0.1 && h < set + 1.15) return 'dusk';          // the blue hour
    return 'night';
  }

  // the moon's age in its 29.5-day cycle: 0 new, 0.5 full
  function moonAge(d = new Date()) {
    const days = (d - Date.UTC(2000, 0, 6, 18, 14)) / 864e5;
    return ((days / 29.530588853) % 1 + 1) % 1;
  }
  function drawMoon() {
    const el = scene.querySelector('.moon');
    if (!el) return null;
    const age = 0.5, R = 48;                                       // always shown full
    const lit = (1 - Math.cos(2 * Math.PI * age)) / 2;
    const waxing = age < 0.5;                                     // waxing: lit on the right (as seen from India)
    const rx = Math.abs(Math.cos(2 * Math.PI * age)) * R;
    const outer = waxing ? 1 : 0;
    const term = lit < 0.5 ? (waxing ? 0 : 1) : (waxing ? 1 : 0);
    const path = `M0 ${-R}A${R} ${R} 0 0 ${outer} 0 ${R}A${rx.toFixed(2)} ${R} 0 0 ${term} 0 ${-R}Z`;
    el.innerHTML = `<svg viewBox="-50 -50 100 100" aria-hidden="true"><defs><radialGradient id="moongrad" cx="42%" cy="38%" r="68%"><stop offset="0" stop-color="#fffdf5"/><stop offset=".72" stop-color="#f0ead9"/><stop offset="1" stop-color="#d6d0c2"/></radialGradient><clipPath id="moonlit"><path d="${path}"/></clipPath></defs>
      <circle class="moon__dark" r="${R}"/>
      <g clip-path="url(#moonlit)"><circle class="moon__lit" r="${R}"/>
        <g class="moon__maria"><ellipse cx="-14" cy="-16" rx="13" ry="10"/><ellipse cx="8" cy="-4" rx="10" ry="12"/><ellipse cx="-6" cy="18" rx="9" ry="7"/><ellipse cx="20" cy="16" rx="6" ry="5"/></g>
        <g class="moon__craters"><circle cx="-24" cy="10" r="4"/><circle cx="16" cy="-24" r="3"/><circle cx="26" cy="2" r="2.4"/><circle cx="-2" cy="32" r="3.2"/></g>
      </g></svg>`;
    return { lit, waxing };
  }
  let moonOverride = null;
  let moonInfo = drawMoon();

  const fmt = (h) => { h = ((h % 24) + 24) % 24; let H = Math.floor(h), M = Math.round((h - H) * 60); if (M === 60) { H = (H + 1) % 24; M = 0; } return `${((H + 11) % 12) + 1}:${String(M).padStart(2, '0')} ${H < 12 ? 'AM' : 'PM'}`; };

  function setPhase() {
    const rs = riseSet(), { rise, set } = rs, h = hourNow(rs);
    const wasNight = /night|dusk/.test(root.dataset.time || '');
    root.dataset.time = phaseOf(h, rs);
    if (wasNight !== /night|dusk/.test(root.dataset.time) && NS.rebuild) NS.rebuild();
    if (NS.relight) NS.relight();                                  // rendered scenery: the set lit for this hour
    // the sun rises over the hills on the left and sets on the right, along an arc
    const t = (h - rise) / (set - rise);
    const up = t > -0.03 && t < 1.03;
    const tc = Math.min(1, Math.max(0, t));
    const elev = Math.sin(Math.PI * tc);
    root.style.setProperty('--sun-x', (6 + 88 * tc).toFixed(1) + '%');
    root.style.setProperty('--sun-y', (0.66 - 0.56 * elev).toFixed(3));   // 0.66: the ridge line of the hills
    root.style.setProperty('--sun-on', up ? 1 : 0);
    root.style.setProperty('--sun-low', (1 - elev).toFixed(2));            // near the horizon: bigger, warmer
    const near = h > rise - 1.3 && h < rise + 1.6 ? 'l' : h > set - 1.8 && h < set + 1.1 ? 'r' : '';
    root.style.setProperty('--glow-x', near === 'l' ? '8%' : near === 'r' ? '92%' : (6 + 88 * tc).toFixed(1) + '%');
    root.style.setProperty('--glow-on', near ? 1 : 0.35);
    // the moon crosses the night sky between sunset and sunrise
    const hn = h < 12 ? h + 24 : h;
    const m = (hn - (set + 0.4)) / ((rise + 24 - 0.4) - (set + 0.4));
    const mc = Math.min(1, Math.max(0, m));
    const moonUp = m > 0 && m < 1 && !!moonInfo && moonInfo.lit > 0.03;
    root.style.setProperty('--moon-x', (10 + 80 * mc).toFixed(1) + '%');
    root.style.setProperty('--moon-y', (0.66 - 0.5 * Math.sin(Math.PI * mc)).toFixed(3));
    root.style.setProperty('--moon-on', moonUp ? 1 : 0);
    refLine({ h, rise, set, up, tc, elev, moonUp });
  }

  // REFERENCE ONLY: one line describing where the sun and moon are and why. Delete with #refline.
  function refLine({ h, rise, set, up, tc, elev, moonUp }) {
    const el = document.getElementById('refline');
    if (!el) return;
    const where = here.lat != null ? `${here.name || 'your city'} (${here.lat.toFixed(1)}, ${here.lon.toFixed(1)})` : 'a default place (location not known yet)';
    const sun = up ? `sun ${Math.round(tc * 100)}% of the way across, ${Math.round(elev * 100)}% of its highest` : 'sun below the horizon';
    const moon = moonInfo ? `moon ${Math.round(moonInfo.lit * 100)}% lit, ${moonInfo.waxing ? 'waxing' : 'waning'}${moonUp ? ', in the sky' : ', not up'}` : '';
    const W = window.BusWeather;
    const wx = W && W.state ? ` · weather: ${W.state}${W.temp != null ? ` ${Math.round(W.temp)}°` : ''}${W.source ? ` (${W.source})` : ''}` : '';
    el.textContent = `${fmt(h)} · ${root.dataset.time} · sunrise ${fmt(rise)}, sunset ${fmt(set)} in ${where} · ${sun} · ${moon}${wx}`;
  }
  NS.refresh = setPhase;
  NS.setPlace = (lat, lon, name) => { here.lat = lat; here.lon = lon; here.name = name || ''; setPhase(); };
  // REFERENCE ONLY: the preview panel uses these to jump between times of day
  NS.previewMoon = (age) => { moonOverride = age; moonInfo = drawMoon(); setPhase(); };
  NS.preview = (phase) => { forcedTime = phase || null; forcedHour = null; setPhase(); };

  setPhase();
  setInterval(() => { moonInfo = drawMoon(); setPhase(); }, 60000);

  /* ---------- seamless strips ---------- */
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const r1 = (n) => Math.round(n * 10) / 10;

  // a skyline that repeats exactly every W units: a sum of sines with whole cycles. Waves marked 'p' are
  // folded into sharp peaks; the small fast ones give a ragged, tree-covered edge. Drawn a little past both
  // ends so neighbouring tiles overlap and no hairline seam shows between them.
  function ridge(W, H, base, amp, waves) {
    const pts = [];
    for (let x = -4; x <= W + 4; x += W / 360) {
      let y = base;
      waves.forEach(([cycles, a, ph, kind]) => {
        const v = Math.sin((x / W) * Math.PI * 2 * cycles + ph);
        // 'p' folds into a sharp peak, 't' flattens into a table-top mesa, 'c' bumps up into rounded tree crowns
        const f = kind === 'p' ? (1 - Math.abs(v)) * 2 - 1 : kind === 't' ? Math.tanh(v * 2.4) : kind === 'c' ? Math.abs(v) : v;
        y -= f * amp * a;
      });
      pts.push(`${r1(x)} ${r1(y)}`);
    }
    return `M-4 ${H}L${pts.join('L')}L${W + 4} ${H}Z`;
  }
  // the near hills come alive: small dark tree crowns over the slopes, and a couple of tiny hamlets
  function hillLife(W, H) {
    let t = '', v = '';
    for (let i = 0; i < Math.round(W / 26); i++) {
      const x = rnd() * W, y = H * (0.8 + rnd() * 0.18), r = 2 + rnd() * 3.5;
      t += `<ellipse cx="${r1(x)}" cy="${r1(y)}" rx="${r1(r * 1.3)}" ry="${r1(r)}"/>`;
    }
    for (let k = 0; k < 3; k++) {
      const hx = rnd() * W, hy = H * (0.9 + rnd() * 0.06);
      for (let i = 0; i < 4 + Math.floor(rnd() * 4); i++) {
        const x = hx + i * 6 + rnd() * 3, w = 4 + rnd() * 2;
        v += `<rect class="hw" x="${r1(x)}" y="${r1(hy - 3)}" width="${r1(w)}" height="3"/><path class="hr" d="M${r1(x - 0.5)} ${r1(hy - 3)}l${r1(w / 2 + 0.5)} -2l${r1(w / 2 + 0.5)} 2z"/>`;
      }
    }
    return `<g class="hill-trees">${t}</g><g class="hamlet">${v}</g>`;
  }
  // a fill that fades from the range's colour into the horizon at its foot (the air in between)
  const fade = (id, v) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(${v})"/><stop offset="1" style="stop-color:color-mix(in oklch, var(${v}) 55%, var(--sky-3))"/></linearGradient>`;

  /* trees */
  const roundTree = (x, b, s) => {
    let p = `<path class="tk" d="M${r1(x - 2.6 * s)} ${b}L${r1(x - 1.6 * s)} ${r1(b - 20 * s)}L${r1(x + 1.6 * s)} ${r1(b - 20 * s)}L${r1(x + 2.6 * s)} ${b}Z"/>`;
    const blobs = [[0, -36, 24, 19], [-17, -26, 17, 14], [17, -27, 18, 15], [-6, -46, 15, 12], [9, -44, 14, 11]];
    p += blobs.map(([dx, dy, rx, ry]) => `<ellipse cx="${r1(x + dx * s)}" cy="${r1(b + dy * s)}" rx="${r1(rx * s)}" ry="${r1(ry * s)}"/>`).join('');
    // a lighter crown where the light falls
    p += `<ellipse class="lit" cx="${r1(x - 4 * s)}" cy="${r1(b - 44 * s)}" rx="${r1(11 * s)}" ry="${r1(7 * s)}"/>`;
    return `<g class="tree">${p}</g>`;
  };
  const banyan = (x, b, s) => {
    let p = `<path class="tk" d="M${r1(x - 6 * s)} ${b}C${r1(x - 4 * s)} ${r1(b - 14 * s)} ${r1(x - 4 * s)} ${r1(b - 22 * s)} ${r1(x - 2 * s)} ${r1(b - 30 * s)}H${r1(x + 3 * s)}C${r1(x + 4 * s)} ${r1(b - 20 * s)} ${r1(x + 5 * s)} ${r1(b - 12 * s)} ${r1(x + 7 * s)} ${b}Z"/>`;
    p += `<path d="M${r1(x - 52 * s)} ${r1(b - 30 * s)}C${r1(x - 56 * s)} ${r1(b - 52 * s)} ${r1(x - 30 * s)} ${r1(b - 64 * s)} ${r1(x - 6 * s)} ${r1(b - 60 * s)}C${r1(x + 18 * s)} ${r1(b - 70 * s)} ${r1(x + 50 * s)} ${r1(b - 58 * s)} ${r1(x + 54 * s)} ${r1(b - 34 * s)}C${r1(x + 40 * s)} ${r1(b - 26 * s)} ${r1(x - 40 * s)} ${r1(b - 24 * s)} ${r1(x - 52 * s)} ${r1(b - 30 * s)}Z"/>`;
    // hanging aerial roots
    p += `<path class="roots" d="${[-40, -30, -18, 22, 34, 44].map((d) => `M${r1(x + d * s)} ${r1(b - 28 * s)}v${r1((10 + Math.abs(d) % 9) * s)}`).join('')}"/>`;
    p += `<ellipse class="lit" cx="${r1(x - 10 * s)}" cy="${r1(b - 58 * s)}" rx="${r1(22 * s)}" ry="${r1(6 * s)}"/>`;
    return `<g class="tree">${p}</g>`;
  };
  const palm = (x, b, s) => {
    const top = b - 64 * s, lean = (rnd() - 0.5) * 10 * s;
    let p = `<path class="tk" d="M${r1(x - 2 * s)} ${b}Q${r1(x + lean * 0.3)} ${r1(b - 30 * s)} ${r1(x + lean - 1 * s)} ${r1(top)}H${r1(x + lean + 1.4 * s)}Q${r1(x + lean * 0.3 + 2 * s)} ${r1(b - 30 * s)} ${r1(x + 2 * s)} ${b}Z"/>`;
    const tx = x + lean;
    p += [-150, -115, -70, -30, 5, 40, 85, 120].map((a) => {
      const rad = (a * Math.PI) / 180, l = 26 * s;
      const ex = tx + Math.cos(rad) * l, ey = top + 6 * s + Math.abs(Math.sin(rad)) * 10 * s + (Math.cos(rad) > 0 ? 4 : 2) * s;
      return `<path class="frond" d="M${r1(tx)} ${r1(top)}Q${r1(tx + Math.cos(rad) * l * 0.55)} ${r1(top - 9 * s)} ${r1(ex)} ${r1(ey)}" stroke-width="${r1(3.4 * s)}"/>`;
    }).join('');
    p += `<circle class="nut" cx="${r1(tx - 2 * s)}" cy="${r1(top + 3 * s)}" r="${r1(2.4 * s)}"/><circle class="nut" cx="${r1(tx + 2.4 * s)}" cy="${r1(top + 4 * s)}" r="${r1(2.4 * s)}"/>`;
    return `<g class="tree">${p}</g>`;
  };
  const tallTree = (x, b, s) =>   // eucalyptus / neem, narrow and tall
    `<g class="tree"><path class="tk" d="M${r1(x - 1.6 * s)} ${b}L${r1(x - 0.6 * s)} ${r1(b - 40 * s)}H${r1(x + 0.6 * s)}L${r1(x + 1.6 * s)} ${b}Z"/><ellipse cx="${r1(x)}" cy="${r1(b - 52 * s)}" rx="${r1(11 * s)}" ry="${r1(26 * s)}"/><ellipse cx="${r1(x + 6 * s)}" cy="${r1(b - 38 * s)}" rx="${r1(8 * s)}" ry="${r1(13 * s)}"/><ellipse class="lit" cx="${r1(x - 3 * s)}" cy="${r1(b - 62 * s)}" rx="${r1(5 * s)}" ry="${r1(12 * s)}"/></g>`;

  /* buildings: limewash walls in the colours of an Indian village, windows that light up at night */
  const WALLS = ['oklch(0.86 0.05 80)', 'oklch(0.78 0.08 350)', 'oklch(0.8 0.06 220)', 'oklch(0.86 0.1 95)', 'oklch(0.74 0.07 160)', 'oklch(0.8 0.08 40)'];
  const wall = (c) => `style="fill:color-mix(in oklch, ${c}, var(--mid) var(--dim))"`;
  // a village house, with the things that make one: a stone plinth, a painted border, a Mangalore-tile
  // roof (or a flat roof with a parapet and a black water tank), a verandah on pillars, a framed door
  // with steps, windows with shutters and grills, and sometimes a tulsi pot, washing, or a kolam.
  const SHUTTERS = ['oklch(0.55 0.12 150)', 'oklch(0.5 0.12 250)', 'oklch(0.6 0.14 50)', 'oklch(0.48 0.1 200)'];
  const house = (x, b, s) => {
    const w = (40 + rnd() * 18) * s, h = (24 + rnd() * 7) * s, c = pick(WALLS), flat = rnd() < 0.45, shut = pick(SHUTTERS);
    const top = b - h;
    let p = '';
    // walls, plinth and a painted border under the roof
    p += `<rect ${wall(c)} x="${r1(x)}" y="${r1(top)}" width="${r1(w)}" height="${r1(h)}"/>`;
    p += `<rect class="plinth" x="${r1(x - 1 * s)}" y="${r1(b - 3.2 * s)}" width="${r1(w + 2 * s)}" height="${r1(3.2 * s)}"/>`;
    p += `<rect style="fill:color-mix(in oklch, ${shut}, var(--mid) var(--dim))" x="${r1(x)}" y="${r1(top + 1.5 * s)}" width="${r1(w)}" height="${r1(2.2 * s)}"/>`;
    if (flat) {
      p += `<rect class="parapet" x="${r1(x - 1.5 * s)}" y="${r1(top - 4 * s)}" width="${r1(w + 3 * s)}" height="${r1(4.5 * s)}"/>`;
      p += `<path class="parapet-dots" d="${Array.from({ length: Math.floor(w / (5 * s)) }, (_, i) => `M${r1(x + 2.5 * s + i * 5 * s)} ${r1(top - 2 * s)}h${r1(2 * s)}`).join('')}"/>`;
      const tx = x + w - 13 * s;
      p += `<rect class="tank" x="${r1(tx)}" y="${r1(top - 13 * s)}" width="${r1(9 * s)}" height="${r1(9 * s)}" rx="${r1(1.5 * s)}"/><path class="tank-ring" d="M${r1(tx)} ${r1(top - 9.5 * s)}h${r1(9 * s)}"/>`;
      if (rnd() < 0.4) p += `<path class="dish" d="M${r1(x + 7 * s)} ${r1(top - 4 * s)}l${r1(2 * s)} ${r1(-5 * s)}"/><ellipse class="dish-face" cx="${r1(x + 9 * s)}" cy="${r1(top - 10 * s)}" rx="${r1(4 * s)}" ry="${r1(2.6 * s)}" transform="rotate(-25 ${r1(x + 9 * s)} ${r1(top - 10 * s)})"/>`;
    } else {
      // a sloping tile roof: overhanging eaves, rows of tiles, a ridge
      const rh = 14 * s;
      p += `<path class="roof" d="M${r1(x - 5 * s)} ${r1(top + 1)}L${r1(x + w * 0.5)} ${r1(top - rh)}L${r1(x + w + 5 * s)} ${r1(top + 1)}Z"/>`;
      let rows = '';
      for (let k = 1; k <= 3; k++) { const t = k / 4, y = top - rh * (1 - t) + 1; rows += `M${r1(x - 5 * s + (w * 0.5 + 5 * s) * (1 - t))} ${r1(y)}H${r1(x + w + 5 * s - (w * 0.5 + 5 * s) * (1 - t))}`; }
      p += `<path class="tiles" d="${rows}"/><path class="eave" d="M${r1(x - 5 * s)} ${r1(top + 1)}H${r1(x + w + 5 * s)}"/>`;
    }
    // the verandah: a small awning on two pillars over the door side
    const vw = w * 0.46;
    p += `<path class="awning" d="M${r1(x - 3 * s)} ${r1(top + 7 * s)}L${r1(x + vw + 3 * s)} ${r1(top + 7 * s)}L${r1(x + vw + 5 * s)} ${r1(top + 10.5 * s)}H${r1(x - 5 * s)}Z"/>`;
    p += `<path class="pillar" d="M${r1(x + 1.5 * s)} ${r1(top + 10.5 * s)}V${r1(b - 3 * s)}M${r1(x + vw)} ${r1(top + 10.5 * s)}V${r1(b - 3 * s)}"/>`;
    // the door, framed, with two steps
    const dx = x + vw * 0.38;
    p += `<rect class="door-frame" x="${r1(dx - 1.3 * s)}" y="${r1(b - 16 * s)}" width="${r1(9.6 * s)}" height="${r1(13 * s)}"/><rect class="door" x="${r1(dx)}" y="${r1(b - 14.8 * s)}" width="${r1(7 * s)}" height="${r1(11.8 * s)}"/><path class="door-line" d="M${r1(dx + 3.5 * s)} ${r1(b - 14.8 * s)}V${r1(b - 3 * s)}"/>`;
    p += `<rect class="step" x="${r1(dx - 2 * s)}" y="${r1(b - 3 * s)}" width="${r1(11 * s)}" height="${r1(1.6 * s)}"/><rect class="step" x="${r1(dx - 3.5 * s)}" y="${r1(b - 1.5 * s)}" width="${r1(14 * s)}" height="${r1(1.5 * s)}"/>`;
    // windows with shutters and a grill
    const nWin = w > 48 * s ? 2 : 1;
    for (let k = 0; k < nWin; k++) {
      const wx = x + vw + 6 * s + k * 11 * s, wy = top + 8 * s, ww = 7 * s, wh = 8 * s;
      p += `<rect class="win" x="${r1(wx)}" y="${r1(wy)}" width="${r1(ww)}" height="${r1(wh)}"/>`;
      p += `<path class="grill" d="M${r1(wx + ww / 3)} ${r1(wy)}v${r1(wh)}M${r1(wx + (2 * ww) / 3)} ${r1(wy)}v${r1(wh)}"/>`;
      p += `<rect style="fill:color-mix(in oklch, ${shut}, var(--mid) var(--dim))" x="${r1(wx - 3 * s)}" y="${r1(wy)}" width="${r1(2.6 * s)}" height="${r1(wh)}"/><rect style="fill:color-mix(in oklch, ${shut}, var(--mid) var(--dim))" x="${r1(wx + ww + 0.4 * s)}" y="${r1(wy)}" width="${r1(2.6 * s)}" height="${r1(wh)}"/>`;
      p += `<rect class="sill" x="${r1(wx - 1 * s)}" y="${r1(wy + wh)}" width="${r1(ww + 2 * s)}" height="${r1(1.4 * s)}"/>`;
    }
    // one of the little things that make a house lived in
    const extra = rnd();
    if (extra < 0.3) p += `<rect class="tulsi" x="${r1(x + w + 2 * s)}" y="${r1(b - 7 * s)}" width="${r1(6 * s)}" height="${r1(7 * s)}"/><ellipse class="tulsi-leaf" cx="${r1(x + w + 5 * s)}" cy="${r1(b - 9.5 * s)}" rx="${r1(4 * s)}" ry="${r1(3 * s)}"/>`;
    else if (false) {
      const y0 = top + 5 * s, x0 = x + w, x1 = x + w + 22 * s;
      p += `<path class="line" d="M${r1(x0)} ${r1(y0)}Q${r1((x0 + x1) / 2)} ${r1(y0 + 3 * s)} ${r1(x1)} ${r1(y0)}V${r1(b)}"/>`;
      ['oklch(0.6 0.18 25)', 'oklch(0.85 0.12 90)', 'oklch(0.55 0.13 250)'].forEach((col, i) => { const cx = x0 + (5 + i * 6) * s; p += `<rect style="fill:color-mix(in oklch, ${col}, var(--mid) var(--dim))" x="${r1(cx)}" y="${r1(y0 + 2 * s)}" width="${r1(4 * s)}" height="${r1(6 * s)}"/>`; });
    } else if (extra < 0.8) p += `<path class="kolam" d="M${r1(dx - 6 * s)} ${r1(b - 0.6 * s)}q${r1(9.5 * s)} ${r1(-2 * s)} ${r1(19 * s)} 0"/>`;
    return `<g class="bld">${p}</g>`;
  };
  const temple = (x, b, s) => {
    // a small gopuram-style tower, a pennant on top
    let tiers = '', y = b - 18 * s, w = 40 * s;
    for (let i = 0; i < 4; i++) { tiers += `<rect x="${r1(x + (40 * s - w) / 2)}" y="${r1(y - 12 * s)}" width="${r1(w)}" height="${r1(12.5 * s)}"/>`; y -= 12 * s; w -= 8 * s; }
    const cx = x + 20 * s;
    return `<g class="bld"><rect ${wall('oklch(0.86 0.06 70)')} x="${r1(x - 6 * s)}" y="${r1(b - 18 * s)}" width="${r1(52 * s)}" height="${r1(18 * s)}"/><g ${wall('oklch(0.8 0.09 60)')}>${tiers}</g><path class="dome" d="M${r1(cx - 6 * s)} ${r1(y)}q${r1(6 * s)} ${r1(-10 * s)} ${r1(12 * s)} 0z"/><path class="mast" d="M${r1(cx)} ${r1(y - 6 * s)}v${r1(-12 * s)}"/><path class="flag" d="M${r1(cx)} ${r1(y - 18 * s)}l${r1(11 * s)} ${r1(3 * s)}l${r1(-11 * s)} ${r1(4 * s)}z"/><rect class="door" x="${r1(cx - 4 * s)}" y="${r1(b - 12 * s)}" width="${r1(8 * s)}" height="${r1(12 * s)}"/></g>`;
  };
  const chai = (x, b, s) =>   // a roadside tea stall with a tin roof and a painted board
    `<g class="bld"><rect ${wall('oklch(0.7 0.09 150)')} x="${r1(x)}" y="${r1(b - 16 * s)}" width="${r1(34 * s)}" height="${r1(16 * s)}"/><path class="tin" d="M${r1(x - 6 * s)} ${r1(b - 15 * s)}L${r1(x + 2 * s)} ${r1(b - 24 * s)}H${r1(x + 40 * s)}L${r1(x + 44 * s)} ${r1(b - 15 * s)}Z"/><rect class="board-y" x="${r1(x + 4 * s)}" y="${r1(b - 33 * s)}" width="${r1(30 * s)}" height="${r1(8 * s)}"/><path class="board-r" d="M${r1(x + 8 * s)} ${r1(b - 29 * s)}h${r1(22 * s)}"/><rect class="win" x="${r1(x + 6 * s)}" y="${r1(b - 12 * s)}" width="${r1(22 * s)}" height="${r1(6 * s)}"/><path class="mast" d="M${r1(x + 6 * s)} ${r1(b - 25 * s)}v${r1(-8 * s)}M${r1(x + 32 * s)} ${r1(b - 25 * s)}v${r1(-8 * s)}"/></g>`;

  /* ---------- more of village life: plants, animals, a cart, a shrine, walls ---------- */
  const banana = (x, b, s) => {
    let p = `<path class="tk" d="M${r1(x - 1.8 * s)} ${b}L${r1(x - 1.2 * s)} ${r1(b - 26 * s)}H${r1(x + 1.2 * s)}L${r1(x + 1.8 * s)} ${b}Z"/>`;
    for (const [a, l] of [[-150, 20], [-115, 24], [-65, 24], [-30, 20], [-90, 16]]) {
      const rad = (a * Math.PI) / 180, ex = x + Math.cos(rad) * l * s, ey = b - 26 * s + Math.sin(rad) * l * 0.55 * s + 6 * s;
      p += `<path class="leaf" d="M${r1(x)} ${r1(b - 26 * s)}Q${r1((x + ex) / 2)} ${r1(b - 34 * s)} ${r1(ex)} ${r1(ey)}Q${r1((x + ex) / 2)} ${r1(b - 26 * s)} ${r1(x)} ${r1(b - 24 * s)}Z"/>`;
    }
    return `<g class="tree">${p}</g>`;
  };
  const bamboo = (x, b, s) => {
    let p = '';
    for (let i = 0; i < 5; i++) {
      const bx = x + (i - 2) * 3 * s, top = b - (48 + rnd() * 18) * s, lean = (i - 2) * 4 * s;
      p += `<path class="culm" d="M${r1(bx)} ${b}Q${r1(bx + lean * 0.3)} ${r1((b + top) / 2)} ${r1(bx + lean)} ${r1(top)}"/>`;
      p += `<ellipse class="leaf" cx="${r1(bx + lean)}" cy="${r1(top + 6 * s)}" rx="${r1(7 * s)}" ry="${r1(4 * s)}"/><ellipse cx="${r1(bx + lean * 0.7)}" cy="${r1(top + 16 * s)}" rx="${r1(6 * s)}" ry="${r1(3.5 * s)}"/>`;
    }
    return `<g class="tree">${p}</g>`;
  };
  // a humped zebu cow, grazing or standing
  const cow = (x, b, s, grazing = rnd() < 0.5, dir = rnd() < 0.5 ? 1 : -1) => {
    const t = (px, py) => `${r1(x + px * s * dir)} ${r1(b - py * s)}`;
    const head = grazing ? `M${t(9, 9)}L${t(15, 3)}L${t(17, 4)}L${t(13, 10)}Z` : `M${t(9, 10)}L${t(15, 13)}L${t(16, 10)}L${t(11, 8)}Z`;
    return `<g class="cow"><path d="M${t(-10, 7)}L${t(-9, 12)}Q${t(-2, 14)} ${t(4, 13)}L${t(5, 15)}L${t(8, 12)}L${t(10, 10)}L${t(9, 7)}Z"/><path d="${head}"/>` +
      `<path class="legs" d="M${t(-8, 7)}V${r1(b)}M${t(-5, 7)}V${r1(b)}M${t(5, 7)}V${r1(b)}M${t(8, 7)}V${r1(b)}M${t(-10, 11)}l${r1(-3 * s * dir)} ${r1(5 * s)}"/></g>`;
  };
  // a bullock cart, resting: two big wheels, a bed, the shaft on the ground
  const cart = (x, b, s) =>
    `<g class="cart"><path class="cart-bed" d="M${r1(x)} ${r1(b - 13 * s)}H${r1(x + 30 * s)}V${r1(b - 10 * s)}H${r1(x)}ZM${r1(x + 30 * s)} ${r1(b - 12 * s)}L${r1(x + 52 * s)} ${r1(b - 1 * s)}"/>` +
    `<path class="cart-side" d="M${r1(x)} ${r1(b - 13 * s)}V${r1(b - 20 * s)}M${r1(x + 10 * s)} ${r1(b - 13 * s)}V${r1(b - 20 * s)}M${r1(x + 20 * s)} ${r1(b - 13 * s)}V${r1(b - 20 * s)}M${r1(x + 30 * s)} ${r1(b - 13 * s)}V${r1(b - 20 * s)}M${r1(x)} ${r1(b - 20 * s)}H${r1(x + 30 * s)}"/>` +
    `<circle class="cart-wheel" cx="${r1(x + 15 * s)}" cy="${r1(b - 8 * s)}" r="${r1(8 * s)}"/><path class="cart-spoke" d="M${r1(x + 7 * s)} ${r1(b - 8 * s)}h${r1(16 * s)}M${r1(x + 15 * s)} ${r1(b - 16 * s)}v${r1(16 * s)}M${r1(x + 9.5 * s)} ${r1(b - 13.5 * s)}l${r1(11 * s)} ${r1(11 * s)}M${r1(x + 20.5 * s)} ${r1(b - 13.5 * s)}l${r1(-11 * s)} ${r1(11 * s)}"/></g>`;
  const marigolds = (x, b, s) => {
    let p = `<ellipse class="bushg" cx="${r1(x)}" cy="${r1(b - 5 * s)}" rx="${r1(10 * s)}" ry="${r1(6 * s)}"/>`;
    for (let i = 0; i < 6; i++) p += `<circle class="mari" cx="${r1(x + (rnd() - 0.5) * 16 * s)}" cy="${r1(b - (4 + rnd() * 6) * s)}" r="${r1(1.6 * s)}"/>`;
    return p;
  };
  const shrine = (x, b, s) =>   // a little roadside shrine with a saffron pennant
    `<g class="bld"><rect ${wall('oklch(0.92 0.03 85)')} x="${r1(x)}" y="${r1(b - 12 * s)}" width="${r1(12 * s)}" height="${r1(12 * s)}"/><path class="roof" d="M${r1(x - 2 * s)} ${r1(b - 12 * s)}L${r1(x + 6 * s)} ${r1(b - 19 * s)}L${r1(x + 14 * s)} ${r1(b - 12 * s)}Z"/>` +
    `<rect class="niche" x="${r1(x + 3.5 * s)}" y="${r1(b - 9 * s)}" width="${r1(5 * s)}" height="${r1(6 * s)}"/><path class="mast" d="M${r1(x + 6 * s)} ${r1(b - 19 * s)}v${r1(-9 * s)}"/><path class="flag" d="M${r1(x + 6 * s)} ${r1(b - 28 * s)}l${r1(8 * s)} ${r1(2 * s)}l${r1(-8 * s)} ${r1(3 * s)}z"/></g>`;
  const lowWall = (x, b, w, s, c = 'oklch(0.9 0.025 80)') =>
    `<g class="bld"><rect ${wall(c)} x="${r1(x)}" y="${r1(b - 7 * s)}" width="${r1(w)}" height="${r1(7 * s)}"/><path class="wall-band" d="M${r1(x)} ${r1(b - 5 * s)}H${r1(x + w)}"/></g>`;
  // the temple: compound wall, a stepped gopuram with a gold top and a saffron flag, two lamp posts
  const templeBig = (x, b, s) => {
    let tiers = '', y = b - 20 * s, w = 46 * s;
    for (let i = 0; i < 5; i++) {
      tiers += `<rect x="${r1(x + 20 * s + (46 * s - w) / 2)}" y="${r1(y - 11 * s)}" width="${r1(w)}" height="${r1(11.5 * s)}"/><path class="tier-line" d="M${r1(x + 20 * s + (46 * s - w) / 2)} ${r1(y - 1.5 * s)}h${r1(w)}"/>`;
      y -= 11 * s; w -= 7.5 * s;
    }
    const cx = x + 43 * s;
    return lowWall(x - 6 * s, b, 98 * s, s, 'oklch(0.86 0.07 60)') +
      `<g class="bld"><rect ${wall('oklch(0.88 0.06 75)')} x="${r1(x + 14 * s)}" y="${r1(b - 20 * s)}" width="${r1(58 * s)}" height="${r1(20 * s)}"/>` +
      `<g ${wall('oklch(0.82 0.09 62)')}>${tiers}</g>` +
      `<path class="kalasam" d="M${r1(cx - 5 * s)} ${r1(y)}q${r1(5 * s)} ${r1(-11 * s)} ${r1(10 * s)} 0z"/>` +
      `<path class="mast" d="M${r1(cx)} ${r1(y - 7 * s)}v${r1(-13 * s)}"/><path class="flag" d="M${r1(cx)} ${r1(y - 20 * s)}l${r1(13 * s)} ${r1(3.5 * s)}l${r1(-13 * s)} ${r1(4.5 * s)}z"/>` +
      `<path class="door" d="M${r1(cx - 5 * s)} ${b}v${r1(-10 * s)}q${r1(5 * s)} ${r1(-6 * s)} ${r1(10 * s)} 0v${r1(10 * s)}z"/>` +
      `<path class="mast" d="M${r1(x + 4 * s)} ${b}v${r1(-20 * s)}M${r1(x + 82 * s)} ${b}v${r1(-20 * s)}"/><circle class="lampglow" cx="${r1(x + 4 * s)}" cy="${r1(b - 21 * s)}" r="${r1(2.2 * s)}"/><circle class="lampglow" cx="${r1(x + 82 * s)}" cy="${r1(b - 21 * s)}" r="${r1(2.2 * s)}"/></g>`;
  };

  /* small scenes, so the roadside reads as places rather than scattered props */
  const SCENES = {
    village: (x, b) => { const s = 1.3 + rnd() * 0.15; return { w: 190, svg: banana(x + 4, b, 1) + house(x + 18, b - 1, s) + house(x + 104, b - 1, s * 0.92) }; },
    temple: (x, b) => ({ w: 220, svg: roundTree(x + 10, b - 2, 1.05) + templeBig(x + 40, b - 1, 1.35) + shrine(x + 190, b - 1, 1.2) + marigolds(x + 210, b, 1) }),
    farm: (x, b) => ({ w: 130, svg: roundTree(x + 18, b - 2, 1) + house(x + 46, b - 1, 1.25) + `<path class="hay" d="M${r1(x + 108)} ${b}q12 -28 24 0z"/>` }),
    grove: (x, b) => ({ w: 140, svg: palm(x + 10, b - 1, 1) + bamboo(x + 40, b, 1) + banana(x + 70, b, 1.1) + palm(x + 96, b - 1, 0.85) + tallTree(x + 124, b - 1, 0.9) }),
    chai: (x, b) => ({ w: 110, svg: chai(x + 6, b - 1, 1) + lowWall(x + 52, b, 34, 1) + banyan(x + 92, b - 2, 0.7) }),
    trees: (x, b) => ({ w: 120, svg: banyan(x + 40, b - 2, 0.85) + roundTree(x + 98, b - 2, 0.8) }),
  };
  const ORDER = ['village', 'grove', 'temple', 'farm', 'trees', 'village', 'chai', 'grove', 'farm', 'trees'];

  /* ---------- after dark the road runs through a small highway town instead of open fields ---------- */
  const nightLand = () => /night|dusk/.test(root.dataset.time);
  const SIGNS = ['oklch(0.62 0.2 28)', 'oklch(0.78 0.16 85)', 'oklch(0.6 0.16 150)', 'oklch(0.6 0.15 250)', 'oklch(0.7 0.17 50)'];
  const shop = (x, b, s) => {
    const w = (36 + rnd() * 20) * s, h = (26 + rnd() * 9) * s;
    return `<g class="bld"><rect ${wall(pick(WALLS))} x="${r1(x)}" y="${r1(b - h)}" width="${r1(w)}" height="${r1(h)}"/>` +
      `<rect class="parapet" x="${r1(x - 1.5 * s)}" y="${r1(b - h - 3 * s)}" width="${r1(w + 3 * s)}" height="${r1(3.4 * s)}"/>` +
      `<rect style="fill:${pick(SIGNS)}" x="${r1(x + 2 * s)}" y="${r1(b - h + 2 * s)}" width="${r1(w - 4 * s)}" height="${r1(7 * s)}"/>` +
      `<path class="sign-ink" d="M${r1(x + 6 * s)} ${r1(b - h + 5.5 * s)}h${r1((w - 12 * s) * 0.6)}"/>` +
      `<rect class="shopglow" x="${r1(x + 3 * s)}" y="${r1(b - 15 * s)}" width="${r1(w - 6 * s)}" height="${r1(15 * s)}"/>` +
      `<rect class="tube" x="${r1(x + 5 * s)}" y="${r1(b - 14 * s)}" width="${r1(w * 0.4)}" height="${r1(1.4 * s)}"/>` +
      `<rect class="shutter" x="${r1(x + 3 * s)}" y="${r1(b - 15 * s)}" width="${r1(w - 6 * s)}" height="${r1(5 * s)}"/></g>`;
  };
  const bulbs = (x0, y0, x1, sag, n) => {
    let s = `<path class="fairy-wire" d="M${r1(x0)} ${r1(y0)}Q${r1((x0 + x1) / 2)} ${r1(y0 + sag * 2)} ${r1(x1)} ${r1(y0)}"/>`;
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + sag * 4 * t * (1 - t);
      s += `<circle class="fb${i % 3}" cx="${r1(x)}" cy="${r1(y + 1.5)}" r="1.9"/>`;
    }
    return s;
  };
  const dhaba = (x, b, s) => chai(x, b, s).replace(/<\/g>$/, '') + bulbs(x - 6 * s, b - 24 * s, x + 46 * s, 4 * s, 10) + '</g>';
  const pump = (x, b, s) =>   // a petrol pump: lit canopy on two posts, pumps beneath
    `<g class="bld"><rect class="canopy" x="${r1(x)}" y="${r1(b - 34 * s)}" width="${r1(70 * s)}" height="${r1(7 * s)}"/><rect class="canopy-band" x="${r1(x)}" y="${r1(b - 34 * s)}" width="${r1(70 * s)}" height="${r1(2.4 * s)}"/>` +
    `<path class="pumplight" d="M${r1(x + 4 * s)} ${r1(b - 27 * s)}H${r1(x + 66 * s)}L${r1(x + 80 * s)} ${b}H${r1(x - 10 * s)}Z"/>` +
    `<rect class="post" x="${r1(x + 8 * s)}" y="${r1(b - 27 * s)}" width="${r1(3 * s)}" height="${r1(27 * s)}"/><rect class="post" x="${r1(x + 59 * s)}" y="${r1(b - 27 * s)}" width="${r1(3 * s)}" height="${r1(27 * s)}"/>` +
    `<rect class="pumpbox" x="${r1(x + 24 * s)}" y="${r1(b - 13 * s)}" width="${r1(7 * s)}" height="${r1(13 * s)}"/><rect class="pumpbox" x="${r1(x + 40 * s)}" y="${r1(b - 13 * s)}" width="${r1(7 * s)}" height="${r1(13 * s)}"/></g>`;

  function midNight(W, H) {
    const base = H;
    let props = pump(W * 0.48, base - 2, 1);
    for (let x = 30; x < W - 70; x += 46 + rnd() * 60) {
      if (x > W * 0.44 && x < W * 0.6) continue;               // room for the petrol pump
      const k = rnd();
      if (k < 0.34) props += shop(x, base - 2, 0.95 + rnd() * 0.3);
      else if (k < 0.48) props += dhaba(x, base - 2, 1);
      else if (k < 0.66) props += house(x, base - 2, 0.9 + rnd() * 0.4);
      else if (k < 0.82) props += roundTree(x, base - 3, 0.7 + rnd() * 0.5);
      else if (k < 0.92) props += palm(x, base - 2, 0.8 + rnd() * 0.4);
      else props += temple(x, base - 2, 0.85) + bulbs(x - 6, base - 20, x + 50, 3, 9);
    }
    return `<path class="s-mid2" d="${ridge(W, H, H * 0.93, H * 0.05, [[4, 0.6, 1.5], [9, 0.25, 0.2]])}"/><g class="s-mid">${props}</g>`;
  }
  // distant town lights scattered over the dark land, and a mobile tower with its red light
  function plainNight(W, H) {
    let s = `<path class="s-plain2" d="${ridge(W, H, H * 0.42, H * 0.08, [[5, 0.6, 0.5], [11, 0.4, 1.7]])}"/><rect class="s-fields-n" x="-4" y="${r1(H * 0.58)}" width="${W + 8}" height="${r1(H * 0.42)}"/>`;
    let lights = '';
    for (let c = 0; c < 5; c++) {
      const cx = rnd() * W, n = 6 + Math.floor(rnd() * 14);
      for (let i = 0; i < n; i++) lights += `<circle class="${rnd() < 0.7 ? 'tl1' : 'tl2'}" cx="${r1(cx + (rnd() - 0.5) * 120)}" cy="${r1(H * (0.42 + rnd() * 0.3))}" r="${r1(0.8 + rnd() * 1)}"/>`;
    }
    const tx = W * (0.3 + rnd() * 0.4);
    s += `<path class="tower" d="M${r1(tx - 7)} ${r1(H * 0.6)}L${r1(tx)} ${r1(H * 0.02)}L${r1(tx + 7)} ${r1(H * 0.6)}M${r1(tx - 5)} ${r1(H * 0.35)}L${r1(tx + 5)} ${r1(H * 0.1)}M${r1(tx + 5)} ${r1(H * 0.35)}L${r1(tx - 5)} ${r1(H * 0.1)}"/><circle class="beacon" cx="${r1(tx)}" cy="${r1(H * 0.02)}" r="2.2"/>`;
    for (let i = 0; i < 10; i++) { const px = rnd() * W; s += palm(px, H * 0.6, 0.28 + rnd() * 0.2).replace('class="tree"', 'class="tree s-plainprops"'); }
    return s + `<g class="s-town">${lights}</g>`;
  }

  const STRIPS = {
    // weather clouds: big banks that roll in when it is cloudy or wet (shown by the weather's --wc)
    wclouds: (W, H) => {
      let s = '';
      for (let x = -60; x < W + 60; x += 110 + rnd() * 120) {
        const y = H * (0.28 + rnd() * 0.42), k = 1.3 + rnd() * 1.3;
        const bumps = [[-60, -4, 30], [-30, -22, 40], [8, -32, 48], [46, -18, 38], [76, -4, 26]];
        s += `<g class="wc">${bumps.map(([dx, dy, rr]) => `<circle cx="${r1(x + dx * k)}" cy="${r1(y + dy * k)}" r="${r1(rr * k)}"/>`).join('')}<path class="wc-belly" d="M${r1(x - 90 * k)} ${r1(y + 2 * k)}q${r1(20 * k)} ${r1(-22 * k)} ${r1(90 * k)} ${r1(-18 * k)}q${r1(70 * k)} ${r1(-2 * k)} ${r1(100 * k)} ${r1(18 * k)}Z"/></g>`;
      }
      return `<rect class="wc-deck" x="-4" y="0" width="${W + 8}" height="${r1(H * 0.3)}"/><g class="s-wcloud">${s}</g>`;
    },
    // flat-bottomed cumulus with a shaded belly, and a few high streaks
    clouds: (W, H) => {
      let s = '';
      for (let i = 0; i < 7; i++) {
        const x = 60 + (i * W) / 7 + rnd() * 90, y = 30 + rnd() * (H - 70), k = 0.5 + rnd() * 0.9;
        if (false) { s += `<path class="cirrus" d="M${r1(x - 90 * k)} ${r1(y)}q${r1(90 * k)} ${r1(-8 * k)} ${r1(200 * k)} ${r1(-3 * k)}" stroke-width="${r1(3 + 3 * k)}"/>`; continue; }
        const bumps = [[-40, -6, 20], [-18, -16, 26], [10, -20, 30], [38, -10, 22], [58, -2, 14]];
        s += `<g class="cu" opacity="${r1(0.7 + rnd() * 0.3)}">${bumps.map(([dx, dy, rr]) => `<circle cx="${r1(x + dx * k)}" cy="${r1(y + dy * k)}" r="${r1(rr * k)}"/>`).join('')}<path class="belly" d="M${r1(x - 60 * k)} ${r1(y)}q${r1(10 * k)} ${r1(-12 * k)} ${r1(60 * k)} ${r1(-10 * k)}q${r1(50 * k)} ${r1(-2 * k)} ${r1(72 * k)} ${r1(10 * k)}Z"/></g>`;
      }
      return `<g class="s-cloud">${s}</g>`;
    },
    // three ranges, each paler than the one in front: soft rolling hills far off, flat-topped Deccan
    // mesas in the middle, and near hills whose skyline is the scalloped edge of their forest
    far: (W, H) =>
      `<defs>${fade('gf3', '--far-3')}${fade('gf2', '--far-2')}${fade('gf1', '--far')}</defs>` +
      `<path fill="url(#gf3)" d="${ridge(W, H, H * 0.44, H * 0.26, [[1, 0.55, 0.9], [2, 0.35, 2.1], [5, 0.12, 0.4], [11, 0.04, 1.3]])}"/>` +
      `<path fill="url(#gf2)" d="${ridge(W, H, H * 0.6, H * 0.2, [[2, 0.7, 0.3, 't'], [3, 0.35, 1.9, 't'], [9, 0.05, 2]])}"/>` +
      `<path fill="url(#gf1)" d="${ridge(W, H, H * 0.8, H * 0.13, [[3, 0.55, 2.1], [7, 0.25, 0.4], [Math.round(W / 9), 0.05, 0, 'c'], [Math.round(W / 23), 0.06, 1.1, 'c']])}"/>` +
      hillLife(W, H),
    // open country: paddy and mustard fields, a brick-kiln chimney, a water tank, little palms
    plain: (W, H) => {
      if (nightLand()) return plainNight(W, H);
      let s = `<path class="s-plain2" d="${ridge(W, H, H * 0.42, H * 0.08, [[5, 0.6, 0.5], [11, 0.4, 1.7]])}"/>`;
      let fields = '', x = -4;
      while (x < W) { const w = Math.min(60 + rnd() * 160, W - x); fields += `<rect class="${pick(['f1', 'f2', 'f1', 'f3'])}" x="${r1(x)}" y="${r1(H * 0.58)}" width="${r1(w + (x + w >= W ? 4 : 1))}" height="${r1(H * 0.42)}"/>`; x += w; }
      let rows = '';
      for (let y = H * 0.64; y < H; y += H * 0.09) rows += `M-4 ${r1(y)}H${W + 4}`;
      let props = '';
      const kx = W * (0.2 + rnd() * 0.1);
      props += `<path class="kiln" d="M${r1(kx - 4)} ${r1(H * 0.6)}L${r1(kx - 2)} ${r1(H * 0.2)}H${r1(kx + 2)}L${r1(kx + 4)} ${r1(H * 0.6)}Z"/><g class="smoke"><circle cx="${r1(kx + 4)}" cy="${r1(H * 0.16)}" r="3.5"/><circle cx="${r1(kx + 12)}" cy="${r1(H * 0.1)}" r="5"/><circle cx="${r1(kx + 24)}" cy="${r1(H * 0.06)}" r="6.5"/></g>`;
      const tx = W * (0.62 + rnd() * 0.1);
      props += `<path class="ptank" d="M${r1(tx - 9)} ${r1(H * 0.6)}L${r1(tx - 5)} ${r1(H * 0.26)}M${r1(tx + 9)} ${r1(H * 0.6)}L${r1(tx + 5)} ${r1(H * 0.26)}"/><rect class="ptank-top" x="${r1(tx - 12)}" y="${r1(H * 0.12)}" width="24" height="${r1(H * 0.15)}" rx="2"/>`;
      for (let i = 0; i < 14; i++) { const px = rnd() * W, ss = 0.28 + rnd() * 0.2; props += palm(px, H * 0.6, ss); }
      for (let i = 0; i < 6; i++) { const hx = rnd() * W; props += `<path class="hay" d="M${r1(hx - 7)} ${r1(H * 0.66)}q7 -16 14 0z"/>`; }
      return s + `<g class="s-fields">${fields}</g><path class="s-rows" d="${rows}"/><g class="s-plainprops">${props}</g>`;
    },
    mid: (W, H) => {
      if (nightLand()) return midNight(W, H);
      const base = H - 2, k = H / 150;                      // scenes are drawn for a 150px-tall strip, then scaled
      let props = '', x = 20, i = Math.floor(rnd() * ORDER.length);
      while (x < W / k - 120) {
        const sc = SCENES[ORDER[i++ % ORDER.length]](x, base / k);
        props += sc.svg;
        x += sc.w + 18 + rnd() * 40;
      }
      props = `<g transform="scale(${k.toFixed(3)})">${props}</g>`;
      return `<path class="s-mid2" d="${ridge(W, H, H * 0.93, H * 0.05, [[4, 0.6, 1.5], [9, 0.25, 0.2]])}"/><g class="s-mid">${props}</g>`;
    },
    // the roadside: electric poles and street lamps, trees with painted trunks, a milestone, bushes
    poles: (W, H) => {
      const n = 4, gap = W / n;
      let s = '', wires = '', lamps = '', ins = '';
      for (let i = 0; i < n; i++) {
        const x = gap * i + gap / 2;
        s += `<path d="M${r1(x - 2.6)} ${H}L${r1(x - 1.6)} ${r1(H * 0.08)}H${r1(x + 1.6)}L${r1(x + 2.6)} ${H}Z"/><rect x="${r1(x - 17)}" y="${r1(H * 0.1)}" width="34" height="3"/><rect x="${r1(x - 12)}" y="${r1(H * 0.18)}" width="24" height="3"/>`;
        ins += [-15, -6, 6, 15].map((d) => `<rect x="${r1(x + d - 1.5)}" y="${r1(H * 0.1 - 4)}" width="3" height="4"/>`).join('');
        if (i % 2 === 0) {
          const k = H / 130, y0 = H * 0.26;   // lamp parts scale with the layer, so they suit a phone too
          lamps += `<g transform="translate(${r1(x)} ${r1(y0)}) scale(${k.toFixed(3)})"><path class="s-arm" d="M0 0q14 -6 26 -2"/><path class="s-head" d="M20 -2h14l-3 4h-8z"/><ellipse class="s-pool" cx="27" cy="3" rx="16" ry="7"/></g><path class="s-cone" d="M${r1(x + 22 * k)} ${r1(y0 + 1)}L${r1(x + 4 * k)} ${H}H${r1(x + 50 * k)}L${r1(x + 32 * k)} ${r1(y0 + 1)}Z"/>`;
        }
      }
      for (let i = -1; i < n; i++) {
        const a = gap * i + gap / 2, b = a + gap, m = (a + b) / 2;
        for (const [dy, sag] of [[0.1, 22], [0.18, 16]]) wires += `<path d="M${r1(a + 14)} ${r1(H * dy + 1)}Q${r1(m)} ${r1(H * dy + sag)} ${r1(b - 14)} ${r1(H * dy + 1)}"/>`;
      }
      // a roadside tree with its trunk painted in white and red bands
      let trees = '';
      for (const fx of [0.3, 0.82]) {
        const x = W * fx, b = H, s = H / 130;
        trees += `<g class="s-rtree"><path class="tk" d="M${r1(x - 5 * s)} ${b}L${r1(x - 3 * s)} ${r1(b - 70 * s)}H${r1(x + 3 * s)}L${r1(x + 5 * s)} ${b}Z"/><ellipse cx="${r1(x)}" cy="${r1(b - 92 * s)}" rx="${r1(40 * s)}" ry="${r1(30 * s)}"/><ellipse cx="${r1(x - 28 * s)}" cy="${r1(b - 76 * s)}" rx="${r1(22 * s)}" ry="${r1(16 * s)}"/><ellipse cx="${r1(x + 30 * s)}" cy="${r1(b - 78 * s)}" rx="${r1(24 * s)}" ry="${r1(16 * s)}"/><ellipse class="lit" cx="${r1(x - 8 * s)}" cy="${r1(b - 108 * s)}" rx="${r1(20 * s)}" ry="${r1(9 * s)}"/><rect class="band-w" x="${r1(x - 5 * s)}" y="${r1(b - 26 * s)}" width="${r1(10 * s)}" height="${r1(26 * s)}"/><rect class="band-r" x="${r1(x - 5 * s)}" y="${r1(b - 18 * s)}" width="${r1(10 * s)}" height="${r1(6 * s)}"/></g>`;
      }
      // the milestone: white stone, yellow cap, a distance painted on it
      const mx = W * 0.6, ms = `<g class="s-mile" transform="translate(${r1(mx)} ${H}) scale(${(H / 130).toFixed(3)})"><path d="M0 0v-30a13 13 0 0 1 26 0v30z"/><path class="s-mile-cap" d="M0 -28v-2a13 13 0 0 1 26 0v2z"/><path class="s-mile-ink" d="M6 -18h14M8 -11h10"/></g>`;
      let bushes = '';
      for (let i = 0; i < 6; i++) { const x = 30 + rnd() * (W - 60); bushes += `<ellipse cx="${r1(x)}" cy="${H - 4}" rx="${r1(8 + rnd() * 12)}" ry="${r1(5 + rnd() * 4)}"/>`; }
      let grass = '';
      for (let x = 4; x < W; x += 9 + rnd() * 16) grass += `M${r1(x)} ${H}l${r1(-2 + rnd() * 4)} ${r1(-5 - rnd() * 7)}`;
      return `<g class="s-bush">${bushes}</g><path class="s-grass" d="${grass}"/>${trees}<g class="s-light">${lamps}</g><g class="s-pole">${s}</g><g class="s-ins">${ins}</g><g class="s-wire">${wires}</g>${ms}`;
    },
  };

  // hills and verge are only ever rendered (art/SCENERY-PLAN.md): with no render they stay empty
  const LAYERS = [
    { key: 'far', ratio: 5, speed: 14, el: scene.querySelector('.l-far') },
    { key: 'hills', ratio: 6, speed: 19, el: scene.querySelector('.l-hills') },
    { key: 'plain', ratio: 9, speed: 24, el: scene.querySelector('.l-plain') },
    { key: 'mid', ratio: 6, speed: 46, el: scene.querySelector('.l-mid') },
    { key: 'poles', ratio: 4.5, speed: 120, el: scene.querySelector('.l-poles') },
    { key: 'verge', ratio: 10, speed: 260, el: scene.querySelector('.l-verge') },
    { key: 'road', ratio: 0, speed: 260, el: scene.querySelector('.l-road') },
  ];
  const custom = (C.scene && C.scene.layers) || {};
  const NSVG = 'http://www.w3.org/2000/svg';

  /* ---------- rendered scenery and bus (art/SCENERY-PLAN.md) ----------
     The Blender pipeline writes flat, toon-shaded strips to public/media/scene/<set>/<layer>@<height>.webp,
     the bus to public/media/scene/bus/<part>@<width>.webp, and lists what is complete in renders.json.
     Until that list names a layer it stays drawn; until it names the bus, the bus stays the SVG drawing;
     and an image that fails to load drops its layer (or the bus) back to the drawing. A few hours are lit
     on their own (early, day, evening, night); the rest borrow a set, and data-lit on the layer tells the
     CSS which set is showing so it can nudge it towards the hour. Painted strips in scene.layers win. */
  const R = { layers: {}, bus: null, lit: {}, base: '/media/scene', v: '' };
  const dpr = () => Math.min(2, devicePixelRatio || 1);
  // the smallest size that still covers the screen's pixels (sizes are listed small to large)
  const fit = (sizes, need) => sizes.find((s) => s >= need * 0.9) || sizes[sizes.length - 1];
  const url = (path) => `${R.base}/${path}${R.v ? `?v=${R.v}` : ''}`;
  function setFor(key) {
    const sets = R.layers[key].sets || ['day'], want = R.lit[root.dataset.time] || 'day';
    return sets.includes(want) ? want : sets.includes('day') ? 'day' : sets[0];
  }
  const layerSrc = (key, H, set = setFor(key)) => url(`${set}/${key}@${fit(R.layers[key].h, H * dpr())}.webp`);
  const preload = (src) => { const i = new Image(); i.src = src; return i.decode(); };
  function dropRender(key) {                     // a missing file: back to the drawing, once
    if (!R.layers[key]) return;
    delete R.layers[key];
    build();
  }

  const renders = !(C.scene && C.scene.renders) ? Promise.resolve() : fetch(C.scene.renders, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .then((m) => {
      if (!m || !m.layers) return;
      Object.assign(R, { layers: m.layers || {}, bus: m.bus || null, lit: m.lit || {}, base: m.base || R.base, v: m.v || '' });
      // fetch this hour's strips before the scene first draws, so they appear with it rather than after
      const now = LAYERS.filter((L) => L.el && R.layers[L.key] && !custom[L.key]);
      now.forEach((L) => L.el.classList.add('is-render'));        // measured at the rendered layer's own height
      return Promise.all(now.map((L) => preload(layerSrc(L.key, L.el.clientHeight)).catch(() => {})));
    })
    .catch(() => {});
  let rendersIn = false, busTried = false;
  renders.then(() => { rendersIn = true; });

  // when the hour moves on to a differently lit set, swap the pictures in place (no jump in the scroll)
  NS.relight = () => {
    for (const L of LAYERS) {
      if (!L.el || !L.el.classList.contains('is-render') || !R.layers[L.key]) continue;
      const set = setFor(L.key);
      if (L.el.dataset.lit === set) continue;
      const src = layerSrc(L.key, L.el.clientHeight, set);
      L.el.dataset.lit = set;
      preload(src).catch(() => {}).then(() => L.el.querySelectorAll('.track > img').forEach((img) => { img.src = src; }));
    }
  };

  // the rendered bus body goes in under the lamps, garland and horn, over the glass and passengers (its
  // windows are see-through); the wheels and luggage go inside their own groups so they still spin and
  // bounce. The name and registration are drawn again on top, and the hour's tint is masked to the body.
  function useBusRender() {
    const B = R.bus, bus = document.getElementById('bus'), svg = bus && bus.querySelector('.bus__art');
    const body = svg && svg.querySelector('.body');
    if (!B || !body || busTried) return;
    busTried = true;
    const w = fit(B.w, bus.clientWidth * dpr()), has = (p) => (B.parts || []).includes(p);
    const src = (part) => url(`bus/${part}@${w}.webp`);
    const image = (href, x, y, wd, ht, cls) => {
      const el = document.createElementNS(NSVG, 'image');
      for (const [k, v] of Object.entries({ href, x, y, width: wd, height: ht, preserveAspectRatio: 'none', class: cls })) el.setAttribute(k, v);
      return el;
    };
    const parts = ['body', ...['wheel', 'luggage'].filter(has)];
    Promise.all(parts.map((p) => preload(src(p)))).then(() => {
      const [vw, vh] = [1000, 330];
      const mask = document.createElementNS(NSVG, 'mask');
      mask.id = 'bus-render-mask';
      mask.setAttribute('maskUnits', 'userSpaceOnUse');
      mask.style.maskType = 'alpha';
      mask.append(image(src('body'), 0, 0, vw, vh, ''));
      svg.querySelector('defs').append(mask);
      const tint = document.createElementNS(NSVG, 'rect');
      for (const [k, v] of Object.entries({ x: 0, y: 0, width: vw, height: vh, class: 'bus__tint bus__tint--render', mask: 'url(#bus-render-mask)' })) tint.setAttribute(k, v);
      const name = body.querySelector('#bus-name'), nameTop = name.cloneNode(true), reg = body.querySelector('.bus__reg');
      nameTop.removeAttribute('id');
      new MutationObserver(() => { nameTop.textContent = name.textContent; }).observe(name, { childList: true, characterData: true, subtree: true });
      body.insertBefore(image(src('body'), 0, 0, vw, vh, 'bus__render'), body.querySelector('.bus__garland'));
      body.querySelector('.bus__render').after(nameTop, ...(reg ? [reg.cloneNode(true)] : []), tint);
      if (has('wheel')) bus.querySelectorAll('.wheel').forEach((g) => g.append(image(src('wheel'), -50, -50, 100, 100, 'wheel__render')));
      if (has('luggage')) body.querySelector('.luggage').append(image(src('luggage'), 0, 0, vw, vh, 'luggage__render'));
      bus.classList.add('is-render');
      if (has('wheel')) bus.classList.add('has-render-wheels');
      if (has('luggage')) bus.classList.add('has-render-luggage');
    }).catch(() => {});                          // any part missing: the drawn bus stays
  }

  let drive = null;
  const motion = { speed: reduced ? 0 : 0.6 };          // 0.6 x 20 = 12 km/h   // 0 stopped, 1 cruising

  function build() {
    if (drive) drive.kill();
    drive = gsap.timeline({ repeat: -1, paused: true });
    for (const L of LAYERS) {
      if (!L.el) continue;
      const track = L.el.querySelector('.track');
      // set the class first: a rendered layer can be taller than the drawn one (24-rendered-scenery.css)
      L.el.classList.remove('is-art');
      L.el.classList.toggle('is-render', L.key !== 'road' && !custom[L.key] && !!R.layers[L.key]);
      delete L.el.dataset.lit;
      const H = L.el.clientHeight;
      if (!H) continue;
      track.replaceChildren();
      let W;
      if (L.key === 'road') {
        W = 240;                                         // one dash and its gap
      } else if (!custom[L.key] && R.layers[L.key]) {
        // a Blender render: one lit set, at the size that suits this screen
        const ren = R.layers[L.key], src = layerSrc(L.key, H);
        W = Math.round(H * ren.ratio);
        L.el.dataset.lit = setFor(L.key);
        for (let i = 0; i < Math.ceil(innerWidth / W) + 1; i++) {
          const img = new Image(); img.src = src; img.alt = ''; img.decoding = 'async'; img.style.width = W + 'px'; img.style.height = H + 'px';
          img.onerror = () => dropRender(L.key);
          track.append(img);
        }
      } else if (!STRIPS[L.key] && !custom[L.key]) {
        continue;                                        // a render-only layer with nothing rendered yet
      } else if (custom[L.key]) {
        W = Math.round(H * (custom[L.key].ratio || L.ratio));
        for (let i = 0; i < Math.ceil(innerWidth / W) + 1; i++) {
          // painted art: a night version if there is one, and a class so CSS can tint it for the hour
          const art = custom[L.key], src = (nightLand() && art.night) || art.src;
          L.el.classList.add('is-art');
          const img = new Image(); img.src = src; img.alt = ''; img.decoding = 'async'; img.style.width = W + 'px'; img.style.height = H + 'px';
          track.append(img);
        }
      } else {
        W = Math.round(H * L.ratio);
        seed = { clouds: 11, wclouds: 13, far: 23, plain: 29, mid: 37, poles: 51 }[L.key];
        const inner = STRIPS[L.key](W, H);
        for (let i = 0; i < Math.ceil(innerWidth / W) + 1; i++) {
          const svg = document.createElementNS(NSVG, 'svg');
          svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
          svg.setAttribute('width', W); svg.setAttribute('height', H);
          svg.setAttribute('aria-hidden', 'true');
          svg.style.overflow = 'visible';
          svg.innerHTML = inner;
          track.append(svg);
        }
      }
      gsap.set(track, { x: 0 });
      // each strip slides exactly one tile width per loop, so it never shows a seam
      if (!/clouds/.test(L.key)) drive.to(track, { x: -W, duration: W / L.speed, ease: 'none', repeat: -1 }, 0);
    }
    // a full turn from wherever the wheel stands now (an absolute -360 would shrink to a tiny arc after a rebuild and look frozen)
    drive.to('#bus .wheel', { rotation: '-=360', transformOrigin: '50% 50%', duration: 0.9, ease: 'none', repeat: -1 }, 0);
    drive.to('#bus .body', { y: -1.6, duration: 0.23, ease: 'sine.inOut', repeat: -1, yoyo: true }, 0);
    if (document.querySelector('#bus .bus__garland')) drive.to('#bus .bus__garland', { rotation: 4, transformOrigin: '50% 0%', duration: 0.6, ease: 'sine.inOut', repeat: -1, yoyo: true }, 0);
    drive.to('#bus .luggage', { y: -1.2, duration: 0.31, ease: 'sine.inOut', repeat: -1, yoyo: true }, 0.08);
    drive.to('#bus .puff', { x: -46, y: -10, scale: 2.4, opacity: 0, duration: 1.1, ease: 'power1.out', repeat: -1, stagger: { each: 0.37, repeat: -1 } }, 0);
    drive.timeScale(Math.max(0.0001, motion.speed));
    drive.play();
    if (reduced) drive.pause();
  }

  // clouds drift on their own even when the bus is stopped
  function cloudDrift() {}                          // the painted sky (sky.js) drifts itself


  /* ---------- birds crossing the sky (not after dark, not in bad weather). Transforms and opacity only. ---------- */
  const flockEl = scene.querySelector('.flock');
  const KITE = '<svg viewBox="0 0 100 40" aria-hidden="true"><g class="kite__wings"><path d="M50 21C42 13 30 8 14 10L3 8L11 13.5C25 14.5 37 18 48 24Z"/><path d="M52 21C60 13 72 9 86 11L97 9L89 14.5C75 15.5 63 18 54 24Z"/></g><ellipse cx="50" cy="22.5" rx="9" ry="3.2"/><circle cx="40.6" cy="21.6" r="2.7"/><path d="M38.2 21.2L35.6 22.2L38.2 23Z"/><path d="M57 21.4L67 19.2L65 22.6L67 26L57 23.8Z"/></svg>';
  const skyOK = () => !/night|dusk/.test(root.dataset.time) && !/rain|storm|snow|fog|drizzle/.test(root.dataset.weather || '');

  // birds simply cross the sky, one way or the other: a steady glide, a gentle rise and fall,
  // a few wingbeats now and then. One to three of them, loosely together.
  function kite() {
    if (!flockEl || reduced) return;
    if (document.hidden || !skyOK()) { setTimeout(kite, 20000); return; }
    const W = innerWidth, H = innerHeight;
    const toLeft = Math.random() < 0.6;
    const n = 1 + Math.floor(Math.random() * 3);
    const y0 = H * (0.1 + Math.random() * 0.22);
    const dur = 24 + Math.random() * 12;                         // seconds to cross
    for (let i = 0; i < n; i++) {
      const el = document.createElement('div');
      el.className = 'kite';
      el.innerHTML = KITE;
      flockEl.append(el);
      const size = Math.max(30, Math.min(52, W * 0.03)) * (0.8 + Math.random() * 0.35);
      el.style.width = size.toFixed(0) + 'px';
      const lag = i * (1.2 + Math.random() * 1.4);              // the others trail a little behind
      const y = y0 + (Math.random() - 0.5) * 50;
      const from = toLeft ? W + 80 : -80, to = toLeft ? -120 : W + 120;
      gsap.set(el, { x: from, y, scaleX: toLeft ? 1 : -1, autoAlpha: 1 });
      gsap.to(el, { x: to, duration: dur, delay: lag, ease: 'none', onComplete: () => el.remove() });
      gsap.to(el, { y: y - 10 - Math.random() * 14, duration: 3.5 + Math.random() * 2, delay: lag, ease: 'sine.inOut', yoyo: true, repeat: Math.ceil(dur / 4) });
      const wings = el.querySelector('.kite__wings');
      const flaps = () => {
        if (!el.isConnected) return;
        gsap.timeline()
          .to(wings, { scaleY: -0.45, duration: 0.15, ease: 'sine.inOut', yoyo: true, repeat: 3 + Math.floor(Math.random() * 3) * 2, transformOrigin: '50% 55%' })
          .to(wings, { scaleY: 1, duration: 0.25, ease: 'power2.out' });
        gsap.delayedCall(2.5 + Math.random() * 4, flaps);
      };
      gsap.delayedCall(lag + Math.random() * 1.5, flaps);
    }
    gsap.delayedCall(dur + 12 + Math.random() * 30, kite);
  }
  const flock = kite;

  /* ---------- the night sky: a dense star field, a faint Milky Way, a few twinkling stars,
     and rare shooting stars. Two canvases: the still stars are drawn once per size, the moving
     ones (twinkles and meteors) on a light second layer. ---------- */
  const skyEl = scene.querySelector('.sky');
  const still = document.createElement('canvas'), live = document.createElement('canvas');
  still.className = 'starfield'; live.className = 'starfield starfield--live';
  still.setAttribute('aria-hidden', 'true'); live.setAttribute('aria-hidden', 'true');
  skyEl.insertBefore(live, skyEl.firstChild); skyEl.insertBefore(still, skyEl.firstChild);
  const sg = still.getContext('2d'), lg = live.getContext('2d');
  let SW = 0, SH = 0, sdpr = 1, twinkles = [], meteors = [], starRaf = 0;
  const TINTS = ['255,255,255', '255,255,255', '255,255,255', '214,226,255', '190,210,255', '255,240,220'];

  function drawStars() {
    sdpr = Math.min(2, devicePixelRatio || 1);
    SW = innerWidth; SH = innerHeight;
    for (const c of [still, live]) { c.width = SW * sdpr; c.height = SH * sdpr; }
    sg.setTransform(sdpr, 0, 0, sdpr, 0, 0); lg.setTransform(sdpr, 0, 0, sdpr, 0, 0);
    sg.clearRect(0, 0, SW, SH);
    let s = 91;
    const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    // the Milky Way: a soft diagonal band, brighter towards its middle
    const band = (x) => SH * 0.62 - x * 0.42;                       // centre line, rising to the right
    sg.save();
    sg.translate(SW / 2, band(SW / 2));
    sg.rotate(Math.atan2(-0.42, 1));
    const glow = sg.createLinearGradient(0, -SH * 0.22, 0, SH * 0.22);
    glow.addColorStop(0, 'rgba(150,175,255,0)');
    glow.addColorStop(0.5, 'rgba(170,190,255,0.10)');
    glow.addColorStop(1, 'rgba(150,175,255,0)');
    sg.fillStyle = glow;
    sg.fillRect(-SW, -SH * 0.22, SW * 2, SH * 0.44);
    sg.restore();
    // star dust: many faint pinpricks, crowded into the band
    const n = Math.round((SW * SH) / 380);
    for (let i = 0; i < n; i++) {
      const x = rand() * SW;
      let y = rand() * SH;
      if (rand() < 0.45) y = band(x) + (rand() + rand() + rand() - 1.5) * SH * 0.16;
      if (y < 0 || y > SH * 0.8) continue;
      const fadeLow = Math.max(0, 1 - Math.max(0, y - SH * 0.45) / (SH * 0.35));   // fewer near the horizon haze
      const r = rand(), size = r < 0.9 ? 0.35 + rand() * 0.45 : r < 0.985 ? 0.8 + rand() * 0.6 : 1.3 + rand() * 0.8;
      const a = Math.min(1, (r < 0.9 ? 0.36 + rand() * 0.5 : 0.78 + rand() * 0.3) * fadeLow);   // a little brighter than before
      sg.fillStyle = `rgba(${TINTS[Math.floor(rand() * TINTS.length)]},${a.toFixed(2)})`;
      sg.beginPath(); sg.arc(x, y, size, 0, 6.283); sg.fill();
      if (size > 1.3) {                                              // the few bright ones get a soft halo
        const h = sg.createRadialGradient(x, y, 0, x, y, size * 5);
        h.addColorStop(0, `rgba(210,225,255,${(a * 0.35).toFixed(2)})`); h.addColorStop(1, 'rgba(210,225,255,0)');
        sg.fillStyle = h; sg.beginPath(); sg.arc(x, y, size * 5, 0, 6.283); sg.fill();
      }
    }
    // a handful that twinkle, some with a small cross-shaped sparkle
    twinkles = Array.from({ length: Math.round((SW * SH) / 16000) }, () => ({
      x: rand() * SW, y: rand() * SH * 0.62, r: 0.9 + rand() * 1.3, p: rand() * 6.28, f: 0.6 + rand() * 1.6, spark: rand() < 0.35,
    }));
  }

  function shootingStar() {
    const fromLeft = Math.random() < 0.5, ang = (16 + Math.random() * 24) * (Math.PI / 180);
    const speed = 900 + Math.random() * 700;                        // px per second
    meteors.push({
      x: SW * (0.1 + Math.random() * 0.8), y: SH * (0.04 + Math.random() * 0.3),
      vx: (fromLeft ? 1 : -1) * Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      len: 140 + Math.random() * 160, t: 0, life: 0.55 + Math.random() * 0.45,
    });
  }

  let lastT = 0;
  function liveFrame(now) {
    starRaf = requestAnimationFrame(liveFrame);
    const dt = Math.min(0.05, (now - (lastT || now)) / 1000); lastT = now;
    if (document.hidden) return;
    lg.clearRect(0, 0, SW, SH);
    const t = now / 1000;
    for (const s of twinkles) {
      const a = 0.5 + 0.5 * Math.abs(Math.sin(t * s.f + s.p));
      lg.fillStyle = `rgba(255,255,255,${a.toFixed(2)})`;
      lg.beginPath(); lg.arc(s.x, s.y, s.r, 0, 6.283); lg.fill();
      if (s.spark) {
        const L = s.r * 5 * a;
        lg.strokeStyle = `rgba(225,235,255,${(a * 0.55).toFixed(2)})`; lg.lineWidth = 0.7;
        lg.beginPath(); lg.moveTo(s.x - L, s.y); lg.lineTo(s.x + L, s.y); lg.moveTo(s.x, s.y - L); lg.lineTo(s.x, s.y + L); lg.stroke();
      }
    }
    for (let i = meteors.length - 1; i >= 0; i--) {
      const m = meteors[i];
      m.t += dt; m.x += m.vx * dt; m.y += m.vy * dt;
      const k = m.t / m.life;
      if (k >= 1) { meteors.splice(i, 1); continue; }
      const alpha = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;    // flare up, then burn out
      const sp = Math.hypot(m.vx, m.vy), ux = m.vx / sp, uy = m.vy / sp;
      const tl = m.len * Math.min(1, k * 3);
      const tx = m.x - ux * tl, ty = m.y - uy * tl;
      const g = lg.createLinearGradient(m.x, m.y, tx, ty);
      g.addColorStop(0, `rgba(255,255,255,${alpha.toFixed(2)})`);
      g.addColorStop(0.25, `rgba(200,220,255,${(alpha * 0.45).toFixed(2)})`);
      g.addColorStop(1, 'rgba(180,200,255,0)');
      lg.strokeStyle = g; lg.lineWidth = 1.6; lg.lineCap = 'round';
      lg.beginPath(); lg.moveTo(m.x, m.y); lg.lineTo(tx, ty); lg.stroke();
      const hg = lg.createRadialGradient(m.x, m.y, 0, m.x, m.y, 6);
      hg.addColorStop(0, `rgba(255,255,255,${alpha.toFixed(2)})`); hg.addColorStop(1, 'rgba(255,255,255,0)');
      lg.fillStyle = hg; lg.beginPath(); lg.arc(m.x, m.y, 6, 0, 6.283); lg.fill();
    }
  }

  const darkSky = () => /night|dusk/.test(root.dataset.time) && !/overcast|rain|storm|fog|snow/.test(root.dataset.weather || '');
  function syncStars() {
    const on = /night|dusk|early/.test(root.dataset.time);
    if (on && !starRaf && !reduced) { lastT = 0; starRaf = requestAnimationFrame(liveFrame); }
    if (!on && starRaf) { cancelAnimationFrame(starRaf); starRaf = 0; lg.clearRect(0, 0, SW, SH); }
  }
  drawStars();
  addEventListener('resize', () => { drawStars(); });
  setInterval(syncStars, 2000);
  syncStars();

  // rare and random: one every 30 seconds to 2 minutes, gone in well under a second
  const meteorTest = q.get('meteors');                 // ?meteors=1 makes them frequent, for checking only
  function meteor() {
    if (darkSky() && !reduced && !document.hidden) shootingStar();
    setTimeout(meteor, meteorTest ? 1500 + Math.random() * 2500 : 30000 + Math.random() * 90000);
  }
  NS.meteorNow = () => { syncStars(); shootingStar(); };

  /* ---------- the horn: tap the bus (or press H). Each tap plays the next sound listed under
     horns in lib/config.js, in turn. With none listed, the bus still bounces but makes no sound. ---------- */
  let audio = null, hornIndex = 0;
  const HORN_CLIPS = (C.horns || []).filter(Boolean);
  const clipBuffers = new Map();
  function loadClip(url) {
    if (!clipBuffers.has(url)) clipBuffers.set(url, fetch(url).then((r) => r.arrayBuffer()).then((b) => audio.decodeAudioData(b)).catch(() => null));
    return clipBuffers.get(url);
  }
  async function horn() {
    if (!reduced) {
      gsap.fromTo('#bus .bus__art', { y: 0 }, { y: -5, duration: 0.07, yoyo: true, repeat: 3, ease: 'power1.out' });
      gsap.fromTo('#bus .horn-waves path', { opacity: 0, scale: 0.6, transformOrigin: '0% 50%' },
        { opacity: 1, scale: 1.15, duration: 0.18, stagger: 0.06, yoyo: true, repeat: 3, ease: 'power1.out' });
    }
    if (!HORN_CLIPS.length) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const buf = await loadClip(HORN_CLIPS[hornIndex++ % HORN_CLIPS.length]);
      HORN_CLIPS.forEach(loadClip);                      // the rest load quietly for the next taps
      if (!buf) return;
      // start where the horn actually sounds (skip the silent lead-in), and fade out a long clip
      if (buf.lead == null) {
        const d = buf.getChannelData(0); let i = 0;
        while (i < d.length && Math.abs(d[i]) < 0.02) i++;
        buf.lead = Math.max(0, i / buf.sampleRate - 0.01);
      }
      const src = audio.createBufferSource(), vol = audio.createGain(), now = audio.currentTime, len = 2.6;
      vol.gain.setValueAtTime(0.8, now);
      if (buf.duration - buf.lead > len) { vol.gain.setValueAtTime(0.8, now + len - 0.5); vol.gain.linearRampToValueAtTime(0, now + len); }
      src.buffer = buf; src.connect(vol); vol.connect(audio.destination);
      src.start(now, buf.lead, Math.min(len, buf.duration - buf.lead));
    } catch {}
  }
  const busEl = document.getElementById('bus');
  if (busEl) busEl.addEventListener('click', horn);
  addEventListener('keydown', (e) => { if ((e.key === 'h' || e.key === 'H') && !e.target.closest('input, textarea')) horn(); });
  NS.horn = horn;

  function setSpeed(target, seconds, fromTest) {
    if (reduced || !drive) return;
    if (testKmh != null && !fromTest) return;          // a test speed from the panel holds until released
    gsap.to(motion, {
      speed: target, duration: seconds, ease: target > motion.speed ? 'power1.in' : 'power2.out', overwrite: true,
      onUpdate: () => drive.timeScale(Math.max(0.0001, motion.speed)),
    });
    root.classList.toggle('is-driving', target > 0.5);
  }

  /* ---------- public ---------- */
  /* speed, in km/h for people: full cruise (1.0) is KMH_CRUISE. REFERENCE: the panel's meter sets a test speed. */
  const KMH_CRUISE = 20;
  let testKmh = null;
  NS.kmh = () => motion.speed * KMH_CRUISE;
  NS.testSpeed = (kmh) => {
    testKmh = kmh;
    if (kmh == null) { root.classList.contains('is-playing') ? setSpeed(0.6, 1.2, true) : setSpeed(0.6, 1.2, true); return; }
    setSpeed(kmh / KMH_CRUISE, 0.9, true);
  };
  NS.drive = () => setSpeed(0.6, 2.6);           // 12 km/h while music plays
  NS.stop = () => setSpeed(0.6, 2.2);            // and 12 km/h when paused too (the default the user chose)
  NS.passengers = (n) => {
    const seats = document.querySelectorAll('#bus .rider:not(.rider--crew)');   // the driver and conductor are always aboard
    const filled = Math.max(2, Math.min(seats.length, Math.round(seats.length * Math.min(1, n / 700))));
    seats.forEach((s, i) => s.classList.toggle('is-on', ((i * 7) % seats.length) < filled));
  };
  NS.speed = () => motion.speed;
  NS.rebuild = () => { build(); cloudDrift(); };
  NS.name = (text) => { const t = document.getElementById('bus-name'); if (t) t.textContent = text; };

  function start() {
    // wait a moment for renders.json and this hour's strips, but never longer: a slow file must not hold
    // up the scene. If they arrive later, the scene is rebuilt with them.
    Promise.race([renders, new Promise((r) => setTimeout(r, 2500))]).then(() => {
      const late = !rendersIn;
      begin();
      renders.then(() => { if (late && Object.keys(R.layers).length) build(); useBusRender(); });
    });
  }
  function begin() {
    build();
    cloudDrift();
    // the bus body (x 60 to 970 of the 1000-wide drawing) sits dead centre: held as a percentage of its
    // own width, never in pixels, so it stays centred when the window or the bus changes size
    gsap.set('#bus', { x: 0, xPercent: -51.5 });
    if (!reduced) {
      // the opening: the world fades up and the bus rolls in from the left
      gsap.fromTo('#bus', { xPercent: -170 }, { xPercent: -51.5, duration: 2.2, ease: 'power3.out', delay: 0.15 });
      gsap.from('.scene .layer:not(.l-sky)', { opacity: 0, y: 14, duration: 1.2, ease: 'power2.out', stagger: 0.08, clearProps: 'opacity,transform' });
      setTimeout(flock, 3500);
      setTimeout(meteor, meteorTest ? 1500 : 30000 + Math.random() * 90000);
    }
  }
  let resizeT = 0;
  addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { build(); cloudDrift(); }, 200); });
  document.addEventListener('visibilitychange', () => { if (!drive) return; document.hidden ? drive.pause() : (!reduced && drive.play()); });
  if (document.readyState === 'complete') start(); else addEventListener('load', start);
}
