/**
 * Optional review screenshots for the merged follow-up milestone, written to test-results/.
 * These supplement behavioural assertions in development.spec.ts, hud-keyboard.spec.ts, format.spec.ts, history-screenshots.spec.ts and avatars.spec.ts.
 * Skipped unless CAPTURE_FOLLOWUP=1, like the older capture-forms.spec.ts harness; the published images are reviewed copies, not automatic site assets.
 */
import { test, expect, type Page } from '@playwright/test';
import { activateAndSettle, clickHud, FIXTURES, openApp, openHut, state } from './helpers';

const CAPTURE = !!process.env.CAPTURE_FOLLOWUP;

test.skip(!CAPTURE, 'set CAPTURE_FOLLOWUP=1 to regenerate the follow-up review screenshots');

const PRODUCT = `${FIXTURES}/shop/product/pico`;
const VALIDATE = `${FIXTURES}/shop/validate`;

const hideReticleAndPark = async (page: Page) => {
  await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
  await page.mouse.move(12, 12);
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ } });
  await page.setViewportSize({ width: 1600, height: 900 });
});

test('capture default Development decisions and original panels', async ({ page }) => {
  await openApp(page, [{ title: 'Pico', url: PRODUCT }], { awaitPreviews: false }); // shipped config, no override
  await openHut(page, 0);
  await clickHud(page, 'decisions');
  await expect(page.locator('#development-panel')).toBeVisible();
  await expect(page.locator('#development-title')).toHaveText('Rendering decisions');
  await page.locator('#development-transparency').focus();
  await page.keyboard.press('Home'); // opaque for legible documentation capture
  await hideReticleAndPark(page);
  await page.screenshot({ path: 'test-results/final-development-decisions.png' });
  await clickHud(page, 'originalPage');
  await expect(page.locator('#development-title')).toHaveText('Original page');
  await page.locator('#development-transparency').focus();
  await page.keyboard.press('Home');
  await hideReticleAndPark(page);
  await page.screenshot({ path: 'test-results/final-development-original.png' });
});

test('capture keyboard at 25 and 100 Transparency with a real field', async ({ page }) => {
  await openApp(page, [{ title: 'Validate', url: VALIDATE }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = (await state(page)).forms.find((f: any) => String(f.label).toLowerCase().includes('check code'));
  const code = form.controls.find((c: any) => c.name === 'code' || c.label === 'Order code');
  expect(await page.evaluate(([f, c]) => (window as any).__vrb.aimAtFormControl(f, c), [form.id, code.id])).toBeTruthy();
  await activateAndSettle(page);
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  await page.keyboard.type('AB');
  await hideReticleAndPark(page);
  await page.screenshot({ path: 'test-results/final-keyboard-transparency-25.png' });
  await page.locator('#hud-keyboard-transparency').focus();
  await page.keyboard.press('End');
  await expect(page.locator('#hud-keyboard-transparency-value')).toHaveText('100%');
  await hideReticleAndPark(page);
  await page.screenshot({ path: 'test-results/final-keyboard-transparency-100.png' });
});

test('capture formatted CTA on a local added-confirmation page, before and after activation', async ({ page }) => {
  await openApp(page, [{ title: 'Added confirmation', url: `${FIXTURES}/format.html` }], { awaitPreviews: false });
  await openHut(page, 0);
  const poster = ((await state(page)).room?.posters ?? []).find((p: any) => p.text?.includes('View Your Cart'));
  expect(poster).toBeTruthy();
  const nx = Math.sin(poster.rotationY); const nz = Math.cos(poster.rotationY);
  const spot = poster.hotspots.find((h: any) => h.label === 'View Your Cart');
  expect(spot).toBeTruthy();
  const along = (spot.x + spot.width / 2) / poster.pxWidth - 0.5;
  const up = 0.5 - (spot.y + spot.height / 2) / poster.pxHeight;
  const lx = along * poster.widthM; const ly = up * poster.heightM;
  const target: [number, number, number] = [poster.x + lx * Math.cos(poster.rotationY) + 0.05 * Math.sin(poster.rotationY), poster.y + ly, poster.z - lx * Math.sin(poster.rotationY) + 0.05 * Math.cos(poster.rotationY)];
  const stand: [number, number] = [poster.x + nx * Math.min(2.6, Math.max(1.7, poster.widthM * 1.15)), poster.z + nz * Math.min(2.6, Math.max(1.7, poster.widthM * 1.15))];
  await page.evaluate(([s, t]) => (window as any).__vrb.aim(s[0], s[1], t), [stand, target]);
  await page.waitForTimeout(500);
  await hideReticleAndPark(page); // keep pointer off controls; ray remains on the CTA
  await page.screenshot({ path: 'test-results/final-format-cta.png' });
  // Re-aim after mouse move (mouse parking does not change the debug ray) and activate through the real path.
  await page.evaluate(([s, t]) => (window as any).__vrb.aim(s[0], s[1], t), [stand, target]);
  await page.waitForTimeout(350);
  await page.evaluate(() => (window as any).__vrb.activate());
  await expect.poll(async () => (await state(page)).busy, { timeout: 30_000 }).toBe(false);
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 20_000 }).toContain('/format-cart.html');
  await page.waitForTimeout(800);
  await hideReticleAndPark(page);
  await page.screenshot({ path: 'test-results/final-format-after-cart.png' });
});
