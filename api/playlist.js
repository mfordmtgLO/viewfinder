// Music playlists — the large-scale sibling of the stable.
// A stable is 20 curated items for serving to a player. A PLAYLIST is a
// music collection: up to 5,000 songs per playlist, as many playlists as
// you like (50 playlists x a few thousand songs is the design case).
//   GET  /api/playlist/<slug>?offset=0&limit=200   -> one page + total
//   GET  /api/playlist/<slug>?full=1               -> everything
//   POST /api/playlist { slug, songs }             -> replace (max 5000)
//   POST /api/playlist { slug, action:"append", songs }
//   POST /api/playlist { slug, action:"import", url }  -> import a whole
//        YouTube playlist by link. Cheap on quota: playlistItems.list is
//        1 unit per 50 songs (a search is 100), so bulk comes in by
//        import and pasted links, not by searching song by song.
import { readJson, readJsonWithStatus, writeJson, listPaths } from './_blob.js';
import { cleanVideo, slugify, ytVideo } from './_video.js';
import { nsPrefix } from './_households.js';

const MAX_SONGS = 5000;
const PATH = (prefix, slug) => prefix + 'playlist-' + slug + '.json';
// Storage keys are EXACT. Import-derived slugs keep the YouTube playlist
// id's underscores (yt-pl-..._..), and the client slugifies its own names
// before sending. A lookup must never re-slugify: slugify() rewrites '_'
// to '-', the doc is missed, and the playlist reads back empty.
const keySlug = (s) => String(s || 'main').replace(/[^\w.-]+/g, '').replace(/^\.+/, '') || 'main';
const INDEX_PATH = (prefix) => prefix + 'playlists-index.json';

async function load(prefix, slug) {
  const d = await readJson(PATH(prefix, slug), { playlist: slug, name: '', updated: null, songs: [] });
  return { playlist: slug, name: String(d.name || ''), updated: d.updated || null, source: d.source || undefined, songs: Array.isArray(d.songs) ? d.songs : [] };
}

// The naming registry: every playlist has a human name ("Morning Workout")
// on top of its slug ("morning-workout"). The index lists them all so the
// dashboard can show Your Playlists without scanning storage.
async function loadIndex(prefix) {
  const d = await readJson(INDEX_PATH(prefix), { playlists: [] });
  return Array.isArray(d.playlists) ? d.playlists : [];
}

const SONG_INDEX_PATH = (prefix) => prefix + 'song-index.json';
function songIndexEntry(s, slug, i){
  const title = String((s && s.title) || '');
  const artist = String((s && (s.albumArtist || (title.indexOf(' - ') > 0 ? title.split(' - ')[0] : ''))) || '');
  return { t: title, a: artist, al: String((s && s.album) || ''), pl: slug, i };
}
async function loadSongIndex(prefix){
  const d = await readJson(SONG_INDEX_PATH(prefix), { songs: [] });
  return Array.isArray(d.songs) ? d.songs : [];
}
async function updateSongIndex(prefix, data){
  try {
    const kept = (await loadSongIndex(prefix)).filter(e => e.pl !== data.playlist);
    const mine = (data.songs || []).map((s, i) => songIndexEntry(s, data.playlist, i));
    await writeJson(SONG_INDEX_PATH(prefix), { songs: kept.concat(mine).slice(0, 20000), builtAt: new Date().toISOString() });
  } catch (e) {}
}
async function purgeSongIndex(prefix, slug){
  try {
    const kept = (await loadSongIndex(prefix)).filter(e => e.pl !== slug);
    await writeJson(SONG_INDEX_PATH(prefix), { songs: kept, builtAt: new Date().toISOString() });
  } catch (e) {}
}

async function saveWithIndex(prefix, data) {
  const stored = await writeJson(PATH(prefix, data.playlist), data);
  const idx = (await loadIndex(prefix)).filter(p => p.slug !== data.playlist);
  idx.push({ slug: data.playlist, name: data.name || data.playlist, count: data.songs.length, updated: data.updated, source: data.source || undefined });
  idx.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const indexStored = await writeJson(INDEX_PATH(prefix), { playlists: idx });
  await updateSongIndex(prefix, data);
  return stored && indexStored;
}

async function removeFromIndex(prefix, slug) {
  const idx = (await loadIndex(prefix)).filter(p => p.slug !== slug);
  await writeJson(INDEX_PATH(prefix), { playlists: idx });
  await writeJson(PATH(prefix, slug), { playlist: slug, name: '', updated: new Date().toISOString(), songs: [] });
  await purgeSongIndex(prefix, slug);
}

async function importYoutubePlaylist(url, ytKey) {
  const m = String(url || '').match(/[?&]list=([\w-]+)/);
  if (!m) return { error: 'That link has no YouTube playlist id (list=…) in it.' };
  if (!ytKey) return { error: 'no_youtube_key', diag: 'YOUTUBE_API_KEY is not set on this deployment yet.' };
  let plTitle = '';
  try {
    const tr = await fetch('https://youtube.googleapis.com/youtube/v3/playlists?part=snippet&id=' + encodeURIComponent(m[1]) + '&key=' + encodeURIComponent(ytKey));
    const tj = await tr.json();
    plTitle = String((((tj.items || [])[0] || {}).snippet || {}).title || '').slice(0, 80);
  } catch (e) {}
  const songs = [];
  let pageToken = '';
  while (songs.length < MAX_SONGS) {
    const u = 'https://youtube.googleapis.com/youtube/v3/playlistItems?part=snippet&maxResults=50&playlistId='
      + encodeURIComponent(m[1]) + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '')
      + '&key=' + encodeURIComponent(ytKey);
    const r = await fetch(u);
    const j = await r.json();
    if (!r.ok) return { error: 'youtube_error', diag: ((j.error || {}).message || ('HTTP ' + r.status)) };
    for (const it of (j.items || [])) {
      const sn = it.snippet || {};
      const id = sn.resourceId && sn.resourceId.videoId;
      if (!id) continue;
      if (sn.title === 'Deleted video' || sn.title === 'Private video') continue;
      const thumb = ((sn.thumbnails || {}).high || (sn.thumbnails || {}).medium || {}).url || '';
      songs.push(ytVideo(id, sn.title || 'YouTube song', thumb, 'song'));
    }
    pageToken = j.nextPageToken || '';
    if (!pageToken) break;
  }
  return { songs, title: plTitle };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  if (req.method === 'GET') {
    if (req.query.songindex === '1' || req.query.rebuildindex === '1') {
      const prefix = nsPrefix(req.query.h);
      if (req.query.songindex === '1') {
        const songs = await loadSongIndex(prefix);
        res.status(200).json({ songs, missing: !songs.length });
        return;
      }
      const paths = await listPaths(prefix + 'playlist-');
      let entries = [], docs = 0;
      for (const path of paths) {
        if (!path.endsWith('.json')) continue;
        const rslug = path.slice((prefix + 'playlist-').length, -5);
        const doc = await load(prefix, rslug);
        if (doc.songs.length) docs++;
        doc.songs.forEach((sv, i) => entries.push(songIndexEntry(sv, rslug, i)));
      }
      entries = entries.slice(0, 20000);
      await writeJson(SONG_INDEX_PATH(prefix), { songs: entries, builtAt: new Date().toISOString() });
      res.status(200).json({ rebuilt: true, playlists: docs, songs: entries.length });
      return;
    }
    if (!req.query.slug) { // no slug = list every playlist (the directory)
      const prefix = nsPrefix(req.query.h);
      const indexRead = await readJsonWithStatus(INDEX_PATH(prefix), { playlists: [] });
      if (!indexRead.ok) { res.status(200).json({ playlists: [], storageOk: false }); return; }
      const idx = Array.isArray(indexRead.value.playlists) ? indexRead.value.playlists : [];
      // Self-heal is an explicit, rare repair (?heal=1), never a per-load
      // habit: listing the store and reading every doc the index is
      // missing burned the Hobby operation allowance on 2026-12-13.
      // Normal loads read the index only; the client's fresh-receipt
      // merge covers propagation lag after an import.
      if (req.query.heal === '1') try {
        const paths = await listPaths(prefix + 'playlist-');
        const have = new Set(idx.map(p => p.slug));
        let healed = false;
        for (const path of paths) {
          if (!path.endsWith('.json')) continue;
          const slug = path.slice((prefix + 'playlist-').length, -5);
          if (!slug || have.has(slug)) continue;
          const doc = await load(prefix, slug);
          if (doc.songs.length || doc.name) {
            idx.push({ slug, name: doc.name || slug, count: doc.songs.length, updated: doc.updated, source: doc.source || undefined });
            healed = true;
          }
        }
        if (healed) {
          idx.sort((a, b) => String(a.name).localeCompare(String(b.name)));
          await writeJson(INDEX_PATH(prefix), { playlists: idx });
        }
      } catch (e) {}
      res.status(200).json({ playlists: idx, storageOk: true });
      return;
    }
    const slug = keySlug(req.query.slug);
    const data = await load(nsPrefix(req.query.h), slug);
    const total = data.songs.length;
    if (req.query.full === '1') { res.status(200).json({ ...data, total }); return; }
    const offset = Math.max(0, parseInt(req.query.offset || '0', 10) || 0);
    const limit = Math.min(500, Math.max(1, parseInt(req.query.limit || '200', 10) || 200));
    res.status(200).json({ playlist: slug, updated: data.updated, total, offset, limit, songs: data.songs.slice(offset, offset + limit) });
    return;
  }

  if (req.method === 'POST') {
    const body = req.body || {};
    const prefix = nsPrefix(body.h);
    const slug = keySlug(body.slug);
    const name = String(body.name || '').trim().slice(0, 80);

    if (body.action === 'rename') {
      if (!name) { res.status(400).json({ error: 'A name is required.' }); return; }
      const cur = await load(prefix, slug);
      const data = { ...cur, name, updated: new Date().toISOString() };
      const stored = await saveWithIndex(prefix, data);
      res.status(200).json({ ...data, total: data.songs.length, stored });
      return;
    }
    if (body.action === 'delete') {
      await removeFromIndex(prefix, slug);
      res.status(200).json({ deleted: slug });
      return;
    }
    if (body.action === 'import') {
      const out = await importYoutubePlaylist(body.url, process.env.YOUTUBE_API_KEY);
      if (out.error) { res.status(200).json(out); return; }
      // No slug given (multi-import): derive a stable one from the list id
      // so re-importing the same YouTube playlist refreshes it in place,
      // and take the name from the playlist's own YouTube title.
      const listId = (String(body.url || '').match(/[?&]list=([\w-]+)/) || [])[1] || '';
      const useSlug = body.slug ? slug : ('yt-' + listId.slice(0, 2).toLowerCase() + '-' + listId.slice(-10).toLowerCase());
      const cur = await load(prefix, useSlug);
      const data = { playlist: useSlug, name: name || out.title || cur.name || useSlug, updated: new Date().toISOString(), source: 'youtube', songs: out.songs.slice(0, MAX_SONGS) };
      const stored = await saveWithIndex(prefix, data);
      res.status(200).json({ ...data, total: data.songs.length, stored });
      return;
    }
    const incoming = (Array.isArray(body.songs) ? body.songs : []).map(v => cleanVideo(v)).filter(Boolean);
    let songs = incoming;
    let keepName = name;
    let keepSource;
    {
      const cur0 = await load(prefix, slug);
      keepSource = cur0.source || undefined;
    }
    if (body.action === 'append') {
      const cur = await load(prefix, slug);
      keepName = name || cur.name || slug;
      const seen = new Set(cur.songs.map(s => (s.provider + ':' + (s.id || s.url))));
      songs = cur.songs.concat(incoming.filter(s => !seen.has(s.provider + ':' + (s.id || s.url))));
    }
    songs = songs.slice(0, MAX_SONGS);
    const data = { playlist: slug, name: keepName || slug, updated: new Date().toISOString(), source: keepSource, songs };
    const stored = await saveWithIndex(prefix, data);
    res.status(200).json({ ...data, total: songs.length, stored });
    return;
  }

  res.status(405).json({ error: 'GET or POST only' });
}
