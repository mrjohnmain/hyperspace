const PROXY_PATH = '/api/fetch';

/** The same-origin URL for a remote resource. data: URLs are returned unchanged. */
export function proxied(url: string): string {
  if (url.startsWith('data:')) return url;
  return `${PROXY_PATH}?url=${encodeURIComponent(url)}`;
}

/** The remote URL behind a proxied URL, or the input unchanged when it is not proxied. */
export function unproxied(url: string): string {
  const at = url.indexOf(`${PROXY_PATH}?url=`);
  if (at < 0) return url;
  return decodeURIComponent(url.slice(at + PROXY_PATH.length + '?url='.length));
}

/** Normalises for comparing pages: drops the fragment. */
export function pageKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href;
  } catch {
    return url;
  }
}
