// POST /api/household { action:"create", people:[name, name?] } -> { code, people }
// GET  /api/household?h=<code> -> { code, people } | 404
// Creating a household is how the app gets configured: the user types
// their name (and optionally a second person's), the app generates the
// household code, and the share link /?h=<code> carries the whole setup.
import { readJson, writeJson } from './_blob.js';
import { genCode, getHousehold, cleanName, configPath } from './_households.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }

  if (req.method === 'GET') {
    const hh = await getHousehold(req.query.h || req.query.code);
    if (!hh) { res.status(404).json({ error: 'No household with that code.' }); return; }
    res.status(200).json(hh);
    return;
  }

  if (req.method === 'POST') {
    const body = req.body || {};
    if (body.action !== 'create') { res.status(400).json({ error: 'Unknown action.' }); return; }
    const people = (Array.isArray(body.people) ? body.people : []).map(v => cleanName(v, 40)).filter(Boolean).slice(0, 2);
    if (!people.length) { res.status(400).json({ error: 'Enter your name first.' }); return; }
    let code = genCode();
    for (let i = 0; i < 5 && (await readJson(configPath(code), null)); i++) code = genCode();
    const cfg = { people, created: new Date().toISOString() };
    const stored = await writeJson(configPath(code), cfg);
    res.status(200).json({ code, people, stored });
    return;
  }

  res.status(405).json({ error: 'GET or POST only' });
}
