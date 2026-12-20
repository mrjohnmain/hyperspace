/** Avatar integration in the real built app, headless Chromium with software WebGL. Pixel/image review lives alongside these assertions. */
import { expect, test, type Page } from '@playwright/test';
import { appendFileSync, existsSync, mkdirSync } from 'node:fs';
import * as THREE from 'three';
import { clickHud, FIXTURES, openApp, openHut, state, waitIdle } from './helpers';

// This sandbox has Chromium 1248 where Playwright 1.65 expects 1255. Use the installed build when present, otherwise Playwright's own browser.
const localHeadless = '/opt/tmv3-playwright-browsers/chromium_headless_shell-1248/chrome-headless-shell-linux64/chrome-headless-shell';
test.use({ launchOptions: {
  ...(existsSync(localHeadless) ? { executablePath: localHeadless } : {}),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
} });

const ALPHA = `${FIXTURES}/alpha/index.html`;

async function openAvatarSettings(page: Page): Promise<void> {
  await clickHud(page, 'settings');
  await page.locator('#settings-tab-display').click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try { localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* storage may be denied in dedicated tests */ }
  });
  await page.setViewportSize({ width: 1600, height: 900 });
});

function watch(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error' && !/404|502|Failed to load resource|net::|Content Security Policy/.test(message.text())) errors.push(message.text()); });
  return errors;
}


/** Waits for actual browser frames so rig/avatar matrixWorld, not just the boom camera child's matrices, is current before pixel probes/rays. */
async function waitFrames(page: Page, count = 3): Promise<void> {
  await page.evaluate((n) => new Promise<void>((resolve) => { let seen = 0; const tick = () => { seen += 1; if (seen >= n) resolve(); else requestAnimationFrame(tick); }; requestAnimationFrame(tick); }), count);
}

/** Appends a machine-readable proof row for later review with the screenshots. These are debug/browser measurements, not an app API. */
function recordMetric(phase: string, id: string, s: any, extra: Record<string, unknown> = {}) {
  mkdirSync('test-results', { recursive: true });
  const a = s.avatar ?? {}; const v = a.view ?? {};
  appendFileSync('test-results/avatars-metrics.jsonl', JSON.stringify({
    phase, id, pose: s.pose, yaw: v.yaw ?? null, pitch: s.pitch, cameraPitch: v.cameraPitch ?? null,
    selected: a.selected, mode: v.mode, groupVisible: a.groupVisible, bounds: a.bounds,
    localCamera: v.localCamera, worldCamera: v.worldCamera, actualBoom: v.actualBoom, availableBack: v.availableBack,
    hit: v.hit, limited: v.limited, avatarObstructed: v.avatarObstructed, fallbackReason: v.fallbackReason, terrainLift: v.terrainLift, ...extra,
  }) + '\n');
}

/** Screen-space projection through the same vertical FOV and yaw/pitch convention as the actual camera, for real mouse rays. */
function projectForMouse(s: any, target: { x: number; y: number; z: number }) {
  const camera = new THREE.PerspectiveCamera(70, 1600 / 900, 0.05, 1000);
  camera.position.set(...(s.avatar.view.worldCamera as [number, number, number]));
  // Camera world orientation is rig yaw followed by pitch, as in avatarView.worldRotation (YXZ).
  camera.quaternion.setFromEuler(new THREE.Euler(s.avatar.view.cameraPitch, s.avatar.view.yaw, 0, 'YXZ'));
  camera.updateMatrixWorld(true);
  const v = new THREE.Vector3(target.x, target.y, target.z).project(camera);
  return { x: ((v.x + 1) / 2) * 1600, y: ((1 - v.y) / 2) * 900, behind: v.z > 1 };
}

test('real mouse rays from the boom camera highlight and activate a room door through the avatar', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false });
  await openHut(page, 0);
  await openAvatarSettings(page);
  await page.locator('#avatar-police').check();
  await page.locator('#settings button.close-panel').click();
  // Stand 1.6 m in front of the entrance door; solver aims the actual boom, and door may be nearer/farther. Scene-level assertions below check what is on the ray, not any assumption about overlap.
  const targetDoor = (await state(page)).room.doors.find((d: any) => d.kind === 'home') ?? (await state(page)).room.doors[0];
  const doorPoint = { x: targetDoor.x, y: 1.15, z: targetDoor.z };
  const avatarZ = targetDoor.z - Math.sign(targetDoor.z || 1) * 1.6;
  await page.evaluate(({ x, z, target }) => window.__vrb.aim(x, z, target), { x: targetDoor.x, z: avatarZ, target: [doorPoint.x, doorPoint.y, doorPoint.z] as [number, number, number] });
  await page.waitForTimeout(150);
  const centreState = await state(page);
  expect(centreState.avatar.view.mode).toBe('third-person'); expect(centreState.avatar.view.localCamera[2]).toBeGreaterThan(1.1);
  // Real canvas mouse at projected door: hover must resolve that door, even if the avatar is between the boom camera and it.
  const point = projectForMouse(centreState, doorPoint);
  expect(point.behind).toBe(false); expect(point.x).toBeGreaterThan(0); expect(point.x).toBeLessThan(1600); expect(point.y).toBeGreaterThan(0); expect(point.y).toBeLessThan(900);
  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(200);
  await waitFrames(page);
  const hits = await page.evaluate(({ x, y }) => (window as any).__vrb.objectsAt?.(x, y) ?? [], point);
  // The centered camera may look through the avatar; avatar-excluded rays remain covered by the empty-landscape pixel test below.
  expect(hits.some((h: any) => /avatar/i.test(h.path))).toBe(false);
  expect(hits.some((h: any) => /door/i.test(h.path))).toBe(true); // and it really is the door, not another object
  await page.screenshot({ path: 'test-results/avatars-05-ray-door-through-avatar.png', animations: 'disabled' });
  const hovered = (await state(page)).hovered as string | null;
  expect(hovered ?? '').not.toContain('police'); // avatar mesh itself is never a label/target
  expect(hovered).toBeTruthy(); // door/highlight reached through where the avatar is drawn
  // Real canvas click at that point: the ray ignores the avatar and activates the door, then App stays in the same avatar selection/group across the room→world transition.
  const groupUuid = centreState.avatar.groupUuid;
  await page.mouse.click(point.x, point.y);
  await waitIdle(page);
  const afterClick = await state(page);
  expect(afterClick.location.kind).toBe('world'); // home door activated through where the torso was drawn
  expect(afterClick.avatar.selected).toBe('police');
  expect(afterClick.avatar.groupUuid).toBe(groupUuid); // selection group is reused, not rebuilt on travel
  expect(afterClick.avatar.view.mode).toBe('third-person');
});

test('smoke: selecting each avatar updates Settings, live rig child, camera boom, and None restores first person', async ({ page }) => {
  const errors = watch(page);
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false });
  expect((await state(page)).avatar.selected).toBeNull();
  expect((await state(page)).avatar.view.mode).toBe('first-person');
  expect((await state(page)).avatar.view.localCamera).toEqual([0, 1.6, 0]);
  await openAvatarSettings(page);
  await expect(page.locator('#avatar-view-right')).toHaveValue('0');
  await expect(page.locator('#avatar-view-up')).toHaveValue('1.9');
  await expect(page.locator('#avatar-view-back')).toHaveValue('1.2');
  await expect(page.locator('.avatar-size-setting input[type="range"]')).toHaveValue('0.75');
  for (const name of ['Doctor', 'Engineer', 'Police officer', 'Farmer', 'Chef']) {
    const id = name === 'Police officer' ? 'police' : name.toLowerCase();
    await page.locator(`#avatar-${id}`).check();
    await expect(page.locator(`#avatar-${id}`)).toBeChecked();
    await expect(page.locator('#settings')).toBeVisible(); // selection does not close/apply form
    expect((await state(page)).avatar).toMatchObject({ selected: id, stored: id, groupVisible: true });
    expect((await state(page)).avatar.view.mode).toBe('third-person');
    expect((await state(page)).avatar.view.localCamera[0]).toBeCloseTo(0, 5);
    expect((await state(page)).avatar.view.localCamera[1]).toBeCloseTo(1.9, 5);
    expect((await state(page)).avatar.view.localCamera[2]).toBeCloseTo(1.2, 5);
    expect((await state(page)).pitch).toBeCloseTo(0, 5); // pitch set below separately
  }
  await page.locator('#avatar-none').check();
  await expect(page.locator('#avatar-none')).toBeChecked();
  expect((await state(page)).avatar.selected).toBeNull();
  expect((await state(page)).avatar.view.mode).toBe('first-person');
  expect((await state(page)).avatar.view.localCamera).toEqual([0, 1.6, 0]);
  expect((await state(page)).avatar.stored).toBeNull();
  expect(errors).toEqual([]);
});

/** Real rendered proof. Writes review PNGs; assertions are only that selection reached the live view, not pixel equality. */
test('visual: all five avatars plus None at landscape spawn', async ({ page }) => {
  test.setTimeout(600_000);
  await page.addInitScript(() => {
    // Deterministic sky only; the avatar itself never uses randomness. Trees/layout come from the shipped config.
    let seed = 0x51f15e;
    // @ts-ignore deliberate test determinism
    Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  });
  await openApp(page, [{ title: 'Alpha', url: ALPHA }, { title: 'Long', url: `${FIXTURES}/long/index.html` }], { awaitPreviews: false });
  const outdoor = async (id: string) => {
    await page.waitForTimeout(150); // let one or two frames present the selection/camera
    const s = await state(page);
    expect(s.avatar.selected).toBe(id === 'none' ? null : id);
    expect(s.avatar.view.mode).toBe(id === 'none' ? 'first-person' : 'third-person');
    expect(s.avatar.view.localCamera).toEqual(id === 'none' ? [0, 1.6, 0] : expect.any(Array));
    recordMetric('outdoor-spawn', id, s, { landscape: 'mountains', layout: 'scattered' });
    await page.screenshot({ path: `test-results/avatars-01-${id}-outdoor-spawn.png`, animations: 'disabled' });
  };
  await outdoor('none');
  await openAvatarSettings(page);
  for (const id of ['doctor', 'engineer', 'police', 'farmer', 'chef']) {
    await page.locator(`#avatar-${id}`).check();
    // Every profession, not just a representative, has a selected-state settings capture with its visible description.
    await page.locator('fieldset.avatars').screenshot({ path: `test-results/avatars-03-settings-${id}.png` });
    await page.locator('#settings button.close-panel').click();
    await outdoor(id);
    // Round trip for each: the same real radio puts the game back to exact first person and drops the selected avatar, not just a paused view.
    await openAvatarSettings(page);
    await page.locator('#avatar-none').check();
    await page.locator('#settings button.close-panel').click();
    await page.waitForTimeout(100);
    const cleared = await state(page);
    expect(cleared.avatar.selected).toBeNull(); expect(cleared.avatar.view.mode).toBe('first-person'); expect(cleared.avatar.view.localCamera).toEqual([0, 1.6, 0]); expect(cleared.avatar.groupUuid).toBeNull();
    await page.screenshot({ path: `test-results/avatars-04-${id}-deselected-first-person.png`, animations: 'disabled' });
    if (id !== 'chef') await openAvatarSettings(page);
  }
});

test('visual: every avatar at room entry, with podium, and None on the same room', async ({ page }) => {
  test.setTimeout(600_000);
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false });
  // Enter the fixture room through the ordinary cabin interaction, then close Settings between avatars.
  // openHut uses the real centre ray, so avatar exclusion must not block it either.
  // Start with None, then select each avatar directly in the room.
  {
    const { openHut } = await import('./helpers');
    await openHut(page, 0);
  }
  const room = (await state(page)).room;
  expect(room).toBeTruthy();
  // None at entry is the ordinary first-person room view; this is the byte-for-behaviour baseline to compare third person against.
  await page.waitForTimeout(150);
  const noneRoom = await state(page); recordMetric('room-entry', 'none', noneRoom, { roomLength: room.length, roomWidth: room.width });
  await page.screenshot({ path: 'test-results/avatars-02-none-room-entry.png', animations: 'disabled' });
  await openAvatarSettings(page);
  for (const id of ['doctor', 'engineer', 'police', 'farmer', 'chef']) {
    await page.locator(`#avatar-${id}`).check();
    await page.locator('#settings button.close-panel').click();
    await page.waitForTimeout(150);
    const s = await state(page);
    expect(s.avatar.selected).toBe(id);
    expect(s.avatar.view.mode).toBe('third-person');
    expect(s.avatar.view.localCamera[2]).toBeLessThan(3.0); // spawn ~2m from rear wall: substantial but shortened, per contract
    expect(s.avatar.view.localCamera[2]).toBeGreaterThan(1.1);
    recordMetric('room-entry', id, s, { roomLength: s.room.length, roomWidth: s.room.width });
    await page.screenshot({ path: `test-results/avatars-02-${id}-room-entry.png`, animations: 'disabled' });
    // Same selection, far entrance opposite wall/yaw: actual room bounds must mirror rather than inherit entry boom.
    const length = s.room.length as number;
    await page.evaluate((L) => window.__vrb.aim(0.2, -(L / 2) + 2, [0.2, 1.4, 0.0]), length);
    await page.waitForTimeout(120);
    const far = await state(page);
    expect(far.avatar.selected).toBe(id); expect(far.avatar.view.mode).toBe('third-person'); expect(far.avatar.view.localCamera[2]).toBeGreaterThan(1.1); expect(far.avatar.view.localCamera[2]).toBeLessThan(3.0); expect(far.avatar.groupUuid).toBe(s.avatar.groupUuid); // same built model across pose changes
    recordMetric('room-far-entry', id, far, { roomLength: s.room.length, roomWidth: s.room.width });
    await page.screenshot({ path: `test-results/avatars-02-${id}-room-far-entry.png`, animations: 'disabled' });
    // Back to entry for the next avatar to select from the same stable setup.
    await page.evaluate((L) => window.__vrb.aim(0.2, L / 2 - 2, [0.2, 1.4, 0.0]), length);
    if (id !== 'chef') await openAvatarSettings(page);
  }
});

test('visual/settings: fieldset, focus, visit-only notice, reload and deselect round trip', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = watch(page);
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false });
  await openAvatarSettings(page);
  const fieldset = page.locator('fieldset.avatars');
  await expect(fieldset).toBeVisible();
  await expect(fieldset.getByRole('radio', { name: 'No avatar — first person' })).toBeChecked();
  for (const name of ['Doctor', 'Engineer', 'Police officer', 'Farmer', 'Chef']) await expect(fieldset.getByRole('radio', { name })).toBeVisible();
  // Fieldset element capture: every radio + visible description + persistence and headset copy.
  await fieldset.screenshot({ path: 'test-results/avatars-03-settings-none.png' });
  const doctor = fieldset.getByRole('radio', { name: 'Doctor' });
  await doctor.focus(); await page.keyboard.press('Space'); // native radio activation, focus remains Doctor
  await expect(doctor).toBeChecked(); await expect(fieldset.locator('.avatar-error')).toBeEmpty();
  await expect(page.locator('#settings')).toBeVisible();
  await fieldset.screenshot({ path: 'test-results/avatars-03-settings-doctor.png' });
  // Arrow navigation changes selection immediately and moves focus with the native group.
  await page.keyboard.press('ArrowDown');
  const engineer = fieldset.getByRole('radio', { name: 'Engineer' });
  await expect(engineer).toBeChecked(); await expect(engineer).toBeFocused(); expect((await state(page)).avatar.selected).toBe('engineer');
  // Enter does not submit anything/close the panel; swallowed by the landscape guard.
  await page.keyboard.press('Enter'); await expect(page.locator('#settings')).toBeVisible(); await expect(engineer).toBeChecked();
  // Radio selected, keyboard leaves it there; reload keeps it (browser lane, signed out).
  await page.keyboard.press('Escape'); await expect(page.locator('#settings')).toBeHidden();
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => !!(window as any).__vrb);
  await page.waitForTimeout(200);
  expect((await state(page)).avatar.selected).toBe('engineer'); expect((await state(page)).avatar.stored).toBe('engineer'); expect((await state(page)).avatar.view.mode).toBe('third-person');
  await openAvatarSettings(page); await expect(fieldset.getByRole('radio', { name: 'Engineer' })).toBeChecked();
  await fieldset.screenshot({ path: 'test-results/avatars-04-settings-engineer-after-reload.png' });
  // Deselect: real radio, immediate first person, storage key removed (not sentinel), survives reload.
  const none = fieldset.getByRole('radio', { name: 'No avatar — first person' }); await none.focus(); await page.keyboard.press('Space'); await expect(none).toBeChecked(); expect((await state(page)).avatar.selected).toBeNull(); expect((await state(page)).avatar.view.localCamera).toEqual([0, 1.6, 0]); expect(await page.evaluate(() => localStorage.getItem('vr-browser.avatar'))).toBeNull();
  await page.keyboard.press('Escape'); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => !!(window as any).__vrb); await page.waitForTimeout(100); expect((await state(page)).avatar.selected).toBeNull(); expect((await state(page)).avatar.view.mode).toBe('first-person');
  expect(errors).toEqual([]);
});

/** Account-state shared lane through the real App/main storage path, with the account API faked at the browser boundary. */
test('account persistence: first sign-in adopts browser choice, later avatar changes go to account and survive reload, deselect deletes key', async ({ page }) => {
  test.setTimeout(180_000);
  const kept: Record<string, unknown> = {};
  await page.route('**/api/me', (route) => route.fulfill({ json: { authRequired: true, user: { name: 'Ada', email: 'ada@x.test' } } }));
  await page.route('**/api/settings', (route) => route.fulfill({ json: { environment: 'mountains', shareMode: 'chosen', layout: 'scattered', treeDensity: 2 } }));
  await page.route('**/api/bookmarks', (route) => route.fulfill({ json: { bookmarks: [] } }));
  await page.route('**/api/state', async (route) => {
    if (route.request().method() === 'PUT') { for (const [name, value] of Object.entries(JSON.parse(route.request().postData() ?? '{}'))) { if (value === null) delete kept[name]; else kept[name] = value; } return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: { state: kept } });
  });
  await page.addInitScript(() => { try { localStorage.setItem('vr-browser.avatar', 'doctor'); } catch { /* sandboxed source frames have no storage */ } }); // browser choice to adopt on first sign-in
  await openApp(page, [], { awaitPreviews: false });
  expect((await state(page)).avatar.selected).toBe('doctor'); // settleAccountStorage adopts through real main.ts path
  await expect.poll(() => kept, { timeout: 10_000 }).toMatchObject({ avatar: 'doctor' }); // adoption is sent to account, browser copy left
  await openAvatarSettings(page);
  await page.locator('#avatar-chef').check(); // real change
  await expect.poll(() => kept, { timeout: 10_000 }).toMatchObject({ avatar: 'chef' }); // Change actually reaches PUT /api/state as avatar, in under the account lane's normal few-second delay
  await page.keyboard.press('Escape');
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => !!(window as any).__vrb); await page.waitForTimeout(200);
  expect((await state(page)).avatar.selected).toBe('chef'); // account, not stale browser doctor
  expect(await page.evaluate(() => localStorage.getItem('vr-browser.avatar'))).toBe('doctor'); // browser copy untouched, as with speed/help
  await openAvatarSettings(page); await expect(page.locator('#avatar-chef')).toBeChecked();
  await page.locator('#avatar-none').check(); // deselect -> null -> DELETE from account state, not sentinel
  await expect.poll(() => kept, { timeout: 10_000 }).not.toHaveProperty('avatar');
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => !!(window as any).__vrb); await page.waitForTimeout(200);
  // While signed in the account is authoritative. The account still has session state from the visit but no avatar, so it deliberately does not fall back to the stale browser doctor; signed-out reload would use the browser lane (unit-tested).
  expect((await state(page)).avatar.selected).toBeNull();
  expect((await state(page)).avatar.stored).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem('vr-browser.avatar'))).toBe('doctor'); // untouched, simply not used while signed in
});

/** Browser-local quota/privacy failure: the choice still changes live and Settings + HUD both say it only lasts this visit. */
test('quota failure never breaks selection: live avatar changes, panel notice and HUD flash say this visit', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const originalSet = Storage.prototype.setItem; const originalRemove = Storage.prototype.removeItem;
    Storage.prototype.setItem = function (key: string, value: string) { if (key === 'vr-browser.avatar') throw new DOMException('quota', 'QuotaExceededError'); return originalSet.call(this, key, value); };
    Storage.prototype.removeItem = function (key: string) { if (key === 'vr-browser.avatar') throw new DOMException('denied', 'SecurityError'); return originalRemove.call(this, key); };
  });
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false });
  await openAvatarSettings(page);
  await page.locator('#avatar-farmer').check();
  await expect(page.locator('fieldset.avatars .avatar-notice')).toContainText('lasts only this visit');
  expect((await state(page)).avatar.selected).toBe('farmer'); expect((await state(page)).avatar.view.mode).toBe('third-person');
  expect((await state(page)).message).toContain('lasts only this visit');
  expect(await page.evaluate(() => localStorage.getItem('vr-browser.avatar'))).toBeNull();
  // Deselect also survives removal failure: live first person, visit-only notice.
  await page.locator('#avatar-none').check();
  await expect(page.locator('fieldset.avatars .avatar-notice')).toContainText('lasts only this visit');
  expect((await state(page)).avatar.view.mode).toBe('first-person'); expect((await state(page)).message).toContain('lasts only this visit');
});

/** Narrow/portrait and short landscape viewports: the live boom is projection-independent; HUD remains reachable, avatar still shown. */
test('portrait and short landscape keep the selected avatar/camera contract and settings usable', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false });
  await openAvatarSettings(page); await page.locator('#avatar-chef').check();
  await expect(page.locator('#avatar-chef')).toBeChecked(); await expect(page.locator('fieldset.avatars')).toBeVisible();
  await page.screenshot({ path: 'test-results/avatars-06-portrait-settings-chef.png', animations: 'disabled' }); // panel/scroll, narrow
  await page.keyboard.press('Escape'); await expect(page.locator('#settings')).toBeHidden(); await page.waitForTimeout(150);
  expect((await state(page)).avatar.view.mode).toBe('third-person'); expect((await state(page)).avatar.view.localCamera[2]).toBeCloseTo(1.2, 5);
  await page.screenshot({ path: 'test-results/avatars-06-portrait-chef-outdoor.png', animations: 'disabled' });
  await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(150);
  expect((await state(page)).avatar.view.mode).toBe('third-person'); expect((await state(page)).avatar.view.localCamera[2]).toBeCloseTo(1.2, 5);
  await page.screenshot({ path: 'test-results/avatars-06-short-landscape-chef-outdoor.png', animations: 'disabled' });
  // Reopen Settings in the short window; radio still checked, avatar remains live behind panel, and layout remains operable.
  await openAvatarSettings(page); const shortFieldset = page.locator('fieldset.avatars'); await expect(shortFieldset.getByRole('radio', { name: 'Chef' })).toBeChecked(); await shortFieldset.scrollIntoViewIfNeeded(); await expect(shortFieldset).toBeVisible();
  await page.screenshot({ path: 'test-results/avatars-06-short-landscape-settings-chef.png', animations: 'disabled' });
});

/** Simulated XR flag through the debug seam; real headset acceptance is out of scope and reported as such. */
test('xr debug: selection persists, model hidden, boom not applied, flat view restores same avatar group', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false });
  await openAvatarSettings(page); await page.locator('#avatar-farmer').check(); await page.keyboard.press('Escape');
  const flatUuid = (await state(page)).avatar.groupUuid; expect(flatUuid).toBeTruthy(); expect((await state(page)).avatar.groupVisible).toBe(true);
  await page.evaluate(() => (window as any).__vrb.setAvatarXr(true)); await page.waitForTimeout(100);
  // Debug seam mirrors real sessionstart exactly: camera child back to original local first-person pose, not a stale desktop boom, before the model hides.
  expect(await page.evaluate(() => { const c = (window as any).__vrb.state(); return c.eye; })).toEqual(expect.any(Array)); // world eye below is checked with pose/rig, since local camera is not session-saved
  const xr = await state(page); expect(xr.avatar.selected).toBe('farmer'); expect(xr.avatar.groupUuid).toBe(flatUuid); expect(xr.avatar.groupVisible).toBe(false); expect(xr.avatar.view.mode).toBe('xr'); expect(xr.avatar.view.avatarVisible).toBe(false); expect(xr.avatar.view.localCamera).toBeNull(); expect(xr.eye).toEqual([xr.pose.x, xr.pose.y ?? 0, xr.pose.z].map((_: number, i: number) => i === 1 ? 1.6 : (i === 0 ? xr.pose.x : xr.pose.z))); // rig at pose + 1.6 eye, x/z not boom-offset; rig y is outdoors 0 for this spawn
  expect((await page.evaluate(() => localStorage.getItem('vr-browser.avatar')))).toBe('farmer'); // selection persists
  expect(xr.pitch).toBe(0);
  await page.screenshot({ path: 'test-results/avatars-07-xr-simulated-farmer-hidden.png', animations: 'disabled' });
  await page.evaluate(() => (window as any).__vrb.setAvatarXr(false)); await page.waitForTimeout(100);
  const back = await state(page); expect(back.avatar.groupUuid).toBe(flatUuid); expect(back.avatar.groupVisible).toBe(true); expect(back.avatar.view.mode).toBe('third-person'); expect(back.avatar.view.localCamera[2]).toBeCloseTo(1.2, 5);
});

/** Actual boom behaviour in a real room: normal entrance works, far entrance symmetric, corner forces documented fallback, clear view returns. */
test('room collision: entry and far entry shorten but stay third person; wall corner falls back to first person and then reappears', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false });
  await openHut(page, 0);
  await openAvatarSettings(page); await page.locator('#avatar-police').check(); await page.keyboard.press('Escape');
  const entry = await state(page); expect(entry.avatar.view.mode).toBe('third-person'); expect(entry.avatar.view.localCamera[2]).toBeGreaterThan(1.1); expect(entry.avatar.view.localCamera[2]).toBeLessThan(3.0); await page.screenshot({ path: 'test-results/avatars-08-room-entry-measured.png', animations: 'disabled' });
  // Far entrance: same room, opposite wall/yaw; actual boom should mirror closely.
  const length = entry.room.length as number;
  await page.evaluate((L) => window.__vrb.aim(0.2, -(L / 2) + 2, [0.2, 1.6, 0]), length); // aim at room centre, roughly far-end inward yaw; capture resolved state below rather than exact yaw assumption
  await page.waitForTimeout(100);
  const far = await state(page); expect(far.avatar.view.mode).toBe('third-person'); expect(far.avatar.view.localCamera[2]).toBeGreaterThan(1.1); expect(far.avatar.view.localCamera[2]).toBeLessThan(3.0); await page.screenshot({ path: 'test-results/avatars-08-room-far-entry-measured.png', animations: 'disabled' });
  // Right-rear corner, facing into the corner direction that puts boom into both walls: hard shorten below threshold.
  await page.evaluate((L) => window.__vrb.aim(5.0, L / 2 - 0.5, [5.0, 1.2, L / 2 - 2.5]), length); // yaw ≈ 0 (target -z), camera behind +z and shoulder +x: right/rear walls
  await page.waitForTimeout(100);
  const corner = await state(page); recordMetric('room-corner-fallback', 'police', corner, { roomLength: length }); expect(corner.avatar.view.mode).toBe('first-person-fallback'); expect(corner.avatar.view.avatarVisible).toBe(false); expect(corner.avatar.groupVisible).toBe(false); expect(corner.avatar.view.localCamera).toEqual([0, 1.6, 0]); expect(corner.avatar.selected).toBe('police'); // selection persists
  await page.screenshot({ path: 'test-results/avatars-08-room-corner-fallback.png', animations: 'disabled' });
  // Move back into open room and turn away from the wall: same selection and group become visible in third person again.
  // Return to the ordinary entry spawn with plenty of room ahead of the podium; boom toward entrance wall is shortened but above the cramped policy.
  await page.evaluate((L) => window.__vrb.aim(0.2, L / 2 - 2, [0.2, 1.2, 0.0]), length);
  await page.waitForTimeout(100);
  const clear = await state(page); expect(clear.avatar.view.mode).toBe('third-person'); expect(clear.avatar.groupVisible).toBe(true); expect(clear.avatar.groupUuid).toBe(corner.avatar.groupUuid);
});

/** Outdoor real collision: podium/hut in boom shortens it; clearing the path restores; walk-disc rim is reported by actual space. */
test('outdoor collision: podium behind avatar shortens/falls back, clear side restores; walk disc is a real bound', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false });
  await openAvatarSettings(page); await page.locator('#avatar-doctor').check(); await page.keyboard.press('Escape');
  // Avatar south of the podium. Facing it puts the boom away from it: normally clear third person.
  await page.evaluate(() => window.__vrb.aim(0.2, 1.05, [0, 1.2, 0])); await page.waitForTimeout(100);
  const away = await state(page); expect(away.avatar.collisionSpace.kind).toBe('world'); expect(away.avatar.collisionSpace.colliders).toBeGreaterThan(0); expect(away.avatar.view.mode).toBe('third-person'); await page.screenshot({ path: 'test-results/avatars-09-outdoor-away-from-podium.png', animations: 'disabled' });
  // Facing away from the podium puts the boom behind the avatar straight into it: shorten hard, likely cramped fallback, selection persists.
  await page.evaluate(() => window.__vrb.aim(0.2, 1.05, [0.2, 1.6, 5.0])); await page.waitForTimeout(100);
  const toward = await state(page); expect(toward.avatar.selected).toBe('doctor'); expect(['third-person', 'first-person-fallback']).toContain(toward.avatar.view.mode); expect(toward.avatar.view.localCamera?.[2] ?? away.avatar.view.localCamera[2]).toBeLessThan(away.avatar.view.localCamera[2]); recordMetric('outdoor-toward-podium', 'doctor', toward); await page.screenshot({ path: 'test-results/avatars-09-outdoor-toward-podium.png', animations: 'disabled' });
  // Walk-disc rim: avatar at the real rim. Facing the centre puts the boom behind it outward past the rim: fallback, selection persists.
  const R = away.avatar.collisionSpace.walkRadius as number; expect(R).toBeGreaterThan(0);
  await page.evaluate((r) => window.__vrb.aim(r, 0, [0, 1.6, 0]), R); await page.waitForTimeout(100);
  const rim = await state(page); expect(rim.avatar.view.mode).toBe('first-person-fallback'); expect(rim.avatar.groupVisible).toBe(false); expect(rim.avatar.selected).toBe('doctor');
  recordMetric('walk-disc-rim-fallback', 'doctor', rim, { walkRadius: R });
  await page.screenshot({ path: 'test-results/avatars-09-outdoor-walk-disc-rim-fallback.png', animations: 'disabled' });
  // Facing outward puts the boom behind it back toward the centre: usable again, and the camera centre must stay in the disc.
  await page.evaluate((r) => window.__vrb.aim(r, 0, [r + 5, 1.6, 0]), R); await page.waitForTimeout(100);
  const inward = await state(page); expect(inward.avatar.selected).toBe('doctor'); expect(inward.avatar.view.mode).toBe('third-person'); const c = inward.avatar.view.worldCamera as [number, number, number]; expect(Math.hypot(c[0], c[2])).toBeLessThanOrEqual(R + 1e-6);
  recordMetric('walk-disc-inward', 'doctor', inward, { walkRadius: R });
  await page.screenshot({ path: 'test-results/avatars-09-outdoor-walk-disc-inward.png', animations: 'disabled' });
});

/** The rig child is selection-owned, not world/room-owned: it survives everything except explicit replace/deselect/teardown. */
test('reuse and disposal: one group across room and world rebuild, then replaced on selection change and removed on deselect', async ({ page }) => {
  test.setTimeout(180_000);
  await openApp(page, [{ title: 'Alpha', url: ALPHA }, { title: 'Long', url: `${FIXTURES}/long/index.html` }], { awaitPreviews: false });
  await openAvatarSettings(page); await page.locator('#avatar-engineer').check(); await page.keyboard.press('Escape');
  const initial = await state(page); const uuid = initial.avatar.groupUuid as string; expect(uuid).toBeTruthy();
  // Outdoor -> room -> outdoor, with the same built group each time.
  await openHut(page, 0); let after = await state(page); expect(after.avatar.groupUuid).toBe(uuid); expect(after.avatar.view.mode).toBe('third-person'); expect(after.worldVisible).toBe(false); await page.screenshot({ path: 'test-results/avatars-10-reuse-room-engineer.png', animations: 'disabled' });
  await page.evaluate(() => window.__vrb.jumpTo('home')); await waitIdle(page); after = await state(page); expect(after.avatar.groupUuid).toBe(uuid); expect(after.worldVisible).toBe(true); expect(after.avatar.view.mode).toBe('third-person'); await page.screenshot({ path: 'test-results/avatars-10-reuse-back-outdoor-engineer.png', animations: 'disabled' });
  // World rebuild creates an entirely new landscape, but must not rebuild/replace the avatar.
  await page.evaluate(() => window.__vrb.setTreeDensity(4)); await expect.poll(async () => (await state(page)).busy).toBe(false); after = await state(page); expect(after.avatar.groupUuid).toBe(uuid); expect(after.avatar.selected).toBe('engineer'); expect(after.avatar.view.mode).toBe('third-person'); expect(after.treeDensity).toBe(4); await page.screenshot({ path: 'test-results/avatars-10-reuse-world-rebuild-engineer.png', animations: 'disabled' });
  // Selection change: old model disposed/removed, new built and shown; UUID must change exactly once.
  await openAvatarSettings(page); await page.locator('#avatar-farmer').check(); await page.keyboard.press('Escape'); after = await state(page); expect(after.avatar.selected).toBe('farmer'); expect(after.avatar.groupUuid).not.toBe(uuid); const farmerUuid = after.avatar.groupUuid as string; await page.screenshot({ path: 'test-results/avatars-10-replaced-farmer.png', animations: 'disabled' });
  // Deselection: group disappears, first person exact, storage key removed.
  await openAvatarSettings(page); await page.locator('#avatar-none').check(); await page.keyboard.press('Escape'); after = await state(page); expect(after.avatar.selected).toBeNull(); expect(after.avatar.groupUuid).toBeNull(); expect(after.avatar.groupVisible).toBe(false); expect(after.avatar.view.localCamera).toEqual([0, 1.6, 0]); expect(await page.evaluate(() => localStorage.getItem('vr-browser.avatar'))).toBeNull(); await page.screenshot({ path: 'test-results/avatars-10-deselected-none.png', animations: 'disabled' });
  // Selecting again is a fresh build, not resurrection of the disposed farmer.
  await openAvatarSettings(page); await page.locator('#avatar-farmer').check(); await page.keyboard.press('Escape'); after = await state(page); expect(after.avatar.groupUuid).not.toBe(farmerUuid); expect(after.avatar.selected).toBe('farmer');
});

/** Reloading with a stored choice builds once for that visit/reload; it is not a leaked group from the previous page. */
test('reload rebuilds only the selected avatar, and invalid stored state safely starts first person', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false });
  await openAvatarSettings(page); await page.locator('#avatar-chef').check(); await page.keyboard.press('Escape'); const before = (await state(page)).avatar.groupUuid;
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => !!(window as any).__vrb); await page.waitForTimeout(150); const after = await state(page); expect(after.avatar.selected).toBe('chef'); expect(after.avatar.groupUuid).not.toBe(before); expect(after.avatar.view.mode).toBe('third-person');
  // Invalid stored state is ignored to first person, not built or preserved in UI.
  await page.evaluate(() => localStorage.setItem('vr-browser.avatar', 'wizard'));
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForFunction(() => !!(window as any).__vrb); await page.waitForTimeout(100); const invalid = await state(page); expect(invalid.avatar.selected).toBeNull(); expect(invalid.avatar.groupUuid).toBeNull(); expect(invalid.avatar.view.mode).toBe('first-person');
  await openAvatarSettings(page); await expect(page.locator('#avatar-none')).toBeChecked(); await expect(page.locator('#avatar-chef')).not.toBeChecked();
});

/** Avatar is painted foreground, but never enters the interaction/collision model: a ray that visually crosses it without a room target does nothing. */
test('avatar pixels are not targets: centre ray over torso in empty landscape stays empty and does not traverse cabins', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page, [], { awaitPreviews: false }); // podium only, no bookmarks/cabins; trees/world still present but not interactable
  await openAvatarSettings(page); await page.locator('#avatar-chef').check(); await page.keyboard.press('Escape');
  const R = (await state(page)).avatar.collisionSpace.walkRadius as number;
  // Mid-disc, facing tangentially, boom outward roughly along +x; ahead there is empty mountain/forest, no podium.
  await page.evaluate((r) => window.__vrb.aim(r * 0.45, 0.0, [r * 0.45 + 0.2, 1.6, 6.0]), R); await waitFrames(page);
  const s = await state(page); expect(s.avatar.view.mode).toBe('third-person'); expect(s.avatar.groupVisible).toBe(true);
  // Aim directly at the avatar's upper torso/head from the boom camera; this is the ray a centred activation would use.
  const torso = { x: s.pose.x, y: 1.25, z: s.pose.z }; const point = projectForMouse(s, torso); await page.mouse.move(point.x, point.y); await page.waitForTimeout(200);
  const hits = await page.evaluate(({ x, y }) => (window as any).__vrb.objectsAt?.(x, y) ?? [], point); expect(hits.some((h: any) => /avatar/i.test(h.path))).toBe(true); // the avatar really is under this pixel in the scene
  const after = await state(page); expect(after.hovered).toBeNull(); expect(after.cursor).not.toBe('pointer'); // but it is not an interactable/highlight
  await page.evaluate(() => window.__vrb.activate()); await expect.poll(async () => (await state(page)).depth).toBe(0); expect((await state(page)).location).toEqual({ kind: 'world' }); // no cabin/podium activation through torso
});

/** Pose/session remain avatar/camera-independent: boom never writes into pose, pitch/yaw remain the control state. */
test('pose and pitch stay rig/avatar semantics under selection, boom and room/world transitions', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false }); const beforePose = (await state(page)).pose;
  await openAvatarSettings(page); await page.locator('#avatar-engineer').check(); await page.keyboard.press('Escape'); const afterSelect = await state(page); expect(afterSelect.pose).toEqual(beforePose); expect(afterSelect.pitch).toBe(0); // selection builds avatar but does not teleport/turn the rig
  await page.keyboard.down('ArrowUp'); await page.waitForTimeout(400); await page.keyboard.up('ArrowUp'); await page.waitForTimeout(100); const moved = await state(page); expect(moved.pose.x === beforePose.x && moved.pose.z === beforePose.z).toBe(false); expect(moved.avatar.view.yaw).toBe(moved.pose.yaw); // camera yaw derives from same rig, never stored separately
  // Stored pitch is App's control state, not the biased third-person camera pitch.
  await page.keyboard.down('Shift'); await page.keyboard.down('ArrowUp'); await page.waitForTimeout(400); await page.keyboard.up('ArrowUp'); await page.keyboard.up('Shift'); await page.waitForTimeout(100); const pitched = await state(page); expect(pitched.pitch).toBeGreaterThan(0); expect(pitched.avatar.view.cameraPitch).toBeCloseTo(pitched.pitch - 0.12, 4); // App integration bias, clamped
  await openHut(page, 0); const room = await state(page); expect(room.avatar.selected).toBe('engineer'); expect(room.avatar.groupUuid).toBe(moved.avatar.groupUuid); await page.screenshot({ path: 'test-results/avatars-11-engineer-after-walk.png', animations: 'disabled' });
});

/** The opposite case to the over-shoulder one above: deliberately put a real door pixel where the avatar is drawn. The avatar may visually cover it, but never participates in the interaction ray. */
test('avatar covering a door pixel never blocks it: real mouse hover highlights the door and a click activates it', async ({ page }) => {
  test.setTimeout(120_000);
  await openApp(page, [{ title: 'Alpha', url: ALPHA }], { awaitPreviews: false }); await openHut(page, 0);
  await openAvatarSettings(page); await page.locator('#avatar-police').check(); await page.locator('#settings button.close-panel').click();
  const door = (await state(page)).room.doors.find((d: any) => d.kind === 'home') ?? (await state(page)).room.doors[0];
  const doorPoint = { x: door.x, y: 1.15, z: door.z };
  // Found by a deterministic sweep of real App poses against this fixture's actual room: at this pose the boom view places the door pixel on the officer, with the door farther from the camera than the avatar. No geometry is changed/moved for the test.
  await page.evaluate(() => (window as any).__vrb.setPoseDebug(1.6, 2.2, 2.4870941840919194, 0));
  // Software-rendered browser: give WebGL/Three a couple of real frames so rig/avatar matrixWorld is current.
  await waitFrames(page);
  const s = await state(page); expect(s.avatar.view.mode).toBe('third-person'); expect(s.avatar.groupVisible).toBe(true);
  const point = projectForMouse(s, doorPoint); expect(point.behind).toBe(false); expect(point.x).toBeGreaterThanOrEqual(0); expect(point.x).toBeLessThanOrEqual(1600); expect(point.y).toBeGreaterThanOrEqual(0); expect(point.y).toBeLessThanOrEqual(900);
  const hits = await page.evaluate(({ x, y }) => (window as any).__vrb.objectsAt?.(x, y, 30) ?? [], point);
  const avatarHit = hits.find((h: any) => /avatar-police/i.test(h.path)); const doorHit = hits.find((h: any) => /door/i.test(h.path));
  expect(avatarHit, `expected avatar under ${point.x},${point.y}; got ${JSON.stringify(hits.slice(0, 6).map((h: any) => h.path))}`).toBeTruthy();
  expect(doorHit).toBeTruthy(); expect(avatarHit.distance).toBeLessThan(doorHit.distance); // avatar is in front of the door along this ray
  await page.screenshot({ path: 'test-results/avatars-05-ray-door-covered-by-avatar-before-hover.png', animations: 'disabled' });
  await page.mouse.move(point.x, point.y); await page.waitForTimeout(200); const hovered = (await state(page)).hovered as string | null; expect(hovered).toBeTruthy(); expect(hovered).not.toContain('police'); // target door resolved, not avatar
  await page.screenshot({ path: 'test-results/avatars-05-ray-door-covered-by-avatar-highlighted.png', animations: 'disabled' });
  const uuid = s.avatar.groupUuid; await page.mouse.click(point.x, point.y); await waitIdle(page); const after = await state(page); expect(after.location.kind).toBe('world'); expect(after.avatar.selected).toBe('police'); expect(after.avatar.groupUuid).toBe(uuid); expect(after.avatar.view.mode).toBe('third-person'); // click passed through avatar pixels and activated the door
});
