// Tiny fixed-pathname JSON store on Vercel Blob (shared by the API routes).
// If no Blob store is connected yet, reads return the fallback and writes
// report { stored:false } so the app still runs for searching and playing;
// stables just will not persist until a store is connected.
import { put, get, list } from '@vercel/blob';

export async function readJsonWithStatus(pathname, fallback) {
  try {
    const result = await get(pathname, { access: 'private' });
    // A missing file is a normal empty state. Any other non-200 (for
    // example a usage-limit refusal) is storage being unavailable, and
    // callers that show a library must be able to say so instead of
    // pretending the library is empty.
    if (!result || result.statusCode === 404) return { ok: true, found: false, value: fallback };
    if (result.statusCode !== 200 || !result.stream) return { ok: false, found: false, value: fallback };
    const text = await new Response(result.stream).text();
    return { ok: true, found: true, value: JSON.parse(text) };
  } catch (e) {
    return { ok: false, found: false, value: fallback };
  }
}

export async function readJson(pathname, fallback) {
  return (await readJsonWithStatus(pathname, fallback)).value;
}

export async function listPaths(prefix) {
  try {
    const r = await list({ prefix, limit: 1000 });
    return (r.blobs || []).map(b => b.pathname);
  } catch (e) {
    return [];
  }
}

export async function writeJson(pathname, data) {
  try {
    await put(pathname, JSON.stringify(data), {
      access: 'private',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json',
    });
    return true;
  } catch (e) {
    return false;
  }
}
