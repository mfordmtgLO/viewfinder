// POST /api/search { q } -> { queryUsed, videos: [standard video shape] }
// Gemini (if GEMINI_API_KEY is set) rewrites the plain-words description
// into a tight YouTube search query; the YouTube Data API does the finding.
// Keys are server-side only. Family tool: no auth, nothing sensitive.
import { ytVideo } from './_video.js';

async function refineQuery(q) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return q;
  for (const model of ['gemini-3.5-flash-lite', 'gemini-2.5-flash']) {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Turn this description of a video someone wants to find into a short YouTube search query (3-8 words, no quotes, no explanation). Description: ' + q }] }],
        }),
      });
      const j = await r.json();
      const text = (((j.candidates || [])[0] || {}).content || {}).parts?.map(p => p.text || '').join(' ').trim();
      if (text) return text.replace(/["\n]/g, '').slice(0, 100);
    } catch (e) { /* fall through to the raw description */ }
  }
  return q;
}

// Internet Archive (archive.org) audio: songs and albums, streamed as
// plain mp3 files — the app's "audio" provider. Search is keyless; each
// result item (a single, an album, a live show) is expanded into its
// tracks, capped so one search stays one screenful.
async function archiveSearch(terms) {
  const fetchDocs = async (q, rows) => {
    const u = 'https://archive.org/advancedsearch.php?q=' + encodeURIComponent(q)
      + '&fl[]=identifier&fl[]=title&fl[]=creator&rows=' + rows + '&output=json';
    const r = await fetch(u);
    const j = await r.json();
    return ((j.response || {}).docs || []).filter(d => d && d.identifier);
  };
  // Stage 1 (precise): the first two words of the description are almost
  // always the artist — require them in the title or the artist field.
  // The archive's loose full-text search ranks radio junk that merely
  // mentions the words above actual music, so it is only a backstop.
  const clean = String(terms).replace(/[()":\\]/g, ' ');
  const first2 = clean.split(/\s+/).filter(Boolean).slice(0, 2).join(' ');
  let docs = [];
  if (first2) docs = await fetchDocs('(creator:(' + first2 + ') OR title:(' + first2 + ')) AND mediatype:audio', 12);
  if (docs.length < 3) {
    // Stage 2 (backstop): loose search + a relevance gate — an item only
    // survives if its title or artist carries the search words (an
    // artist match counts double).
    const words = String(terms).toLowerCase().split(/\s+/).filter(w => w.length >= 3);
    const loose = await fetchDocs('(' + terms + ') AND mediatype:audio', 30);
    docs = loose.filter(d => {
      if (!words.length) return true;
      const title = String(d.title || '').toLowerCase();
      const creator = String(Array.isArray(d.creator) ? d.creator.join(' ') : (d.creator || '')).toLowerCase();
      let score = 0;
      for (const w of words) { if (creator.includes(w)) score += 2; if (title.includes(w)) score += 1; }
      return score >= 2;
    });
  }
  docs = docs.slice(0, 8);
  const out = [];
  for (const d of docs) {
    if (out.length >= 24) break;
    try {
      const mr = await fetch('https://archive.org/metadata/' + encodeURIComponent(d.identifier));
      const mj = await mr.json();
      const files = (mj.files || []).filter(f => f && /\.mp3$/i.test(f.name || '') && /mp3/i.test(f.format || ''));
      files.sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
      if (!files.length) continue;
      const itemTitle = String(d.title || d.identifier).slice(0, 120);
      const creator = d.creator ? String(Array.isArray(d.creator) ? d.creator[0] : d.creator).slice(0, 80) : '';
      const img = 'https://archive.org/services/img/' + d.identifier;
      for (const f of files) {
        if (out.length >= 24) break;
        const track = String(f.title || '').trim();
        const title = files.length > 1
          ? (creator ? creator + ' - ' : '') + itemTitle + ' — ' + (track || String(f.name).replace(/\.mp3$/i, ''))
          : (track || itemTitle);
        out.push({
          title: String(title).slice(0, 200),
          provider: 'audio', kind: 'song', id: d.identifier,
          watch: 'https://archive.org/details/' + d.identifier,
          embed: null,
          url: 'https://archive.org/download/' + d.identifier + '/' + encodeURIComponent(f.name),
          thumb: img, cover: img,
          album: itemTitle, albumArtist: creator,
        });
      }
    } catch (e) { /* skip an item that will not resolve */ }
  }
  return out;
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  const q = String((req.body && req.body.q) || '').trim().slice(0, 300);
  const kind = (req.body && req.body.kind) === 'song' ? 'song' : 'video';
  if (!q && !((req.body && req.body.source) === 'archive' && req.body.albumId)) { res.status(400).json({ error: 'Describe the video you want first.' }); return; }
  if ((req.body && req.body.source) === 'archive' && req.body.albumId) {
    const id = String(req.body.albumId).replace(/[^\w.-]/g, '').slice(0, 120);
    try {
      const mr = await fetch('https://archive.org/metadata/' + encodeURIComponent(id));
      const mj = await mr.json();
      const md = mj.metadata || {};
      const files = (mj.files || []).filter(f => f && /\.mp3$/i.test(f.name || '') && /mp3/i.test(f.format || ''));
      files.sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
      const itemTitle = String(md.title || id).slice(0, 120);
      const creator = md.creator ? String(Array.isArray(md.creator) ? md.creator[0] : md.creator).slice(0, 80) : '';
      const name = (creator ? creator + ' - ' : '') + itemTitle;
      const img = 'https://archive.org/services/img/' + id;
      const songs = files.slice(0, 500).map(f => {
        const track = String(f.title || '').trim();
        return {
          title: String(files.length > 1 ? (name + ' — ' + (track || String(f.name).replace(/\.mp3$/i, ''))) : (track || itemTitle)).slice(0, 200),
          provider: 'audio', kind: 'song', id: id,
          watch: 'https://archive.org/details/' + id,
          embed: null,
          url: 'https://archive.org/download/' + id + '/' + encodeURIComponent(f.name),
          thumb: img, cover: img,
          album: itemTitle, albumArtist: creator,
        };
      });
      res.status(200).json({ name, songs });
    } catch (e) {
      res.status(200).json({ error: 'archive_error', diag: String(e && e.message || e), songs: [] });
    }
    return;
  }
  if ((req.body && req.body.source) === 'archive') {
    const queryUsed = await refineQuery(q);
    try {
      const videos = await archiveSearch(queryUsed);
      res.status(200).json({ queryUsed, videos });
    } catch (e) {
      res.status(200).json({ error: 'archive_error', diag: String(e && e.message || e), queryUsed, videos: [] });
    }
    return;
  }
  const ytKey = process.env.YOUTUBE_API_KEY;
  if (!ytKey) { res.status(200).json({ error: 'no_youtube_key', diag: 'YOUTUBE_API_KEY is not set on this deployment yet.', videos: [] }); return; }
  const queryUsed = await refineQuery(kind === 'song' ? q + ' (song — official audio)' : q);
  try {
    const u = 'https://youtube.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=20&q='
      + encodeURIComponent(queryUsed) + '&key=' + encodeURIComponent(ytKey);
    const r = await fetch(u);
    const j = await r.json();
    if (!r.ok) { res.status(200).json({ error: 'youtube_error', diag: ((j.error || {}).message || ('HTTP ' + r.status)), queryUsed, videos: [] }); return; }
    const videos = (j.items || []).map(it => {
      const id = it.id && it.id.videoId;
      if (!id) return null;
      const sn = it.snippet || {};
      const thumb = ((sn.thumbnails || {}).high || (sn.thumbnails || {}).medium || {}).url || '';
      return ytVideo(id, sn.title || 'YouTube video', thumb, kind);
    }).filter(Boolean);
    res.status(200).json({ queryUsed, videos });
  } catch (e) {
    res.status(200).json({ error: 'fetch_failed', diag: String(e && e.message || e), queryUsed, videos: [] });
  }
}
