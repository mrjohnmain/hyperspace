import { expect, test, type Page } from '@playwright/test';
import { FIXTURES, openApp, openHut, state } from './helpers';

const BOOKMARKS = [{ title: 'Added confirmation', url: `${FIXTURES}/format.html` }];

const addedPoster = async (page: Page) => {
  const room = (await state(page)).room;
  const poster = room?.posters?.find((p: any) => p.text?.includes('View Your Cart'));
  if (!poster) throw new Error('The added-confirmation poster is not on the wall');
  return poster;
};

const targetOnPoster = (poster: any, x: number, y: number): [number, number, number] => {
  const along = (x / poster.pxWidth - 0.5) * poster.widthM;
  const up = (0.5 - y / poster.pxHeight) * poster.heightM;
  return [
    poster.x + Math.cos(poster.rotationY) * along,
    poster.y + up,
    poster.z - Math.sin(poster.rotationY) * along,
  ];
};

const standBefore = (poster: any): [number, number] => {
  const nx = Math.sin(poster.rotationY);
  const nz = Math.cos(poster.rotationY);
  return [poster.x + nx * 2.2, poster.z + nz * 2.2];
};

test('an added-confirmation cart-view control is formatted as a bounded CTA whose whole painted region is a real link', async ({ page }) => {
  await openApp(page, BOOKMARKS);
  await openHut(page, 0);
  const poster = await addedPoster(page);
  const region = poster.boxes.find((box: any) => box.surface?.color === '#0062c7');
  expect(region, 'the blue filled box reaches the room').toBeTruthy();
  expect(region.width, 'a natural control is not stretched through the text column').toBeLessThan(poster.pxWidth * 0.45);
  expect(region.height, 'the CSS line box does not become poster body copy height').toBeLessThan(poster.pxHeight * 0.1);
  expect(region.radius).toBeGreaterThan(0);
  const spot = poster.hotspots.find((h: any) => h.label === 'View Your Cart');
  expect(spot).toEqual(expect.objectContaining({ href: `${FIXTURES}/format-cart.html`, x: region.x, y: region.y, width: region.width, height: region.height }));
  expect(poster.hotspots.filter((h: any) => h.label === 'Return to Shopping')).toEqual([]);
  expect(poster.text).toContain('Item added to your cart');
  expect(poster.text).toContain('Return to Shopping');

  const [standX, standZ] = standBefore(poster);
  const probes: [string, number, number][] = [
    ['left padding', region.x + Math.min(8, region.width * 0.1), region.y + region.height / 2],
    ['right padding', region.x + region.width - Math.min(8, region.width * 0.1), region.y + region.height / 2],
    ['top padding', region.x + region.width / 2, region.y + Math.min(6, region.height * 0.15)],
    ['bottom padding', region.x + region.width / 2, region.y + region.height - Math.min(6, region.height * 0.15)],
  ];
  for (const [name, x, y] of probes) {
    await page.evaluate(([sx, sz, t]) => window.__vrb.aim(sx as number, sz as number, t as [number, number, number]), [standX, standZ, targetOnPoster(poster, x, y)] as [number, number, [number, number, number]]);
    await page.waitForTimeout(350);
    const shown = await state(page);
    expect(shown.hovered ?? shown.message, `${name} is part of the link, not dead paint`).toBe('View Your Cart');
  }

  const right = probes[1];
  await page.evaluate(([sx, sz, t]) => window.__vrb.aim(sx as number, sz as number, t as [number, number, number]), [standX, standZ, targetOnPoster(poster, right[1], right[2])] as [number, number, [number, number, number]]);
  await page.waitForTimeout(350);
  await page.evaluate(() => window.__vrb.activate());
  await page.waitForTimeout(600);
  await expect.poll(async () => (await state(page)).busy, { timeout: 30_000 }).toBe(false);
  const after = await state(page);
  expect(after.location).toEqual(expect.objectContaining({ kind: 'site', url: `${FIXTURES}/format-cart.html`, room: 0 }));
  expect(after.depth).toBe(2);
  expect(after.site?.title).toBe('Fixture Cart');
});
