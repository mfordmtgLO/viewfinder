// One standard video shape everywhere in Viewfinder:
// { title, provider, id, watch, embed, url, thumb }
// Every video always carries every form a player might eat (id, watch link,
// embed link), so any receiving site can take whichever it needs.

export function ytVideo(id, title, thumb, kind) {
  const t = thumb || ('https://i.ytimg.com/vi/' + id + '/hqdefault.jpg');
  return {
    title: String(title || 'YouTube video').slice(0, 200),
    provider: 'youtube',
    kind: kind === 'song' ? 'song' : 'video',
    id: String(id),
    watch: 'https://www.youtube.com/watch?v=' + id,
    embed: 'https://www.youtube.com/embed/' + id,
    url: 'https://www.youtube.com/watch?v=' + id,
    thumb: t,
    cover: t,
  };
}

export function parseVideoUrl(raw, title) {
  const url = String(raw || '').trim();
  if (!/^https?:\/\/\S+$/i.test(url)) return null;
  let m = url.match(/(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{6,})/i);
  if (m) return ytVideo(m[1], title);
  m = url.match(/open\.spotify\.com\/(track|album|playlist)\/([\w]+)/i);
  if (m) {
    return {
      title: String(title || 'Spotify track').slice(0, 200),
      provider: 'spotify', kind: 'song', id: m[2],
      watch: url,
      embed: 'https://open.spotify.com/embed/' + m[1].toLowerCase() + '/' + m[2],
      url: url, thumb: '', cover: '',
    };
  }
  m = url.match(/soundcloud\.com\/([\w-]+\/[\w-]+)/i);
  if (m) {
    return {
      title: String(title || 'SoundCloud track').slice(0, 200),
      provider: 'soundcloud', kind: 'song', id: m[1],
      watch: url,
      embed: 'https://w.soundcloud.com/player/?url=' + encodeURIComponent(url),
      url: url, thumb: '', cover: '',
    };
  }
  if (/\.(mp3|m4a|ogg|wav)(\?|#|$)/i.test(url)) {
    const am = url.match(/archive\.org\/download\/([^/]+)\//i);
    const cov = am ? 'https://archive.org/services/img/' + am[1] : '';
    return {
      title: String(title || 'Audio track').slice(0, 200),
      provider: 'audio', kind: 'song', id: '',
      watch: url, embed: null, url: url, thumb: cov, cover: cov,
    };
  }
  m = url.match(/instagram\.com\/(reel|p|tv)\/([\w-]+)/i);
  if (m) {
    const kind = m[1].toLowerCase() === 'tv' ? 'tv' : (m[1].toLowerCase() === 'p' ? 'p' : 'reel');
    return {
      title: String(title || 'Instagram video').slice(0, 200),
      provider: 'instagram',
      kind: 'video',
      id: m[2],
      watch: url,
      embed: 'https://www.instagram.com/' + kind + '/' + m[2] + '/embed',
      url: url,
      thumb: '',
      cover: '',
    };
  }
  // Any other web link: kept as-is; embed is null (the UI shows an
  // "open it" card, because most web players cannot be iframed blind).
  return {
    title: String(title || 'Web video').slice(0, 200),
    provider: 'web',
    kind: 'video',
    id: '',
    watch: url,
    embed: null,
    url: url,
    thumb: '',
    cover: '',
  };
}

export function cleanVideo(v, titleHint) {
  if (!v || typeof v !== 'object') return null;
  if (v.provider === 'youtube' && v.id) return ytVideo(v.id, v.title || titleHint, v.thumb || v.cover, v.kind);
  if (v.url) return parseVideoUrl(v.url, v.title || titleHint);
  if (v.watch) return parseVideoUrl(v.watch, v.title || titleHint);
  return null;
}

export function slugify(s, fallback) {
  const out = String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return out || fallback;
}
