import { gsap } from 'gsap';
/* Bus Radio: the painted sky.
   Clouds are painted on a canvas and lit like real surfaces: a cloud's outline is a cluster of round lobes
   in three generations, its height is those lobes as domes plus its blurred outline, and every pixel is
   lit from the sun's side and from above by the slope of that height, then cel-shaded into three flat
   bands (white, light lavender, deeper lavender), the stylized look of the user's reference.
   Colours come from the time of day (white at noon, gold at sunset, pink at dawn, silver by moonlight)
   and are pulled towards grey or slate by the weather.

   Each weather has its own sky (after the user's reference pictures):
     clear     a few small clouds low over the hills
     cloudy    tall bright cumulus towers, a row of small clouds along the horizon, deep blue between
     rain      a sunshower: grey-white cumulus with blue between, sunbeams and a rainbow (CSS)
     overcast  rows of lumpy grey cloud covering the sky, darker overhead, lighter at the horizon
     drizzle   a low blue-grey ceiling with cloud hugging the hilltops
     storm     dark slate cloud masses
     fog       a pale washed-out sky with mist lying across the hills
     snow      a pale, even white-grey
   The painting tiles seamlessly, drifts slowly, and cross-fades when the time or weather changes. */
export function initSky() {
  const root = document.documentElement;
  const layer = document.querySelector('.l-sky');
  if (!layer) return;
  const track = layer.querySelector('.track');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* cloud light per time of day, as OKLCH: lit faces, body, shadow */
  const LIGHT = {
    day:     { lit: [0.99, 0.006, 260],  mid: [0.89, 0.038, 278], shade: [0.75, 0.065, 280], grey: [0.7, 0.012, 248] },
    morning: { lit: [0.99, 0.02, 85],    mid: [0.9, 0.035, 280],  shade: [0.76, 0.06, 282],  grey: [0.72, 0.012, 245] },
    early:   { lit: [0.92, 0.08, 50],    mid: [0.78, 0.07, 345],  shade: [0.56, 0.07, 305],  grey: [0.6, 0.03, 320] },
    evening: { lit: [0.93, 0.12, 72],    mid: [0.8, 0.1, 40],     shade: [0.55, 0.09, 330],  grey: [0.6, 0.04, 40] },
    dusk:    { lit: [0.72, 0.12, 35],    mid: [0.5, 0.09, 330],   shade: [0.32, 0.07, 292],  grey: [0.36, 0.03, 290] },
    night:   { lit: [0.6, 0.05, 250],    mid: [0.36, 0.06, 258],  shade: [0.2, 0.05, 264],   grey: [0.24, 0.03, 262] },
  };
  const SLATE = { lit: [0.58, 0.03, 225], mid: [0.38, 0.035, 228], shade: [0.2, 0.035, 235] };   // storm cloud
  const SLATE_NIGHT = { lit: [0.4, 0.035, 215], mid: [0.24, 0.035, 222], shade: [0.11, 0.03, 232] };
  const PULL = { clear: 0, cloudy: 0, rain: 0.42, overcast: 0.6, drizzle: 0.62, fog: 0.55, snow: 0.2, storm: 0.85 };

  // blend two OKLCH colours, turning the hue the short way round
  const mix = (a, b, t) => {
    let dh = b[2] - a[2];
    if (dh > 180) dh -= 360; else if (dh < -180) dh += 360;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (a[2] + dh * t + 360) % 360];
  };
  const css = (c, a = 1) => `oklch(${c[0].toFixed(3)} ${c[1].toFixed(3)} ${c[2].toFixed(1)} / ${a.toFixed(3)})`;

  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const between = (a, b) => a + rnd() * (b - a);

  function palette(phase, weather) {
    const L = LIGHT[phase] || LIGHT.day, k = PULL[weather] ?? 0;
    const dark = /night|dusk/.test(phase);
    if (weather === 'storm') {
      const S = dark ? SLATE_NIGHT : SLATE;
      return { lit: mix(L.lit, S.lit, k), mid: mix(L.mid, S.mid, k), shade: mix(L.shade, S.shade, k) };
    }
    const g = L.grey, gs = mix(L.grey, L.shade, 0.6);
    return { lit: mix(L.lit, g, k * 0.45), mid: mix(L.mid, g, k), shade: mix(L.shade, gs, k) };
  }

  /* ---------- colour: OKLCH to sRGB bytes, for per-pixel shading ---------- */
  function rgb(c) {
    const [L, C, H] = c, h = (H * Math.PI) / 180, a = C * Math.cos(h), b = C * Math.sin(h);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    return lin.map((v) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))));
  }

  /* ---------- one cloud, lit like a real surface ----------
     1. lay out round lobes in three generations (body, lobes on its upper edge, detail on theirs);
     2. the silhouette is their union; the "height" of the cloud is the lobes as domes plus the blurred
        silhouette, so it bulges in the middle and dips into soft crevices between lobes;
     3. every pixel is lit from the sun's side and from above using the slope of that height,
        darkening towards the flat base. Soft volume, no balls, no outlines.
     o.tower: taller, narrower top; o.flat: squashed (for the rows of an overcast deck). */
  const step = (e, v) => { const x = Math.min(1, Math.max(0, (v - e + 0.035) / 0.07)); return x * x * (3 - 2 * x); };
  function cloud(w, h, pal, sunLeft, dpr, o = {}) {
    const sy = o.flat ? 0.55 : 1, dir = sunLeft ? -1 : 1;
    const peak = between(0.35, 0.65);
    const dome = (u) => {
      const v = u < peak ? (u / peak) * 0.5 : 0.5 + ((u - peak) / (1 - peak)) * 0.5;
      return Math.pow(Math.sin(Math.PI * v), o.tower ? 1.5 : 0.75);
    };
    const lobes = [];
    const n0 = Math.max(3, Math.round(w / (h * (o.tower ? 0.42 : 0.62))));
    for (let i = 0; i < n0; i++) {
      const u = (i + 0.5) / n0 + between(-0.04, 0.04), e = dome(Math.min(1, Math.max(0, u)));
      const r = h * (o.tower ? 0.22 + e * 0.24 : 0.26 + e * 0.26) * between(0.85, 1.12);
      lobes.push({ x: u * w, y: -r * sy * 0.75 - e * h * (o.tower ? 0.55 : 0.36), r });
    }
    let prev = lobes.slice();
    for (let gen = 1; gen < (o.detail || 3); gen++) {
      const next = [];
      for (const p of prev) {
        const m = gen === 1 ? 3 + Math.floor(rnd() * 3) : 2 + Math.floor(rnd() * 2);
        for (let j = 0; j < m; j++) {
          const ang = -Math.PI * between(0.1, 0.9), rr = p.r * between(0.38, 0.58), d = p.r * between(0.6, 0.8);
          const l = { x: p.x + Math.cos(ang) * d, y: p.y + Math.sin(ang) * d * sy, r: rr };
          if (l.y < -rr * sy * 0.5) next.push(l);
        }
      }
      lobes.push(...next); prev = next;
    }
    for (let u = 0.12; u <= 0.88; u += between(0.05, 0.08)) lobes.push({ x: u * w, y: -h * 0.12, r: h * between(0.16, 0.22), fl: 0.5 });   // the flat base, tucked under the body

    // bounds, with room on every side
    const pad = 12 + h * 0.06;
    let minX = 1e9, maxX = -1e9, minY = 1e9;
    for (const l of lobes) { minX = Math.min(minX, l.x - l.r); maxX = Math.max(maxX, l.x + l.r); minY = Math.min(minY, l.y - l.r * (l.fl || sy)); }
    const ox = -minX + pad, oy = -minY + pad;                      // where the cloud's base-left point lands
    const cw = Math.ceil(maxX - minX + pad * 2), ch = Math.ceil(oy + pad);
    const make = () => { const k = document.createElement('canvas'); k.width = cw; k.height = ch; return k; };

    // silhouette
    const mk = make(), mg = mk.getContext('2d');
    mg.fillStyle = '#fff';
    for (const l of lobes) { mg.beginPath(); mg.ellipse(l.x + ox, l.y + oy, l.r, l.r * (l.fl || sy), 0, 0, 6.2832); mg.fill(); }
    // flat underside
    mg.globalCompositeOperation = 'destination-out';
    const cut = mg.createLinearGradient(0, oy - h * 0.06, 0, oy + 2);
    cut.addColorStop(0, 'rgba(0,0,0,0)'); cut.addColorStop(1, 'rgba(0,0,0,1)');
    mg.fillStyle = cut; mg.fillRect(0, oy - h * 0.06, cw, ch);
    // domes (largest wins where they overlap: crevices between lobes)
    const dk = make(), dg = dk.getContext('2d');
    dg.fillStyle = '#000'; dg.fillRect(0, 0, cw, ch);
    dg.globalCompositeOperation = 'lighten';
    const rMax = Math.max(...lobes.map((l) => l.r));
    for (const l of lobes) {
      const k = 0.55 + 0.45 * Math.sqrt(l.r / rMax), ly = l.fl || sy;
      dg.save(); dg.translate(l.x + ox, l.y + oy); dg.scale(1, ly);
      const gr = dg.createRadialGradient(0, 0, 0, 0, 0, l.r);
      for (const [t, v] of [[0, 1], [0.3, 0.95], [0.5, 0.86], [0.65, 0.75], [0.78, 0.6], [0.88, 0.42], [0.95, 0.22], [1, 0]]) { const c8 = Math.round(255 * v * k); gr.addColorStop(t, `rgb(${c8},${c8},${c8})`); }
      dg.fillStyle = gr; dg.beginPath(); dg.arc(0, 0, l.r, 0, 6.2832); dg.fill(); dg.restore();
    }
    // blurred silhouette: the overall volume
    const bk = make(), bg = bk.getContext('2d');
    bg.filter = `blur(${(h * 0.1).toFixed(1)}px)`; bg.drawImage(mk, 0, 0);
    const sk = make(), sg = sk.getContext('2d');
    sg.filter = `blur(${Math.max(5, h * 0.05).toFixed(1)}px)`; sg.drawImage(dk, 0, 0);   // smooth: no rings, no grain, clean band edges

    const A = mg.getImageData(0, 0, cw, ch).data, D = sg.getImageData(0, 0, cw, ch).data, B = bg.getImageData(0, 0, cw, ch).data;
    const N = cw * ch, Hm = new Float32Array(N);
    for (let i = 0; i < N; i++) Hm[i] = (D[i * 4] / 255) * 0.55 + (B[i * 4 + 3] / 255) * 0.45;
    const lit = rgb(pal.lit), mid = rgb(pal.mid), sh = rgb(pal.shade);
    let Lx = dir * 0.55, Ly = -0.8, Lz = 0.42; const ln = Math.hypot(Lx, Ly, Lz); Lx /= ln; Ly /= ln; Lz /= ln;
    const S = h * 0.09;                                            // how strongly slopes tilt the surface
    const topY = minY + oy, span = Math.max(1, oy - topY);
    const out = mg.createImageData(cw, ch), O = out.data;
    const R = 3;                                                   // slopes measured over a few pixels: no stair-steps
    for (let y = R; y < ch - R; y++) {
      const top = 1 - Math.min(1, Math.max(0, (y - topY) / span));   // 1 at the top .. 0 at the base
      for (let x = R; x < cw - R; x++) {
        const i = y * cw + x, a = A[i * 4 + 3];
        if (!a) continue;
        const dx = ((Hm[i + R] - Hm[i - R]) * S) / R, dy = ((Hm[i + R * cw] - Hm[i - R * cw]) * S) / R;
        const nl = Math.hypot(dx, dy, 1);
        const d = Math.max(0, (-dx * Lx - dy * Ly + Lz) / nl);
        let v = Math.min(1, 0.2 + d * 0.78 + top * 0.26);           // lit sides go to clean white
        v *= 0.7 + 0.3 * Math.min(1, top * 2.2);                    // only the underside sits in its own shadow
        // cel shading: three flat bands (shadow, middle tone, lit) with a narrow soft step between them
        const t1 = step(0.4, v), t2 = step(0.62, v);
        const j = i * 4;
        for (let k = 0; k < 3; k++) O[j + k] = sh[k] + (mid[k] - sh[k]) * t1 + (lit[k] - mid[k]) * t2;
        O[j + 3] = a;
      }
    }
    mg.globalCompositeOperation = 'source-over';
    mg.clearRect(0, 0, cw, ch);
    mg.putImageData(out, 0, 0);
    return { c: mk, cw, ch, ox: ox + 0, oy, wox: ox };
  }

  // draw something at x, and again across the seam if it reaches over an edge
  function tile(g, W, x, draw, reach) {
    draw(x);
    if (x - reach < 0) draw(x + W);
    if (x + reach > W) draw(x - W);
  }

  /* soft horizontal bands (mist, haze, a smooth cloud floor) */
  function bands(g, W, top, bottom, col, alpha, count, blur) {
    g.save(); g.filter = `blur(${blur}px)`;
    for (let i = 0; i < count; i++) {
      const y = between(top, bottom), rx = between(180, 420), ry = between(14, 40);
      tile(g, W, between(0, W), (xx) => {
        g.save(); g.translate(xx, y); g.scale(1, ry / rx);
        const grd = g.createRadialGradient(0, 0, 0, 0, 0, rx);
        grd.addColorStop(0, css(col, alpha)); grd.addColorStop(1, css(col, 0));
        g.fillStyle = grd; g.beginPath(); g.arc(0, 0, rx, 0, 6.2832); g.fill(); g.restore();
      }, 440);
    }
    g.restore();
  }

  /* ---------- paint the whole sky strip ---------- */
  let canvases = [], drift = null, painted = '';
  function paint() {
    const phase = root.dataset.time || 'day', weather = root.dataset.weather || 'clear';
    const W = Math.max(1400, Math.round(innerWidth * 1.4)), H = layer.clientHeight;
    const key = `${phase}|${weather}|${W}|${H}`;
    if (!H || key === painted) return;
    painted = key;
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    const pal = palette(phase, weather);
    const sunLeft = parseFloat(getComputedStyle(root).getPropertyValue('--sun-x')) < 50;
    const own = OWN[weather], src = own || STRIPS[weather];
    if (src) {
      const file = own ? src : sized(src, H);
      load(file).catch((e) => (file === src ? Promise.reject(e) : load(src))).then((im) => {
        if (painted !== key) return;                              // the weather changed while it loaded
        const out = photoSky(im, H, pal, weather, !!own);
        show(out.c, out.W, weather);
      }).catch(() => { painted = ''; delete STRIPS[weather]; paint(); });   // no file: fall back to the drawn sky
      return;
    }
    seed = { clear: 3, cloudy: 7, overcast: 11, drizzle: 13, rain: 17, storm: 19, fog: 23, snow: 29 }[weather] || 5;

    const c = document.createElement('canvas');
    c.width = W * dpr; c.height = H * dpr;
    c.style.width = W + 'px'; c.style.height = H + 'px';
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    const put = (cl, x, yBase, a = 1, blur = 0.5) => tile(g, W, x, (xx) => {
      g.globalAlpha = a; g.filter = `blur(${blur}px)`;
      g.drawImage(cl.c, xx - cl.ox, yBase - cl.oy, cl.cw, cl.ch);
      g.filter = 'none'; g.globalAlpha = 1;
    }, cl.cw);
    const far = (p, k) => ({ lit: mix(p.lit, p.mid, k * 0.4), mid: mix(p.mid, p.lit, k * 0.2), shade: mix(p.shade, p.mid, k * 0.6) });   // distance flattens contrast
    // a row of clouds across the strip
    const row = (count, wMin, wMax, hk, yMin, yMax, o = {}, a = 1, blur = 0.5, p = pal) => {
      for (let i = 0; i < count; i++) {
        const w = between(wMin, wMax), h = w * between(hk[0], hk[1]);
        put(cloud(w, h, p, sunLeft, dpr, o), (i + between(0.15, 0.85)) * (W / count), H * between(yMin, yMax), a, blur);
      }
    };
    const horizonRow = (p, n = 14) => row(n, H * 0.12, H * 0.24, [0.4, 0.6], 0.9, 0.97, { detail: 2 }, 0.85, 1.1, far(p, 1));

    if (weather === 'clear') {
      row(4, H * 0.18, H * 0.32, [0.35, 0.5], 0.62, 0.84, { detail: 2 }, 0.9, 0.8);
    } else if (weather === 'cloudy' || weather === 'rain') {
      horizonRow(pal);
      // tall towers, set to the sides so the middle of the sky stays open behind the headline
      const towers = weather === 'rain' ? 3 : 2;
      for (let i = 0; i < towers; i++) {
        const w = H * between(0.6, 0.82), h = w * between(0.7, 0.85);
        const x = (i + 0.2) * (W / towers) + between(-W * 0.04, W * 0.04);
        put(cloud(w, h, pal, sunLeft, dpr, { tower: true, detail: 3 }), x, H * between(0.9, 0.98), 1, 0.4);
      }
      row(4, H * 0.32, H * 0.52, [0.4, 0.55], 0.62, 0.82, { detail: 3 }, 1, 0.5);
      row(5, H * 0.08, H * 0.15, [0.4, 0.6], 0.2, 0.44, { detail: 2 }, 0.9, 0.6);        // small puffs drifting high
    } else if (weather === 'overcast' || weather === 'drizzle' || weather === 'storm') {
      // rows of lumpy cloud covering the sky: smaller and paler towards the horizon, big and dark overhead
      const sheet = weather === 'drizzle' ? mix(pal.mid, pal.shade, 0.35) : weather === 'storm' ? pal.shade : mix(pal.mid, pal.shade, 0.2);
      g.fillStyle = css(sheet); g.fillRect(0, 0, W, H);
      const rows = 7;
      for (let r = rows - 1; r >= 0; r--) {
        const t = r / (rows - 1);                                  // 0 overhead .. 1 horizon
        const p = far({ lit: mix(pal.lit, pal.mid, (1 - t) * (weather === 'storm' ? 0.55 : 0.35)), mid: mix(pal.mid, pal.shade, (1 - t) * 0.45), shade: pal.shade }, t);
        const size = H * (0.5 - t * 0.36);
        row(Math.round(W / (size * 0.85)), size * 0.9, size * 1.4, [0.3, 0.42], -0.05 + t * 0.98, t * 0.98 + 0.08, { flat: true, detail: 2 }, 1, 0.6 + t * 0.8, p);
      }
      if (weather === 'drizzle') bands(g, W, H * 0.72, H * 0.98, mix(pal.lit, pal.mid, 0.3), 0.55, 22, 6);   // cloud lying on the hilltops
      if (weather === 'storm') bands(g, W, H * 0.8, H * 0.98, mix(pal.mid, pal.lit, 0.4), 0.35, 14, 8);      // the deck's lower edge catches light
    } else if (weather === 'fog') {
      const pale = mix(pal.lit, pal.mid, 0.25);
      g.fillStyle = css(pale, 0.55); g.fillRect(0, 0, W, H);
      bands(g, W, H * 0.05, H * 0.5, pal.mid, 0.35, 16, 10);
      bands(g, W, H * 0.55, H * 1.0, pal.lit, 0.75, 36, 8);
    } else if (weather === 'snow') {
      const pale = mix(pal.lit, pal.mid, 0.4);
      g.fillStyle = css(pale, 0.9); g.fillRect(0, 0, W, H);
      bands(g, W, 0, H * 0.9, pal.mid, 0.45, 30, 10);
    }

    show(c, W, weather);
  }

  // cross-fade a new painting in over the old one, and set it drifting (two copies side by side, so it never shows a seam)
  function show(c, W, weather) {
    const old = canvases;
    const twin = c.cloneNode(); twin.getContext('2d').drawImage(c, 0, 0);
    twin.style.width = c.style.width; twin.style.height = c.style.height;
    const wrap = document.createElement('div');
    wrap.className = 'sky-paint';
    wrap.append(c, twin);
    track.append(wrap);
    canvases = [wrap];
    gsap.fromTo(wrap, { opacity: 0 }, { opacity: 1, duration: old.length ? 1.6 : 1, ease: 'power1.inOut', onComplete: () => old.forEach((o) => o.remove()) });
    if (drift) drift.kill();
    gsap.set(track, { x: 0 });
    if (!reduced) drift = gsap.to(track, { x: -W, duration: W / (weather === 'storm' ? 11 : 5), ease: 'none', repeat: -1 });
  }

  /* ---------- real skies: cloud strips lifted from Poly Haven panoramas (CC0), recoloured for the hour ----------
     media/sky/<weather>.webp holds the clouds as grey light-and-shade with the blue sky made transparent,
     so our own sky colour, sun, moon and stars show between them. Your own sky images can replace any of
     these: list them in js/config.js under scene.skies (they are then used as they are, not recoloured). */
  // rain uses the storm's cloud deck, coloured lighter and a little see-through near the sun ("like the storm, with a little sunshine")
  const STRIPS = { clear: '/media/sky/clear.webp', cloudy: '/media/sky/cloudy.webp', rain: '/media/sky/storm.webp', overcast: '/media/sky/overcast.webp', drizzle: '/media/sky/drizzle.webp', storm: '/media/sky/storm.webp', fog: '/media/sky/fog.webp', snow: '/media/sky/snow.webp' };
  const OWN = ((window.BUS_CONFIG || {}).scene || {}).skies || {};
  const images = {};
  // low priority: the bus and the scenery come first on a slow phone connection; the clouds fade in after
  const load = (src) => images[src] || (images[src] = new Promise((ok, no) => { const im = new Image(); im.fetchPriority = 'low'; im.onload = () => ok(im); im.onerror = no; im.src = src; }));
  // the strip is redrawn at the sky's own height (photoSky), so where that is 600px or less a 600px-tall
  // copy looks the same at under half the download; taller skies (big screens) keep the 900px original
  const sized = (src, H) => (H <= 600 ? src.replace(/\.webp$/, '@600.webp') : src);
  // how much of each strip shows, by weather
  const STRIP_ALPHA = { clear: 1, cloudy: 1, rain: 0.86, overcast: 1, drizzle: 1, storm: 1, fog: 0.75, snow: 1 };

  function photoSky(im, H, pal, weather, raw) {
    const W = Math.round((im.width * H) / im.height);
    const c = document.createElement('canvas');
    c.width = W; c.height = H; c.style.width = W + 'px'; c.style.height = H + 'px';
    const g = c.getContext('2d');
    g.drawImage(im, 0, 0, W, H);
    if (raw) return { c, W };
    const d = g.getImageData(0, 0, W, H), P = d.data;
    const lit = rgb(pal.lit), mid = rgb(pal.mid), sh = rgb(pal.shade), k = STRIP_ALPHA[weather] ?? 1;
    for (let i = 0; i < P.length; i += 4) {
      const l = P[i] / 255;
      const [a, b, t] = l < 0.5 ? [sh, mid, l / 0.5] : [mid, lit, (l - 0.5) / 0.5];
      P[i] = a[0] + (b[0] - a[0]) * t; P[i + 1] = a[1] + (b[1] - a[1]) * t; P[i + 2] = a[2] + (b[2] - a[2]) * t;
      P[i + 3] *= k;
    }
    g.putImageData(d, 0, 0);
    return { c, W };
  }

  let t = 0;
  const later = () => { clearTimeout(t); t = setTimeout(paint, 250); };
  new MutationObserver(later).observe(root, { attributes: true, attributeFilter: ['data-time', 'data-weather'] });
  addEventListener('resize', later);
  if (document.readyState === 'complete') paint(); else addEventListener('load', paint);
  document.addEventListener('visibilitychange', () => { if (drift) document.hidden ? drift.pause() : drift.play(); });
}
