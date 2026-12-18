/** Decides which links lead to pages worth a door, rather than accounts, checkout or files. Baskets are content now: being able to see one is part of browsing a shop. */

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
      // Adding from a link changes a basket on a GET, so it is an action, not a place to walk into.
      '(add|put).*(cart|basket|bag)', 'buy( now| it now)?',
      'checkout',
    ].join('|') +
    ')$',
  'i',
);

const ADMIN_PATH_SEGMENTS = [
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
      'checkout',
      'donate',
] as const;

const adminPath = (segments: readonly string[]): RegExp =>
  new RegExp('(^|/)(' + segments.join('|') + ')(\\.\\w+)?(/|$)', 'i');

const ADMIN_PATH = adminPath(ADMIN_PATH_SEGMENTS);
/** Every non-search path that makes a link an action or private/account area, never merely because of a menu heading. */
const NON_SEARCH_ADMIN_PATH = adminPath(ADMIN_PATH_SEGMENTS.filter((segment) => segment !== 'search'));

/** Wiki-style special pages and actions. */
const ADMIN_TARGET = /Special:|[?&]action=(edit|login|logout|register|submit)\b/i;
const ADMIN_HOST = /^(login|logon|signin|signup|auth|sso|accounts?|donate|checkout)\./i;
const FILE_PATH = /\.(pdf|zip|gz|tgz|rar|7z|exe|dmg|msi|pkg|deb|rpm|apk|iso|docx?|xlsx?|pptx?|csv|mp3|mp4|mov|avi|rss|atom)$/i;
/** Feeds are for feed readers, not pages to walk into: atom.xml, rss.xml, /feed/ and the like. */
const FEED_PATH = /(^|\/)(atom|rss|feed|index)\.xml$|\/(feed|rss|atom)\/?$/i;

/** Structural context for a link, when the page itself gives one. */
export interface LinkDecisionContext {
  /** A visible menu/category heading, not a guess from the URL. */
  group?: string;
  /** True when the link is inside a navigation landmark. */
  menu?: boolean;
}

/**
 * A category in a menu may legitimately lead to a search/filter URL. That is the destination, not a
 * shortcut to the site's search box, so it can be a page worth entering. Direct actions remain actions.
 */
function isGroupedCategoryDestination(url: URL, label: string, context: LinkDecisionContext): boolean {
  if (!context.menu || !context.group?.trim()) return false;
  const text = label.replace(/\s+/g, ' ').trim();
  // A menu heading does not make an account, payment, basket mutation or file download content.
  if (ADMIN_LABEL.test(text)) return false;
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the raw path.
  }
  return /(^|\/)search(\.\w+)?(\/|$)/i.test(path) || /[?&](?:q|query|keywords?|s)=/i.test(url.search);
}

/** True for a link to an account, form or file, rather than a page of content. */
export function isNonContentLink(href: string, label = '', context: LinkDecisionContext = {}): boolean {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return true; // an unparseable destination cannot be certified as content, whatever its label
  }
  // Computed before the label override below so isGroupedCategoryDestination’s own action-label
  // guard is meaningful defence in depth, rather than dead code behind an earlier return.
  const groupedCategoryDestination = isGroupedCategoryDestination(url, label, context);
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the raw path.
  }
  // A grouped category may lead to a search/filter page despite "search" normally being a tool.
  // That exception is not a blanket waiver: accounts, checkout, other actions, downloads and feeds
  // remain non-content even when reached through a search-shaped URL.
  const hardNonContent =
    NON_SEARCH_ADMIN_PATH.test(path) ||
    ADMIN_TARGET.test(path + url.search) ||
    ADMIN_HOST.test(url.hostname) ||
    FILE_PATH.test(path) ||
    FEED_PATH.test(path);
  // Action labels remain actions, even inside a grouped menu with a search-shaped destination.
  if (ADMIN_LABEL.test(label.replace(/\s+/g, ' ').trim())) return true;
  if (groupedCategoryDestination && !hardNonContent) return false;
  return ADMIN_PATH.test(path) || hardNonContent;
}
