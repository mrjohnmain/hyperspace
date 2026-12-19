/**
 * Form podiums, safe site behaviour and baskets, in the real built app. Real Chromium raycasting,
 * real proxy + cookie jar, and the fixture shop's actual POST/Ajax contracts.
 */
import { expect, test, type Page } from '@playwright/test';
import { activateAndSettle, FIXTURES, openApp, openHut, state, waitIdle } from './helpers';

const PRODUCT = `${FIXTURES}/shop/product/pico`;
const SEARCH = `${FIXTURES}/shop/search`;
const VALIDATE = `${FIXTURES}/shop/validate`;
const AJAX = `${FIXTURES}/shop/ajax`;
const HOSTILE = `${FIXTURES}/shop/hostile`;
const BASKET = `${FIXTURES}/shop/cart`;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try { if (!new URLSearchParams(location.search).has('splash')) localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ }
  });
});

function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/404|502|Failed to load resource|net::/.test(msg.text())) errors.push(msg.text());
  });
  return errors;
}

const forms = async (page: Page): Promise<any[]> => (await state(page)).forms ?? [];
const findForm = async (page: Page, needle: string): Promise<any> => {
  const found = (await forms(page)).find((f: any) => f.label.toLowerCase().includes(needle.toLowerCase()));
  if (!found) throw new Error(`No form labelled like ${needle}; have: ${(await forms(page)).map((f: any) => f.label).join(', ')}`);
  return found;
};
const control = (form: any, nameOrLabel: string): any => {
  const found = form.controls.find((c: any) => c.name === nameOrLabel || c.label === nameOrLabel || c.label.toLowerCase().includes(nameOrLabel.toLowerCase()));
  if (!found) throw new Error(`No control ${nameOrLabel} in ${form.label}; have: ${form.controls.map((c: any) => `${c.name ?? ''}/${c.label}`).join(', ')}`);
  return found;
};
const activateControl = async (page: Page, formId: string, controlId: string, optionIndex?: number) => {
  const aimed = await page.evaluate(([f, c, o]) => (window as any).__vrb.aimAtFormControl(f, c, o), [formId, controlId, optionIndex] as [string, string, number | undefined]);
  expect(aimed, `could not aim at ${formId}/${controlId}`).toBeTruthy();
  await activateAndSettle(page);
};
const typeInto = async (page: Page, formId: string, controlId: string, text: string, replace = true) => {
  await activateControl(page, formId, controlId);
  await expect.poll(async () => page.evaluate(() => (document.activeElement as HTMLInputElement | HTMLTextAreaElement | null)?.id ?? '')).toMatch(/form-entry/);
  if (replace) await page.keyboard.press('Control+a');
  await page.keyboard.type(text);
};

test('adds a product to the basket through its podium, then shows the basket', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Pico', url: PRODUCT }, { title: 'Basket', url: BASKET }], { awaitPreviews: false });
  await openHut(page, 0);
  const before = await findForm(page, 'Add Pico');
  const qty = control(before, 'qty');
  await typeInto(page, before.id, qty.id, '3');
  expect(control((await forms(page)).find((f: any) => f.id === before.id), 'qty').value).toBe('3');
  const option = before.controls.find((c: any) => c.name === 'option');
  if (option) await activateControl(page, before.id, option.id); // choose Header pins? radio second not; default fine
  const submit = before.controls.find((c: any) => c.buttonType === 'submit' || c.type === 'submit' || /add to basket/i.test(c.label));
  await activateControl(page, before.id, submit.id);
  // The real full-page POST response lands on the basket, not in a popup or an Ajax fragment.
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 20_000 }).toContain('/shop/cart');
  const roomText = (await state(page)).room.posters.map((p: any) => p.text).join(' ');
  expect(roomText).toContain('Your basket');
  expect(roomText).toContain('Pico Explorer Board');
  expect(roomText).toContain('3');
  expect(errors).toEqual([]);
});

test('search submits as a GET and renders matching products', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Shop', url: SEARCH }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Search and filter');
  await typeInto(page, form.id, control(form, 'q').id, 'Cable');
  await page.keyboard.press('Enter');
  await waitIdle(page);
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 20_000 }).toContain('q=Cable');
  const links = (await state(page)).site.links as any[];
  expect(links.some((l) => l.href.endsWith('/shop/product/cable'))).toBeTruthy();
  expect(links.some((l) => l.href.endsWith('/shop/product/sensor'))).toBeFalsy();
  expect(errors).toEqual([]);
});

test('filtering narrows the products shown, preserving the filter on submission', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Shop', url: SEARCH }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Search and filter');
  await activateControl(page, form.id, control(form, 'inStock').id);
  expect(control((await forms(page)).find((f: any) => f.id === form.id), 'inStock').checked).toBe(true);
  await activateControl(page, form.id, form.controls.find((c: any) => /search and filter/i.test(c.label)).id);
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 20_000 }).toContain('inStock=1');
  const links = (await state(page)).site.links as any[];
  expect(links.some((l) => l.href.endsWith('/shop/product/cable'))).toBeTruthy();
  expect(links.some((l) => l.href.endsWith('/shop/product/display'))).toBeTruthy();
  expect(links.some((l) => l.href.endsWith('/shop/product/sensor')), 'out-of-stock product is filtered out').toBeFalsy();
  expect(errors).toEqual([]);
});

test('executes the page’s own validation, then its accepted code reaches the site', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Validate', url: VALIDATE }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Check code');
  // Native constraints stop a bad code before any site behaviour runs.
  await typeInto(page, form.id, control(form, 'code').id, 'nope');
  await activateControl(page, form.id, control(form, 'Check code').id);
  let rt = (await forms(page)).find((f: any) => f.id === form.id).runtime;
  expect(rt.status).toBe('validation');
  expect(rt.message).toBeTruthy();
  expect((await state(page)).site.url).toContain('/shop/validate');
  // A code that satisfies the input's pattern still reaches the page's own validator.
  await typeInto(page, form.id, control(form, 'code').id, 'ZZ99');
  await activateControl(page, form.id, control(form, 'Check code').id);
  rt = (await forms(page)).find((f: any) => f.id === form.id).runtime;
  expect(rt.status).toBe('client');
  expect(rt.message).toContain('ZZ codes are not accepted');
  expect((await state(page)).site.url).toContain('/shop/validate');
  // A good code runs the validator, allows the real POST and lands on the site's answer.
  await typeInto(page, form.id, control(form, 'code').id, 'AB12');
  await activateControl(page, form.id, control(form, 'Check code').id);
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 20_000 }).toContain('/shop/validated');
  const roomText = (await state(page)).room.posters.map((p: any) => p.text).join(' ');
  expect(roomText).toContain('Code accepted');
  expect(roomText).toContain('AB12');
  expect(errors).toEqual([]);
});

test('a preventDefault Ajax handler stays in the room, shows its message and refreshes the basket state', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Ajax', url: AJAX }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Add Pico');
  await activateControl(page, form.id, control(form, 'Add to basket').id);
  await expect.poll(async () => {
    const f = (await forms(page)).find((candidate: any) => candidate.label.includes('Add Pico'));
    return f?.runtime?.message ?? '';
  }, { timeout: 20_000 }).toContain('Added 1 × Pico Explorer Board to your basket.');
  expect((await state(page)).site.url).toContain('/shop/ajax');
  const links = (await state(page)).site.links as any[];
  expect(links.some((l) => l.href.endsWith('/shop/cart') && /Basket \(1\)/.test(l.label))).toBeTruthy();
  expect(errors).toEqual([]);
});

test('an endless inline handler is stopped inside the worker; the room stays alive', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Hostile', url: HOSTILE }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Check code');
  await typeInto(page, form.id, control(form, 'code').id, 'AB12');
  const started = Date.now();
  await activateControl(page, form.id, control(form, 'Check code').id);
  const elapsed = Date.now() - started;
  expect(elapsed, `handler should be cut off well inside the minute-long load budget, took ${elapsed}ms`).toBeLessThan(15_000);
  const rt = (await forms(page)).find((f: any) => f.id === form.id).runtime;
  expect(rt.status).toBe('error');
  expect(rt.message).toMatch(/took too long|timed out|interrupt|limit/i);
  expect((await state(page)).site.url).toContain('/shop/hostile');
  expect((await state(page)).busy).toBe(false);
  // The app is still interactive afterwards: another podium control can take focus.
  await activateControl(page, form.id, control(form, 'code').id);
  expect((await state(page)).forms.find((f: any) => f.id === form.id).runtime.focus).toBe(control(form, 'code').id);
  expect(errors.filter((e) => !/Too long|timed out|exceeded|Executor|Worker/.test(e))).toEqual([]);
});

test('headset typing layer paints keys, resolves them through the real ray, and edits/commits the field', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Validate', url: VALIDATE }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Check code');
  const code = control(form, 'code');
  // Drive the same activation a headset ray produces, with XR presenting, rather than arming the layer directly.
  await page.evaluate(() => (window as any).__vrb.setHeadsetTextEntry(true));
  expect(await page.evaluate(([f, c]) => (window as any).__vrb.aimAtFormControl(f, c), [form.id, code.id])).toBeTruthy();
  await activateAndSettle(page);
  const focused = (await forms(page)).find((f: any) => f.id === form.id).runtime;
  expect(focused.keyboard).toBe(true);
  expect(focused.keyboardLayer).toBe('letters');
  expect(focused.focus).toBe(code.id);
  const typeKey = async (key: string) => {
    const aimed = await page.evaluate(([f, k]) => (window as any).__vrb.aimAtFormKey(f, k), [form.id, key]);
    expect(aimed, `could not aim at key ${key}`).toBeTruthy();
    await activateAndSettle(page);
  };
  await typeKey('a');
  let rt = (await forms(page)).find((f: any) => f.id === form.id);
  expect(rt.controls.find((c: any) => c.id === code.id).value).toBe('a');
  expect(rt.runtime.keyboard).toBe(true);
  await typeKey('Shift');
  expect((await forms(page)).find((f: any) => f.id === form.id).runtime.keyboardLayer).toBe('shift');
  await typeKey('B');
  rt = (await forms(page)).find((f: any) => f.id === form.id);
  expect(rt.controls.find((c: any) => c.id === code.id).value).toBe('aB');
  expect(rt.runtime.keyboardLayer).toBe('letters'); // one-shot shift
  await typeKey('Backspace');
  expect((await forms(page)).find((f: any) => f.id === form.id).controls.find((c: any) => c.id === code.id).value).toBe('a');
  await typeKey('Done');
  rt = (await forms(page)).find((f: any) => f.id === form.id).runtime;
  expect(rt.keyboard).toBeFalsy();
  expect(rt.focus).toBeFalsy();
  await page.evaluate(() => (window as any).__vrb.setHeadsetTextEntry(false));
  expect(errors).toEqual([]);
});
