// Builds js/data.js: a starter song list and live radio stations for each language.
//   node _tools/make-data.mjs
// Songs come from YouTube searches and are kept only if YouTube allows them to play
// on other websites. Replace them any time with your own picks: edit js/data.js directly.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'js', 'data.js');
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36', 'Accept-Language': 'en' };

const LANGS = {
  hi: { radio: 'hindi', q: ['90s hindi songs official video song', 'arijit singh official video song', 'kishore kumar old hindi songs video'] },
  ta: { radio: 'tamil', q: ['ilaiyaraaja hits video song', 'anirudh tamil video song', 'ar rahman tamil video song'] },
  te: { radio: 'telugu', q: ['telugu hit video songs', 'devi sri prasad telugu video song', 'ilayaraja telugu melody video song'] },
  ml: { radio: 'malayalam', q: ['malayalam hit video songs', 'malayalam melody video song', 'old malayalam film songs video'] },
  kn: { radio: 'kannada', q: ['kannada hit video songs', 'kannada melody video song', 'old kannada film songs video'] },
};
const PER = 14;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function search(q, tries = 3) {
  let html = "";
  try { html = await (await fetch('https://www.youtube.com/results?search_query=' + encodeURIComponent(q), { headers: UA, redirect: "manual" })).text(); }
  catch { if (tries > 1) { await sleep(1500); return search(q, tries - 1); } return []; }
  return [...new Set([...html.matchAll(/"videoId":"([\w-]{11})"/g)].map((m) => m[1]))].slice(0, 20);
}
// oEmbed answers 401 for videos whose owner turned off playing on other sites
async function meta(id) {
  const r = await fetch('https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=' + id);
  return r.ok ? r.json() : null;
}
// "Aathi 8K 60FPS Video Song | Kaththi | Vijay | Samantha" -> title "Aathi", film "Kaththi"
function tidy(raw, channel) {
  const parts = raw.split(/\s[|｜]\s|\s-\s/).map((s) => s.trim()).filter(Boolean);
  const junk = /\b(\d+k|\d+fps|4k|hd|full|video|audio|lyric(al)?|song|songs|official|jukebox|hq|remaster(ed)?|\(.*?\)|\[.*?\])\b/gi;
  const clean = (s) => s.replace(junk, '').replace(/[()[\]]/g, '').replace(/\s{2,}/g, ' ').replace(/^[\s,–-]+|[\s,–-]+$/g, '');
  const title = clean(parts[0] || raw) || raw;
  const rest = parts.slice(1).map(clean).filter((s) => s && s.length < 40);
  return { t: title.slice(0, 60), a: (rest.slice(0, 2).join(' · ') || channel).slice(0, 60) };
}
const isMix = (t) => /jukebox|non[- ]?stop|mashup|\btop \d|\bhits\b.*\bsongs\b|playlist|back to back|collection|\d+\s*songs/i.test(t);

const songs = {};
for (const [lang, cfg] of Object.entries(LANGS)) {
  const seen = new Set();
  songs[lang] = [];
  for (const q of cfg.q) {
    for (const id of await search(q)) {
      if (songs[lang].length >= PER) break;
      if (seen.has(id)) continue;
      seen.add(id);
      const m = await meta(id);
      if (!m || isMix(m.title)) continue;
      songs[lang].push({ id, ...tidy(m.title, m.author_name), c: m.author_name });
      await sleep(80);
    }
  }
  console.log(lang, songs[lang].length, 'songs');
}

// live stations, from the free Radio Browser directory
const radio = {};
for (const [lang, cfg] of Object.entries(LANGS)) {
  const r = await fetch(`https://de1.api.radio-browser.info/json/stations/search?language=${cfg.radio}&hidebroken=true&order=clickcount&reverse=true&limit=100`, { headers: { 'User-Agent': 'BusRadio/0.2' } });
  const seen = new Set();
  radio[lang] = (await r.json())
    .filter((s) => /^https:\/\//.test(s.url_resolved) && !/\.(m3u8|m3u|pls)(\?|$)/i.test(s.url_resolved))
    .map((s) => ({ n: s.name.trim().replace(/\s+/g, ' ').slice(0, 44), u: s.url_resolved, g: (s.tags || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 2).join(' · ') }))
    .filter((s) => { const k = s.n.toLowerCase(); if (!s.n || seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, 20);
  console.log(lang, radio[lang].length, 'stations');
}

fs.writeFileSync(OUT, `/* Bus Radio: songs and live stations for each language.
   Made by _tools/make-data.mjs on ${new Date().toISOString().slice(0, 10)}. Safe to edit by hand:
   songs  { id: YouTube video id, t: song name, a: second line (film or artist), c: YouTube channel }
   radio  { n: station name, u: stream address, g: genre } */
window.BUS_DATA = ${JSON.stringify({ songs, radio }, null, 1)};
`);
console.log('wrote', OUT);
