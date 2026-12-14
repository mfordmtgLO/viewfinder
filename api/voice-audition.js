// Gemini voice audition — renders one line of text in one of Google's
// preset voices (the same voice catalog the Gemini Live API speaks
// with) so Mike can judge which, if any, sounds like Pin.
// Renders are SLOW (tens of seconds), so every finished clip is cached
// in Blob under audition/<voice>-<linehash>.txt (base64 WAV) and every
// later play of that voice+line is instant.
// POST { voice, text } -> { audio: <base64 wav>, voice, cached }
import { put, get } from '@vercel/blob';

export const config = { maxDuration: 120 };

const VOICES = ['Aoede', 'Kore', 'Leda', 'Sulafat', 'Callirrhoe', 'Autonoe', 'Despina', 'Erinome', 'Laomedeia', 'Vindemiatrix', 'Pulcherrima', 'Achird'];

function wavWrap(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(24000, 24); h.writeUInt32LE(24000 * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

function cacheKey(voice, text) {
  let h = 7;
  for (let i = 0; i < text.length; i++) h = ((h * 31) + text.charCodeAt(i)) >>> 0;
  return 'audition/' + voice + '-' + h.toString(36) + '.txt';
}

async function readCache(key) {
  try {
    const r = await get(key, { access: 'private' });
    if (!r || r.statusCode !== 200 || !r.stream) return null;
    const t = await new Response(r.stream).text();
    return t && t.length > 1000 ? t : null;
  } catch (e) { return null; }
}

async function writeCache(key, b64) {
  try {
    await put(key, b64, { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'text/plain' });
  } catch (e) { /* cache is best-effort */ }
}

async function renderOnce(model, key, body) {
  const ctl = new AbortController();
  const timer = setTimeout(function(){ ctl.abort(); }, 25000);
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: body,
      signal: ctl.signal,
    });
    const j = await r.json();
    if (!r.ok) return { err: (j.error && j.error.message) || ('HTTP ' + r.status) };
    const parts = ((((j.candidates || [])[0] || {}).content || {}).parts || []);
    const inline = parts.map(function(p){ return p.inlineData || p.inline_data || null; }).filter(Boolean)[0];
    if (inline && inline.data) return { pcm: Buffer.from(inline.data, 'base64') };
    return { err: 'The model answered without audio.' };
  } catch (e) {
    return { err: e && e.name === 'AbortError' ? 'render timed out' : String(e && e.message || e) };
  } finally { clearTimeout(timer); }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }

  const key = process.env.GEMINI_API_KEY;
  if (!key) { res.status(200).json({ error: 'My Gemini key is not set on this deployment yet.' }); return; }
  const voice = String((req.body && req.body.voice) || '');
  const text = String((req.body && req.body.text) || '').trim().slice(0, 300);
  if (VOICES.indexOf(voice) < 0) { res.status(200).json({ error: 'Pick one of the audition voices.' }); return; }
  if (!text) { res.status(200).json({ error: 'No line to say.' }); return; }

  const ck = cacheKey(voice, text);
  const hit = await readCache(ck);
  if (hit) { res.status(200).json({ audio: hit, voice: voice, cached: true }); return; }

  const body = JSON.stringify({
    contents: [{ parts: [{ text: text }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    },
  });
  let lastErr = '';
  for (const model of ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts', 'gemini-3.5-flash-preview-tts']) {
    const out = await renderOnce(model, key, body);
    if (out.pcm) {
      const b64 = wavWrap(out.pcm).toString('base64');
      await writeCache(ck, b64);
      res.status(200).json({ audio: b64, voice: voice, cached: false });
      return;
    }
    lastErr = out.err || lastErr;
  }
  res.status(200).json({ error: 'Voice render failed: ' + lastErr });
}
