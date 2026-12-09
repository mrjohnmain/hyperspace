/** Loading and validating the JSON bookmark list. */

export interface Bookmark {
  url: string;
  /** Shown until the site's own title has loaded. Defaults to the hostname. */
  title: string;
  /** The person chose this name, so it stays on the door instead of the site's own title. */
  custom?: boolean;
  /** Friends can see it, when the owner shares only chosen bookmarks. */
  shared?: boolean;
}

/** Validates a parsed JSON value, skipping unusable entries rather than failing outright. */
export function parseBookmarks(data: unknown): { bookmarks: Bookmark[]; rejected: number } {
  if (!Array.isArray(data)) throw new Error('Bookmarks must be a JSON array');
  const bookmarks: Bookmark[] = [];
  const seen = new Set<string>();
  let rejected = 0;
  for (const entry of data) {
    const raw = typeof entry === 'string' ? entry : (entry as { url?: unknown })?.url;
    let url: URL | null = null;
    try {
      url = typeof raw === 'string' ? new URL(raw) : null;
    } catch {
      url = null;
    }
    if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:') || seen.has(url.href)) {
      rejected++;
      continue;
    }
    seen.add(url.href);
    const title = (entry as { title?: unknown })?.title;
    const custom = (entry as { custom?: unknown })?.custom === true;
    const shared = (entry as { shared?: unknown })?.shared === true;
    bookmarks.push({ url: url.href, title: typeof title === 'string' && title.trim() ? title.trim() : url.hostname, ...(custom ? { custom } : {}), ...(shared ? { shared } : {}) });
  }
  return { bookmarks, rejected };
}

export async function fetchBookmarks(path = '/bookmarks.json', fetchFn: typeof fetch = fetch.bind(globalThis)): Promise<Bookmark[]> {
  const response = await fetchFn(path);
  if (!response.ok) throw new Error(`Could not load ${path}: ${response.status}`);
  const { bookmarks, rejected } = parseBookmarks(await response.json());
  if (rejected) console.warn(`Ignored ${rejected} invalid or duplicate bookmark(s)`);
  return bookmarks;
}
