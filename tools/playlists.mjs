// Fills the song lists in js/data.js from Bus Radio's own YouTube playlists (one per language).
//   npm run songs        (or: node tools/playlists.mjs en ta to refresh only some)
// Reads each playlist page (no API key needed), keeps only videos YouTube allows to play on other
// sites, and writes them into js/data.js. Live radio stations are left as they are.
// English (for visitors outside India) has its own playlist too.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lib', 'data.json');
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36', 'Accept-Language': 'en' };

export const PLAYLISTS = {
  hi: 'PLxS10Q6YmENIjQIgRVGa26GYTTzCwAB0E',
  ta: 'PLA-8U9tOtMXuKC73hzrSdrMIvSj0ilb11',
  ml: 'PLkX31-lqoSPdV5dI4SQPTYxxlwRiSOLzD',
  te: 'PLH40YccNHRit0dIhDDnktwk3Y2d_M1e85',
  kn: 'PLbQxlCkyj1am8PYMR6YT69R_h4ywhjPe-',
  en: 'PLplXQ2cg9B_qrCVd1J_iId5SvP8Kf_BfS',   // for visitors outside India
};
const MAX = 500;                     // songs kept per language (in practice: the whole playlist)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function page(list, tries = 3) {
  try { return await (await fetch('https://www.youtube.com/playlist?list=' + list, { headers: UA })).text(); }
  catch (e) { if (tries > 1) { await sleep(1500); return page(list, tries - 1); } throw e; }
}
// every video in the playlist, in order. The page carries the first 100; the rest come in follow-up
// batches ("continuations") that YouTube's own page fetches as you scroll, so we fetch them the same way.
// the continuation token inside a "load more" item, wherever YouTube nests it this month
function findToken(o) {
  if (!o || typeof o !== 'object') return null;
  if (typeof o.continuationCommand?.token === 'string') return o.continuationCommand.token;
  for (const k in o) { const t = findToken(o[k]); if (t) return t; }
  return null;
}
function collect(root, out, seen) {
  let token = null;
  (function walk(o) {
    if (!o || typeof o !== 'object') return;
    const v = o.playlistVideoRenderer || o.playlistPanelVideoRenderer;
    if (v && v.videoId && !seen.has(v.videoId)) {
      seen.add(v.videoId);
      const title = (v.title?.runs || []).map((r) => r.text).join('') || v.title?.simpleText || '';
      const channel = (v.shortBylineText?.runs || []).map((r) => r.text).join('');
      out.push({ id: v.videoId, title, channel });
    }
    // YouTube's newer layout: each video is a "lockup"
    const l = o.lockupViewModel;
    if (l && l.contentId && /VIDEO/.test(l.contentType || 'VIDEO') && !seen.has(l.contentId)) {
      seen.add(l.contentId);
      const md = l.metadata?.lockupMetadataViewModel;
      const title = md?.title?.content || '';
      const rows = md?.metadata?.contentMetadataViewModel?.metadataRows || [];
      const channel = rows[0]?.metadataParts?.[0]?.text?.content || '';
      out.push({ id: l.contentId, title, channel });
    }
    // the next batch: the token on the "load more" item at the end of the list of videos itself
    // (another token on the page belongs to a different section; that one is ignored)
    if (Array.isArray(o) && o.some((x) => x && (x.lockupViewModel || x.playlistVideoRenderer))) {
      for (const x of o) {
        const t = (x?.continuationItemViewModel || x?.continuationItemRenderer) && findToken(x);
        if (t) token = t;
      }
    }
    for (const k in o) walk(o[k]);
  })(root);
  return token;
}
async function items(list) {
  const html = await page(list);
  const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  if (!m) return [];
  const key = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1];
  const version = (html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/) || [])[1] || '2.20250101.00.00';
  const out = [], seen = new Set();
  let token = collect(JSON.parse(m[1]), out, seen);
  for (let n = 0; token && key && n < 30; n++) {
    await sleep(300);
    const r = await fetch('https://www.youtube.com/youtubei/v1/browse?key=' + key, {
      method: 'POST', headers: { ...UA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: version, hl: 'en' } }, continuation: token }),
    });
    if (!r.ok) break;
    const before = out.length;
    token = collect(await r.json(), out, seen);
    if (process.env.DEBUG) console.log('  batch', n + 1, '+' + (out.length - before), token ? 'more' : 'end');
    if (out.length === before) break;
  }
  return out;
}
// oEmbed answers 401 for videos whose owner turned off playing on other sites (and 404 for removed ones)
async function playable(id) {
  try { return (await fetch('https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=' + id)).ok; } catch { return false; }
}
// "Aathi 8K 60FPS Video Song | Kaththi | Vijay | Samantha" -> song "Aathi", second line "Kaththi · Vijay"
function tidy(raw, channel, artistFirst = false) {
  channel = (channel || '').replace(/\s*-\s*Topic$/i, '').trim();
  const full = raw;
  raw = raw.replace(/\s*[([][^)\]]*[)\]]/g, '').trim() || full;   // "(Official Music Video)", "[4K]": gone first
  const parts = raw.split(/\s*\|\|\s*|\s[|｜]\s|\s-\s|\s–\s/).map((s) => s.trim()).filter(Boolean);
  const junk = /\b(\d+k|\d+fps|4k|hd|full|video|audio|lyric(al)?|song|songs|official|jukebox|hq|remaster(ed)?|\(.*?\)|\[.*?\])\b/gi;
  const clean = (s) => s.replace(junk, '').replace(/[()[\]]/g, '').replace(/\s{2,}/g, ' ').replace(/^[\s,–-]+|[\s,–-]+$/g, '');
  const title = clean(parts[0] || raw) || raw;
  const rest = parts.slice(1).map(clean).filter((s) => s && s.length < 40);
  const second = rest.filter((s) => s.length > 2 && !s.startsWith('@')).slice(0, 2).join(' · ');
  // "Starboy ft. Daft Punk ft. Daft Punk" -> "Starboy ft. Daft Punk"
  const dedupe = (s) => [...new Set(s.split(/\s+(?=(?:ft|feat)\.?\s)/i).map((p) => p.trim()))].join(' ');
  // English videos are titled "Artist - Song": show the song first, the artist second
  if (artistFirst && rest.length) return { t: dedupe(rest[0]).slice(0, 60), a: dedupe(title).slice(0, 60) };
  return { t: dedupe(title).slice(0, 60), a: dedupe(second || channel || '').slice(0, 60) };
}

const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
// node _tools/playlists.mjs            refreshes every language
// node _tools/playlists.mjs en ta      refreshes only those
const only = process.argv.slice(2);
for (const [lang, list] of Object.entries(PLAYLISTS)) {
  if (only.length && !only.includes(lang)) continue;
  const all = await items(list);
  const keep = [];
  for (const v of all) {
    if (keep.length >= MAX) break;
    if (!v.title || /^\[(private|deleted)/i.test(v.title)) continue;
    if (!(await playable(v.id))) continue;
    keep.push({ id: v.id, ...tidy(v.title, v.channel, lang === 'en'), c: (v.channel || '').replace(/\s*-\s*Topic$/i, '').trim() });
    await sleep(60);
  }
  console.log(`${lang}: ${all.length} in the playlist, ${keep.length} play on other sites`);
  if (keep.length) data.songs[lang] = keep;
}
fs.writeFileSync(DATA, JSON.stringify(data, null, 1) + '\n');
console.log('wrote', DATA);
