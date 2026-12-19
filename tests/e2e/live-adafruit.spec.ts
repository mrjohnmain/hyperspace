/**
 * Optional, non-CI assessment against the live Adafruit Industries website, a long-running electronics
 * retailer whose search results offer real filters and whose product forms are ordinary HTML POSTs.
 * Skipped unless LIVE_ADAFRUIT=1 is set, because it needs the network and creates an anonymous basket
 * on Adafruit's site when the final check is included. It never checks out, pays or signs in.
 *
 *   LIVE_ADAFRUIT=1 PLAYWRIGHT_BROWSERS_PATH=... npx playwright test --project=chromium live-adafruit
 */
import { expect, test, type Page } from '@playwright/test';
import { openApp, openHut, state, waitIdle } from './helpers';

const SEARCH = 'https://www.adafruit.com/search?q=pico';
const PRODUCT = 'https://www.adafruit.com/product/3922'; // A $0.95 cable, the smallest addition.
const BASKET = 'https://www.adafruit.com/shopping_cart';
const ENABLED = process.env.LIVE_ADAFRUIT === '1';
const ADD = process.env.LIVE_ADAFRUIT_ADD === '1';

test.skip(!ENABLED, 'set LIVE_ADAFRUIT=1 to assess the live Adafruit site (network; use LIVE_ADAFRUIT_ADD=1 to add one $0.95 cable to an anonymous basket)');
test.setTimeout(240_000);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.addInitScript(() => { try { localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ } });
});

const forms = async (page: Page): Promise<any[]> => (await state(page)).forms ?? [];
const labelOf = (f: any) => String(f.label ?? '');
const postersText = async (page: Page) => ((await state(page)).room?.posters ?? []).map((p: any) => p.text).join(' ');

async function activate(page: Page, formId: string, controlId: string, optionIndex?: number) {
  const aimed = await page.evaluate(([f, c, o]) => (window as any).__vrb.aimAtFormControl(f, c, o), [formId, controlId, optionIndex]);
  if (!aimed) throw new Error(`could not aim at ${formId}/${controlId}`);
  await page.waitForTimeout(100);
  await page.evaluate(() => (window as any).__vrb.activate());
  await waitIdle(page);
}

test('live Adafruit: search, filter, product, optionally one small add, basket', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  await openApp(page, [{ title: 'Adafruit search: pico', url: SEARCH }, { title: 'Molex cable', url: PRODUCT }, { title: 'Basket', url: BASKET }], { awaitPreviews: false });

  // 1. Search/filter page: rooms, posters and forms exactly as the app reads them.
  await openHut(page, 0);
  const atSearch = await state(page);
  console.log('SEARCH URL', atSearch.site?.url, 'ROOMS', atSearch.rooms, 'POSTER TEXT', (await postersText(page)).slice(0, 1200));
  console.log('SEARCH LINKS', JSON.stringify(atSearch.site?.links?.slice(0, 25)?.map((l: any) => `${l.role}:${l.label}->${l.href}`)));
  const initialForms = await forms(page);
  console.log('SEARCH FORMS', JSON.stringify(initialForms.map((f: any) => ({ id: f.id, label: f.label, action: f.action, method: f.method, controls: f.controls.map((c: any) => ({ id: c.id, name: c.name, label: c.label, type: c.type, visible: c.visible, checked: c.checked, value: String(c.value).slice(0, 20) })) })), null, 2).slice(0, 7000));
  await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
  await page.screenshot({ path: testInfo.outputPath('adafruit-search.png'), fullPage: false });
  // Availability filter, through the real podium ray.
  const availability = initialForms.find((f: any) => /availability/i.test(labelOf(f)));
  if (availability) {
    const inStock = availability.controls.find((c: any) => c.name === 'a[]' && /in stock/i.test(c.label));
    const apply = availability.controls.find((c: any) => /apply/i.test(c.label) || c.buttonType === 'submit');
    if (inStock && !inStock.checked) await activate(page, availability.id, inStock.id);
    if (apply) {
      await activate(page, availability.id, apply.id);
      const filtered = await state(page);
      console.log('FILTERED URL', filtered.site?.url);
      console.log('FILTERED LINKS', JSON.stringify(filtered.site?.links?.slice(0, 25)?.map((l: any) => `${l.role}:${l.label}->${l.href}`)));
      console.log('FILTERED POSTERS', (await postersText(page)).slice(0, 1000));
      await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
      await page.screenshot({ path: testInfo.outputPath('adafruit-filtered.png'), fullPage: false });
    }
  } else console.log('NO AVAILABILITY FORM FOUND');

  console.log('PAGE ERRORS', JSON.stringify(errors));
  expect(errors.filter((e) => !/net::ERR_|403/.test(e))).toEqual([]);
});

test('live Adafruit product, optionally one small add, then the basket through the app', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  await openApp(page, [{ title: 'Molex cable', url: PRODUCT }, { title: 'Basket', url: BASKET }], { awaitPreviews: false });
  await openHut(page, 0);
  const product = await state(page);
  console.log('PRODUCT URL', product.site?.url, 'ROOMS', product.rooms, 'TITLE', product.site?.title);
  console.log('PRODUCT TEXT', (await postersText(page)).slice(0, 1600));
  const productForms = await forms(page);
  console.log('PRODUCT FORMS', JSON.stringify(productForms.map((f: any) => ({ id: f.id, label: f.label, action: f.action, method: f.method, controls: f.controls.map((c: any) => ({ id: c.id, name: c.name, label: c.label, type: c.type, visible: c.visible, value: String(c.value).slice(0, 40) })) }))).slice(0, 4000));
  await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
  await page.screenshot({ path: testInfo.outputPath('adafruit-product.png'), fullPage: false });
  if (process.env.LIVE_CAPTURE) {
    const add = productForms.find((f: any) => /added|cart|basket/i.test(`${f.action} ${labelOf(f)}`));
    const submit = add?.controls.find((c: any) => c.buttonType === 'submit' || /add to (cart|basket)/i.test(c.label));
    if (add && submit) {
      const aimed = await page.evaluate((arg: { f: string; c: string }) => (window as any).__vrb.aimAtFormControl(arg.f, arg.c), { f: add.id, c: submit.id });
      if (aimed) { await page.waitForTimeout(250); await page.evaluate(() => (window as any).__vrb.setReticleHidden(true)); await page.screenshot({ path: testInfo.outputPath('adafruit-podium.png'), fullPage: false }); }
    }
  }
  if (ADD) {
    const add = productForms.find((f: any) => /added|cart|basket/i.test(`${f.action} ${labelOf(f)}`));
    if (!add) throw new Error('No add-to-cart form found on Adafruit product page');
    const submit = add.controls.find((c: any) => c.buttonType === 'submit' || /add to (cart|basket)/i.test(c.label));
    if (!submit) throw new Error('No add-to-cart submitter found');
    await activate(page, add.id, submit.id);
    const added = await state(page);
    console.log('ADDED URL', added.site?.url, 'TITLE', added.site?.title);
    console.log('ADDED TEXT', (await postersText(page)).slice(0, 1600));
    await page.screenshot({ path: testInfo.outputPath('adafruit-added.png'), fullPage: false });
    await page.keyboard.press('v');
    await page.waitForTimeout(600);
    expect((await state(page)).worldVisible, 'v returns to the landscape before opening the basket cabin').toBe(true);
    await openHut(page, 1);
    const basket = await state(page);
    console.log('BASKET URL', basket.site?.url, 'TITLE', basket.site?.title);
    console.log('BASKET TEXT', (await postersText(page)).slice(0, 2000));
    await page.screenshot({ path: testInfo.outputPath('adafruit-basket.png'), fullPage: false });
    expect(`${basket.site?.url ?? ''} ${basket.site?.title ?? ''}`).toMatch(/shopping_cart|cart/i);
  }
  console.log('PAGE ERRORS', JSON.stringify(errors));
  expect(errors.filter((e) => !/net::ERR_|403/.test(e))).toEqual([]);
});
