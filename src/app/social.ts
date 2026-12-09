/**
 * Friends, feeds and settings: a client for the server's routes, and the state the panel and the
 * world are drawn from. Without an account, feeds and the environment are kept in this browser
 * instead; friends and sharing need one.
 */
import { parseBookmarks, type Bookmark } from './bookmarks';
import { normalizeSiteInput, type KeyValueStore } from './bookmarkStore';

export type ShareMode = 'all' | 'chosen';
export const SHARE_MODES: readonly ShareMode[] = ['all', 'chosen'];

export interface SocialSettings {
  /** The landscape's name, or null when none has been chosen. */
  environment: string | null;
  shareMode: ShareMode;
  /** How the cabins stand, 'scattered' or 'wheel', when the account says. */
  layout?: string;
  /** How many trees stand about, 0 (none) to 4 (dense), when known. 2 is as it always was. */
  treeDensity?: number;
}

export const TREE_DENSITIES = [0, 1, 2, 3, 4] as const;
export const DEFAULT_TREE_DENSITY = 2;
export const TREE_DENSITY_LABELS = ['None', 'Sparse', 'Some', 'Many', 'Dense'] as const;
export const isTreeDensity = (value: unknown): value is number => (TREE_DENSITIES as readonly unknown[]).includes(value);

export interface Feed {
  /** The server's id, or the address itself for a feed kept in this browser. */
  id: string;
  url: string;
  title: string;
}

export interface FeedItem {
  title: string;
  url: string;
  published?: string;
}

export interface FeedContent {
  title: string;
  siteUrl: string;
  items: FeedItem[];
}

export interface Friend {
  id: number;
  name: string;
  email: string;
  picture?: string;
}

export interface SentInvite {
  id: number;
  email: string;
  createdAt: string;
}

export interface ReceivedInvite {
  id: number;
  fromName: string;
  fromEmail: string;
  createdAt: string;
}

export interface FriendsList {
  friends: Friend[];
  sent: SentInvite[];
  received: ReceivedInvite[];
}

export interface FriendBookmarks {
  name: string;
  shareMode: ShareMode;
  bookmarks: Bookmark[];
}

export interface Me {
  authRequired: boolean;
  user: { name: string; email: string; picture?: string } | null;
  settings?: SocialSettings;
}

/** What each call is for, which decides how its failures are put to the person. */
export type SocialAction =
  | 'me'
  | 'settings'
  | 'bookmarks'
  | 'feed'
  | 'feeds'
  | 'addFeed'
  | 'removeFeed'
  | 'friends'
  | 'invite'
  | 'accept'
  | 'removeInvite'
  | 'unfriend'
  | 'friendBookmarks'
  | 'profile'
  | 'deleteAccount';

/** A failed call, with a message fit to show. `status` is 0 when the server couldn't be reached. */
export class SocialError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly action: SocialAction,
  ) {
    super(message);
    this.name = 'SocialError';
  }
}

const NO_ACCOUNTS_MESSAGE = 'Accounts are not set up on this server';

/** Ends with a full stop, as the server's own messages don't. */
const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** A message for the person, from what was being done and how the server answered. */
export function describeFailure(action: SocialAction, status: number, serverMessage?: string): string {
  const server = serverMessage?.trim() ? sentence(serverMessage.trim()) : undefined;
  if (status === 0) return 'Couldn’t reach the server. Check your connection and try again.';
  if (status === 401) return 'You’ve been signed out. Reload the page to sign in again.';
  if (status === 404 && serverMessage === NO_ACCOUNTS_MESSAGE) return 'This server doesn’t have accounts, so friends and sharing aren’t available.';
  switch (action) {
    case 'invite':
      if (status === 400) return server ?? 'That isn’t an email address that can be invited.';
      if (status === 409) return /already friends/i.test(serverMessage ?? '') ? 'You’re already friends with them.' : 'That invitation has just changed. Try again.';
      if (status === 429) return 'You’ve sent as many invitations as you can today. Try again tomorrow.';
      if (status === 502) return 'The invitation email couldn’t be sent. Try again later.';
      break;
    case 'accept':
      if (status === 404) return 'That invitation is no longer there; it may have been cancelled.';
      if (status === 410) return 'That invitation has expired. Ask them to send a new one.';
      break;
    case 'removeInvite':
      if (status === 404) return 'That invitation is no longer there.';
      break;
    case 'unfriend':
    case 'friendBookmarks':
      if (status === 404) return 'You’re no longer friends with them.';
      break;
    case 'feed':
    case 'addFeed': {
      if (status === 409) {
        const most = /at most (\d+)/i.exec(serverMessage ?? '')?.[1] ?? '20';
        return `You can have at most ${most} feeds. Remove one to add another.`;
      }
      if (status === 422) return server ?? 'That address isn’t an RSS or Atom feed.';
      if (status === 429) return 'Too many feeds and pages are being read at once. Wait a moment and try again.';
      if (status === 400 || status === 403 || status === 502) return server ?? 'Couldn’t read that feed. Check the address, or try again later.';
      break;
    }
    case 'removeFeed':
      if (status === 404) return 'That feed was already removed.';
      break;
    case 'settings':
      if (status === 400) return 'The server doesn’t know that setting.';
      break;
    case 'profile':
      if (status === 400) return server ?? 'That name can’t be used.';
      break;
    case 'deleteAccount':
      if (status === 400) return server ?? 'Confirm with your email address to delete your account.';
      break;
    default:
      break;
  }
  if (status === 403) return 'The server refused that. Reload the page and try again.';
  if (status === 413) return 'That’s more than can be saved.';
  if (status === 429) return 'Too many changes at once. Wait a moment and try again.';
  if (status >= 500) return 'Something went wrong on the server. Try again later.';
  return server ?? `The server answered ${status}.`;
}

const str = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);
const num = (value: unknown): number => (typeof value === 'number' ? value : Number(value));
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});

function parseSettings(value: unknown): SocialSettings {
  const data = record(value);
  return {
    environment: typeof data.environment === 'string' ? data.environment : null,
    shareMode: data.shareMode === 'all' ? 'all' : 'chosen',
    ...(typeof data.layout === 'string' && data.layout ? { layout: data.layout } : {}),
    ...(isTreeDensity(data.treeDensity) ? { treeDensity: data.treeDensity } : {}),
  };
}

function parseFeed(value: unknown): Feed {
  const data = record(value);
  return { id: String(data.id), url: str(data.url), title: str(data.title) || str(data.url) };
}

function parseFeedContent(value: unknown): FeedContent {
  const data = record(value);
  return {
    title: str(data.title),
    siteUrl: str(data.siteUrl),
    items: list(data.items)
      .map(record)
      .filter((item) => typeof item.url === 'string')
      .map((item) => ({ title: str(item.title) || str(item.url), url: str(item.url), ...(typeof item.published === 'string' ? { published: item.published } : {}) })),
  };
}

function parseFriend(value: unknown): Friend {
  const data = record(value);
  return { id: num(data.id), name: str(data.name) || str(data.email), email: str(data.email), ...(typeof data.picture === 'string' && data.picture ? { picture: data.picture } : {}) };
}

function parseFriends(value: unknown): FriendsList {
  const data = record(value);
  return {
    friends: list(data.friends).map(parseFriend),
    sent: list(data.sent).map(record).map((invite) => ({ id: num(invite.id), email: str(invite.email), createdAt: str(invite.createdAt) })),
    received: list(data.received)
      .map(record)
      .map((invite) => ({ id: num(invite.id), fromName: str(invite.fromName) || str(invite.fromEmail), fromEmail: str(invite.fromEmail), createdAt: str(invite.createdAt) })),
  };
}

/** The server's routes for friends, feeds and settings. Every failure is a SocialError. */
export class SocialClient {
  constructor(private readonly fetchFn: typeof fetch = (...args) => fetch(...args)) {}

  private async call(action: SocialAction, path: string, method = 'GET', body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchFn(path, {
        method,
        credentials: 'same-origin',
        ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      });
    } catch {
      throw new SocialError(describeFailure(action, 0), 0, action);
    }
    if (!response.ok) {
      let serverMessage: string | undefined;
      try {
        serverMessage = str(record(await response.json()).error) || undefined;
      } catch {
        // Not JSON: the status will have to do.
      }
      throw new SocialError(describeFailure(action, response.status, serverMessage), response.status, action);
    }
    if (response.status === 204) return null;
    try {
      return await response.json();
    } catch {
      throw new SocialError('The server’s answer couldn’t be read. Try again later.', response.status, action);
    }
  }

  async me(): Promise<Me> {
    const data = record(await this.call('me', '/api/me'));
    const user = record(data.user);
    return {
      authRequired: data.authRequired === true,
      user: typeof user.email === 'string' ? { name: str(user.name) || user.email, email: user.email, ...(typeof user.picture === 'string' ? { picture: user.picture } : {}) } : null,
      ...(data.settings ? { settings: parseSettings(data.settings) } : {}),
    };
  }

  async settings(): Promise<SocialSettings> {
    return parseSettings(await this.call('settings', '/api/settings'));
  }

  async saveSettings(changes: Partial<SocialSettings>): Promise<SocialSettings> {
    const body: Record<string, string> = {};
    if (changes.environment) body.environment = changes.environment;
    if (changes.shareMode) body.shareMode = changes.shareMode;
    if (changes.layout) body.layout = changes.layout;
    const sent: Record<string, string | number> = body;
    if (changes.treeDensity !== undefined) sent.treeDensity = changes.treeDensity;
    return parseSettings(await this.call('settings', '/api/settings', 'PUT', sent));
  }

  /** Changes the name friends see. Resolves to the account as it now is. */
  async updateProfile(name: string): Promise<{ name: string; email: string; picture?: string }> {
    const user = record(record(await this.call('profile', '/api/profile', 'PUT', { name })).user);
    return { name: str(user.name, name), email: str(user.email), ...(typeof user.picture === 'string' && user.picture ? { picture: user.picture } : {}) };
  }

  /** Deletes the account and everything kept with it. `confirm` is its email address, or DELETE. */
  async deleteAccount(confirm: string): Promise<void> {
    await this.call('deleteAccount', '/api/account', 'DELETE', { confirm });
  }

  async bookmarks(): Promise<Bookmark[] | null> {
    const data = record(await this.call('bookmarks', '/api/bookmarks'));
    return Array.isArray(data.bookmarks) ? parseBookmarks(data.bookmarks).bookmarks : null;
  }

  async saveBookmarks(bookmarks: readonly Bookmark[]): Promise<Bookmark[]> {
    const data = record(await this.call('bookmarks', '/api/bookmarks', 'PUT', { bookmarks }));
    return parseBookmarks(list(data.bookmarks)).bookmarks;
  }

  /** Reads any feed, with or without an account. */
  async feed(url: string): Promise<FeedContent> {
    return parseFeedContent(await this.call('feed', `/api/feed?url=${encodeURIComponent(url)}`));
  }

  async feeds(): Promise<Feed[]> {
    return list(record(await this.call('feeds', '/api/feeds')).feeds).map(parseFeed);
  }

  /** Keeps a feed with the account, once the server has read it. */
  async addFeed(url: string): Promise<Feed> {
    return parseFeed(record(await this.call('addFeed', '/api/feeds', 'POST', { url })).feed);
  }

  async removeFeed(id: string): Promise<void> {
    await this.call('removeFeed', `/api/feeds/${encodeURIComponent(id)}`, 'DELETE');
  }

  async friends(): Promise<FriendsList> {
    return parseFriends(await this.call('friends', '/api/friends'));
  }

  /** Sends an invitation, or a fresh link for one already sent. */
  async invite(email: string): Promise<{ invite: SentInvite | null; resent: boolean }> {
    const data = record(await this.call('invite', '/api/friends/invite', 'POST', { email }));
    const invite = data.invite ? record(data.invite) : null;
    return { invite: invite ? { id: num(invite.id), email: str(invite.email), createdAt: str(invite.createdAt) } : null, resent: data.resent === true };
  }

  async acceptInvite(id: number): Promise<Friend | null> {
    const data = record(await this.call('accept', `/api/friends/invites/${id}/accept`, 'POST'));
    return data.friend ? parseFriend(data.friend) : null;
  }

  /** Cancels one of mine, or declines one sent to me. */
  async removeInvite(id: number): Promise<void> {
    await this.call('removeInvite', `/api/friends/invites/${id}`, 'DELETE');
  }

  async unfriend(id: number): Promise<void> {
    await this.call('unfriend', `/api/friends/${id}`, 'DELETE');
  }

  async friendBookmarks(id: number): Promise<FriendBookmarks> {
    const data = record(await this.call('friendBookmarks', `/api/friends/${id}/bookmarks`));
    return { name: str(data.name), shareMode: data.shareMode === 'all' ? 'all' : 'chosen', bookmarks: parseBookmarks(list(data.bookmarks)).bookmarks };
  }
}

/** Feeds kept in this browser, for someone not signed in. */
export const LOCAL_FEEDS_KEY = 'vr-browser.feeds';
/** The same key the world's own environment choice uses (src/scene/environments/choice.ts). */
export const LOCAL_ENVIRONMENT_KEY = 'vr-browser.environment';
/** How many trees, without an account. */
export const LOCAL_TREES_KEY = 'vr-browser.trees';
export const MAX_LOCAL_FEEDS = 20;

/** Feeds and the environment, kept in this browser's storage. */
export class LocalSocialStore {
  constructor(private readonly storage: KeyValueStore | null) {}

  feeds(): Feed[] {
    try {
      const raw = this.storage?.getItem(LOCAL_FEEDS_KEY);
      if (!raw) return [];
      return list(JSON.parse(raw))
        .map(record)
        .filter((feed) => typeof feed.url === 'string' && normalizeSiteInput(feed.url) !== null)
        .map((feed) => ({ id: str(feed.url), url: str(feed.url), title: str(feed.title) || str(feed.url) }))
        .slice(0, MAX_LOCAL_FEEDS);
    } catch {
      return [];
    }
  }

  /** False if they couldn't be kept, in which case they last only this visit. */
  saveFeeds(feeds: readonly Feed[]): boolean {
    try {
      this.storage?.setItem(LOCAL_FEEDS_KEY, JSON.stringify(feeds.map(({ url, title }) => ({ url, title }))));
      return !!this.storage;
    } catch {
      return false;
    }
  }

  environment(): string | null {
    try {
      return this.storage?.getItem(LOCAL_ENVIRONMENT_KEY) || null;
    } catch {
      return null;
    }
  }

  saveEnvironment(name: string): boolean {
    try {
      this.storage?.setItem(LOCAL_ENVIRONMENT_KEY, name);
      return !!this.storage;
    } catch {
      return false;
    }
  }

  treeDensity(): number | undefined {
    try {
      const raw = this.storage?.getItem(LOCAL_TREES_KEY);
      const level = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
      return isTreeDensity(level) ? level : undefined;
    } catch {
      return undefined;
    }
  }

  saveTreeDensity(level: number): boolean {
    try {
      this.storage?.setItem(LOCAL_TREES_KEY, String(level));
      return !!this.storage;
    } catch {
      return false;
    }
  }
}

/** One cluster of cabins in the world. */
export type Cluster =
  | { kind: 'feed'; id: string; title: string; siteUrl: string; items: FeedItem[] }
  | { kind: 'friend'; id: number; name: string; picture?: string; bookmarks: Bookmark[] };

/** A cluster that couldn't be had, and why. */
export interface ClusterError {
  kind: 'feed' | 'friend';
  id: string | number;
  /** The feed's title or the friend's name. */
  name: string;
  message: string;
}

/** What changed: the app rebuilds the world for feeds and friends. */
export type SocialChange = 'feeds' | 'friends' | 'invites' | 'shareMode' | 'environment' | 'layout' | 'treeDensity';

export interface SocialStateOptions {
  /** As fetchAccount gives it. */
  account: { authRequired: boolean; user: { name: string; email: string } | null };
  /** Settings already known, as /api/me gives them. */
  settings?: Partial<SocialSettings>;
  client?: SocialClient;
  /** Where feeds and the environment are kept without an account. */
  storage?: KeyValueStore | null;
}

const isMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The person's feeds, friends, invitations and settings, kept in step with the server or this browser. */
export class SocialState {
  feeds: Feed[] = [];
  friends: Friend[] = [];
  sent: SentInvite[] = [];
  received: ReceivedInvite[] = [];
  settings: SocialSettings;
  readonly client: SocialClient;
  private readonly local: LocalSocialStore;
  private readonly listeners = new Set<(change: SocialChange, state: SocialState) => void>();

  constructor(private readonly options: SocialStateOptions) {
    this.client = options.client ?? new SocialClient();
    this.local = new LocalSocialStore(options.storage ?? null);
    this.settings = {
      environment: options.settings?.environment ?? (this.signedIn ? null : this.local.environment()),
      shareMode: options.settings?.shareMode ?? 'chosen',
      ...(options.settings?.layout ? { layout: options.settings.layout } : {}),
    };
    const trees = options.settings?.treeDensity ?? (this.signedIn ? undefined : this.local.treeDensity());
    if (trees !== undefined) this.settings.treeDensity = trees;
    if (!this.signedIn) this.feeds = this.local.feeds();
  }

  /** Friends and sharing need this. */
  get signedIn(): boolean {
    return !!this.options.account.user;
  }

  /** The server has accounts, so signing in is possible. */
  get accountsAvailable(): boolean {
    return this.options.account.authRequired;
  }

  /** Hears every change, whoever made it. Returns a function that stops listening. */
  onChange(listener: (change: SocialChange, state: SocialState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(change: SocialChange): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(change, this);
      } catch (err) {
        console.warn('A social listener failed:', err);
      }
    }
  }

  /** Fetches everything. Resolves to the messages of whatever couldn't be had. */
  async load(): Promise<string[]> {
    if (!this.signedIn) {
      const feeds = this.local.feeds();
      if (!same(feeds, this.feeds)) {
        this.feeds = feeds;
        this.emit('feeds');
      }
      return [];
    }
    const results = await Promise.allSettled([this.refreshSettings(), this.refreshFeeds(), this.refreshFriends()]);
    return results.filter((result): result is PromiseRejectedResult => result.status === 'rejected').map((result) => isMessage(result.reason));
  }

  async refreshSettings(): Promise<void> {
    if (!this.signedIn) return;
    this.applySettings(await this.client.settings());
  }

  private applySettings(next: SocialSettings): void {
    const before = this.settings;
    const layout = next.layout ?? before.layout;
    const treeDensity = next.treeDensity ?? before.treeDensity;
    this.settings = {
      environment: next.environment ?? before.environment,
      shareMode: next.shareMode,
      ...(layout ? { layout } : {}),
      ...(treeDensity !== undefined ? { treeDensity } : {}),
    };
    if (before.shareMode !== this.settings.shareMode) this.emit('shareMode');
    if (before.environment !== this.settings.environment) this.emit('environment');
    if (before.layout !== this.settings.layout) this.emit('layout');
    if (before.treeDensity !== this.settings.treeDensity) this.emit('treeDensity');
  }

  async refreshFeeds(): Promise<void> {
    const feeds = this.signedIn ? await this.client.feeds() : this.local.feeds();
    if (same(feeds, this.feeds)) return;
    this.feeds = feeds;
    this.emit('feeds');
  }

  /** Asks again who's a friend, as when someone may have accepted meanwhile. */
  async refreshFriends(): Promise<void> {
    if (!this.signedIn) return;
    this.applyFriends(await this.client.friends());
  }

  private applyFriends(next: FriendsList): void {
    const friendsChanged = !same(next.friends, this.friends);
    const invitesChanged = !same(next.sent, this.sent) || !same(next.received, this.received);
    this.friends = next.friends;
    this.sent = next.sent;
    this.received = next.received;
    if (friendsChanged) this.emit('friends');
    if (invitesChanged) this.emit('invites');
  }

  private requireAccount(): void {
    if (!this.signedIn) throw new SocialError('Sign in to have friends and share bookmarks.', 401, 'friends');
  }

  /** Adds a feed, once it's been read and found to be one. Throws a SocialError with a message to show. */
  async addFeed(input: string): Promise<Feed> {
    const text = input.trim();
    if (!text) throw new SocialError('Enter the address of an RSS or Atom feed.', 400, 'addFeed');
    if (this.signedIn) {
      const feed = await this.client.addFeed(text);
      await this.refreshFeeds().catch(() => {
        // The list wasn't to be had again; the new one goes on the end.
        if (!this.feeds.some((known) => known.id === feed.id)) {
          this.feeds = [...this.feeds, feed];
          this.emit('feeds');
        }
      });
      return feed;
    }
    const url = normalizeSiteInput(text);
    if (!url) throw new SocialError('That doesn’t look like a web address.', 400, 'addFeed');
    const existing = this.feeds.find((feed) => feed.url === url);
    if (existing) return existing;
    if (this.feeds.length >= MAX_LOCAL_FEEDS) throw new SocialError(describeFailure('addFeed', 409, `At most ${MAX_LOCAL_FEEDS} feeds`), 409, 'addFeed');
    const content = await this.client.feed(url);
    const feed: Feed = { id: url, url, title: content.title || new URL(url).hostname };
    this.feeds = [...this.feeds, feed];
    this.local.saveFeeds(this.feeds);
    this.emit('feeds');
    return feed;
  }

  async removeFeed(id: string): Promise<void> {
    if (this.signedIn) {
      try {
        await this.client.removeFeed(id);
      } catch (err) {
        // Already gone is as good as removed.
        if (!(err instanceof SocialError && err.status === 404)) throw err;
      }
    }
    const feeds = this.feeds.filter((feed) => feed.id !== id);
    if (feeds.length === this.feeds.length) return;
    this.feeds = feeds;
    if (!this.signedIn) this.local.saveFeeds(feeds);
    this.emit('feeds');
  }

  /** Invites someone, or sends them a new link. */
  async invite(email: string): Promise<{ resent: boolean }> {
    this.requireAccount();
    const { resent } = await this.client.invite(email.trim());
    await this.refreshFriends().catch(() => {});
    return { resent };
  }

  async acceptInvite(id: number): Promise<Friend | null> {
    this.requireAccount();
    const friend = await this.client.acceptInvite(id);
    try {
      await this.refreshFriends();
    } catch {
      this.applyFriends({
        friends: friend && !this.friends.some((known) => known.id === friend.id) ? [...this.friends, friend] : this.friends,
        sent: this.sent,
        received: this.received.filter((invite) => invite.id !== id),
      });
    }
    return friend;
  }

  /** Declines an invitation sent to me. */
  declineInvite(id: number): Promise<void> {
    return this.removeInvite(id);
  }

  /** Cancels an invitation I sent. */
  cancelInvite(id: number): Promise<void> {
    return this.removeInvite(id);
  }

  private async removeInvite(id: number): Promise<void> {
    this.requireAccount();
    try {
      await this.client.removeInvite(id);
    } catch (err) {
      if (!(err instanceof SocialError && err.status === 404)) throw err;
    }
    this.applyFriends({ friends: this.friends, sent: this.sent.filter((invite) => invite.id !== id), received: this.received.filter((invite) => invite.id !== id) });
  }

  async unfriend(id: number): Promise<void> {
    this.requireAccount();
    try {
      await this.client.unfriend(id);
    } catch (err) {
      if (!(err instanceof SocialError && err.status === 404)) throw err;
    }
    this.applyFriends({ friends: this.friends.filter((friend) => friend.id !== id), sent: this.sent, received: this.received });
  }

  /** Changes what friends see. Goes back to how it was if it can't be saved. */
  async setShareMode(mode: ShareMode): Promise<void> {
    this.requireAccount();
    if (mode === this.settings.shareMode) return;
    const before = this.settings;
    this.settings = { ...before, shareMode: mode };
    this.emit('shareMode');
    try {
      this.applySettings(await this.client.saveSettings({ shareMode: mode }));
    } catch (err) {
      this.settings = { ...this.settings, shareMode: before.shareMode };
      this.emit('shareMode');
      throw err;
    }
  }

  /**
   * Remembers the landscape: with the account when signed in, otherwise in this browser. Resolves
   * to whether it was kept; a SocialError if the account couldn't save it.
   */
  async setEnvironment(name: string): Promise<boolean> {
    const changed = name !== this.settings.environment;
    this.settings = { ...this.settings, environment: name };
    if (changed) this.emit('environment');
    if (!this.signedIn) return this.local.saveEnvironment(name);
    const saved = await this.client.saveSettings({ environment: name });
    this.applySettings({ ...saved, environment: saved.environment ?? name });
    return true;
  }

  /**
   * Keeps how the cabins stand with the account: at once here, then saved, and put back as it was
   * if it can't be. Signed out, the app keeps it in this browser itself.
   */
  async setLayout(name: string): Promise<void> {
    this.requireAccount();
    if (name === this.settings.layout) return;
    const before = this.settings.layout;
    this.settings = { ...this.settings, layout: name };
    this.emit('layout');
    try {
      this.applySettings(await this.client.saveSettings({ layout: name }));
    } catch (err) {
      const { layout: _layout, ...rest } = this.settings;
      this.settings = before ? { ...rest, layout: before } : rest;
      this.emit('layout');
      throw err;
    }
  }

  /**
   * How many trees stand about, 0 to 4: with the account when signed in (at once here, then saved,
   * put back if it can't be), otherwise in this browser. Resolves to whether it was kept.
   */
  async setTreeDensity(level: number): Promise<boolean> {
    if (!isTreeDensity(level)) throw new SocialError('Choose from none to dense.', 400, 'settings');
    const before = this.settings.treeDensity;
    if (level !== before) {
      this.settings = { ...this.settings, treeDensity: level };
      this.emit('treeDensity');
    }
    if (!this.signedIn) return this.local.saveTreeDensity(level);
    try {
      this.applySettings(await this.client.saveSettings({ treeDensity: level }));
      return true;
    } catch (err) {
      // Only if nothing newer was chosen meanwhile.
      if (this.settings.treeDensity === level) {
        const { treeDensity: _trees, ...rest } = this.settings;
        this.settings = before === undefined ? rest : { ...rest, treeDensity: before };
        this.emit('treeDensity');
      }
      throw err;
    }
  }

  /** Changes the name friends see. Throws a SocialError with a message to show. */
  async updateProfile(name: string): Promise<{ name: string; email: string; picture?: string }> {
    this.requireAccount();
    const text = name.trim();
    if (!text || [...text].length > 60) throw new SocialError('Your name should be 1 to 60 characters.', 400, 'profile');
    return this.client.updateProfile(text);
  }

  /** Deletes the account and everything kept with it. */
  async deleteAccount(confirm: string): Promise<void> {
    this.requireAccount();
    await this.client.deleteAccount(confirm.trim());
  }

  /**
   * What the world needs for each feed's and each friend's cluster, fetched in parallel. Whatever
   * fails is left out, and said why in `errors`.
   */
  async clusters(): Promise<{ clusters: Cluster[]; errors: ClusterError[] }> {
    const feedJobs = this.feeds.map(async (feed): Promise<Cluster> => {
      const content = await this.client.feed(feed.url);
      return { kind: 'feed', id: feed.id, title: content.title || feed.title, siteUrl: content.siteUrl || feed.url, items: content.items };
    });
    const friendJobs = (this.signedIn ? this.friends : []).map(async (friend): Promise<Cluster> => {
      const shared = await this.client.friendBookmarks(friend.id);
      return { kind: 'friend', id: friend.id, name: shared.name || friend.name, ...(friend.picture ? { picture: friend.picture } : {}), bookmarks: shared.bookmarks };
    });
    const sources: { kind: 'feed' | 'friend'; id: string | number; name: string }[] = [
      ...this.feeds.map((feed) => ({ kind: 'feed' as const, id: feed.id, name: feed.title })),
      ...(this.signedIn ? this.friends : []).map((friend) => ({ kind: 'friend' as const, id: friend.id, name: friend.name })),
    ];
    const results = await Promise.allSettled([...feedJobs, ...friendJobs]);
    const clusters: Cluster[] = [];
    const errors: ClusterError[] = [];
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') clusters.push(result.value);
      else errors.push({ ...sources[index], message: isMessage(result.reason) });
    });
    return { clusters, errors };
  }
}

const FRIEND_NOTICES: Record<string, string> = {
  added: 'Friend added. Their shared bookmarks will stand in your landscape.',
  invalid: 'That friend link doesn’t work: it may have been used, cancelled or replaced by a newer one. Ask them to send you another invitation.',
  'wrong-account': 'That invitation was sent to a different email address. Sign in with the Google account for that address, then open the link again.',
  expired: 'That invitation has expired. Ask them to send you a new one.',
};

/** The message for an address the emailed confirmation link led to, or null if it didn't. */
export function friendNotice(search: string): string | null {
  const outcome = new URLSearchParams(search).get('friend');
  if (outcome === null) return null;
  return FRIEND_NOTICES[outcome] ?? FRIEND_NOTICES.invalid;
}

/**
 * The message for `?friend=`, which is then taken out of the address without adding a history
 * entry. The current entry's state is kept, so that the history guard's entry stays its own.
 */
export function takeFriendNotice(location: Pick<Location, 'search' | 'pathname' | 'hash'>, history: Pick<History, 'replaceState' | 'state'>): string | null {
  const message = friendNotice(location.search);
  if (message === null) return null;
  const query = location.search.slice(1).split('&').filter((part) => part && !/^friend(=|$)/.test(part)).join('&');
  history.replaceState(history.state, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
  return message;
}
