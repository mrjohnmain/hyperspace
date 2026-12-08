import { AccountSaver, fetchAccount, fetchAccountBookmarks } from './app/account';
import { App } from './app/app';
import { fetchBookmarks } from './app/bookmarks';
import { BookmarkStore, browserStorage, mergeBookmarks } from './app/bookmarkStore';
import { showSignIn, signInProblem } from './app/signInScreen';
import { config, loadConfig } from './config';
import { PageInfoCache } from './site/pageInfoCache';

async function main(): Promise<void> {
  // Everything after this reads the settings, so they come first.
  await loadConfig();
  const account = await fetchAccount();
  const problem = signInProblem(location, history);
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
  const app: App = new App(document.body, store, new PageInfoCache(browserStorage()), account);
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as { __vrb: unknown }).__vrb = app.debugApi();
  }
  app.start();
}

main().catch((err) => {
  console.error(err);
  const message = document.createElement('p');
  message.style.cssText = 'padding:24px;font-size:18px';
  message.textContent = `Could not start: ${err instanceof Error ? err.message : String(err)}`;
  document.body.appendChild(message);
});
