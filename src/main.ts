import { AccountSaver, fetchAccount, fetchAccountBookmarks } from './app/account';
import { AccountStorage, settleAccountStorage } from './app/accountState';
import { App } from './app/app';
import { fetchBookmarks } from './app/bookmarks';
import { BookmarkStore, browserStorage, mergeBookmarks } from './app/bookmarkStore';
import { installHistoryGuard } from './app/historyGuard';
import { isVillageLayout, saveLayoutChoice } from './app/layoutChoice';
import { SocialState, takeFriendNotice } from './app/social';
import { isEnvironmentName } from './scene/environments/catalog';
import { saveEnvironmentChoice } from './scene/environments/choice';
import { showSignIn, signInProblem } from './app/signInScreen';
import { config, loadConfig } from './config';
import { PageInfoCache } from './site/pageInfoCache';

async function main(): Promise<void> {
  // Everything after this reads the settings, so they come first.
  await loadConfig();
  const account = await fetchAccount();
  const problem = signInProblem(location, history);
  // Back from the link in a friend's invitation: what came of it, said once the app is up.
  const friendNotice = takeFriendNotice(location, history);
  if (account.authRequired && !account.user) {
    showSignIn(document.body, problem);
    return;
  }
  const fileBookmarks = await fetchBookmarks();
  let store: BookmarkStore;
  let saver: AccountSaver | null = null;
  if (account.user) {
    saver = new AccountSaver(undefined, (message) => app?.flash(message));
    const saved = await fetchAccountBookmarks();
    // A new account starts with the settings' list, then whatever this browser had added or
    // changed itself, so that nothing it had is lost. (With no edits of its own, that's nothing.)
    const initial = saved ?? mergeBookmarks(config().bookmarks.newAccount, new BookmarkStore(browserStorage(), []).list);
    const keeper = saver;
    store = new BookmarkStore(browserStorage(), fileBookmarks, { initial, save: (list) => keeper.save(list) });
    if (!saved) saver.save(initial);
    window.addEventListener('pagehide', () => keeper.flush());
  } else {
    store = new BookmarkStore(browserStorage(), fileBookmarks);
  }
  const social = new SocialState({ account, storage: browserStorage() });
  const [problems, kept] = await Promise.all([social.load(), account.user ? loadAccountStorage(() => app) : null]);
  if (problems.length) console.warn('Feeds and friends could not all be loaded:', problems);
  let stateNotice: string | null = null;
  if (kept instanceof AccountStorage) {
    // The account's landscape and layout are where you start; a first sign-in brings up this browser's own.
    const { layout, treeDensity } = settleAccountStorage(kept, social.settings);
    if (layout) void social.setLayout(layout).catch((err) => console.warn('Couldn’t bring your layout to your account:', err));
    if (treeDensity !== null) void social.setTreeDensity(treeDensity).catch((err) => console.warn('Couldn’t bring your trees to your account:', err));
  } else if (kept) {
    console.warn('Where you left off couldn’t be loaded from your account; this browser keeps it for now:', kept);
    stateNotice = 'Where you left off couldn’t be loaded from your account, so this browser’s is used for now.';
    // The account's landscape and layout still win.
    const { environment, layout } = social.settings;
    if (environment && isEnvironmentName(environment)) saveEnvironmentChoice(browserStorage(), environment);
    if (isVillageLayout(layout)) saveLayoutChoice(browserStorage(), layout);
  }
  const storage = kept instanceof AccountStorage ? kept : browserStorage();
  // The cache of titles and logos isn't yours, so it stays with the browser.
  const app: App = new App(document.body, store, new PageInfoCache(browserStorage()), account, social, storage);
  // After the app's own, which saves where you are as the page goes.
  if (kept instanceof AccountStorage) kept.flushOnLeave(window);
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as { __vrb: unknown }).__vrb = app.debugApi();
  }
  app.start();
  if (friendNotice) app.flash(friendNotice);
  if (stateNotice) app.flash(stateNotice);
  // The browser's Back and Forward would leave the app; Back steps back within it instead.
  installHistoryGuard(window, () => app.browserBack());
}

/** The account's own storage, or what went wrong loading it. */
async function loadAccountStorage(app: () => App | undefined): Promise<AccountStorage | Error> {
  try {
    return await AccountStorage.load({ fallback: browserStorage(), onProblem: (message) => app()?.flash(message) });
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
}

main().catch((err) => {
  console.error(err);
  const message = document.createElement('p');
  message.style.cssText = 'padding:24px;font-size:18px';
  message.textContent = `Could not start: ${err instanceof Error ? err.message : String(err)}`;
  document.body.appendChild(message);
});
