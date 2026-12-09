/**
 * The accounts store, run against each backend: SQLite in memory always, and MySQL when
 * LOG_INN_TEST_MYSQL names a throwaway database, as mysql://user:password@host:port/database
 * (add ?ssl=1 for TLS). The MySQL run drops HyperSpace's tables in that database first.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ENVIRONMENTS, SESSION_TTL_MS, SqlStore, type MysqlConfig } from '../../server/store';
import { ENVIRONMENT_NAMES } from '../../src/scene/environments/catalog';
import { openMysqlStore } from '../../server/store-mysql';
import { migrateSqlite, sqliteStore } from '../../server/store-sqlite';

const DAY = 24 * 60 * 60 * 1000;
const MYSQL_URL = process.env.LOG_INN_TEST_MYSQL;

function mysqlConfig(raw: string): MysqlConfig {
  const url = new URL(raw);
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    ...(url.searchParams.get('ssl') === '1' ? { ssl: true } : {}),
  };
}

const backends: [string, (now: () => number) => Promise<SqlStore>][] = [['SQLite', async (now) => sqliteStore(':memory:', now)]];
if (MYSQL_URL) {
  backends.push([
    'MySQL',
    async (now) => {
      const store = await openMysqlStore(mysqlConfig(MYSQL_URL), now);
      // A clean slate for each test: emptied, not dropped, so the schema made above stays.
      for (const table of ['user_state', 'friendships', 'friend_invites', 'feeds', 'bookmarks', 'sessions', 'users']) await store.driver.run(`DELETE FROM ${table}`);
      return store;
    },
  ]);
}

if (MYSQL_URL) {
  // Starts the MySQL run from nothing, so that its migrations are tested too.
  const mysql = await import('mysql2/promise');
  const { ssl, ...config } = mysqlConfig(MYSQL_URL);
  const connection = await mysql.createConnection({ ...config, ...(ssl ? { ssl: { rejectUnauthorized: true } } : { allowPublicKeyRetrieval: true }) });
  await connection.query('SET FOREIGN_KEY_CHECKS = 0');
  for (const table of ['user_state', 'friendships', 'friend_invites', 'feeds', 'bookmarks', 'sessions', 'users', 'log_inn_schema']) await connection.query(`DROP TABLE IF EXISTS ${table}`);
  await connection.query('SET FOREIGN_KEY_CHECKS = 1');
  await connection.end();
}

describe.each(backends)('the accounts store on %s', (_name, open) => {
  let now = 1_000_000_000;
  let store: SqlStore;
  beforeEach(async () => {
    now = 1_000_000_000;
    store = await open(() => now);
  });
  afterEach(() => store.close());

  const person = (n: number, email = `p${n}@x.test`) => store.signedIn({ sub: `g${n}`, email, name: `P${n}` });

  it('makes an account on first sign-in and keeps it, by Google id, through a change of email', async () => {
    const first = await store.signedIn({ sub: 'g1', email: 'a@x.test', name: 'A' });
    const again = await store.signedIn({ sub: 'g1', email: 'new@x.test', name: 'A B', picture: 'https://p.test/a.png' });
    expect(again.id).toBe(first.id);
    expect(again).toMatchObject({ email: 'new@x.test', name: 'A B', picture: 'https://p.test/a.png' });
    expect((await store.signedIn({ sub: 'g2', email: 'a@x.test', name: 'Other' })).id).not.toBe(first.id);
    expect(await store.user(first.id)).toMatchObject({ email: 'new@x.test' });
    expect(await store.user(99999)).toBeNull();
  });

  it('knows a session by its token, and forgets it on sign-out', async () => {
    const user = await person(1);
    const token = await store.createSession(user.id);
    expect((await store.sessionUser(token))?.id).toBe(user.id);
    expect(await store.sessionUser(`${token}x`)).toBeNull();
    await store.endSession(token);
    expect(await store.sessionUser(token)).toBeNull();
  });

  it('ends a session nobody has used for a month, keeps one in use going, and says when it renews one', async () => {
    const user = await person(1);
    const used = await store.createSession(user.id);
    const idle = await store.createSession(user.id);
    let renewals = 0;
    for (let day = 0; day < 40; day++) {
      now += DAY;
      expect(await store.sessionUser(used, () => renewals++)).not.toBeNull();
    }
    const renewed = renewals;
    expect(renewed).toBeGreaterThan(10);
    await store.sessionUser(used, () => renewals++);
    expect(renewals).toBe(renewed);
    expect(await store.sessionUser(idle)).toBeNull();
    now += SESSION_TTL_MS + 1;
    expect(await store.pruneSessions()).toBe(1);
  });

  it('keeps no token that could be used: only its hash', async () => {
    const token = await store.createSession((await person(1)).id);
    const [row] = await store.driver.all('SELECT token_hash FROM sessions');
    expect(String(row.token_hash)).not.toContain(token);
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('has no list for a new account, then keeps the one saved, in order, shared marks and all', async () => {
    const user = await person(1);
    expect(await store.bookmarks(user.id)).toBeNull();
    const list = [{ url: 'https://b.test/', title: 'B', custom: true }, { url: 'https://a.test/', title: 'A', shared: true }, { url: 'https://c.test/', title: 'C', custom: true, shared: true }];
    await store.setBookmarks(user.id, list);
    expect(await store.bookmarks(user.id)).toEqual(list);
    await store.setBookmarks(user.id, []);
    expect(await store.bookmarks(user.id)).toEqual([]);
  });

  it('saves a long list in batches, in order', async () => {
    const user = await person(1);
    const list = Array.from({ length: 250 }, (_, i) => ({ url: `https://s${i}.test/`, title: `S${i}` }));
    await store.setBookmarks(user.id, list);
    expect(await store.bookmarks(user.id)).toEqual(list);
  });

  it('replaces a list all at once or not at all', async () => {
    const user = await person(1);
    const list = [{ url: 'https://a.test/', title: 'A' }];
    await store.setBookmarks(user.id, list);
    // A title the database refuses, part way through, after the old list was deleted.
    await expect(store.setBookmarks(user.id, [{ url: 'https://b.test/', title: 'B' }, { url: 'https://c.test/', title: null as unknown as string }])).rejects.toThrow();
    expect(await store.bookmarks(user.id)).toEqual(list);
  });

  it('keeps each account\'s list to itself', async () => {
    const [a, b] = [await person(1), await person(2)];
    await store.setBookmarks(a.id, [{ url: 'https://a.test/', title: 'A' }]);
    expect(await store.bookmarks(b.id)).toBeNull();
  });

  it('copes with many saves at once', async () => {
    const user = await person(1);
    const saves = Array.from({ length: 10 }, (_, i) => store.setBookmarks(user.id, [{ url: `https://s${i}.test/`, title: `S${i}` }]));
    await Promise.all(saves);
    expect(await store.bookmarks(user.id)).toHaveLength(1);
  });

  it('accepts every environment the app offers, and no other', () => {
    expect([...ENVIRONMENTS]).toEqual([...ENVIRONMENT_NAMES]);
  });

  it('starts with the default settings and changes only what it\'s given', async () => {
    const user = await person(1);
    expect(await store.settings(user.id)).toEqual({ environment: 'mountains', shareMode: 'chosen', layout: 'scattered', treeDensity: 2 });
    expect(await store.setSettings(user.id, { environment: 'island' })).toEqual({ environment: 'island', shareMode: 'chosen', layout: 'scattered', treeDensity: 2 });
    expect((await store.setSettings(user.id, { layout: 'wheel' })).layout).toBe('wheel');
    expect((await store.settings(user.id)).layout).toBe('wheel');
    expect(await store.setSettings(user.id, { shareMode: 'all' })).toEqual({ environment: 'island', shareMode: 'all', layout: 'wheel', treeDensity: 2 });
    expect(await store.setSettings(user.id, { environment: 'moon' })).toEqual({ environment: 'moon', shareMode: 'all', layout: 'wheel', treeDensity: 2 });
    expect(await store.setSettings(user.id, { environment: 'island' })).toEqual({ environment: 'island', shareMode: 'all', layout: 'wheel', treeDensity: 2 });
    expect(await store.settings((await person(2)).id)).toEqual({ environment: 'mountains', shareMode: 'chosen', layout: 'scattered', treeDensity: 2 });
  });

  it('keeps state by name, per person, changing only the names given', async () => {
    const [a, b] = [await person(1), await person(2)];
    expect(await store.state(a.id)).toEqual({});
    const session = { pose: { x: 1.5, z: -2, yaw: 3 }, history: [{ location: { kind: 'world' } }], searchText: 'ünïcødé ✓' };
    await store.setState(a.id, { session, speed: 1.25, splash: 'hidden' });
    await store.setState(b.id, { ignore: [{ fragment: 'File:', site: 'wikipedia.org' }] });
    expect(await store.state(a.id)).toEqual({ session, speed: 1.25, splash: 'hidden' });
    now += 1000;
    await store.setState(a.id, { speed: 2, splash: null });
    expect(await store.state(a.id)).toEqual({ session, speed: 2 });
    expect(await store.state(b.id)).toEqual({ ignore: [{ fragment: 'File:', site: 'wikipedia.org' }] });
    const rows = await store.driver.all('SELECT name, updated_at FROM user_state WHERE user_id = ? ORDER BY name', [a.id]);
    expect(rows.map((row) => [row.name, Number(row.updated_at)])).toEqual([['session', 1_000_000_000], ['speed', 1_000_001_000]]);
    // Names it doesn't know are ignored, and forgetting what isn't there is nothing.
    await store.setState(a.id, { colour: 'red', ignore: null } as never);
    expect(await store.state(a.id)).toEqual({ session, speed: 2 });
  });

  it('keeps how many trees there are, from none to dense', async () => {
    const user = await person(1);
    expect((await store.settings(user.id)).treeDensity).toBe(2);
    expect((await store.setSettings(user.id, { treeDensity: 0 })).treeDensity).toBe(0);
    expect((await store.setSettings(user.id, { layout: 'wheel' })).treeDensity).toBe(0);
    expect((await store.setSettings(user.id, { treeDensity: 4 })).treeDensity).toBe(4);
  });

  it('keeps a name someone chose through later sign-ins, which still update the rest', async () => {
    const user = await store.signedIn({ sub: 'g1', email: 'a@x.test', name: 'Google Name' });
    expect((await store.signedIn({ sub: 'g1', email: 'a@x.test', name: 'Google Renamed' })).name).toBe('Google Renamed');
    expect((await store.setName(user.id, 'Ada L.'))?.name).toBe('Ada L.');
    const again = await store.signedIn({ sub: 'g1', email: 'new@x.test', name: 'Google Again', picture: 'https://p.test/a.png' });
    expect(again).toMatchObject({ id: user.id, name: 'Ada L.', email: 'new@x.test', picture: 'https://p.test/a.png' });
    expect(await store.setName(9999, 'Nobody')).toBeNull();
  });

  it('deletes an account with everything of its own, both ways, and nobody else\'s', async () => {
    const [a, b, c] = [await person(1, 'a@x.test'), await person(2, 'b@x.test'), await person(3, 'c@x.test')];
    const seed = async (user: { id: number }, n: number) => {
      await store.createSession(user.id);
      await store.setBookmarks(user.id, [{ url: `https://${n}.test/`, title: String(n) }]);
      await store.setSettings(user.id, { layout: 'wheel' });
      await store.setState(user.id, { speed: n });
      await store.addFeed(user.id, { url: `https://${n}.test/feed`, title: 'F' }, 5);
    };
    for (const [user, n] of [[a, 1], [b, 2], [c, 3]] as const) await seed(user, n);
    // Friends both ways round, and invitations from A, to A's address, and between the others.
    const ab = await store.createInvite(a.id, 'b@x.test', 'h1', now + DAY);
    await store.acceptInvite(ab.id, b.id);
    const ca = await store.createInvite(c.id, 'a@x.test', 'h2', now + DAY);
    await store.acceptInvite(ca.id, a.id);
    await store.createInvite(a.id, 'z@x.test', 'h3', now + DAY);
    await store.createInvite(b.id, 'A@X.test', 'h4', now + DAY);
    const bc = await store.createInvite(b.id, 'c@x.test', 'h5', now + DAY);
    await store.acceptInvite(bc.id, c.id);
    const token = await store.createSession(a.id);

    expect(await store.deleteUser(a.id)).toBe(true);
    expect(await store.user(a.id)).toBeNull();
    expect(await store.sessionUser(token)).toBeNull();
    const count = async (table: string, where: string, params: (string | number)[]) => Number((await store.driver.all(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params))[0].n);
    for (const table of ['sessions', 'bookmarks', 'feeds', 'user_state']) expect(await count(table, 'user_id = ?', [a.id])).toBe(0);
    expect(await count('friendships', 'user_a = ? OR user_b = ?', [a.id, a.id])).toBe(0);
    expect(await count('friend_invites', 'from_user_id = ? OR to_email = ?', [a.id, 'a@x.test'])).toBe(0);
    // Everyone else is as they were, less A.
    for (const [user, n] of [[b, 2], [c, 3]] as const) {
      expect(await store.bookmarks(user.id)).toEqual([{ url: `https://${n}.test/`, title: String(n) }]);
      expect(await store.state(user.id)).toEqual({ speed: n });
      expect((await store.settings(user.id)).layout).toBe('wheel');
      expect(await store.feeds(user.id)).toHaveLength(1);
      expect(await count('sessions', 'user_id = ?', [user.id])).toBe(1);
    }
    expect((await store.friends(b.id)).map((f) => f.id)).toEqual([c.id]);
    expect((await store.friends(c.id)).map((f) => f.id)).toEqual([b.id]);
    expect(await count('friend_invites', '1 = 1', [])).toBe(1);
    expect(await store.deleteUser(a.id)).toBe(false);
  });

  it('goes with the account', async () => {
    const user = await person(1);
    await store.setState(user.id, { speed: 2 });
    await store.driver.run('DELETE FROM users WHERE id = ?', [user.id]);
    expect((await store.driver.all('SELECT COUNT(*) AS n FROM user_state'))[0].n).toBe(0);
  });

  it('keeps feeds per person, once each, up to a limit', async () => {
    const [a, b] = [await person(1), await person(2)];
    const first = await store.addFeed(a.id, { url: 'https://a.test/feed', title: 'A' }, 2);
    expect(first).toMatchObject({ added: true, feed: { url: 'https://a.test/feed', title: 'A' } });
    const again = await store.addFeed(a.id, { url: 'https://a.test/feed', title: 'A again' }, 2);
    expect(again).toEqual({ added: false, feed: (first as { feed: unknown }).feed });
    await store.addFeed(a.id, { url: 'https://b.test/feed', title: 'B' }, 2);
    expect(await store.addFeed(a.id, { url: 'https://c.test/feed', title: 'C' }, 2)).toBe('full');
    expect((await store.feeds(a.id)).map((feed) => feed.title)).toEqual(['A', 'B']);
    expect(await store.feeds(b.id)).toEqual([]);
    const id = (first as { feed: { id: number } }).feed.id;
    expect(await store.removeFeed(b.id, id)).toBe(false);
    expect(await store.removeFeed(a.id, id)).toBe(true);
    expect((await store.feeds(a.id)).map((feed) => feed.title)).toEqual(['B']);
  });

  it('keeps invitations by token hash, and lists the pending ones each way', async () => {
    const [a, b] = [await person(1), await person(2, 'B@X.test')];
    const invite = await store.createInvite(a.id, 'B@x.test', 'h1', now + 7 * DAY);
    expect(invite).toMatchObject({ fromUserId: a.id, toEmail: 'b@x.test', status: 'pending', createdAt: now });
    expect((await store.inviteByTokenHash('h1'))?.id).toBe(invite.id);
    expect((await store.pendingInvite(a.id, 'b@X.TEST'))?.id).toBe(invite.id);
    expect((await store.sentInvites(a.id)).map((i) => i.id)).toEqual([invite.id]);
    expect(await store.receivedInvites(b.email)).toEqual([{ ...invite, fromName: 'P1', fromEmail: 'p1@x.test' }]);
    now += 8 * DAY;
    // Expired: no longer listed, though still pending until answered or sent again.
    expect(await store.sentInvites(a.id)).toEqual([]);
    expect(await store.receivedInvites(b.email)).toEqual([]);
    const renewed = await store.renewInvite(invite.id, 'h2', now + 7 * DAY);
    expect(renewed).toMatchObject({ id: invite.id, createdAt: now, expiresAt: now + 7 * DAY });
    expect(await store.inviteByTokenHash('h1')).toBeNull();
    expect(await store.receivedInvites(b.email)).toHaveLength(1);
  });

  it('accepts an invitation once, making one friendship seen from both sides', async () => {
    const [a, b, c] = [await person(1), await person(2), await person(3)];
    const invite = await store.createInvite(a.id, b.email, 'h1', now + DAY);
    expect(await store.acceptInvite(invite.id, b.id)).toBe(true);
    expect(await store.acceptInvite(invite.id, b.id)).toBe(false);
    expect((await store.invite(invite.id))?.status).toBe('accepted');
    expect(await store.areFriends(a.id, b.id)).toBe(true);
    expect(await store.areFriends(b.id, a.id)).toBe(true);
    expect(await store.areFriends(a.id, c.id)).toBe(false);
    expect((await store.friends(a.id)).map((u) => u.id)).toEqual([b.id]);
    expect((await store.friends(b.id)).map((u) => u.id)).toEqual([a.id]);
    // A second invitation the other way doesn't make a second friendship.
    const back = await store.createInvite(b.id, a.email, 'h2', now + DAY);
    expect(await store.acceptInvite(back.id, a.id)).toBe(true);
    expect(await store.friends(a.id)).toHaveLength(1);
    expect(await store.unfriend(b.id, a.id)).toBe(true);
    expect(await store.unfriend(a.id, b.id)).toBe(false);
    expect(await store.friends(a.id)).toEqual([]);
    expect(await store.friends(b.id)).toEqual([]);
  });

  it('cancels and declines only pending invitations', async () => {
    const a = await person(1);
    const invite = await store.createInvite(a.id, 'b@x.test', 'h1', now + DAY);
    expect(await store.closeInvite(invite.id, 'declined')).toBe(true);
    expect(await store.closeInvite(invite.id, 'cancelled')).toBe(false);
    expect((await store.invite(invite.id))?.status).toBe('declined');
    expect(await store.pendingInvite(a.id, 'b@x.test')).toBeNull();
    expect(await store.acceptInvite(invite.id, (await person(2, 'b@x.test')).id)).toBe(false);
    await store.deleteInvite(invite.id);
    expect(await store.invite(invite.id)).toBeNull();
  });
});

describe('an accounts file from before friends and feeds', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'vrb-migrate-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('is brought up to the current schema with everything in it kept', async () => {
    const path = join(dir, 'accounts.db');
    const old = new DatabaseSync(path);
    migrateSqlite(old, 1);
    old.exec(`INSERT INTO users (id, google_sub, email, name, picture, created_at, last_login_at, bookmarks_saved_at) VALUES (7, 'g7', 'old@x.test', 'Old', NULL, 1, 1, 1)`);
    old.exec(`INSERT INTO bookmarks (user_id, position, url, title, custom) VALUES (7, 0, 'https://b.test/', 'B', 1), (7, 1, 'https://a.test/', 'A', 0)`);
    old.exec(`INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at) VALUES ('${'0'.repeat(64)}', 7, ${Date.now()}, ${Date.now()})`);
    expect((old.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(1);
    old.close();

    const store = sqliteStore(path);
    expect(await store.bookmarks(7)).toEqual([{ url: 'https://b.test/', title: 'B', custom: true }, { url: 'https://a.test/', title: 'A' }]);
    expect(await store.settings(7)).toEqual({ environment: 'mountains', shareMode: 'chosen', layout: 'scattered', treeDensity: 2 });
    expect(await store.user(7)).toMatchObject({ email: 'old@x.test', name: 'Old' });
    expect(await store.feeds(7)).toEqual([]);
    expect(await store.friends(7)).toEqual([]);
    expect((await store.driver.all('SELECT COUNT(*) AS n FROM sessions'))[0].n).toBe(1);
    expect((await store.driver.all('PRAGMA user_version'))[0].user_version).toBe(3);
    await store.close();
    // And opening it again changes nothing.
    const again = sqliteStore(path);
    expect(await again.bookmarks(7)).toHaveLength(2);
    await again.close();
  });

  it('is brought up from schema 2, keeping settings, friends and feeds, with nothing kept by name yet', async () => {
    const path = join(dir, 'accounts.db');
    const old = new DatabaseSync(path);
    migrateSqlite(old, 2);
    old.exec(`INSERT INTO users (id, google_sub, email, name, picture, created_at, last_login_at, bookmarks_saved_at, environment, share_mode) VALUES (7, 'g7', 'old@x.test', 'Old', NULL, 1, 1, 1, 'moon', 'all'), (8, 'g8', 'f@x.test', 'F', NULL, 1, 1, NULL, 'city', 'chosen')`);
    old.exec(`INSERT INTO bookmarks (user_id, position, url, title, custom, shared) VALUES (7, 0, 'https://b.test/', 'B', 1, 1)`);
    old.exec(`INSERT INTO feeds (user_id, url, title, added_at) VALUES (7, 'https://f.test/rss', 'F', 1)`);
    old.exec(`INSERT INTO friendships (user_a, user_b, created_at) VALUES (7, 8, 1)`);
    old.close();

    const store = sqliteStore(path);
    expect((await store.driver.all('PRAGMA user_version'))[0].user_version).toBe(3);
    expect(await store.settings(7)).toEqual({ environment: 'moon', shareMode: 'all', layout: 'scattered', treeDensity: 2 });
    // Names from before were Google's, so the next sign-in may still bring Google's.
    expect((await store.signedIn({ sub: 'g7', email: 'old@x.test', name: 'Renamed' })).name).toBe('Renamed');
    expect(await store.bookmarks(7)).toEqual([{ url: 'https://b.test/', title: 'B', custom: true, shared: true }]);
    expect((await store.feeds(7)).map((feed) => feed.url)).toEqual(['https://f.test/rss']);
    expect((await store.friends(7)).map((friend) => friend.id)).toEqual([8]);
    expect(await store.state(7)).toEqual({});
    await store.setState(7, { speed: 2 });
    await store.setSettings(7, { layout: 'wheel' });
    await store.close();
    const again = sqliteStore(path);
    expect(await again.state(7)).toEqual({ speed: 2 });
    expect((await again.settings(7)).layout).toBe('wheel');
    await again.close();
  });

  it('refuses a database from a newer version', () => {
    const path = join(dir, 'accounts.db');
    const db = new DatabaseSync(path);
    db.exec('PRAGMA user_version = 99');
    db.close();
    expect(() => sqliteStore(path)).toThrow(/newer version/);
  });

  it('leaves the file as it was when the upgrade fails part way', () => {
    const path = join(dir, 'accounts.db');
    const old = new DatabaseSync(path);
    migrateSqlite(old, 1);
    // Something in the way of a table the upgrade makes.
    old.exec('CREATE TABLE friendships (x)');
    old.close();
    expect(() => sqliteStore(path)).toThrow();
    const after = new DatabaseSync(path);
    const columns = (after.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name);
    const version = (after.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
    after.close();
    expect(version).toBe(1);
    expect(columns).not.toContain('environment');
  });
});
