import { describe, expect, it, vi } from 'vitest';
import { AccountSaver, fetchAccountBookmarks } from '../../src/app/account';
import { BookmarkStore } from '../../src/app/bookmarkStore';
import {
  describeFailure,
  friendNotice,
  LOCAL_ENVIRONMENT_KEY,
  LOCAL_FEEDS_KEY,
  SocialClient,
  SocialError,
  SocialState,
  takeFriendNotice,
} from '../../src/app/social';
import { memoryStorage, mockFetch } from './socialFetch';

const signedIn = { authRequired: true, user: { name: 'Ann', email: 'ann@example.com' } };
const noAccounts = { authRequired: false, user: null };
const feedBody = { title: 'News', siteUrl: 'https://news.test/', items: [{ title: 'One', url: 'https://news.test/1', published: '2026-12-01T00:00:00Z' }] };

async function failureOf(promise: Promise<unknown>): Promise<SocialError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(SocialError);
    return err as SocialError;
  }
  throw new Error('Expected it to fail');
}

describe('SocialClient', () => {
  it('sends JSON, same-origin, to each route', async () => {
    const mock = mockFetch({
      'POST /api/friends/invite': { status: 201, body: { invite: { id: 4, email: 'bo@example.com', createdAt: '2026-12-01T00:00:00Z' }, resent: false } },
      'PUT /api/settings': { body: { environment: 'island', shareMode: 'all' } },
      'DELETE /api/friends/7': { status: 204 },
      'GET /api/feed?url=https%3A%2F%2Fnews.test%2Ffeed%3Fa%3D1': { body: feedBody },
    });
    const client = new SocialClient(mock.fetch);
    expect(await client.invite('bo@example.com')).toEqual({ invite: { id: 4, email: 'bo@example.com', createdAt: '2026-12-01T00:00:00Z' }, resent: false });
    expect(mock.calls[0]).toMatchObject({ method: 'POST', body: { email: 'bo@example.com' }, headers: { 'Content-Type': 'application/json' } });
    expect(await client.saveSettings({ shareMode: 'all' })).toEqual({ environment: 'island', shareMode: 'all' });
    expect(mock.calls[1].body).toEqual({ shareMode: 'all' });
    await client.unfriend(7);
    expect(await client.feed('https://news.test/feed?a=1')).toEqual(feedBody);
    expect(mock.fetch).toHaveBeenCalledWith('/api/friends/7', expect.objectContaining({ credentials: 'same-origin' }));
  });

  it('keeps shared on a friend’s bookmarks, and drops what isn’t a bookmark', async () => {
    const mock = mockFetch({
      'GET /api/friends/3/bookmarks': { body: { name: 'Bo', shareMode: 'chosen', bookmarks: [{ url: 'https://a.test/', title: 'A', shared: true }, { url: 'nope' }] } },
    });
    expect(await new SocialClient(mock.fetch).friendBookmarks(3)).toEqual({ name: 'Bo', shareMode: 'chosen', bookmarks: [{ url: 'https://a.test/', title: 'A', shared: true }] });
  });

  it.each([
    ['invite', 429, 'At most 10 invitations a day', 'You’ve sent as many invitations as you can today. Try again tomorrow.'],
    ['invite', 400, 'That\'s your own address', 'That\'s your own address.'],
    ['invite', 409, 'You\'re already friends', 'You’re already friends with them.'],
    ['invite', 502, 'Couldn\'t send the email; try again later', 'The invitation email couldn’t be sent. Try again later.'],
    ['accept', 410, 'That invitation has expired', 'That invitation has expired. Ask them to send a new one.'],
    ['addFeed', 409, 'At most 20 feeds', 'You can have at most 20 feeds. Remove one to add another.'],
    ['addFeed', 422, 'That address isn\'t an RSS or Atom feed', 'That address isn\'t an RSS or Atom feed.'],
    ['unfriend', 404, 'Not a friend of yours', 'You’re no longer friends with them.'],
    ['friends', 401, 'Sign in first', 'You’ve been signed out. Reload the page to sign in again.'],
    ['friends', 404, 'Accounts are not set up on this server', 'This server doesn’t have accounts, so friends and sharing aren’t available.'],
    ['settings', 500, 'Server error', 'Something went wrong on the server. Try again later.'],
  ] as const)('puts %s failing with %i in words', (action, status, server, message) => {
    expect(describeFailure(action, status, server)).toBe(message);
  });

  it('maps the server’s answer, and a failed connection, to a SocialError', async () => {
    const mock = mockFetch({
      'POST /api/friends/invite': { status: 429, body: { error: 'At most 10 invitations a day' } },
      'GET /api/friends': 'network-error',
    });
    const client = new SocialClient(mock.fetch);
    const limited = await failureOf(client.invite('bo@example.com'));
    expect(limited).toMatchObject({ status: 429, action: 'invite', message: 'You’ve sent as many invitations as you can today. Try again tomorrow.' });
    const offline = await failureOf(client.friends());
    expect(offline).toMatchObject({ status: 0, message: 'Couldn’t reach the server. Check your connection and try again.' });
  });
});

describe('SocialState without an account', () => {
  it('keeps feeds and the environment in this browser', async () => {
    const storage = memoryStorage({ [LOCAL_ENVIRONMENT_KEY]: 'city' });
    const mock = mockFetch({ 'GET /api/feed?url=https%3A%2F%2Fnews.test%2Ffeed': { body: feedBody } });
    const state = new SocialState({ account: noAccounts, storage, client: new SocialClient(mock.fetch) });
    expect(state.settings.environment).toBe('city');
    const changes: string[] = [];
    state.onChange((change) => changes.push(change));

    const feed = await state.addFeed('news.test/feed');
    expect(feed).toEqual({ id: 'https://news.test/feed', url: 'https://news.test/feed', title: 'News' });
    expect(JSON.parse(storage.data.get(LOCAL_FEEDS_KEY)!)).toEqual([{ url: 'https://news.test/feed', title: 'News' }]);
    expect(await state.setEnvironment('island')).toBe(true);
    expect(storage.data.get(LOCAL_ENVIRONMENT_KEY)).toBe('island');
    expect(changes).toEqual(['feeds', 'environment']);
    // Nothing was asked of the account routes.
    expect(mock.calls.map((call) => call.url)).toEqual(['/api/feed?url=https%3A%2F%2Fnews.test%2Ffeed']);

    // Another visit finds them.
    const again = new SocialState({ account: noAccounts, storage, client: new SocialClient(mock.fetch) });
    expect(again.feeds).toEqual([feed]);
    await again.removeFeed(feed.id);
    expect(JSON.parse(storage.data.get(LOCAL_FEEDS_KEY)!)).toEqual([]);
  });

  it('turns down what isn’t a feed, with the server’s reason, and keeps nothing', async () => {
    const storage = memoryStorage();
    const mock = mockFetch({ 'GET /api/feed?url=https%3A%2F%2Fblog.test%2F': { status: 422, body: { error: 'That address isn\'t an RSS or Atom feed' } } });
    const state = new SocialState({ account: noAccounts, storage, client: new SocialClient(mock.fetch) });
    expect((await failureOf(state.addFeed('blog.test'))).message).toBe('That address isn\'t an RSS or Atom feed.');
    expect((await failureOf(state.addFeed('not an address'))).message).toBe('That doesn’t look like a web address.');
    expect(state.feeds).toEqual([]);
    expect(storage.data.has(LOCAL_FEEDS_KEY)).toBe(false);
  });

  it('carries on when storage is unusable', async () => {
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => {} };
    const mock = mockFetch({ 'GET /api/feed?url=https%3A%2F%2Fnews.test%2F': { body: feedBody } });
    const state = new SocialState({ account: noAccounts, storage: broken, client: new SocialClient(mock.fetch) });
    expect(state.feeds).toEqual([]);
    expect(await state.setEnvironment('city')).toBe(false);
    await state.addFeed('news.test');
    expect(state.feeds).toHaveLength(1);
  });

  it('needs an account for friends', async () => {
    const state = new SocialState({ account: noAccounts, client: new SocialClient(mockFetch({}).fetch) });
    expect((await failureOf(state.invite('bo@example.com'))).message).toMatch(/Sign in/);
    expect(state.signedIn).toBe(false);
    expect(state.accountsAvailable).toBe(false);
  });
});

describe('SocialState with an account', () => {
  const friendsBody = (friends: unknown[] = [], received: unknown[] = []) => ({ body: { friends, sent: [], received } });

  it('loads settings, feeds and friends, and says what changed', async () => {
    const mock = mockFetch({
      'GET /api/settings': { body: { environment: 'island', shareMode: 'all' } },
      'GET /api/feeds': { body: { feeds: [{ id: 1, url: 'https://news.test/feed', title: 'News' }] } },
      'GET /api/friends': friendsBody([{ id: 2, name: 'Bo', email: 'bo@example.com', picture: 'https://p.test/bo.png' }]),
    });
    const state = new SocialState({ account: signedIn, client: new SocialClient(mock.fetch), storage: memoryStorage() });
    const changes: string[] = [];
    state.onChange((change) => changes.push(change));
    expect(await state.load()).toEqual([]);
    expect(state.settings).toEqual({ environment: 'island', shareMode: 'all' });
    expect(state.feeds).toEqual([{ id: '1', url: 'https://news.test/feed', title: 'News' }]);
    expect(state.friends[0].name).toBe('Bo');
    expect(changes.sort()).toEqual(['environment', 'feeds', 'friends', 'shareMode']);
    // Nothing new: nothing said.
    changes.length = 0;
    await state.refreshFriends();
    expect(changes).toEqual([]);
  });

  it('hears of a friend who accepted meanwhile', async () => {
    const mock = mockFetch({ 'GET /api/friends': [friendsBody(), friendsBody([{ id: 2, name: 'Bo', email: 'bo@example.com' }])] });
    const state = new SocialState({ account: signedIn, client: new SocialClient(mock.fetch) });
    const changes: string[] = [];
    state.onChange((change) => changes.push(change));
    await state.refreshFriends();
    await state.refreshFriends();
    expect(changes).toEqual(['friends']);
  });

  it('keeps the environment with the account, not this browser', async () => {
    const storage = memoryStorage();
    const mock = mockFetch({ 'PUT /api/settings': { body: { environment: 'city', shareMode: 'chosen' } } });
    const state = new SocialState({ account: signedIn, client: new SocialClient(mock.fetch), storage });
    expect(await state.setEnvironment('city')).toBe(true);
    expect(mock.calls[0]).toMatchObject({ method: 'PUT', url: '/api/settings', body: { environment: 'city' } });
    expect(storage.data.size).toBe(0);
  });

  it('puts the share mode back if it can’t be saved', async () => {
    const mock = mockFetch({ 'PUT /api/settings': { status: 500, body: { error: 'Server error' } } });
    const state = new SocialState({ account: signedIn, client: new SocialClient(mock.fetch) });
    await failureOf(state.setShareMode('all'));
    expect(state.settings.shareMode).toBe('chosen');
  });

  it('gathers clusters in parallel, keeping what worked', async () => {
    const mock = mockFetch({
      'GET /api/feeds': { body: { feeds: [{ id: 1, url: 'https://news.test/feed', title: 'News' }, { id: 2, url: 'https://gone.test/feed', title: 'Gone' }] } },
      'GET /api/friends': friendsBody([{ id: 5, name: 'Bo', email: 'bo@example.com', picture: 'https://p.test/bo.png' }, { id: 6, name: 'Cy', email: 'cy@example.com' }]),
      'GET /api/settings': { body: { shareMode: 'chosen' } },
      'GET /api/feed?url=https%3A%2F%2Fnews.test%2Ffeed': { body: feedBody },
      'GET /api/feed?url=https%3A%2F%2Fgone.test%2Ffeed': { status: 502, body: { error: 'The feed\'s site answered 500' } },
      'GET /api/friends/5/bookmarks': { body: { name: 'Bo', shareMode: 'all', bookmarks: [{ url: 'https://a.test/', title: 'A' }] } },
      'GET /api/friends/6/bookmarks': { status: 404, body: { error: 'Not a friend of yours' } },
    });
    const state = new SocialState({ account: signedIn, client: new SocialClient(mock.fetch) });
    await state.load();
    const { clusters, errors } = await state.clusters();
    expect(clusters).toEqual([
      { kind: 'feed', id: '1', title: 'News', siteUrl: 'https://news.test/', items: feedBody.items },
      { kind: 'friend', id: 5, name: 'Bo', picture: 'https://p.test/bo.png', bookmarks: [{ url: 'https://a.test/', title: 'A' }] },
    ]);
    expect(errors).toEqual([
      { kind: 'feed', id: '2', name: 'Gone', message: 'The feed\'s site answered 500.' },
      { kind: 'friend', id: 6, name: 'Cy', message: 'You’re no longer friends with them.' },
    ]);
  });

  it('accepts, declines and unfriends, taking each off its list', async () => {
    const mock = mockFetch({
      'GET /api/friends': [friendsBody([], [{ id: 8, fromName: 'Bo', fromEmail: 'bo@example.com', createdAt: '' }, { id: 9, fromName: 'Cy', fromEmail: 'cy@example.com', createdAt: '' }]), friendsBody([{ id: 2, name: 'Bo', email: 'bo@example.com' }], [{ id: 9, fromName: 'Cy', fromEmail: 'cy@example.com', createdAt: '' }])],
      'POST /api/friends/invites/8/accept': { body: { friend: { id: 2, name: 'Bo', email: 'bo@example.com' } } },
      'DELETE /api/friends/invites/9': { status: 204 },
      'DELETE /api/friends/2': { status: 404, body: { error: 'Not a friend of yours' } },
    });
    const state = new SocialState({ account: signedIn, client: new SocialClient(mock.fetch) });
    await state.refreshFriends();
    expect(await state.acceptInvite(8)).toEqual({ id: 2, name: 'Bo', email: 'bo@example.com' });
    expect(state.friends.map((friend) => friend.id)).toEqual([2]);
    await state.declineInvite(9);
    expect(state.received).toEqual([]);
    // Already gone on the server is gone here too.
    await state.unfriend(2);
    expect(state.friends).toEqual([]);
  });
});

describe('a bookmark’s shared mark', () => {
  it('survives this browser’s storage, and an edit of its name', () => {
    const storage = memoryStorage();
    const store = new BookmarkStore(storage, [{ url: 'https://a.test/', title: 'A' }]);
    expect(store.setShared('https://a.test/', true)).toBe(true);
    expect(new BookmarkStore(storage).list).toEqual([{ url: 'https://a.test/', title: 'A', shared: true }]);
    store.update('https://a.test/', { url: 'https://a.test/', title: 'Renamed', custom: true });
    expect(new BookmarkStore(storage).list[0]).toEqual({ url: 'https://a.test/', title: 'Renamed', custom: true, shared: true });
    store.setShared('https://a.test/', false);
    expect(new BookmarkStore(storage).list[0]).toEqual({ url: 'https://a.test/', title: 'Renamed', custom: true });
    expect(store.setShared('https://missing.test/', true)).toBe(false);
  });

  it('is sent to the account, and comes back from it', async () => {
    vi.useFakeTimers();
    try {
      const mock = mockFetch({ 'PUT /api/bookmarks': { body: {} }, 'GET /api/bookmarks': { body: { bookmarks: [{ url: 'https://a.test/', title: 'A', shared: true }] } } });
      const saver = new AccountSaver(mock.fetch);
      const store = new BookmarkStore(memoryStorage(), [], { initial: [{ url: 'https://a.test/', title: 'A' }], save: (list) => saver.save(list) });
      store.setShared('https://a.test/', true);
      await vi.runAllTimersAsync();
      expect(mock.calls[0]).toMatchObject({ method: 'PUT', body: { bookmarks: [{ url: 'https://a.test/', title: 'A', shared: true }] } });
      expect(await fetchAccountBookmarks(mock.fetch)).toEqual([{ url: 'https://a.test/', title: 'A', shared: true }]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('friendNotice', () => {
  it('has a message for each way the emailed link can land', () => {
    expect(friendNotice('?friend=added')).toMatch(/^Friend added/);
    expect(friendNotice('?friend=wrong-account')).toMatch(/different email address/);
    expect(friendNotice('?friend=expired')).toMatch(/expired/);
    expect(friendNotice('?friend=invalid')).toMatch(/doesn’t work/);
    expect(friendNotice('?friend=whatever')).toBe(friendNotice('?friend=invalid'));
    expect(friendNotice('?debug')).toBeNull();
    expect(friendNotice('')).toBeNull();
  });

  it('takes the parameter out of the address without a new entry, keeping the entry’s state', () => {
    const history = { state: { logInnGuard: true } as unknown, replaceState: vi.fn() };
    const message = takeFriendNotice({ search: '?debug&friend=added&x=1', pathname: '/', hash: '#top' }, history);
    expect(message).toMatch(/^Friend added/);
    expect(history.replaceState).toHaveBeenCalledWith({ logInnGuard: true }, '', '/?debug&x=1#top');
    const untouched = { state: null, replaceState: vi.fn() };
    expect(takeFriendNotice({ search: '?debug', pathname: '/', hash: '' }, untouched)).toBeNull();
    expect(untouched.replaceState).not.toHaveBeenCalled();
  });
});
