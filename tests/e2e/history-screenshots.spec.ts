/** Fixture-only visual evidence for intelligent breadcrumbs; outputs land directly in test-results/. */
import { test, expect, type Page } from '@playwright/test';
import { FIXTURES, openApp, openHut, openRoomDoor, state, waitIdle, activateAndSettle } from './helpers';

const A = `${FIXTURES}/hist/A`;
const P = `${FIXTURES}/hist/P`;

const activateControl = async (page: Page, formId: string, controlId: string) => {
  const aimed = await page.evaluate(([f, c]) => (window as any).__vrb.aimAtFormControl(f, c), [formId, controlId]);
  expect(aimed).toBeTruthy();
  await activateAndSettle(page);
};
const submitSearch = async (page: Page, query: string) => {
  const form = (await state(page)).forms.find((candidate: any) => candidate.label === 'History search');
  expect(form).toBeTruthy();
  const q = form.controls.find((control: any) => control.name === 'q');
  await activateControl(page, form.id, q.id);
  await expect.poll(async () => page.evaluate(() => (document.activeElement as HTMLElement | null)?.id ?? '')).toMatch(/form-entry/);
  await page.waitForTimeout(150);
  await page.keyboard.press('Control+a'); await page.keyboard.type(query);
  const button = form.controls.find((control: any) => control.buttonType === 'submit');
  await activateControl(page, form.id, button.id); await waitIdle(page);
};

test.setTimeout(180_000);

test('capture multi-step, reset and resize states', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.addInitScript(() => { try { localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ } });
  await openApp(page, [{ title: 'History A', url: A }], { awaitPreviews: false });
  await openHut(page, 0);
  await openRoomDoor(page, (d) => d.href?.endsWith('/hist/B'));
  await expect.poll(async () => (await state(page)).depth).toBe(2);
  await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
  await page.mouse.move(10, 10);
  await page.screenshot({ path: 'test-results/history-multi-step.png' });
  await openRoomDoor(page, (d) => d.href?.endsWith('/hist/A'));
  await expect.poll(async () => (await state(page)).depth).toBe(1);
  expect((await state(page)).crumbs).toHaveLength(2);
  await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
  await page.mouse.move(10, 10);
  await page.screenshot({ path: 'test-results/history-reset.png' });
  const beforeResize = await state(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const afterResize = await state(page);
  expect(afterResize.depth).toBe(beforeResize.depth);
  expect(afterResize.history).toEqual(beforeResize.history);
  expect(afterResize.location).toEqual(beforeResize.location);
  await page.screenshot({ path: 'test-results/history-reset-mobile.png' });
});

test('capture first form result, repeated-form latest and reload outcome', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.addInitScript(() => { try { localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ } });
  await openApp(page, [{ title: 'History search', url: P }], { awaitPreviews: false });
  await openHut(page, 0);
  await submitSearch(page, 'first light');
  await expect.poll(async () => (await state(page)).depth).toBe(2);
  await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
  await page.mouse.move(10, 10);
  await page.screenshot({ path: 'test-results/history-form-first.png' });
  await submitSearch(page, 'second query');
  await submitSearch(page, 'third query');
  await expect.poll(async () => (await state(page)).depth).toBe(2);
  expect((await state(page)).site.title).toContain('Results for third query');
  await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
  await page.mouse.move(10, 10);
  await page.screenshot({ path: 'test-results/history-form-latest.png' });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => !!(window as any).__vrb);
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 30_000 }).toContain('q=third');
  await submitSearch(page, 'after reload');
  await expect.poll(async () => (await state(page)).depth).toBe(2);
  expect((await state(page)).lastTrailCommit).toMatchObject({ action: 'replace', depth: 2, index: 2 });
  await page.evaluate(() => (window as any).__vrb.setReticleHidden(true));
  await page.mouse.move(10, 10);
  await page.screenshot({ path: 'test-results/history-form-reload.png' });
});
