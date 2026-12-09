/**
 * The SQLite backend: one file, built into Node, for running HyperSpace yourself and for the tests.
 * Node's SQLite is synchronous, so statements are queued one at a time: a transaction that
 * awaits between its statements then can't have another request's statement land inside it.
 */
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_VERSION, SqlStore, type Param, type Row, type SqlDriver, type SqlExecutor } from './store';

/** Each step takes the schema from the version before to its own. Run in one transaction with the version change. */
const MIGRATIONS: Record<number, string> = {
  1: `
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
  `,
  2: `
    ALTER TABLE users ADD COLUMN environment TEXT NOT NULL DEFAULT 'mountains';
    ALTER TABLE users ADD COLUMN share_mode TEXT NOT NULL DEFAULT 'chosen';
    ALTER TABLE bookmarks ADD COLUMN shared INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE feeds (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      title TEXT NOT NULL,
      added_at INTEGER NOT NULL
    );
    CREATE INDEX feeds_by_user ON feeds(user_id);
    CREATE TABLE friend_invites (
      id INTEGER PRIMARY KEY,
      from_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_email TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending'
    );
    CREATE INDEX friend_invites_to ON friend_invites(to_email, status);
    CREATE INDEX friend_invites_from ON friend_invites(from_user_id, status);
    CREATE TABLE friendships (
      user_a INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_b INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (user_a, user_b),
      CHECK (user_a < user_b)
    );
    CREATE INDEX friendships_by_b ON friendships(user_b);
  `,
  3: `
    ALTER TABLE users ADD COLUMN layout TEXT NOT NULL DEFAULT 'scattered';
    ALTER TABLE users ADD COLUMN tree_density INTEGER NOT NULL DEFAULT 2;
    -- Set once someone names themselves, so that signing in again doesn't put Google's name back.
    ALTER TABLE users ADD COLUMN name_custom INTEGER NOT NULL DEFAULT 0;
    CREATE TABLE user_state (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      value_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, name)
    );
  `,
};

/**
 * Brings the schema up to date in one transaction, so that a failure part way leaves nothing
 * half made, and two servers starting on the same file don't both try.
 */
export function migrateSqlite(db: DatabaseSync, target = SCHEMA_VERSION): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    if (version > SCHEMA_VERSION) throw new Error(`The accounts database is from a newer version of HyperSpace (schema ${version})`);
    for (let step = version + 1; step <= target; step++) {
      db.exec(MIGRATIONS[step]);
      db.exec(`PRAGMA user_version = ${step}`);
    }
    db.exec('COMMIT');
  } catch (err) {
    // Some failures roll the transaction back themselves; a second ROLLBACK would hide why.
    if (db.isTransaction) db.exec('ROLLBACK');
    throw err;
  }
}

class SqliteDriver implements SqlDriver {
  readonly dialect = 'sqlite' as const;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly direct: SqlExecutor;

  constructor(private readonly db: DatabaseSync) {
    this.direct = {
      all: async (sql, params = []) => db.prepare(sql).all(...(params as Param[])) as Row[],
      run: async (sql, params = []) => {
        const result = db.prepare(sql).run(...(params as Param[]));
        return { changes: Number(result.changes), lastId: Number(result.lastInsertRowid) };
      },
    };
  }

  /** One thing at a time, in the order asked. */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  all(sql: string, params?: readonly Param[]) {
    return this.exclusive(() => this.direct.all(sql, params));
  }

  run(sql: string, params?: readonly Param[]) {
    return this.exclusive(() => this.direct.run(sql, params));
  }

  transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    return this.exclusive(async () => {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const result = await work(this.direct);
        this.db.exec('COMMIT');
        return result;
      } catch (err) {
        if (this.db.isTransaction) this.db.exec('ROLLBACK');
        throw err;
      }
    });
  }

  close(): Promise<void> {
    return this.exclusive(async () => {
      if (this.db.isOpen) this.db.close();
    });
  }
}

/** `path` is a file, or ':memory:' for a database that goes when the process does. Throws if it can't be set up. */
export function sqliteStore(path: string, now: () => number = Date.now): SqlStore {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    migrateSqlite(db);
  } catch (err) {
    db.close();
    throw err;
  }
  return new SqlStore(new SqliteDriver(db), now);
}

export async function openSqliteStore(path: string, now: () => number = Date.now): Promise<SqlStore> {
  return sqliteStore(path, now);
}
