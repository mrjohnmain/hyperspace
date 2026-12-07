import { App } from './app/app';
import { fetchBookmarks } from './app/bookmarks';
import { BookmarkStore, browserStorage } from './app/bookmarkStore';
import { PageInfoCache } from './site/pageInfoCache';

async function main(): Promise<void> {
  const bookmarks = await fetchBookmarks();
  const app = new App(document.body, new BookmarkStore(browserStorage(), bookmarks), new PageInfoCache(browserStorage()));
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
