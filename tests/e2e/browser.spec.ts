/**
 * The real thing: real Chromium, real WebGL (in software), the built app with its CSP, and
 * the real proxy, browsing local fixture sites.
 */
import { expect, test, type Page } from '@playwright/test';
import { activateAndSettle, clickCrumb, clickHud, FIXTURES, hudPoint, openApp, openHut, openRoomDoor, state, waitIdle } from './helpers';

const ALPHA = `${FIXTURES}/alpha/index.html`;
const BETA = `${FIXTURES}/beta/index.html`;
const LONG = `${FIXTURES}/long/index.html`;
const STANDARD = [{ title: 'Alpha bookmark', url: ALPHA }, { url: BETA }, { title: 'Long', url: LONG }];

/** Fails the test on uncaught errors and CSP violations. */
function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/404|502|Failed to load resource/.test(msg.text())) errors.push(msg.text());
  });

  test('WASD walks and turns, and S no longer opens Settings', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    let before = (await state(page)).pose;
    await page.keyboard.down('KeyW');
    await expect.poll(async () => (await state(page)).pose.z).toBeLessThan(before.z - 0.2);
    await page.keyboard.up('KeyW');
    before = (await state(page)).pose;
    await page.keyboard.down('KeyS');
    await expect.poll(async () => (await state(page)).pose.z).toBeGreaterThan(before.z + 0.2);
    await page.keyboard.up('KeyS');
    before = (await state(page)).pose;
    await page.keyboard.down('KeyA');
    await expect.poll(async () => (await state(page)).pose.yaw).toBeGreaterThan(before.yaw + 0.05);
    await page.keyboard.up('KeyA');
    before = (await state(page)).pose;
    await page.keyboard.down('KeyD');
    await expect.poll(async () => (await state(page)).pose.yaw).toBeLessThan(before.yaw - 0.05);
    await page.keyboard.up('KeyD');
    expect((await state(page)).settingsOpen).toBe(false);
  });

  test('the guide button beside Settings opens the guide', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await clickHud(page, 'guide');
    await expect(page.locator('#splash')).toBeVisible();
    await expect(page.locator('#splash')).toContainText('Walk forward and backward');
    await expect(page.locator('#splash')).toContainText('Show this guide again');
    await page.getByRole('button', { name: 'Start exploring' }).click();
    await expect(page.locator('#splash')).toBeHidden();
  });
  return errors;
}

/** Colour of a canvas pixel in WebGL coordinates (y up). */
// The welcome would stand in front of every test. Its own tests ask for it with ?splash.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try { if (!new URLSearchParams(location.search).has('splash')) localStorage.setItem('vr-browser.splash', 'hidden'); } catch { /* sandboxed source frames have no storage */ }
  });
});

const pixel = (page: Page, x: number, y: number) => page.evaluate(([px, py]) => window.__vrb.canvasPixels(px, py), [x, y]);

/** Aims at a point on a poster, given as canvas pixels. */
async function aimAtPoster(page: Page, poster: any, px: number, py: number): Promise<void> {
  const along = (px / poster.pxWidth - 0.5) * poster.widthM;
  const height = (0.5 - py / poster.pxHeight) * poster.heightM;
  // A plane's local +x is world (cos yaw, 0, -sin yaw).
  const target: [number, number, number] = [
    poster.x + Math.cos(poster.rotationY) * along,
    poster.y + height,
    poster.z - Math.sin(poster.rotationY) * along,
  ];
  await page.evaluate(
    ([x, z, t]) => window.__vrb.aim(x as number, z as number, t as [number, number, number]),
    // Facing the poster: from the room's middle for the far wall, across from it for the side walls.
    (poster.rotationY === 0 ? [poster.x, poster.z + 3, target] : [poster.x - Math.sign(poster.x) * 2, poster.z, target]) as [number, number, [number, number, number]],
  );
}

test.describe('landscape', () => {
  test('renders grass, mountains and a dark starry sky', async ({ page }) => {
    const errors = watchForErrors(page);
    // About the land and sky: trees round the clearing would stand in front of the mountains.
    await page.route('**/config.json', (route) => route.fulfill({ json: { world: { trees: 0 } } }));
    await openApp(page, STANDARD);
    await page.waitForTimeout(400);

    const sky = await pixel(page, 40, 715);
    expect(sky[0] + sky[1] + sky[2], 'sky is dark').toBeLessThan(60);

    // Look down at open grass, clear of the paths, and average out the individual blades.
    await page.evaluate(() => window.__vrb.aim(0, 9, [0, 0, 8]));
    const patch = await page.evaluate(() => window.__vrb.canvasPixels(200, 200, 100, 100));
    const mean = [0, 1, 2].map((c) => patch.filter((_, i) => i % 4 === c).reduce((sum, v) => sum + v, 0) / 10_000);
    expect(mean[1], 'ground is green').toBeGreaterThan(mean[0]);
    expect(mean[1]).toBeGreaterThan(mean[2]);

    // Mountains span the horizon just above the ground, whichever way you look.
    for (const yaw of [0, 1.5, 3, 4.5]) {
      await page.evaluate((a) => window.__vrb.aim(0, 1.5, [Math.sin(a) * -100, 1.6, 1.5 + Math.cos(a) * -100]), yaw);
      const mountain = await pixel(page, 40, 400);
      const zenith = await pixel(page, 40, 715);
      expect(mountain[2] + mountain[1], `mountains at yaw ${yaw}`).toBeGreaterThan(zenith[2] + zenith[1] + 30);
    }
    expect(errors).toEqual([]);
  });

  test('has trees round the village, as many as the settings say', async ({ page }) => {
    await openApp(page, STANDARD, { awaitPreviews: false });
    expect((await state(page)).trees).toHaveLength(40);
    await page.route('**/config.json', (route) => route.fulfill({ json: { world: { trees: 7 } } }));
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    expect((await state(page)).trees).toHaveLength(7);
  });

  test('stars are visible, and are placed differently each visit', async ({ page }) => {
    /** Positions of pixels clearly brighter than the dark sky behind them. */
    const stars = async () => {
      const [width, height] = [900, 500]; // Clear of the HUD, whose pixels don't move.
      const data = await page.evaluate(([w, h]) => {
        window.__vrb.aim(0, 1.5, [0, 500, -100]);
        return window.__vrb.canvasPixels(140, 110, w, h);
      }, [width, height]);
      const found = new Set<number>();
      for (let i = 0; i < width * height; i++) {
        if (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2] > 200) found.add(i);
      }
      return found;
    };
    await openApp(page, STANDARD);
    const first = await stars();
    expect(first.size, 'stars can be seen').toBeGreaterThan(40);
    expect(first.size, 'mostly dark sky between them').toBeLessThan(10_000);

    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    const second = await stars();
    expect(second.size).toBeGreaterThan(40);
    const shared = [...first].filter((p) => second.has(p)).length;
    expect(shared / first.size, 'a different sky').toBeLessThan(0.2);
  });

  test('the first view over the clearing draws the ground properly', async ({ page }) => {
    await openApp(page, STANDARD);
    await page.waitForTimeout(300);
    // Regression: a vertex exactly on the camera plane left a flat band over the near ground,
    // hiding the path. At spawn, the path from the clearing runs straight ahead underfoot.
    const underfoot = await pixel(page, 640, 60);
    expect(Math.abs(underfoot[0] - underfoot[1]), 'path, not grass base').toBeLessThan(25);
    const pose = (await state(page)).pose;
    expect(pose.x !== 0 || pose.z !== 0).toBe(true);
  });

  test('swaps between the mountains, an island and a city, and remembers the choice', async ({ page }) => {
    const errors = watchForErrors(page);
    // Trees would stand in front of the boundary.
    await page.route('**/config.json', (route) => route.fulfill({ json: { world: { trees: 0 } } }));
    await openApp(page, STANDARD, { awaitPreviews: false });
    expect((await state(page)).environment).toBe('mountains');
    /** A band across the horizon, with the boundary, the ground below it and the sky above, looking out from the clearing. */
    const view = async () => {
      await page.evaluate(() => window.__vrb.aim(0.2, 2.1, [60, 1.2, -100]));
      return page.evaluate(() => window.__vrb.canvasPixels(160, 300, 960, 200));
    };
    const looks: Record<string, number[]> = { mountains: await view() };
    for (const name of ['island', 'city']) {
      await page.evaluate((n) => window.__vrb.setEnvironment(n), name);
      await page.waitForFunction(() => !window.__vrb.state().busy);
      expect((await state(page)).environment).toBe(name);
      looks[name] = await view();
    }
    // The stars stay as they were, so what changes is the land and what rings it. Pixel by pixel, on average:
    const differ = (a: number[], b: number[]) => a.reduce((sum, v, i) => (i % 4 === 3 ? sum : sum + Math.abs(v - b[i])), 0) / (a.length * 0.75);
    expect(differ(looks.mountains, looks.island), 'island looks different').toBeGreaterThan(8);
    expect(differ(looks.mountains, looks.city), 'city looks different').toBeGreaterThan(8);
    expect(differ(looks.island, looks.city), 'island and city differ').toBeGreaterThan(8);
    // Where you stood, you still stand.
    expect((await state(page)).pose).toMatchObject({ x: 0.2, z: 2.1 });
    await expect(page.evaluate(() => window.__vrb.setEnvironment('mars'))).rejects.toThrow(/no environment/);

    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    expect((await state(page)).environment, 'remembered on the next visit').toBe('city');
    expect(errors).toEqual([]);
  });

  test('builds a cabin for every bookmark, joined by paths', async ({ page }) => {
    await openApp(page, STANDARD);
    const s = await state(page);
    expect(s.huts).toHaveLength(3);
    // Every cabin is reached by one branch of path.
    expect(s.pathCount).toBe(3);
  });

  test('copes with an empty bookmark list', async ({ page }) => {
    const errors = watchForErrors(page);
    await openApp(page, []);
    await page.waitForTimeout(300);
    expect((await state(page)).huts).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('shows an error when the bookmark list is unusable', async ({ page }) => {
    await page.route('**/bookmarks.json', (route) => route.fulfill({ json: { not: 'a list' } }));
    await page.goto('/app/?debug');
    await expect(page.locator('body')).toContainText('Could not start');
  });

  test('labels doors with the title tag, replacing the bookmark name', async ({ page }) => {
    await openApp(page, STANDARD);
    const { huts } = await state(page);
    expect(huts[0].title).toBe('Alpha Outfitters');
    expect(huts[1].title).toBe('Beta Bakery');
  });

  test('keeps the bookmark name when the site can\'t be reached, and doesn\'t crash', async ({ page }) => {
    const errors = watchForErrors(page);
    await openApp(page, [{ title: 'Nowhere', url: 'http://127.0.0.1:1/' }, { url: ALPHA }]);
    const { huts } = await state(page);
    expect(huts[0].title).toBe('Nowhere');
    expect(huts[1].title).toBe('Alpha Outfitters');
    expect(errors).toEqual([]);
  });

  test('aiming at a door shows where it goes', async ({ page }) => {
    await openApp(page, STANDARD);
    const hut = (await state(page)).huts[0];
    await page.evaluate((h) => window.__vrb.aim(h.doorstep.x, h.doorstep.z, [h.x, 1.15, h.z]), hut);
    await expect.poll(async () => (await state(page)).hovered).toContain('Alpha Outfitters');
  });

  test('walking with the keyboard moves you, and cabins stop you', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const before = (await state(page)).pose;
    // Backwards at first, as the podium is just in front of you.
    await page.keyboard.down('ArrowDown');
    await expect.poll(async () => (await state(page)).pose.z, { timeout: 10_000 }).toBeGreaterThan(before.z + 0.3);
    await page.keyboard.up('ArrowDown');
    const after = (await state(page)).pose;
    expect(after.x).toBeCloseTo(before.x);

    // Walk straight into the first cabin.
    const hut = (await state(page)).huts[0];
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => (await state(page)).pose.z, { timeout: 20_000 }).toBeLessThan(hut.doorstep.z + 1);
    await page.waitForTimeout(1500);
    await page.keyboard.up('ArrowUp');
    const stopped = (await state(page)).pose;
    expect(stopped.z, 'stopped by the front wall').toBeGreaterThan(hut.z);
  });

  test('dragging looks around', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const before = (await state(page)).pose.yaw;
    await page.mouse.move(600, 300);
    await page.mouse.down();
    await page.mouse.move(700, 300, { steps: 5 });
    await page.mouse.up();
    // Dragging right pulls the view round to the left, as if taking hold of the scene: yaw grows turning left.
    expect((await state(page)).pose.yaw).toBeGreaterThan(before);
  });
});

test.describe('entering a site', () => {
  test('opening a door takes you inside, in the site\'s colours', async ({ page }) => {
    const errors = watchForErrors(page);
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const s = await state(page);
    expect(s.location).toEqual({ kind: 'site', url: ALPHA, room: 0 });
    expect(s.worldVisible).toBe(false);
    expect(s.site.title).toBe('Alpha Outfitters');
    expect(s.site.palette).toMatchObject({ background: '#12263a', text: '#f4e9cd', heading: '#e8b04a', link: '#6fd3c7', accent: '#7a2e1d' });
    expect(errors).toEqual([]);
  });

  test('the room is really painted in those colours', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await page.waitForTimeout(300);
    // Off to the side of the far wall, where the page's main feature doesn't reach.
    await page.evaluate(() => {
      const { room } = window.__vrb.state();
      window.__vrb.aim(-5.2, -room.length / 2 + 2, [-5.2, 1.2, -room.length / 2]);
    });
    await page.waitForTimeout(150);
    const wall = await pixel(page, 600, 360);
    const expected = [0x12, 0x26, 0x3a];
    // Allowing for the site's tile pattern on the wall, and the lamps.
    wall.slice(0, 3).forEach((c, i) => expect(Math.abs(c - expected[i]), `channel ${i} of ${wall}`).toBeLessThan(45));
  });

  test('preserves headings, lists, quotes, code and tables, skipping hidden text', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const s = await state(page);
    expect(s.site.blocks).toEqual(expect.arrayContaining(['heading', 'paragraph', 'list', 'quote', 'code', 'table', 'image']));
    const text = s.room.posters.map((p: any) => p.text).join(' ');
    expect(text).toContain('INTO THE HIGH COUNTRY'); // text-transform applied.
    expect(text).toContain('Third step');
    expect(text).toContain('III.'); // <ol start="3"> in upper-roman.
    expect(text).toContain('Wool');
    expect(text).toContain('The mountains are calling.');
    expect(text).toContain('Ben Alder');
    expect(text).toContain('    "north ridge")');
    expect(text).not.toContain('This is hidden text');
    expect(text).not.toContain('Screen reader only text');
    expect(text).not.toContain('Buy');
  });

  test('sizes text in proportion to the site, within reason', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const { posters } = (await state(page)).room;
    const sizes = posters.flatMap((p: any) => p.fonts).map((f: string) => parseInt(/(\d+)px/.exec(f)![1], 10));
    const [h1, body] = [Math.max(...sizes), Math.min(...sizes.filter((size: number) => size >= 30))];
    // CSS is 54px over 18px: exactly the 3x the clamp allows.
    expect(h1 / body).toBeCloseTo(3, 0);
  });

  test('uses the site\'s own web font, and doesn\'t fetch unused ones', async ({ page }) => {
    const requested: string[] = [];
    page.on('request', (r) => requested.push(decodeURIComponent(r.url())));
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const first = (await state(page)).room.posters.find((p: any) => p.fonts.length);
    const family = /"(vb[^"]*Readex_Fixture)"/.exec(first.fonts[0])?.[1];
    expect(family, first.fonts[0]).toBeTruthy();
    const usable = await page.evaluate(async (name) => {
      await document.fonts.ready;
      const faces = [...document.fonts].filter((f) => f.family.replace(/"/g, '') === name);
      return { loaded: faces.some((f) => f.status === 'loaded') };
    }, family as string);
    expect(usable.loaded).toBe(true);
    expect(requested.some((u) => u.includes('readex-pro.woff2'))).toBe(true);
    expect(requested.some((u) => u.includes('never-used.woff2'))).toBe(false);
  });

  test('never runs site scripts or handlers', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await page.waitForTimeout(300);
    const pwned = await page.evaluate(() => window.__pwned);
    expect(pwned).toBeUndefined();
  });

  test('all site traffic goes through the proxy', async ({ page }) => {
    const direct: string[] = [];
    page.on('request', (r) => {
      if (r.url().startsWith(FIXTURES)) direct.push(r.url());
    });
    await openApp(page, STANDARD);
    await openHut(page, 0);
    expect(direct).toEqual([]);
  });

  test('hangs large images on the wall, and drops tracking pixels', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const posters = (await state(page)).room.posters as any[];
    const hero = posters.find((p) => p.images.some((src: string) => decodeURIComponent(src).includes('hero.svg')));
    expect(hero, 'hero picture').toBeTruthy();
    const image = hero.imageItems[0];
    expect(image.width / image.height).toBeCloseTo(2, 1);
    expect(posters.flatMap((p) => p.images).some((src: string) => decodeURIComponent(src).includes('pixel.svg'))).toBe(false);
    // Reads as a picture: sample its orange sky through the renderer.
    await aimAtPoster(page, hero, image.x + image.width * 0.1, image.y + image.height * 0.1);
    await expect
      .poll(async () => {
        const c = await pixel(page, 640, 360);
        return c[0] > 150 && c[1] < 170 && c[2] < 110;
      }, { timeout: 8000 })
      .toBe(true);
  });

  test('uses the site\'s logo for its sign', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const { site } = await state(page);
    expect(decodeURIComponent(site.logo.src)).toContain('logo.svg');
  });

  test('takes the accent from theme-color, and a light scheme from the site', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 1);
    const { site, room } = await state(page);
    expect(site.palette).toMatchObject({ accent: '#b0127b', background: '#fff8ee', text: '#3a2410', heading: '#8a1d5c' });
    const words = room.posters.find((p: any) => p.text.includes('Fresh every morning'));
    expect(words, 'the heading is on a poster').toBeTruthy();
    expect(words.fonts.join()).toContain('Helvetica');
  });
});

test.describe('following links', () => {
  test('a door inside goes to its link, and the exit comes back', async ({ page }) => {
    const errors = watchForErrors(page);
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const startPose = (await state(page)).pose;

    await openRoomDoor(page, (d) => d.label === 'Gear');
    let s = await state(page);
    expect(s.location).toMatchObject({ kind: 'site', url: `${FIXTURES}/alpha/gear.html` });
    expect(s.site.title).toBe('Gear - Alpha');
    expect(s.depth).toBe(2);
    expect(s.room.posters.map((p: any) => p.text).join(' ')).toContain('GEAR LIST');

    await openRoomDoor(page, (d) => d.kind === 'exit');
    s = await state(page);
    expect(s.location).toMatchObject({ kind: 'site', url: ALPHA });
    expect(s.depth).toBe(1);
    // You come back to the door you left by, not the entrance.
    expect(Math.hypot(s.pose.x - startPose.x, s.pose.z - startPose.z)).toBeGreaterThan(1);

    await openRoomDoor(page, (d) => d.kind === 'home');
    s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.worldVisible).toBe(true);
    expect(errors).toEqual([]);
  });

  test('returning to the landscape puts you back at the cabin door', async ({ page }) => {
    await openApp(page, STANDARD);
    const hut = (await state(page)).huts[0];
    await openHut(page, 0);
    await openRoomDoor(page, (d) => d.kind === 'home');
    const { pose } = await state(page);
    expect(pose.x).toBeCloseTo(hut.doorstep.x);
    expect(pose.z).toBeCloseTo(hut.doorstep.z);
  });

  test('an inline link on a poster can be followed', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const posters = (await state(page)).room.posters as any[];
    const poster = posters.find((p) => p.hotspots.some((h: any) => h.label.includes('boot guide')));
    const spot = poster.hotspots.find((h: any) => h.label.includes('boot guide'));
    await aimAtPoster(page, poster, spot.x + spot.width / 2, spot.y + spot.height / 2);
    await expect.poll(async () => (await state(page)).hovered).toContain('boot guide');
    await activateAndSettle(page);
    // The trail identifies pages, not in-page anchors: a fragment is removed for entry identity.
    expect((await state(page)).location).toMatchObject({ url: `${FIXTURES}/alpha/gear.html` });
  });

  test('aiming at plain poster text does nothing', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const poster = (await state(page)).room.posters.find((p: any) => p.hotspots.length);
    await aimAtPoster(page, poster, poster.pxWidth - 10, poster.pxHeight - 5);
    await activateAndSettle(page);
    expect((await state(page)).location).toMatchObject({ url: ALPHA });
  });

  test('Backspace goes back and the Valley breadcrumb returns to the landscape', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await openRoomDoor(page, (d) => d.label === 'Gear');
    await page.keyboard.press('Backspace');
    await waitIdle(page);
    expect((await state(page)).depth).toBe(1);
    await openRoomDoor(page, (d) => d.label === 'Gear');
    await page.keyboard.press('KeyV');
    await page.waitForTimeout(100);
    expect((await state(page)).depth).toBe(2);
    await clickCrumb(page, 0);
    await waitIdle(page);
    const s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.depth).toBe(0);
  });

  test('the browser\'s Back steps back within the app instead of leaving it', async ({ page }) => {
    await openApp(page, STANDARD);
    const before = new URL(page.url());
    await openHut(page, 0);
    expect((await state(page)).depth).toBe(1);
    // A real click, as Chrome only honours history entries the user has interacted with.
    const canvas = page.locator('canvas').first();
    const box = (await canvas.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.8);
    await page.goBack();
    await waitIdle(page);
    expect(await page.evaluate(() => !!window.__vrb)).toBe(true);
    const after = new URL(page.url());
    expect(after.origin + after.pathname + after.search).toBe(before.origin + before.pathname + before.search);
    const s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.depth).toBe(0);
    // Again, with nowhere left to go back to: still here.
    await page.goBack();
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => !!window.__vrb)).toBe(true);
    expect((await state(page)).depth).toBe(0);
  });

  test('crossing between sites changes the scheme', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    expect((await state(page)).site.palette.background).toBe('#12263a');
    await openRoomDoor(page, (d) => d.label === 'Sister site');
    expect((await state(page)).site.palette.background).toBe('#fff8ee');
  });

  test('impatient double activation only navigates once', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await page.evaluate(() => {
      const door = window.__vrb.state().room.doors.find((d: any) => d.label === 'Gear');
      window.__vrb.aim(door.x - Math.sign(door.x) * 2, door.z, [door.x, 1.15, door.z]);
    });
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      window.__vrb.activate();
      window.__vrb.activate();
    });
    await page.waitForTimeout(150);
    await page.evaluate(() => window.__vrb.activate());
    await waitIdle(page);
    expect((await state(page)).depth).toBe(2);
  });

  test('the door really swings before you go in', async ({ page }) => {
    await openApp(page, STANDARD);
    await page.evaluate(() => {
      const hut = window.__vrb.state().huts[0];
      window.__vrb.aim(hut.doorstep.x, hut.doorstep.z, [hut.x, 1.15, hut.z]);
    });
    await page.waitForTimeout(100);
    const closed = await page.screenshot();
    await page.evaluate(() => window.__vrb.activate());
    expect((await state(page)).busy).toBe(true);
    await page.waitForTimeout(250);
    const swinging = await page.screenshot();
    expect(Buffer.compare(closed, swinging)).not.toBe(0);
    await waitIdle(page);
    expect((await state(page)).location.kind).toBe('site');
  });
});

test.describe('long pages', () => {
  test('are split into connected rooms, losing nothing', async ({ page }) => {
    const errors = watchForErrors(page);
    await openApp(page, STANDARD);
    await openHut(page, 2);
    let s = await state(page);
    expect(s.rooms).toBeGreaterThan(1);
    const rooms = s.rooms;
    const seen = new Set<string>();
    const collect = (st: any) => st.room.posters.forEach((p: any) => [...p.text.matchAll(/Chapter (\d+)/g)].forEach((m: any) => seen.add(m[1])));
    collect(s);

    for (let i = 1; i < rooms; i++) {
      const next = s.room.doors.find((d: any) => d.kind === 'next');
      expect(next.label).toMatch(/Chapter \d+/); // Labelled with what's ahead, from the page's text.
      await openRoomDoor(page, (d) => d.kind === 'next');
      s = await state(page);
      expect(s.room.index).toBe(i);
      expect(s.depth).toBe(1); // Rooms aren't history entries.
      expect(s.room.doors.some((d: any) => d.kind === 'home'), `doorway in room ${i}`).toBe(true);
      collect(s);
    }
    expect(seen.size).toBe(30);

    await openRoomDoor(page, (d) => d.kind === 'prev');
    s = await state(page);
    expect(s.room.index).toBe(rooms - 2);
    expect(s.pose.z).toBeLessThan(0); // Arrives by the far door.

    await openRoomDoor(page, (d) => d.kind === 'home');
    expect((await state(page)).location).toEqual({ kind: 'world' });
    expect(errors).toEqual([]);
  });
});

test.describe('awkward responses', () => {
  const openSingle = async (page: Page, url: string) => {
    await openApp(page, [{ title: 'Bookmark', url }]);
    await openHut(page, 0);
  };

  test('an unreachable site reports the problem and leaves you outside', async ({ page }) => {
    await openSingle(page, 'http://127.0.0.1:1/');
    const s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.worldVisible).toBe(true);
    expect(s.message).toContain("Couldn't open this page");
    expect(s.message).toContain('Could not reach site');
    expect(s.depth).toBe(0);
  });

  test('a format that can\'t be displayed reports the problem', async ({ page }) => {
    await openSingle(page, `${FIXTURES}/binary`);
    const s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.message).toContain("Can't display application/zip");
  });

  test('a site\'s own 404 page is shown, as a browser would', async ({ page }) => {
    await openSingle(page, `${FIXTURES}/no-such-page`);
    const s = await state(page);
    expect(s.location.kind).toBe('site');
    expect(s.room.posters[0].text).toContain('404 here');
  });

  test('redirects resolve relative content against the final URL', async ({ page }) => {
    await openSingle(page, `${FIXTURES}/redirect`);
    const s = await state(page);
    expect(s.site.title).toBe('Gear - Alpha');
    // The stylesheet is linked relative to where the redirect ended up.
    expect(s.site.palette.background).toBe('#12263a');
  });

  test('a page needing JavaScript opens empty, says so, and can be left', async ({ page }) => {
    await openSingle(page, `${FIXTURES}/spa.html`);
    const s = await state(page);
    expect(s.location.kind).toBe('site');
    expect(s.room.posters).toEqual([]);
    expect(s.message).toContain('no content without JavaScript');
    await openRoomDoor(page, (d) => d.kind === 'home');
    expect((await state(page)).location).toEqual({ kind: 'world' });
  });

  test('images display directly', async ({ page }) => {
    await openSingle(page, `${FIXTURES}/alpha/hero.svg`);
    const s = await state(page);
    expect(s.room.posters[0].images).toHaveLength(1);
  });
});

test.describe('doors', () => {
  test('only the main navigation becomes doors; other links stay on posters', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const { room } = await state(page);
    const doors = room.doors.filter((d: any) => d.kind === 'link').map((d: any) => d.label);
    expect(doors).toEqual(['Gear', 'About us', 'Sister site']);
    const links = room.posters.flatMap((p: any) => p.hotspots.map((h: any) => h.label));
    expect(links).toContain('Crumb trail');
    expect(links).toContain('Legal small print');
  });

  test('other menus come after the page\'s own content', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const text = (await state(page)).room.posters.map((p: any) => p.text).join(' ');
    expect(text.indexOf('INTO THE HIGH COUNTRY')).toBeLessThan(text.indexOf('Crumb trail'));
  });

  test('every room has a doorway to the landscape, which takes you there from anywhere', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    let s = await state(page);
    expect(s.room.doors.map((d: any) => d.kind)).toContain('home');
    expect(s.room.doors.map((d: any) => d.kind)).not.toContain('exit');

    await openRoomDoor(page, (d) => d.label === 'Gear');
    s = await state(page);
    expect(s.depth).toBe(2);
    expect(s.room.doors.map((d: any) => d.kind)).toEqual(expect.arrayContaining(['exit', 'home']));

    await openRoomDoor(page, (d) => d.kind === 'home');
    s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.depth).toBe(0);
  });

  test('the door home is a real, labelled door', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const door = (await state(page)).room.doors.find((d: any) => d.kind === 'home');
    await page.evaluate((d) => window.__vrb.aim(d.x, d.z - 3, [d.x, 0.5, d.z]), door);
    await expect.poll(async () => (await state(page)).hovered).toBe('Back to the valley');
    // Regression: this was an empty arch. Shut, it shows its door colour.
    const leaf = await pixel(page, 640, 360);
    expect(leaf[0], `door colour in ${leaf}`).toBeGreaterThan(leaf[2]);
    expect(leaf[0] + leaf[1] + leaf[2]).toBeGreaterThan(120);

    await page.evaluate(() => window.__vrb.activate());
    await page.waitForTimeout(150);
    expect((await state(page)).busy).toBe(true);
    await waitIdle(page);
    expect((await state(page)).location).toEqual({ kind: 'world' });
  });
});

test.describe('door labels and targets', () => {
  test('doors carry the words the page gives their links', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const doors = (await state(page)).room.doors as any[];
    expect(doors.find((d) => d.label === 'Gear').detail).toBe('Boots, packs and shelters');
    expect(doors.find((d) => d.label === 'Sister site').detail).toBe('Sister site: Beta Bakery');
    expect(doors.find((d) => d.label === 'About us').detail).toBeUndefined();
  });

  test('aiming at a door shows its detail', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const door = (await state(page)).room.doors.find((d: any) => d.label === 'Gear');
    await page.evaluate((d) => window.__vrb.aim(d.x - Math.sign(d.x) * 2, d.z, [d.x, 1.15, d.z]), door);
    await expect.poll(async () => (await state(page)).hovered).toContain('Gear: Boots, packs and shelters');
  });

  test('doors only lead to content: no logins, registration, files or button links', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const labels = (await state(page)).room.doors.filter((d: any) => d.kind === 'link').map((d: any) => d.label);
    expect(labels).toEqual(['Gear', 'About us', 'Sister site']);
  });

  test('forms are ignored completely', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const { room, site } = await state(page);
    const text = room.posters.map((p: any) => p.text).join(' ');
    for (const word of ['Form heading to ignore', 'Your email', 'Subscribe', 'Link in a form']) expect(text).not.toContain(word);
    expect(site.links.map((l: any) => l.label)).not.toContain('Link in a form');
  });
});

test.describe('site styling', () => {
  test('finishes the room in the site\'s own surfaces', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const style = (await state(page)).room.surfaces;
    expect(decodeURIComponent(style.wall.image.src)).toContain('pattern.svg');
    expect(style.header.gradient).toMatchObject({ type: 'linear', angleDeg: 90 });
    expect(style.footer.color).toBe('#0b1826');
    expect(style.nav).toMatchObject({ background: '#7a2e1d', color: '#fff3d6', fontWeight: 600 });
    expect(style.swatches.length).toBeGreaterThan(1);
  });

  test('keeps cards, borders, gradients and text decoration on posters', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const posters = (await state(page)).room.posters as any[];
    const boxes = posters.flatMap((p) => p.boxes);
    const card = boxes.find((b: any) => b.edges.top?.color === '#6fd3c7');
    expect(card, 'the card').toBeTruthy();
    expect(card.radius).toBeGreaterThan(0);
    expect(card.shadow).toBeTruthy();
    expect(card.surface.color).toBe('#1d3a57');
    expect(boxes.some((b: any) => b.surface?.gradient?.angleDeg === 135), 'gradient banner').toBe(true);
    expect(boxes.some((b: any) => b.edges.bottom?.color === '#e8b04a' && !b.edges.top), 'underlined heading').toBe(true);

    const items = posters.flatMap((p) => p.textItems);
    expect(items.find((i: any) => i.text.includes('map'))?.background, 'code span').toBe('#33475c');
    expect(items.find((i: any) => i.text.includes('whistle'))?.background, 'highlight').toBe('#e8b04a');
    expect(items.find((i: any) => i.text.includes('What to pack'))?.letterSpacingPx, 'letter spacing').toBeGreaterThan(0);
    expect(items.find((i: any) => i.text.includes('boot guide'))?.underline, 'as the site underlines it').toBe(true);
  });

  test('a page\'s own colours survive on a real render', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await page.waitForTimeout(400);
    // The frieze runs round the top of the wall, in the site's banner gradient.
    await page.evaluate(() => {
      const { room } = window.__vrb.state();
      window.__vrb.aim(0, 0, [0, room.height ?? 4.4 - 0.2, -room.length / 2]);
    });
    await page.waitForTimeout(150);
    const frieze = await pixel(page, 640, 360);
    expect(frieze[0], `reddish banner in ${frieze}`).toBeGreaterThan(frieze[2]);
  });

  test('doors take on the navigation\'s dress', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await page.evaluate(() => {
      const door = window.__vrb.state().room.doors.find((d: any) => d.label === 'Gear');
      window.__vrb.aim(door.x - Math.sign(door.x) * 2, door.z, [door.x, 0.5, door.z]);
    });
    await page.waitForTimeout(150);
    const leaf = await pixel(page, 640, 360);
    expect(leaf[0], `rust in ${leaf}`).toBeGreaterThan(leaf[2] + 30);
  });
});

test.describe('head-up display', () => {
  test('the compass sits top-right, and turns with you', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.waitForTimeout(150);
    expect((await state(page)).compass).toMatchObject({ heading: expect.closeTo(0, 1), label: 'N' });

    await page.evaluate(() => window.__vrb.aim(0, 1.5, [100, 1.6, 1.5]));
    await expect.poll(async () => (await state(page)).compass.label).toBe('E');
    const east = (await state(page)).compass;
    expect(east.heading).toBeCloseTo(90, 0);
    expect(east.cardRotation).toBeCloseTo(Math.PI / 2, 1);

    await page.evaluate(() => window.__vrb.aim(0, 1.5, [0, 1.6, 100]));
    await expect.poll(async () => (await state(page)).compass.label).toBe('S');
    await page.evaluate(() => window.__vrb.aim(0, 1.5, [-100, 1.6, 1.5]));
    await expect.poll(async () => (await state(page)).compass.label).toBe('W');

    // Really drawn in the corner: the area differs from what's beneath it when the HUD is there.
    const corner = await pixel(page, 1173, 615);
    expect(corner[0] + corner[1] + corner[2], `compass face in ${corner}`).toBeGreaterThan(0);
    const point = await hudPoint(page, 'back');
    expect(point.x).toBeGreaterThan(1280 * 0.7);
    expect(point.y).toBeLessThan(720 * 0.6);
  });

  test('holding the walk button walks, and letting go stops', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const before = (await state(page)).pose;
    const { x, y } = await hudPoint(page, 'forward');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect.poll(async () => (await state(page)).pose.z, { timeout: 10_000 }).toBeLessThan(before.z - 0.3);
    await page.mouse.up();
    await page.waitForTimeout(200);
    const stopped = (await state(page)).pose;
    await page.waitForTimeout(400);
    expect((await state(page)).pose.z).toBe(stopped.z);
  });

  test.describe('each button does what its key does', () => {
    /** Holds a button until its effect shows. Rendering may stall, so fixed times won't do. */
    const hold = async (page: Page, id: string, moved: (s: any) => boolean) => {
      const { x, y } = await hudPoint(page, id);
      await page.mouse.move(x, y);
      await page.mouse.down();
      await expect.poll(async () => moved(await state(page)), { timeout: 10_000, message: id }).toBe(true);
      await page.mouse.up();
      await page.waitForTimeout(100);
      return state(page);
    };

    test('stepping and walking', async ({ page }) => {
      await openApp(page, [{ url: ALPHA }]);
      const start = (await state(page)).pose;
      const right = await hold(page, 'strafeRight', (s) => s.pose.x > start.x + 0.1);
      const left = await hold(page, 'strafeLeft', (s) => s.pose.x < right.pose.x - 0.1);
      expect(left.pose.yaw).toBe(start.yaw);
      await hold(page, 'backward', (s) => s.pose.z > left.pose.z + 0.1);
    });

    test('looking', async ({ page }) => {
      await openApp(page, [{ url: ALPHA }]);
      const start = await state(page);
      const left = await hold(page, 'turnLeft', (s) => s.pose.yaw > start.pose.yaw + 0.1);
      expect(left.pose.x).toBe(start.pose.x);
      await hold(page, 'turnRight', (s) => s.pose.yaw < left.pose.yaw - 0.1);
      const up = await hold(page, 'lookUp', (s) => s.pitch > 0.1);
      await hold(page, 'lookDown', (s) => s.pitch < up.pitch - 0.1);
    });
  });

  test('clicking Back and the Valley breadcrumb navigates', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await openRoomDoor(page, (d) => d.label === 'Gear');
    expect((await state(page)).depth).toBe(2);

    await clickHud(page, 'back');
    await waitIdle(page);
    expect((await state(page)).depth).toBe(1);

    await openRoomDoor(page, (d) => d.label === 'Gear');
    await clickCrumb(page, 0);
    await waitIdle(page);
    expect((await state(page)).location).toEqual({ kind: 'world' });
  });

  test('clicking the open button opens what the ring is on', async ({ page }) => {
    await openApp(page, STANDARD);
    await page.evaluate(() => {
      const hut = window.__vrb.state().huts[0];
      window.__vrb.aim(hut.doorstep.x, hut.doorstep.z, [hut.x, 1.15, hut.z]);
    });
    await page.waitForTimeout(100);
    await clickHud(page, 'open');
    await waitIdle(page);
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: ALPHA });
  });

  test('Back is dimmed at the root and breadcrumbs are hidden outside a cabin', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await expect.poll(async () => (await state(page)).hud.back).toBe(false);
    expect((await state(page)).crumbs).toEqual([]);
    expect((await state(page)).hud).not.toHaveProperty('home');
    await clickHud(page, 'back');
    await page.waitForTimeout(100);
    const s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.busy).toBe(false);

    await openHut(page, 0);
    expect((await state(page)).hud).not.toHaveProperty('home');
  });

  test('hovering a button names it and its key', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const { x, y } = await hudPoint(page, 'forward');
    await page.mouse.move(x, y);
    await expect.poll(async () => (await state(page)).message).toBe('Walk forward (↑)');
    expect((await state(page)).cursor).toBe('pointer');
  });

  test('a click on a button doesn\'t also act on what\'s behind it', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const door = (await state(page)).room.doors.find((d: any) => d.kind === 'home');
    // Stand so that the doorway fills the frame, including behind the HUD.
    await page.evaluate((d) => window.__vrb.aim(d.x, d.z - 1.5, [d.x + 0.6, 1.5, d.z]), door);
    const { x, y } = await hudPoint(page, 'lookUp');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(150);
    expect((await state(page)).location.kind).toBe('site');
  });

  test('buttons stay in place in a different window shape', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.setViewportSize({ width: 800, height: 700 });
    await page.waitForTimeout(150);
    const { x, y } = await hudPoint(page, 'forward');
    expect(x).toBeGreaterThan(800 * 0.6);
    expect(x).toBeLessThan(800);
    await page.mouse.move(x, y);
    await expect.poll(async () => (await state(page)).message).toBe('Walk forward (↑)');
  });

  test('losing focus lets go of held buttons', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const { x, y } = await hudPoint(page, 'forward');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.waitForTimeout(300);
    const stopped = (await state(page)).pose.z;
    await page.waitForTimeout(400);
    expect((await state(page)).pose.z).toBe(stopped);
    await page.mouse.up();
  });
});

test.describe('keyboard and mouse', () => {
  test('Space opens the door the ring is on', async ({ page }) => {
    await openApp(page, STANDARD);
    const hut = (await state(page)).huts[0];
    await page.evaluate((h) => window.__vrb.aim(h.doorstep.x, h.doorstep.z, [h.x, 1.15, h.z]), hut);
    await page.waitForTimeout(100);
    await page.keyboard.press('Space');
    await waitIdle(page);
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: ALPHA });
  });

  test('Space still opens the door under the ring when the mouse is resting elsewhere', async ({ page }) => {
    await openApp(page, STANDARD);
    const hut = (await state(page)).huts[0];
    await page.evaluate((h) => window.__vrb.aim(h.doorstep.x, h.doorstep.z, [h.x, 1.15, h.z]), hut);
    await page.mouse.move(20, 300);
    await page.waitForTimeout(100);
    await page.keyboard.press('Space');
    await waitIdle(page);
    expect((await state(page)).location.kind).toBe('site');
  });

  test('Space with nothing to open does nothing', async ({ page }) => {
    await openApp(page, STANDARD);
    // At the sky, since any door in sight can be opened, however far away.
    await page.evaluate(() => window.__vrb.aim(0.2, 2.1, [0.2, 500, -100]));
    await page.waitForTimeout(100);
    await page.keyboard.press('Space');
    await page.waitForTimeout(150);
    const s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.busy).toBe(false);
  });

  test('left and right turn without moving; up and down with Shift look', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const before = await state(page);
    /** Holds an arrow key until the view has moved, then returns the state. */
    const holdUntil = async (key: string, moved: (s: any) => boolean) => {
      await page.keyboard.down(key);
      await expect.poll(async () => moved(await state(page)), { timeout: 10_000 }).toBe(true);
      await page.keyboard.up(key);
      return state(page);
    };

    const turned = await holdUntil('ArrowLeft', (s) => s.pose.yaw > before.pose.yaw + 0.1);
    expect(turned.compass.heading, 'compass follows').toBeGreaterThan(180);

    const back = await holdUntil('ArrowRight', (s) => s.pose.yaw < turned.pose.yaw - 0.1);
    await page.keyboard.down('ShiftLeft');
    const up = await holdUntil('ArrowUp', (s) => s.pitch > 0.1);
    const down = await holdUntil('ArrowDown', (s) => s.pitch < up.pitch - 0.1);
    await page.keyboard.up('ShiftLeft');

    for (const s of [turned, back, up, down]) {
      expect(s.pose.x, 'no sideways movement').toBe(before.pose.x);
      expect(s.pose.z, 'no forward movement').toBe(before.pose.z);
    }
  });

  test('the look stops short of straight up', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => (await state(page)).pitch, { timeout: 15_000 }).toBeGreaterThanOrEqual(1.4);
    await page.waitForTimeout(300);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.up('ShiftLeft');
    expect((await state(page)).pitch).toBe(1.4);
  });

  test('the arrow keys alone walk', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const before = await state(page);
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => (await state(page)).pose.z, { timeout: 10_000 }).toBeLessThan(before.pose.z - 0.1);
    await page.keyboard.up('ArrowUp');
    const moved = await state(page);
    expect(moved.pitch).toBe(before.pitch);
    expect(moved.pose.yaw).toBe(before.pose.yaw);
  });

  test('clicking a door with the mouse opens it, wherever on screen it is', async ({ page }) => {
    await openApp(page, STANDARD);
    await page.evaluate(() => {
      const hut = window.__vrb.state().huts[0];
      // Aim off to one side, so the door isn't under the ring.
      window.__vrb.aim(hut.doorstep.x, hut.doorstep.z, [hut.x + 3, 1.15, hut.z]);
    });
    await page.waitForTimeout(100);
    await expect.poll(async () => (await state(page)).hovered).toBeNull();
    // Move in from the door's own position on screen.
    const door = await page.evaluate(() => {
      const hut = window.__vrb.state().huts[0];
      return { x: hut.x, z: hut.z };
    });
    expect(door).toBeTruthy();
    const found = await findDoorOnScreen(page);
    await page.mouse.click(found.x, found.y);
    await waitIdle(page);
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: ALPHA });
  });

  test('dragging doesn\'t count as clicking what\'s under the mouse', async ({ page }) => {
    await openApp(page, STANDARD);
    await page.evaluate(() => {
      const hut = window.__vrb.state().huts[0];
      window.__vrb.aim(hut.doorstep.x, hut.doorstep.z, [hut.x, 1.15, hut.z]);
    });
    await page.waitForTimeout(100);
    await page.mouse.move(640, 360);
    await page.mouse.down();
    await page.mouse.move(600, 360, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.busy).toBe(false);
  });

  test('moving the mouse aims with it, and using the keys hands back to the ring', async ({ page }) => {
    await openApp(page, STANDARD);
    await page.evaluate(() => {
      const hut = window.__vrb.state().huts[0];
      window.__vrb.aim(hut.doorstep.x, hut.doorstep.z, [hut.x, 1.15, hut.z]);
    });
    await expect.poll(async () => (await state(page)).hovered).toContain('Alpha Outfitters');
    await page.mouse.move(20, 300);
    await expect.poll(async () => (await state(page)).hovered).toBeNull();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await state(page)).hovered).toContain('Alpha Outfitters');
  });
});

/** Sweeps the mouse until the hover status reports a door. */
async function findDoorOnScreen(page: Page): Promise<{ x: number; y: number }> {
  for (let x = 100; x < 1000; x += 40) {
    await page.mouse.move(x, 420);
    await page.waitForTimeout(40);
    if ((await state(page)).hovered?.includes('Alpha Outfitters')) return { x, y: 420 };
  }
  throw new Error('No door under the mouse');
}

test.describe('fitting the window', () => {
  for (const [width, height] of [[1280, 720], [800, 700], [600, 800], [1920, 800]]) {
    test.describe(`loaded at ${width}x${height}`, () => {
      test.use({ viewport: { width, height } });

      // Regression: the HUD assumed 16:9 until the first resize, so it hung off narrower windows.
      test('the HUD is wholly on screen, and small', async ({ page }) => {
        await openApp(page, [{ url: ALPHA }]);
        const bounds = await page.evaluate(() => window.__vrb.hudBounds());
        expect(bounds.length).toBeGreaterThan(5);
        for (const box of bounds) {
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.top).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width);
          expect(box.bottom).toBeLessThanOrEqual(height);
        }
        const left = Math.min(...bounds.map((b) => b.left));
        const right = Math.max(...bounds.map((b) => b.right));
        expect(right, 'near the right edge').toBeGreaterThan(width * 0.9);
        // A column down the right: narrow, though buttons keep a size a finger can hit on a small window.
        expect((right - left) / Math.min(width, height), 'not too wide').toBeLessThan(0.26);
        expect((right - left) / width, 'a narrow column').toBeLessThan(0.3);
      });
    });
  }

  test('the HUD follows a resize too', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.setViewportSize({ width: 700, height: 700 });
    await expect
      .poll(async () => Math.max(...(await page.evaluate(() => window.__vrb.hudBounds())).map((b) => b.right)), { timeout: 10_000 })
      .toBeLessThanOrEqual(700);
  });
});

test.describe('branding and layout', () => {
  test('is called HyperSpace, with a logo and favicon', async ({ page }) => {
    await openApp(page, []);
    await expect(page).toHaveTitle('HyperSpace');
    await expect(page.locator('#brand')).toHaveText('HyperSpace');
    const logo = await page.locator('#brand img').evaluate((img: HTMLImageElement) => ({ loaded: img.naturalWidth > 0, src: img.getAttribute('src') }));
    expect(logo).toEqual({ loaded: true, src: '/logo.svg' });
    const icon = await page.locator('link[rel="icon"]').getAttribute('href');
    expect((await page.request.get(icon as string)).ok()).toBe(true);
  });

  test('the name is top-right, clear of the compass, and the help text at the bottom, clear of the VR button', async ({ page }) => {
    await openApp(page, []);
    const brand = (await page.locator('#brand').boundingBox())!;
    const help = (await page.locator('#help').boundingBox())!;
    const xrSupported = await page.evaluate(async () => {
      try { return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'); }
      catch { return false; }
    });
    await expect(page.locator('#VRButton')).toHaveCount(xrSupported ? 1 : 0);
    expect(brand.x).toBeGreaterThan(1280 / 2);
    expect(brand.y).toBeLessThan(40);
    // Straight above the compass and everything else, its right edge in line with theirs.
    const hud = await page.evaluate(() => window.__vrb.hudBounds());
    for (const control of hud) expect(brand.y + brand.height).toBeLessThanOrEqual(control.top + 1);
    const right = Math.max(...hud.map((control) => control.right));
    expect(Math.abs(brand.x + brand.width - right)).toBeLessThan(12);
    expect(help.y + help.height).toBeGreaterThan(720 - 40);
    if (xrSupported) {
      const vr = (await page.locator('#VRButton').boundingBox())!;
      expect(help.x + help.width).toBeLessThanOrEqual(vr.x);
      expect(vr.x + vr.width).toBeLessThanOrEqual(1280);
    }
    await expect(page.locator('#help')).toContainText('Space');
  });
});

test.describe('the bookmark editor', () => {
  const panel = (page: Page) => page.locator('#bookmarks');
  const openPanel = async (page: Page) => {
    await clickHud(page, 'bookmarks');
    await expect(panel(page)).toBeVisible();
  };
  const manage = (page: Page) => panel(page).getByRole('button', { name: 'Manage' }).click();
  const addSite = async (page: Page, address: string, name = '') => {
    if (!(await page.locator('#add-site-address').isVisible())) await manage(page);
    await page.locator('#add-site-address').fill(address);
    await page.locator('#add-site-name').fill(name);
    await page.locator('#add-site-address').press('Enter');
  };
  const hutCount = async (page: Page, n: number) => {
    await expect.poll(async () => (await state(page)).huts.length, { timeout: 15_000 }).toBe(n);
    await expect.poll(async () => (await state(page)).busy, { timeout: 15_000 }).toBe(false);
  };

  test('the + button adds a cabin, leaving the others where they are', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }, { url: LONG }]);
    const before = (await state(page)).huts;
    await openPanel(page);
    await addSite(page, BETA, 'My bakery');
    await hutCount(page, 3);
    await expect(panel(page)).toBeHidden();
    const after = (await state(page)).huts;
    expect(after[0].x).toBe(before[0].x);
    expect(after[1].z).toBe(before[1].z);
    expect((await state(page)).pathCount).toBe(3);
    // Its door works, and shows the name it was given, whatever the site calls itself.
    await page.waitForTimeout(500);
    expect((await state(page)).huts[2].title).toBe('My bakery');
    await openHut(page, 2);
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: BETA });
  });

  test('says which way to find the new cabin', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await openPanel(page);
    await addSite(page, BETA, 'My bakery');
    await hutCount(page, 2);
    await expect.poll(async () => (await state(page)).message).toMatch(/^My bakery: its cabin is to the (N|NE|E|SE|S|SW|W|NW)$/);
  });

  test('added sites are still there after a reload, and can be removed', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await openPanel(page);
    await addSite(page, BETA, 'My bakery');
    await hutCount(page, 2);

    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    await hutCount(page, 2);

    await openPanel(page);
    await manage(page);
    await expect(panel(page).locator('ul.sites li')).toHaveCount(2);
    await page.getByRole('button', { name: 'Remove My bakery' }).click();
    await page.getByRole('button', { name: 'Yes, remove My bakery' }).click();
    await expect(panel(page).locator('ul.sites li')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await hutCount(page, 1);

    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    await hutCount(page, 1);
  });

  test('explains what\'s wrong with a bad address, and stays open', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await openPanel(page);
    await addSite(page, 'not a site');
    await expect(panel(page).locator('.add-error')).toContainText("doesn't look like a web address");
    await addSite(page, ALPHA);
    await expect(panel(page).locator('.add-error')).toContainText('already has a cabin');
    await expect(panel(page)).toBeVisible();
    expect((await state(page)).huts).toHaveLength(1);
  });

  test('the panel doesn\'t cover the HUD, or leave the window', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await openPanel(page);
    const box = (await panel(page).boundingBox())!;
    const hud = await page.evaluate(() => window.__vrb.hudBounds());
    for (const control of hud) expect(box.x + box.width <= control.left || box.y >= control.bottom).toBe(true);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(720);
  });

  test('sites from the bookmarks file can be removed too, and stay removed', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }, { url: BETA, title: 'Bakery' }]);
    await openPanel(page);
    await manage(page);
    await page.getByRole('button', { name: 'Remove Bakery' }).click();
    await page.getByRole('button', { name: 'Yes, remove Bakery' }).click();
    await page.keyboard.press('Escape');
    await hutCount(page, 1);
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    await hutCount(page, 1);
  });

  test('renaming a site keeps the name on its door, even after a reload', async ({ page }) => {
    await openApp(page, [{ url: ALPHA, title: 'First' }]);
    await openPanel(page);
    await manage(page);
    await page.getByRole('button', { name: /^Edit / }).click();
    await panel(page).locator('.edit-name').fill('Renamed');
    await panel(page).locator('.save').click();
    await expect(panel(page).locator('ul.sites li strong')).toHaveText('Renamed');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await state(page)).huts[0].title, { timeout: 15_000 }).toBe('Renamed');
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    await expect.poll(async () => (await state(page)).previewsDone).toBeGreaterThanOrEqual(1);
    expect((await state(page)).huts[0].title).toBe('Renamed');
  });

  test('changing an address points the cabin at the new site', async ({ page }) => {
    await openApp(page, [{ url: ALPHA, title: 'First' }]);
    await openPanel(page);
    await manage(page);
    await page.getByRole('button', { name: /^Edit / }).click();
    await panel(page).locator('.edit-address').fill(BETA);
    await panel(page).locator('.edit-address').press('Enter');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await state(page)).huts[0].title, { timeout: 15_000 }).toBe('Beta Bakery');
    await openHut(page, 0);
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: BETA });
  });

  test('refuses an address that would duplicate another cabin, or isn\'t one', async ({ page }) => {
    await openApp(page, [{ url: ALPHA, title: 'First' }, { url: BETA, title: 'Second' }]);
    await openPanel(page);
    await manage(page);
    await page.getByRole('button', { name: 'Edit First' }).click();
    await panel(page).locator('.edit-address').fill(BETA);
    await panel(page).locator('.save').click();
    await expect(panel(page).locator('li .error')).toContainText('already has a cabin');
    await panel(page).locator('.edit-address').fill('nonsense');
    await panel(page).locator('.save').click();
    await expect(panel(page).locator('li .error')).toContainText("doesn't look like a web address");
  });

  test('reordering is applied once the panel closes, and is remembered', async ({ page }) => {
    await openApp(page, [{ url: ALPHA, title: 'First' }, { url: BETA, title: 'Second' }]);
    const before = (await state(page)).huts;
    await openPanel(page);
    await manage(page);
    await page.getByRole('button', { name: /^Move First down/ }).click();
    await expect(panel(page).locator('ul.sites li strong').first()).toHaveText('Second');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await state(page)).huts[0].title, { timeout: 15_000 }).toBe('Beta Bakery');
    const after = (await state(page)).huts;
    expect(after[0].x).toBe(before[0].x);
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    await expect.poll(async () => (await state(page)).huts[0].title, { timeout: 15_000 }).toBe('Beta Bakery');
  });

  test('Reset list goes back to the bookmarks file', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await openPanel(page);
    await addSite(page, BETA);
    await hutCount(page, 2);
    await openPanel(page);
    await manage(page);
    await page.getByRole('button', { name: 'Reset list' }).click();
    await page.getByRole('button', { name: 'Really reset?' }).click();
    await expect(panel(page).locator('ul.sites li')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await hutCount(page, 1);
  });

  test('Move to takes you to the door of that cabin, looking at it', async ({ page }) => {
    await openApp(page, [{ url: ALPHA, title: 'First' }, { url: BETA, title: 'Second' }]);
    await openPanel(page);
    await page.getByRole('button', { name: 'Move to Second' }).click();
    await expect(panel(page)).toBeHidden();
    await expect.poll(async () => (await state(page)).busy, { timeout: 15_000 }).toBe(false);
    const s = await state(page);
    const hut = s.huts[1];
    // Standing back from it, on its side.
    const fromDoorstep = Math.hypot(s.pose.x - hut.doorstep.x, s.pose.z - hut.doorstep.z);
    expect(fromDoorstep).toBeGreaterThan(2);
    expect(fromDoorstep).toBeLessThan(4);
    expect(Math.hypot(s.pose.x - hut.x, s.pose.z - hut.z)).toBeGreaterThan(Math.hypot(hut.doorstep.x - hut.x, hut.doorstep.z - hut.z));
    // Then the ring is on the door, so that it opens straight away.
    await page.waitForTimeout(150);
    await page.keyboard.press('Space');
    await waitIdle(page);
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: BETA });
  });

  test('Move to works from inside a building, coming back out', async ({ page }) => {
    await openApp(page, [{ url: ALPHA, title: 'First' }, { url: BETA, title: 'Second' }]);
    await openHut(page, 0);
    await openPanel(page);
    await page.getByRole('button', { name: 'Move to Second' }).click();
    await expect.poll(async () => (await state(page)).worldVisible, { timeout: 15_000 }).toBe(true);
    await expect.poll(async () => (await state(page)).busy, { timeout: 15_000 }).toBe(false);
    const s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.depth).toBe(0);
    expect(Math.hypot(s.pose.x - s.huts[1].doorstep.x, s.pose.z - s.huts[1].doorstep.z)).toBeLessThan(4);
  });

  test('Move to uses the edited list when it was changed first', async ({ page }) => {
    await openApp(page, [{ url: ALPHA, title: 'First' }, { url: BETA, title: 'Second' }]);
    await openPanel(page);
    await manage(page);
    await page.getByRole('button', { name: 'Remove First' }).click();
    await page.getByRole('button', { name: 'Yes, remove First' }).click();
    await page.getByRole('button', { name: 'Move to Second' }).click();
    await hutCount(page, 1);
    const s = await state(page);
    expect(Math.hypot(s.pose.x - s.huts[0].doorstep.x, s.pose.z - s.huts[0].doorstep.z)).toBeLessThan(4);
  });

  test('typing in the panel doesn\'t walk, navigate or open things', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const before = await state(page);
    await page.keyboard.press('KeyB');
    await expect(panel(page)).toBeVisible();
    await manage(page);
    await expect(page.locator('#add-site-address'), 'the N that opened it stays out').toHaveValue('');
    await page.keyboard.type('www wasd h e');
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(250);
    const after = await state(page);
    expect(after.pose).toEqual(before.pose);
    expect(after.location).toEqual(before.location);
    expect(after.busy).toBe(false);
    await expect(page.locator('#add-site-address')).toHaveValue('www wasd h ');
  });

  test('opens as a list of places to go, and Manage brings the rest', async ({ page }) => {
    await openApp(page, [{ url: ALPHA, title: 'First' }, { url: BETA, title: 'Second' }]);
    await openPanel(page);
    await expect(panel(page).locator('ul.sites li')).toHaveCount(2);
    await expect(panel(page).getByRole('button', { name: 'Move to First' })).toBeVisible();
    for (const name of ['Edit First', 'Remove First', 'Reset list', 'Refresh titles and logos', 'Add cabin']) {
      await expect(panel(page).getByRole('button', { name })).toBeHidden();
    }
    await expect(page.locator('#add-site-address')).toBeHidden();
    await manage(page);
    for (const name of ['Edit First', 'Remove First', 'Move First down, further from the start', 'Reset list', 'Add cabin', 'Move to First']) {
      await expect(panel(page).getByRole('button', { name, exact: true })).toBeVisible();
    }
  });

  test('removing asks first, and can be called off', async ({ page }) => {
    await openApp(page, [{ url: ALPHA, title: 'First' }, { url: BETA, title: 'Second' }]);
    await openPanel(page);
    await manage(page);
    await page.getByRole('button', { name: 'Remove First' }).click();
    await expect(panel(page).locator('li.confirming')).toContainText('Remove First?');
    await page.getByRole('button', { name: 'Keep First' }).click();
    await expect(panel(page).locator('ul.sites li')).toHaveCount(2);
    await expect(panel(page).getByRole('button', { name: 'Remove First' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    expect((await state(page)).huts).toHaveLength(2);
  });

  test('the HUD has a labelled button for it', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const { x, y } = await hudPoint(page, 'bookmarks');
    await page.mouse.move(x, y);
    await expect.poll(async () => (await state(page)).message).toBe('Bookmarks (B)');
    await page.mouse.down();
    await page.mouse.up();
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).locator('h2')).toHaveText('Bookmarks');
  });

  test('after pressing Manage, you can type straight away', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await openPanel(page);
    await manage(page);
    await expect(page.locator('#add-site-address')).toBeFocused();
    await page.keyboard.type('nasa.gov');
    await expect(page.locator('#add-site-address')).toHaveValue('nasa.gov');
  });

  test('Escape closes it even with focus elsewhere', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await openPanel(page);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
  });

  test('Escape and Close dismiss it, and the keys work again', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await openPanel(page);
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
    await openPanel(page);
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(panel(page)).toBeHidden();
    const before = (await state(page)).pose;
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => (await state(page)).pose.z, { timeout: 10_000 }).toBeLessThan(before.z - 0.1);
    await page.keyboard.up('ArrowUp');
  });

  test('a site can be added from inside a building, without disturbing it', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const before = await state(page);
    await openPanel(page);
    await addSite(page, `${FIXTURES}/spa.html`);
    await hutCount(page, 4);
    const after = await state(page);
    expect(after.location).toEqual(before.location);
    expect(after.worldVisible).toBe(false);
    await openRoomDoor(page, (d) => d.kind === 'home');
    const out = await state(page);
    expect(out.location).toEqual({ kind: 'world' });
    expect(out.worldVisible).toBe(true);
  });

  test('the sky stays the same when the village grows', async ({ page }) => {
    const brightSky = () => page.evaluate(() => {
      window.__vrb.aim(0, 1.5, [0, 500, -100]);
      // Left of the middle, because the ring there comes and goes between frames.
      return window.__vrb.canvasPixels(200, 200, 400, 300).filter((_, i) => i % 4 === 0 ).reduce((n, v) => n + (v > 90 ? 1 : 0), 0);
    });
    await openApp(page, [{ url: ALPHA }]);
    const first = await brightSky();
    await openPanel(page);
    await addSite(page, BETA);
    await hutCount(page, 2);
    await page.mouse.move(5, 300);
    expect(await brightSky()).toBe(first);
  });
});

test.describe('a larger village', () => {
  const MANY = Array.from({ length: 17 }, (_, i) => ({ title: `Site ${i}`, url: `${FIXTURES}/alpha/page-${i}.html` }));

  test('opens with 17 cabins, every one reachable, not in a circle', async ({ page }) => {
    const errors = watchForErrors(page);
    await openApp(page, MANY);
    const { huts, pathCount } = await state(page);
    expect(huts).toHaveLength(17);
    expect(pathCount).toBe(17);
    const radii = huts.map((h: any) => Math.hypot(h.x, h.z));
    expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(15);
    // Far-flung cabins work too.
    const farthest = radii.indexOf(Math.max(...radii));
    await openHut(page, farthest);
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: MANY[farthest].url });
    expect(errors).toEqual([]);
  });
});

test.describe('page-level hardening', () => {
  test('the built page carries a CSP', async ({ page }) => {
    await page.route('**/bookmarks.json', (route) => route.fulfill({ json: [] }));
    await page.goto('/app/');
    const csp = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("connect-src 'self'");
  });

  test('the app is at /app/, among the landing, about, contact, privacy and terms pages', async ({ page, request }) => {
    for (const path of ['/', '/about/', '/contact/', '/privacy/', '/terms/']) {
      const response = await request.get(path);
      expect(response.status()).toBe(200);
      const csp = response.headers()['content-security-policy'];
      expect(csp).toContain("script-src 'self'");
      expect(csp).not.toContain('blob:');
    }
    const redirect = await request.get('/app?debug', { maxRedirects: 0 });
    expect(redirect.status()).toBe(301);
    expect(redirect.headers()['location']).toBe('/app/?debug');
    await page.route('**/bookmarks.json', (route) => route.fulfill({ json: [] }));
    await page.goto('/app');
    expect(new URL(page.url()).pathname).toBe('/app/');
    await page.waitForSelector('canvas');
  });

  test('the debug surface is off by default', async ({ page }) => {
    await page.route('**/bookmarks.json', (route) => route.fulfill({ json: [] }));
    await page.goto('/app/');
    await page.waitForSelector('canvas');
    expect(await page.evaluate(() => typeof window.__vrb)).toBe('undefined');
  });

  test('without WebXR hardware, no unsupported message or VR button is shown', async ({ page }) => {
    await openApp(page, []);
    const supported = await page.evaluate(async () => {
      try { return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'); }
      catch { return false; }
    });
    if (!supported) await expect(page.locator('#VRButton')).toHaveCount(0);
    await expect(page.locator('canvas')).toBeVisible();
  });
});

test.describe('main content', () => {
  test('the far wall carries the page\'s main image, large', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const { room } = await state(page);
    const onFarWall = room.posters.filter((p: any) => p.rotationY === 0);
    expect(onFarWall.flatMap((p: any) => p.images).join(' ')).toContain('hero.svg');
    for (const poster of onFarWall) expect(poster.z).toBeLessThan(-room.length / 2 + 0.1);
    expect(Math.max(...onFarWall.map((p: any) => p.widthM))).toBeGreaterThan(3);
  });

  test('the far wall\'s posters and door don\'t collide', async ({ page }) => {
    await openApp(page, [{ url: LONG }]);
    await openHut(page, 0);
    const { room } = await state(page);
    const next = room.doors.find((d: any) => d.kind === 'next');
    for (const poster of room.posters.filter((p: any) => p.rotationY === 0)) {
      expect(poster.x + poster.widthM / 2).toBeLessThan(next.x - 0.6);
      expect(poster.y + poster.heightM / 2).toBeLessThan(4.4);
      expect(poster.y - poster.heightM / 2).toBeGreaterThan(0);
    }
  });

  test('adverts are left off, and the story joined up', async ({ page }) => {
    const url = `${FIXTURES}/logos/ads.html`;
    await openApp(page, [{ url }]);
    await openHut(page, 0);
    const { room } = await state(page);
    const text = room.posters.map((p: any) => p.text).join(' ');
    expect(text).toContain('And more of the story');
    expect(text).toContain('stays');
    for (const advert of ['Buy our excellent', 'Google text', 'Clicky', 'Banner advert', 'Sponsored', 'Advertisement']) expect(text).not.toContain(advert);
    expect(room.posters.flatMap((p: any) => p.images)).toEqual([]);
  });

  test('content inside <main> comes before what surrounds it', async ({ page }) => {
    await openApp(page, [{ url: `${FIXTURES}/logos/main.html` }]);
    const model = await page.evaluate((u) => window.__vrb.siteModel(u), `${FIXTURES}/logos/main.html`);
    const first = model.blocks[0];
    expect(first.runs.map((r: any) => r.text).join('')).toBe('The story itself');
    const all = JSON.stringify(model.blocks);
    expect(all.indexOf('The story itself')).toBeLessThan(all.indexOf('Free delivery notice'));
  });
});

test.describe('logos', () => {
  const logoOf = (page: Page, url: string) => page.evaluate((u) => window.__vrb.siteModel(u).then((m: any) => m.logo), url);

  test('white artwork made for a dark header gets a panel it shows up on', async ({ page }) => {
    const url = `${FIXTURES}/logos/white.html`;
    await openApp(page, [{ url }]);
    const logo = await logoOf(page, url);
    expect(logo.background).toBe('#000000');
  });

  test('a blank logo gives way to the site\'s icon', async ({ page }) => {
    const url = `${FIXTURES}/logos/blank.html`;
    await openApp(page, [{ url }]);
    const logo = await logoOf(page, url);
    expect(decodeURIComponent(logo.src)).toContain('/alpha/icon.svg');
  });

  test('an inline logo keeps colours that came from the page\'s CSS', async ({ page }) => {
    const url = `${FIXTURES}/logos/css.html`;
    await openApp(page, [{ url }]);
    const logo = await logoOf(page, url);
    const svg = decodeURIComponent(logo.src);
    expect(svg).toContain('fill:rgb(255, 0, 0)');
    expect(svg).toContain('fill:rgb(0, 0, 255)');
    // Pixels from both parts survive being drawn away from the page.
    const colours = await page.evaluate(async (src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 40;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0, 40, 40);
      return [Array.from(ctx.getImageData(5, 20, 1, 1).data), Array.from(ctx.getImageData(35, 20, 1, 1).data)];
    }, logo.src);
    expect(colours[0].slice(0, 3)).toEqual([255, 0, 0]);
    expect(colours[1].slice(0, 3)).toEqual([0, 0, 255]);
  });

  test('a logo drawn from a shared symbol survives', async ({ page }) => {
    const url = `${FIXTURES}/logos/sprite.html`;
    await openApp(page, [{ url }]);
    const logo = await logoOf(page, url);
    expect(decodeURIComponent(logo.src)).toContain('id="mark"');
  });
});

test.describe('door titles and the cache', () => {
  const proxyCalls = (page: Page) => {
    const calls: string[] = [];
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.pathname === '/api/fetch') calls.push(url.searchParams.get('url') ?? '');
    });
    return calls;
  };

  test('doors take the title of the page behind them', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await expect.poll(async () => (await state(page)).linkDoors.map((d: any) => d.title).join('|'), { timeout: 15_000 }).toContain('Gear');
  });

  test('a door whose target can\'t be read keeps the link\'s own words', async ({ page }) => {
    await openApp(page, [{ url: `${FIXTURES}/logos/deadlink.html` }]);
    await openHut(page, 0);
    await page.waitForTimeout(1500);
    expect((await state(page)).linkDoors[0].title).toBe('Gone away');
  });

  test('a second visit dresses the cabins from the cache, with no requests', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const dressed = (await state(page)).huts[0].title;
    expect(dressed).toBe('Alpha Outfitters');
    // The cache is written just after a change.
    await page.waitForTimeout(500);
    const calls = proxyCalls(page);
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb && window.__vrb.state().previewsDone >= 1);
    expect((await state(page)).huts[0].title).toBe(dressed);
    expect(calls).toEqual([]);
  });

  test('logos are kept in the cache as image data', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.waitForTimeout(500);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('vr-browser.page-info') ?? '{}'));
    const logos = Object.values(saved.logos) as string[];
    expect(logos.length).toBeGreaterThan(0);
    for (const logo of logos) expect(logo.startsWith('data:image/')).toBe(true);
  });

  test('a door\'s title lookup is only made once', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await expect.poll(async () => (await state(page)).linkDoors.map((d: any) => d.title).join('|'), { timeout: 15_000 }).toContain('Gear');
    await page.waitForTimeout(500);
    await clickCrumb(page, 0);
    await waitIdle(page);
    const calls = proxyCalls(page);
    await openHut(page, 0);
    await page.waitForTimeout(1000);
    expect(calls.filter((c) => c.endsWith('gear.html'))).toEqual([]);
    expect((await state(page)).linkDoors.map((d: any) => d.title).join('|')).toContain('Gear');
  });

  test('Refresh titles and logos forgets them, and fetches again', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.waitForTimeout(500);
    await clickHud(page, 'bookmarks');
    await page.getByRole('button', { name: 'Manage' }).click();
    await page.getByRole('button', { name: 'Refresh titles and logos' }).click();
    const calls = proxyCalls(page);
    await page.keyboard.press('Escape');
    await expect.poll(() => page.evaluate(() => localStorage.getItem('vr-browser.page-info')), { timeout: 30_000 }).toContain('Alpha');
    expect((await state(page)).huts[0].title).toBe('Alpha Outfitters');
    expect(calls).toContain(ALPHA);
  });
});

test.describe('the search podium', () => {
  const FAKE_RESULTS = (target: string) => {
    const link = `https://www.bing.com/ck/a?!&&p=abc&u=a1${Buffer.from(target).toString('base64url')}&ntb=1`;
    return `<!doctype html><title>x - Search</title><ol><li class="b_algo"><h2><a href="${link}">Result <strong>one</strong></a></h2><div class="b_caption"><p>The first result's summary.</p></div></li>
      <li class="b_algo"><h2><a href="javascript:alert(1)">Not a result</a></h2></li></ol>`;
  };
  const answerSearch = async (page: Page, body: string, status = 200) => {
    await page.route((url) => url.pathname === '/api/fetch' && (url.searchParams.get('url') ?? '').startsWith('https://www.bing.com/'), (route) =>
      route.fulfill({ status, contentType: 'text/html', headers: { 'X-Final-URL': 'https://www.bing.com/search' }, body }));
  };
  const typeSearch = async (page: Page, text: string) => {
    await page.evaluate(() => window.__vrb.aimAtPodium(0.5, 0.22));
    await activateClick(page);
    await expect.poll(async () => (await state(page)).search.typing).toBe(true);
    await page.keyboard.type(text);
  };
  const activateClick = async (page: Page) => {
    await page.waitForTimeout(100);
    await page.evaluate(() => window.__vrb.activate());
  };

  test('stands in the middle, and its box takes typing without walking', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await typeSearch(page, 'wasd');
    await page.waitForTimeout(200);
    const s = await state(page);
    expect(s.search.text).toBe('wasd');
    expect(s.pose.z).toBeCloseTo(1.5);
    expect(s.location).toEqual({ kind: 'world' });
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await state(page)).search.typing).toBe(false);
  });

  test('its keys type, so that it works without a keyboard', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    // The q key: top letter row, far left. Then the delete key at the end of the bottom letter row.
    await page.evaluate(() => window.__vrb.aimAtPodium(0.07, 0.52));
    await activateClick(page);
    await expect.poll(async () => (await state(page)).search.text).toBe('q');
    await page.evaluate(() => window.__vrb.aimAtPodium(0.93, 0.78));
    await activateClick(page);
    await expect.poll(async () => (await state(page)).search.text).toBe('');
  });

  test('walking into it goes around it, on to what\'s beyond', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => (await state(page)).pose.z, { timeout: 15_000 }).toBeLessThan(-1);
    await page.keyboard.up('ArrowUp');
  });

  test('a search puts up a cabin of results, which you can enter and leave by', async ({ page }) => {
    const errors = watchForErrors(page);
    await answerSearch(page, FAKE_RESULTS(BETA));
    await openApp(page, [{ url: ALPHA }]);
    expect((await state(page)).search.cabin).toBeNull();
    await typeSearch(page, 'bread');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await state(page)).search.cabin?.title, { timeout: 15_000 }).toBe('Search: bread');
    await expect.poll(async () => (await state(page)).message).toMatch(/^Results for bread: the new cabin to the /);

    const cabin = (await state(page)).search.cabin;
    await page.waitForTimeout(800);
    await page.evaluate((c) => {
      const dx = c.x - c.doorstep.x;
      const dz = c.z - c.doorstep.z;
      const length = Math.hypot(dx, dz);
      window.__vrb.aim(c.doorstep.x, c.doorstep.z, [c.doorstep.x + (dx / length) * 1.4, 1.15, c.doorstep.z + (dz / length) * 1.4]);
    }, cabin);
    await activateAndSettle(page);
    const inside = await state(page);
    expect(inside.location).toMatchObject({ kind: 'site', url: cabin.url });
    const doors = inside.room.doors.filter((d: any) => d.kind === 'link');
    expect(doors.map((d: any) => d.href)).toEqual([BETA]);
    expect(doors[0].label).toBe('Result one');
    const words = inside.room.posters.map((p: any) => p.text).join(' ');
    expect(words).toContain('Search: bread');
    expect(words).toContain("The first result's summary.");
    expect(words).not.toContain('Not a result');

    // The result's door goes to the real page.
    await openRoomDoor(page, (d) => d.kind === 'link');
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: BETA });
    expect(errors).toEqual([]);
  });

  test('the Search key works, and the same cabin takes the next search', async ({ page }) => {
    await answerSearch(page, FAKE_RESULTS(BETA));
    await openApp(page, [{ url: ALPHA }]);
    await typeSearch(page, 'one');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await state(page)).search.cabin?.title, { timeout: 15_000 }).toBe('Search: one');
    const colliders = (await state(page)).search.cabin;
    await typeSearch(page, ' two');
    await page.keyboard.press('Escape');
    // The Search key, at the end of the bottom row.
    await page.evaluate(() => window.__vrb.aimAtPodium(0.85, 0.9));
    await activateClick(page);
    await expect.poll(async () => (await state(page)).search.cabin?.title, { timeout: 15_000 }).toBe('Search: one two');
    expect((await state(page)).search.cabin.x).toBe(colliders.x);
  });

  test('falls back to Wikipedia when the search engine answers with a captcha', async ({ page }) => {
    await answerSearch(page, '<!doctype html><title>Captcha</title><p>Prove you are human</p>');
    await page.route((url) => url.pathname === '/api/fetch' && (url.searchParams.get('url') ?? '').includes('wikipedia.org/w/api.php'), (route) =>
      route.fulfill({ json: { query: { search: [{ title: 'Bread', snippet: 'A <span>staple</span> food' }] } } }));
    await openApp(page, [{ url: ALPHA }]);
    await typeSearch(page, 'bread');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await state(page)).search.cabin?.title, { timeout: 15_000 }).toBe('Search: bread');
    const model = await page.evaluate((u) => window.__vrb.siteModel(u), (await state(page)).search.cabin.url);
    expect(model.description).toContain('Wikipedia');
    expect(model.links[0]).toMatchObject({ href: 'https://en.wikipedia.org/wiki/Bread', detail: 'A staple food' });
  });

  test('says so when there are no results, and puts up no cabin', async ({ page }) => {
    await answerSearch(page, '<!doctype html><title>x</title><p>Nothing</p>');
    await page.route((url) => url.pathname === '/api/fetch' && (url.searchParams.get('url') ?? '').includes('wikipedia.org/w/api.php'), (route) =>
      route.fulfill({ json: { query: { search: [] } } }));
    await openApp(page, [{ url: ALPHA }]);
    await typeSearch(page, 'zzzz');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await state(page)).message, { timeout: 15_000 }).toBe('Nothing found for "zzzz"');
    expect((await state(page)).search.cabin).toBeNull();
  });

  test('an empty search does nothing', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await typeSearch(page, '   ');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const s = await state(page);
    expect(s.search.cabin).toBeNull();
    expect(s.search.text).toBe('   ');
    expect(s.message).not.toMatch(/Searching|Nothing|Results/);
  });

  test('the results cabin survives the village changing', async ({ page }) => {
    await answerSearch(page, FAKE_RESULTS(BETA));
    await openApp(page, [{ url: ALPHA }]);
    await typeSearch(page, 'bread');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await state(page)).search.cabin?.title, { timeout: 15_000 }).toBe('Search: bread');
    await page.keyboard.press('KeyB');
    await page.getByRole('button', { name: 'Manage' }).click();
    await page.locator('#add-site-address').fill(BETA);
    await page.locator('#add-site-address').press('Enter');
    await expect.poll(async () => (await state(page)).huts.length, { timeout: 15_000 }).toBe(2);
    await expect.poll(async () => (await state(page)).busy, { timeout: 15_000 }).toBe(false);
    expect((await state(page)).search.cabin.title).toBe('Search: bread');
  });

});

test.describe('turning and stepping sideways', () => {
  const holdUntil = async (page: Page, key: string, moved: (s: any) => boolean) => {
    await page.keyboard.down(key);
    await expect.poll(async () => moved(await state(page)), { timeout: 10_000 }).toBe(true);
    await page.keyboard.up(key);
    return state(page);
  };

  for (const [left, right] of [['ArrowLeft', 'ArrowRight']]) {
    test(`${left} and ${right} turn, and stay put`, async ({ page }) => {
      await openApp(page, [{ url: ALPHA }]);
      const before = await state(page);
      const turned = await holdUntil(page, left, (s) => s.pose.yaw > before.pose.yaw + 0.1);
      const back = await holdUntil(page, right, (s) => s.pose.yaw < turned.pose.yaw - 0.05);
      for (const s of [turned, back]) expect([s.pose.x, s.pose.z]).toEqual([before.pose.x, before.pose.z]);
    });

    test(`Shift with ${left} and ${right} steps sideways, without turning`, async ({ page }) => {
      await openApp(page, [{ url: ALPHA }]);
      const before = await state(page);
      await page.keyboard.down('ShiftLeft');
      const stepped = await holdUntil(page, left, (s) => s.pose.x < before.pose.x - 0.2);
      const back = await holdUntil(page, right, (s) => s.pose.x > stepped.pose.x + 0.2);
      await page.keyboard.up('ShiftLeft');
      for (const s of [stepped, back]) expect(s.pose.yaw).toBe(before.pose.yaw);
    });
  }

  test('up and down still walk', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const before = await state(page);
    const walked = await holdUntil(page, 'ArrowDown', (s) => s.pose.z > before.pose.z + 0.2);
    expect(walked.pitch).toBe(0);
    await holdUntil(page, 'ArrowUp', (s) => s.pose.z < walked.pose.z - 0.1);
  });
});

test.describe('the speed slider', () => {
  const clickAt = async (page: Page, fraction: number) => {
    const point = await page.evaluate((f) => window.__vrb.sliderPoint(f), fraction);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.up();
  };
  /** Distance covered per second while holding a key. */
  const walkRate = async (page: Page) => {
    const start = (await state(page)).pose;
    const startTime = Date.now();
    await page.keyboard.down('ArrowDown');
    await page.waitForTimeout(1000);
    await page.keyboard.up('ArrowDown');
    const end = (await state(page)).pose;
    return Math.hypot(end.x - start.x, end.z - start.z) / ((Date.now() - startTime) / 1000);
  };

  test('starts at normal speed', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    expect((await state(page)).speed).toBe(1);
  });

  test('clicking along it sets the speed, and doesn\'t turn you', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const before = (await state(page)).pose;
    await clickAt(page, 1);
    await expect.poll(async () => (await state(page)).speed).toBeGreaterThan(3.5);
    await clickAt(page, 0);
    await expect.poll(async () => (await state(page)).speed).toBeLessThan(0.3);
    expect((await state(page)).pose).toEqual(before);
    expect((await state(page)).location).toEqual({ kind: 'world' });
  });

  test('can be dragged, even past its end', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const start = await page.evaluate(() => window.__vrb.sliderPoint(0.5));
    const before = (await state(page)).pose.yaw;
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(start.x - 400, start.y + 50, { steps: 5 });
    await expect.poll(async () => (await state(page)).speed).toBe(0.25);
    await page.mouse.up();
    expect((await state(page)).pose.yaw).toBe(before);
    // Once let go, moving the mouse no longer changes it.
    await page.mouse.move(start.x, start.y);
    await page.waitForTimeout(100);
    expect((await state(page)).speed).toBe(0.25);
  });

  test('really changes how fast you go', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await clickAt(page, 0);
    await expect.poll(async () => (await state(page)).speed).toBeLessThan(0.3);
    const slow = await walkRate(page);
    await clickAt(page, 1);
    await expect.poll(async () => (await state(page)).speed).toBeGreaterThan(3.5);
    const fast = await walkRate(page);
    expect(fast).toBeGreaterThan(slow * 2);
  });

  test('is remembered', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await clickAt(page, 1);
    await expect.poll(async () => (await state(page)).speed).toBeGreaterThan(3.5);
    const speed = (await state(page)).speed;
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    expect((await state(page)).speed).toBeCloseTo(speed, 1);
  });

  test('ignores nonsense left in storage', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('vr-browser.speed', '9999'); } catch { /* sandboxed source frames have no storage */ } });
    await openApp(page, [{ url: ALPHA }]);
    expect((await state(page)).speed).toBe(4);
  });

  test('shows its value when hovered', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const point = await page.evaluate(() => window.__vrb.sliderPoint(0.5));
    await page.mouse.move(point.x, point.y);
    await expect.poll(async () => (await state(page)).message).toBe('Movement speed: 1×');
  });
});

test.describe('movement always stops', () => {
  /** Starts walking, and checks it has begun. */
  const startWalking = async (page: Page) => {
    const before = (await state(page)).pose;
    await page.keyboard.down('ArrowDown');
    await expect.poll(async () => (await state(page)).pose.z, { timeout: 10_000 }).toBeGreaterThan(before.z + 0.05);
  };
  const expectStopped = async (page: Page) => {
    expect((await state(page)).heldKeys).toEqual([]);
    const at = (await state(page)).pose;
    await page.waitForTimeout(300);
    expect((await state(page)).pose).toEqual(at);
  };
  /** Lifts the real key, so that it can't leak out of a test. */
  const lift = (page: Page) => page.keyboard.up('ArrowDown');

  test('on releasing the key', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await startWalking(page);
    await lift(page);
    await expectStopped(page);
  });

  test('when the window loses focus', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await startWalking(page);
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await expectStopped(page);
    await lift(page);
  });

  test('when a context menu opens, which swallows the release', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await startWalking(page);
    await page.evaluate(() => window.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })));
    await expectStopped(page);
    await lift(page);
  });

  test('when the tab is hidden', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await startWalking(page);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await expectStopped(page);
    await lift(page);
  });

  test('when Cmd goes down, as a Mac then hides the release', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await startWalking(page);
    await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'MetaLeft', metaKey: true })));
    await expectStopped(page);
    await lift(page);
  });

  test('repeats arriving after that don\'t start it again', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await startWalking(page);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowDown', repeat: true }));
    });
    await expectStopped(page);
    await lift(page);
  });

  test('a shortcut isn\'t taken for a key press', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB', metaKey: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', metaKey: true }));
    });
    const s = await state(page);
    expect(s.panelOpen).toBe(false);
    expect(s.heldKeys).toEqual([]);
  });

  test('when a held HUD button\'s release is missed, as outside the window', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const before = (await state(page)).pose;
    const { x, y } = await hudPoint(page, 'backward');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect.poll(async () => (await state(page)).pose.z, { timeout: 10_000 }).toBeGreaterThan(before.z + 0.05);
    // The next the page hears, the mouse is moving with nothing pressed.
    await page.evaluate(() => window.dispatchEvent(new MouseEvent('mousemove', { buttons: 0 })));
    await expectStopped(page);
    await page.mouse.up();
  });

  test('a missed release of Shift doesn\'t leave it held', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.keyboard.down('ShiftLeft');
    expect((await state(page)).heldKeys).toEqual(['ShiftLeft']);
    await page.evaluate(() => window.dispatchEvent(new MouseEvent('mousemove', { shiftKey: false })));
    expect((await state(page)).heldKeys).toEqual([]);
    await page.keyboard.up('ShiftLeft');
  });
});

test.describe('the package', () => {
  test('the proxy is served from the same address as the site', async ({ page }) => {
    await page.goto('/app/');
    const answer = await page.evaluate(async (target) => {
      const response = await fetch(`/api/fetch?url=${encodeURIComponent(target)}`);
      return { ok: response.ok, text: await response.text() };
    }, ALPHA);
    expect(answer.ok).toBe(true);
    expect(answer.text).toContain('Alpha Outfitters');
  });

  test('the server\'s own code isn\'t served', async ({ page }) => {
    const response = await page.request.get('/server.js');
    expect(response.status()).toBe(404);
  });
});

test.describe('in a room', () => {
  test('the door out is on the wall behind you as you come in', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const s = await state(page);
    const home = s.room.doors.find((d: any) => d.kind === 'home');
    expect(home.z).toBeGreaterThan(s.room.length / 2 - 0.1);
    expect(home.z).toBeGreaterThan(s.pose.z);
    expect(s.pose.yaw).toBe(0);
  });

  test('a door can be opened from right across the room', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const { room } = await state(page);
    const home = room.doors.find((d: any) => d.kind === 'home');
    // From the far end of the room, past the podium.
    await page.evaluate(([x, z, doorX, doorZ]) => window.__vrb.aim(x, z, [doorX, 1.6, doorZ]), [home.x + 2, -room.length / 2 + 0.5, home.x, home.z]);
    await expect.poll(async () => (await state(page)).hovered).toBe('Back to the valley');
    await activateAndSettle(page);
    expect((await state(page)).location).toEqual({ kind: 'world' });
  });

  test('the door to the next room can be aimed at from across the room', async ({ page }) => {
    await openApp(page, [{ url: LONG }]);
    await openHut(page, 0);
    const label = await page.evaluate(() => {
      const { room } = window.__vrb.state();
      const next = room.doors.find((d: any) => d.kind === 'next');
      window.__vrb.aim(next.x, room.length / 2 - 2.5, [next.x, 1.6, next.z]);
      return next.label;
    });
    await expect.poll(async () => (await state(page)).hovered).toContain(label);
  });

  test('the podium hides what is behind it, but not what can be seen past it', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const home = (await state(page)).room.doors.find((d: any) => d.kind === 'home');
    // Standing so that the line to the foot of the door passes through the podium's face.
    const at = { x: -home.x / 2, z: -home.z / 2 };
    await page.evaluate(([x, z, d]: any) => window.__vrb.aim(x, z, [d.x, 0.4, d.z]), [at.x, at.z, home]);
    await page.waitForTimeout(200);
    expect((await state(page)).hovered).toBeNull();
    await page.evaluate(([x, z, d]: any) => window.__vrb.aim(x, z, [d.x, 2, d.z]), [at.x, at.z, home]);
    await expect.poll(async () => (await state(page)).hovered).toBe('Back to the valley');
  });

  test('the podium stands in your way, and walking at it goes around', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const before = await state(page);
    await page.keyboard.down('ArrowUp');
    await expect.poll(async () => (await state(page)).pose.z, { timeout: 20_000 }).toBeLessThan(-1);
    await page.keyboard.up('ArrowUp');
    expect(before.pose.z).toBeGreaterThan(0);
  });

  test('every door, of any kind, carries a picture', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await page.waitForTimeout(800);
    const doors = await page.evaluate(() => window.__vrb.doorPictures());
    expect(doors.length).toBeGreaterThan(1);
    for (const door of doors) expect(door.hasPicture, door.title).toBe(true);
  });
});

test.describe('hidden doors', () => {
  test('can\'t be opened through a cabin in front of them', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const hut = (await state(page)).huts[0];
    // Behind the cabin, looking through it at where the door is.
    await page.evaluate((h) => {
      const dx = h.doorstep.x - h.x;
      const dz = h.doorstep.z - h.z;
      window.__vrb.aim(h.x - dx * 3, h.z - dz * 3, [h.doorstep.x, 1.15, h.doorstep.z]);
    }, hut);
    await page.waitForTimeout(300);
    expect((await state(page)).hovered).toBeNull();
  });

  test('from a long way off, a door in plain sight can be opened', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const hut = (await state(page)).huts[0];
    const far = await page.evaluate((h) => {
      const dx = h.doorstep.x - h.x;
      const dz = h.doorstep.z - h.z;
      const length = Math.hypot(dx, dz);
      // Straight out from the door would put the podium in the way: a few metres to one side, it's in plain sight.
      const side = { x: -dz / length, z: dx / length };
      const at = { x: h.doorstep.x + (dx / length) * 40 + side.x * 5, z: h.doorstep.z + (dz / length) * 40 + side.z * 5 };
      window.__vrb.aim(at.x, at.z, [h.doorstep.x - (dx / length) * 1.4, 1.15, h.doorstep.z - (dz / length) * 1.4]);
      return Math.hypot(at.x - h.x, at.z - h.z);
    }, hut);
    expect(far).toBeGreaterThan(40);
    await expect.poll(async () => (await state(page)).hovered).toContain('Alpha Outfitters');
  });
});

test.describe('coming back after a reload', () => {
  const reload = async (page: Page) => {
    await page.waitForTimeout(1300);
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    await expect.poll(async () => (await state(page)).busy, { timeout: 20_000 }).toBe(false);
    await page.waitForTimeout(500);
    await expect.poll(async () => (await state(page)).busy, { timeout: 20_000 }).toBe(false);
  };

  test('you stand where you were, looking the same way', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.evaluate(() => window.__vrb.aim(6, 5, [10, 3, 9]));
    await page.waitForTimeout(100);
    const before = await state(page);
    await reload(page);
    const after = await state(page);
    expect(after.pose.x).toBeCloseTo(before.pose.x);
    expect(after.pose.z).toBeCloseTo(before.pose.z);
    expect(after.pose.yaw).toBeCloseTo(before.pose.yaw);
    expect(after.pitch).toBeCloseTo(before.pitch);
  });

  test('you are in the same room of the same site, with your history', async ({ page }) => {
    await openApp(page, [{ url: LONG }]);
    await openHut(page, 0);
    await openRoomDoor(page, (d) => d.kind === 'next');
    const before = await state(page);
    expect(before.location.room).toBe(1);
    await reload(page);
    const after = await state(page);
    expect(after.location).toEqual(before.location);
    expect(after.worldVisible).toBe(false);
    expect(after.room.index).toBe(1);
    expect(after.pose.z).toBeCloseTo(before.pose.z);
    // Back still knows the way, and the landscape is where it was.
    await page.keyboard.press('Backspace');
    await waitIdle(page);
    expect((await state(page)).location).toEqual({ kind: 'world' });
  });

  test('a page that has gone away leaves you outside', async ({ page }) => {
    await page.addInitScript((url) => {
      try {
        if (!sessionStorage.getItem('seeded')) {
          sessionStorage.setItem('seeded', '1');
          localStorage.setItem('vr-browser.session', JSON.stringify({ history: [{ location: { kind: 'world' } }, { location: { kind: 'site', url, room: 0 } }], pose: { x: 0, z: 0, yaw: 0 }, pitch: 0, searchText: '' }));
        }
      } catch { /* sandboxed source frames have no storage */ }
    }, `${FIXTURES}/hang-not-here.bin`);
    await page.route('**/api/fetch?url=*hang-not-here*', (route) => route.fulfill({ status: 502, headers: { 'X-Proxy-Error': '1' }, body: 'gone' }));
    await openApp(page, [{ url: ALPHA }]);
    await expect.poll(async () => (await state(page)).location, { timeout: 20_000 }).toEqual({ kind: 'world' });
    await expect.poll(async () => (await state(page)).worldVisible, { timeout: 20_000 }).toBe(true);
    await expect.poll(async () => (await state(page)).busy, { timeout: 20_000 }).toBe(false);
  });

  test('your search text is still in the box', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.evaluate(() => window.__vrb.aimAtPodium(0.5, 0.22));
    await page.waitForTimeout(100);
    await page.evaluate(() => window.__vrb.activate());
    await expect.poll(async () => (await state(page)).search.typing).toBe(true);
    await page.keyboard.type('half typed');
    await reload(page);
    expect((await state(page)).search.text).toBe('half typed');
  });

  test('the results cabin is still standing', async ({ page }) => {
    await page.route((url) => url.pathname === '/api/fetch' && (url.searchParams.get('url') ?? '').startsWith('https://www.bing.com/'), (route) => route.fulfill({
      contentType: 'text/html',
      headers: { 'X-Final-URL': 'https://www.bing.com/search' },
      body: `<!doctype html><li class="b_algo"><h2><a href="${BETA}">A result</a></h2><div class="b_caption"><p>Its summary.</p></div></li>`,
    }));
    await openApp(page, [{ url: ALPHA }]);
    await page.evaluate(() => window.__vrb.aimAtPodium(0.5, 0.22));
    await page.waitForTimeout(100);
    await page.evaluate(() => window.__vrb.activate());
    await expect.poll(async () => (await state(page)).search.typing).toBe(true);
    await page.keyboard.type('bread');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await state(page)).search.cabin?.title, { timeout: 15_000 }).toBe('Search: bread');
    await reload(page);
    const { cabin } = (await state(page)).search;
    expect(cabin.title).toBe('Search: bread');
    // Its door works: the results are fetched again on going in.
    await page.evaluate((c) => {
      const dx = c.x - c.doorstep.x;
      const dz = c.z - c.doorstep.z;
      const length = Math.hypot(dx, dz);
      window.__vrb.aim(c.doorstep.x, c.doorstep.z, [c.doorstep.x + (dx / length) * 1.4, 1.15, c.doorstep.z + (dz / length) * 1.4]);
    }, cabin);
    await activateAndSettle(page);
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: cabin.url });
  });

  test('nonsense in storage is ignored', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('vr-browser.session', '{"history":"no"}'); } catch { /* sandboxed source frames have no storage */ } });
    await openApp(page, [{ url: ALPHA }]);
    expect((await state(page)).location).toEqual({ kind: 'world' });
  });
});

test.describe('the cabin breadcrumb', () => {
  test('shows Valley only inside a building, replacing the Home button as the way back', async ({ page }) => {
    await openApp(page, STANDARD);
    expect((await state(page)).crumbs).toEqual([]);
    expect((await state(page)).hudShown.origin).toBeUndefined();
    await openHut(page, 0);
    expect((await state(page)).crumbs[0]).toBe('Valley');
    await openRoomDoor(page, (d) => d.label === 'Gear');
    const crumb = await page.evaluate(() => window.__vrb.crumbPoint(0));
    expect(crumb).not.toBeNull();
    await page.mouse.click(crumb!.x, crumb!.y);
    await waitIdle(page);
    const s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.depth).toBe(0);
    expect(s.worldVisible).toBe(true);
    expect(s.crumbs).toEqual([]);
  });
});

test.describe('error pages', () => {
  const GATEWAY = `${FIXTURES}/gateway-error`;

  test('don\'t name a cabin\'s door', async ({ page }) => {
    await openApp(page, [{ url: GATEWAY, title: 'Project Gutenberg' }]);
    expect((await state(page)).huts[0].title).toBe('Project Gutenberg');
  });

  test('are recognised by their title too, as a page can say so with a 200', async ({ page }) => {
    await openApp(page, [{ url: `${FIXTURES}/soft-error`, title: 'A site' }]);
    expect((await state(page)).huts[0].title).toBe('A site');
  });

  test('aren\'t remembered', async ({ page }) => {
    await openApp(page, [{ url: GATEWAY, title: 'Project Gutenberg' }]);
    await page.waitForTimeout(500);
    const saved = await page.evaluate(() => localStorage.getItem('vr-browser.page-info') ?? '');
    expect(saved).not.toContain('504');
  });

  test('going in says what is wrong', async ({ page }) => {
    await openApp(page, [{ url: GATEWAY, title: 'Project Gutenberg' }]);
    await openHut(page, 0);
    await expect.poll(async () => (await state(page)).message).toBe('This site answered with an error: 504 Gateway Timeout');
  });

  test('a mistaken entry left in the cache by an older version is ignored', async ({ page }) => {
    await page.addInitScript((url) => {
      try {
        if (localStorage.getItem('vr-browser.page-info')) return;
        localStorage.setItem('vr-browser.page-info', JSON.stringify({
          entries: { [url]: { at: Date.now(), title: '504 Gateway Timeout', look: { background: '#000000', color: '#ffffff', font: 'serif', fontWeight: 400, accent: '#000000', pageBackground: '#000000' } } },
          logos: {},
        }));
      } catch { /* sandboxed source frames have no storage */ }
    }, ALPHA);
    await openApp(page, [{ url: ALPHA }]);
    expect((await state(page)).huts[0].title).toBe('Alpha Outfitters');
  });

  test('a door to one keeps the link\'s own words', async ({ page }) => {
    await page.route('**/api/fetch?url=*gear.html*', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>503 Service Unavailable</title>' }));
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await page.waitForTimeout(1500);
    expect((await state(page)).linkDoors.map((d: any) => d.title)).toContain('Gear');
  });
});

test.describe('breadcrumbs', () => {
  const clickCrumb = async (page: Page, index: number) => {
    const point = await page.evaluate((i) => window.__vrb.crumbPoint(i), index);
    await page.mouse.move(point!.x, point!.y);
    await page.waitForTimeout(100);
    await page.mouse.down();
    await page.mouse.up();
    await waitIdle(page);
  };

  test('don\'t show until there is a trail', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    expect((await state(page)).crumbs).toEqual([]);
  });

  test('follow the doors you go through', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await expect.poll(async () => (await state(page)).crumbs).toEqual(['Valley', 'Alpha Outfitters']);
    await openRoomDoor(page, (d) => d.label === 'Gear');
    await expect.poll(async () => (await state(page)).crumbs).toEqual(['Valley', 'Alpha Outfitters', 'Gear - Alpha']);
  });

  test('say which room you are in', async ({ page }) => {
    await openApp(page, [{ url: LONG }]);
    await openHut(page, 0);
    await openRoomDoor(page, (d) => d.kind === 'next');
    await expect.poll(async () => (await state(page)).crumbs[1]).toMatch(/\(room 2\)$/);
  });

  test('take you back to an earlier page', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await openRoomDoor(page, (d) => d.label === 'Gear');
    await page.waitForTimeout(150);
    await clickCrumb(page, 1);
    const s = await state(page);
    expect(s.location).toMatchObject({ kind: 'site', url: ALPHA });
    await expect.poll(async () => (await state(page)).crumbs).toEqual(['Valley', 'Alpha Outfitters']);
  });

  test('take you back to the valley, where you left it', async ({ page }) => {
    await openApp(page, STANDARD);
    const hut = (await state(page)).huts[0];
    await openHut(page, 0);
    await openRoomDoor(page, (d) => d.label === 'Gear');
    await page.waitForTimeout(150);
    await clickCrumb(page, 0);
    const s = await state(page);
    expect(s.location).toEqual({ kind: 'world' });
    expect(s.depth).toBe(0);
    await expect.poll(async () => (await state(page)).crumbs).toEqual([]);
    expect(Math.hypot(s.pose.x - hut.doorstep.x, s.pose.z - hut.doorstep.z)).toBeLessThan(0.5);
  });

  test('name what you are hovering over', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await page.waitForTimeout(150);
    const point = await page.evaluate(() => window.__vrb.crumbPoint(0));
    await page.mouse.move(point!.x, point!.y);
    await expect.poll(async () => (await state(page)).message).toBe('Back to Valley');
  });

  test('where you are isn\'t a link', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await page.waitForTimeout(150);
    const point = await page.evaluate(() => window.__vrb.crumbPoint(1));
    await page.mouse.move(point!.x, point!.y);
    await page.waitForTimeout(150);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(300);
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: ALPHA });
    expect((await state(page)).depth).toBe(1);
  });

  test('run along the top, clear of the name', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await page.waitForTimeout(150);
    const point = await page.evaluate(() => window.__vrb.crumbPoint(1));
    const brand = (await page.locator('#brand').boundingBox())!;
    expect(point!.x).toBeLessThan(brand.x);
    expect(point!.y).toBeLessThan(60);
  });

  test('come back after a reload', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await openRoomDoor(page, (d) => d.label === 'Gear');
    await page.waitForTimeout(1300);
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    await expect.poll(async () => (await state(page)).crumbs, { timeout: 20_000 }).toEqual(['Valley', 'Alpha Outfitters', 'Gear - Alpha']);
  });
});

test.describe('links to ignore', () => {
  const panel = (page: Page) => page.locator('#bookmarks');
  const manage = async (page: Page) => {
    await page.keyboard.press('KeyB');
    await panel(page).getByRole('button', { name: 'Manage' }).click();
  };
  const addRule = async (page: Page, fragment: string, site = '') => {
    await page.locator('#ignore-fragment').fill(fragment);
    await page.locator('#ignore-site').fill(site);
    await panel(page).getByRole('button', { name: 'Ignore', exact: true }).click();
  };
  const linkCount = async (page: Page, part: string) => (await state(page)).room.posters.flatMap((p: any) => p.hotspots).filter((h: any) => h.href.includes(part)).length;

  test('start out with Wikipedia\'s Talk and File pages', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await manage(page);
    const text = await panel(page).locator('.ignore-list').textContent();
    expect(text).toContain('Talk:');
    expect(text).toContain('File:');
    expect(text).toContain('wikipedia.org');
  });

  test('take away the door and the clickable link, leaving the words', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    expect((await state(page)).room.doors.some((d: any) => d.href?.includes('gear.html'))).toBe(true);
    expect(await linkCount(page, 'gear.html')).toBeGreaterThan(0);
    await manage(page);
    await addRule(page, 'gear.html');
    await page.keyboard.press('Escape');
    await waitIdle(page);
    const after = await state(page);
    expect(after.room.doors.some((d: any) => d.href?.includes('gear.html'))).toBe(false);
    expect(await linkCount(page, 'gear.html')).toBe(0);
    expect(after.room.posters.map((p: any) => p.text).join(' ')).toContain('boot guide');
  });

  test('can apply to one site only', async ({ page }) => {
    await openApp(page, STANDARD);
    await manage(page);
    await addRule(page, 'gear.html', 'example.org');
    await page.keyboard.press('Escape');
    await openHut(page, 0);
    expect((await state(page)).room.doors.some((d: any) => d.href?.includes('gear.html'))).toBe(true);
  });

  test('are remembered, and can be taken away again', async ({ page }) => {
    await openApp(page, STANDARD);
    await manage(page);
    await addRule(page, 'gear.html');
    await page.keyboard.press('Escape');
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    await expect.poll(async () => (await state(page)).busy, { timeout: 20_000 }).toBe(false);
    await openHut(page, 0);
    expect((await state(page)).room.doors.some((d: any) => d.href?.includes('gear.html'))).toBe(false);
    await manage(page);
    await panel(page).getByRole('button', { name: 'Stop ignoring gear.html on all sites' }).click();
    await page.keyboard.press('Escape');
    await waitIdle(page);
    expect((await state(page)).room.doors.some((d: any) => d.href?.includes('gear.html'))).toBe(true);
  });

  test('explain what is wrong with a bad one', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await manage(page);
    await addRule(page, '');
    await expect(panel(page).locator('.ignore .error')).toContainText('Enter part of an address');
    await addRule(page, 'x', 'not a site');
    await expect(panel(page).locator('.ignore .error')).toContainText("doesn't look like a website");
  });

  test('leave you in the same spot when they change', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    await page.evaluate(() => window.__vrb.aim(1, 1, [3, 1, 3]));
    await page.waitForTimeout(100);
    const before = (await state(page)).pose;
    await manage(page);
    await addRule(page, 'gear.html');
    await page.keyboard.press('Escape');
    await waitIdle(page);
    const after = (await state(page)).pose;
    expect(after.x).toBeCloseTo(before.x);
    expect(after.z).toBeCloseTo(before.z);
  });
});

test.describe('the bookmarks panel', () => {
  const panel = (page: Page) => page.locator('#bookmarks');
  const MANY = Array.from({ length: 30 }, (_, i) => ({ title: `Site ${i}`, url: `${FIXTURES}/alpha/page-${i}.html` }));

  test('pressing outside closes it, and does nothing else', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.keyboard.press('KeyB');
    await expect(panel(page)).toBeVisible();
    const before = await state(page);
    await page.mouse.click(120, 400);
    await expect(panel(page)).toBeHidden();
    await page.waitForTimeout(600);
    const after = await state(page);
    expect(after.location).toEqual({ kind: 'world' });
    expect(after.busy).toBe(false);
    expect(after.pose.yaw).toBe(before.pose.yaw);
  });

  test('its HUD button opens it and closes it', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await clickHud(page, 'bookmarks');
    await expect(panel(page)).toBeVisible();
    await page.waitForTimeout(100);
    await clickHud(page, 'bookmarks');
    await expect(panel(page)).toBeHidden();
  });

  test('pressing inside leaves it open', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.keyboard.press('KeyB');
    await panel(page).locator('h2').click();
    await expect(panel(page)).toBeVisible();
  });

  test('keeps Manage and Close in view as the list scrolls', async ({ page }) => {
    await openApp(page, MANY, { awaitPreviews: false });
    await page.keyboard.press('KeyB');
    const box = (await panel(page).boundingBox())!;
    await panel(page).evaluate((el) => {
      el.scrollTop = 400;
    });
    expect(await panel(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
    for (const name of ['Manage', 'Close']) {
      const button = (await panel(page).getByRole('button', { name, exact: true }).boundingBox())!;
      expect(button.y).toBeGreaterThanOrEqual(box.y);
      expect(button.y).toBeLessThan(box.y + 60);
    }
    // And they're on top of the list going by underneath.
    const top = await page.evaluate(() => {
      const close = document.querySelector('#bookmarks .close-panel')!.getBoundingClientRect();
      return document.elementFromPoint(close.x + 5, close.y + 5)?.className;
    });
    expect(top).toContain('close-panel');
  });

  test('has no link to the podium', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.keyboard.press('KeyB');
    await expect(panel(page).getByRole('button', { name: /podium/ })).toHaveCount(0);
  });

  test('moving a site up the list brings its cabin nearer the start', async ({ page }) => {
    await openApp(page, [{ url: ALPHA, title: 'First' }, { url: BETA, title: 'Second' }, { url: LONG, title: 'Third' }]);
    const distance = (hut: any) => Math.hypot(hut.x, hut.z);
    const before = (await state(page)).huts;
    expect(distance(before[0])).toBeLessThan(distance(before[1]));
    expect(distance(before[1])).toBeLessThan(distance(before[2]));
    await page.keyboard.press('KeyB');
    await panel(page).getByRole('button', { name: 'Manage' }).click();
    await page.getByRole('button', { name: /^Move Third up/ }).click();
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await state(page)).huts[1].title, { timeout: 15_000 }).toBe('Long Read');
    const after = (await state(page)).huts;
    expect(distance(after[1])).toBeCloseTo(distance(before[1]));
  });

  test('says what the order means, when managing', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await page.keyboard.press('KeyB');
    await expect(panel(page).locator('.hint').filter({ hasText: 'nearer the start' })).toBeHidden();
    await panel(page).getByRole('button', { name: 'Manage' }).click();
    await expect(panel(page).locator('.hint').filter({ hasText: 'nearer the start' })).toBeVisible();
  });
});

test.describe('walking pace', () => {
  test('even at full speed, walls still stop you', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const point = await page.evaluate(() => window.__vrb.sliderPoint(1));
    await page.mouse.click(point.x, point.y);
    await expect.poll(async () => (await state(page)).speed).toBeGreaterThan(3.5);
    const hut = (await state(page)).huts[0];
    await page.evaluate((h) => window.__vrb.aim(h.doorstep.x, h.doorstep.z + 6, [h.x, 1.6, h.z]), hut);
    await page.keyboard.down('ArrowUp');
    // At four times normal, it's at the door within the second.
    await expect.poll(async () => (await state(page)).pose.z, { timeout: 5_000 }).toBeLessThan(hut.doorstep.z + 1);
    await page.waitForTimeout(500);
    await page.keyboard.up('ArrowUp');
    expect((await state(page)).pose.z, 'stopped by the front wall').toBeGreaterThan(hut.z);
  });
});

test.describe('the night sky', () => {
  test('has a moon, in view as you arrive', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const { sky } = await state(page);
    expect(sky.moon[1]).toBeGreaterThan(0);
    // Find it on screen: a patch brighter than anything else up there.
    const onScreen = await page.evaluate(() => {
      const pixels = window.__vrb.canvasPixels(0, 360, 1280, 360);
      let brightest = 0;
      for (let i = 0; i < pixels.length; i += 4) brightest = Math.max(brightest, pixels[i] + pixels[i + 1] + pixels[i + 2]);
      return brightest;
    });
    expect(onScreen).toBeGreaterThan(600);
  });

  test('sends a shooting star across, which then goes', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    expect((await state(page)).sky.shootingStar.active).toBe(false);
    await page.evaluate(() => window.__vrb.fireShootingStar());
    await expect.poll(async () => (await state(page)).sky.shootingStar.active).toBe(true);
    await expect.poll(async () => (await state(page)).sky.shootingStar.y, { timeout: 2000 }).toBeGreaterThan(0);
    await expect.poll(async () => (await state(page)).sky.shootingStar.active, { timeout: 8000 }).toBe(false);
    expect((await state(page)).sky.shootingStar.count).toBe(1);
  });
});

test.describe('the variety of cabins', () => {
  test('they come in several styles', async ({ page }) => {
    const many = Array.from({ length: 12 }, (_, i) => ({ title: `Site ${i}`, url: `${FIXTURES}/alpha/page-${i}.html` }));
    await openApp(page, many);
    const { cabinStyles } = await state(page);
    expect(new Set(cabinStyles).size).toBe(6);
  });
});

test.describe('small images', () => {
  test('aren\'t hung on the walls', async ({ page }) => {
    await openApp(page, [{ url: `${FIXTURES}/logos/small.html` }]);
    await openHut(page, 0);
    const { room } = await state(page);
    const images = room.posters.flatMap((p: any) => p.imageItems);
    expect(images.map((i: any) => i.alt)).toEqual(['big']);
  });
});

test.describe('the welcome', () => {
  const splash = (page: Page) => page.locator('#splash');
  const open = async (page: Page) => {
    await page.route('**/bookmarks.json', (route) => route.fulfill({ json: [{ url: ALPHA }] }));
    await page.goto('/app/?debug&splash');
    // Ready, as openApp waits for: the cabin dressed, and nothing in hand that holds movement back.
    await page.waitForFunction(() => !!window.__vrb && window.__vrb.state().previewsDone >= 1 && !window.__vrb.state().busy);
  };

  test('greets a first visit, over everything, and nothing moves behind it', async ({ page }) => {
    await open(page);
    await expect(splash(page)).toBeVisible();
    await expect(splash(page)).toContainText('web browser you walk through');
    const before = await state(page);
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(400);
    await page.keyboard.up('ArrowUp');
    // A click on the backdrop neither closes it nor reaches the scene.
    await page.mouse.click(30, 30);
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(400);
    await page.keyboard.up('ArrowUp');
    const after = await state(page);
    expect(after.splashOpen).toBe(true);
    expect([after.pose.x, after.pose.z]).toEqual([before.pose.x, before.pose.z]);
  });

  test('closes, and then you can walk', async ({ page }) => {
    await open(page);
    await page.getByRole('button', { name: 'Start exploring' }).click();
    await expect(splash(page)).toBeHidden();
    const before = await state(page);
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(400);
    await page.keyboard.up('ArrowUp');
    expect((await state(page)).pose.z).not.toBeCloseTo(before.pose.z);
  });

  test("stays away once told not to show again, and ? brings it back", async ({ page }) => {
    await open(page);
    await page.getByLabel("Don't show this again").check();
    await page.keyboard.press('Escape');
    await expect(splash(page)).toBeHidden();
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    await page.waitForTimeout(300);
    await expect(splash(page)).toBeHidden();
    await page.keyboard.press('Shift+Slash');
    await expect(splash(page)).toBeVisible();
    await expect(page.getByLabel("Don't show this again")).toBeChecked();
  });
});

test.describe('the turning sky', () => {
  test('the stars and moon move when the sky is let turn', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const moonAt = async () => (await state(page)).sky.moon as number[];
    const still = await moonAt();
    await page.waitForTimeout(500);
    expect(await moonAt()).toEqual(still);
    await page.evaluate(() => window.__vrb.setSkyTurning(true));
    await page.waitForTimeout(1500);
    const moved = await moonAt();
    expect(Math.hypot(moved[0] - still[0], moved[1] - still[1], moved[2] - still[2])).toBeGreaterThan(1);
  });
});

test.describe('accounts', () => {
  /** Stands in for a server with sign-in set up, answering for the account endpoints. */
  async function withAccount(page: Page, user: { name: string; email: string } | null, saved: unknown[] | null, initialState: Record<string, unknown> = {}) {
    const puts: unknown[] = [];
    const signOuts: string[] = [];
    await page.route('**/api/me', (route) => route.fulfill({ json: { authRequired: true, user } }));
    await page.route('**/api/bookmarks', async (route) => {
      if (route.request().method() === 'PUT') {
        puts.push(JSON.parse(route.request().postData() ?? '{}').bookmarks);
        return route.fulfill({ json: { bookmarks: puts.at(-1) } });
      }
      return route.fulfill({ json: { bookmarks: saved } });
    });
    await page.route('**/auth/logout', (route) => {
      signOuts.push(route.request().method());
      return route.fulfill({ status: 204 });
    });
    // Where you left off, kept with the account: PUT saves the names given, null forgetting one.
    const kept: Record<string, unknown> = { ...initialState };
    await page.route('**/api/state', async (route) => {
      if (route.request().method() === 'PUT') {
        for (const [name, value] of Object.entries(JSON.parse(route.request().postData() ?? '{}'))) {
          if (value === null) delete kept[name];
          else kept[name] = value;
        }
        return route.fulfill({ json: { ok: true } });
      }
      return route.fulfill({ json: { state: kept } });
    });
    return { puts, signOuts, kept };
  }

  test('asks people to sign in first, and shows nothing else', async ({ page }) => {
    await withAccount(page, null, null);
    await page.goto('/app/?signin=denied');
    await expect(page.getByRole('link', { name: 'Sign in with Google' })).toHaveAttribute('href', '/auth/login');
    await expect(page.getByRole('alert')).toContainText('isn’t allowed');
    await expect(page.locator('canvas')).toHaveCount(0);
    expect(new URL(page.url()).search).toBe('');
  });

  test('builds the village from the account\'s own list, and saves changes to it', async ({ page }) => {
    const { puts } = await withAccount(page, { name: 'Ada', email: 'ada@x.test' }, [{ url: BETA, title: 'Beta from my account' }]);
    await openApp(page, [{ url: ALPHA }]);
    expect((await state(page)).huts).toHaveLength(1);
    // Who's signed in is in the settings, from the cog.
    await clickHud(page, 'settings');
    await expect(page.locator('#settings .account')).toContainText('Signed in as Ada');
    await page.keyboard.press('Escape');
    await expect(page.locator('#settings')).toBeHidden();
    await page.keyboard.press('KeyB');
    await expect(page.locator('#bookmarks [role="tab"]')).toHaveCount(0);
    await page.getByRole('button', { name: 'Manage' }).click();
    await page.locator('#add-site-address').fill(`${FIXTURES}/long/index.html`);
    await page.locator('#add-site-submit').click();
    await expect.poll(() => puts.length).toBeGreaterThan(0);
    expect((puts.at(-1) as { url: string }[]).map((b) => b.url)).toEqual([BETA, LONG]);
    // The browser's own list isn't touched.
    expect(await page.evaluate(() => localStorage.getItem('vr-browser.bookmark-list'))).toBeNull();
  });

  const NEW_ACCOUNT = ['https://www.nasa.gov/', 'https://www.bbc.co.uk/news', 'https://www.bbc.co.uk/weather', 'https://xkcd.com/'];

  test('gives a new account the starting list from the settings, as its own to change', async ({ page }) => {
    const { puts } = await withAccount(page, { name: 'Ada', email: 'ada@x.test' }, null);
    await openApp(page, [{ url: ALPHA }, { url: BETA }], { awaitPreviews: false });
    await expect.poll(() => puts.length).toBe(1);
    expect((puts[0] as { url: string }[]).map((b) => b.url)).toEqual(NEW_ACCOUNT);
    expect((await state(page)).huts).toHaveLength(4);
    // Removable like any other.
    await page.keyboard.press('KeyB');
    await page.getByRole('button', { name: 'Manage' }).click();
    await page.getByRole('button', { name: 'Remove NASA', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, remove NASA', exact: true }).click();
    await expect.poll(() => (puts.at(-1) as unknown[]).length).toBe(3);
  });

  test('brings along what this browser had added itself, after the starting list', async ({ page }) => {
    await page.addInitScript((url) => { try { localStorage.setItem('vr-browser.bookmark-list', JSON.stringify([{ url, title: 'Mine' }])); } catch { /* sandboxed source frames have no storage */ } }, ALPHA);
    const { puts } = await withAccount(page, { name: 'Ada', email: 'ada@x.test' }, null);
    await openApp(page, [], { awaitPreviews: false });
    await expect.poll(() => puts.length).toBe(1);
    expect((puts[0] as { url: string }[]).map((b) => b.url)).toEqual([...NEW_ACCOUNT, ALPHA]);
  });

  test('puts you back where you were from the account, not the browser, and saves where you go to it', async ({ page }) => {
    // Another browser, as far as this one knows: nothing of its own kept.
    await page.addInitScript(() => { try { localStorage.clear(); } catch { /* sandboxed source frames have no storage */ } });
    const session = { history: [{ location: { kind: 'world' } }], pose: { x: 6, z: 5, yaw: 1 }, pitch: 0, searchText: 'from the account' };
    const { kept } = await withAccount(page, { name: 'Ada', email: 'ada@x.test' }, [], { session, splash: 'hidden' });
    await openApp(page, []);
    await expect.poll(async () => (await state(page)).busy, { timeout: 20_000 }).toBe(false);
    const arrived = await state(page);
    expect(arrived.pose.x).toBeCloseTo(6);
    expect(arrived.pose.z).toBeCloseTo(5);
    expect(arrived.pose.yaw).toBeCloseTo(1);
    // The welcome stays away, as the account says.
    await expect(page.locator('#splash')).toBeHidden();

    await page.evaluate(() => window.__vrb.aim(-4, 7, [-8, 1.6, 9]));
    const moved = await state(page);
    // Saved to the account within a few seconds, and not to this browser.
    await expect.poll(() => (kept.session as { pose?: { x: number } } | undefined)?.pose?.x, { timeout: 15_000 }).toBeCloseTo(moved.pose.x);
    expect(await page.evaluate(() => localStorage.getItem('vr-browser.session'))).toBeNull();

    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    await expect.poll(async () => (await state(page)).busy, { timeout: 20_000 }).toBe(false);
    const after = await state(page);
    expect(after.pose.x).toBeCloseTo(moved.pose.x);
    expect(after.pose.z).toBeCloseTo(moved.pose.z);
    expect(after.pose.yaw).toBeCloseTo(moved.pose.yaw);
  });

  test('signs out from the settings\' Profile tab, behind the cog', async ({ page }) => {
    const { signOuts } = await withAccount(page, { name: 'Ada', email: 'ada@x.test' }, []);
    await openApp(page, []);
    await clickHud(page, 'settings');
    await page.getByRole('tab', { name: 'Profile' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect.poll(() => signOuts).toEqual(['POST']);
  });
});

test.describe('room decorations', () => {
  test('stand round the edges of a room, and can\'t be walked through', async ({ page }) => {
    await openApp(page, STANDARD);
    await openHut(page, 0);
    const { decor, room } = await state(page);
    expect(decor.length).toBeGreaterThan(0);
    const [halfW, halfL] = [room.width / 2, room.length / 2];
    for (const spot of decor) expect(Math.min(halfW - Math.abs(spot.x), halfL - Math.abs(spot.z))).toBeLessThan(spot.radius + 0.1);
    // Walk straight at one from two metres off.
    const spot = decor[0];
    // Out from whichever wall it stands against, into the room.
    const againstSide = halfW - Math.abs(spot.x) < halfL - Math.abs(spot.z);
    const out = againstSide ? { x: -Math.sign(spot.x), z: 0 } : { x: 0, z: -Math.sign(spot.z) };
    const from: [number, number] = [spot.x + out.x * 2, spot.z + out.z * 2];
    await page.evaluate(([x, z, tx, tz]) => window.__vrb.aim(x, z, [tx, 1.2, tz]), [...from, spot.x, spot.z]);
    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(1500);
    await page.keyboard.up('ArrowUp');
    const { pose } = await state(page);
    expect(Math.hypot(pose.x - spot.x, pose.z - spot.z)).toBeGreaterThan(spot.radius + 0.3);
  });
});

test.describe('lists, menus and tables', () => {
  const GALLERY = `${FIXTURES}/tags/index.html`;

  test('a list of links is a board of hatches, and a hatch opens onto its page', async ({ page }) => {
    await openApp(page, [{ url: GALLERY }]);
    await openHut(page, 0);
    const { hatches } = await state(page);
    expect(hatches.map((h: { label: string }) => h.label)).toEqual(expect.arrayContaining(['Mountains', 'Moors', 'Day hikes']));
    const mountains = hatches.find((h: { label: string }) => h.label === 'Mountains');
    // Square on, from a couple of metres out.
    await page.evaluate((h) => {
      const [nx, nz] = [Math.sin(h.rotationY), Math.cos(h.rotationY)];
      window.__vrb.aim(h.x + nx * 2, h.z + nz * 2, [h.x, h.y, h.z]);
    }, mountains);
    await expect.poll(async () => (await state(page)).hovered).toContain('Mountains');
    await activateAndSettle(page);
    await waitIdle(page);
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: expect.stringContaining('/tags/topic-1.html') });
  });

  test('tables hang on boards of their own, sized to them, and carry on with their headings', async ({ page }) => {
    await openApp(page, [{ url: GALLERY }]);
    await openHut(page, 0);
    const posters = (await state(page)).room.posters as { text: string; widthM: number }[];
    const rainfall = posters.find((p) => p.text.startsWith('Rainfall'))!;
    // Every word whole: no "Regi on" or "Nort h".
    expect(rainfall.text).toContain('Region');
    expect(rainfall.text).toContain('North');
    // A section isn't parted between rooms: the long table, on two boards, opens the next room if this one is full.
    let elements = posters.filter((p) => p.text.startsWith('Elements'));
    if (!elements.length) {
      await openRoomDoor(page, (d) => d.kind === 'next');
      elements = ((await state(page)).room.posters as { text: string }[]).filter((p) => p.text.startsWith('Elements')) as typeof elements;
    }
    expect(elements.length).toBeGreaterThan(1);
    expect(elements[0].text).toMatch(/^Elements Name Number State/);
    expect(elements[1].text).toMatch(/^Elements\s+\(continued\)/);
  });

  test('a glossary, questions and a captioned picture read as what they are', async ({ page }) => {
    await openApp(page, [{ url: GALLERY }]);
    await openHut(page, 0);
    const model = await page.evaluate((url) => window.__vrb.siteModel(url), GALLERY);
    const kinds = model.blocks.map((b: { kind: string }) => b.kind);
    expect(kinds.filter((k: string) => k === 'definitions')).toHaveLength(3);
    expect(model.blocks.find((b: { kind: string; caption?: unknown }) => b.kind === 'image' && b.caption)).toBeDefined();
    expect(kinds.filter((k: string) => k === 'links').length).toBeGreaterThanOrEqual(5);
  });
});

test.describe('sites that turn HyperSpace away', () => {
  const REFUSES = `${FIXTURES}/refuses`;

  test('get no cabin, and are marked in the bookmarks list, with a note saying why', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }, { url: REFUSES, title: 'The Shop' }]);
    await expect.poll(async () => (await state(page)).huts.map((h: { hidden: boolean }) => h.hidden)).toEqual([false, true]);
    // Nothing of it can be opened, and the other cabin stands where it would have anyway.
    const { huts } = await state(page);
    await page.evaluate((h) => {
      const dx = h.x - h.doorstep.x;
      const dz = h.z - h.doorstep.z;
      const l = Math.hypot(dx, dz);
      window.__vrb.aim(h.doorstep.x, h.doorstep.z, [h.doorstep.x + (dx / l) * 1.4, 1.15, h.doorstep.z + (dz / l) * 1.4]);
    }, huts[1]);
    await page.waitForTimeout(300);
    expect((await state(page)).hovered ?? '').not.toContain('The Shop');
    await page.keyboard.press('KeyB');
    const row = page.locator('#bookmarks li', { hasText: 'The Shop' });
    await expect(row.locator('strong')).toHaveText('The Shop *');
    await expect(row).toContainText('turns HyperSpace away (403 Forbidden), so it has no cabin');
    await expect(row.getByRole('button', { name: 'Move to The Shop' })).toBeDisabled();
    await expect(page.locator('#bookmarks li', { hasText: 'Alpha' }).getByRole('button', { name: /Move to/ })).toBeEnabled();
  });

  test('stay away on the next visit from the start, without being asked again', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }, { url: REFUSES, title: 'The Shop' }]);
    await expect.poll(async () => (await state(page)).huts[1].hidden).toBe(true);
    const asked: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes(encodeURIComponent('/refuses'))) asked.push(request.url());
    });
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    expect((await state(page)).huts[1].hidden).toBe(true);
    await page.waitForTimeout(1500);
    expect(asked).toEqual([]);
  });

  test('come back when titles and logos are refreshed, to be tried again', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }, { url: REFUSES, title: 'The Shop' }]);
    await expect.poll(async () => (await state(page)).huts[1].hidden).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem('vr-browser.blocked-sites'))).toContain('/refuses');
    await page.keyboard.press('KeyB');
    await page.getByRole('button', { name: 'Manage' }).click();
    await page.getByRole('button', { name: 'Refresh titles and logos' }).click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('vr-browser.blocked-sites'))).not.toContain('/refuses');
  });
});

test.describe('tree density', () => {
  test('from none at all to dense, remembered in this browser without an account', async ({ page }) => {
    await openApp(page, STANDARD);
    const middle = (await state(page)).trees.length;
    await page.evaluate(() => window.__vrb.setTreeDensity(0));
    await expect.poll(async () => (await state(page)).trees.length).toBe(0);
    await page.evaluate(() => window.__vrb.setTreeDensity(4));
    await expect.poll(async () => (await state(page)).trees.length).toBeGreaterThan(middle * 2);
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    expect((await state(page)).treeDensity).toBe(4);
    await expect(page.evaluate(() => window.__vrb.setTreeDensity(7))).rejects.toThrow(/0 to 4/);
  });
});

test.describe('hiding the HUD', () => {
  test('puts the controls away, leaving a small arrow at the top right to bring them back; U does the same', async ({ page }) => {
    await openApp(page, STANDARD);
    await clickHud(page, 'hide');
    let s = await state(page);
    expect(s.hudHidden).toBe(true);
    expect(s.hudShown.forward).toBe(false);
    expect(s.hudShown.restore).toBe(true);
    await expect(page.locator('#brand')).toBeHidden();
    // The arrow is in the top-right corner.
    const { x, y } = await hudPoint(page, 'restore');
    const size = page.viewportSize()!;
    expect(x).toBeGreaterThan(size.width * 0.85);
    expect(y).toBeLessThan(size.height * 0.15);
    // Once it has dropped into place.
    await page.waitForTimeout(500);
    await clickHud(page, 'restore');
    s = await state(page);
    expect(s.hudHidden).toBe(false);
    expect(s.hudShown.forward).toBe(true);
    expect(s.hudShown.restore).toBe(false);
    await expect(page.locator('#brand')).toBeVisible();
    // The keyboard can still walk and so on while it's away; U brings it back.
    await page.keyboard.press('KeyU');
    expect((await state(page)).hudHidden).toBe(true);
    await page.keyboard.press('KeyU');
    expect((await state(page)).hudHidden).toBe(false);
  });
});

test.describe('other villages', () => {
  const FEED = `${FIXTURES}/feed/rss.xml`;

  test('with no feeds or friends, there is no Places button, and J does nothing', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    const before = await state(page);
    expect(before.hudShown.places).toBe(false);
    expect(before.hudShown.settings).toBe(true);
    await page.keyboard.press('KeyP');
    expect((await state(page)).placesOpen).toBe(false);
  });

  test('the cog opens the settings: the landscape, friends and feeds', async ({ page }) => {
    await openApp(page, [{ url: ALPHA }]);
    await clickHud(page, 'settings');
    await expect(page.locator('#settings')).toBeVisible();
    for (const name of ['Landscape', 'Friends', 'Feeds']) await expect(page.getByRole('tab', { name })).toBeVisible();
    // Choosing a landscape moves the village there.
    await page.getByRole('radio', { name: 'Island' }).check();
    await expect.poll(async () => (await state(page)).environment).toBe('island');
    await page.keyboard.press('Escape');
    await expect(page.locator('#settings')).toBeHidden();
    // S walks backward now; it no longer opens Settings.
    await page.keyboard.press('KeyS');
    await expect(page.locator('#settings')).toBeHidden();
  });

  test('the cabins can stand in a wheel instead, chosen in the settings and remembered', async ({ page }) => {
    await openApp(page, STANDARD);
    await clickHud(page, 'settings');
    await page.getByRole('tab', { name: 'Landscape' }).click();
    await page.locator('#layout-wheel').check();
    await expect.poll(async () => (await state(page)).layout).toBe('wheel');
    // Once the world has been rebuilt round you, every cabin is as far from the middle as the next.
    const spread = async () => {
      const radii = ((await state(page)).huts as { x: number; z: number }[]).map((h) => Math.hypot(h.x, h.z));
      return Math.max(...radii) - Math.min(...radii);
    };
    await expect.poll(spread, { timeout: 15_000 }).toBeLessThan(0.01);
    await page.keyboard.press('Escape');
    await page.reload();
    await page.waitForFunction(() => !!window.__vrb);
    expect((await state(page)).layout).toBe('wheel');
  });

  test("a feed's cabins wear its site's logo, each with its own title", async ({ page }) => {
    await page.addInitScript((url) => { try { localStorage.setItem('vr-browser.feeds', JSON.stringify([{ url, title: 'Alpha news' }])); } catch { /* sandboxed source frames have no storage */ } }, FEED);
    await openApp(page, [{ url: BETA }]);
    await expect.poll(async () => (await state(page)).places.length, { timeout: 30_000 }).toBe(2);
    // Every door shows the app's own logo until it has something better, so wait for that.
    const appLogo = '/logo.svg';
    const feedDoor = async () => (await page.evaluate(() => window.__vrb.doorPictures())).find((d) => d.title.startsWith('New boots are in'));
    await expect.poll(async () => (await feedDoor())?.pictureSrc ?? appLogo, { timeout: 30_000 }).not.toBe(appLogo);
    // And its own title, not the site's.
    expect((await feedDoor())!.title).toMatch(/^New boots are in/);
  });

  test("a feed is a village of its own, signposted from yours, and the fingerpost or Places takes you there", async ({ page }) => {
    await page.addInitScript((url) => { try { localStorage.setItem('vr-browser.feeds', JSON.stringify([{ url, title: 'Alpha news' }])); } catch { /* sandboxed source frames have no storage */ } }, FEED);
    await openApp(page, [{ url: ALPHA }]);
    await expect.poll(async () => (await state(page)).places.length, { timeout: 30_000 }).toBe(2);
    const { places, signs, huts } = await state(page);
    expect(places[1]).toMatchObject({ kind: 'feed', title: 'Alpha Outfitters News', cabins: 3 });
    // Your own cabin keeps its place; the feed's items follow it.
    expect(huts).toHaveLength(4);
    expect(signs.map((s: any) => s.label)).toContain('Jump to Alpha Outfitters News');

    // The Places button lists where there is to go, and goes there.
    await waitIdle(page);
    await clickHud(page, 'places');
    await expect(page.locator('#places')).toBeVisible();
    await expect(page.locator('#places li')).toHaveCount(2);
    await page.getByRole('button', { name: 'Go to Alpha Outfitters News' }).click();
    await waitIdle(page);
    let pose = (await state(page)).pose;
    expect(Math.hypot(pose.x - places[1].centre.x, pose.z - places[1].centre.z)).toBeLessThan(1);
    // J opens it too; Escape closes it, and going home goes home.
    await page.keyboard.press('KeyP');
    await expect(page.locator('#places')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#places')).toBeHidden();
    await page.keyboard.press('KeyP');
    await page.getByRole('button', { name: 'Go to Your cabins' }).click();
    await waitIdle(page);
    pose = (await state(page)).pose;
    expect(Math.hypot(pose.x, pose.z)).toBeLessThan(15);

    // A feed's cabin opens its article.
    const feedHut = (await state(page)).huts.findIndex((h: any) => h.title === 'New boots are in');
    expect(feedHut).toBeGreaterThan(0);
    await openHut(page, feedHut);
    expect((await state(page)).location).toMatchObject({ kind: 'site', url: `${FIXTURES}/alpha/gear.html` });
  });
});
