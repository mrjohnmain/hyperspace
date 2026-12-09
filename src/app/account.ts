/** Who's signed in, and keeping their bookmarks on the server. */
import { parseBookmarks, type Bookmark } from './bookmarks';

export interface AccountUser {
  name: string;
  email: string;
  /** Google's picture of them, if there is one. */
  picture?: string;
}

export interface Account {
  /** The server has sign-in set up, and won't serve sites to anyone who hasn't. */
  authRequired: boolean;
  user: AccountUser | null;
}

const NO_ACCOUNTS: Account = { authRequired: false, user: null };

/** Asks the server. One without accounts, or that can't be reached, is taken as open, as for local use. */
export async function fetchAccount(fetchFn: typeof fetch = fetch.bind(globalThis)): Promise<Account> {
  try {
    const response = await fetchFn('/api/me', { credentials: 'same-origin' });
    if (!response.ok) return NO_ACCOUNTS;
    const body = (await response.json()) as { authRequired?: unknown; user?: { name?: unknown; email?: unknown; picture?: unknown } | null };
    const user =
      body.user && typeof body.user.email === 'string'
        ? { name: String(body.user.name ?? body.user.email), email: body.user.email, ...(typeof body.user.picture === 'string' && body.user.picture ? { picture: body.user.picture } : {}) }
        : null;
    return { authRequired: body.authRequired === true, user };
  } catch {
    return NO_ACCOUNTS;
  }
}

/** The account's list, or null if it has never saved one, which is when the local one is brought in. */
export async function fetchAccountBookmarks(fetchFn: typeof fetch = fetch.bind(globalThis)): Promise<Bookmark[] | null> {
  const response = await fetchFn('/api/bookmarks', { credentials: 'same-origin' });
  if (!response.ok) throw new Error(`Could not load your bookmarks: ${response.status}`);
  const body = (await response.json()) as { bookmarks?: unknown };
  return Array.isArray(body.bookmarks) ? parseBookmarks(body.bookmarks).bookmarks : null;
}

export async function signOut(fetchFn: typeof fetch = fetch.bind(globalThis)): Promise<void> {
  await fetchFn('/auth/logout', { method: 'POST', credentials: 'same-origin' });
}

/** Edits come in runs, as when reordering, so saving waits for a pause. */
const SAVE_DELAY_MS = 600;
const RETRY_MS = [2000, 5000, 15000, 30000];

/**
 * Saves the list to the account: the latest version only, after a pause, trying again if the
 * server can't be reached. Whatever is waiting is sent as the page closes.
 */
export class AccountSaver {
  private pending: readonly Bookmark[] | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private saving = false;

  constructor(
    private readonly fetchFn: typeof fetch = fetch.bind(globalThis),
    private readonly onProblem: (message: string) => void = () => {},
  ) {}

  save(list: readonly Bookmark[]): void {
    this.pending = list;
    this.schedule(SAVE_DELAY_MS);
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.send(), ms);
  }

  private request(list: readonly Bookmark[], keepalive = false): Promise<Response> {
    return this.fetchFn('/api/bookmarks', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookmarks: list }),
      keepalive,
    });
  }

  private async send(): Promise<void> {
    this.timer = null;
    if (this.saving || !this.pending) return;
    const list = this.pending;
    this.pending = null;
    this.saving = true;
    try {
      const response = await this.request(list);
      if (response.status === 401) {
        this.onProblem('You have been signed out, so changes to your bookmarks can’t be saved. Reload to sign in again.');
        return;
      }
      if (!response.ok) throw new Error(String(response.status));
      this.failures = 0;
    } catch {
      // Unless something newer came along meanwhile, this one goes again.
      this.pending ??= list;
      const wait = RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)];
      if (this.failures === 1) this.onProblem('Your bookmarks couldn’t be saved; trying again.');
      this.failures++;
      this.schedule(wait);
      return;
    } finally {
      this.saving = false;
    }
    if (this.pending) this.schedule(SAVE_DELAY_MS);
  }

  /** Sends anything waiting now, for when the page is going away. */
  flush(): void {
    if (!this.pending) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    void this.request(this.pending, true).catch(() => {});
    this.pending = null;
  }

  get hasPending(): boolean {
    return !!this.pending || this.saving;
  }
}
