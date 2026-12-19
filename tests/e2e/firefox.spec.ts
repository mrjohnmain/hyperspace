/**
 * Run in Firefox as well as Chromium: what differs between them. Firefox reads a srcdoc frame's
 * 'self' differently, which once blocked every picture and font in the hidden page.
 */
import { expect, test } from '@playwright/test';
import { FIXTURES, openApp } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ } });
});

test('a picture with no size of its own is read at its real size, and nothing is blocked', async ({ page }) => {
  const blocked: string[] = [];
  page.on('console', (message) => {
    if (/Content-Security-Policy|Content Security Policy/.test(message.text())) blocked.push(message.text());
  });
  const comic = `${FIXTURES}/comic/index.html`;
  await openApp(page, [{ url: comic }]);
  const model = await page.evaluate((url) => window.__vrb.siteModel(url), comic);
  const picture = model.blocks.find((b: { kind: string }) => b.kind === 'image');
  expect(picture).toBeDefined();
  expect(picture.widthPx).toBeGreaterThan(100);
  expect(blocked).toEqual([]);
});
