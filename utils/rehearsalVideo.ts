/** Keep external references usable even when the provider disables embedding. */
export function getRehearsalVideo(raw: string) {
  let url: URL;
  try {
    const input = raw.trim();
    url = new URL(/^(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)\//i.test(input) ? 'https://' + input : input);
  } catch {
    return null;
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const path = url.pathname;
  let id: string | null = null;
  if (host === 'youtu.be') id = path.slice(1);
  if (['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'].includes(host)) {
    id = path === '/watch' ? url.searchParams.get('v') : path.match(/^\/(?:embed|shorts|live|v)\/([^/]+)\/?$/)?.[1] ?? null;
  }
  const time = url.searchParams.get('t') || url.searchParams.get('start') || new URLSearchParams(url.hash.slice(1)).get('t') || '';
  const parts = time.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  const seconds = /^\d+$/.test(time) ? Number(time) : parts ? Number(parts[1] || 0) * 3600 + Number(parts[2] || 0) * 60 + Number(parts[3] || 0) : 0;
  const embed = id && /^[\w-]{11}$/.test(id) ? new URL('https://www.youtube.com/embed/' + id) : null;
  if (embed) {
    embed.searchParams.set('playsinline', '1');
    embed.searchParams.set('autoplay', '1');
    if (seconds > 0 && Number.isSafeInteger(seconds)) embed.searchParams.set('start', String(seconds));
  }
  return { href: url.href, embed: embed?.href, nativeVideo: url.protocol === 'https:' && /\.(?:mp4|webm|m4v)$/i.test(path) };
}
