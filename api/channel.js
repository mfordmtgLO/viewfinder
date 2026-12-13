// A YouTube channel's public face, for the Fetch Player channel card:
// resolve a channel (by @handle, channel URL, or UC id) and list every
// playlist the channel publishes, so each can be imported in one tap.
//
//   GET /api/channel?handle=@mikeford1472
//   GET /api/channel?url=https://youtube.com/@mikeford1472
//   GET /api/channel?id=UCxxxxxxxxxxxxxxxxxxxxxx
//
// IMPORTANT: with a plain API key this sees only PUBLIC and UNLISTED
// playlists. Private playlists are visible to nobody but the owner
// signed in — no endpoint trick changes that; the owner flips a
// playlist to Unlisted in YouTube Studio and it appears here.
// Quota: channels.list 1 unit, playlists.list 1 unit per 50 playlists,
// one playlistItems probe for the uploads count. Trivial.
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'GET') { res.status(405).json({ error: 'GET only' }); return; }

  const key = process.env.YOUTUBE_API_KEY;
  if (!key) { res.status(200).json({ error: 'no_youtube_key', diag: 'YOUTUBE_API_KEY is not set on this deployment yet.' }); return; }
  const api = async (path) => {
    const r = await fetch('https://youtube.googleapis.com/youtube/v3/' + path + (path.includes('?') ? '&' : '?') + 'key=' + encodeURIComponent(key));
    const j = await r.json();
    if (!r.ok) throw new Error(((j.error || {}).message || ('HTTP ' + r.status)));
    return j;
  };

  // Resolve what the user gave us into a channel id.
  let handle = String(req.query.handle || '').trim();
  let id = String(req.query.id || '').trim();
  const url = String(req.query.url || '').trim();
  if (url) {
    const mh = url.match(/@([\w.-]+)/);
    const mc = url.match(/channel\/(UC[\w-]+)/);
    if (mc) id = mc[1];
    else if (mh) handle = '@' + mh[1];
    else if (/youtube\.com\/?$/.test(url) === false && url) handle = url.replace(/^.*\//, '');
  }
  if (handle && handle[0] !== '@' && !id) handle = '@' + handle;
  if (!id && !handle) { res.status(200).json({ error: 'Tell me a channel: a @handle, a channel link, or a channel id.' }); return; }

  try {
    const cj = await api('channels?part=snippet,contentDetails&' + (id ? 'id=' + encodeURIComponent(id) : 'forHandle=' + encodeURIComponent(handle)));
    const ch = (cj.items || [])[0];
    if (!ch) { res.status(200).json({ error: 'That channel could not be found — check the handle or link.' }); return; }
    const sn = ch.snippet || {};
    const uploadsId = (((ch.contentDetails || {}).relatedPlaylists || {}).uploads) || '';
    let uploadsCount = 0;
    if (uploadsId) {
      try {
        const uj = await api('playlistItems?part=id&maxResults=1&playlistId=' + encodeURIComponent(uploadsId));
        uploadsCount = ((uj.pageInfo || {}).totalResults) || 0;
      } catch (e) {}
    }
    const playlists = [];
    let pageToken = '';
    while (playlists.length < 200) {
      const pj = await api('playlists?part=snippet,contentDetails&channelId=' + encodeURIComponent(ch.id) + '&maxResults=50' + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''));
      for (const it of (pj.items || [])) {
        const s = it.snippet || {};
        const thumb = (((s.thumbnails || {}).medium || (s.thumbnails || {}).default || {}).url) || '';
        playlists.push({ id: it.id, title: s.title || 'Untitled playlist', count: ((it.contentDetails || {}).itemCount) || 0, thumb });
      }
      pageToken = pj.nextPageToken || '';
      if (!pageToken) break;
    }
    playlists.sort((a, b) => String(a.title).localeCompare(String(b.title)));
    res.status(200).json({
      channel: {
        id: ch.id,
        title: sn.title || '',
        handle: sn.customUrl || handle || '',
        avatar: (((sn.thumbnails || {}).default || {}).url) || '',
        uploadsId, uploadsCount,
      },
      playlists,
    });
  } catch (e) {
    res.status(200).json({ error: 'youtube_error', diag: String((e && e.message) || e) });
  }
}
