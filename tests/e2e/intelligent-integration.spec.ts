import { expect, test, type Page } from '@playwright/test';
import { activateAndSettle, clickHud, FIXTURES, hudPoint, openApp, openHut, openRoomDoor, state, waitIdle } from './helpers';

const INTEL = `${FIXTURES}/shop/intel`;
const BROWSE = `${INTEL}/search`;
const LINKS = `${INTEL}/links`;
const PRODUCT = `${INTEL}/product/cable`;
const OUTCOME = `${FIXTURES}/shop/outcome`;

const CATEGORY_DOORS = [
  ['Tea & coffee', `${BROWSE}?q=tea`, 'Food cupboard'],
  ['Cleaning', `${BROWSE}?q=cleaning`, 'Household'],
  ['Milk & dairy', `${BROWSE}?q=milk`, 'Fresh'],
  ['Pasta & rice', `${BROWSE}?q=pasta`, 'Food cupboard'],
  ['Kitchen', `${BROWSE}?q=kitchen`, 'Household'],
  ['Fruit', `${BROWSE}?q=fruit`, 'Fresh'],
  ['Tins & jars', `${BROWSE}?q=beans`, 'Food cupboard'],
  ['Bathroom', `${BROWSE}?q=bathroom`, 'Household'],
] as const;

const OVERFLOW = [
  ['Vegetables', `${BROWSE}?q=vegetables`],
  ['Oil & vinegar', `${BROWSE}?q=oil`],
  ['Laundry', `${BROWSE}?q=laundry`],
  ['Meat', `${BROWSE}?q=meat`],
  ['Breakfast', `${BROWSE}?q=cereal`],
  ['Bins & bags', `${BROWSE}?q=bins`],
  ['Fish', `${BROWSE}?q=fish`],
  ['Crisps & snacks', `${BROWSE}?q=snacks`],
  ['Paper & wraps', `${BROWSE}?q=paper`],
  ['Bakery', `${BROWSE}?q=bakery`],
  ['Herbs & spices', `${BROWSE}?q=herbs`],
  ['Chilled', `${BROWSE}?q=chilled`],
  ['Baking', `${BROWSE}?q=baking`],
  ['Frozen', `${BROWSE}?q=frozen`],
  ['Sauces', `${BROWSE}?q=sauces`],
  ['Basket (0)', `${FIXTURES}/shop/cart`],
] as const;

const PRODUCT_LINKS = [
  ['Pico Explorer Board', `${INTEL}/product/pico`],
  ['Temperature Sensor', `${INTEL}/product/sensor`],
  ['OLED Display 128x64', `${INTEL}/product/display`],
  ['USB-C Cable 1m', `${INTEL}/product/cable`],
] as const;

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.addInitScript(() => { try { localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ } });
});
test.setTimeout(180_000);

function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  const ignored = /Failed to read the 'localStorage'|document is sandboxed|Blocked script execution|Access is denied|Failed to load resource|net::|favicon/i;
  page.on('pageerror', (err) => { if (!ignored.test(err.message)) errors.push(err.message); });
  page.on('console', (msg) => { if (msg.type() === 'error' && !ignored.test(msg.text())) errors.push(msg.text()); });
  return errors;
}

const formsOf = async (page: Page): Promise<any[]> => (await state(page)).forms ?? [];
const findForm = async (page: Page, needle: string): Promise<any> => {
  const found = (await formsOf(page)).find((form: any) => String(form.label).toLowerCase().includes(needle.toLowerCase()));
  if (!found) throw new Error(`No form ${needle}; have ${(await formsOf(page)).map((form: any) => form.label).join(' | ')}`);
  return found;
};
const controlOf = (form: any, nameOrLabel: string): any => {
  const found = form.controls.find((control: any) => control.name === nameOrLabel || control.label === nameOrLabel || String(control.label).toLowerCase().includes(nameOrLabel.toLowerCase()));
  if (!found) throw new Error(`No control ${nameOrLabel} in ${form.label}; have ${form.controls.map((control: any) => `${control.name ?? ''}/${control.label}`).join(', ')}`);
  return found;
};
const activateControl = async (page: Page, formId: string, controlId: string, optionIndex?: number): Promise<void> => {
  const aimed = await page.evaluate(([f, c, o]) => (window as any).__vrb.aimAtFormControl(f, c, o), [formId, controlId, optionIndex] as [string, string, number | undefined]);
  expect(aimed, `could not aim at ${formId}/${controlId}`).toBeTruthy();
  await activateAndSettle(page);
};
const posterText = (room: any): string => (room?.posters ?? []).map((poster: any) => poster.text ?? '').join(' ');
const actionableLinks = (room: any, hatches: any[] = []) => [
  ...(room?.doors ?? []).filter((door: any) => door.href).map((door: any) => ({ kind: 'door', label: door.label as string, href: door.href as string })),
  ...(hatches ?? []).map((hatch: any) => ({ kind: 'hatch', label: hatch.label as string, href: hatch.href as string })),
  ...(room?.posters ?? []).flatMap((poster: any) => (poster.hotspots ?? []).filter((hotspot: any) => hotspot.href).map((hotspot: any) => ({ kind: 'hotspot', label: (hotspot.label ?? hotspot.text ?? hotspot.href) as string, href: hotspot.href as string }))),
];
const hideReticle = async (page: Page): Promise<void> => { await page.evaluate(() => (window as any).__vrb.setReticleHidden(true)); };
const restPointer = async (page: Page): Promise<void> => { await page.mouse.move(1, 1); await page.waitForTimeout(150); };

function withinPoster(poster: any, hatch: any): boolean {
  if (Math.abs(Math.sin(poster.rotationY)) > 0.5) {
    return Math.abs(hatch.x - poster.x) < 0.45 && Math.abs(hatch.z - poster.z) <= poster.widthM / 2 + 0.30;
  }
  return Math.abs(hatch.z - poster.z) < 0.45 && Math.abs(hatch.x - poster.x) <= poster.widthM / 2 + 0.30;
}

function staySnapshot(s: any) {
  return {
    location: s.location,
    depth: s.depth,
    busy: s.busy,
    pose: s.pose,
    room: s.room && {
      index: s.room.index,
      width: s.room.width,
      length: s.room.length,
      doors: s.room.doors.map((door: any) => [door.kind, door.label, door.href, door.pager]),
      posters: s.room.posters.map((poster: any) => [poster.text, poster.widthM, poster.heightM, poster.x, poster.y, poster.z, poster.rotationY, poster.forms]),
    },
    hatches: s.hatches.map((hatch: any) => [hatch.label, hatch.href, hatch.x, hatch.y, hatch.z, hatch.rotationY]),
  };
}

test('Home app entry room: diverse nav doors, entrance overflow board, product and fragment content', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Fieldfare Market', url: INTEL }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  const home = await state(page);
  expect(home.room?.index).toBe(0);
  expect(home.rooms).toBe(1);
  const doors = home.room.doors.filter((door: any) => door.kind === 'link');
  expect(doors.map((door: any) => [door.label, door.href])).toEqual(CATEGORY_DOORS.map(([label, href]) => [label, href]));
  expect(doors).toHaveLength(8);
  const nav = home.site.links.filter((link: any) => link.role === 'nav');
  expect(nav.length).toBeGreaterThan(8);
  const groupOf = (href: string) => nav.find((link: any) => link.href === href)?.group;
  expect(doors.map((door: any) => groupOf(door.href))).toEqual(CATEGORY_DOORS.map(([, , group]) => group));
  expect(new Set(doors.slice(0, 3).map((door: any) => groupOf(door.href)))).toEqual(new Set(['Food cupboard', 'Household', 'Fresh']));
  expect(doors.some((door: any) => /add to cart|account|checkout/i.test(door.label))).toBeFalsy();
  expect(doors.some((door: any) => /\/shop\/cart\/add|\/account|\/checkout/i.test(door.href))).toBeFalsy();

  const overflowHatches = home.hatches.filter((hatch: any) => OVERFLOW.some(([, href]) => href === hatch.href));
  expect(new Set(overflowHatches.map((hatch: any) => `${hatch.label}|${hatch.href}`))).toEqual(new Set(OVERFLOW.map(([label, href]) => `${label}|${href}`)));
  const boardPosterIndex = home.room.posters.findIndex((poster: any) => overflowHatches.filter((hatch: any) => withinPoster(poster, hatch)).length >= 12);
  expect(boardPosterIndex, 'the overflow board is in the first wall run, before the page content').toBe(0);
  const contentPosterIndex = home.room.posters.findIndex((poster: any) => /Good food|Trending now|USB-C Cable 1m/.test(poster.text ?? ''));
  expect(contentPosterIndex).toBeGreaterThan(0);
  const hatchPairs = actionableLinks(home.room, home.hatches);
  expect(hatchPairs.some(({ href }) => /\/shop\/cart\/add(?:[/?]|$)/i.test(href)), 'Add to Cart must not be an actionable door, hatch or hotspot').toBeFalsy();
  expect(hatchPairs.some(({ href, label }) => /\/account|\/checkout|\/shop\/intel\/member/i.test(href) || /\b(?:my account|account|checkout)\b/i.test(label)), 'account and checkout must not be actionable').toBeFalsy();
  expect(hatchPairs.some(({ href, label }) => href === `${FIXTURES}/shop/cart` && /Basket/.test(label)), 'a Basket view may remain available').toBeTruthy();
  expect(hatchPairs.some(({ href, label }) => href === PRODUCT_LINKS[3][1] && label === PRODUCT_LINKS[3][0]), 'product cards remain reachable links').toBeTruthy();
  expect(doors.some((door: any) => PRODUCT_LINKS.some(([, href]) => href === door.href))).toBeFalsy();
  for (const [label] of PRODUCT_LINKS) expect(hatchPairs.some((hatch) => hatch.label === label)).toBeTruthy();

  const posters = posterText(home.room);
  expect(posters).not.toContain('Loading…');
  expect(posters.match(/Loading…/g) ?? []).toHaveLength(0);
  expect(posters).toContain('Good food, right where you are');
  expect(posters).toContain('USB-C Cable 1m');
  expect(posters).toContain('$4.50');
  expect(posters).toContain('14 in stock');

  await hideReticle(page);
  await page.screenshot({ path: testInfo.outputPath('intel-home-entry.png'), fullPage: false });
  const board = home.room.posters[0];
  const normal = { x: Math.sin(board.rotationY), z: Math.cos(board.rotationY) };
  await page.evaluate(({ board, normal }) => {
    (window as any).__vrb.aim(board.x + normal.x * 3.4, board.z + normal.z * 3.4, [board.x, board.y, board.z]);
  }, { board, normal });
  await page.waitForTimeout(120);
  await page.screenshot({ path: testInfo.outputPath('intel-home-entrance-board.png'), fullPage: false });

  const beforeDepth = home.depth;
  await openRoomDoor(page, (door: any) => door.kind === 'link' && door.label === 'Tea & coffee');
  const results = await state(page);
  expect(results.site?.url).toBe(`${BROWSE}?q=tea`);
  expect(results.depth).toBe(beforeDepth + 1);
  expect(results.location.kind).toBe('site');
  expect(results.site?.title).toContain('Search results for tea');
  expect(posterText(results.room)).toMatch(/No results|0 results/i);
  expect(errors).toEqual([]);
});

test('Original thin Fieldfare fixture keeps the overflow board at the front of the first wall run', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Thin Fieldfare', url: `${INTEL}/thin` }], { awaitPreviews: false });
  await openHut(page, 0);
  const home = await state(page);
  const doors = home.room.doors.filter((door: any) => door.kind === 'link');
  expect(doors.map((door: any) => [door.label, door.href])).toEqual(CATEGORY_DOORS.map(([label, href]) => [label, href]));
  const overflowHatches = home.hatches.filter((hatch: any) => OVERFLOW.some(([, href]) => href === hatch.href));
  expect(new Set(overflowHatches.map((hatch: any) => `${hatch.label}|${hatch.href}`))).toEqual(new Set(OVERFLOW.map(([label, href]) => `${label}|${href}`)));
  const boardPosterIndex = home.room.posters.findIndex((poster: any) => overflowHatches.filter((hatch: any) => withinPoster(poster, hatch)).length >= 12);
  expect(boardPosterIndex).toBe(0);
  const contentPosterIndex = home.room.posters.findIndex((poster: any) => /Good food|Trending now/.test(poster.text ?? ''));
  expect(contentPosterIndex).toBeGreaterThan(0);
  expect(posterText(home.room)).not.toContain('Loading…');
  await hideReticle(page);
  await page.screenshot({ path: testInfo.outputPath('intel-thin-frontpage.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('Board hatch activation uses the real ray and opens that overflow link', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Fieldfare Market', url: INTEL }], { awaitPreviews: false });
  await openHut(page, 0);
  const home = await state(page);
  const hatch = home.hatches.find((candidate: any) => candidate.href === `${BROWSE}?q=vegetables` && candidate.label === 'Vegetables');
  expect(hatch).toBeTruthy();
  const beforeDepth = home.depth;
  await page.evaluate((h: any) => {
    const nx = Math.sin(h.rotationY); const nz = Math.cos(h.rotationY);
    (window as any).__vrb.aim(h.x + nx * 1.8, h.z + nz * 1.8, [h.x, h.y, h.z]);
  }, hatch);
  await activateAndSettle(page);
  const after = await state(page);
  expect(after.site?.url).toBe(`${BROWSE}?q=vegetables`);
  expect(after.depth).toBe(beforeDepth + 1);
  expect(after.site?.title).toContain('Search results for vegetables');
  expect(errors).toEqual([]);
});

test('Search flow: hidden system field typing, one HUD key edit, HUD Enter into one results cabin', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Fieldfare Market', url: INTEL }], { awaitPreviews: false, development: false });
  await openHut(page, 0);
  const before = await state(page);
  expect(before.development.enabled).toBe(false);
  expect(before.hud.originalPage).toBeUndefined();
  expect(before.hud.decisions).toBeUndefined();
  expect(before.room.posters.every((poster: any) => !(poster.forms ?? []).includes('f1')), 'a fitting GET search is on the podium, not a wall poster').toBeTruthy();
  const form = await findForm(page, 'Search Fieldfare Market');
  const q = controlOf(form, 'q');
  await activateControl(page, form.id, q.id);
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  await expect(page.locator('#help')).toBeHidden();
  await expect(page.locator('#hud-keyboard-field')).toHaveText('Search products');
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.id)).toBe('form-entry');
  expect(await page.locator('#form-entry').inputValue()).toBe('');
  expect((await state(page)).hudKeyboard).toMatchObject({ visible: true, formId: form.id, controlId: q.id, value: '', caret: 0, layer: 'letters', fieldLabel: 'Search products' });
  await page.keyboard.type('Cabl');
  await expect(page.locator('#form-entry')).toHaveValue('Cabl');
  await expect(page.locator('#hud-keyboard-value')).toHaveText('Cabl');
  expect((await state(page)).hudKeyboard).toMatchObject({ value: 'Cabl', caret: 4 });
  expect(controlOf((await formsOf(page)).find((candidate: any) => candidate.id === form.id), 'q').value).toBe('Cabl');
  await page.locator('.keyboard-character[data-action="e"]').click();
  await expect(page.locator('#form-entry')).toHaveValue('Cable');
  await expect(page.locator('#hud-keyboard-value')).toHaveText('Cable');
  await expect(page.locator('#form-entry')).toBeFocused();
  expect((await state(page)).hudKeyboard).toMatchObject({ value: 'Cable', caret: 5, layer: 'letters' });
  expect(controlOf((await formsOf(page)).find((candidate: any) => candidate.id === form.id), 'q').value).toBe('Cable');
  await hideReticle(page);
  await page.screenshot({ path: testInfo.outputPath('intel-hud-keyboard-cable.png'), fullPage: false });
  expect((await state(page)).location.url).toBe(INTEL);
  expect((await state(page)).depth).toBe(before.depth);
  await page.locator('.keyboard-enter').click();
  await waitIdle(page);
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 20_000 }).toContain('q=Cable');
  const after = await state(page);
  expect(after.depth).toBe(before.depth + 1);
  expect(after.location.kind).toBe('site');
  expect(after.site?.title).toBe('Search results for Cable | Fieldfare Market fixture');
  expect(after.room.index).toBe(0);
  expect(posterText(after.room)).toContain('1 result');
  expect(posterText(after.room)).toContain('USB-C Cable 1m');
  expect(posterText(after.room)).toContain('$4.50');
  expect(posterText(after.room)).toContain('14 in stock');
  expect(after.room.posters.some((poster: any) => (poster.forms ?? []).length > 0), 'the detail-rich results search is a wall panel').toBeTruthy();
  expect(after.room).not.toEqual(before.room);
  expect((await state(page)).hudKeyboard.visible).toBe(false);
  await expect(page.locator('#hud-keyboard')).toBeHidden();
  await expect(page.locator('#form-entry')).not.toBeFocused();
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.id ?? '')).not.toBe('form-entry');
  const resultForm = (after.forms ?? []).find((candidate: any) => candidate.name === undefined && String(candidate.label).includes('Search'));
  expect(resultForm ? controlOf(resultForm, 'q').value : controlOf((after.forms ?? [])[0], 'q').value).toBe('Cable');
  expect(resultForm?.runtime?.focus).toBeFalsy();
  await hideReticle(page);
  await restPointer(page);
  await page.screenshot({ path: testInfo.outputPath('intel-results-room.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('Filter-rich results page stays a hoisted wall panel; ray toggles filters; real Search submission narrows products', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Browse', url: BROWSE }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  const before = await state(page);
  const form = await findForm(page, 'Search Fieldfare Market');
  const panel = before.room.posters.find((poster: any) => (poster.forms ?? []).includes(form.id));
  expect(panel, 'the too-dense GET search remains on an entrance wall poster').toBeTruthy();
  expect(panel.widthM).toBeGreaterThan(1.4);
  expect(panel.heightM).toBeGreaterThan(1.4);
  expect(panel.text).toContain('Browse all products');
  const hotspotLabels = panel.formHotspots.map((spot: any) => spot.label);
  expect(hotspotLabels).toEqual(expect.arrayContaining(['Search products', 'Food cupboard', 'Household', 'Fresh', 'In stock only', 'Any price', 'Under $5', 'Under $10', 'Relevance', 'Price: low to high', 'Search']));
  const board = before.room.posters.find((poster: any) => poster !== panel && before.hatches.filter((hatch: any) => OVERFLOW.some(([, href]) => href === hatch.href) && withinPoster(poster, hatch)).length >= 12);
  expect(board, 'the menu overflow board follows the hoisted search on the opening wall run').toBeTruthy();
  expect(before.room.posters.indexOf(panel), 'hoisted search precedes the board, not merely the plan').toBeLessThan(before.room.posters.indexOf(board));
  expect(before.room.posters.some((poster: any) => /4 results/.test(poster.text ?? ''))).toBeTruthy();
  expect(before.forms.find((candidate: any) => candidate.id === form.id)?.label).toContain('Search Fieldfare Market');

  await clickHud(page, 'decisions');
  const decisions = page.locator('#development-decisions-content');
  await expect(decisions).toContainText('[search] Search Fieldfare Market — hoist:');
  await expect(decisions).toContainText('[podium] Search Fieldfare Market — wall:');
  await expect(decisions).toContainText('below the 95% readable minimum');
  const wallScale = (await decisions.textContent())?.match(/render at (\d+)% on the podium/)?.[1];
  expect(Number(wallScale)).toBeLessThan(95);
  await expect(decisions).toContainText('Podium form: none; forms are shown on posters rather than the podium.');
  await expect(decisions).toContainText('Navigation overflow — entrance board:');
  await clickHud(page, 'decisions');
  await expect(page.locator('#development-panel')).toBeHidden();

  await hideReticle(page);
  await page.screenshot({ path: testInfo.outputPath('intel-filter-panel-before.png'), fullPage: false });
  await activateControl(page, form.id, controlOf(form, 'inStock').id);
  expect(controlOf((await formsOf(page)).find((candidate: any) => candidate.id === form.id), 'inStock').checked).toBe(true);
  await expect(page.locator('#hud-keyboard')).toBeHidden();
  await activateControl(page, form.id, controlOf(form, 'maxPrice').id, 1);
  expect(controlOf((await formsOf(page)).find((candidate: any) => candidate.id === form.id), 'maxPrice').value).toEqual(['5']);
  await activateControl(page, form.id, controlOf(form, 'sort').id, 1);
  expect(controlOf((await formsOf(page)).find((candidate: any) => candidate.id === form.id), 'sort').value).toEqual(['price-asc']);
  expect((await state(page)).hudKeyboard.visible).toBe(false);
  await hideReticle(page);
  await page.screenshot({ path: testInfo.outputPath('intel-filter-panel-applied.png'), fullPage: false });
  const submittedForm = (await formsOf(page)).find((candidate: any) => candidate.id === form.id)!;
  const submit = submittedForm.controls.find((control: any) => control.buttonType === 'submit' || (control.label === 'Search' && control.type === 'button'))!;
  await activateControl(page, form.id, submit.id);
  await waitIdle(page);
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 20_000 }).toContain('inStock=1');
  const after = await state(page);
  const url = new URL(after.site.url);
  expect(url.pathname).toBe('/shop/intel/search');
  expect(url.searchParams.get('inStock')).toBe('1');
  expect(url.searchParams.get('maxPrice')).toBe('5');
  expect(url.searchParams.get('sort')).toBe('price-asc');
  expect(after.depth).toBe(before.depth + 1);
  expect(after.location.kind).toBe('site');
  expect(after.site?.title).toContain('Browse all products');
  expect(posterText(after.room)).toContain('1 result');
  expect(posterText(after.room)).toContain('USB-C Cable 1m');
  expect(posterText(after.room)).toContain('$4.50');
  expect(posterText(after.room)).not.toContain('Temperature Sensor');
  expect(posterText(after.room)).not.toContain('OLED Display 128x64');
  expect(posterText(after.room)).not.toContain('Pico Explorer Board');
  const resultForm = after.forms.find((candidate: any) => String(candidate.label).includes('Search Fieldfare Market'))!;
  expect(controlOf(resultForm, 'inStock').checked).toBe(true);
  expect(controlOf(resultForm, 'maxPrice').value).toEqual(['5']);
  expect(controlOf(resultForm, 'sort').value).toEqual(['price-asc']);
  expect(resultForm.runtime?.focus).toBeFalsy();
  const resultPanel = after.room.posters.find((poster: any) => (poster.forms ?? []).includes(resultForm.id));
  expect(resultPanel, 'results keep the detail-rich search on a wall panel').toBeTruthy();
  await hideReticle(page);
  await restPointer(page);
  await page.screenshot({ path: testInfo.outputPath('intel-results-wall-filters.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('Product page: POST Add wins the podium over hoisted Search; description, price, stock, image and links reach the room', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Cable', url: PRODUCT }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  await hideReticle(page);
  await page.screenshot({ path: testInfo.outputPath('intel-product-podium.png'), fullPage: false });
  await clickHud(page, 'decisions');
  const decisions = page.locator('#development-decisions-content');
  await expect(decisions).toContainText('[podium] Add USB-C Cable 1m to your basket — podium:');
  await expect(decisions).toContainText('The primary form fits one podium page');
  const scale = (await decisions.textContent())?.match(/face scale (\d+)%/)?.[1];
  expect(Number(scale)).toBeGreaterThanOrEqual(95);
  await expect(decisions).toContainText('[search] Search Fieldfare Market — hoist:');
  await expect(decisions).toContainText('the competing POST form kept the podium');
  await expect(decisions).toContainText('Podium form: Add USB-C Cable 1m to your basket');
  await clickHud(page, 'decisions');
  await expect(page.locator('#development-panel')).toBeHidden();

  const before = await state(page);
  const search = (await formsOf(page)).find((form: any) => form.label === 'Search Fieldfare Market')!;
  const add = (await formsOf(page)).find((form: any) => form.label === 'Add USB-C Cable 1m to your basket')!;
  expect(search.method).toBe('get');
  expect(add.method).toBe('post');
  expect(before.room.posters.some((poster: any) => (poster.forms ?? []).includes(search.id)), 'hoisted Search is a wall panel, not the podium').toBeTruthy();
  expect(before.room.posters.every((poster: any) => !(poster.forms ?? []).includes(add.id)), 'the single supported POST takes the podium instead').toBeTruthy();
  const posters = posterText(before.room);
  for (const fragment of ['USB-C Cable 1m', 'A sturdy cable for power and data.', '$4.50', '14 in stock', 'Details', 'Delivery and returns', 'Reviews', 'A sturdy cable for the cabin tests.']) expect(posters).toContain(fragment);
  const links = before.site.links as any[];
  expect(links.some((link: any) => link.href === BROWSE && /Back to results/.test(link.label))).toBeTruthy();
  expect(links.some((link: any) => link.href === `${BROWSE}?q=cable` && /More USB-C cables/.test(link.label))).toBeTruthy();
  const images = before.room.posters.flatMap((poster: any) => poster.images ?? []);
  expect(images.some((src: string) => decodeURIComponent(src).includes('/shop/img/cable.svg')), 'the product image reaches a poster').toBeTruthy();

  const qty = controlOf(add, 'Quantity');
  await activateControl(page, add.id, qty.id);
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.id)).toBe('form-entry');
  expect((await state(page)).hudKeyboard).toMatchObject({ visible: true, formId: add.id, controlId: qty.id, value: '1', caret: 1, fieldLabel: 'Quantity' });
  await page.locator('.keyboard-clear').click();
  expect(await page.locator('#form-entry').inputValue()).toBe('');
  await page.locator('.keyboard-character[data-action="2"]').click();
  await expect(page.locator('#form-entry')).toHaveValue('2');
  expect((await state(page)).hudKeyboard).toMatchObject({ value: '2', caret: 1 });
  expect(controlOf((await formsOf(page)).find((form: any) => form.id === add.id)!, 'Quantity').value).toBe('2');
  await expect(page.locator('#form-entry')).toHaveValue('2');
  expect((await state(page)).hudKeyboard.visible).toBe(true);
  const submit = add.controls.find((control: any) => /Add to Basket/i.test(control.label) || control.buttonType === 'submit')!;
  await activateControl(page, add.id, submit.id);
  await waitIdle(page);
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 20_000 }).toContain('/shop/cart');
  const basket = await state(page);
  expect(basket.depth).toBe(before.depth + 1);
  expect(basket.site?.title).toContain('Basket');
  const basketText = posterText(basket.room);
  expect(basketText).toContain('Your basket');
  expect(basketText).toContain('USB-C Cable 1m');
  expect(basketText).toContain('$4.50 × 2');
  expect(basketText).toContain('Total $9.00');
  expect(basket.room.posters.flatMap((poster: any) => poster.hotspots ?? []).some((spot: any) => /\/shop\/search$/.test(spot.href ?? '')) || basket.site.links.some((link: any) => /\/shop\/search$/.test(link.href))).toBeTruthy();
  await hideReticle(page);
  await restPointer(page);
  await page.screenshot({ path: testInfo.outputPath('intel-basket-after-add.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('Development mode: both actual HUD buttons; source panel is the real laid-out document; transparency is live', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Link checks', url: LINKS }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  const before = await state(page);
  expect(before.development.enabled).toBe(true);
  expect(before.hud.originalPage).toBe(true);
  expect(before.hud.decisions).toBe(true);
  expect(before.hudShown.originalPage).toBe(true);
  expect(before.hudShown.decisions).toBe(true);
  for (const id of ['originalPage', 'decisions']) {
    const point = await hudPoint(page, id);
    expect(Number.isFinite(point.x) && Number.isFinite(point.y)).toBe(true);
  }
  expect(await page.evaluate(() => (window as any).__vrb.activateHudButtonRay('originalPage'))).toBeTruthy();
  await expect(page.locator('#development-panel')).toBeVisible();
  expect((await state(page)).development.panel).toBe('originalPage');
  await expect(page.locator('#development-title')).toHaveText('Original page');
  const urls = (await page.locator('.development-urls').textContent()) ?? '';
  expect(urls).toContain(`Cabin URL: ${LINKS}`);
  expect(urls).toContain(`Final response URL: ${LINKS}`);
  const frameEl = page.locator('#development-original-frame');
  await expect(frameEl).toBeVisible();
  await expect(frameEl).toHaveAttribute('sandbox', 'allow-same-origin');
  await expect(frameEl).toHaveAttribute('title', /Original page, script-free: Basket, account and checkout links \| Fieldfare Market fixture/);
  expect(await frameEl.evaluate((frame) => getComputedStyle(frame).pointerEvents)).toBe('none');
  const frame = page.frameLocator('#development-original-frame');
  await expect(frame.locator('h1')).toHaveText('Link checks');
  await expect(frame.locator('h1')).toHaveCSS('color', 'rgb(12, 34, 56)');
  await expect(frame.locator('main p').first()).toContainText('Content links for the cabin tests');
  await expect(frame.locator('form[aria-label="Search Fieldfare Market"]')).toHaveCount(1);
  await expect(frame.locator('form[aria-label="Search Fieldfare Market"] button[type="submit"], form[aria-label="Search Fieldfare Market"] button')).toHaveCount(1);
  expect(await frame.locator('script').count()).toBe(0);
  expect(await page.evaluate(() => (window as any).__fieldfareScriptRan)).toBeUndefined();
  await hideReticle(page);
  await page.screenshot({ path: testInfo.outputPath('development-original-source.png'), fullPage: false });

  const panel = page.locator('#development-panel');
  const slider = page.locator('#development-transparency');
  const output = page.locator('#development-transparency-value');
  const alpha = async () => panel.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--development-panel-alpha'));
  const backgroundAlpha = async () => panel.evaluate((el) => {
    const match = getComputedStyle(el as HTMLElement).backgroundColor.match(/rgba?\(([^)]+)\)/);
    if (!match) return NaN;
    const parts = match[1].split(',').map((part) => Number(part.trim()));
    return parts.length === 4 ? parts[3] : 1;
  });
  expect(await slider.inputValue()).toBe('25');
  expect(await alpha()).toBe('0.75');
  await expect(output).toHaveText('25%');
  const sliderBox = await slider.boundingBox();
  const panelBox = await panel.boundingBox();
  expect(sliderBox).not.toBeNull(); expect(panelBox).not.toBeNull();
  expect(sliderBox!.width).toBeGreaterThan(sliderBox!.height * 3);
  expect(Math.abs((sliderBox!.x + sliderBox!.width / 2) - (panelBox!.x + panelBox!.width / 2))).toBeLessThan(3);
  await slider.click({ position: { x: sliderBox!.width * 0.9, y: sliderBox!.height / 2 } });
  const pointed = Number(await slider.inputValue());
  expect(pointed).toBeGreaterThan(70);
  expect(Number(await alpha())).toBeLessThan(0.31);
  expect(await backgroundAlpha()).toBeLessThan(0.31);
  await expect(output).toHaveText(`${pointed}%`);
  expect(await page.evaluate(() => (window as any).__vrb.activateHudButtonRay('decisions'))).toBeTruthy();
  await expect(page.locator('#development-title')).toHaveText('Rendering decisions');
  await expect(slider).toHaveValue(String(pointed));
  expect(Number(await alpha())).toBeLessThan(0.31);
  expect(await page.evaluate(() => (window as any).__vrb.activateHudButtonRay('originalPage'))).toBeTruthy();
  await expect(page.locator('#development-title')).toHaveText('Original page');
  await expect(slider).toHaveValue(String(pointed));
  expect(Number(await alpha())).toBeLessThan(0.31);
  await slider.focus();
  await page.keyboard.press('Home');
  expect(await slider.inputValue()).toBe('0');
  expect(await alpha()).toBe('1');
  expect(await backgroundAlpha()).toBe(1);
  expect((await state(page)).heldKeys).toEqual([]);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  expect(await slider.inputValue()).toBe('2');
  expect(await alpha()).toBe('0.98');
  expect((await state(page)).heldKeys).toEqual([]);
  await page.keyboard.press('End');
  expect(await slider.inputValue()).toBe('100');
  expect(await alpha()).toBe('0');
  expect(await backgroundAlpha()).toBe(0);
  await expect(output).toHaveText('100%');
  await expect(page.locator('#development-decisions-content')).toBeHidden();
  await hideReticle(page);
  await page.screenshot({ path: testInfo.outputPath('development-transparency-100.png'), fullPage: false });

  await slider.focus();
  await page.keyboard.press('Home');
  expect(await slider.inputValue()).toBe('0');
  await clickHud(page, 'decisions');
  await expect(page.locator('#development-title')).toHaveText('Rendering decisions');
  await expect(slider).toHaveValue('0');
  await hideReticle(page);
  await page.screenshot({ path: testInfo.outputPath('development-decisions.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('Development decisions: actual integrated plan, content filtering, and live form attention', async ({ page }) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Link checks', url: LINKS }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  await clickHud(page, 'decisions');
  const decisions = page.locator('#development-decisions-content');
  await expect(decisions).toContainText('Page');
  await expect(decisions).toContainText(`Cabin URL: ${LINKS}`);
  await expect(decisions).toContainText('Title: Basket, account and checkout links | Fieldfare Market fixture');
  await expect(decisions).toContainText('[navigation] Main navigation — door: Hanging 8 of 24 eligible doors');
  await expect(decisions).toContainText('within the 8-door room limit');
  await expect(decisions).toContainText('Category-diverse door order across 3 visible groups');
  await expect(decisions).toContainText('[navigation] Navigation overflow — overflow: 16 eligible links');
  await expect(decisions).toContainText('Navigation overflow — entrance board: 16 eligible links beyond the door limit are placed on an entrance-adjacent board at the start of the first wall run, not after the page’s other content.');
  await expect(decisions).toContainText('[search] Search Fieldfare Market — hoist:');
  await expect(decisions).toContainText('[podium] Search Fieldfare Market — podium:');
  await expect(decisions).toContainText('face scale');
  await expect(decisions).toContainText('Trimmed links grid');
  await expect(decisions).toContainText('Add to Cart');
  await expect(decisions).toContainText('Account');
  await expect(decisions).toContainText('Checkout');
  await expect(decisions).toContainText('and 1 more link');
  await expect(decisions).toContainText('keeping 3 content links on the board');
  await expect(decisions).toContainText('$4.50');
  await expect(decisions).toContainText('14 in stock');
  await expect(decisions).toContainText('Rooms: 1');
  await expect(decisions).toContainText('Podium form: Search Fieldfare Market');
  await expect(decisions).toContainText('Form attention and outcomes');
  await expect(decisions).toContainText('No form control has the room’s attention');
  await clickHud(page, 'decisions');
  await expect(page.locator('#development-panel')).toBeHidden();
  const linksRoom = await state(page);
  const linkActions = actionableLinks(linksRoom.room, linksRoom.hatches);
  expect(linkActions.some(({ href, label }) => /\/shop\/cart\/add(?:[/?]|$)/i.test(href) || /Add to Cart/i.test(label))).toBeFalsy();
  expect(linkActions.some(({ href, label }) => /\/intel\/account\?from=links|\/intel\/account$|\/intel\/member|\/intel\/checkout/i.test(href) || /My account|^Account$|Checkout/i.test(label))).toBeFalsy();
  expect(linkActions.some(({ label }) => label === 'Basket contents')).toBeTruthy();
  expect(linkActions.some(({ label }) => label === 'Cart contents')).toBeTruthy();
  expect(linkActions.some(({ label }) => label === 'USB-C Cable 1m')).toBeTruthy();
  await clickHud(page, 'decisions');
  const form = await findForm(page, 'Search Fieldfare Market');
  const q = controlOf(form, 'q');
  await activateControl(page, form.id, q.id);
  await expect(page.locator('#hud-keyboard')).toBeVisible();
  await expect(decisions).toContainText('Search Fieldfare Market: idle; focused: Search products');
  expect(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.id)).toBe('form-entry');
  expect(form.action).toBe('http://127.0.0.1:4610/shop/intel/search');
  expect(form.method).toBe('get');
  expect(errors).toEqual([]);
});

test('GET search submission returning an unreadable page stays in this cabin with the form and history', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Outcome', url: `${OUTCOME}/start?kind=spa` }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  const before = await state(page);
  const form = await findForm(page, 'Spa form');
  const q = controlOf(form, 'Query');
  await activateControl(page, form.id, q.id);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('HeldQuery');
  const submitter = form.controls.find((control: any) => control.buttonType === 'submit' || /Submit Spa form/i.test(control.label))!;
  const beforeSubmit = await state(page);
  await activateControl(page, form.id, submitter.id);
  await waitIdle(page);
  const after = await state(page);
  expect(after.location.url).toBe(before.location.url);
  expect(after.depth).toBe(before.depth);
  expect(staySnapshot(after).room).toEqual(staySnapshot(beforeSubmit).room);
  expect(staySnapshot(after).hatches).toEqual(staySnapshot(beforeSubmit).hatches);
  const submitted = after.forms.find((candidate: any) => candidate.id === form.id)!;
  expect(controlOf(submitted, 'Query').value).toBe('HeldQuery');
  expect(submitted.runtime.status).toBe('error');
  expect(submitted.runtime.message).toContain('didn’t provide readable results');
  expect(submitted.runtime.message).toContain('entries are still here');
  expect(after.message).toContain('didn’t provide readable results');
  expect(after.busy).toBe(false);
  await hideReticle(page);
  await restPointer(page);
  await page.screenshot({ path: testInfo.outputPath('intel-outcome-stay-spa.png'), fullPage: false });
  await clickHud(page, 'decisions');
  const decisions = page.locator('#development-decisions-content');
  await expect(decisions).toContainText('Spa form: error');
  await expect(decisions).toContainText('didn’t provide readable results');
  expect(errors).toEqual([]);
});

test('full SSR results with a noscript note still enter one new cabin', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Outcome', url: `${OUTCOME}/start?kind=mixed` }], { awaitPreviews: false });
  await openHut(page, 0);
  const before = await state(page);
  const form = await findForm(page, 'Mixed form');
  const q = controlOf(form, 'Query');
  await activateControl(page, form.id, q.id);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Cable');
  const submitter = form.controls.find((control: any) => control.buttonType === 'submit' || /Submit Mixed form/i.test(control.label))!;
  await activateControl(page, form.id, submitter.id);
  await waitIdle(page);
  await expect.poll(async () => (await state(page)).site?.url ?? '', { timeout: 20_000 }).toContain('/shop/outcome/mixed?');
  const after = await state(page);
  expect(after.depth).toBe(before.depth + 1);
  expect(after.location.kind).toBe('site');
  expect(after.site?.title).toContain('Search results for Cable');
  expect(posterText(after.room)).toContain('1 product for');
  expect(posterText(after.room)).toContain('Cable');
  expect(posterText(after.room)).toContain('Please enable JavaScript to use this site.');
  expect(after.busy).toBe(false);
  await hideReticle(page);
  await restPointer(page);
  await page.screenshot({ path: testInfo.outputPath('intel-outcome-noscript-enter.png'), fullPage: false });
  expect(errors).toEqual([]);
});

test('unchanged SSR for another query is not accepted as a new results cabin', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  await openApp(page, [{ title: 'Outcome', url: `${OUTCOME}/start?kind=same` }], { awaitPreviews: false, development: true });
  await openHut(page, 0);
  const before = await state(page);
  const form = await findForm(page, 'Same form');
  const q = controlOf(form, 'Query');
  await activateControl(page, form.id, q.id);
  await page.keyboard.press('Control+a');
  await page.keyboard.type('ChangedQuery');
  const beforeSubmit = await state(page);
  const submitter = form.controls.find((control: any) => control.buttonType === 'submit' || /Submit Same form/i.test(control.label))!;
  await activateControl(page, form.id, submitter.id);
  await waitIdle(page);
  const after = await state(page);
  expect(after.location.url).toBe(before.location.url);
  expect(after.depth).toBe(before.depth);
  expect(staySnapshot(after).room).toEqual(staySnapshot(beforeSubmit).room);
  expect(staySnapshot(after).hatches).toEqual(staySnapshot(beforeSubmit).hatches);
  const submitted = after.forms.find((candidate: any) => candidate.id === form.id)!;
  expect(controlOf(submitted, 'Query').value).toBe('ChangedQuery');
  expect(submitted.runtime.status).toBe('error');
  expect(submitted.runtime.message).toBe('The site returned the same page for this request. No new results or content were shown; your entries are still here.');
  expect(after.message).toBe(submitted.runtime.message);
  expect(after.busy).toBe(false);
  await hideReticle(page);
  await restPointer(page);
  await page.screenshot({ path: testInfo.outputPath('intel-outcome-unchanged-same.png'), fullPage: false });
  await clickHud(page, 'decisions');
  const decisions = page.locator('#development-decisions-content');
  await expect(decisions).toContainText('Same form: error');
  await expect(decisions).toContainText('The site returned the same page for this request.');
  expect(errors).toEqual([]);
});
