// Sharing for Viewfinder, modeled on MyMealPlanner's Foodie Friends
// inbox. A share is a package — songs and/or whole playlists — stored
// under its own code; the link /?share=<code> is the delivery: text it,
// email it, or hand it to another Viewfinder user. Opening the link
// files the package into the opener's household inbox (their "Shared
// with me" queue), where each item can be adopted into their own
// stable/playlists or dismissed. No accounts and no friends graph —
// the link is the handshake, per this app's family-sharing ruling.
//
//   POST { action:"create", from, songs?, playlists? } -> { id, stored }
//   GET  ?id=<id>                                      -> package
//   POST { action:"inbox-add", h, id }                 -> files into h's inbox
//   GET  ?inbox=1&h=<code>                             -> { items:[{entry, pkg}] }
//   POST { action:"inbox-state", h, id, adopted?, dismissed? } -> { ok }
import { readJson, writeJson } from './_blob.js';
import { genCode, cleanName, nsPrefix, CODE_RE } from './_households.js';
import { cleanVideo } from './_video.js';

const MAX_SHARE_SONGS = 100;      // a bigger group travels as a playlist
const MAX_SHARE_PLAYLISTS = 10;
const MAX_TOTAL_SONGS = 5000;     // across the whole package
const MAX_INBOX = 50;

const sharePath = (id) => 'viewfinder/shares/' + id + '.json';
const inboxPath = (h) => nsPrefix(h) + 'inbox.json';

function cleanPackage(body) {
  const songs = (Array.isArray(body.songs) ? body.songs : []).map((v) => cleanVideo(v)).filter(Boolean).slice(0, MAX_SHARE_SONGS);
  const playlists = [];
  let total = songs.length;
  for (const p of (Array.isArray(body.playlists) ? body.playlists : []).slice(0, MAX_SHARE_PLAYLISTS)) {
    if (!p || typeof p !== 'object') continue;
    const ps = (Array.isArray(p.songs) ? p.songs : []).map((v) => cleanVideo(v)).filter(Boolean).slice(0, Math.max(0, MAX_TOTAL_SONGS - total));
    if (!ps.length) continue;
    total += ps.length;
    playlists.push({ name: cleanName(p.name, 80) || 'Playlist', songs: ps });
  }
  return { songs, playlists };
}

async function loadInbox(h) {
  const d = await readJson(inboxPath(h), null);
  return d && Array.isArray(d.items) ? d : { items: [] };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  if (req.method === 'GET') {
    if (req.query.inbox) {
      const box = await loadInbox(req.query.h);
      const items = [];
      for (const e of box.items) {
        if (!e || e.dismissed) continue;
        const pkg = await readJson(sharePath(e.id), null);
        if (pkg) items.push({ entry: e, pkg });
      }
      res.status(200).json({ items });
      return;
    }
    const id = String(req.query.id || '');
    if (!CODE_RE.test(id)) { res.status(400).json({ error: 'Bad share code.' }); return; }
    const pkg = await readJson(sharePath(id), null);
    if (!pkg) { res.status(404).json({ error: 'That share was not found.' }); return; }
    res.status(200).json(pkg);
    return;
  }

  if (req.method === 'POST') {
    const body = req.body || {};

    if (body.action === 'create') {
      const { songs, playlists } = cleanPackage(body);
      if (!songs.length && !playlists.length) { res.status(400).json({ error: 'Nothing to share.' }); return; }
      let id = genCode();
      for (let i = 0; i < 5 && (await readJson(sharePath(id), null)); i++) id = genCode();
      const pkg = { id, from: cleanName(body.from, 60) || 'A Viewfinder user', created: new Date().toISOString(), songs, playlists };
      const stored = await writeJson(sharePath(id), pkg);
      res.status(200).json({ id, stored });
      return;
    }

    if (body.action === 'inbox-add') {
      const id = String(body.id || '');
      if (!CODE_RE.test(id)) { res.status(400).json({ error: 'Bad share code.' }); return; }
      const pkg = await readJson(sharePath(id), null);
      if (!pkg) { res.status(404).json({ error: 'That share was not found.' }); return; }
      const box = await loadInbox(body.h);
      if (!box.items.some((e) => e && e.id === id)) {
        box.items.unshift({ id, filed: new Date().toISOString(), adopted: [], dismissed: false });
        box.items = box.items.slice(0, MAX_INBOX);
        await writeJson(inboxPath(body.h), box);
      }
      res.status(200).json({ ok: true, pkg });
      return;
    }

    if (body.action === 'inbox-state') {
      const id = String(body.id || '');
      const box = await loadInbox(body.h);
      const e = box.items.find((x) => x && x.id === id);
      if (!e) { res.status(404).json({ error: 'Not in the inbox.' }); return; }
      if (Array.isArray(body.adopted)) e.adopted = body.adopted.filter((k) => typeof k === 'string').slice(0, 200);
      if (body.dismissed === true) e.dismissed = true;
      const stored = await writeJson(inboxPath(body.h), box);
      res.status(200).json({ ok: true, stored });
      return;
    }

    res.status(400).json({ error: 'Unknown action.' });
    return;
  }

  res.status(405).json({ error: 'GET or POST only' });
}
