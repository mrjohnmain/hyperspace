// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { BookmarkPanel, type BookmarkPanelCallbacks } from '../../src/app/bookmarkPanel';
import type { Bookmark } from '../../src/app/bookmarks';
import { BookmarkStore } from '../../src/app/bookmarkStore';
import { SettingsPanel, type SettingsPanelOptions } from '../../src/app/settingsPanel';
import { LOCAL_ENVIRONMENT_KEY, SocialClient, SocialState } from '../../src/app/social';
import type { IgnoreRule } from '../../src/site/ignoreRules';
import { memoryStorage, mockFetch, settle, type Reply } from './socialFetch';

const ENVIRONMENTS = [
  { name: 'mountains', label: 'Mountain valley' },
  { name: 'island', label: 'Island' },
  { name: 'city', label: 'City park' },
];
const signedIn = { authRequired: true, user: { name: 'Ann', email: 'ann@example.com' } };
const noAccounts = { authRequired: false, user: null };
const friendsReply = (body: Partial<{ friends: unknown[]; sent: unknown[]; received: unknown[] }> = {}): Reply => ({ body: { friends: [], sent: [], received: [], ...body } });

interface Setup {
  routes?: Record<string, Reply | Reply[]>;
  account?: typeof signedIn | typeof noAccounts;
  shareMode?: 'all' | 'chosen';
  bookmarks?: Bookmark[];
}

function setup({ routes = {}, account = signedIn, shareMode = 'chosen', bookmarks = [{ url: 'https://a.test/', title: 'A' }, { url: 'https://b.test/', title: 'B' }] }: Setup = {}) {
  document.body.replaceChildren();
  const mock = mockFetch({ 'GET /api/friends': friendsReply(), ...routes });
  const storage = memoryStorage();
  const store = new BookmarkStore(storage, bookmarks);
  const state = new SocialState({ account, settings: { shareMode }, client: new SocialClient(mock.fetch), storage });
  const social = {
    state,
    environments: ENVIRONMENTS,
    currentEnvironment: () => 'mountains',
    onEnvironment: vi.fn(),
    onFeedsChanged: vi.fn(),
    onFriendsChanged: vi.fn(),
    onShareChanged: vi.fn(),
    bookmarks: () => store.list,
    closed: vi.fn(),
    ...(account.user ? { account: account.user, signOut: vi.fn() } : {}),
  } satisfies SettingsPanelOptions;
  const panel = new SettingsPanel(document.body, social);
  // The Bookmarks panel beside it, for the Shared pills, wired as the app wires it.
  const callbacks: BookmarkPanelCallbacks = {
    list: () => store.list,
    add: () => null,
    update: () => null,
    remove: vi.fn(),
    reorder: vi.fn(),
    moveTo: vi.fn(),
    ignoreRules: () => [] as readonly IgnoreRule[],
    addIgnoreRule: () => null,
    removeIgnoreRule: vi.fn(),
    reset: vi.fn(),
    clearCache: vi.fn(),
    closed: vi.fn(),
    setShared: (url, shared) => {
      store.setShared(url, shared);
      panel.refresh();
    },
    shareMode: () => (state.signedIn ? state.settings.shareMode : null),
  };
  const bookmarkPanel = new BookmarkPanel(document.body, callbacks);
  social.onShareChanged.mockImplementation(() => bookmarkPanel.refresh());
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => panel.root.querySelector<T>(selector)!;
  const $$ = (selector: string) => [...panel.root.querySelectorAll<HTMLElement>(selector)];
  const pills = () => [...bookmarkPanel.root.querySelectorAll<HTMLButtonElement>('.share-toggle')];
  const click = (selector: string) => $<HTMLButtonElement>(selector).click();
  const type = (selector: string, text: string) => {
    $<HTMLInputElement>(selector).value = text;
  };
  const enter = (selector: string) => $(selector).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  return { panel, bookmarks: bookmarkPanel, pills, mock, store, storage, state, social, callbacks, $, $$, click, type, enter };
}

describe('the Settings panel', () => {
  const key = (target: Element, k: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

  it('starts on the landscape, and moves between tabs with the arrow keys', () => {
    const { panel, $, $$ } = setup();
    expect(panel.isOpen).toBe(false);
    panel.open();
    expect(panel.isOpen).toBe(true);
    expect(panel.currentTab).toBe('landscape');
    expect($$('[role="tab"]').map((tab) => tab.textContent)).toEqual(['Landscape', 'Display', 'Friends', 'Feeds', 'Profile']);
    expect(document.activeElement).toBe($('#settings-tab-landscape'));
    expect($('#settings-pane-friends').hidden).toBe(true);
    key($('[role="tablist"]'), 'ArrowRight');
    expect(panel.currentTab).toBe('display');
    expect($('#settings-pane-display').hidden).toBe(false);
    key($('[role="tablist"]'), 'ArrowRight');
    expect(panel.currentTab).toBe('friends');
    expect(document.activeElement).toBe($('#settings-tab-friends'));
    expect($('#settings-tab-friends').getAttribute('aria-selected')).toBe('true');
    expect($('#settings-tab-friends').tabIndex).toBe(0);
    expect($('#settings-tab-landscape').tabIndex).toBe(-1);
    expect($('#settings-pane-friends').hidden).toBe(false);
    expect($('#settings-pane-landscape').hidden).toBe(true);
    key($('[role="tablist"]'), 'End');
    expect(panel.currentTab).toBe('profile');
    key($('[role="tablist"]'), 'ArrowRight');
    expect(panel.currentTab).toBe('landscape');
    key($('[role="tablist"]'), 'ArrowLeft');
    expect(panel.currentTab).toBe('profile');
    key($('[role="tablist"]'), 'Home');
    expect(panel.currentTab).toBe('landscape');
  });

  it('can open on a given tab', () => {
    const { panel, $ } = setup();
    panel.open('feeds');
    expect(panel.currentTab).toBe('feeds');
    expect(document.activeElement).toBe($('#settings-tab-feeds'));
  });

  it('keeps development, keyboard, HUD and avatar-view controls together on Display', () => {
    const development = vi.fn();
    const offset = vi.fn();
    const scale = vi.fn();
    const help = vi.fn();
    // Build a panel with the presentation controls supplied by App.
    const state = new SocialState({ account: noAccounts, client: new SocialClient(mockFetch({}).fetch), storage: memoryStorage() });
    const display = new SettingsPanel(document.body, {
      state, environments: [], onEnvironment: vi.fn(), closed: vi.fn(),
      currentDevelopmentEnabled: () => true, onDevelopmentEnabled: development,
      onAvatarViewOffset: offset,
      onAvatarScale: scale,
      showHelp: () => true, onShowHelp: help,
    });
    display.open('landscape');
    expect(display.root.querySelector('#settings-pane-landscape')!.querySelector('.development-tools-setting')).toBeNull();
    display.open('display');
    expect(display.root.querySelector('.development-tools-setting')).not.toBeNull();
    expect(display.root.querySelector('.hud-appearance')).toBeNull();
    expect(display.root.querySelector('.avatar-view-offset')).not.toBeNull();
    expect(display.root.querySelector('#show-help')).not.toBeNull();
    expect(display.root.querySelector<HTMLInputElement>('#avatar-view-right')!.value).toBe('0');
    expect(display.root.querySelector<HTMLInputElement>('#avatar-view-up')!.value).toBe('1.9');
    expect(display.root.querySelector<HTMLInputElement>('#avatar-view-back')!.value).toBe('1.2');
    const distanceBehind = display.root.querySelector<HTMLInputElement>('#avatar-view-back')!;
    expect(distanceBehind.min).toBe('0.5');
    distanceBehind.value = '0.5'; distanceBehind.dispatchEvent(new Event('input'));
    expect(offset).toHaveBeenCalledWith('back', 0.5);
    const avatarSize = display.root.querySelector<HTMLInputElement>('.avatar-size-setting input[type="range"]')!;
    expect(avatarSize.value).toBe('0.75');
    expect(avatarSize.min).toBe('0.3');
    avatarSize.value = '1.25'; avatarSize.dispatchEvent(new Event('input'));
    expect(scale).toHaveBeenCalledWith(1.25);
  });

  it('closes on Escape, on Close, and on a press outside it, but not on one inside', async () => {
    const { panel, social, $ } = setup();
    panel.open();
    key($('#settings-tab-landscape'), 'Escape');
    expect(panel.isOpen).toBe(false);
    expect(social.closed).toHaveBeenCalledTimes(1);
    // Closing again does nothing.
    panel.close();
    expect(social.closed).toHaveBeenCalledTimes(1);

    panel.open();
    click$(panel, '.close-panel');
    expect(panel.isOpen).toBe(false);
    expect(social.closed).toHaveBeenCalledTimes(2);

    panel.open();
    // The press that opened it reaches the document afterwards, and mustn't shut it again.
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(panel.isOpen).toBe(true);
    await new Promise((resolve) => setTimeout(resolve));
    $('#settings-tab-friends').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(panel.isOpen).toBe(true);
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    expect(panel.isOpen).toBe(false);
    expect(social.closed).toHaveBeenCalledTimes(3);
  });

  it('is a dialog of its own beside the Bookmarks panel', () => {
    const { panel, bookmarks } = setup();
    expect(panel.root.id).toBe('settings');
    expect(panel.root.getAttribute('role')).toBe('dialog');
    expect(panel.root.getAttribute('aria-modal')).toBe('true');
    expect(document.getElementById(panel.root.getAttribute('aria-labelledby')!)?.textContent).toBe('Settings');
    expect(bookmarks.root.querySelector('[role="tablist"]')).toBeNull();
  });

  it('shows who’s signed in, and signs out', () => {
    const { panel, social, bookmarks } = setup();
    panel.open();
    expect(panel.root.querySelector('.account')?.textContent).toContain('Signed in as Ann');
    expect(panel.root.querySelector<HTMLElement>('.account span')?.title).toBe('ann@example.com');
    // Sign out is on the Profile tab.
    expect(panel.root.querySelector('.account .sign-out')).toBeNull();
    expect(panel.root.querySelector('#settings-pane-profile .sign-out')).not.toBeNull();
    click$(panel, '.sign-out');
    expect(social.signOut).toHaveBeenCalledTimes(1);
    // It's no longer in the Bookmarks panel.
    expect(bookmarks.root.querySelector('.sign-out')).toBeNull();
  });

  it('has no account, Profile or Sign out when signed out', () => {
    const { panel, $$ } = setup({ account: noAccounts });
    panel.open('profile');
    expect(panel.currentTab).toBe('landscape');
    expect($$('[role="tab"]').map((tab) => tab.textContent)).toEqual(['Landscape', 'Display', 'Friends', 'Feeds']);
    expect(panel.root.querySelector('.account')).toBeNull();
    expect(panel.root.querySelector('.sign-out')).toBeNull();
    expect(panel.root.querySelector('.profile-pane')).toBeNull();
  });
});

const click$ = (panel: SettingsPanel, selector: string) => panel.root.querySelector<HTMLButtonElement>(selector)!.click();

describe('inviting a friend', () => {
  it('checks the address before sending', async () => {
    const { panel, mock, $, click, type } = setup();
    panel.open('friends');
    await settle();
    click('.send-invite');
    expect($('.invite-error').textContent).toBe('Enter your friend’s email address.');
    type('#invite-email', 'not-an-address');
    click('.send-invite');
    expect($('.invite-error').textContent).toBe('That doesn’t look like an email address.');
    expect(mock.calls.filter((call) => call.method === 'POST')).toEqual([]);
  });

  it('shows it sending, then that they must confirm, and lists it as sent', async () => {
    const { panel, mock, $, enter, type } = setup({
      routes: {
        'POST /api/friends/invite': { status: 201, body: { invite: { id: 4, email: 'bo@example.com', createdAt: '2026-12-01T00:00:00Z' }, resent: false } },
        'GET /api/friends': [friendsReply(), friendsReply({ sent: [{ id: 4, email: 'bo@example.com', createdAt: '2026-12-01T00:00:00Z' }] })],
      },
    });
    panel.open('friends');
    await settle();
    mock.hold('POST /api/friends/invite');
    type('#invite-email', 'bo@example.com');
    // Enter sends the invitation rather than adding a cabin.
    enter('#invite-email');
    await settle(2);
    expect($('.send-invite').textContent).toBe('Sending…');
    expect($<HTMLButtonElement>('.send-invite').disabled).toBe(true);
    mock.release('POST /api/friends/invite');
    await settle();
    expect($('.invite-notice').textContent).toBe('Invitation sent to bo@example.com. You’ll be friends once they confirm it from the email.');
    expect($<HTMLInputElement>('#invite-email').value).toBe('');
    expect($('.send-invite').textContent).toBe('Send invitation');
    expect($('.sent').textContent).toContain('bo@example.com');
    expect(mock.calls.find((call) => call.method === 'POST')?.body).toEqual({ email: 'bo@example.com' });
  });

  it('says why the server refused', async () => {
    const { panel, $, click, type } = setup({ routes: { 'POST /api/friends/invite': { status: 429, body: { error: 'At most 10 invitations a day' } } } });
    panel.open('friends');
    type('#invite-email', 'bo@example.com');
    click('.send-invite');
    await settle();
    expect($('.invite-error').textContent).toBe('You’ve sent as many invitations as you can today. Try again tomorrow.');
    expect($<HTMLInputElement>('#invite-email').value).toBe('bo@example.com');
  });

  it('sends again and cancels from the sent list', async () => {
    const sent = [{ id: 4, email: 'bo@example.com', createdAt: '2026-12-01T00:00:00Z' }];
    const { panel, mock, $, $$, click } = setup({
      routes: {
        'GET /api/friends': friendsReply({ sent }),
        'POST /api/friends/invite': { body: { invite: sent[0], resent: true } },
        'DELETE /api/friends/invites/4': { status: 204 },
      },
    });
    panel.open('friends');
    await settle();
    click('.resend-invite');
    await settle();
    expect($('.friends-notice').textContent).toBe('Sent bo@example.com a new link; the old one no longer works.');
    click('.cancel-invite');
    await settle();
    expect(mock.calls.some((call) => call.method === 'DELETE' && call.url === '/api/friends/invites/4')).toBe(true);
    expect($$('.sent li')).toHaveLength(0);
    expect($('.friends-notice').textContent).toBe('Cancelled the invitation to bo@example.com.');
  });
});

describe('answering invitations and friends', () => {
  const received = [{ id: 8, fromName: 'Bo', fromEmail: 'bo@example.com', createdAt: '' }, { id: 9, fromName: 'Cy', fromEmail: 'cy@example.com', createdAt: '' }];

  it('accepts and declines, telling the app when there’s a new friend', async () => {
    const { panel, social, $, $$, click } = setup({
      routes: {
        'GET /api/friends': [friendsReply({ received }), friendsReply({ friends: [{ id: 2, name: 'Bo', email: 'bo@example.com' }], received: [received[1]] })],
        'POST /api/friends/invites/8/accept': { body: { friend: { id: 2, name: 'Bo', email: 'bo@example.com' } } },
        'DELETE /api/friends/invites/9': { status: 204 },
      },
    });
    panel.open('friends');
    await settle();
    expect($$('.received li')).toHaveLength(2);
    click('.accept-invite');
    await settle();
    expect($('.friends-notice').textContent).toBe('You and Bo are now friends.');
    expect($('.friend-list').textContent).toContain('Bo');
    expect(social.onFriendsChanged).toHaveBeenCalledTimes(1);
    click('.decline-invite');
    await settle();
    expect($('.received-heading').parentElement!.hidden).toBe(true);
    expect($('.friends-notice').textContent).toBe('Declined Cy’s invitation.');
  });

  it('asks before unfriending, and Escape backs out', async () => {
    const { panel, mock, social, $, $$, click } = setup({
      routes: {
        'GET /api/friends': friendsReply({ friends: [{ id: 2, name: 'Bo', email: 'bo@example.com' }] }),
        'DELETE /api/friends/2': { status: 204 },
      },
    });
    panel.open('friends');
    await settle();
    social.onFriendsChanged = vi.fn();
    click('.unfriend');
    expect($('.friend-list .confirming').textContent).toContain('Stop being friends with Bo?');
    expect(document.activeElement).toBe($('.keep-friend'));
    $('.keep-friend').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.isOpen).toBe(true);
    expect($('.friend-list .confirming')).toBeNull();
    expect(mock.calls.some((call) => call.method === 'DELETE')).toBe(false);
    click('.unfriend');
    click('.confirm-unfriend');
    await settle();
    expect(mock.calls.some((call) => call.method === 'DELETE' && call.url === '/api/friends/2')).toBe(true);
    expect($$('.friend-list li.empty')).toHaveLength(1);
    expect($('.friends-notice').textContent).toBe('You and Bo are no longer friends.');
    expect(social.onFriendsChanged).toHaveBeenCalledTimes(1);
  });

  it('asks about friends again each time it opens', async () => {
    const { panel, social, mock } = setup({
      routes: { 'GET /api/friends': [friendsReply({ sent: [{ id: 4, email: 'bo@example.com', createdAt: '' }] }), friendsReply({ friends: [{ id: 2, name: 'Bo', email: 'bo@example.com' }] })] },
    });
    panel.open('feeds');
    await settle();
    panel.close();
    panel.open();
    await settle();
    expect(mock.calls.filter((call) => call.url === '/api/friends').length).toBeGreaterThanOrEqual(2);
    expect(social.onFriendsChanged).toHaveBeenCalledTimes(1);
  });

  it('without an account, says so and offers sign-in where there are accounts', () => {
    const { panel, $ } = setup({ account: { authRequired: true, user: null } as unknown as typeof noAccounts });
    panel.open('friends');
    expect($('.signin-link').getAttribute('href')).toBe('/auth/login');
    expect($('#invite-email')).toBeNull();
    const without = setup({ account: noAccounts });
    without.panel.open('friends');
    expect(without.$('.signin-link')).toBeNull();
    expect(without.$('.signed-out').textContent).toMatch(/doesn’t have set up/);
  });
});

describe('sharing', () => {
  it('switches mode, with the share buttons only for chosen ones', async () => {
    const { panel, bookmarks, pills, mock, social, $ } = setup({ routes: { 'PUT /api/settings': { body: { shareMode: 'all', environment: 'mountains' } } } });
    bookmarks.open();
    expect(pills()).toHaveLength(2);
    bookmarks.close();
    panel.open();
    panel.showTab('friends');
    expect($<HTMLInputElement>('#share-chosen').checked).toBe(true);
    const all = $<HTMLInputElement>('#share-all');
    all.checked = true;
    all.dispatchEvent(new Event('change'));
    await settle();
    expect(mock.calls.find((call) => call.method === 'PUT')?.body).toEqual({ shareMode: 'all' });
    expect(social.onShareChanged).toHaveBeenCalled();
    expect($('.share-hint').textContent).toMatch(/every bookmark/);
    // The Bookmarks panel was told, and its pills went.
    expect(pills()).toHaveLength(0);
  });

  it('goes back and says so if the mode can’t be saved', async () => {
    const { panel, $ } = setup({ routes: { 'PUT /api/settings': { status: 500, body: { error: 'Server error' } } } });
    panel.open('friends');
    const all = $<HTMLInputElement>('#share-all');
    all.checked = true;
    all.dispatchEvent(new Event('change'));
    await settle();
    expect($<HTMLInputElement>('#share-chosen').checked).toBe(true);
    expect($('.share-error').textContent).toMatch(/couldn’t be saved/);
  });

  it('marks a bookmark shared through the store, which keeps it', async () => {
    const { panel, bookmarks, pills, store, storage, $ } = setup();
    panel.open('friends');
    expect($('.share-hint').textContent).toMatch(/0 of 2/);
    panel.close();
    bookmarks.open();
    const toggle = pills()[0];
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe('Share A with friends');
    toggle.click();
    expect(store.list[0].shared).toBe(true);
    expect(new BookmarkStore(storage).list[0]).toEqual({ url: 'https://a.test/', title: 'A', shared: true });
    const pressed = pills()[0];
    expect(pressed.getAttribute('aria-pressed')).toBe('true');
    expect(pressed.textContent).toBe('Shared');
    expect(document.activeElement).toBe(pressed);
    expect($('.share-hint').textContent).toMatch(/1 of 2/);
    pressed.click();
    expect(new BookmarkStore(storage).list[0].shared).toBeUndefined();
  });

  it('has no share buttons without an account', () => {
    const { bookmarks, pills } = setup({ account: noAccounts });
    bookmarks.open();
    expect(pills()).toHaveLength(0);
  });
});

describe('feeds', () => {
  const feed = { title: 'News', siteUrl: 'https://news.test/', items: [] };

  it('adds and removes them in this browser without an account', async () => {
    const { panel, social, storage, $, $$, type, enter, click } = setup({ account: noAccounts, routes: { 'GET /api/feed?url=https%3A%2F%2Fnews.test%2Ffeed': { body: feed } } });
    panel.open('feeds');
    expect($('.feed-list .empty')).not.toBeNull();
    type('#feed-url', 'news.test/feed');
    enter('#feed-url');
    await settle();
    expect($('.feed-notice').textContent).toBe('Added News.');
    expect($$('.feed-list li strong').map((title) => title.textContent)).toEqual(['News']);
    expect(storage.data.get('vr-browser.feeds')).toContain('https://news.test/feed');
    expect(social.onFeedsChanged).toHaveBeenCalledTimes(1);
    click('.remove-feed');
    await settle();
    expect($('.feed-list .empty')).not.toBeNull();
    expect(social.onFeedsChanged).toHaveBeenCalledTimes(2);
  });

  it('shows the server’s reason for refusing one, with an account', async () => {
    const { panel, $, type, click } = setup({
      routes: {
        'POST /api/feeds': [{ status: 422, body: { error: 'That address isn\'t an RSS or Atom feed' } }, { status: 409, body: { error: 'At most 20 feeds' } }],
      },
    });
    panel.open('feeds');
    click('.add-feed');
    expect($('.feed-error').textContent).toBe('Enter the address of an RSS or Atom feed.');
    type('#feed-url', 'blog.test');
    click('.add-feed');
    await settle();
    expect($('.feed-error').textContent).toBe('That address isn\'t an RSS or Atom feed.');
    click('.add-feed');
    await settle();
    expect($('.feed-error').textContent).toBe('You can have at most 20 feeds. Remove one to add another.');
  });

  it('adds one to the account, showing its title', async () => {
    const { panel, mock, $, type, click } = setup({
      routes: {
        'POST /api/feeds': { status: 201, body: { feed: { id: 3, url: 'https://news.test/feed', title: 'News' } } },
        'GET /api/feeds': { body: { feeds: [{ id: 3, url: 'https://news.test/feed', title: 'News' }] } },
        'DELETE /api/feeds/3': { status: 204 },
      },
    });
    panel.open('feeds');
    type('#feed-url', 'https://news.test/feed');
    click('.add-feed');
    await settle();
    expect($('.feed-notice').textContent).toBe('Added News.');
    expect(mock.calls.find((call) => call.method === 'POST')?.body).toEqual({ url: 'https://news.test/feed' });
    click('.remove-feed');
    await settle();
    expect(mock.calls.some((call) => call.method === 'DELETE' && call.url === '/api/feeds/3')).toBe(true);
  });
});

describe('the landscape', () => {
  const choose = ($: <T extends HTMLElement>(s: string) => T, name: string) => {
    const radio = $<HTMLInputElement>(`#environment-${name}`);
    radio.checked = true;
    radio.dispatchEvent(new Event('change'));
  };

  it('lists the environments given, the current one chosen', () => {
    const { panel, $, $$ } = setup();
    panel.open('landscape');
    expect($$('.environments label').map((label) => label.textContent)).toEqual(['Mountain valley', 'Island', 'City park']);
    expect($<HTMLInputElement>('#environment-mountains').checked).toBe(true);
  });

  it('changes straight away and keeps it in this browser without an account', async () => {
    const { panel, social, storage, mock, $ } = setup({ account: noAccounts });
    panel.open('landscape');
    choose($, 'island');
    expect(social.onEnvironment).toHaveBeenCalledWith('island');
    await settle();
    expect(storage.data.get(LOCAL_ENVIRONMENT_KEY)).toBe('island');
    expect(mock.calls.some((call) => call.url === '/api/settings')).toBe(false);
  });

  it('keeps it with the account when signed in, saying if that failed', async () => {
    const { panel, social, storage, mock, $ } = setup({ routes: { 'PUT /api/settings': [{ body: { environment: 'city', shareMode: 'chosen' } }, 'network-error'] } });
    panel.open('landscape');
    choose($, 'city');
    expect(social.onEnvironment).toHaveBeenCalledWith('city');
    await settle();
    expect(mock.calls.find((call) => call.method === 'PUT')?.body).toEqual({ environment: 'city' });
    expect(storage.data.has(LOCAL_ENVIRONMENT_KEY)).toBe(false);
    expect($('.environment-error').textContent).toBe('');
    choose($, 'island');
    await settle();
    expect($('.environment-error').textContent).toMatch(/couldn’t be saved: Couldn’t reach the server/);
  });
});

describe('the trees slider', () => {
  const withTrees = (options: Setup & { current?: number } = {}) => {
    const made = setup(options);
    // Built again with the tree options, as the app passes them.
    made.panel.root.remove();
    const onTreeDensity = vi.fn();
    const panel = new SettingsPanel(document.body, { ...made.social, onTreeDensity, currentTreeDensity: () => options.current ?? 2 });
    const range = panel.root.querySelector<HTMLInputElement>('#tree-density')!;
    const slide = (level: number) => {
      range.value = String(level);
      range.dispatchEvent(new Event('input', { bubbles: true }));
    };
    return { ...made, panel, range, slide, onTreeDensity };
  };

  it('isn\'t there unless the app can use it', () => {
    const { panel } = setup();
    expect(panel.root.querySelector('#tree-density')).toBeNull();
  });

  it('is a labelled range from none to dense, saying its level in words', () => {
    const { panel, range } = withTrees({ current: 3 });
    panel.open();
    expect(range.type).toBe('range');
    expect([range.min, range.max, range.step]).toEqual(['0', '4', '1']);
    expect(panel.root.querySelector<HTMLLabelElement>('label[for="tree-density"]')?.textContent).toBe('Trees');
    expect(range.value).toBe('3');
    expect(range.getAttribute('aria-valuetext')).toBe('Many');
    expect(panel.root.querySelector('.tree-density-value')?.textContent).toBe('Many');
  });

  it('applies and saves to the account once a drag settles, not at every step', async () => {
    vi.useFakeTimers();
    try {
      const { range, slide, onTreeDensity, mock, state } = withTrees({ routes: { 'PUT /api/settings': { body: { environment: 'mountains', shareMode: 'chosen', treeDensity: 0 } } } });
      slide(1);
      slide(0);
      expect(range.getAttribute('aria-valuetext')).toBe('None');
      expect(onTreeDensity).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(onTreeDensity.mock.calls).toEqual([[0]]);
      const puts = mock.calls.filter((call) => call.method === 'PUT');
      expect(puts.map((call) => call.body)).toEqual([{ treeDensity: 0 }]);
      expect(state.settings.treeDensity).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('saves at once when let go of, and says so if it couldn\'t be', async () => {
    const { range, slide, onTreeDensity, state, panel } = withTrees({ routes: { 'PUT /api/settings': { status: 500 } } });
    slide(4);
    range.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(onTreeDensity.mock.calls).toEqual([[4]]);
    expect(panel.root.querySelector('.environment-error')?.textContent).toMatch(/trees changed, but couldn’t be saved/);
    expect(state.settings.treeDensity).toBeUndefined();
  });

  it('keeps it in this browser when signed out', async () => {
    const { range, slide, storage, mock } = withTrees({ account: noAccounts });
    slide(1);
    range.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(storage.getItem('vr-browser.trees')).toBe('1');
    expect(mock.calls.filter((call) => call.method === 'PUT')).toHaveLength(0);
  });
});

describe('the Profile tab', () => {
  const profile = (options: Setup & { accountDeleted?: () => void; picture?: string } = {}) => {
    const made = setup(options);
    made.panel.root.remove();
    const accountDeleted = options.accountDeleted ?? vi.fn();
    const account = { name: 'Ann', email: 'ann@example.com', ...(options.picture ? { picture: options.picture } : {}) };
    const panel = new SettingsPanel(document.body, { ...made.social, account, accountDeleted });
    panel.open('profile');
    const $ = <T extends HTMLElement = HTMLElement>(selector: string) => panel.root.querySelector<T>(selector)!;
    return { ...made, panel, $, accountDeleted, account };
  };

  it('shows the picture, the email as it can\'t be changed, and the name to change', () => {
    const { $ } = profile({ picture: 'https://p.test/ann.png' });
    expect($('#settings-pane-profile').hidden).toBe(false);
    expect($<HTMLImageElement>('.profile-picture').src).toBe('https://p.test/ann.png');
    expect($('.profile-email').textContent).toContain('ann@example.com');
    expect($('.email-note').textContent).toMatch(/can’t be changed here/);
    expect($<HTMLInputElement>('.profile-name').value).toBe('Ann');
    // Nothing to save yet.
    expect($<HTMLButtonElement>('.save-name').disabled).toBe(true);
  });

  it('saves a new name, and shows it as who\'s signed in', async () => {
    const { $, mock } = profile({ routes: { 'PUT /api/profile': { body: { user: { name: 'Ann B.', email: 'ann@example.com', picture: null } } } } });
    const input = $<HTMLInputElement>('.profile-name');
    input.value = '  Ann B. ';
    input.dispatchEvent(new Event('input'));
    $<HTMLButtonElement>('.save-name').click();
    await settle();
    expect(mock.calls.at(-1)).toMatchObject({ method: 'PUT', url: '/api/profile', body: { name: 'Ann B.' } });
    expect($('.name-notice').textContent).toMatch(/Saved/);
    expect($('.account span').textContent).toBe('Signed in as Ann B.');
    expect($<HTMLButtonElement>('.save-name').disabled).toBe(true);
  });

  it.each([[''], ['x'.repeat(61)], ['a\u0007b']])('refuses the name %j without asking the server', async (name) => {
    const { $, mock } = profile();
    $<HTMLInputElement>('.profile-name').value = name;
    $<HTMLInputElement>('.profile-name').dispatchEvent(new Event('input'));
    $<HTMLButtonElement>('.save-name').click();
    await settle();
    expect($('.name-error').textContent).not.toBe('');
    expect(mock.calls.filter((call) => call.url === '/api/profile')).toHaveLength(0);
  });

  it('shows the server\'s reason when it refuses', async () => {
    const { $ } = profile({ routes: { 'PUT /api/profile': { status: 400, body: { error: 'Your name should be 1 to 60 characters, on one line' } } } });
    $<HTMLInputElement>('.profile-name').value = 'Fine';
    $<HTMLInputElement>('.profile-name').dispatchEvent(new Event('input'));
    $<HTMLButtonElement>('.save-name').click();
    await settle();
    expect($('.name-error').textContent).toBe('Your name should be 1 to 60 characters, on one line.');
    expect($('.account span').textContent).toBe('Signed in as Ann');
  });

  it('deletes the account only once the email address is typed, then hands over', async () => {
    const { $, mock, accountDeleted } = profile({ routes: { 'DELETE /api/account': { status: 204 } } });
    expect($('.danger-zone').textContent).toMatch(/bookmarks.*friends.*feeds.*settings.*where you left off/s);
    expect($('.danger-zone').textContent).toMatch(/fresh, empty account/);
    const confirm = $<HTMLInputElement>('.delete-confirm');
    const button = $<HTMLButtonElement>('.delete-account');
    expect(button.disabled).toBe(true);
    confirm.value = 'ann@example';
    confirm.dispatchEvent(new Event('input'));
    expect(button.disabled).toBe(true);
    button.click();
    await settle();
    expect(mock.calls.filter((call) => call.url === '/api/account')).toHaveLength(0);
    confirm.value = 'ANN@example.com';
    confirm.dispatchEvent(new Event('input'));
    expect(button.disabled).toBe(false);
    button.click();
    await settle();
    expect(mock.calls.at(-1)).toMatchObject({ method: 'DELETE', url: '/api/account', body: { confirm: 'ANN@example.com' } });
    expect(accountDeleted).toHaveBeenCalledTimes(1);
  });

  it('says so when the account couldn\'t be deleted, and lets you try again', async () => {
    const { $, accountDeleted } = profile({ routes: { 'DELETE /api/account': { status: 500 } } });
    const confirm = $<HTMLInputElement>('.delete-confirm');
    confirm.value = 'DELETE';
    confirm.dispatchEvent(new Event('input'));
    $<HTMLButtonElement>('.delete-account').click();
    await settle();
    expect($('.delete-error').textContent).toMatch(/wasn’t deleted/);
    expect(accountDeleted).not.toHaveBeenCalled();
    expect($<HTMLButtonElement>('.delete-account').disabled).toBe(false);
  });
});
