// Household registry for Viewfinder — the same setup as MyMealPlanner and
// the health tracker. A household is identified by an 8-character code
// carried in the app link (?h=<code>). Whoever opens a link with the code
// joins that household: same stables, same playlists, same welcome names.
// The code is also the data namespace: a household's stables, playlists
// and outputs live under viewfinder/h-<code>/, apart from everyone else's.
// Family tool: the code personalizes and separates, it is not a lock —
// endpoints answer with or without one (no code = the shared default
// namespace), exactly as Mike ruled for this app.
import { readJson } from './_blob.js';

export const CODE_RE = /^[a-z0-9]{6,10}$/;
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function genCode() {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

export function configPath(code) {
  return 'viewfinder-house-' + code + '.json';
}

export async function getHousehold(code) {
  if (!code || typeof code !== 'string' || !CODE_RE.test(code)) return null;
  const cfg = await readJson(configPath(code), null);
  if (!cfg || !Array.isArray(cfg.people) || !cfg.people.length) return null;
  return { code, people: cfg.people.slice(0, 2), created: cfg.created || null };
}

export function cleanName(v, max) {
  if (typeof v !== 'string') return '';
  return v.replace(/[<>"']/g, '').trim().slice(0, max);
}

// Storage namespace prefix for a request's household code (query or body).
export function nsPrefix(h) {
  return (typeof h === 'string' && CODE_RE.test(h)) ? 'viewfinder/h-' + h + '/' : 'viewfinder/';
}
