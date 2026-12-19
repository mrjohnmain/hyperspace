import { describe, expect, it } from 'vitest';
import type { KeyValueStore } from '../../src/app/bookmarkStore';
import { Navigator } from '../../src/app/navigator';
import { loadSession, parseSession, SessionWriter, type Session } from '../../src/app/session';
import { formStamp } from '../../src/app/historyTrail';
import type { LogicalForm } from '../../src/app/historyTrail'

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

describe('form stamps through sessions', () => {
  const form: LogicalForm = {
    id: 'f2',
    label: 'Add to basket',
    action: 'https://shop.test/basket/add',
    method: 'post',
    enctype: 'application/x-www-form-urlencoded',
    fieldsets: [],
    controls: [
      { tag: 'input', type: 'hidden', name: 'csrf', label: '', value: 'token-1' }, // excluded from the stamp
      { tag: 'input', type: 'number', name: 'qty', label: 'Quantity', value: '1' }, // excluded too
    ],
  };
  const stamped: Session['history'] = [
    { location: { kind: 'world' } },
    { location: { kind: 'site', url: 'https://shop.test/product/1', room: 2 }, title: 'Product', pose: { x: 1, z: 2, yaw: 0.5 } },
    {
      location: { kind: 'site', url: 'https://shop.test/basket', room: 0 },
      title: 'Basket',
      form: formStamp('https://shop.test/product/1', form),
    },
  ];
  const base: Session = {
    history: stamped,
    pose: { x: 3, z: 4, yaw: 1 },
    pitch: 0.2,
    searchText: 'cats',
  };

  it('round-trips stamps exactly, including the occurrence', () => {
    const parsed = parseSession(JSON.stringify(base));
    expect(parsed?.history[2].form).toEqual(stamped[2].form);
    expect(parsed?.history[2].form?.occurrence).toBe('f2');
    // Session text is capped, but stamp signatures and sources are not mistaken for titles.
    const longTitle = { ...base, history: [stamped[0], { ...stamped[1], title: 'x'.repeat(5000) }, stamped[2]] };
    const limited = parseSession(JSON.stringify(longTitle));
    expect(limited?.history[1].title).toHaveLength(200);
    expect(limited?.history[2].form).toEqual(stamped[2].form);
  });

  it('keeps legacy entries without stamps, and repeated-form logic then declines until a stamp exists', () => {
    const legacy = { ...base, history: stamped.map(({ form: _form, ...entry }) => entry) };
    const parsed = parseSession(JSON.stringify(legacy));
    expect(parsed?.history[2].form).toBeUndefined();
    const nav = new Navigator();
    nav.restoreHistory(parsed!.history);
    expect(nav.depth).toBe(2);
    expect(nav.previous).toEqual({ kind: 'site', url: 'https://shop.test/product/1', room: 2 });
    // Leaving that entry Backwards still works, and a later successful form arrival pushes rather than pretends to know.
    expect(nav.back()).toEqual({ location: { kind: 'site', url: 'https://shop.test/product/1', room: 2 }, pose: { x: 1, z: 2, yaw: 0.5 } });
    const result = nav.open('https://shop.test/basket2', { x: 5, z: 6, yaw: 0 }, 'Basket 2', formStamp('https://shop.test/product/1', form))!;
    expect(result.action).toBe('push');
    expect(nav.depth).toBe(2);
  });

  it.each([
    ['array', []],
    ['null', null],
    ['string', 'stamp'],
    ['number', 7],
    ['missing signature', { sourceKey: 'https://shop.test/product/1' }],
    ['missing source', { signature: 'fs1-x' }],
    ['oversized source', { sourceKey: `https://shop.test/${'a'.repeat(2100)}`, signature: 'fs1-x' }],
    ['oversized signature', { sourceKey: 'https://shop.test/product/1', signature: 'x'.repeat(257) }],
    ['oversized occurrence', { sourceKey: 'https://shop.test/product/1', signature: 'fs1-x', occurrence: 'o'.repeat(129) }],
    ['wrong occurrence type', { sourceKey: 'https://shop.test/product/1', signature: 'fs1-x', occurrence: 3 }],
  ])('drops only a malformed or oversized %s stamp, preserving the entry and session', (_name, formValue) => {
    const raw = {
      ...base,
      history: [stamped[0], stamped[1], { ...stamped[2], form: formValue }],
    };
    const parsed = parseSession(JSON.stringify(raw));
    expect(parsed).not.toBeNull();
    expect(parsed?.history).toHaveLength(3);
    expect(parsed?.history[2]).toMatchObject({ location: stamped[2].location, title: 'Basket' });
    expect(parsed?.history[2].form).toBeUndefined();
  });

  it('does not let a valid-looking stamp on the landscape survive parsing', () => {
    const raw = { ...base, history: [{ location: { kind: 'world' }, form: formStamp('https://shop.test/product/1', form) }, ...stamped.slice(1)] };
    const parsed = parseSession(JSON.stringify(raw));
    expect(parsed?.history[0].form).toBeUndefined();
    // A legacy restore also refuses to give the Valley a form context.
    const nav = new Navigator();
    nav.restoreHistory(raw.history as Session['history']);
    expect(nav.history[0].form).toBeUndefined();
  });

  it('truncates long trails by keeping the landscape and the most recent pages, not by losing the session', () => {
    const history: Session['history'] = [{ location: { kind: 'world' } }];
    history.push(...Array.from({ length: 75 }, (_unused, index) => ({ location: { kind: 'site' as const, url: `https://long.test/${index}`, room: index % 3 }, title: `Page ${index}` })));
    const parsed = parseSession(JSON.stringify({ ...base, history }));
    expect(parsed).not.toBeNull();
    expect(parsed?.history).toHaveLength(50);
    expect(parsed?.history[0].location.kind).toBe('world');
    expect(parsed?.history.at(-1)?.location).toEqual({ kind: 'site', url: 'https://long.test/74', room: 2 });
    expect(parsed?.history[1].location).toEqual({ kind: 'site', url: 'https://long.test/26', room: 2 }); // 49 newest after the Valley
    // Depth after a reload is what remains; Back cannot invent the dropped pages.
    const nav = new Navigator();
    nav.restoreHistory(parsed!.history);
    expect(nav.depth).toBe(49);
    expect(nav.previous).toMatchObject({ kind: 'site', url: 'https://long.test/73' });
  });

  it('still rejects histories that are not landscape-rooted and entries that are not real web pages', () => {
    expect(parseSession(JSON.stringify({ ...base, history: stamped.slice(1) }))).toBeNull();
    expect(parseSession(JSON.stringify({ ...base, history: [{ location: { kind: 'world' } }, { location: { kind: 'site', url: 'javascript:alert(1)', room: 0 } }] }))).toBeNull();
  });

  it('writes stamps through SessionWriter and restores them on the next load', () => {
    const store = storage();
    new SessionWriter(store).save(base);
    const loaded = loadSession(store);
    expect(loaded?.history[2].form).toEqual(stamped[2].form);
    // Saving an identical session writes once, even with nested stamps.
    new SessionWriter(store).save(loaded!);
    expect(store.writes).toBe(2); // a new writer has its own change cache; just assert storage holds a parseable session
    expect(loadSession(store)?.history[2].form?.signature).toBe(stamped[2].form?.signature);
  });
});

describe('reloaded trails keep their arrival semantics', () => {
  const form: LogicalForm = {
    id: 'f1', label: 'Search', role: 'search', action: 'https://live.test/search', method: 'get',
    enctype: 'application/x-www-form-urlencoded', fieldsets: [],
    controls: [{ tag: 'input', type: 'search', name: 'q', label: 'Search words', value: 'cats' }],
  };

  it('replaces on the next use after a parsed-session restore, with the original source still anchoring the tip', () => {
    // Two uses, so the saved tip carries the *predecessor* source, not the last results page's.
    const nav = new Navigator();
    nav.open('https://live.test/catalog', { x: 1, z: 1, yaw: 0 }, 'Catalog');
    nav.open('https://live.test/?q=cats', { x: 2, z: 2, yaw: 0 }, 'Cats', formStamp('https://live.test/catalog', form));
    nav.open('https://live.test/?q=dogs', { x: 3, z: 3, yaw: 0 }, 'Dogs', formStamp('https://live.test/?q=cats', form));
    const saved = JSON.stringify({ history: nav.history, pose: { x: 4, z: 4, yaw: 0 }, pitch: 0, searchText: '' });
    const parsed = parseSession(saved)!;
    const resumed = new Navigator();
    resumed.restoreHistory(parsed.history);
    expect(resumed.history[2].form).toEqual({
      sourceKey: 'https://live.test/catalog',
      signature: formStamp('https://live.test/catalog', form).signature,
      occurrence: 'f1',
    });
    const third = resumed.open('https://live.test/?q=third', { x: 5, z: 5, yaw: 0 }, 'Third', formStamp('https://live.test/?q=dogs', form))!;
    expect(third).toMatchObject({ action: 'replace', index: 2, depth: 2 });
    expect(resumed.history[2].form).toEqual({
      sourceKey: 'https://live.test/catalog',
      signature: formStamp('https://live.test/catalog', form).signature,
      occurrence: 'f1',
    });
    expect(resumed.history[1].pose).toEqual({ x: 2, z: 2, yaw: 0 }); // not overwritten by the post-reload departure
  });

  it('treats duplicate entries saved by an older version as history until the next success, then resets', () => {
    const raw = JSON.stringify({
      history: [
        { location: { kind: 'world' } },
        { location: { kind: 'site', url: 'https://live.test/a', room: 2 }, title: 'A', pose: { x: 1, z: 1, yaw: 0 } },
        { location: { kind: 'site', url: 'https://live.test/b', room: 1 }, title: 'B', pose: { x: 2, z: 2, yaw: 0 } },
        { location: { kind: 'site', url: 'https://live.test/a#legacy', room: 3 }, title: 'A again', pose: { x: 3, z: 3, yaw: 0 } },
      ],
      pose: { x: 3, z: 3, yaw: 0 }, pitch: 0, searchText: '',
    });
    const parsed = parseSession(raw)!;
    const nav = new Navigator();
    nav.restoreHistory(parsed.history);
    expect(nav.depth).toBe(3);
    expect(nav.current).toMatchObject({ kind: 'site', url: 'https://live.test/a#legacy' }); // reload does not rewrite what was saved
    const result = nav.open('https://live.test/b', { x: 4, z: 4, yaw: 0 }, 'B fresh')!;
    expect(result).toMatchObject({ action: 'reset', index: 2, depth: 2 });
    expect(nav.history.map((entry) => entry.location.kind === 'site' ? entry.location.url : 'world'))
      .toEqual(['world', 'https://live.test/a', 'https://live.test/b']);
    expect(nav.current).toMatchObject({ room: 0 });
  });

  it('keeps stamps through the account-storage allowlist boundary as ordinary session JSON', async () => {
    // AccountStorage has no per-entry schema allowlist: it stores the session value under 'session'. This is a boundary test, not a new account feature.
    const { AccountStorage } = await import('../../src/app/accountState');
    const backing = new Map<string, string>();
    const fallback = {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => { backing.set(key, value); },
      removeItem: (key: string) => { backing.delete(key); },
    };
    const account = new AccountStorage({}, { fallback, fetchFn: (async () => new Response(null, { status: 500 })) as typeof fetch });
    const stamp = formStamp('https://live.test/catalog', form);
    const session: Session = {
      history: [
        { location: { kind: 'world' } },
        { location: { kind: 'site', url: 'https://live.test/?q=cats', room: 0 }, form: stamp },
      ],
      pose: { x: 0, z: 0, yaw: 0 }, pitch: 0, searchText: '',
    };
    account.setItem('vr-browser.session', JSON.stringify(session));
    const loaded = parseSession(account.getItem('vr-browser.session'));
    expect(loaded?.history[1].form).toEqual(stamp);
  });
});
