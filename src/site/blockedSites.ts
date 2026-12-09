/**
 * Sites that turn HyperSpace away with 403 Forbidden, as some do to anything that isn't a person's
 * own browser. They get no cabin. It's remembered for a day, so that on the next visit there's
 * simply no cabin rather than one that appears and goes; after that the site is tried again, in
 * case it has relented.
 */
import type { KeyValueStore } from '../app/bookmarkStore';

const STORAGE_KEY = 'vr-browser.blocked-sites';
export const BLOCKED_FRESH_MS = 24 * 60 * 60 * 1000;
/** The status a refusing site answers with. */
export const REFUSED_STATUS = 403;

export class BlockedSites {
  private entries: Record<string, number>;

  constructor(
    private readonly storage: KeyValueStore | null,
    private readonly now: () => number = Date.now,
  ) {
    this.entries = this.read();
  }

  private read(): Record<string, number> {
    try {
      const parsed = JSON.parse(this.storage?.getItem(STORAGE_KEY) ?? '{}') as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      return Object.fromEntries(Object.entries(parsed).filter(([, at]) => typeof at === 'number')) as Record<string, number>;
    } catch {
      return {};
    }
  }

  private write(): void {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.entries));
    } catch {
      // Not remembered, then: the site is just tried again next time.
    }
  }

  /** Whether the site is known to refuse us, as of the last day. */
  has(url: string): boolean {
    const at = this.entries[url];
    return at !== undefined && this.now() - at < BLOCKED_FRESH_MS;
  }

  add(url: string): void {
    this.entries[url] = this.now();
    this.write();
  }

  /** Forgets one site, as when it lets us in after all. */
  delete(url: string): void {
    if (!(url in this.entries)) return;
    delete this.entries[url];
    this.write();
  }

  /** Forgets them all, to try every site again. */
  clear(): void {
    this.entries = {};
    this.write();
  }
}
