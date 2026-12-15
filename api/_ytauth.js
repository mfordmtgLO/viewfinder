// Shared helper for YouTube Sync: normalize any stored yt-auth.json
// shape (legacy single sign-in or the multi-channel connections map)
// into { connections: { [channelId]: {refreshToken, channelId, channelTitle, connectedAt} } }.
export function normalizeAuth(raw) {
  if (!raw) return { connections: {} };
  if (raw.connections && typeof raw.connections === 'object') return { connections: raw.connections };
  if (raw.refreshToken) {
    const id = raw.channelId || 'default';
    return { connections: { [id]: { refreshToken: raw.refreshToken, channelId: raw.channelId || '', channelTitle: raw.channelTitle || '', connectedAt: raw.connectedAt || '' } } };
  }
  return { connections: {} };
}
