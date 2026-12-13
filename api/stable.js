// The connectivity standard (see README): one stable = one plain address.
//   GET  /api/stable/<slug>   -> { stable, updated, videos: [ ...20 ] }
//   POST /api/stable  { slug, videos }  -> saves the stable (max 20)
// Open CORS, GET-friendly: Mike's own sites fetch it, nothing sensitive.
import { readJson, writeJson } from './_blob.js';
import { cleanVideo, slugify } from './_video.js';
import { nsPrefix } from './_households.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  if (req.method === 'GET') {
    const slug = slugify(req.query.slug || 'main', 'main');
    const data = await readJson(nsPrefix(req.query.h) + 'stable-' + slug + '.json', { stable: slug, updated: null, videos: [] });
    res.status(200).json({ stable: slug, updated: data.updated || null, videos: Array.isArray(data.videos) ? data.videos : [] });
    return;
  }

  if (req.method === 'POST') {
    const slug = slugify((req.body && req.body.slug) || 'main', 'main');
    const raw = Array.isArray(req.body && req.body.videos) ? req.body.videos : [];
    const videos = raw.map(v => cleanVideo(v)).filter(Boolean).slice(0, 20);
    const data = { stable: slug, updated: new Date().toISOString(), videos };
    const stored = await writeJson(nsPrefix(req.body && req.body.h) + 'stable-' + slug + '.json', data);
    res.status(200).json({ ...data, stored });
    return;
  }

  res.status(405).json({ error: 'GET or POST only' });
}
