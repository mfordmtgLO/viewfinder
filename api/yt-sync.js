import { readJson, writeJson } from './_blob.js';
import { nsPrefix } from './_households.js';
import { ytVideo } from './_video.js';

// YouTube Sync: mirror the signed-in account's own playlists into the
// household. YouTube is the source of truth for these playlists —
// adds, deletes, renames, and song order all follow the account.
// POST { h } -> { ok, channel, playlists, added, updated, removed, songs }
// Safety: deletions only ever touch playlists a previous sync recorded
// as owned by this account (yt-sync.json registry). Playlists imported
// by link from other channels are never in the registry, so a sync can
// never delete them.
export const config = { maxDuration: 300 };

const PATH = (prefix, slug) => prefix + 'playlist-' + slug + '.json';
const INDEX_PATH = (prefix) => prefix + 'playlists-index.json';
const SONG_INDEX_PATH = (prefix) => prefix + 'song-index.json';
const MAX_SONGS = 5000;
const slugFor = (listId) => 'yt-' + listId.slice(0, 2).toLowerCase() + '-' + listId.slice(-10).toLowerCase();

async function loadIndex(prefix) {
  const d = await readJson(INDEX_PATH(prefix), { playlists: [] });
  return Array.isArray(d.playlists) ? d.playlists : [];
}
function songIndexEntry(s, slug, i) {
  const title = String((s && s.title) || '');
  const artist = String((s && (s.albumArtist || (title.indexOf(' - ') > 0 ? title.split(' - ')[0] : ''))) || '');
  return { t: title, a: artist, al: String((s && s.album) || ''), pl: slug, i };
}
async function loadSongIndex(prefix) {
  const d = await readJson(SONG_INDEX_PATH(prefix), { songs: [] });
  return Array.isArray(d.songs) ? d.songs : [];
}
async function ytApi(path, token) {
  const r = await fetch('https://www.googleapis.com/youtube/v3/' + path, { headers: { Authorization: 'Bearer ' + token } });
  const j = await r.json();
  if (!r.ok) throw new Error(((j.error || {}).message) || ('YouTube HTTP ' + r.status));
  return j;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'method not allowed' }); return; }
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const prefix = nsPrefix(body.h);
    const cid = process.env.GOOGLE_OAUTH_CLIENT_ID || '';
    const secret = process.env.GOOGLE_OAUTH_CLIENT_SECRET || '';
    if (!cid || !secret) { res.status(200).json({ error: 'not_configured' }); return; }
    const auth = await readJson(prefix + 'yt-auth.json', null);
    if (!auth || !auth.refreshToken) { res.status(200).json({ error: 'not_connected' }); return; }
    const tr = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ refresh_token: auth.refreshToken, client_id: cid, client_secret: secret, grant_type: 'refresh_token' }) });
    const tj = await tr.json();
    if (!tj.access_token) { res.status(200).json({ error: 'auth_expired', diag: String(tj.error || 'refresh rejected') }); return; }
    const token = tj.access_token;

    const ch = await ytApi('channels?mine=true&part=snippet', token);
    const chItem = (ch.items || [])[0] || {};
    const channelId = chItem.id || auth.channelId || '';
    const channelTitle = (chItem.snippet || {}).title || auth.channelTitle || '';

    const lists = [];
    let pageToken = '';
    do {
      const j = await ytApi('playlists?mine=true&part=snippet&maxResults=50' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''), token);
      for (const it of (j.items || [])) lists.push({ id: it.id, title: String(((it.snippet || {}).title || '')).slice(0, 80) });
      pageToken = j.nextPageToken || '';
    } while (pageToken && lists.length < 600);

    let reg = await readJson(prefix + 'yt-sync.json', null);
    if (!reg || reg.channelId !== channelId) reg = { channelId, channelTitle, owned: {}, lastSyncAt: null };
    const ownedBefore = reg.owned || {};

    const idxBySlug = {};
    (await loadIndex(prefix)).forEach(p => { idxBySlug[p.slug] = p; });
    let added = 0, updated = 0, totalSongs = 0;
    const ownedNow = {};
    const touched = [];
    for (const pl of lists) {
      const slug = slugFor(pl.id);
      const songs = [];
      let pt = '';
      do {
        const j = await ytApi('playlistItems?part=snippet&maxResults=50&playlistId=' + encodeURIComponent(pl.id) + (pt ? '&pageToken=' + encodeURIComponent(pt) : ''), token);
        for (const it of (j.items || [])) {
          const sn = it.snippet || {};
          const id = sn.resourceId && sn.resourceId.videoId;
          if (!id) continue;
          if (sn.title === 'Deleted video' || sn.title === 'Private video') continue;
          const thumb = ((sn.thumbnails || {}).high || (sn.thumbnails || {}).medium || {}).url || '';
          songs.push(ytVideo(id, sn.title || 'YouTube song', thumb, 'song'));
          if (songs.length >= MAX_SONGS) break;
        }
        pt = j.nextPageToken || '';
      } while (pt && songs.length < MAX_SONGS);
      const data = { playlist: slug, name: pl.title || slug, updated: new Date().toISOString(), source: 'youtube', ytOwned: true, listId: pl.id, songs };
      await writeJson(PATH(prefix, slug), data);
      if (idxBySlug[slug]) updated++; else added++;
      idxBySlug[slug] = { slug, name: data.name, count: songs.length, updated: data.updated, source: 'youtube' };
      ownedNow[pl.id] = slug;
      touched.push(data);
      totalSongs += songs.length;
    }

    let removed = 0;
    const removedSlugs = [];
    for (const listId of Object.keys(ownedBefore)) {
      if (!ownedNow[listId]) {
        const slug = ownedBefore[listId];
        await writeJson(PATH(prefix, slug), { playlist: slug, name: '', updated: new Date().toISOString(), songs: [] });
        delete idxBySlug[slug];
        removedSlugs.push(slug);
        removed++;
      }
    }

    const finalIdx = Object.values(idxBySlug).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    await writeJson(INDEX_PATH(prefix), { playlists: finalIdx });

    const drop = new Set(touched.map(d => d.playlist).concat(removedSlugs));
    const kept = (await loadSongIndex(prefix)).filter(e => !drop.has(e.pl));
    const mine = [];
    for (const d of touched) d.songs.forEach((s, i) => mine.push(songIndexEntry(s, d.playlist, i)));
    await writeJson(SONG_INDEX_PATH(prefix), { songs: kept.concat(mine).slice(0, 20000), builtAt: new Date().toISOString() });

    reg.owned = ownedNow;
    reg.channelTitle = channelTitle;
    reg.lastSyncAt = new Date().toISOString();
    await writeJson(prefix + 'yt-sync.json', reg);
    if (channelTitle && channelTitle !== auth.channelTitle) await writeJson(prefix + 'yt-auth.json', { ...auth, channelId, channelTitle });

    res.status(200).json({ ok: true, channel: channelTitle, playlists: lists.length, added, updated, removed, songs: totalSongs, syncedAt: reg.lastSyncAt });
  } catch (e) {
    res.status(200).json({ error: 'sync_failed', diag: String((e && e.message) || e).slice(0, 200) });
  }
}
