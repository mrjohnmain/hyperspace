/**
 * Remembers what a page looks like from outside: its title, summary, logo and door colours.
 * Doors then dress themselves straight away on later visits, with no requests. Logos are kept
 * once however many pages share them, and the oldest entries make way when space runs out.
 */
import type { KeyValueStore } from '../app/bookmarkStore';
import { pageKey } from './proxyUrl';

const STORAGE_KEY = 'vr-browser.page-info';
const FRESH_MS = 7 * 24 * 60 * 60 * 1000;
/** A failed lookup is retried sooner, since the site may just have been down. */
const FAILURE_FRESH_MS = 60 * 60 * 1000;
/** Local storage usually allows about 5MB, shared with the bookmarks. */
const MAX_CHARS = 3_000_000;
const SAVE_DELAY_MS = 250;

/** How a cabin's door is dressed, without having to load the site. */
export interface DoorLook {
  background: string;
  color: string;
  font: string;
  fontWeight: number;
  accent: string;
  pageBackground: string;
}

export interface PageInfo {
  title?: string;
  description?: string;
  /** An image URL, usually a data URL so that it needs no request. */
  logoSrc?: string;
  logoBackground?: string;
  look?: DoorLook;
}

interface StoredEntry extends Omit<PageInfo, 'logoSrc'> {
  at: number;
  /** Key into the logo table. */
  logo?: string;
  failed?: boolean;
}

interface Stored {
  entries: Record<string, StoredEntry>;
  logos: Record<string, string>;
}

export class PageInfoCache {
  private data: Stored = { entries: {}, logos: {} };
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly storage: KeyValueStore | null,
    private readonly now: () => number = Date.now,
  ) {
    try {
      const raw = storage?.getItem(STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as Partial<Stored>) : null;
      if (parsed?.entries && parsed.logos) this.data = { entries: parsed.entries, logos: parsed.logos };
    } catch {
      // A corrupt cache only costs some requests.
    }
  }

  /** What's known about a page. `failed` means it was tried recently and shouldn't be yet. */
  get(url: string): (PageInfo & { failed?: boolean }) | null {
    const entry = this.data.entries[pageKey(url)];
    if (!entry) return null;
    if (this.now() - entry.at > (entry.failed ? FAILURE_FRESH_MS : FRESH_MS)) return null;
    const { at: _at, logo, ...info } = entry;
    const logoSrc = logo ? this.data.logos[logo] : undefined;
    return { ...info, ...(logoSrc ? { logoSrc } : {}) };
  }

  set(url: string, info: PageInfo): void {
    const { logoSrc, ...rest } = info;
    const entry: StoredEntry = { ...rest, at: this.now() };
    if (logoSrc) {
      // Identical logos share a slot, which is the usual case for pages of one site.
      entry.logo = logoSrc.length < 200 ? logoSrc : `${logoSrc.length}:${logoSrc.slice(-120)}`;
      this.data.logos[entry.logo] = logoSrc;
    }
    this.data.entries[pageKey(url)] = entry;
    this.scheduleSave();
  }

  markFailed(url: string): void {
    this.data.entries[pageKey(url)] = { at: this.now(), failed: true };
    this.scheduleSave();
  }

  clear(): void {
    this.data = { entries: {}, logos: {} };
    this.flush();
  }

  private scheduleSave(): void {
    this.timer ??= setTimeout(() => this.flush(), SAVE_DELAY_MS);
  }

  /** Saves now rather than shortly, as when the page is going away. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    let text = this.fitted();
    for (;;) {
      try {
        this.storage?.setItem(STORAGE_KEY, text);
        return;
      } catch {
        // Over quota despite the budget: other data is using the space, so shrink further.
        if (!this.evictOldest()) return;
        text = JSON.stringify(this.data);
      }
    }
  }

  private fitted(): string {
    let text = JSON.stringify(this.data);
    while (text.length > MAX_CHARS && this.evictOldest()) text = JSON.stringify(this.data);
    return text;
  }

  private evictOldest(): boolean {
    const keys = Object.keys(this.data.entries);
    if (!keys.length) return false;
    const oldest = keys.reduce((a, b) => (this.data.entries[a].at <= this.data.entries[b].at ? a : b));
    const logo = this.data.entries[oldest].logo;
    delete this.data.entries[oldest];
    if (logo && !Object.values(this.data.entries).some((e) => e.logo === logo)) delete this.data.logos[logo];
    return true;
  }
}
