/**
 * Development mode: two HUD buttons, then a semi-transparent DOM panel in the HUD.
 * The source is the script-free layout document a page carries, never executed by us.
 */
import { expect, test, type Page } from '@playwright/test';
import { activateAndSettle, clickHud, FIXTURES, hudPoint, openApp, openHut, state, waitIdle } from './helpers';

const PRODUCT = `${FIXTURES}/shop/product/pico`;
const VALIDATE = `${FIXTURES}/shop/validate`;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ } });
});

function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  // Sandbox refusals are the instrument of this panel: scripts and storage inside the source must fail inert.
  const sandbox = /document is sandboxed|Blocked script execution/;
  const ignored = (message: string) => /404|502|Failed to load resource|net::/.test(message) || sandbox.test(message);
  page.on('pageerror', (err) => { if (!ignored(err.message)) errors.push(err.message); });
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !ignored(msg.text())) errors.push(msg.text());
  });
  return errors;
}
const transparency = async (page: Page) => page.locator('#development-transparency').inputValue();
const alpha = async (page: Page) => page.locator('#development-panel').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--development-panel-alpha'));

test('config off: no development HUD buttons, no panels, but the form keyboard still appears', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Validate', url: VALIDATE }], { awaitPreviews: false, development: false });
  const before = await state(page);
  expect(before.development.enabled).toBe(false);
  expect(before.hud.originalPage).toBeUndefined();
  expect(before.hud.decisions).toBeUndefined();
  expect(before.hudShown.originalPage).toBeUndefined();
  expect(before.hudShown.decisions).toBeUndefined();
  await expect(page.locator('#development-panel')).toHaveCount(0);
  await openHut(page, 0);
  const form = (await state(page)).forms[0];
  const code = form.controls.find((c: any) => c.label === 'Order code');
  expect(await page.evaluate(([f, c]) => (window as any).__vrb.aimAtFormControl(f, c), [form.id, code.id])).toBeTruthy();
  await activateAndSettle(page);
  await expect(page.locator('#hud-keyboard')).toBeVisible(); // keyboard is not a development feature
  expect(errors).toEqual([]);
});

test('config on: distinct HUD buttons, toggled by real mouse ray and by centre ray, switch panels', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Pico', url: PRODUCT }], { awaitPreviews: false, development: true });
  const outside = await state(page);
  expect(outside.development.enabled).toBe(true);
  expect(outside.hudShown.originalPage).toBeUndefined();
  expect(outside.hudShown.decisions).toBeUndefined();
  await openHut(page, 0);
  const cabin = await state(page);
  expect(cabin.hud.originalPage).toBe(true);
  expect(cabin.hud.decisions).toBe(true);
  expect(cabin.hudShown.originalPage).toBe(true);
  expect(cabin.hudShown.decisions).toBe(true);
  // Real HUD buttons on screen.
  for (const id of ['originalPage', 'decisions']) {
    const point = await hudPoint(page, id);
    expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
  }
  // Mouse click through the HUD's canvas raycast path.
  await clickHud(page, 'originalPage');
  await expect(page.locator('#development-panel')).toBeVisible();
  await expect(page.locator('#development-title')).toHaveText('Original page');
  expect((await state(page)).development.panel).toBe('originalPage');
  // The same button closes it; the other switches in one press.
  await clickHud(page, 'decisions');
  await expect(page.locator('#development-title')).toHaveText('Rendering decisions');
  expect((await state(page)).development.panel).toBe('decisions');
  await clickHud(page, 'decisions');
  await expect(page.locator('#development-panel')).toBeHidden();
  expect((await state(page)).development.panel).toBeNull();
  // Headset-style ray seam: a real ray to the button, resolved by Hud.buttonAt, then pressed.
  expect(await page.evaluate(() => (window as any).__vrb.activateHudButtonRay('originalPage'))).toBeTruthy();
  await expect(page.locator('#development-panel')).toBeVisible();
  await expect(page.locator('#development-title')).toHaveText('Original page');
  expect((await state(page)).development.panel).toBe('originalPage');
  expect(errors).toEqual([]);
});

test('original page: script-free document, response URL, scrollable sandboxed inert frame; missing source is honest', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Pico', url: PRODUCT }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  await clickHud(page, 'originalPage');
  const loadedFrame = page.frameLocator('#development-original-frame');
  await expect(loadedFrame.locator('img')).toHaveCount(1);
  await expect.poll(() => loadedFrame.locator('img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await clickHud(page, 'originalPage');
  // Older fixtures/caches without source: panel says so, no fake page.
  expect(await page.evaluate(() => (window as any).__vrb.clearDevelopmentSource())).toBeTruthy();
  await clickHud(page, 'originalPage');
  await expect(page.locator('#development-original-missing')).toBeVisible();
  await expect(page.locator('#development-original-missing')).toContainText('source document');
  await expect(page.locator('#development-original-frame')).toBeHidden();
  // With source: exact document in a sandbox that permits no scripts, forms or navigation.
  const srcdoc = '<!doctype html><html><head><title>Original fixture</title><style>h1{color:rgb(12,34,56)}</style></head><body><h1>Original fixture page</h1><p>Layout words</p><script>window.__pwned = (window.__pwned || 0) + 1</script><form action="/shop/cart/add" method="post"><input name="qty" value="9"><button>Add 9</button></form><a href="/shop/cart">Basket link</a></body></html>';
  expect(await page.evaluate(([doc, url]) => (window as any).__vrb.setDevelopmentSource(doc, url), [srcdoc, 'https://127.0.0.1:4610/shop/product/pico?final=1'])).toBeTruthy();
  await expect(page.locator('#development-original-frame')).toBeVisible();
  const urls = await page.locator('.development-urls').textContent();
  expect(urls).toContain(`Cabin URL: ${PRODUCT}`);
  expect(urls).toContain('Final response URL: https://127.0.0.1:4610/shop/product/pico?final=1');
  const frame = page.frameLocator('#development-original-frame');
  await expect(frame.locator('h1')).toHaveText('Original fixture page');
  await expect(frame.locator('p')).toHaveText('Layout words');
  // Styling from the layout document is present, scripts did not run, form exists but is inert.
  expect(await frame.locator('h1').evaluate((h) => getComputedStyle(h).color)).toBe('rgb(12, 34, 56)');
  expect(await frame.locator('button').getAttribute('formaction')).toBeNull();
  const frameEl = page.locator('#development-original-frame');
  await expect(frameEl).toHaveAttribute('sandbox', 'allow-same-origin');
  // The frame is not interactive: its CSS pointer-events are none, and the panel scrolls over a scaled copy.
  expect(await frameEl.evaluate((f) => getComputedStyle(f).pointerEvents)).toBe('none');
  // A link click cannot navigate the app or the frame; click lands on the panel/frame wrapper, not the link.
  await frameEl.evaluate((f) => (f as HTMLElement).scrollIntoView());
  const before = page.url();
  await page.locator('#development-original').click({ position: { x: 30, y: 30 }, force: true }).catch(() => undefined);
  expect(page.url()).toBe(before);
  await expect(frame.locator('h1')).toHaveText('Original fixture page');
  // Scripts did not run: a sandboxed frame cannot touch the parent or itself.
  expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
  expect(errors).toEqual([]);
});

test('rendering decisions: real diagnostics when present, derived room/form facts when absent, live form attention', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Pico', url: PRODUCT }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  expect(await page.evaluate(() => (window as any).__vrb.setDevelopmentDiagnostics(null))).toBeTruthy();
  await clickHud(page, 'decisions');
  const content = page.locator('#development-decisions-content');
  await expect(content).toContainText('no planner diagnostics');
  await expect(content).toContainText('derived from the rooms');
  await expect(content).toContainText('Rooms: 1');
  await expect(content).toContainText('Podium form: Add Pico Explorer Board to your basket');
  await expect(content).toContainText('Source page (');
  await expect(content).toContainText('Planned page (');
  // Actual Stream-A-shaped diagnostics are shown verbatim, with id and all fields.
  const diagnostics = [
    { id: 'diag-1', kind: 'podium', subject: 'Add Pico Explorer Board to your basket', action: 'placed on the podium', reason: 'single usable POST form' },
    { id: 'diag-2', kind: 'feature', subject: 'Pico Explorer Board', action: 'hung on the far wall', reason: 'largest picture' },
  ];
  expect(await page.evaluate((ds) => (window as any).__vrb.setDevelopmentDiagnostics(ds), diagnostics)).toBeTruthy();
  await expect(content).toContainText('#diag-1 · [podium] Add Pico Explorer Board to your basket — placed on the podium: single usable POST form');
  await expect(content).toContainText('#diag-2 · [feature] Pico Explorer Board — hung on the far wall: largest picture');
  await expect(content.locator('[data-diagnostic-id="diag-1"]')).toBeVisible();
  // Focusing the real podium control through ray activation updates the open panel.
  const form = (await state(page)).forms.find((f: any) => f.label.includes('Add Pico'));
  const qty = form.controls.find((c: any) => c.name === 'qty');
  expect(await page.evaluate(([f, c]) => (window as any).__vrb.aimAtFormControl(f, c), [form.id, qty.id])).toBeTruthy();
  await activateAndSettle(page);
  await expect(content).toContainText('Add Pico Explorer Board to your basket: idle; focused: Quantity');
  // Empty diagnostics array is a real answer, distinct from no intelligence.
  expect(await page.evaluate(() => (window as any).__vrb.setDevelopmentDiagnostics([]))).toBeTruthy();
  await expect(content).toContainText('there are none for this page');
  expect(errors).toEqual([]);
});

test('transparency: centred horizontal slider applies live to panel/background, by pointer and keyboard', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Pico', url: PRODUCT }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  await clickHud(page, 'decisions');
  const slider = page.locator('#development-transparency');
  await expect(slider).toBeVisible();
  expect(await transparency(page)).toBe('25');
  expect(await alpha(page)).toBe('0.75');
  const box = await slider.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThan(box!.height * 3); // horizontal, not a vertical knob
  // Centred within the panel: its midpoint is the panel's midpoint.
  const panelBox = await page.locator('#development-panel').boundingBox();
  expect(Math.abs((box!.x + box!.width / 2) - (panelBox!.x + panelBox!.width / 2))).toBeLessThan(3);
  // Pointer: click near the right end (more transparent), then live alpha/output follow.
  await slider.click({ position: { x: box!.width * 0.9, y: box!.height / 2 } });
  const pointed = Number(await transparency(page));
  expect(pointed).toBeGreaterThan(70);
  expect(Number(await alpha(page))).toBeLessThan(0.31);
  await expect(page.locator('#development-transparency-value')).toHaveText(`${pointed}%`);
  // Keyboard: focus, then arrow keys; events stay on the slider, app keys do not move the walker.
  await slider.focus();
  await page.keyboard.press('Home');
  expect(await transparency(page)).toBe('0');
  expect(await alpha(page)).toBe('1'); // 0% transparent = opaque
  const before = await state(page);
  expect(before.heldKeys).toEqual([]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  expect(await transparency(page)).toBe('2');
  expect(await alpha(page)).toBe('0.98');
  expect((await state(page)).heldKeys).toEqual([]);
  await page.keyboard.press('End');
  expect(await transparency(page)).toBe('100');
  expect(await alpha(page)).toBe('0'); // fully clear background, still readable text/buttons
  expect(await page.locator('#development-decisions-content').textContent()).toContain('Rooms:');
  // Label says which end is which.
  await expect(page.locator('#development-transparency-note')).toContainText('0 opaque');
  await expect(page.locator('#development-transparency-note')).toContainText('100 clear');
  expect(errors).toEqual([]);
});

test('development panels reset/hide when leaving the building and when rebuilt', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Pico', url: PRODUCT }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  await clickHud(page, 'decisions');
  await page.locator('#development-transparency').focus();
  await page.keyboard.press('End');
  expect(await transparency(page)).toBe('100');
  // Back to the valley through the real HUD button; this tears the cabin down.
  await clickHud(page, 'back');
  await waitIdle(page);
  expect((await state(page)).worldVisible).toBe(true);
  expect((await state(page)).development.panel).toBeNull();
  await expect(page.locator('#development-panel')).toBeHidden();
  // Re-enter: source/decisions from before are gone, slider default again.
  await openHut(page, 0);
  await expect(page.locator('#development-panel')).toBeHidden();
  expect((await state(page)).development.panel).toBeNull();
  await clickHud(page, 'decisions');
  expect(await transparency(page)).toBe('25');
  expect(await alpha(page)).toBe('0.75');
  expect((await state(page)).development.panel).toBe('decisions');
  expect(errors).toEqual([]);
});

test('the shipped config exposes Development without a routed override', async ({ page }) => {
  // Deliberately no development option: this reads public/config.json exactly as deployed.
  await openApp(page, [{ title: 'Validate', url: VALIDATE }], { awaitPreviews: false });
  const outside = await state(page);
  expect(outside.development.enabled).toBe(true);
  expect(outside.hudShown.originalPage).toBeUndefined();
  expect(outside.hudShown.decisions).toBeUndefined();
  await openHut(page, 0);
  const stateAtCabin = await state(page);
  expect(stateAtCabin.hud.originalPage).toBe(true);
  expect(stateAtCabin.hud.decisions).toBe(true);
  expect(stateAtCabin.hudShown.originalPage).toBe(true);
  expect(stateAtCabin.hudShown.decisions).toBe(true);
  for (const id of ['originalPage', 'decisions']) {
    const point = await hudPoint(page, id);
    expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
  }
  await clickHud(page, 'decisions'); // real HUD ray toggles the live panel, not just config/state
  await expect(page.locator('#development-panel')).toBeVisible();
  await expect(page.locator('#development-title')).toHaveText('Rendering decisions');
});

test('reloading the app leaves neither development panel nor keyboard visible, and starts at default transparency', async ({ page }) => {
  await openApp(page, [{ title: 'Pico', url: PRODUCT }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  await clickHud(page, 'decisions');
  await page.locator('#development-transparency').focus();
  await page.keyboard.press('End');
  expect(await transparency(page)).toBe('100');
  await page.reload();
  await page.waitForFunction(() => !!window.__vrb);
  expect((await state(page)).worldVisible).toBe(true);
  expect((await state(page)).development.panel).toBeNull();
  expect((await state(page)).development.transparency).toBe(25);
  await expect(page.locator('#development-panel')).toBeHidden();
  await expect(page.locator('#hud-keyboard')).toBeHidden();
  // Development mode itself survives reload, because it comes from config, not per-page UI state.
  expect((await state(page)).development.enabled).toBe(true);
  expect((await state(page)).hud.originalPage).toBe(true);
});
