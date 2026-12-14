import { readJson, writeJson } from './_blob.js';
import { nsPrefix } from './_households.js';

// Playlist -> project assignments ("Feeds" registry).
// GET  /api/assign?h=<code>                       -> { assignments: [...] }
// POST { action:"add", project, url, slug, name } -> { ok, assignments } (dupe-safe)
// POST { action:"remove", id }                    -> { ok, assignments }
// An assignment is only a written-down pairing: the project reads the
// playlist from its feed address; nothing is pushed anywhere.
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  try {
    if (req.method === 'GET') {
      const path = nsPrefix(req.query.h) + 'assignments.json';
      const doc = await readJson(path, { assignments: [] });
      res.status(200).json({ assignments: Array.isArray(doc.assignments) ? doc.assignments : [] });
      return;
    }
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const path = nsPrefix(body.h) + 'assignments.json';
      const doc = await readJson(path, { assignments: [] });
      const list = Array.isArray(doc.assignments) ? doc.assignments : [];
      if (body.action === 'add') {
        const project = String(body.project || '').trim().slice(0, 80);
        let url = String(body.url || '').trim().slice(0, 300);
        const slug = String(body.slug || '').trim();
        const name = String(body.name || '').trim().slice(0, 120);
        if (!project || !slug) { res.status(400).json({ error: 'project and playlist required' }); return; }
        if (url && !/^https?:\/\//i.test(url)) url = 'https://' + url;
        const dupe = list.find(a => a.slug === slug && String(a.project).toLowerCase() === project.toLowerCase());
        if (dupe) { res.status(200).json({ ok: true, dupe: true, assignments: list }); return; }
        const token = 'ft' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
        list.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), project, url, slug, name, token, created: new Date().toISOString() });
        await writeJson(path, { assignments: list });
        if (body.h) {
          const idx = await readJson('feed-tokens.json', {});
          idx[token] = { h: String(body.h), slug, project };
          await writeJson('feed-tokens.json', idx);
        }
        res.status(200).json({ ok: true, assignments: list });
        return;
      }
      if (body.action === 'remove') {
        const gone = list.find(a => a.id === String(body.id || ''));
        const next = list.filter(a => a.id !== String(body.id || ''));
        await writeJson(path, { assignments: next });
        if (gone && gone.token) {
          const idx = await readJson('feed-tokens.json', {});
          if (idx && idx[gone.token]) { delete idx[gone.token]; await writeJson('feed-tokens.json', idx); }
        }
        res.status(200).json({ ok: true, assignments: next });
        return;
      }
      res.status(400).json({ error: 'unknown action' });
      return;
    }
    res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    res.status(500).json({ error: 'assign failed' });
  }
}
