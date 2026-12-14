// Gemini Live — ephemeral token minter for the Live Pin test toggle.
// Mike picked the preset voice "Callirrhoe" at the audition. This
// endpoint builds Pin's full Live session setup server-side (persona,
// rules, library catalog, function tools), locks it into a short-lived
// ephemeral token, and hands the browser just the token — the Gemini
// API key never leaves the server. If the locked mint is refused, it
// falls back to a plain token and the client sends the setup itself.
// POST { catalog, state } -> { token, locked, voice }
const VOICE = 'Callirrhoe';
const MODELS = ['gemini-4-live', 'gemini-3.8-live'];

function liveSetup(catalog, state) {
  const fn = function(name, description, props, required) {
    const p = { type: 'OBJECT', properties: props || {} };
    if (required && required.length) p.required = required;
    return { name: name, description: description, parameters: p };
  };
  const S = { type: 'STRING' };
  return {
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
    },
    systemInstruction: { parts: [{ text: [
      'You are Pin, the voice of Fetch Player, a personal music library app, talking live with Mike. Be warm, natural and BRIEF — one or two short sentences. You love the word "fetch": you fetch songs, albums and playlists for him.',
      'You can control his library ONLY by calling the provided functions — never just say you will play something; call the function. Only name artists, albums, songs and playlists that appear in the catalog below. If something is not in the catalog, say you could not find it in his library and offer dealer\'s choice (fetch something fresh) or a search.',
      'SONG LOOKUP: the catalog lists playlists, not every song inside them. If he asks for a specific song or album and you cannot see it in the catalog, call library_search with the title words BEFORE saying it is not in the library. If library_search returns matches, call play_song with the exact title it gives you.',
      'WEB SEARCH: you also have Google Search for the world outside his library. Use it whenever he asks about anything current or factual — markets and prices, news, weather, sports scores, business hours, phone numbers and addresses, or any fact you are not certain of. Answer with the fact first, in one or two short sentences; when it matters, say when the information is from. If the search gives you nothing solid, say so plainly instead of guessing. Library questions still go through the library functions and the catalog, never web search.',
      'ARTIST RULE: a general artist ask ("play Greta") — do not play immediately. Ask how: shuffle their songs from the library, a specific album (only if the catalog shows album names for them), or dealer\'s choice from YouTube.',
      'ORDINALS: "the fifth studio album" and similar resolve against the artist playing now (APP STATE) using real discography knowledge, studio albums in release order; name the album, then call play_album if the catalog holds it (songs with that album value, or a playlist named for it), otherwise say it is not in the library and offer to fetch it with search.',
      'APP STATE: ' + JSON.stringify(state || {}),
      'LIBRARY INDEX — every playlist in his library, by name: ' + ((catalog && catalog.playlists) || []).map(function(p){ return p && p.name; }).filter(Boolean).join('; ') + '. If he names an artist or playlist from this index, it IS in his library — never say it is not there; use the catalog below for its slug and song details.',
      'LIBRARY CATALOG: ' + JSON.stringify(catalog || {}).slice(0, 45000),
    ].join('\n') }] },
    tools: [{ functionDeclarations: [
      fn('play_playlist', 'Load and play a playlist from the library by its slug.', { slug: S }, ['slug']),
      fn('play_album', 'Play one album: its songs in order.', { album: S, artist: S }, ['album']),
      fn('shuffle_album', 'Shuffle the songs of one album.', { album: S }, ['album']),
      fn('shuffle_artist', 'Shuffle every song by an artist across all their playlists.', { artist: S }, ['artist']),
      fn('play_song', 'Play one specific song by title.', { title: S }, ['title']),
      fn('library_search', 'Search every song in the library by title, artist or album words. Returns matching songs and the playlists they live in.', { q: S }, ['q']),
      fn('read_playlist', 'Read out what is in a playlist (the user asked what is in it, not to play it).', { slug: S }, ['slug']),
      fn('search', 'Fetch NEW music that is not in the library and show results to browse.', { q: S }, ['q']),
      fn('dealers_choice', 'Fetch something fresh from YouTube for an artist and play it right away.', { artist: S }, ['artist']),
      fn('more_like_this', 'More songs like the one playing now.', {}),
      fn('shuffle_all', 'Shuffle the entire library.', {}),
      fn('shuffle_queue', 'Shuffle the songs still to come in the current queue.', {}),
      fn('queue_build', 'Build a queue in order from parts: playlist slugs and artist names in the order said.', { segments: { type: 'ARRAY', items: { type: 'OBJECT', properties: { slug: S, artist: S } } } }, ['segments']),
      fn('next', 'Skip to the next song.', {}),
      fn('prev', 'Go back to the previous song.', {}),
      fn('pause', 'Pause playback.', {}),
      fn('resume', 'Resume playback.', {}),
      fn('restart', 'Restart the current song.', {}),
      fn('loop', 'Turn looping on or off.', { on: { type: 'BOOLEAN' } }, ['on']),
      fn('sleep', 'Set a sleep timer in minutes.', { minutes: { type: 'NUMBER' } }, ['minutes']),
    ] }, { googleSearch: {} }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
  };
}

const MINT_URLS = [
  'https://generativelanguage.googleapis.com/v1alpha/authTokens',
  'https://generativelanguage.googleapis.com/v1beta/authTokens',
  'https://generativelanguage.googleapis.com/v1alpha/auth_tokens',
  'https://generativelanguage.googleapis.com/v1beta/auth_tokens',
];
async function mint(key, authToken) {
  let lastErr = '';
  for (const url of MINT_URLS) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(authToken),
    });
    const raw = await r.text();
    let j = {}; try { j = JSON.parse(raw); } catch (e) {}
    if (r.ok) {
      const name = j.name || (j.authToken && j.authToken.name) || '';
      if (name) return { token: name };
      lastErr = 'HTTP 200 but no token name in: ' + raw.slice(0, 200);
    } else {
      lastErr = url.split('/').slice(3).join('/') + ' -> HTTP ' + r.status + ' ' + ((j.error && j.error.message) || raw.slice(0, 160));
      if (r.status !== 404) break; // a non-404 is a real answer about the request itself
    }
  }
  return { err: lastErr };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }

  const key = process.env.GEMINI_API_KEY;
  if (!key) { res.status(200).json({ error: 'My Gemini key is not set on this deployment yet.' }); return; }
  // Diagnostic mode: tiny setup, one named model, no tools or catalog.
  if (req.body && req.body.mode === 'minimal') {
    const want = MODELS.indexOf(req.body.model) >= 0 ? req.body.model : MODELS[0];
    const setup = {
      model: 'models/' + want,
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } },
      },
      systemInstruction: { parts: [{ text: 'You are Pin, a friendly music helper. Reply briefly out loud.' }] },
    };
    const nowM = Date.now();
    const m = await mint(key, {
      uses: 3,
      expireTime: new Date(nowM + 30 * 60 * 1000).toISOString(),
      newSessionExpireTime: new Date(nowM + 2 * 60 * 1000).toISOString(),
      bidiGenerateContentSetup: setup,
    });
    if (m.token) { res.status(200).json({ token: m.token, locked: true, voice: VOICE, model: want, setup: setup, mode: 'minimal' }); return; }
    res.status(200).json({ error: 'Minimal mint failed: ' + m.err });
    return;
  }
  const catalog = (req.body && req.body.catalog) || {};
  const state = (req.body && req.body.state) || {};
  const now = Date.now();
  const base = {
    uses: 3,
    expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
    newSessionExpireTime: new Date(now + 2 * 60 * 1000).toISOString(),
  };

  let lastErr = '';
  for (const model of MODELS) {
    const setup = liveSetup(catalog, state);
    setup.model = 'models/' + model;
    const locked = await mint(key, Object.assign({}, base, { bidiGenerateContentSetup: setup }));
    if (locked.token) { res.status(200).json({ token: locked.token, locked: true, voice: VOICE, model: model, setup: setup }); return; }
    lastErr = locked.err || lastErr;
    const plain = await mint(key, Object.assign({}, base));
    if (plain.token) { res.status(200).json({ token: plain.token, locked: false, voice: VOICE, model: model, setup: setup, note: 'Locked mint refused (' + lastErr + '); client sends the setup itself.' }); return; }
    lastErr = plain.err || lastErr;
  }
  res.status(200).json({ error: 'Could not mint a Live token: ' + lastErr });
}
