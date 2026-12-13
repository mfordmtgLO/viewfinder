// One output channel = one plain "now serving" address.
//   GET  /api/out/<channel>   -> { channel, updated, video }
//   POST /api/out  { channel, video }  -> sets what that channel serves
// A receiving site needs three lines:
//   fetch('/api/out/forge').then(r => r.json()).then(v => player.src = v.video.embed)
import { readJson, writeJson } from './_blob.js';
import { cleanVideo, slugify } from './_video.js';
import { nsPrefix } from './_households.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  if (req.method === 'GET') {
    const channel = slugify(req.query.channel || 'main', 'main');
    const data = await readJson(nsPrefix(req.query.h) + 'out-' + channel + '.json', { channel, updated: null, video: null });
    res.status(200).json({ channel, updated: data.updated || null, video: data.video || null });
    return;
  }

  if (req.method === 'POST') {
    const channel = slugify((req.body && req.body.channel) || 'main', 'main');
    const video = cleanVideo(req.body && req.body.video);
    if (!video) { res.status(400).json({ error: 'That video could not be read.' }); return; }
    const data = { channel, updated: new Date().toISOString(), video };
    const stored = await writeJson(nsPrefix(req.body && req.body.h) + 'out-' + channel + '.json', data);
    res.status(200).json({ ...data, stored });
    return;
  }

  res.status(405).json({ error: 'GET or POST only' });
}
