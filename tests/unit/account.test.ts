// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountSaver, fetchAccount, fetchAccountBookmarks } from '../../src/app/account';
import { BookmarkStore } from '../../src/app/bookmarkStore';
import { showSignIn, signInProblem } from '../../src/app/signInScreen';

afterEach(() => vi.useRealTimers());

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const site = (name: string) => ({ url: `https://${name}.test/`, title: name });

describe('fetchAccount', () => {
  it('reads who is signed in, and whether anyone has to be', async () => {
    const account = await fetchAccount(async () => json({ authRequired: true, user: { name: 'Ada', email: 'ada@x.test' } }));
    expect(account).toEqual({ authRequired: true, user: { name: 'Ada', email: 'ada@x.test' } });
  });
  it('takes a server without accounts, or out of reach, as open', async () => {
    expect(await fetchAccount(async () => json({}, 404))).toEqual({ authRequired: false, user: null });
    expect(await fetchAccount(async () => { throw new Error('offline'); })).toEqual({ authRequired: false, user: null });
  });
  it('reads the account\'s list, cleaned, or null for a new account', async () => {
    expect(await fetchAccountBookmarks(async () => json({ bookmarks: null }))).toBeNull();
    expect(await fetchAccountBookmarks(async () => json({ bookmarks: ['https://a.test/', 'javascript:x'] }))).toEqual([{ url: 'https://a.test/', title: 'a.test' }]);
  });
});

describe('AccountSaver', () => {
  const recorder = (answers: (() => Response)[] = []) => {
    const sent: { list: unknown; keepalive: boolean }[] = [];
    const fetchFn = vi.fn(async (_url: unknown, init?: RequestInit) => {
      sent.push({ list: JSON.parse(String(init?.body)).bookmarks, keepalive: !!init?.keepalive });
      return (answers.shift() ?? (() => json({})))();
    }) as unknown as typeof fetch;
    return { sent, fetchFn };
  };

  it('saves the latest list once a run of edits is over', async () => {
    vi.useFakeTimers();
    const { sent, fetchFn } = recorder();
    const saver = new AccountSaver(fetchFn);
    saver.save([site('a')]);
    saver.save([site('a'), site('b')]);
    await vi.advanceTimersByTimeAsync(300);
    saver.save([site('b')]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent).toEqual([{ list: [site('b')], keepalive: false }]);
  });

  it('tries again when the server can\'t be reached, saying so once', async () => {
    vi.useFakeTimers();
    const { sent, fetchFn } = recorder([() => { throw new Error('offline'); }, () => json({}, 503)]);
    const problems: string[] = [];
    const saver = new AccountSaver(fetchFn, (m) => problems.push(m));
    saver.save([site('a')]);
    await vi.advanceTimersByTimeAsync(700);
    await vi.advanceTimersByTimeAsync(2100);
    await vi.advanceTimersByTimeAsync(5100);
    expect(sent).toHaveLength(3);
    expect(saver.hasPending).toBe(false);
    expect(problems).toEqual(['Your bookmarks couldn’t be saved; trying again.']);
  });

  it('says when the session has gone, rather than trying for ever', async () => {
    vi.useFakeTimers();
    const { sent, fetchFn } = recorder([() => json({}, 401)]);
    const problems: string[] = [];
    const saver = new AccountSaver(fetchFn, (m) => problems.push(m));
    saver.save([site('a')]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(1);
    expect(problems[0]).toMatch(/signed out/);
  });

  it('sends what\'s waiting as the page closes, in a way that outlives it', async () => {
    const { sent, fetchFn } = recorder();
    const saver = new AccountSaver(fetchFn);
    saver.save([site('a')]);
    saver.flush();
    expect(sent).toEqual([{ list: [site('a')], keepalive: true }]);
    saver.flush();
    expect(sent).toHaveLength(1);
  });
});

describe('BookmarkStore kept with an account', () => {
  const memory = () => {
    const values = new Map<string, string>();
    return { values, getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v), removeItem: (k: string) => void values.delete(k) };
  };

  it('starts from the account\'s list, saves edits there, and leaves this browser\'s own alone', () => {
    const storage = memory();
    const saves: unknown[] = [];
    const store = new BookmarkStore(storage, [site('file')], { initial: [site('mine')], save: (list) => saves.push(list) });
    expect(store.list).toEqual([site('mine')]);
    expect(store.add(site('new'))).toBe(true);
    store.move(site('new').url, -1);
    expect(saves.at(-1)).toEqual([site('new'), site('mine')]);
    expect(storage.values.size).toBe(0);
  });

  it('resets to the bookmarks file, and saves that', () => {
    const saves: unknown[] = [];
    const store = new BookmarkStore(memory(), [site('file')], { initial: [site('mine')], save: (list) => saves.push(list) });
    store.reset();
    expect(store.list).toEqual([site('file')]);
    expect(saves).toEqual([[site('file')]]);
  });
});

describe('the sign-in screen', () => {
  it('offers to sign in with Google, saying what the app is', () => {
    document.body.replaceChildren();
    showSignIn(document.body, null);
    const link = document.querySelector<HTMLAnchorElement>('#signin a')!;
    expect(link.textContent).toBe('Sign in with Google');
    expect(link.getAttribute('href')).toBe('/auth/login');
    expect(document.getElementById('signin')!.textContent).toContain('web browser you walk through');
    expect(document.querySelector('[role=alert]')).toBeNull();
  });

  it('says why the last attempt didn\'t work, and tidies the address', () => {
    history.replaceState(null, '', '/?signin=denied&debug');
    const problem = signInProblem(location, history);
    expect(problem).toMatch(/isn’t allowed/);
    expect(location.search).toBe('?debug');
    document.body.replaceChildren();
    showSignIn(document.body, problem);
    expect(document.querySelector('[role=alert]')!.textContent).toBe(problem);
    expect(signInProblem(location, history)).toBeNull();
  });
});
