/**
 * The MySQL backend (MySQL 8 or MariaDB 10.5 and later), for a server that keeps its accounts in
 * a database server. Used when `mysql` is set in the secrets file.
 *
 * MySQL can't roll back a change to a table's shape, so the schema steps are written to be run
 * again safely instead: tables are made only if missing, columns added only if missing, and the
 * version is written last. A step that fails part way is finished next time. A named lock stops
 * two servers starting together from both trying.
 */
import { readFileSync } from 'node:fs';
import type { Pool, PoolConnection, ResultSetHeader } from 'mysql2/promise';
import { SCHEMA_VERSION, SqlStore, type MysqlConfig, type Param, type Row, type SqlDriver, type SqlExecutor } from './store';

const TABLE_OPTIONS = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4';
const LOCK = 'log_inn_schema';
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);

type Step = { tables?: string[]; columns?: [table: string, column: string, definition: string][] };

const MIGRATIONS: Record<number, Step> = {
  1: {
    tables: [
      `CREATE TABLE IF NOT EXISTS users (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        google_sub VARCHAR(255) NOT NULL UNIQUE,
        email VARCHAR(320) NOT NULL,
        name VARCHAR(512) NOT NULL,
        picture TEXT NULL,
        created_at BIGINT NOT NULL,
        last_login_at BIGINT NOT NULL,
        bookmarks_saved_at BIGINT NULL
      ) ${TABLE_OPTIONS}`,
      `CREATE TABLE IF NOT EXISTS sessions (
        token_hash CHAR(64) NOT NULL PRIMARY KEY,
        user_id BIGINT NOT NULL,
        created_at BIGINT NOT NULL,
        last_seen_at BIGINT NOT NULL,
        INDEX sessions_by_user (user_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,
      `CREATE TABLE IF NOT EXISTS bookmarks (
        user_id BIGINT NOT NULL,
        position INT NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        custom TINYINT NOT NULL DEFAULT 0,
        PRIMARY KEY (user_id, position),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,
    ],
  },
  2: {
    columns: [
      ['users', 'environment', `VARCHAR(16) NOT NULL DEFAULT 'mountains'`],
      ['users', 'share_mode', `VARCHAR(16) NOT NULL DEFAULT 'chosen'`],
      ['bookmarks', 'shared', 'TINYINT NOT NULL DEFAULT 0'],
    ],
    tables: [
      `CREATE TABLE IF NOT EXISTS feeds (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL,
        added_at BIGINT NOT NULL,
        INDEX feeds_by_user (user_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,
      `CREATE TABLE IF NOT EXISTS friend_invites (
        id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
        from_user_id BIGINT NOT NULL,
        to_email VARCHAR(320) NOT NULL,
        token_hash CHAR(64) NOT NULL UNIQUE,
        created_at BIGINT NOT NULL,
        expires_at BIGINT NOT NULL,
        status VARCHAR(16) NOT NULL DEFAULT 'pending',
        INDEX friend_invites_to (to_email, status),
        INDEX friend_invites_from (from_user_id, status),
        FOREIGN KEY (from_user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,
      `CREATE TABLE IF NOT EXISTS friendships (
        user_a BIGINT NOT NULL,
        user_b BIGINT NOT NULL,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (user_a, user_b),
        INDEX friendships_by_b (user_b),
        FOREIGN KEY (user_a) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (user_b) REFERENCES users(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,
    ],
  },
  3: {
    columns: [
      ['users', 'layout', `VARCHAR(16) NOT NULL DEFAULT 'scattered'`],
      ['users', 'tree_density', 'TINYINT NOT NULL DEFAULT 2'],
      ['users', 'name_custom', 'TINYINT NOT NULL DEFAULT 0'],
    ],
    tables: [
      `CREATE TABLE IF NOT EXISTS user_state (
        user_id BIGINT NOT NULL,
        name VARCHAR(32) NOT NULL,
        value_json MEDIUMTEXT NOT NULL,
        updated_at BIGINT NOT NULL,
        PRIMARY KEY (user_id, name),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ${TABLE_OPTIONS}`,
    ],
  },
};

function executor(db: Pool | PoolConnection): SqlExecutor {
  return {
    async all(sql, params = []) {
      const [rows] = await db.query(sql, params as Param[]);
      return rows as Row[];
    },
    async run(sql, params = []) {
      const [result] = await db.query<ResultSetHeader>(sql, params as Param[]);
      return { changes: Number(result.affectedRows ?? 0), lastId: Number(result.insertId ?? 0) };
    },
  };
}

class MysqlDriver implements SqlDriver {
  readonly dialect = 'mysql' as const;
  private readonly direct: SqlExecutor;

  constructor(private readonly pool: Pool) {
    this.direct = executor(pool);
  }

  all(sql: string, params?: readonly Param[]) {
    return this.direct.all(sql, params);
  }

  run(sql: string, params?: readonly Param[]) {
    return this.direct.run(sql, params);
  }

  async transaction<T>(work: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      try {
        const result = await work(executor(connection));
        await connection.commit();
        return result;
      } catch (err) {
        await connection.rollback().catch(() => undefined);
        throw err;
      }
    } finally {
      connection.release();
    }
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}

async function migrateMysql(connection: PoolConnection, database: string): Promise<void> {
  const db = executor(connection);
  await db.run(`CREATE TABLE IF NOT EXISTS log_inn_schema (version INT NOT NULL) ${TABLE_OPTIONS}`);
  const row = (await db.all('SELECT version FROM log_inn_schema'))[0];
  if (!row) await db.run('INSERT INTO log_inn_schema (version) VALUES (0)');
  const version = Number(row?.version ?? 0);
  if (version > SCHEMA_VERSION) throw new Error(`The accounts database is from a newer version of HyperSpace (schema ${version})`);
  const has = async (table: string, column: string) =>
    (await db.all('SELECT 1 FROM information_schema.columns WHERE table_schema = ? AND table_name = ? AND column_name = ?', [database, table, column])).length > 0;
  for (let step = version + 1; step <= SCHEMA_VERSION; step++) {
    const { tables = [], columns = [] } = MIGRATIONS[step];
    for (const [table, column, definition] of columns) {
      if (!(await has(table, column))) await db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
    for (const sql of tables) await db.run(sql);
    await db.run('UPDATE log_inn_schema SET version = ?', [step]);
  }
}

/** Connects, and brings the schema up to date. Fails, without saying the password, if the server can't be reached. */
export async function openMysqlStore(config: MysqlConfig, now: () => number = Date.now): Promise<SqlStore> {
  const mysql = await import('mysql2/promise');
  const pool = mysql.createPool({
    host: config.host,
    port: config.port ?? 3306,
    user: config.user,
    password: config.password ?? '',
    database: config.database,
    ...(config.ssl || config.sslCa ? { ssl: { rejectUnauthorized: true, ...(config.sslCa ? { ca: readFileSync(config.sslCa, 'utf8') } : {}) } } : {}),
    // MySQL 8's usual sign-in sends the password encrypted with a key the server hands over. Without
    // TLS that key could be swapped on the way, so it's only taken from a server on this computer.
    ...(!config.ssl && !config.sslCa && LOOPBACK.has(config.host) ? { allowPublicKeyRetrieval: true } : {}),
    connectionLimit: 10,
    // Timestamps are milliseconds, which fit a JavaScript number exactly.
    supportBigNumbers: true,
    bigNumberStrings: false,
    charset: 'utf8mb4',
  });
  try {
    const connection = await pool.getConnection();
    try {
      const [[lock]] = (await connection.query(`SELECT GET_LOCK(?, 30) AS got`, [LOCK])) as unknown as [Row[]];
      if (Number(lock?.got) !== 1) throw new Error('Timed out waiting for another server to update the accounts database');
      try {
        await migrateMysql(connection, config.database);
      } finally {
        await connection.query('SELECT RELEASE_LOCK(?)', [LOCK]).catch(() => undefined);
      }
    } finally {
      connection.release();
    }
  } catch (err) {
    await pool.end().catch(() => undefined);
    let message = err instanceof Error ? err.message : String(err);
    // Drivers don't quote the password, but in case one ever does, it's not going in the log.
    if (config.password) message = message.split(config.password).join('***');
    throw new Error(`Couldn't open the MySQL accounts database at ${config.host}:${config.port ?? 3306}: ${message}`);
  }
  return new SqlStore(new MysqlDriver(pool), now);
}
