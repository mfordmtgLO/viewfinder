import { readJson } from './_blob.js';
import { nsPrefix } from './_households.js';

// Public read-only feed for one assigned playlist.
// GET /api/feed?t=<token> -> the FULL playlist JSON (no pagination).
// The token is minted per assignment by api/assign.js and stored as
// its own feed-token-<token>.json record. Removing the assignment
// writes a feed-revoked-<token>.json marker, which kills the link.
// The household code never appears here.
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'GET') { res.status(405).json({ error: 'method not allowed' }); return; }
  try {
    const t = String(req.query.t || '');
    if (!t || !/^ft[a-z0-9]+$/.test(t)) { res.status(404).json({ error: 'feed not found or revoked' }); return; }
    const rec = await readJson('feed-token-' + t + '.json', null);
    if (!rec || !rec.h || !rec.slug) { res.status(404).json({ error: 'feed not found or revoked' }); return; }
    const revoked = await readJson('feed-revoked-' + t + '.json', null);
    if (revoked) { res.status(404).json({ error: 'feed not found or revoked' }); return; }
    const doc = await readJson(nsPrefix(rec.h) + 'playlist-' + rec.slug + '.json', null);
    if (!doc || !Array.isArray(doc.songs)) { res.status(404).json({ error: 'playlist not found' }); return; }
    res.status(200).json({ playlist: rec.slug, name: doc.name || '', project: rec.project || '', total: doc.songs.length, songs: doc.songs });
    return;
  } catch (e) {
    res.status(500).json({ error: 'feed failed' });
  }
}
