import { readJson, writeJson } from './_blob.js';
import { nsPrefix } from './_households.js';
import { normalizeAuth } from './_ytauth.js';

// Google sign-in for YouTube Sync (read-only). A household can connect
// MORE THAN ONE channel (e.g. a work channel and a play channel); each
// connection is stored under its channel id in yt-auth.json's
// connections map, with its own refresh token.
// GET  /api/yt-auth?h=<code>           -> bounce to Google's consent screen
// GET  /api/yt-auth?code=..&state=<h>  -> exchange code, store that channel's sign-in, bounce home
// POST {action:"status", h}            -> { connected, connections:[{channelId, channelTitle, lastSyncAt}], configured }
// POST {action:"disconnect", h, channelId?} -> removes that channel's sign-in (all of them when no channelId)
// Client id/secret live in Vercel env vars, never in code.
const ORIGIN = 'https://viewfinder-theta.vercel.app';
const REDIRECT = ORIGIN + '/api/yt-auth';
const SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  const cid = process.env.GOOGLE_OAUTH_CLIENT_ID || '';
  const secret = process.env.GOOGLE_OAUTH_CLIENT_SECRET || '';
  if (req.method === 'POST') {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const prefix = nsPrefix(body.h);
    if (body.action === 'status') {
      const auth = normalizeAuth(await readJson(prefix + 'yt-auth.json', null));
      const connections = [];
      for (const c of Object.values(auth.connections)) {
        if (!c || !c.refreshToken) continue;
        let lastSyncAt = null;
        const reg = await readJson(prefix + 'yt-sync-' + (c.channelId || 'default') + '.json', null);
        if (reg && reg.lastSyncAt) lastSyncAt = reg.lastSyncAt;
        else {
          const legacy = await readJson(prefix + 'yt-sync.json', null);
          if (legacy && legacy.channelId === c.channelId) lastSyncAt = legacy.lastSyncAt || null;
        }
        connections.push({ channelId: c.channelId || '', channelTitle: c.channelTitle || '', connectedAt: c.connectedAt || '', lastSyncAt });
      }
      const lastSyncAt = connections.reduce((m, c) => (c.lastSyncAt && (!m || c.lastSyncAt > m) ? c.lastSyncAt : m), null);
      res.status(200).json({ connected: connections.length > 0, connections, channelTitle: connections.length ? connections[0].channelTitle : '', lastSyncAt, configured: !!(cid && secret) });
      return;
    }
    if (body.action === 'disconnect') {
      const auth = normalizeAuth(await readJson(prefix + 'yt-auth.json', null));
      if (body.channelId) delete auth.connections[body.channelId];
      else auth.connections = {};
      await writeJson(prefix + 'yt-auth.json', auth);
      res.status(200).json({ ok: true });
      return;
    }
    res.status(400).json({ error: 'unknown action' });
    return;
  }
  if (req.method === 'GET') {
    if (req.query && req.query.code) {
      const h = String(req.query.state || '');
      if (!cid || !secret) { res.status(500).send('Google sign-in is not configured on the server yet.'); return; }
      try {
        const tr = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: String(req.query.code), client_id: cid, client_secret: secret, redirect_uri: REDIRECT, grant_type: 'authorization_code' }) });
        const tj = await tr.json();
        if (!tj.refresh_token) { res.redirect(302, ORIGIN + '/?h=' + encodeURIComponent(h) + '&ytconnected=err'); return; }
        let channelTitle = '', channelId = '';
        try {
          const cr = await fetch('https://www.googleapis.com/youtube/v3/channels?mine=true&part=snippet', { headers: { Authorization: 'Bearer ' + tj.access_token } });
          const cj = await cr.json();
          const it = (cj.items || [])[0] || {};
          channelId = it.id || ''; channelTitle = (it.snippet || {}).title || '';
        } catch (e) {}
        const prefix = nsPrefix(h);
        const auth = normalizeAuth(await readJson(prefix + 'yt-auth.json', null));
        const key = channelId || 'default';
        auth.connections[key] = { refreshToken: tj.refresh_token, channelId, channelTitle, connectedAt: new Date().toISOString() };
        await writeJson(prefix + 'yt-auth.json', auth);
        res.redirect(302, ORIGIN + '/?h=' + encodeURIComponent(h) + '&ytconnected=1');
        return;
      } catch (e) {
        res.redirect(302, ORIGIN + '/?h=' + encodeURIComponent(h) + '&ytconnected=err');
        return;
      }
    }
    const h = String((req.query && req.query.h) || '');
    if (!cid || !secret) {
      res.status(200);
      res.setHeader('Content-Type', 'text/html');
      res.send('<html><body style="font-family:sans-serif;padding:24px"><h2>Google sign-in is not set up yet</h2><p>The server is missing its Google OAuth client settings. Once those are added in the Vercel project settings, this will take you to Google.</p><p><a href="' + ORIGIN + '/?h=' + encodeURIComponent(h) + '">Back to Fetch Player</a></p></body></html>');
      return;
    }
    const url = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=' + encodeURIComponent(cid) + '&redirect_uri=' + encodeURIComponent(REDIRECT) + '&response_type=code&scope=' + encodeURIComponent(SCOPE) + '&access_type=offline&prompt=select_account%20consent&state=' + encodeURIComponent(h);
    res.redirect(302, url);
    return;
  }
  res.status(405).json({ error: 'method not allowed' });
}
