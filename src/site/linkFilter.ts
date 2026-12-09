/** Decides which links lead to pages worth a door, rather than accounts, forms or files. */

const ADMIN_LABEL = new RegExp(
  '^(' +
    [
      'log ?(in|on|out)( (to|with|here|now)\\b.*)?',
      'sign ?(in|on|up|out)( (to|with|here|now|for)\\b.*)?',
      'register( now| here| for .*)?',
      'create (an |your |new )?account',
      '(my |your )?account( settings)?',
      '(my |your |edit )?profile',
      'join( now| us| free)?',
      '(my |your )?(settings|preferences|dashboard)',
      '(change|reset|forgot|forgotten)( your| my)? password\\??',
      'password',
      'admin(istration)?',
      'subscribe( now)?',
      'unsubscribe',
      'submit',
      '(advanced )?search',
      '(view )?(your |my )?(wish ?list|favou?rites|saved items|orders|order history)',
      'donate( now)?',
      '(shopping )?(cart|basket)',
      'checkout',
    ].join('|') +
    ')$',
  'i',
);

const ADMIN_PATH = new RegExp(
  '(^|/)(' +
    [
      'log[-_]?(in|on|out)',
      'sign[-_]?(in|on|up|out)',
      'register',
      'registration',
      'auth',
      'oauth2?',
      'sso',
      'account',
      'accounts',
      'my[-_]?account',
      'profile',
      'settings',
      'preferences',
      'dashboard',
      'password',
      'change[-_]?password',
      'reset[-_]?password',
      'forgot[-_]?password',
      'admin',
      'wp-admin',
      'wp-login\\.php',
      'subscribe',
      'unsubscribe',
      'submit',
      'search',
      'wish-?list',
      'favou?rites',
      'orders',
      'cart',
      'basket',
      'checkout',
      'donate',
    ].join('|') +
    ')(\\.\\w+)?(/|$)',
  'i',
);

/** Wiki-style special pages and actions. */
const ADMIN_TARGET = /Special:|[?&]action=(edit|login|logout|register|submit)\b/i;
const ADMIN_HOST = /^(login|logon|signin|signup|auth|sso|accounts?|donate|checkout)\./i;
const FILE_PATH = /\.(pdf|zip|gz|tgz|rar|7z|exe|dmg|msi|pkg|deb|rpm|apk|iso|docx?|xlsx?|pptx?|csv|mp3|mp4|mov|avi|rss|atom)$/i;
/** Feeds are for feed readers, not pages to walk into: atom.xml, rss.xml, /feed/ and the like. */
const FEED_PATH = /(^|\/)(atom|rss|feed|index)\.xml$|\/(feed|rss|atom)\/?$/i;

/** True for a link to an account, form or file, rather than a page of content. */
export function isNonContentLink(href: string, label = ''): boolean {
  if (ADMIN_LABEL.test(label.replace(/\s+/g, ' ').trim())) return true;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return true;
  }
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the raw path.
  }
  return ADMIN_PATH.test(path) || ADMIN_TARGET.test(path + url.search) || ADMIN_HOST.test(url.hostname) || FILE_PATH.test(path) || FEED_PATH.test(path);
}
