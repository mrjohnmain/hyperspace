import { describe, expect, it } from 'vitest';
import { isNonContentLink } from '../../src/site/linkFilter';

const page = 'https://site.test/news';

describe('isNonContentLink', () => {
  it.each([
    'Log in', 'login', 'Log out', 'LOGOUT', 'Sign in', 'sign up', 'Signup', 'Sign in to your account', 'Register', 'Register now',
    'Create account', 'Create an account', 'My account', 'Account', 'Profile', 'Edit profile', 'Settings', 'My preferences', 'Dashboard',
    'Change password', 'Reset your password', 'Forgot password?', 'Admin', 'Subscribe', 'Unsubscribe', 'Submit', 'Search', 'Advanced Search', 'View your wishlist', 'Wish list', 'My orders', 'Saved items', 'Favourites', 'Donate', 'Cart', 'Shopping basket', 'Checkout', 'Join', 'Join us',
  ])('rules out a link labelled "%s"', (label) => {
    expect(isNonContentLink(page, label)).toBe(true);
  });

  it.each(['News', 'About', 'About us', 'Blog', 'Register office opening times', 'Account of the battle', 'Search and rescue teams', 'Profiles of our staff', 'Joining instructions', 'Submitting a planning application', 'Login problems explained', 'Orders of magnitude', 'Favourite walks'])(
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
    'https://site.test/auth/callback', 'https://site.test/oauth2/start', 'https://site.test/cart', 'https://site.test/wishlist', 'https://site.test/my/orders', 'https://site.test/checkout/step1', 'https://site.test/search?q=x', 'https://site.test/login.html',
  ])('rules out the address %s', (href) => {
    expect(isNonContentLink(href)).toBe(true);
  });

  it.each(['https://site.test/', 'https://site.test/news/login-problems-explained', 'https://site.test/accounting', 'https://site.test/admissions', 'https://site.test/guides/search-engines', 'https://site.test/cartoons', 'https://site.test/register-of-members'])(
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
