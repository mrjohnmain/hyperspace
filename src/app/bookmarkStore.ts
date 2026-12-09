/** The bookmark list. It starts from the bookmarks file; once edited, local storage holds it. */
import { parseBookmarks, type Bookmark } from './bookmarks';

const LIST_KEY = 'vr-browser.bookmark-list';
/** Older versions stored only the sites added on top of the file. */
const LEGACY_ADDED_KEY = 'vr-browser.bookmarks';

/** The part of Storage used here, so that tests can pass a stand-in. */
export type KeyValueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Turns what someone typed into a web address, adding https:// if needed. Null if it can't be one. */
export function normalizeSiteInput(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/:]+:\d+(\/|$)/.test(text);
  try {
    const url = new URL(hasScheme ? text : `https://${text}`);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    // A bare word is a typo rather than a site, except for a local address.
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
    return url.href;
  } catch {
    return null;
  }
}

/** The file's bookmarks followed by the user's, without repeats. */
export function mergeBookmarks(base: readonly Bookmark[], added: readonly Bookmark[]): Bookmark[] {
  const seen = new Set(base.map((b) => b.url));
  return [...base, ...added.filter((b) => !seen.has(b.url))];
}

/** Where a signed-in person's list lives instead of this browser: their account on the server. */
export interface AccountBookmarks {
  /** The list as the account has it. */
  initial: readonly Bookmark[];
  /** Keeps a changed list. Saving is the account's business, and is taken to succeed. */
  save(list: readonly Bookmark[]): void;
}

export class BookmarkStore {
  private items: Bookmark[];

  /**
   * With `account`, the list is the account's, and this browser's own list is left as it was, for
   * whenever no one is signed in.
   */
  constructor(
    private readonly storage: KeyValueStore | null,
    private readonly fileBookmarks: readonly Bookmark[] = [],
    private readonly account?: AccountBookmarks,
  ) {
    this.items = account ? [...account.initial] : this.read();
  }

  private parsed(key: string): Bookmark[] | null {
    try {
      const raw = this.storage?.getItem(key);
      return raw ? parseBookmarks(JSON.parse(raw)).bookmarks : null;
    } catch {
      // Unreadable or corrupt storage shouldn't stop the app from starting.
      return null;
    }
  }

  private read(): Bookmark[] {
    return this.parsed(LIST_KEY) ?? mergeBookmarks(this.fileBookmarks, this.parsed(LEGACY_ADDED_KEY) ?? []);
  }

  private write(): boolean {
    if (this.account) {
      this.account.save(this.items);
      return true;
    }
    try {
      this.storage?.setItem(LIST_KEY, JSON.stringify(this.items));
      return !!this.storage;
    } catch {
      return false;
    }
  }

  get list(): readonly Bookmark[] {
    return this.items;
  }

  has(url: string): boolean {
    return this.items.some((item) => item.url === url);
  }

  /** Adds a site. Returns whether it will still be there next time. */
  add(bookmark: Bookmark): boolean {
    this.items = [...this.items, bookmark];
    return this.write();
  }

  /**
   * Replaces a site's details, keeping its place in the list. Whether it's shared stays as it was
   * unless `next` says otherwise, as editing a name or address isn't about sharing.
   */
  update(url: string, next: Bookmark): boolean {
    this.items = this.items.map((item) => (item.url === url ? { ...next, ...(next.shared === undefined && item.shared ? { shared: true } : {}) } : item));
    return this.write();
  }

  /** Marks a site as shared with friends, or not. False if there's no such site or it can't be kept. */
  setShared(url: string, shared: boolean): boolean {
    if (!this.has(url)) return false;
    this.items = this.items.map((item) => {
      if (item.url !== url) return item;
      const { shared: _old, ...rest } = item;
      return shared ? { ...rest, shared: true } : rest;
    });
    return this.write();
  }

  remove(url: string): boolean {
    this.items = this.items.filter((item) => item.url !== url);
    return this.write();
  }

  /** Shifts a site up (-1) or down (+1) the list. Does nothing at either end. */
  move(url: string, delta: -1 | 1): boolean {
    const from = this.items.findIndex((item) => item.url === url);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= this.items.length) return false;
    const items = [...this.items];
    [items[from], items[to]] = [items[to], items[from]];
    this.items = items;
    return this.write();
  }

  /** Forgets every edit, going back to the bookmarks file. */
  reset(): void {
    if (this.account) {
      this.items = [...this.fileBookmarks];
      this.account.save(this.items);
      return;
    }
    try {
      this.storage?.removeItem(LIST_KEY);
      this.storage?.removeItem(LEGACY_ADDED_KEY);
    } catch {
      // Nothing more can be done, and the list in use is still reset.
    }
    this.items = [...this.fileBookmarks];
  }
}

/** The usable local storage, or null where the browser denies access to it. */
export function browserStorage(): KeyValueStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
