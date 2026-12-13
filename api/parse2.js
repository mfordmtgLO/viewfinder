// POST /api/parse { url, title } -> { video }
// Turns any pasted YouTube / Instagram / web link into the standard
// Viewfinder video shape. Stores nothing.
import { parseVideoUrl } from './_video.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  const video = parseVideoUrl(req.body && req.body.url, req.body && req.body.title);
  if (!video) { res.status(200).json({ error: 'That link could not be read as a video link.', video: null }); return; }
  res.status(200).json({ video });
}
