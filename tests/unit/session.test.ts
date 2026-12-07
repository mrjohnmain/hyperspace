import { describe, expect, it } from 'vitest';
import type { KeyValueStore } from '../../src/app/bookmarkStore';
import { Navigator } from '../../src/app/navigator';
import { loadSession, parseSession, SessionWriter, type Session } from '../../src/app/session';

const session: Session = {
  history: [
    { location: { kind: 'world' }, pose: { x: 1, z: 2, yaw: 0.5 } },
    { location: { kind: 'site', url: 'https://a.test/', room: 2 } },
  ],
  pose: { x: 3, z: 4, yaw: 1 },
  pitch: 0.2,
  searchText: 'cats',
  searchCabin: { query: 'dogs', detail: '10 results from Bing' },
};
const storage = (): KeyValueStore & { writes: number } => {
  let value: string | null = null;
  return {
    writes: 0,
    getItem: () => value,
    setItem(_k, next) {
      value = next;
      this.writes++;
    },
    removeItem: () => {
      value = null;
    },
  };
};

describe('parseSession', () => {
  it('reads back what was saved', () => {
    expect(parseSession(JSON.stringify(session))).toEqual(session);
  });
  it('has nothing to restore at first', () => {
    expect(parseSession(null)).toBeNull();
    expect(parseSession('')).toBeNull();
  });
  it.each([
    '{broken',
    '[]',
    '{}',
    JSON.stringify({ ...session, history: [] }),
    JSON.stringify({ ...session, pose: { x: 'a', z: 1, yaw: 0 } }),
    JSON.stringify({ ...session, pose: { x: null, z: 1, yaw: 0 } }),
    JSON.stringify({ ...session, history: [{ location: { kind: 'site', url: 'https://a.test/', room: 0 } }] }),
    JSON.stringify({ ...session, history: [{ location: { kind: 'world' } }, { location: { kind: 'site', url: 'javascript:alert(1)', room: 0 } }] }),
    JSON.stringify({ ...session, history: [{ location: { kind: 'world' } }, { location: { kind: 'elsewhere' } }] }),
  ])('refuses %s', (raw) => {
    expect(parseSession(raw)).toBeNull();
  });
  it('fills in what is merely missing', () => {
    const { pitch: _pitch, searchText: _text, searchCabin: _cabin, ...bare } = session;
    expect(parseSession(JSON.stringify(bare))).toEqual({ ...bare, pitch: 0, searchText: '' });
  });
  it('tidies a nonsense room number', () => {
    const history = [{ location: { kind: 'world' } }, { location: { kind: 'site', url: 'https://a.test/', room: -3 } }];
    expect(parseSession(JSON.stringify({ ...session, history }))?.history[1].location).toEqual({ kind: 'site', url: 'https://a.test/', room: 0 });
  });
  it('limits how much it accepts', () => {
    expect(parseSession(JSON.stringify({ ...session, searchText: 'x'.repeat(5000) }))?.searchText).toHaveLength(200);
  });
  it('drops a search cabin that makes no sense', () => {
    expect(parseSession(JSON.stringify({ ...session, searchCabin: { query: 5 } }))?.searchCabin).toBeUndefined();
  });
});

describe('saving', () => {
  it('round-trips through storage', () => {
    const store = storage();
    new SessionWriter(store).save(session);
    expect(loadSession(store)).toEqual(session);
  });
  it('only writes when something has changed', () => {
    const store = storage();
    const writer = new SessionWriter(store);
    writer.save(session);
    writer.save({ ...session });
    expect(store.writes).toBe(1);
    writer.save({ ...session, pitch: 0.3 });
    expect(store.writes).toBe(2);
  });
  it('copes with storage failing or missing', () => {
    const failing = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => undefined };
    expect(() => new SessionWriter(failing).save(session)).not.toThrow();
    expect(loadSession(failing)).toBeNull();
    expect(loadSession(null)).toBeNull();
  });
});

describe('Navigator history', () => {
  it('saves and restores, so that Back still works', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', { x: 1, z: 2, yaw: 0 });
    nav.open('https://b.test/', { x: 3, z: 4, yaw: 0 });
    nav.goToRoom(1);
    const next = new Navigator();
    next.restoreHistory(JSON.parse(JSON.stringify(nav.history)));
    expect(next.current).toEqual({ kind: 'site', url: 'https://b.test/', room: 1 });
    expect(next.depth).toBe(2);
    expect(next.back()).toEqual({ location: { kind: 'site', url: 'https://a.test/', room: 0 }, pose: { x: 3, z: 4, yaw: 0 } });
  });
  it('goes straight back to an earlier place, forgetting those after it', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', { x: 1, z: 2, yaw: 0 }, 'A');
    nav.open('https://b.test/', { x: 3, z: 4, yaw: 0 }, 'B');
    nav.open('https://c.test/', { x: 5, z: 6, yaw: 0 }, 'C');
    expect(nav.goTo(1)).toEqual({ location: { kind: 'site', url: 'https://a.test/', room: 0 }, pose: { x: 3, z: 4, yaw: 0 } });
    expect(nav.depth).toBe(1);
    expect(nav.history[1].title).toBe('A');
  });
  it('goes back to the landscape by way of the trail', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', { x: 1, z: 2, yaw: 0 });
    expect(nav.goTo(0)).toEqual({ location: { kind: 'world' }, pose: { x: 1, z: 2, yaw: 0 } });
    expect(nav.depth).toBe(0);
  });
  it('stays put for where you already are, or nowhere', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', { x: 1, z: 2, yaw: 0 });
    expect(nav.goTo(1)).toBeNull();
    expect(nav.goTo(5)).toBeNull();
    expect(nav.goTo(-1)).toBeNull();
    expect(nav.depth).toBe(1);
  });
  it('keeps titles through saving', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', { x: 1, z: 2, yaw: 0 }, 'Named');
    const raw = JSON.stringify({ history: nav.history, pose: { x: 0, z: 0, yaw: 0 } });
    expect(parseSession(raw)?.history[1].title).toBe('Named');
  });
  it('ignores history that does not start from the landscape', () => {
    const nav = new Navigator();
    nav.restoreHistory([{ location: { kind: 'site', url: 'https://a.test/', room: 0 } }]);
    expect(nav.depth).toBe(0);
  });
  it('gives out a copy, unaffected by moving on', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', { x: 0, z: 0, yaw: 0 });
    const saved = nav.history;
    nav.goToRoom(3);
    expect(saved[1].location).toEqual({ kind: 'site', url: 'https://a.test/', room: 0 });
  });
});
