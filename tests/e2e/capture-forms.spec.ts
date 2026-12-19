/**
 * Deterministic screenshots of the built app's form podium/boards, for the project's site copy.
 * Skipped unless CAPTURE_FORMS=1; not assertions, just a repeatable way to regenerate them.
 *
 *   CAPTURE_FORMS=1 PLAYWRIGHT_BROWSERS_PATH=... npx playwright test --project=chromium capture-forms.spec.ts
 */
import { test } from '@playwright/test';
import { openApp, openHut, state, waitIdle } from './helpers';
const FIXTURES = 'http://127.0.0.1:4610';
const CAPTURE = process.env.CAPTURE_FORMS === '1';
test.skip(!CAPTURE, 'set CAPTURE_FORMS=1 to regenerate the form screenshots');
test.setTimeout(120_000);
test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.addInitScript(() => { try { localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ } });
});
const forms = async (page: any) => (await state(page)).forms ?? [];
const find = (fs: any[], needle: string) => fs.find((f: any) => f.label.toLowerCase().includes(needle.toLowerCase()));
const control = (f: any, name: string) => f?.controls.find((c: any) => c.name === name || c.label.toLowerCase().includes(name.toLowerCase()));
const aim = async (page: any, f: any, c: any) => {
  const ok = await page.evaluate(([fid, cid]: [string, string]) => (window as any).__vrb.aimAtFormControl(fid, cid), [f.id, c.id]);
  if (!ok) throw new Error(`cannot aim ${f.id}/${c.id}`);
  await page.waitForTimeout(120);
};
test('captures product podium, basket and filtered results', async ({ page }, testInfo) => {
  await openApp(page, [{ title: 'Pico Explorer Board', url: `${FIXTURES}/shop/product/pico` }, { title: 'Basket', url: `${FIXTURES}/shop/cart` }, { title: 'Search', url: `${FIXTURES}/shop/search` }], { awaitPreviews: false });
  await openHut(page, 0);
  let f = find(await forms(page), 'Add Pico');
  const qty = control(f, 'qty'); const submit = control(f, 'Add to basket');
  await aim(page, f, qty);
  await page.evaluate(() => (window as any).__vrb.activate());
  await page.keyboard.press('Control+a'); await page.keyboard.type('3');
  await aim(page, f, submit);
  await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
  await page.screenshot({ path: testInfo.outputPath('form-podium.png'), fullPage: false });
  // Add through the real podium, then photograph the basket that comes back.
  await page.evaluate(() => (window as any).__vrb.activate());
  await waitIdle(page);
  await page.waitForTimeout(400);
  await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
  await page.screenshot({ path: testInfo.outputPath('basket.png'), fullPage: false });
  // A filtered results room, with its search/filter board on the wall.
  await page.keyboard.press('v'); await page.waitForTimeout(700);
  await openHut(page, 2);
  const sf = find(await forms(page), 'Search and filter');
  await aim(page, sf, control(sf, 'inStock'));
  await page.evaluate(() => (window as any).__vrb.activate());
  await aim(page, sf, control(sf, 'Search and filter'));
  await page.evaluate(() => (window as any).__vrb.activate());
  await waitIdle(page);
  await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
  await page.screenshot({ path: testInfo.outputPath('results.png'), fullPage: false });
});
