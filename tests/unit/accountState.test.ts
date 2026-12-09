import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAccount } from '../../src/app/account';
import { AccountStorage, fetchAccountState, forgetPersonalData, settleAccountStorage, STATE_SAVE_DELAY_MS } from '../../src/app/accountState';
import { startingLayout } from '../../src/app/layoutChoice';
import { loadSession, SessionWriter, type Session } from '../../src/app/session';
import { SocialClient, SocialState } from '../../src/app/social';
import { splashWanted } from '../../src/app/splash';
import { startingEnvironment } from '../../src/scene/environments/choice';
import { IgnoreRules } from '../../src/site/ignoreRules';
import { memoryStorage, mockFetch, settle } from './socialFetch';

const signedIn = { authRequired: true, user: { name: 'Ann', email: 'ann@example.com' } };
const at = (x: number): Session => ({ history: [{ location: { kind: 'world' } }], pose: { x, z: 2, yaw: 0.5 }, pitch: 0.1, searchText: '' });

/** Every PUT /api/state sent, with whether it was to outlive the page. */
function puts(mock: ReturnType<typeof mockFetch>) {
  const sent = (mock.fetch as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls;
  return sent.filter(([url, init]) => url === '/api/state' && init.method === 'PUT').map(([, init]) => ({ body: JSON.parse(String(init.body)), keepalive: !!init.keepalive }));
}

describe('loading the account\'s state', () => {
  it('reads GET /api/state', async () => {
    const mock = mockFetch({ 'GET /api/state': { body: { state: { speed: 2, splash: 'hidden' } } } });
    expect(await fetchAccountState(mock.fetch)).toEqual({ speed: 2, splash: 'hidden' });
    const kept = await AccountStorage.load({ fallback: memoryStorage(), fetchFn: mock.fetch });
    expect(kept.getItem('vr-browser.speed')).toBe('2');
    expect(kept.getItem('vr-browser.splash')).toBe('hidden');
    expect(kept.getItem('vr-browser.session')).toBeNull();
    expect(kept.isEmpty).toBe(false);
  });

  it.each([[{ status: 500 }], ['network-error' as const], [{ body: { state: [] } }], [{ status: 401 }]])('throws when it can\'t be had: %j', async (reply) => {
    const mock = mockFetch({ 'GET /api/state': reply });
    await expect(AccountStorage.load({ fallback: memoryStorage(), fetchFn: mock.fetch })).rejects.toThrow();
  });
});

describe('the account\'s storage', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const make = (state: Record<string, unknown> = {}, routes: Parameters<typeof mockFetch>[0] = { 'PUT /api/state': { body: { ok: true } } }) => {
    const mock = mockFetch(routes);
    const local = memoryStorage();
    const problems: string[] = [];
    const kept = new AccountStorage(state, { fallback: local, fetchFn: mock.fetch, onProblem: (message) => problems.push(message) });
    return { mock, local, kept, problems };
  };

  it('answers from memory, and keeps your own things out of the browser', async () => {
    const { kept, local, mock } = make({ session: at(1) });
    expect(loadSession(kept)).toEqual(at(1));
    new SessionWriter(kept).save(at(5));
    kept.setItem('vr-browser.speed', '1.5');
    expect(loadSession(kept)).toEqual(at(5));
    expect(kept.getItem('vr-browser.speed')).toBe('1.5');
    expect([...local.data.keys()]).toEqual([]);
    expect(mock.calls).toHaveLength(0);
  });

  it('leaves caches and the signed-out lists in the browser', () => {
    const { kept, local, mock } = make();
    for (const key of ['vr-browser.page-info', 'vr-browser.blocked-sites', 'vr-browser.bookmark-list', 'vr-browser.bookmarks', 'vr-browser.feeds']) {
      kept.setItem(key, '[1]');
      expect(local.getItem(key)).toBe('[1]');
      expect(kept.getItem(key)).toBe('[1]');
      kept.removeItem(key);
      expect(local.getItem(key)).toBeNull();
    }
    expect(mock.calls).toHaveLength(0);
  });

  it('keeps the landscape and layout for this visit only, as the account\'s settings are saved elsewhere', async () => {
    const { kept, local, mock } = make();
    kept.remember('vr-browser.environment', 'moon');
    kept.remember('vr-browser.layout', 'wheel');
    expect(startingEnvironment(kept, 'mountains')).toBe('moon');
    expect(startingLayout(kept, 'scattered')).toBe('wheel');
    kept.setItem('vr-browser.layout', 'scattered');
    expect(startingLayout(kept, 'wheel')).toBe('scattered');
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS * 3);
    expect(mock.calls).toHaveLength(0);
    expect(local.data.size).toBe(0);
  });

  it('saves a walk as one request every few seconds, with the latest of everything together', async () => {
    const { kept, mock } = make();
    const writer = new SessionWriter(kept);
    // A save a second for ten seconds, as the app does while you walk.
    for (let s = 0; s < 10; s++) {
      writer.save(at(s));
      if (s === 2) kept.setItem('vr-browser.speed', '2');
      await vi.advanceTimersByTimeAsync(1000);
    }
    const sent = puts(mock);
    expect(sent.length).toBeGreaterThanOrEqual(2);
    expect(sent.length).toBeLessThanOrEqual(Math.ceil(10_000 / STATE_SAVE_DELAY_MS));
    expect(sent[0].body).toEqual({ session: at(3), speed: 2 });
    expect(sent.every((put) => !put.keepalive)).toBe(true);
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS);
    expect(puts(mock).at(-1)!.body).toEqual({ session: at(9) });
    expect(kept.hasPending).toBe(false);
  });

  it('sends nothing for a value that hasn\'t changed, and null for one forgotten', async () => {
    const { kept, mock } = make({ splash: 'hidden', speed: 2 });
    kept.setItem('vr-browser.speed', '2');
    kept.removeItem('vr-browser.session');
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS);
    expect(mock.calls).toHaveLength(0);
    kept.removeItem('vr-browser.splash');
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS);
    expect(puts(mock).map((put) => put.body)).toEqual([{ splash: null }]);
    expect(splashWanted(kept)).toBe(true);
  });

  it('keeps ignore rules with the account', async () => {
    const { kept, mock } = make({ ignore: [{ fragment: 'Special:', site: null }] });
    const rules = new IgnoreRules(kept);
    expect(rules.list).toEqual([{ fragment: 'Special:', site: null }]);
    expect(rules.add('Help:', 'wikipedia.org')).toBeNull();
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS);
    expect(puts(mock).at(-1)!.body.ignore).toEqual([{ fragment: 'Special:', site: null }, { fragment: 'Help:', site: 'wikipedia.org' }]);
  });

  it('sends what\'s waiting as the page is hidden or closed, in a request that outlives it', async () => {
    const { kept, mock } = make();
    const target = Object.assign(new EventTarget(), { document: Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState }) });
    kept.flushOnLeave(target as never);
    new SessionWriter(kept).save(at(7));
    target.dispatchEvent(new Event('pagehide'));
    expect(puts(mock)).toEqual([{ body: { session: at(7) }, keepalive: true }]);
    // Nothing left for the timer to send.
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS * 2);
    expect(puts(mock)).toHaveLength(1);

    kept.setItem('vr-browser.speed', '3');
    target.document.dispatchEvent(new Event('visibilitychange'));
    expect(puts(mock)).toHaveLength(1);
    target.document.visibilityState = 'hidden';
    target.document.dispatchEvent(new Event('visibilitychange'));
    expect(puts(mock).at(-1)).toEqual({ body: { speed: 3 }, keepalive: true });
    // Nothing waiting, nothing sent.
    target.dispatchEvent(new Event('pagehide'));
    expect(puts(mock)).toHaveLength(2);
  });

  it('tries again when the server can\'t be reached, with whatever is newest', async () => {
    const { kept, mock, problems } = make({}, { 'PUT /api/state': ['network-error', 'network-error', { body: { ok: true } }] });
    kept.setItem('vr-browser.speed', '2');
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS);
    kept.setItem('vr-browser.speed', '3');
    await vi.advanceTimersByTimeAsync(60_000);
    const sent = puts(mock);
    expect(sent.map((put) => put.body)).toEqual([{ speed: 2 }, { speed: 3 }, { speed: 3 }]);
    expect(problems).toHaveLength(1);
    expect(kept.hasPending).toBe(false);
  });

  it('stops when signed out, and gives up on what the server refuses', async () => {
    const refused = make({}, { 'PUT /api/state': [{ status: 413, body: { error: 'too big' } }, { body: { ok: true } }] });
    refused.kept.setItem('vr-browser.session', JSON.stringify(at(1)));
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS * 5);
    expect(puts(refused.mock)).toHaveLength(1);
    expect(refused.problems).toHaveLength(1);
    refused.kept.setItem('vr-browser.speed', '2');
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS);
    expect(puts(refused.mock)).toHaveLength(2);

    const out = make({}, { 'PUT /api/state': { status: 401 } });
    out.kept.setItem('vr-browser.speed', '2');
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS);
    out.kept.setItem('vr-browser.speed', '3');
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS * 5);
    out.kept.flush();
    expect(puts(out.mock)).toHaveLength(1);
    expect(out.problems[0]).toMatch(/signed out/);
    // Still answers from memory.
    expect(out.kept.getItem('vr-browser.speed')).toBe('3');
  });
});

describe('a first sign-in', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const browser = () =>
    memoryStorage({
      'vr-browser.session': JSON.stringify(at(4)),
      'vr-browser.speed': '1.5',
      'vr-browser.splash': 'hidden',
      'vr-browser.ignore': JSON.stringify([{ fragment: 'Talk:', site: null }]),
      'vr-browser.layout': 'wheel',
      'vr-browser.environment': 'city',
      'vr-browser.page-info': '{}',
    });

  it('brings up what this browser had, for an account with nothing yet, and leaves the browser\'s copy', async () => {
    const mock = mockFetch({ 'PUT /api/state': { body: { ok: true } } });
    const local = browser();
    const kept = new AccountStorage({}, { fallback: local, fetchFn: mock.fetch });
    const { adopted, layout } = settleAccountStorage(kept, { environment: 'moon', layout: 'scattered' });
    expect(adopted.sort()).toEqual(['vr-browser.ignore', 'vr-browser.layout', 'vr-browser.session', 'vr-browser.speed', 'vr-browser.splash']);
    // The layout goes to the account's settings; the landscape was the account's already.
    expect(layout).toBe('wheel');
    expect(startingLayout(kept, 'scattered')).toBe('wheel');
    expect(startingEnvironment(kept, 'mountains')).toBe('moon');
    expect(loadSession(kept)).toEqual(at(4));
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS);
    expect(puts(mock).map((put) => put.body)).toEqual([{ session: at(4), speed: 1.5, splash: 'hidden', ignore: [{ fragment: 'Talk:', site: null }] }]);
    expect(local.getItem('vr-browser.speed')).toBe('1.5');
  });

  it('brings this browser\'s trees up too, unless the account has the same', () => {
    const local = browser();
    local.setItem('vr-browser.trees', '4');
    const kept = new AccountStorage({}, { fallback: local, fetchFn: mockFetch({}).fetch });
    const settled = settleAccountStorage(kept, { environment: null, layout: 'wheel', treeDensity: 2 });
    expect(settled.treeDensity).toBe(4);
    expect(settled.adopted).toContain('vr-browser.trees');
    expect(kept.getItem('vr-browser.trees')).toBe('4');
    const same = new AccountStorage({}, { fallback: local, fetchFn: mockFetch({}).fetch });
    expect(settleAccountStorage(same, { environment: null, treeDensity: 4 }).treeDensity).toBeNull();
    // Afterwards the account's win.
    const later = new AccountStorage({ speed: 1 }, { fallback: local, fetchFn: mockFetch({}).fetch });
    expect(settleAccountStorage(later, { environment: null, treeDensity: 0 }).treeDensity).toBeNull();
    expect(later.getItem('vr-browser.trees')).toBe('0');
  });

  it('doesn\'t save the layout when the account has it already', () => {
    const kept = new AccountStorage({}, { fallback: browser(), fetchFn: mockFetch({}).fetch });
    expect(settleAccountStorage(kept, { environment: null, layout: 'wheel' }).layout).toBeNull();
  });

  it('otherwise leaves the account\'s own, whatever this browser has', async () => {
    const mock = mockFetch({});
    const kept = new AccountStorage({ session: at(9) }, { fallback: browser(), fetchFn: mock.fetch });
    expect(settleAccountStorage(kept, { environment: 'island', layout: 'scattered' })).toEqual({ adopted: [], layout: null, treeDensity: null });
    expect(loadSession(kept)).toEqual(at(9));
    expect(kept.getItem('vr-browser.speed')).toBeNull();
    expect(startingLayout(kept, 'wheel')).toBe('scattered');
    expect(startingEnvironment(kept, 'mountains')).toBe('island');
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS * 2);
    expect(mock.calls).toHaveLength(0);
  });

  it('with nothing in this browser either, brings up nothing', async () => {
    const mock = mockFetch({});
    const kept = new AccountStorage({}, { fallback: memoryStorage(), fetchFn: mock.fetch });
    expect(settleAccountStorage(kept, { environment: null })).toEqual({ adopted: [], layout: null, treeDensity: null });
    await vi.advanceTimersByTimeAsync(STATE_SAVE_DELAY_MS * 2);
    expect(mock.calls).toHaveLength(0);
  });
});

describe('the layout as an account setting', () => {
  it('is read with the settings, and saved at once, going back if it can\'t be', async () => {
    const mock = mockFetch({
      'GET /api/settings': { body: { environment: 'island', shareMode: 'chosen', layout: 'scattered' } },
      'PUT /api/settings': [{ body: { environment: 'island', shareMode: 'chosen', layout: 'wheel' } }, { status: 500 }],
    });
    const state = new SocialState({ account: signedIn, client: new SocialClient(mock.fetch) });
    const changes: string[] = [];
    state.onChange((change) => changes.push(change));
    await state.refreshSettings();
    expect(state.settings.layout).toBe('scattered');
    await state.setLayout('wheel');
    expect(state.settings.layout).toBe('wheel');
    expect(mock.calls.at(-1)).toMatchObject({ method: 'PUT', url: '/api/settings', body: { layout: 'wheel' } });
    const failing = state.setLayout('scattered');
    // Optimistic: changed before the server answers.
    expect(state.settings.layout).toBe('scattered');
    await expect(failing).rejects.toThrow();
    expect(state.settings.layout).toBe('wheel');
    expect(changes.filter((change) => change === 'layout')).toHaveLength(4);
    await settle();
  });

  it('needs an account', async () => {
    const state = new SocialState({ account: { authRequired: false, user: null } });
    await expect(state.setLayout('wheel')).rejects.toThrow(/Sign in/);
  });
});

describe('after an account is deleted', () => {
  it('this browser forgets your own things, and keeps its caches', () => {
    const local = memoryStorage({
      'vr-browser.session': '{}',
      'vr-browser.speed': '2',
      'vr-browser.splash': 'hidden',
      'vr-browser.ignore': '[]',
      'vr-browser.layout': 'wheel',
      'vr-browser.environment': 'moon',
      'vr-browser.trees': '0',
      'vr-browser.page-info': '{}',
      'vr-browser.blocked-sites': '[]',
    });
    forgetPersonalData(local);
    expect([...local.data.keys()].sort()).toEqual(['vr-browser.blocked-sites', 'vr-browser.page-info']);
    expect(() => forgetPersonalData(null)).not.toThrow();
  });
});

describe('the trees, signed out', () => {
  it('are read from and kept in this browser', async () => {
    const local = memoryStorage({ 'vr-browser.trees': '3' });
    const state = new SocialState({ account: { authRequired: false, user: null }, storage: local });
    expect(state.settings.treeDensity).toBe(3);
    expect(await state.setTreeDensity(1)).toBe(true);
    expect(local.getItem('vr-browser.trees')).toBe('1');
    await expect(state.setTreeDensity(7)).rejects.toThrow();
    expect(new SocialState({ account: { authRequired: false, user: null }, storage: memoryStorage({ 'vr-browser.trees': 'lots' }) }).settings.treeDensity).toBeUndefined();
  });
});

describe('who is signed in', () => {
  it('comes with their picture, when Google has one', async () => {
    const mock = mockFetch({ 'GET /api/me': { body: { authRequired: true, user: { name: 'Ann', email: 'a@x.test', picture: 'https://p.test/a.png' } } } });
    expect((await fetchAccount(mock.fetch)).user).toEqual({ name: 'Ann', email: 'a@x.test', picture: 'https://p.test/a.png' });
  });
});
