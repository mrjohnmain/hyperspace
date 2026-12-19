/**
 * HUD keyboard, in the real built app: actual podium activation, real canvas ray, real DOM overlay.
 * The hidden field stays the desktop's system-keyboard target; the HUD key is a second way to edit it.
 */
import { expect, test, type Page } from '@playwright/test';
import { activateAndSettle, FIXTURES, openApp, openHut, state } from './helpers';

const PRODUCT = `${FIXTURES}/shop/product/pico`;
const VALIDATE = `${FIXTURES}/shop/validate`;
const BASKET = `${FIXTURES}/shop/cart`;
const TEXTAREA = `${FIXTURES}/shop/textarea`;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ } });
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
  if (!found) throw new Error(`No form ${needle}; have ${(await forms(page)).map((f: any) => f.label).join(', ')}`);
  return found;
};
const control = (form: any, name: string): any => form.controls.find((c: any) => c.name === name || c.label === name || c.label.toLowerCase().includes(name.toLowerCase()));
const activateControl = async (page: Page, formId: string, controlId: string) => {
  expect(await page.evaluate(([f, c]) => (window as any).__vrb.aimAtFormControl(f, c), [formId, controlId])).toBeTruthy();
  await activateAndSettle(page);
};
const hudValue = async (page: Page) => page.locator('#hud-keyboard-value').textContent();
const keyboardState = async (page: Page) => (await state(page)).hudKeyboard;
const activeElementId = async (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.id ?? '');

test('desktop: physical typing and HUD keys share one caret, then HUD Enter submits to the basket', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Pico', url: PRODUCT }, { title: 'Basket', url: BASKET }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Add Pico');
  const qty = control(form, 'qty');
  await activateControl(page, form.id, qty.id);
  // Actual activation puts the real system-keyboard field on the podium control and opens the HUD.
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  await expect(page.locator('#help')).toBeHidden(); // typing keys replace the walking cheat-sheet while editing
  expect(await activeElementId(page)).toBe('form-entry');
  expect((await keyboardState(page))).toMatchObject({ visible: true, formId: form.id, controlId: qty.id, value: '1', caret: 1, layer: 'letters', fieldLabel: 'Quantity' });
  expect(await page.locator('#hud-keyboard-field').textContent()).toBe('Quantity');
  // System keyboard: select all, replace, and the HUD follows value and caret.
  await page.keyboard.press('Control+a');
  await page.keyboard.type('3');
  await expect.poll(() => hudValue(page)).toBe('3');
  expect((await keyboardState(page)).caret).toBe(1);
  expect(await activeElementId(page)).toBe('form-entry');
  // HUD key while that field is still focused: exactly one edit, focus stays, caret moves with it.
  await page.locator('.keyboard-backspace').click();
  expect(await hudValue(page)).toBe('');
  expect((await keyboardState(page)).caret).toBe(0);
  expect(await activeElementId(page)).toBe('form-entry'); // pointerdown/preventDefault did not steal focus
  await page.locator('.keyboard-character[data-action="2"]').click();
  expect(await hudValue(page)).toBe('2');
  expect((await keyboardState(page)).caret).toBe(1);
  expect(control((await forms(page)).find((f: any) => f.id === form.id), 'qty').value).toBe('2');
  // More physical typing continues from the HUD caret, not from a stale hidden-input selection.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('1');
  expect(await hudValue(page)).toBe('12');
  expect((await keyboardState(page)).caret).toBe(1);
  await page.locator('.keyboard-backspace').click(); // remove 1, back to 2
  expect(await hudValue(page)).toBe('2');
  // HUD Enter is implicit submission, through the real fixture POST and redirect.
  await page.locator('.keyboard-enter').click();
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 20_000 }).toContain('/shop/cart');
  const roomText = (await state(page)).room.posters.map((p: any) => p.text).join(' ');
  expect(roomText).toContain('Your basket');
  expect(roomText).toContain('Pico Explorer Board');
  expect(roomText).toContain('$11.00'); // 2 × $5.50, not 12 or 1
  await expect(page.locator('#hud-keyboard')).toBeHidden();
  await expect(page.locator('#help')).toBeVisible();
  expect((await keyboardState(page)).visible).toBe(false);
  expect(errors).toEqual([]);
});

test('desktop: HUD Shift and Symbols edit the same field, with readable keys and a caret', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Validate', url: VALIDATE }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Check code');
  const code = control(form, 'code');
  await activateControl(page, form.id, code.id);
  expect(await activeElementId(page)).toBe('form-entry');
  await page.locator('.keyboard-shift').click();
  expect((await keyboardState(page)).layer).toBe('shift');
  await page.locator('.keyboard-character[data-action="A"]').click();
  expect(await hudValue(page)).toBe('A');
  expect((await keyboardState(page)).layer).toBe('letters'); // one-shot shift, as the podium layer
  await page.locator('.keyboard-symbols').click();
  expect((await keyboardState(page)).layer).toBe('symbols');
  await page.locator('.keyboard-character[data-action="-"]').first().click();
  expect(await hudValue(page)).toBe('A-');
  await page.locator('.keyboard-symbols').click(); // ABC back to letters
  expect((await keyboardState(page)).layer).toBe('letters');
  await page.keyboard.type('B'); // system keyboard still works while HUD is visible
  expect(await hudValue(page)).toBe('A-B');
  // Move with the HUD keys and insert in the middle; physical focus stays in the hidden field.
  await page.locator('.keyboard-left').click();
  await page.locator('.keyboard-character[data-action="c"]').click();
  expect(await hudValue(page)).toBe('A-cB');
  expect((await keyboardState(page)).caret).toBe(3);
  expect(await activeElementId(page)).toBe('form-entry');
  expect(errors).toEqual([]);
});

test('narrow window: keyboard keys wrap into finger-sized targets and the panel scrolls if height forces it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, [{ title: 'Validate', url: VALIDATE }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Check code');
  const code = control(form, 'code');
  await activateControl(page, form.id, code.id);
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  const keys = page.locator('#hud-keyboard button:visible');
  const count = await keys.count();
  expect(count).toBeGreaterThan(30);
  for (let i = 0; i < count; i += 1) {
    const box = await keys.nth(i).boundingBox();
    expect(box, `key ${i} has a box`).not.toBeNull();
    expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
  }
  // Page did not gain horizontal scroll from the panel.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

test('non-text activation leaves the keyboard, and leaving/reloading hides it', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Pico', url: PRODUCT }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Add Pico');
  const qty = control(form, 'qty');
  const option = form.controls.find((c: any) => c.type === 'radio');
  expect(option).toBeTruthy();
  await activateControl(page, form.id, qty.id);
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  expect(await activeElementId(page)).toBe('form-entry');
  // Actually choose the radio through the room's ray path; text editing must end, not just be covered.
  await activateControl(page, form.id, option.id);
  await expect(page.locator('#hud-keyboard')).toBeHidden();
  expect((await keyboardState(page)).visible).toBe(false);
  expect(await activeElementId(page)).not.toBe('form-entry');
  const afterChoice = (await forms(page)).find((f: any) => f.id === form.id);
  expect(afterChoice.runtime.focus).toBeFalsy();
  expect(afterChoice.runtime.keyboard).toBeFalsy();
  expect(control(afterChoice, 'qty').value).toBe('1'); // its state is kept, just not edited
  // Editing again, then leaving the cabin for the valley, hides the keyboard too.
  await activateControl(page, form.id, qty.id);
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  await page.reload();
  await page.waitForFunction(() => !!window.__vrb);
  await expect(page.locator('#hud-keyboard')).toBeHidden();
  expect((await state(page)).hudKeyboard.visible).toBe(false);
  expect((await state(page)).forms).toEqual([]); // no cabin, no editing field
  expect(errors).toEqual([]);
});

test('headset seam: text activation shows the HUD, and DOM and ray keys edit the same field without stealing a system field', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Validate', url: VALIDATE }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Check code');
  const code = control(form, 'code');
  await page.evaluate(() => (window as any).__vrb.setHeadsetTextEntry(true));
  await activateControl(page, form.id, code.id);
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  expect(await activeElementId(page)).not.toMatch(/form-entry/); // no system field to focus in a headset
  expect((await keyboardState(page))).toMatchObject({ visible: true, formId: form.id, controlId: code.id, value: '', caret: 0, layer: 'letters' });
  // DOM key: real click through the overlay, as DOM Overlay hands to a headset browser.
  await page.locator('.keyboard-character[data-action="a"]').click();
  expect((await keyboardState(page))).toMatchObject({ value: 'a', caret: 1 });
  expect(await hudValue(page)).toBe('a');
  // Layer key then character, through DOM as well.
  await page.locator('.keyboard-shift').click();
  expect((await keyboardState(page)).layer).toBe('shift');
  await page.locator('.keyboard-character[data-action="B"]').click();
  expect((await keyboardState(page))).toMatchObject({ value: 'aB', caret: 2, layer: 'letters' });
  // Painted-key ray path remains available and updates the HUD too, not a second field state.
  const rayKey = async (key: string) => {
    expect(await page.evaluate(([f, k]) => (window as any).__vrb.aimAtFormKey(f, k), [form.id, key])).toBeTruthy();
    await activateAndSettle(page);
  };
  await rayKey('Backspace');
  expect((await keyboardState(page))).toMatchObject({ value: 'a', caret: 1 });
  await rayKey('c');
  expect((await keyboardState(page))).toMatchObject({ value: 'ac', caret: 2 });
  expect((await forms(page)).find((f: any) => f.id === form.id).controls.find((c: any) => c.id === code.id).value).toBe('ac');
  // Hidden DOM field was never focused or written by the headset path.
  expect(await activeElementId(page)).not.toMatch(/form-entry/);
  await page.locator('.keyboard-done').click();
  await expect(page.locator('#hud-keyboard')).toBeHidden();
  const rt = (await forms(page)).find((f: any) => f.id === form.id).runtime;
  expect(rt.keyboard).toBeFalsy();
  expect(rt.focus).toBeFalsy();
  expect(errors).toEqual([]);
});

test('keyboard Transparency is visible, shares the panel stack, and stays operable without stealing editing', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Validate', url: VALIDATE }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Check code');
  const code = control(form, 'code');
  await activateControl(page, form.id, code.id);
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  const slider = page.locator('#hud-keyboard-transparency');
  const output = page.locator('#hud-keyboard-transparency-value');
  await expect(slider).toBeVisible(); await expect(output).toHaveText('25%');
  const panel = page.locator('#hud-keyboard');
  expect(await panel.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--hud-keyboard-alpha'))).toBe('0.75');
  // Pointer control of a real native range moves it, updates the backing, and the editing field stays the target.
  await slider.click({ position: { x: 310, y: 10 } }); // near the right end of the 360-ish-wide panel range
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(70);
  const pointerValue = Number(await slider.inputValue());
  await expect(output).toHaveText(`${pointerValue}%`);
  expect(await panel.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--hud-keyboard-alpha'))).toBe(String(1 - pointerValue / 100));
  // Native keyboard focus: arrows stay on the range, but a letter returns focus and edits the real field once.
  await slider.focus();
  await page.keyboard.press('Home'); await expect(output).toHaveText('0%');
  await page.keyboard.press('ArrowRight'); await expect(output).toHaveText('1%');
  await page.keyboard.press('End'); await expect(output).toHaveText('100%');
  await page.keyboard.press('a');
  await expect(page.locator('#form-entry')).toBeFocused();
  await expect(page.locator('#form-entry')).toHaveValue('a');
  await expect(page.locator('#hud-keyboard-value')).toHaveText('a');
  expect((await keyboardState(page))).toMatchObject({ visible: true, value: 'a', caret: 1 });
  // A layer/key repaint does not reset transparency; finishing and starting a new edit does.
  await page.locator('.keyboard-symbols').click();
  await expect(slider).toHaveValue('100');
  await page.locator('.keyboard-done').click(); // commits without submit, hides
  await expect(page.locator('#hud-keyboard')).toBeHidden();
  await activateControl(page, form.id, code.id);
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  await expect(slider).toHaveValue('25'); await expect(output).toHaveText('25%');
  expect(errors).toEqual([]);
});

test('textarea: physical Enter and HUD Enter make newlines; HUD caret keys edit in place; Done commits without sending', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Note', url: TEXTAREA }], { awaitPreviews: false });
  await openHut(page, 0);
  const form = await findForm(page, 'Leave a note');
  const note = control(form, 'note');
  expect(note.tag ?? note.type).toBeTruthy();
  await activateControl(page, form.id, note.id);
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  expect(await activeElementId(page)).toBe('form-entry-textarea');
  // Physical typing: Enter is a newline, not implicit submission.
  await page.keyboard.type('A');
  await page.keyboard.press('Enter');
  await page.keyboard.type('B');
  await expect.poll(() => hudValue(page)).toBe('A\nB');
  expect((await keyboardState(page))).toMatchObject({ value: 'A\nB', caret: 3, fieldLabel: 'Note' });
  expect((await state(page)).site.url).toContain('/shop/textarea'); // did not submit
  // HUD Left moves the caret; typing inserts at that caret, once.
  await page.locator('.keyboard-left').click();
  expect((await keyboardState(page)).caret).toBe(2);
  await page.locator('.keyboard-character[data-action="x"]').click();
  expect((await keyboardState(page))).toMatchObject({ value: 'A\nxB', caret: 3 });
  await page.locator('.keyboard-right').click();
  expect((await keyboardState(page)).caret).toBe(4);
  // HUD Enter is also a newline here; it must not submit the textarea form.
  await page.locator('.keyboard-enter').click();
  expect((await keyboardState(page)).value).toBe('A\nxB\n');
  expect((await state(page)).site.url).toContain('/shop/textarea');
  // HUD Clear empties it; physical Enter still makes a newline afterwards.
  await page.locator('.keyboard-clear').click();
  expect((await keyboardState(page))).toMatchObject({ value: '', caret: 0 });
  await page.keyboard.type('Line one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Line two');
  expect(await hudValue(page)).toBe('Line one\nLine two');
  // Done commits and hides but does not submit; then the actual Send control sends it.
  await page.locator('.keyboard-done').click();
  await expect(page.locator('#hud-keyboard')).toBeHidden();
  expect(await activeElementId(page)).not.toBe('form-entry-textarea');
  expect((await state(page)).site.url).toContain('/shop/textarea');
  const submit = form.controls.find((c: any) => c.buttonType === 'submit' || c.type === 'submit');
  await activateControl(page, form.id, submit.id);
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 20_000 }).toContain('/shop/textarea/result');
  const roomText = (await state(page)).room.posters.map((p: any) => p.text).join(' ');
  expect(roomText).toContain('Note received');
  expect(roomText).toContain('Line one');
  expect(roomText).toContain('Line two');
  expect(errors).toEqual([]);
});
