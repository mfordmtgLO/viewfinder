// Tiny fixed-pathname JSON store on Vercel Blob (shared by the API routes).
// If no Blob store is connected yet, reads return the fallback and writes
// report { stored:false } so the app still runs for searching and playing;
// stables just will not persist until a store is connected.
import { put, get, list } from '@vercel/blob';

export async function readJson(pathname, fallback) {
  try {
    const result = await get(pathname, { access: 'private' });
    if (!result || result.statusCode !== 200 || !result.stream) return fallback;
    const text = await new Response(result.stream).text();
    return JSON.parse(text);
  } catch (e) {
    return fallback;
  }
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
