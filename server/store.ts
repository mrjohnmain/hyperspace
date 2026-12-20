/**
 * The accounts database: who has signed in, their sessions, bookmarks, settings, feeds and
 * friends, and where they were and how they like things (user_state). There are two backends
 * behind one interface: SQLite, built into Node, in one file (store-sqlite.ts), for running it yourself and for the tests; and MySQL (store-mysql.ts), for a
 * server that keeps its data in a database server. MySQL is used when it's configured, SQLite
 * otherwise. Everything both share, which is nearly everything, is here: the backends differ only
 * in how they connect, set up their tables, and run a statement.
 *
 * Session tokens and friend invitation tokens are kept only as hashes, so a copy of the database
 * can't be used to sign in as anyone, or to accept anyone's invitation.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Bookmark } from '../src/app/bookmarks';
import { isAvatarStateValue } from '../src/scene/avatars/catalog';

export interface User {
  id: number;
  googleSub: string;
  email: string;
  name: string;
  picture: string | null;
}

export const ENVIRONMENTS = ['mountains', 'island', 'city', 'cloudCity', 'moon', 'wasteland'] as const;
export type Environment = (typeof ENVIRONMENTS)[number];
export const SHARE_MODES = ['all', 'chosen'] as const;
/** 'all': friends see every bookmark, new ones too. 'chosen': only those marked shared. */
export type ShareMode = (typeof SHARE_MODES)[number];

export const LAYOUTS = ['scattered', 'wheel'] as const;
/** How the cabins stand: scattered about, or in a wheel. */
export type Layout = (typeof LAYOUTS)[number];

/** How many trees stand about: 0 none, 1 sparse, 2 some (as it always was), 3 many, 4 dense. */
export const TREE_DENSITIES = [0, 1, 2, 3, 4] as const;
export type TreeDensity = (typeof TREE_DENSITIES)[number];
export const isTreeDensity = (value: unknown): value is TreeDensity => (TREE_DENSITIES as readonly unknown[]).includes(value);

export interface UserSettings {
  environment: Environment;
  shareMode: ShareMode;
  layout: Layout;
  treeDensity: TreeDensity;
}

/** The longest name someone may give themselves. */
export const MAX_NAME_LENGTH = 60;

/** A name as someone typed it, trimmed, or null if it can't be one: blank, too long, or with control characters. */
export function cleanDisplayName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim();
  if (!name || [...name].length > MAX_NAME_LENGTH || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(name)) return null;
  return name;
}

/**
 * What else of someone's is kept with their account, by name: where they were (`session`: where
 * they stood, which way they looked, their history and the search cabin), the links they ignore,
 * their walking speed, whether to show the welcome, and their desktop avatar choice. Each is any JSON the app chooses,
 * except avatar, which must be one of the five catalog ids (or null to forget it); the app validates it again on read.
 */
export const STATE_NAMES = ['session', 'ignore', 'speed', 'splash', 'help', 'avatar'] as const;
export type StateName = (typeof STATE_NAMES)[number];
export type UserState = Partial<Record<StateName, unknown>>;
export const isStateName = (name: unknown): name is StateName => (STATE_NAMES as readonly unknown[]).includes(name);

export interface Feed {
  id: number;
  url: string;
  title: string;
}

export type InviteStatus = 'pending' | 'accepted' | 'declined' | 'cancelled';

export interface Invite {
  id: number;
  fromUserId: number;
  /** Lowercased. */
  toEmail: string;
  createdAt: number;
  expiresAt: number;
  status: InviteStatus;
}

export interface ReceivedInvite extends Invite {
  fromName: string;
  fromEmail: string;
}

export interface Store {
  /** Records a sign-in, creating the account the first time. Accounts are known by Google's id, which unlike an email never changes. */
  signedIn(profile: { sub: string; email: string; name: string; picture?: string }): Promise<User>;
  user(id: number): Promise<User | null>;
  /** A new session for the user. The token is returned once, for the cookie, and not kept. */
  createSession(userId: number): Promise<string>;
  /** The user a session token belongs to, if it's current. Using it keeps it going, and says so through `renewed`. */
  sessionUser(token: string, renewed?: () => void): Promise<User | null>;
  endSession(token: string): Promise<void>;
  /** Clears out sessions nobody has used in a while. */
  pruneSessions(): Promise<number>;
  /** The user's list, or null if they've never saved one. */
  bookmarks(userId: number): Promise<Bookmark[] | null>;
  /** Replaces the user's whole list, all at once or not at all. */
  setBookmarks(userId: number, list: readonly Bookmark[]): Promise<void>;
  settings(userId: number): Promise<UserSettings>;
  setSettings(userId: number, changes: Partial<UserSettings>): Promise<UserSettings>;
  /** Gives the user a name of their own, which later sign-ins leave alone. */
  setName(userId: number, name: string): Promise<User | null>;
  /**
   * Deletes the user and everything of theirs, together: sessions, bookmarks, settings, state,
   * feeds, friendships both ways, and invitations sent by them or to their address.
   */
  deleteUser(userId: number): Promise<boolean>;
  /** Everything kept by name for the user, as parsed JSON. */
  state(userId: number): Promise<UserState>;
  /** Saves some of it, all at once or not at all: a value of null forgets that name. Others are left as they were. */
  setState(userId: number, changes: Partial<Record<StateName, unknown>>): Promise<void>;
  feeds(userId: number): Promise<Feed[]>;
  /** Adds a feed, or finds it already there. 'full' when the user has `max` already. */
  addFeed(userId: number, feed: { url: string; title: string }, max: number): Promise<{ feed: Feed; added: boolean } | 'full'>;
  removeFeed(userId: number, feedId: number): Promise<boolean>;
  createInvite(fromUserId: number, toEmail: string, tokenHash: string, expiresAt: number): Promise<Invite>;
  /** Gives a pending invitation a new token and expiry, as when it's sent again; the old link stops working. */
  renewInvite(id: number, tokenHash: string, expiresAt: number): Promise<Invite | null>;
  deleteInvite(id: number): Promise<void>;
  invite(id: number): Promise<Invite | null>;
  inviteByTokenHash(tokenHash: string): Promise<Invite | null>;
  /** The pending invitation from this user to this address, expired or not. */
  pendingInvite(fromUserId: number, toEmail: string): Promise<Invite | null>;
  /** Pending, unexpired invitations this user has sent. */
  sentInvites(userId: number): Promise<Invite[]>;
  /** Pending, unexpired invitations to this address. */
  receivedInvites(email: string): Promise<ReceivedInvite[]>;
  /** Cancels or declines a pending invitation. False if it wasn't pending. */
  closeInvite(id: number, status: 'cancelled' | 'declined'): Promise<boolean>;
  /** Marks a pending invitation accepted and makes the friendship, together. False if it wasn't pending. */
  acceptInvite(id: number, userId: number): Promise<boolean>;
  friends(userId: number): Promise<User[]>;
  areFriends(a: number, b: number): Promise<boolean>;
  unfriend(a: number, b: number): Promise<boolean>;
  close(): Promise<void>;
}

export const SCHEMA_VERSION = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A session lasts this long since it was last used. */
export const SESSION_TTL_MS = 30 * DAY_MS;
/** Sessions are only touched this often, so that every request isn't a write. */
const TOUCH_EVERY_MS = DAY_MS;
export const DEFAULT_SETTINGS: UserSettings = { environment: 'mountains', shareMode: 'chosen', layout: 'scattered', treeDensity: 2 };

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export type Row = Record<string, unknown>;
export type Param = string | number | null;

/** Runs statements, with `?` for parameters. Both SQLite and MySQL read the same SQL for nearly everything. */
export interface SqlExecutor {
  all(sql: string, params?: readonly Param[]): Promise<Row[]>;
  run(sql: string, params?: readonly Param[]): Promise<{ changes: number; lastId: number }>;
}

/** A backend's connection. */
export interface SqlDriver extends SqlExecutor {
  readonly dialect: 'sqlite' | 'mysql';
  /** Runs `work` in a transaction, committing if it succeeds and rolling back if it throws. */
  transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const one = async (db: SqlExecutor, sql: string, params?: readonly Param[]) => (await db.all(sql, params))[0];

const toUser = (row: Row): User => ({
  id: Number(row.id),
  googleSub: String(row.google_sub),
  email: String(row.email),
  name: String(row.name),
  picture: row.picture === null || row.picture === undefined ? null : String(row.picture),
});

const toInvite = (row: Row): Invite => ({
  id: Number(row.id),
  fromUserId: Number(row.from_user_id),
  toEmail: String(row.to_email),
  createdAt: Number(row.created_at),
  expiresAt: Number(row.expires_at),
  status: String(row.status) as InviteStatus,
});

const toSettings = (row: Row | undefined): UserSettings => ({
  environment: (ENVIRONMENTS as readonly string[]).includes(String(row?.environment)) ? (row!.environment as Environment) : DEFAULT_SETTINGS.environment,
  shareMode: (SHARE_MODES as readonly string[]).includes(String(row?.share_mode)) ? (row!.share_mode as ShareMode) : DEFAULT_SETTINGS.shareMode,
  layout: (LAYOUTS as readonly string[]).includes(String(row?.layout)) ? (row!.layout as Layout) : DEFAULT_SETTINGS.layout,
  treeDensity: isTreeDensity(Number(row?.tree_density)) ? (Number(row!.tree_density) as TreeDensity) : DEFAULT_SETTINGS.treeDensity,
});

/** A friendship is kept once, lowest id first. */
const pair = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);

/** Rows inserted per statement when saving a list, so that a long one is a few round trips, not hundreds. */
const INSERT_BATCH = 100;

/** The store, over either backend. */
export class SqlStore implements Store {
  constructor(
    readonly driver: SqlDriver,
    private readonly now: () => number = Date.now,
  ) {}

  async signedIn(profile: { sub: string; email: string; name: string; picture?: string }): Promise<User> {
    const now = this.now();
    const upsert =
      this.driver.dialect === 'sqlite'
        ? `ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = CASE WHEN users.name_custom = 1 THEN users.name ELSE excluded.name END, picture = excluded.picture, last_login_at = excluded.last_login_at`
        : `ON DUPLICATE KEY UPDATE email = VALUES(email), name = IF(name_custom = 1, name, VALUES(name)), picture = VALUES(picture), last_login_at = VALUES(last_login_at)`;
    await this.driver.run(
      `INSERT INTO users (google_sub, email, name, picture, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?) ${upsert}`,
      [profile.sub, profile.email, profile.name, profile.picture ?? null, now, now],
    );
    return toUser((await one(this.driver, 'SELECT * FROM users WHERE google_sub = ?', [profile.sub]))!);
  }

  async setName(userId: number, name: string): Promise<User | null> {
    await this.driver.run('UPDATE users SET name = ?, name_custom = 1 WHERE id = ?', [name, userId]);
    return this.user(userId);
  }

  async deleteUser(userId: number): Promise<boolean> {
    return this.driver.transaction(async (tx) => {
      const row = await one(tx, 'SELECT email FROM users WHERE id = ?', [userId]);
      if (!row) return false;
      // Said outright rather than left to the foreign keys, so that nothing depends on them being on.
      await tx.run('DELETE FROM friend_invites WHERE from_user_id = ? OR to_email = ?', [userId, String(row.email).toLowerCase()]);
      await tx.run('DELETE FROM friendships WHERE user_a = ? OR user_b = ?', [userId, userId]);
      for (const table of ['user_state', 'feeds', 'bookmarks', 'sessions']) await tx.run(`DELETE FROM ${table} WHERE user_id = ?`, [userId]);
      return (await tx.run('DELETE FROM users WHERE id = ?', [userId])).changes > 0;
    });
  }

  async user(id: number): Promise<User | null> {
    const row = await one(this.driver, 'SELECT * FROM users WHERE id = ?', [id]);
    return row ? toUser(row) : null;
  }

  async createSession(userId: number): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    const now = this.now();
    await this.driver.run('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)', [hashToken(token), userId, now, now]);
    return token;
  }

  async sessionUser(token: string, renewed?: () => void): Promise<User | null> {
    const now = this.now();
    const row = await one(
      this.driver,
      'SELECT users.*, sessions.last_seen_at AS seen FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ?',
      [hashToken(token)],
    );
    if (!row) return null;
    const seen = Number(row.seen);
    if (now - seen > SESSION_TTL_MS) {
      await this.endSession(token);
      return null;
    }
    if (now - seen > TOUCH_EVERY_MS) {
      await this.driver.run('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?', [now, hashToken(token)]);
      renewed?.();
    }
    return toUser(row);
  }

  async endSession(token: string): Promise<void> {
    await this.driver.run('DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]);
  }

  async pruneSessions(): Promise<number> {
    return (await this.driver.run('DELETE FROM sessions WHERE last_seen_at < ?', [this.now() - SESSION_TTL_MS])).changes;
  }

  async bookmarks(userId: number): Promise<Bookmark[] | null> {
    const saved = await one(this.driver, 'SELECT bookmarks_saved_at AS at FROM users WHERE id = ?', [userId]);
    if (!saved || saved.at === null || saved.at === undefined) return null;
    const rows = await this.driver.all('SELECT url, title, custom, shared FROM bookmarks WHERE user_id = ? ORDER BY position', [userId]);
    return rows.map((row) => ({
      url: String(row.url),
      title: String(row.title),
      ...(Number(row.custom) ? { custom: true } : {}),
      ...(Number(row.shared) ? { shared: true } : {}),
    }));
  }

  async setBookmarks(userId: number, list: readonly Bookmark[]): Promise<void> {
    await this.driver.transaction(async (tx) => {
      await tx.run('DELETE FROM bookmarks WHERE user_id = ?', [userId]);
      for (let start = 0; start < list.length; start += INSERT_BATCH) {
        const batch = list.slice(start, start + INSERT_BATCH);
        const params: Param[] = [];
        batch.forEach((bookmark, i) => params.push(userId, start + i, bookmark.url, bookmark.title, bookmark.custom ? 1 : 0, bookmark.shared ? 1 : 0));
        await tx.run(`INSERT INTO bookmarks (user_id, position, url, title, custom, shared) VALUES ${batch.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`, params);
      }
      await tx.run('UPDATE users SET bookmarks_saved_at = ? WHERE id = ?', [this.now(), userId]);
    });
  }

  async settings(userId: number): Promise<UserSettings> {
    return toSettings(await one(this.driver, 'SELECT environment, share_mode, layout, tree_density FROM users WHERE id = ?', [userId]));
  }

  async setSettings(userId: number, changes: Partial<UserSettings>): Promise<UserSettings> {
    if (changes.environment) await this.driver.run('UPDATE users SET environment = ? WHERE id = ?', [changes.environment, userId]);
    if (changes.shareMode) await this.driver.run('UPDATE users SET share_mode = ? WHERE id = ?', [changes.shareMode, userId]);
    if (changes.layout) await this.driver.run('UPDATE users SET layout = ? WHERE id = ?', [changes.layout, userId]);
    if (changes.treeDensity !== undefined) await this.driver.run('UPDATE users SET tree_density = ? WHERE id = ?', [changes.treeDensity, userId]);
    return this.settings(userId);
  }

  async state(userId: number): Promise<UserState> {
    const rows = await this.driver.all('SELECT name, value_json FROM user_state WHERE user_id = ?', [userId]);
    const state: UserState = {};
    for (const row of rows) {
      const name = String(row.name);
      if (!isStateName(name)) continue;
      try {
        const value: unknown = JSON.parse(String(row.value_json));
        // A corrupt avatar row is not a choice anyone can be put into; ignore it and leave first person.
        if (name === 'avatar' && !isAvatarStateValue(value)) continue;
        state[name] = value;
      } catch {
        // Not JSON, which this never writes: left out rather than breaking the rest.
      }
    }
    return state;
  }

  async setState(userId: number, changes: Partial<Record<StateName, unknown>>): Promise<void> {
    const entries = Object.entries(changes).filter(([name, value]) =>
      isStateName(name) && value !== undefined && (name !== 'avatar' || value === null || isAvatarStateValue(value)));
    if (!entries.length) return;
    const now = this.now();
    const upsert =
      this.driver.dialect === 'sqlite'
        ? 'ON CONFLICT (user_id, name) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at'
        : 'ON DUPLICATE KEY UPDATE value_json = VALUES(value_json), updated_at = VALUES(updated_at)';
    await this.driver.transaction(async (tx) => {
      for (const [name, value] of entries) {
        if (value === null) await tx.run('DELETE FROM user_state WHERE user_id = ? AND name = ?', [userId, name]);
        else await tx.run(`INSERT INTO user_state (user_id, name, value_json, updated_at) VALUES (?, ?, ?, ?) ${upsert}`, [userId, name, JSON.stringify(value), now]);
      }
    });
  }

  async feeds(userId: number): Promise<Feed[]> {
    const rows = await this.driver.all('SELECT id, url, title FROM feeds WHERE user_id = ? ORDER BY added_at, id', [userId]);
    return rows.map((row) => ({ id: Number(row.id), url: String(row.url), title: String(row.title) }));
  }

  async addFeed(userId: number, feed: { url: string; title: string }, max: number): Promise<{ feed: Feed; added: boolean } | 'full'> {
    return this.driver.transaction(async (tx) => {
      const existing = await one(tx, 'SELECT id, url, title FROM feeds WHERE user_id = ? AND url = ?', [userId, feed.url]);
      if (existing) return { feed: { id: Number(existing.id), url: String(existing.url), title: String(existing.title) }, added: false };
      const count = await one(tx, 'SELECT COUNT(*) AS n FROM feeds WHERE user_id = ?', [userId]);
      if (Number(count?.n ?? 0) >= max) return 'full' as const;
      const { lastId } = await tx.run('INSERT INTO feeds (user_id, url, title, added_at) VALUES (?, ?, ?, ?)', [userId, feed.url, feed.title, this.now()]);
      return { feed: { id: lastId, url: feed.url, title: feed.title }, added: true };
    });
  }

  async removeFeed(userId: number, feedId: number): Promise<boolean> {
    return (await this.driver.run('DELETE FROM feeds WHERE id = ? AND user_id = ?', [feedId, userId])).changes > 0;
  }

  async createInvite(fromUserId: number, toEmail: string, tokenHash: string, expiresAt: number): Promise<Invite> {
    const now = this.now();
    const { lastId } = await this.driver.run(
      `INSERT INTO friend_invites (from_user_id, to_email, token_hash, created_at, expires_at, status) VALUES (?, ?, ?, ?, ?, 'pending')`,
      [fromUserId, toEmail.toLowerCase(), tokenHash, now, expiresAt],
    );
    return { id: lastId, fromUserId, toEmail: toEmail.toLowerCase(), createdAt: now, expiresAt, status: 'pending' };
  }

  async renewInvite(id: number, tokenHash: string, expiresAt: number): Promise<Invite | null> {
    await this.driver.run(`UPDATE friend_invites SET token_hash = ?, created_at = ?, expires_at = ? WHERE id = ? AND status = 'pending'`, [tokenHash, this.now(), expiresAt, id]);
    return this.invite(id);
  }

  async deleteInvite(id: number): Promise<void> {
    await this.driver.run('DELETE FROM friend_invites WHERE id = ?', [id]);
  }

  async invite(id: number): Promise<Invite | null> {
    const row = await one(this.driver, 'SELECT * FROM friend_invites WHERE id = ?', [id]);
    return row ? toInvite(row) : null;
  }

  async inviteByTokenHash(tokenHash: string): Promise<Invite | null> {
    const row = await one(this.driver, 'SELECT * FROM friend_invites WHERE token_hash = ?', [tokenHash]);
    return row ? toInvite(row) : null;
  }

  async pendingInvite(fromUserId: number, toEmail: string): Promise<Invite | null> {
    const row = await one(this.driver, `SELECT * FROM friend_invites WHERE from_user_id = ? AND to_email = ? AND status = 'pending' ORDER BY id DESC`, [
      fromUserId,
      toEmail.toLowerCase(),
    ]);
    return row ? toInvite(row) : null;
  }

  async sentInvites(userId: number): Promise<Invite[]> {
    const rows = await this.driver.all(`SELECT * FROM friend_invites WHERE from_user_id = ? AND status = 'pending' AND expires_at > ? ORDER BY created_at DESC, id DESC`, [
      userId,
      this.now(),
    ]);
    return rows.map(toInvite);
  }

  async receivedInvites(email: string): Promise<ReceivedInvite[]> {
    const rows = await this.driver.all(
      `SELECT friend_invites.*, users.name AS from_name, users.email AS from_email FROM friend_invites JOIN users ON users.id = friend_invites.from_user_id
       WHERE friend_invites.to_email = ? AND friend_invites.status = 'pending' AND friend_invites.expires_at > ? ORDER BY friend_invites.created_at DESC, friend_invites.id DESC`,
      [email.toLowerCase(), this.now()],
    );
    return rows.map((row) => ({ ...toInvite(row), fromName: String(row.from_name), fromEmail: String(row.from_email) }));
  }

  async closeInvite(id: number, status: 'cancelled' | 'declined'): Promise<boolean> {
    return (await this.driver.run(`UPDATE friend_invites SET status = ? WHERE id = ? AND status = 'pending'`, [status, id])).changes > 0;
  }

  async acceptInvite(id: number, userId: number): Promise<boolean> {
    return this.driver.transaction(async (tx) => {
      const invite = await one(tx, `SELECT from_user_id FROM friend_invites WHERE id = ? AND status = 'pending'`, [id]);
      if (!invite) return false;
      const [a, b] = pair(Number(invite.from_user_id), userId);
      if (a === b) return false;
      if ((await tx.run(`UPDATE friend_invites SET status = 'accepted' WHERE id = ? AND status = 'pending'`, [id])).changes === 0) return false;
      if (!(await one(tx, 'SELECT 1 AS yes FROM friendships WHERE user_a = ? AND user_b = ?', [a, b]))) {
        await tx.run('INSERT INTO friendships (user_a, user_b, created_at) VALUES (?, ?, ?)', [a, b, this.now()]);
      }
      return true;
    });
  }

  async friends(userId: number): Promise<User[]> {
    const rows = await this.driver.all(
      `SELECT users.* FROM friendships JOIN users ON users.id = CASE WHEN friendships.user_a = ? THEN friendships.user_b ELSE friendships.user_a END
       WHERE friendships.user_a = ? OR friendships.user_b = ? ORDER BY users.name, users.id`,
      [userId, userId, userId],
    );
    return rows.map(toUser);
  }

  async areFriends(a: number, b: number): Promise<boolean> {
    return !!(await one(this.driver, 'SELECT 1 AS yes FROM friendships WHERE user_a = ? AND user_b = ?', pair(a, b)));
  }

  async unfriend(a: number, b: number): Promise<boolean> {
    return (await this.driver.run('DELETE FROM friendships WHERE user_a = ? AND user_b = ?', pair(a, b))).changes > 0;
  }

  close(): Promise<void> {
    return this.driver.close();
  }
}

export interface MysqlConfig {
  host: string;
  port?: number;
  user: string;
  password?: string;
  database: string;
  /** Connect over TLS, checking the server's certificate. */
  ssl?: boolean;
  /** A PEM file of the authority that signed the server's certificate, for a provider with its own. Implies `ssl`. */
  sslCa?: string;
}

/** Where the accounts are kept: MySQL when it's configured, otherwise a SQLite file (or ':memory:'). */
export interface StoreConfig {
  database: string;
  mysql?: MysqlConfig;
}

/** Opens the configured backend, bringing its schema up to date first. */
export async function openStore(config: StoreConfig, now: () => number = Date.now): Promise<Store> {
  if (config.mysql) return (await import('./store-mysql')).openMysqlStore(config.mysql, now);
  return (await import('./store-sqlite')).openSqliteStore(config.database, now);
}
