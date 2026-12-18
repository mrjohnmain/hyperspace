import { describe, expect, it } from 'vitest';
import { isNonContentLink, type LinkDecisionContext } from '../../src/site/linkFilter';

const page = 'https://site.test/news';

describe('isNonContentLink', () => {
  it.each([
    'Log in', 'login', 'Log out', 'LOGOUT', 'Sign in', 'sign up', 'Signup', 'Sign in to your account', 'Register', 'Register now',
    'Create account', 'Create an account', 'My account', 'Account', 'Profile', 'Edit profile', 'Settings', 'My preferences', 'Dashboard',
    'Change password', 'Reset your password', 'Forgot password?', 'Admin', 'Subscribe', 'Unsubscribe', 'Submit', 'Search', 'Advanced Search', 'View your wishlist', 'Wish list', 'My orders', 'Saved items', 'Favourites', 'Donate', 'Add to basket', 'Add to cart', 'Buy now', 'Checkout', 'Join', 'Join us',
  ])('rules out a link labelled "%s"', (label) => {
    expect(isNonContentLink(page, label)).toBe(true);
  });

  it.each(['News', 'About', 'About us', 'Blog', 'Register office opening times', 'Account of the battle', 'Search and rescue teams', 'Profiles of our staff', 'Joining instructions', 'Submitting a planning application', 'Login problems explained', 'Orders of magnitude', 'Favourite walks', 'Cart', 'Shopping basket', 'Basket (2)', 'Shopping cart, 1 items.', 'View your basket', 'Your cart'])(
    'keeps a link labelled "%s"',
    (label) => {
      expect(isNonContentLink(page, label)).toBe(false);
    },
  );

  it('copes with messy whitespace in labels', () => {
    expect(isNonContentLink(page, '  Log\n   in ')).toBe(true);
  });

  it.each([
    'https://site.test/login', 'https://site.test/users/sign_in', 'https://site.test/sign-up', 'https://site.test/accounts/register/', 'https://site.test/account',
    'https://site.test/user/change-password', 'https://site.test/forgot_password', 'https://site.test/wp-login.php', 'https://site.test/wp-admin/', 'https://site.test/admin/users',
    'https://site.test/auth/callback', 'https://site.test/oauth2/start', 'https://site.test/wishlist', 'https://site.test/my/orders', 'https://site.test/checkout/step1', 'https://site.test/search?q=x', 'https://site.test/login.html',
  ])('rules out the address %s', (href) => {
    expect(isNonContentLink(href)).toBe(true);
  });

  it.each(['https://site.test/', 'https://site.test/news/login-problems-explained', 'https://site.test/accounting', 'https://site.test/admissions', 'https://site.test/guides/search-engines', 'https://site.test/cartoons', 'https://site.test/register-of-members', 'https://site.test/cart', 'https://site.test/basket', 'https://site.test/shopping_cart', 'https://site.test/my/cart'])(
    'keeps the address %s',
    (href) => {
      expect(isNonContentLink(href)).toBe(false);
    },
  );

  it.each(['https://en.wikipedia.org/wiki/Special:UserLogin', 'https://en.wikipedia.org/w/index.php?title=Special:CreateAccount', 'https://en.wikipedia.org/w/index.php?title=X&action=edit'])('rules out wiki machinery: %s', (href) => {
    expect(isNonContentLink(href)).toBe(true);
  });

  it('keeps ordinary wiki pages', () => {
    expect(isNonContentLink('https://en.wikipedia.org/wiki/Virtual_reality')).toBe(false);
    expect(isNonContentLink('https://en.wikipedia.org/wiki/Login')).toBe(true); // A rare price of matching paths.
  });

  it.each(['https://login.site.test/', 'https://accounts.site.test/x', 'https://donate.wikimedia.org/', 'https://auth.site.test/'])('rules out the host of %s', (href) => {
    expect(isNonContentLink(href)).toBe(true);
  });

  it('keeps hosts that merely contain those words', () => {
    expect(isNonContentLink('https://blog.login.example.test/')).toBe(false);
    expect(isNonContentLink('https://loginsights.test/')).toBe(false);
  });

  it.each(['report.pdf', 'archive.ZIP', 'setup.exe', 'data.csv', 'deck.pptx', 'song.mp3', 'feed.rss'])('rules out the file %s', (file) => {
    expect(isNonContentLink(`https://site.test/files/${file}`)).toBe(true);
  });

  it('keeps web pages, however they end', () => {
    expect(isNonContentLink('https://site.test/page.html')).toBe(false);
    expect(isNonContentLink('https://site.test/pdf-guide')).toBe(false);
  });

  it('rules out what it cannot parse, and handles bad escapes', () => {
    expect(isNonContentLink('not a url')).toBe(true);
    expect(isNonContentLink('https://site.test/%E0%A4%A')).toBe(false);
  });
});

describe('feeds', () => {
  it('are for feed readers, not doors', async () => {
    const { isNonContentLink } = await import('../../src/site/linkFilter');
    for (const href of ['https://xkcd.com/atom.xml', 'https://blog.test/feed/', 'https://news.test/rss.xml', 'https://site.test/rss']) expect(isNonContentLink(href, 'Feed'), href).toBe(true);
    for (const href of ['https://site.test/feedback', 'https://site.test/sitemap.html', 'https://site.test/news/feeding-birds']) expect(isNonContentLink(href, 'Read'), href).toBe(false);
  });
});

describe('grouped menu category destinations', () => {
  const grouped = { menu: true, group: 'Tools' };

  it.each([
    ['search path', 'https://site.test/search?q=widgets'],
    ['search path without a query', 'https://site.test/search/'],
    ['case-insensitive search path', 'https://site.test/Search/Results'],
    ['encoded search segment', 'https://site.test/%73earch?q=widgets'],
    ['encoded slash in a search path', 'https://site.test/search%2Fresults?q=widgets'],
    ['filter query', 'https://site.test/products?query=widgets'],
    ['keyword query', 'https://site.test/products?keyword=widgets'],
    ['keywords query', 'https://site.test/products?keywords=widgets'],
    ['s query', 'https://site.test/products?s=widgets'],
    ['uppercase query name and empty value', 'https://site.test/search?S='],
    ['later query parameter', 'https://site.test/search?filter=price&Q=widgets'],
  ])('treats a grouped category %s as content', (_name, href) => {
    expect(isNonContentLink(href, 'Cordless drills', grouped)).toBe(false);
  });

  it.each(['Search and rescue teams', 'Account of the battle', 'Register office opening times', 'Login problems explained', 'Joining instructions', 'Orders of magnitude', 'Favourite walks', 'Submitting a planning application', 'Cart', 'Shopping basket', '  Search\n   filters '])(
    'keeps the content label "%s" as a category destination',
    (label) => {
      expect(isNonContentLink('https://site.test/search?q=widgets', label, grouped)).toBe(false);
    },
  );

  it.each(['Search', '  Log\n   in ', 'Sign in to your account', 'Register now', 'My account', 'Checkout', 'Add to basket', 'Put it in your cart', 'Buy now', 'View your orders', 'Donate now'])(
    'still rejects the action label "%s" even inside a grouped menu',
    (label) => {
      expect(isNonContentLink('https://site.test/search?q=widgets', label, grouped)).toBe(true);
    },
  );

  const nonGroupContexts: [LinkDecisionContext, string][] = [
    [{ menu: false, group: 'Tools' }, 'menu is not true'],
    [{ menu: true, group: '' }, 'group is empty'],
    [{ menu: true, group: '   \n\t ' }, 'group is whitespace'],
    [{ menu: true }, 'group is absent'],
    [{}, 'context is empty'],
  ];
  it.each(nonGroupContexts)('does not exempt a search URL when %s (%s)', (context) => {
    expect(isNonContentLink('https://site.test/search?q=widgets', 'Cordless drills', context)).toBe(true);
  });

  it.each([
    ['checkout path', 'https://site.test/checkout?q=widgets'],
    ['checkout beneath search', 'https://site.test/search/checkout?q=widgets'],
    ['account path', 'https://site.test/account?q=widgets'],
    ['account beneath search', 'https://site.test/search/account?q=widgets'],
    ['my account path', 'https://site.test/my-account/search?q=widgets'],
    ['authentication path', 'https://site.test/auth/callback?q=widgets'],
    ['registration path', 'https://site.test/register?q=widgets'],
    ['password path', 'https://site.test/reset-password?q=widgets'],
    ['admin path', 'https://site.test/wp-admin/?q=widgets'],
    ['orders path', 'https://site.test/orders?q=widgets'],
    ['wishlist path', 'https://site.test/wishlist?q=widgets'],
    ['donation path', 'https://site.test/donate?q=widgets'],
    ['encoded account beneath search', 'https://site.test/search/%61ccount?q=widgets'],
    ['checkout host', 'https://checkout.site.test/search?q=widgets'],
    ['login host', 'https://login.site.test/search?q=widgets'],
    ['file download', 'https://site.test/files/manual.pdf?q=widgets'],
    ['archive download', 'https://site.test/files/manual.zip?q=widgets'],
    ['feed', 'https://site.test/feed/?q=widgets'],
    ['wiki action', 'https://en.wikipedia.org/wiki/Special:Search?action=edit&q=widgets'],
    ['wiki special page', 'https://en.wikipedia.org/wiki/Special:UserLogin?q=widgets'],
  ])('does not let a grouped search/filter URL turn %s into content', (_name, href) => {
    expect(isNonContentLink(href, 'Cordless drills', grouped)).toBe(true);
  });

  it('keeps a grouped basket destination as content when it is not an add action', () => {
    expect(isNonContentLink('https://site.test/basket?q=widgets', 'Shopping basket', grouped)).toBe(false);
  });

  it('keeps ordinary grouped content with query parameters as content', () => {
    expect(isNonContentLink('https://site.test/products/drills?colour=blue', 'Cordless drills', grouped)).toBe(false);
    expect(isNonContentLink('https://site.test/products/drills?q=widgets', 'Cordless drills', grouped)).toBe(false);
  });

  it('handles malformed percent-escapes in grouped and ungrouped paths without throwing', () => {
    for (const context of [grouped, {} as LinkDecisionContext]) {
      expect(() => isNonContentLink('https://site.test/%E0%A4%A?q=widgets', 'Cordless drills', context)).not.toThrow();
    }
    // A malformed escape cannot be decoded into a search segment, so it remains an ordinary path;
    // a grouped filter query may still make it a legitimate category destination.
    expect(isNonContentLink('https://site.test/%E0%A4%A?q=widgets', 'Cordless drills', grouped)).toBe(false);
    expect(isNonContentLink('https://site.test/%E0%A4%A?q=widgets', 'Cordless drills', {})).toBe(false);
    // The same malformed path beneath an account remains account content, never relabeled by the menu.
    expect(isNonContentLink('https://site.test/account/%E0%A4%A?q=widgets', 'Cordless drills', grouped)).toBe(true);
  });

  it('accepts grouped destinations whose label has collapsible whitespace around an action phrase', () => {
    expect(isNonContentLink('https://site.test/search?q=widgets', '  Add\n  to   basket ', grouped)).toBe(true);
    expect(isNonContentLink('https://site.test/search?q=widgets', '  Cordless\n  drills ', grouped)).toBe(false);
  });

  it('keeps a malformed href non-content even with a grouped menu context', () => {
    expect(isNonContentLink('not a url', 'Cordless drills', grouped)).toBe(true);
  });

  it('classifies query variants only as query parameters, not label text or fragments', () => {
    expect(isNonContentLink('https://site.test/products#q=widgets', 'Cordless drills', grouped)).toBe(false); // ordinary content either way
    expect(isNonContentLink('https://site.test/account#q=widgets', 'Cordless drills', grouped)).toBe(true);
    expect(isNonContentLink('https://site.test/account?search=widgets', 'Cordless drills', grouped)).toBe(true);
    expect(isNonContentLink('https://site.test/account?qs=widgets', 'Cordless drills', grouped)).toBe(true);
  });
});
