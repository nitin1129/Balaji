import { gsap } from 'gsap';
/* Bus Radio: the weather where the visitor is.
   Each visitor's browser asks for the weather at its own rough location (from the IP lookup in app.js),
   so someone in Chennai sees Chennai's rain while someone in Delhi sees Delhi's fog.

   Calls are kept low:
   - the answer is kept for 30 minutes and reused;
   - the location is rounded to about 10 km, so everyone in the same area asks the identical question,
     and a saved answer from anywhere within about 10 km is reused.
   Open-Meteo is the main source (free for non-commercial use, about 10,000 calls a day). If it fails or
   hits its limit, wttr.in is the backup. If both fail, the sky simply stays clear.
   When the Node backend exists, it should fetch once per area and share the answer with every visitor.

   States: clear, cloudy, overcast, fog, drizzle, rain, storm, snow. Preview one with ?weather=rain */
export function initWeather() {
  const W = (window.BusWeather = { state: null, temp: null, source: '' });
  const root = document.documentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const KEEP = 30 * 60 * 1000;
  const KEY = 'bus:wx';
  const q = new URLSearchParams(location.search);

  const grid = (v) => Math.round(v * 10) / 10;                      // about 10 km
  const km = (a, b, c, d) => Math.hypot((a - c) * 111, (b - d) * 111 * Math.cos((a * Math.PI) / 180));
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const save = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };

  // Open-Meteo uses the WMO weather codes
  function fromWMO(c) {
    if (c <= 1) return 'clear';
    if (c === 2) return 'cloudy';
    if (c === 3) return 'overcast';
    if (c === 45 || c === 48) return 'fog';
    if (c >= 51 && c <= 57) return 'drizzle';
    if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return 'rain';
    if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snow';
    if (c >= 95) return 'storm';
    return 'clear';
  }
  // wttr.in uses WorldWeatherOnline codes
  function fromWWO(c) {
    if (c === 113) return 'clear';
    if (c === 116) return 'cloudy';
    if (c === 119 || c === 122) return 'overcast';
    if ([143, 248, 260].includes(c)) return 'fog';
    if ([176, 263, 266, 281, 284, 293, 296, 353].includes(c)) return 'drizzle';
    if ([299, 302, 305, 308, 311, 314, 356, 359].includes(c)) return 'rain';
    if ([200, 386, 389, 392, 395].includes(c)) return 'storm';
    if ([179, 182, 185, 227, 230, 317, 320, 323, 326, 329, 332, 335, 338, 350, 362, 365, 368, 371, 374, 377].includes(c)) return 'snow';
    return 'clear';
  }

  async function fetchWeather(lat, lon) {
    const sources = [
      ['Open-Meteo', `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code&timezone=auto`,
        (d) => d.current && { state: fromWMO(d.current.weather_code), temp: d.current.temperature_2m }],
      ['wttr.in', `https://wttr.in/${lat},${lon}?format=j1`,
        (d) => d.current_condition && { state: fromWWO(+d.current_condition[0].weatherCode), temp: +d.current_condition[0].temp_C }],
    ];
    for (const [name, url, read] of sources) {
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (!r.ok) continue;                                         // 429 (limit reached) and errors fall through to the backup
        const v = read(await r.json());
        if (v && v.state) return { ...v, source: name };
      } catch {}
    }
    return null;
  }

  W.start = async (lat, lon) => {
    if (q.get('weather')) return;                                    // a preview is showing
    const glat = grid(lat), glon = grid(lon);
    const kept = load();
    if (kept && Date.now() - kept.t < KEEP && km(kept.lat, kept.lon, glat, glon) < 12) return apply(kept.state, kept.temp, kept.source + ', saved');
    const v = await fetchWeather(glat, glon);
    if (!v) return apply('clear', null, 'no source answered');
    save({ ...v, lat: glat, lon: glon, t: Date.now() });
    apply(v.state, v.temp, v.source);
  };
  W.refreshEvery = setInterval(() => {
    const kept = load();
    if (kept && !q.get('weather') && Date.now() - kept.t >= KEEP) W.start(kept.lat, kept.lon);
  }, 10 * 60 * 1000);

  /* ---------- what each state looks like ---------- */
  const ICON = {
    clear: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M5.3 18.7L7 17M17 7l1.7-1.7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    cloudy: '<circle cx="8" cy="9" r="3.6"/><path d="M7 19a4 4 0 0 1 .6-8 5 5 0 0 1 9.6 1.4A3.4 3.4 0 0 1 17 19z" opacity=".9"/>',
    overcast: '<path d="M6 19a4.2 4.2 0 0 1 .7-8.3 5.4 5.4 0 0 1 10.4 1.5A3.6 3.6 0 0 1 17 19z"/>',
    fog: '<path d="M4 8h16M2.5 12h19M4 16h16M6 20h12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    drizzle: '<path d="M6 14a4 4 0 0 1 .7-7.9 5.2 5.2 0 0 1 10 1.4A3.4 3.4 0 0 1 17 14z"/><path d="M9 17l-.8 2M13 17l-.8 2M17 17l-.8 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    rain: '<path d="M6 13a4 4 0 0 1 .7-7.9 5.2 5.2 0 0 1 10 1.4A3.4 3.4 0 0 1 17 13z"/><path d="M8 16l-1.4 4M12 16l-1.4 4M16 16l-1.4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    storm: '<path d="M6 12a4 4 0 0 1 .7-7.9 5.2 5.2 0 0 1 10 1.4A3.4 3.4 0 0 1 17 12z"/><path d="M12.5 13l-3 5h3l-1.5 4.5 4.5-6.5h-3l1.5-3z"/>',
    snow: '<path d="M6 12a4 4 0 0 1 .7-7.9 5.2 5.2 0 0 1 10 1.4A3.4 3.4 0 0 1 17 12z"/><g fill="currentColor"><circle cx="8" cy="17" r="1.3"/><circle cx="12" cy="19.5" r="1.3"/><circle cx="16" cy="17" r="1.3"/></g>',
  };

  function apply(state, temp, source) {
    W.state = state; W.temp = temp; W.source = source || '';
    root.dataset.weather = state;
    const chip = document.getElementById('wx');
    if (chip) {
      chip.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${ICON[state] || ICON.clear}</svg>${temp != null ? `<b>${Math.round(temp)}°</b>` : ''}<span class="sr">${state}</span>`;
      chip.hidden = false;
    }
    setFall(state);
    setStorm(state === 'storm');
    setGlass(state === 'drizzle');
    setRainbow(state === 'drizzle');
    if (window.BusScene && BusScene.refresh) BusScene.refresh();
    if (panel) panel.querySelectorAll('[data-w]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.w === (forced || 'auto'))));
  }

  /* ---------- rain and snow on one canvas in front of the scene ---------- */
  const scene = document.getElementById('scene');
  let cv = null, ctx = null, drops = [], splashes = [], kind = '', raf = 0, w = 0, h = 0, dpr = 1, roadTop = 0;
  let spread = 600;                   // how far right of the screen new drops start, so slanted rain still covers the right edge
  function size() {
    dpr = Math.min(1.5, devicePixelRatio || 1);
    w = innerWidth; h = innerHeight;
    cv.width = w * dpr; cv.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const road = document.querySelector('.l-road');
    roadTop = road ? road.getBoundingClientRect().top + 14 : h * 0.75;
    const n = Math.round((w * h) / { drizzle: 4200, rain: 3000, storm: 2100, snow: 4200 }[kind]);
    spread = 0.8 * h + 80;
    drops = Array.from({ length: Math.round(n * (1 + spread / w)) }, () => newDrop(true));
  }
  function newDrop(anywhere) {
    const snow = kind === 'snow';
    return {
      x: Math.random() * (w + spread), y: anywhere ? Math.random() * h : -20 - Math.random() * 60,
      v: snow ? 0.6 + Math.random() * 0.9 : (kind === 'drizzle' ? 9 : 15) + Math.random() * 8,
      l: snow ? 1.2 + Math.random() * 2.2 : (kind === 'drizzle' ? 7 : 12) + Math.random() * 12,
      a: 0.25 + Math.random() * 0.4, p: Math.random() * 6.28,
      floor: Math.random() < 0.55 ? roadTop + Math.random() * (h - roadTop) : h + 10,   // some land on the road
    };
  }
  function frame() {
    raf = requestAnimationFrame(frame);
    if (document.hidden) return;
    ctx.clearRect(0, 0, w, h);
    const speed = window.BusScene && BusScene.speed ? BusScene.speed() : 0.2;
    const night = /night|dusk/.test(root.dataset.time);
    if (kind === 'snow') {
      ctx.fillStyle = night ? 'rgba(220,226,240,0.75)' : 'rgba(255,255,255,0.9)';
      for (const d of drops) {
        d.p += 0.02; d.y += d.v; d.x += Math.sin(d.p) * 0.5 - speed * 1.4;
        if (d.y > h || d.x < -10) Object.assign(d, newDrop(false));
        ctx.beginPath(); ctx.arc(d.x, d.y, d.l, 0, 6.283); ctx.fill();
      }
      return;
    }
    // rain leans back as the bus speeds up; a storm leans much harder (slant grows with speed squared)
    const storm = kind === 'storm', fall = storm ? 1.42 : 1;
    const lean = (0.16 + speed * 0.3) * (storm ? 1.9 : 1);
    spread = lean * h + 80;
    ctx.lineWidth = kind === 'drizzle' ? 1 : 1.3;
    ctx.lineCap = 'round';
    for (const d of drops) {
      d.y += d.v * fall; d.x -= d.v * fall * lean;
      if (d.y > d.floor) {                                       // hit the road: a small splash
        if (splashes.length < 160 && d.floor < h) splashes.push({ x: d.x, y: d.floor, t: 0 });
        Object.assign(d, newDrop(false));
      } else if (d.x < -40) Object.assign(d, newDrop(false));
      ctx.strokeStyle = night ? `rgba(190,200,225,${d.a * 0.6})` : `rgba(215,225,240,${d.a})`;
      ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + d.l * lean, d.y - d.l); ctx.stroke();
    }
    ctx.lineWidth = 1;
    for (let i = splashes.length - 1; i >= 0; i--) {
      const sp = splashes[i];
      sp.t += 1 / 60;
      if (sp.t > 0.28) { splashes.splice(i, 1); continue; }
      const k = sp.t / 0.28;
      ctx.strokeStyle = `rgba(220,228,240,${(0.5 * (1 - k)).toFixed(2)})`;
      ctx.beginPath(); ctx.ellipse(sp.x, sp.y, 2 + k * 7, 0.8 + k * 1.8, 0, 0, 6.283); ctx.stroke();
    }
  }
  function setFall(state) {
    const k = { drizzle: 'drizzle', rain: 'rain', storm: 'storm', snow: 'snow' }[state] || '';
    if (k === kind) return;
    kind = k;
    cancelAnimationFrame(raf);
    if (!kind || reduced) { if (cv) ctx.clearRect(0, 0, w, h); return; }
    if (!cv) {
      cv = document.createElement('canvas');
      cv.className = 'weather-fall';
      cv.setAttribute('aria-hidden', 'true');
      scene.append(cv);
      ctx = cv.getContext('2d');
      addEventListener('resize', () => kind && size());
    }
    size();
    frame();
  }

  /* ---------- lightning and thunder ----------
     One strike is a leader and two or three return strokes, each decaying fast; the clouds light up from
     wherever it struck. Only now and then (about one strike in three) is the bolt itself seen, a jagged
     branching line from the cloud base towards the hills. The storm is silent, by choice. */
  let stormT = 0, boltCv = null, bctx = null, audio = null;
  const unlock = () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume(); } catch {} };
  addEventListener('pointerdown', unlock, { once: true });
  addEventListener('keydown', unlock, { once: true });

  function thunder(near) {
    if (!audio || audio.state !== 'running') return;
    const t0 = audio.currentTime, len = 2.6 + (1 - near) * 2.2;
    const buf = audio.createBuffer(1, Math.ceil(audio.sampleRate * len), audio.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { last = last * 0.96 + (Math.random() * 2 - 1) * 0.04; d[i] = last * 6; }   // brown-ish noise
    const src = audio.createBufferSource(); src.buffer = buf;
    const lp = audio.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(near > 0.6 ? 1400 : 600, t0);
    lp.frequency.exponentialRampToValueAtTime(140, t0 + len);
    const gn = audio.createGain();
    const peak = 0.12 + near * 0.38;
    gn.gain.setValueAtTime(0, t0);
    gn.gain.linearRampToValueAtTime(peak, t0 + (near > 0.6 ? 0.03 : 0.25));       // a near strike cracks; a far one swells
    gn.gain.setValueAtTime(peak * 0.7, t0 + 0.5);
    gn.gain.linearRampToValueAtTime(peak * 0.9, t0 + 0.9);                          // the rolling second wave
    gn.gain.exponentialRampToValueAtTime(0.001, t0 + len);
    src.connect(lp); lp.connect(gn); gn.connect(audio.destination);
    src.start(t0); src.stop(t0 + len);
  }

  function boltPath(x, y0, y1) {
    // a jagged main channel with a few forks
    const main = [[x, y0]];
    let cx = x, cy = y0;
    while (cy < y1) { cy += 14 + Math.random() * 26; cx += (Math.random() - 0.5) * 46; main.push([cx, Math.min(cy, y1)]); }
    const forks = [];
    for (let i = 2; i < main.length - 2; i++) {
      if (Math.random() < 0.28) {
        const f = [main[i]];
        let fx = main[i][0], fy = main[i][1], dir = Math.random() < 0.5 ? -1 : 1;
        for (let j = 0; j < 3 + Math.floor(Math.random() * 4); j++) { fy += 10 + Math.random() * 20; fx += dir * (8 + Math.random() * 22); f.push([fx, fy]); }
        forks.push(f);
      }
    }
    return { main, forks };
  }
  function drawBolt(b, a) {
    bctx.clearRect(0, 0, boltCv.width, boltCv.height);
    if (a <= 0.01) return;
    const line = (pts, w) => { bctx.beginPath(); bctx.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) bctx.lineTo(p[0], p[1]); bctx.lineWidth = w; bctx.stroke(); };
    bctx.lineJoin = 'round'; bctx.lineCap = 'round';
    bctx.shadowColor = `rgba(170,190,255,${a})`; bctx.shadowBlur = 22;
    bctx.strokeStyle = `rgba(200,215,255,${a * 0.55})`;
    line(b.main, 5); b.forks.forEach((f) => line(f, 2.4));
    bctx.shadowBlur = 6;
    bctx.strokeStyle = `rgba(255,255,255,${a})`;
    line(b.main, 1.8); b.forks.forEach((f) => line(f, 0.9));
  }

  function setStorm(on) {
    clearTimeout(stormT);
    if (!on || reduced) { if (bctx) bctx.clearRect(0, 0, boltCv.width, boltCv.height); return; }
    const flash = scene.querySelector('.flash'), sky = scene.querySelector('.l-sky');
    if (!boltCv) {
      boltCv = document.createElement('canvas');
      boltCv.className = 'bolt';
      boltCv.setAttribute('aria-hidden', 'true');
      (sky ? sky.after(boltCv) : scene.prepend(boltCv));
      bctx = boltCv.getContext('2d');
    }
    const strike = () => {
      if (!document.hidden && flash) {
        const W = (boltCv.width = innerWidth), H = (boltCv.height = sky ? sky.clientHeight : innerHeight * 0.6);
        const near = Math.random(), s0 = 0.42 + near * 0.58;
        const pulses = [{ t: 0, a: s0 }];
        let tt = 0;
        for (let i = 0, n = 1 + Math.floor(Math.random() * 2.6); i < n; i++) { tt += 0.05 + Math.random() * 0.14; pulses.push({ t: tt, a: s0 * (0.3 + Math.random() * 0.65) }); }
        const x = W * (0.08 + Math.random() * 0.84);
        flash.style.setProperty('--fx', ((x / W) * 100).toFixed(0) + '%');
        const seen = Math.random() < 0.35;                         // the bolt itself only sometimes
        const bolt = seen ? boltPath(x, H * (0.05 + Math.random() * 0.15), H * (0.82 + near * 0.15)) : null;
        const t0 = performance.now();
        const step = (now) => {
          const age = (now - t0) / 1000;
          let v = 0;
          for (const p of pulses) if (age >= p.t) v += p.a * Math.exp(-(age - p.t) / 0.085);
          flash.style.opacity = Math.min(0.18, v * 0.18).toFixed(3);
          if (sky) sky.style.filter = v > 0.01 ? `brightness(${(1 + v * 0.9).toFixed(2)})` : '';
          if (bolt) drawBolt(bolt, Math.min(1, v * 1.4));
          if (age < tt + 0.6) requestAnimationFrame(step);
          else { flash.style.opacity = 0; if (sky) sky.style.filter = ''; if (bolt) drawBolt(bolt, 0); }
        };
        requestAnimationFrame(step);
        // no thunder sound: the user asked for a silent storm (thunder() is kept above if it is ever wanted)
      }
      stormT = setTimeout(strike, 6000 + Math.random() * 14000);
    };
    stormT = setTimeout(strike, 1500 + Math.random() * 3000);
  }
  W.strike = () => { setStorm(false); setStorm(true); };

  /* ---------- drizzle, by day: now and then a faint rainbow, only part of its arc showing ---------- */
  let rbT = 0;
  function setRainbow(on) {
    clearTimeout(rbT);
    root.style.setProperty('--rainbow', 0);
    if (!on) return;
    const cycle = () => {
      const day = !/night|dusk/.test(root.dataset.time) && getComputedStyle(root).getPropertyValue('--sun-on').trim() !== '0';
      if (day && Math.random() < 0.5) {
        const a = Math.round(Math.random() * 45);                  // which part of the arc shows
        root.style.setProperty('--rb-a', a + '%');
        root.style.setProperty('--rb-b', a + 40 + '%');
        root.style.setProperty('--rainbow', (0.18 + Math.random() * 0.12).toFixed(2));
        rbT = setTimeout(() => { root.style.setProperty('--rainbow', 0); rbT = setTimeout(cycle, 60000 + Math.random() * 120000); }, 40000 + Math.random() * 50000);
      } else rbT = setTimeout(cycle, 60000 + Math.random() * 120000);
    };
    rbT = setTimeout(cycle, q.get('weather') === 'drizzle' ? 1500 : 8000 + Math.random() * 30000);
  }

  /* ---------- drizzle: raindrops beading on the glass, now and then one runs down ---------- */
  let glass = null, gctx = null, beads = [], graf = 0;
  function setGlass(on) {
    cancelAnimationFrame(graf);
    if (!on || reduced) { if (gctx) gctx.clearRect(0, 0, glass.width, glass.height); beads = []; return; }
    if (!glass) {
      glass = document.createElement('canvas');
      glass.className = 'glass-drops';
      glass.setAttribute('aria-hidden', 'true');
      scene.append(glass);
      gctx = glass.getContext('2d');
    }
    const dpr = Math.min(2, devicePixelRatio || 1);
    glass.width = innerWidth * dpr; glass.height = innerHeight * dpr;
    gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bead = (y) => ({ x: Math.random() * innerWidth, y: y ?? Math.random() * innerHeight, r: 1.2 + Math.pow(Math.random(), 2.2) * 5, v: 0, run: false });
    beads = Array.from({ length: Math.round((innerWidth * innerHeight) / 14000) }, () => bead());
    const frame = () => {
      graf = requestAnimationFrame(frame);
      if (document.hidden) return;
      gctx.clearRect(0, 0, innerWidth, innerHeight);
      if (Math.random() < 0.08) beads.push(bead());                  // new drops land
      for (let i = beads.length - 1; i >= 0; i--) {
        const b = beads[i];
        if (!b.run && b.r > 3.6 && Math.random() < 0.0015) b.run = true;   // a heavy drop gives way and runs
        if (b.run) {
          b.v = Math.min(3, b.v + 0.05); b.y += b.v; b.x += (Math.random() - 0.5) * 0.4;
          gctx.strokeStyle = 'rgba(220,230,245,0.18)'; gctx.lineWidth = b.r * 0.7;
          gctx.beginPath(); gctx.moveTo(b.x, b.y - b.r * 6); gctx.lineTo(b.x, b.y); gctx.stroke();
          if (b.y > innerHeight + 10) { beads.splice(i, 1); continue; }
        }
        // the drop: darker rim below, bright speck above, a little light caught inside
        const g = gctx.createRadialGradient(b.x, b.y + b.r * 0.2, 0, b.x, b.y, b.r);
        g.addColorStop(0, 'rgba(235,242,255,0.10)'); g.addColorStop(0.7, 'rgba(210,222,240,0.18)'); g.addColorStop(1, 'rgba(40,55,80,0.35)');
        gctx.fillStyle = g; gctx.beginPath(); gctx.arc(b.x, b.y, b.r, 0, 6.283); gctx.fill();
        gctx.fillStyle = 'rgba(255,255,255,0.7)';
        gctx.beginPath(); gctx.arc(b.x - b.r * 0.3, b.y - b.r * 0.35, Math.max(0.5, b.r * 0.22), 0, 6.283); gctx.fill();
      }
      if (beads.length > 220) beads.splice(0, beads.length - 220);
    };
    frame();
  }

  /* ---------- REFERENCE ONLY: a panel to flip through every weather and time of day.
     Delete this block, the .refpanel styles in site.css, and the #refline line, once the looks are settled. ---------- */
  let forced = q.get('weather') || null;
  let panel = null;
  function buildPanel() {
    panel = document.createElement('div');
    panel.className = 'refpanel';
    panel.setAttribute('aria-label', 'Preview weather and time of day (for reference)');
    const weathers = ['auto', 'clear', 'cloudy', 'overcast', 'fog', 'drizzle', 'rain', 'storm', 'snow'];
    const times = ['auto', 'early', 'morning', 'day', 'evening', 'dusk', 'night'];
    panel.innerHTML = `<button class="refpanel__toggle" type="button" aria-expanded="true">Preview</button>
      <div class="refpanel__body">
        <p>Weather</p><div>${weathers.map((x) => `<button type="button" data-w="${x}">${x}</button>`).join('')}</div>
        <p>Time of day</p><div>${times.map((x) => `<button type="button" data-ph="${x}">${x}</button>`).join('')}</div>
        <p>Speed</p>
        <div class="meter">
          <svg viewBox="0 0 120 70" aria-hidden="true">
            <path class="meter__arc" d="M12 62A48 48 0 0 1 108 62"/>
            ${Array.from({ length: 7 }, (_, i) => { const a = Math.PI * (1 - i / 6), x1 = 60 + Math.cos(a) * 48, y1 = 62 - Math.sin(a) * 48, x2 = 60 + Math.cos(a) * 41, y2 = 62 - Math.sin(a) * 41, tx = 60 + Math.cos(a) * 32, ty = 62 - Math.sin(a) * 32 + 3; return `<path class="meter__tick" d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}"/><text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}">${i * 5}</text>`; }).join('')}
            <path class="meter__needle" d="M60 62L60 20"/><circle class="meter__hub" cx="60" cy="62" r="4"/>
          </svg>
          <output class="meter__read">0 km/h</output>
        </div>
        <input class="meter__slide" type="range" min="0" max="30" step="1" value="12" aria-label="Test speed in km/h">
        <div><button type="button" data-speed="set">use this speed</button><button type="button" data-speed="auto">auto</button></div>
        <p>Try</p><div><button type="button" data-do="meteor">shooting star</button><button type="button" data-do="horn">horn</button><button type="button" data-do="strike">lightning</button></div>
      </div>`;
    document.body.append(panel);
    panel.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.classList.contains('refpanel__toggle')) {
        const open = b.getAttribute('aria-expanded') !== 'true';
        b.setAttribute('aria-expanded', String(open));
        panel.classList.toggle('is-closed', !open);
        return;
      }
      if (b.dataset.w) {
        forced = b.dataset.w === 'auto' ? null : b.dataset.w;
        if (forced) apply(forced, W.temp ?? 27, 'preview');
        else { const k = load(); k ? apply(k.state, k.temp, k.source + ', saved') : apply('clear', null, 'not looked up yet'); }
      }
      if (b.dataset.ph) {
        BusScene.preview(b.dataset.ph === 'auto' ? null : b.dataset.ph);
        panel.querySelectorAll('[data-ph]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      }
      if (b.dataset.speed === 'set') BusScene.testSpeed(+panel.querySelector('.meter__slide').value);
      if (b.dataset.speed === 'auto') BusScene.testSpeed(null);
      if (b.dataset.do === 'meteor') BusScene.meteorNow();
      if (b.dataset.do === 'horn') BusScene.horn();
      if (b.dataset.do === 'strike') { if (root.dataset.weather !== 'storm') apply('storm', W.temp ?? 27, 'preview'); W.strike(); }
    });
    // the meter follows the bus's real speed; dragging the slider sets a test speed
    const needle = panel.querySelector('.meter__needle'), read = panel.querySelector('.meter__read'), slide = panel.querySelector('.meter__slide');
    slide.addEventListener('input', () => BusScene.testSpeed(+slide.value));
    gsap.ticker.add(() => {
      if (!window.BusScene || !BusScene.kmh || panel.classList.contains('is-closed')) return;
      const k = BusScene.kmh();
      needle.setAttribute('transform', `rotate(${(Math.min(30, k) / 30 * 180 - 90).toFixed(1)} 60 62)`);
      read.textContent = `${k.toFixed(1)} km/h`;
    });
    const t = q.get('time') || 'auto';
    panel.querySelectorAll('[data-ph]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.ph === t)));
  }
  buildPanel();
  if (innerWidth < 760) panel.querySelector('.refpanel__toggle').click();   // start folded away on phones

  if (forced) apply(forced, 27, 'preview');
}
