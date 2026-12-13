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

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  const q = String((req.body && req.body.q) || '').trim().slice(0, 300);
  const kind = (req.body && req.body.kind) === 'song' ? 'song' : 'video';
  if (!q) { res.status(400).json({ error: 'Describe the video you want first.' }); return; }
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
