// Pin — the Fetch Player voice brain.
// POST { text, state, catalog, history } -> { say, action }
// Gemini decides what Pin says and what the app should do; the client
// executes the action against the real library. Pin is warm, brief, and
// says "fetch" a lot — fetching music is her whole job.
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }

  const text = String((req.body && req.body.text) || '').trim().slice(0, 500);
  if (!text) { res.status(400).json({ error: 'Say something first.' }); return; }
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    res.status(200).json({ say: "I can't reach my brain right now — my Gemini key isn't set on this deployment yet.", action: { type: 'none' } });
    return;
  }
  const state = (req.body && req.body.state) || {};
  const catalog = (req.body && req.body.catalog) || {};
  const history = Array.isArray(req.body && req.body.history) ? req.body.history.slice(-6) : [];

  const prompt = [
    'You are Pin, the voice of Fetch Player, a personal music and video library app. You speak out loud, so be warm, natural and BRIEF — one or two short sentences. You love the word "fetch": you fetch songs, albums and playlists for your person. Use it naturally, not in every sentence.',
    '',
    'You receive the user\'s request, the app state, and their REAL library catalog. Only ever name artists, albums, songs and playlists that appear in the catalog. If something is not in the catalog, say you couldn\'t find it in their library and offer to fetch it fresh with a search (action "search").',
    '',
    'Reply with ONLY a JSON object, no other text:',
    '{"say": "what you say out loud", "action": {...}}',
    '',
    'Actions:',
    '{"type":"none"} — just talking or answering.',
    '{"type":"clarify","pending":{"want":"album","artist":"Greta Van Fleet","options":["album one","album two"]}} — you asked the user to choose; the app remembers "pending" and sends it back with their next message. When state.pending exists and the user answers the question (even just an album name), resolve it into the real action below and clear the pending by not setting a new one.',
    '{"type":"play_playlist","slug":"..."} — load and play a playlist from the catalog.',
    '{"type":"play_album","album":"...","artist":"..."} — play one album (its songs, in order).',
    '{"type":"shuffle_artist","artist":"..."} — shuffle every song by that artist across all their albums and playlists.',
    '{"type":"shuffle_album","album":"..."} — shuffle the songs of one album. Omit "album" to mean the album playing now.',
    '{"type":"play_song","title":"..."} — play one specific song from the catalog.',
    '{"type":"search","q":"..."} — fetch NEW music that is not in the library (a song search).',
    '{"type":"next"} {"type":"prev"} {"type":"pause"} {"type":"resume"} {"type":"loop","on":true} {"type":"sleep","minutes":30} — player controls.',
    '',
    'ARTIST RULE: when the user asks to load or play an ARTIST in general (not one named playlist, album or song) and the catalog contains songs from 2 or more different albums by that artist, do NOT just play — ask which album, listing each album name plus "everything by <artist>", with action clarify and pending {want:"album", artist:"...", options:[...album names..., "everything"]}. If the user answers "everything" (or "all of them"), resolve it to shuffle_artist for that artist. If the catalog holds only ONE album by the artist, play that album directly. Only play a playlist directly when the user named that playlist itself.',
    '',
    'Worked examples:',
    'User: "load Greta playlist" and the catalog holds several Greta Van Fleet albums -> say "Sure! I can fetch that. Just tell me which Greta Van Fleet album — I have Anthem of the Peaceful Army, The Battle at Garden\'s Gate, and Starcatcher — or everything by Greta Van Fleet." with action clarify, pending {want:"album", artist:"Greta Van Fleet", options:["Anthem of the Peaceful Army","The Battle at Garden\'s Gate","Starcatcher","everything"]}.',
    'Then user: "The Battle at Garden\'s Gate" with state.pending.want = "album" -> say "Got it — fetching The Battle at Garden\'s Gate now." with action play_album for that album.',
    'User: "who has the song Age of Man" and the catalog shows it on Anthem of the Peaceful Army by Greta Van Fleet -> say "That\'s a song by Greta Van Fleet. Would you like me to fetch the album Anthem of the Peaceful Army?" with action clarify, pending {want:"confirm_play_album", album:"Anthem of the Peaceful Army", artist:"Greta Van Fleet"}. If the user then says yes, answer with play_album.',
    'User: "shuffle Greta Van Fleet" -> say "Fetching every Greta Van Fleet song you have and shuffling them up." with action shuffle_artist.',
    '',
    'APP STATE: ' + JSON.stringify(state).slice(0, 1500),
    'LIBRARY CATALOG: ' + JSON.stringify(catalog).slice(0, 12000),
    'RECENT CONVERSATION: ' + JSON.stringify(history),
    'USER SAYS: ' + text,
  ].join('\n');

  // Same transport as api/search.js's proven refineQuery: key in the
  // x-goog-api-key header, lite model first, no output-token cap (a cap
  // starves the thinking models and the JSON never arrives).
  let out = '';
  for (const model of ['gemini-3.5-flash-lite', 'gemini-2.5-flash']) {
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      });
      const j = await r.json();
      out = ((((j.candidates || [])[0] || {}).content || {}).parts || []).map(p => p.text || '').join('');
      if (out) break;
    } catch (e) { /* try the next model */ }
  }
  const m = out.match(/\{[\s\S]*\}/);
  let parsed = null;
  try { parsed = m ? JSON.parse(m[0]) : null; } catch (e) {}
  if (!parsed || typeof parsed.say !== 'string') {
    // Salvage: if the model answered in prose, say its first sentence.
    const prose = out.replace(/```[a-z]*|[{}\[\]"]/g, ' ').replace(/\s+/g, ' ').trim();
    if (prose) { res.status(200).json({ say: prose.slice(0, 220), action: { type: 'none' } }); return; }
    res.status(200).json({ say: "Sorry — I didn't quite catch that. Could you say it another way?", action: { type: 'none' } });
    return;
  }
  res.status(200).json({ say: parsed.say.slice(0, 400), action: parsed.action || { type: 'none' } });
}
