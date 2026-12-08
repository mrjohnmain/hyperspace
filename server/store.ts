/**
 * The accounts database: who has signed in, their sessions, and their bookmarks. It's SQLite,
 * built into Node, in one file. Session tokens are kept only as hashes, so a copy of the database
 * can't be used to sign in as anyone.
 */
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { Bookmark } from '../src/app/bookmarks';

export interface User {
  id: number;
  googleSub: string;
  email: string;
  name: string;
  picture: string | null;
}

const SCHEMA_VERSION = 1;
const DAY_MS = 24 * 60 * 60 * 1000;
/** A session lasts this long since it was last used. */
export const SESSION_TTL_MS = 30 * DAY_MS;
/** Sessions are only touched this often, so that every request isn't a write. */
const TOUCH_EVERY_MS = DAY_MS;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export class Store {
  private readonly db: DatabaseSync;

  /** `path` is a file, or ':memory:' for a database that goes when the process does. */
  constructor(path: string, private readonly now: () => number = Date.now) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    this.migrate();
  }

  private migrate(): void {
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version > SCHEMA_VERSION) throw new Error(`The accounts database is from a newer version of Log Inn (schema ${version})`);
    if (version < 1) {
      this.db.exec(`
        CREATE TABLE users (
          id INTEGER PRIMARY KEY,
          google_sub TEXT NOT NULL UNIQUE,
          email TEXT NOT NULL,
          name TEXT NOT NULL,
          picture TEXT,
          created_at INTEGER NOT NULL,
          last_login_at INTEGER NOT NULL,
          -- Null until the first list is saved, so a first sign-in can bring the local one in.
          bookmarks_saved_at INTEGER
        );
        CREATE TABLE sessions (
          token_hash TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL
        );
        CREATE INDEX sessions_by_user ON sessions(user_id);
        CREATE TABLE bookmarks (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          position INTEGER NOT NULL,
          url TEXT NOT NULL,
          title TEXT NOT NULL,
          custom INTEGER NOT NULL DEFAULT 0,
          PRIMARY KEY (user_id, position)
        );
        PRAGMA user_version = 1;
      `);
    }
  }

  private static user(row: Record<string, unknown>): User {
    return { id: Number(row.id), googleSub: String(row.google_sub), email: String(row.email), name: String(row.name), picture: (row.picture as string | null) ?? null };
  }

  /** Records a sign-in, creating the account the first time. Accounts are known by Google's id, which unlike an email never changes. */
  signedIn(profile: { sub: string; email: string; name: string; picture?: string }): User {
    const now = this.now();
    const row = this.db
      .prepare(
        `INSERT INTO users (google_sub, email, name, picture, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, picture = excluded.picture, last_login_at = excluded.last_login_at
         RETURNING *`,
      )
      .get(profile.sub, profile.email, profile.name, profile.picture ?? null, now, now) as Record<string, unknown>;
    return Store.user(row);
  }

  /** A new session for the user. The token is returned once, for the cookie, and not kept. */
  createSession(userId: number): string {
    const token = randomBytes(32).toString('base64url');
    const now = this.now();
    this.db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at) VALUES (?, ?, ?, ?)').run(hashToken(token), userId, now, now);
    return token;
  }

  /** The user a session token belongs to, if it's current. Using it keeps it going. */
  sessionUser(token: string): User | null {
    const now = this.now();
    const row = this.db
      .prepare('SELECT users.*, sessions.last_seen_at AS seen FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ?')
      .get(hashToken(token)) as (Record<string, unknown> & { seen: number }) | undefined;
    if (!row) return null;
    if (now - row.seen > SESSION_TTL_MS) {
      this.endSession(token);
      return null;
    }
    if (now - row.seen > TOUCH_EVERY_MS) this.db.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(now, hashToken(token));
    return Store.user(row);
  }

  endSession(token: string): void {
    this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  /** Clears out sessions nobody has used in a while. */
  pruneSessions(): number {
    return Number(this.db.prepare('DELETE FROM sessions WHERE last_seen_at < ?').run(this.now() - SESSION_TTL_MS).changes);
  }

  /** The user's list, or null if they've never saved one. */
  bookmarks(userId: number): Bookmark[] | null {
    const saved = this.db.prepare('SELECT bookmarks_saved_at AS at FROM users WHERE id = ?').get(userId) as { at: number | null } | undefined;
    if (!saved || saved.at === null) return null;
    const rows = this.db.prepare('SELECT url, title, custom FROM bookmarks WHERE user_id = ? ORDER BY position').all(userId) as { url: string; title: string; custom: number }[];
    return rows.map((row) => ({ url: row.url, title: row.title, ...(row.custom ? { custom: true } : {}) }));
  }

  /** Replaces the user's whole list, all at once or not at all. */
  setBookmarks(userId: number, list: readonly Bookmark[]): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM bookmarks WHERE user_id = ?').run(userId);
      const insert = this.db.prepare('INSERT INTO bookmarks (user_id, position, url, title, custom) VALUES (?, ?, ?, ?, ?)');
      list.forEach((bookmark, position) => insert.run(userId, position, bookmark.url, bookmark.title, bookmark.custom ? 1 : 0));
      this.db.prepare('UPDATE users SET bookmarks_saved_at = ? WHERE id = ?').run(this.now(), userId);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  close(): void {
    this.db.close();
  }
}
