import { expect, type Page } from '@playwright/test';

export const FIXTURES = 'http://127.0.0.1:4610';

export interface Debug {
  state(): any;
  aim(x: number, z: number, target: [number, number, number]): void;
  activate(): void;
  siteModel(url: string): Promise<any>;
  canvasPixels(x: number, y: number, width?: number, height?: number): number[];
  hudPoint(id: string): { x: number; y: number };
  aimAtPodium(fx: number, fy: number): void;
  fireShootingStar(): void;
  setSkyTurning(on: boolean): void;
  jumpTo(key: string): Promise<void>;
  setEnvironment(name: string): Promise<void>;
  setLayout(name: string): Promise<void>;
  setTreeDensity(level: number): Promise<void>;
  crumbPoint(index: number): { x: number; y: number } | null;
  doorPictures(): { title: string; hasPicture: boolean; pictureSrc: string | null }[];
  sliderPoint(fraction: number): { x: number; y: number };
  hudBounds(): { left: number; top: number; right: number; bottom: number }[];
  aimAtFormControl(formId: string, controlId: string, optionIndex?: number): boolean;
  setHeadsetTextEntry(presenting: boolean): void;
  aimAtFormKey(formId: string, key: string): boolean;
  setReticleHidden(hidden: boolean): void;
  setDevelopmentSource(srcdoc: string, finalUrl?: string): boolean;
  clearDevelopmentSource(): boolean;
  setDevelopmentDiagnostics(diagnostics: { id: string; kind: string; subject: string; action: string; reason: string }[] | null): boolean;
  activateHudButtonRay(id: string): boolean;
}

declare global {
  interface Window {
    __vrb: Debug;
    __pwned?: unknown;
  }
}

/** Opens the app with the given bookmark list. Development tools are a saved in-app preference, not deployment config. */
export async function openApp(page: Page, bookmarks: unknown[], options: { awaitPreviews?: boolean; development?: boolean } = {}): Promise<void> {
  await page.route('**/bookmarks.json', (route) => route.fulfill({ json: bookmarks }));
  if (typeof options.development === 'boolean') {
    await page.addInitScript((enabled) => localStorage.setItem('hyperspace.development.enabled', String(enabled)), options.development);
  }
  await page.goto('/app/?debug');
  await page.waitForFunction(() => !!window.__vrb);
  if (options.awaitPreviews !== false) {
    await page.waitForFunction((n) => window.__vrb.state().previewsDone >= n, bookmarks.length, { timeout: 30_000 });
  }
}

export const state = (page: Page) => page.evaluate(() => window.__vrb.state());

/** Walks up to a cabin's door and opens it, through the real raycast path. */
export async function openHut(page: Page, index: number): Promise<void> {
  await page.evaluate((i) => {
    const hut = window.__vrb.state().huts[i];
    const { x, z } = hut.doorstep;
    // The door's centre is on the cabin side of the doorstep.
    const dx = hut.x - x;
    const dz = hut.z - z;
    const len = Math.hypot(dx, dz);
    window.__vrb.aim(x, z, [x + (dx / len) * 1.4, 1.15, z + (dz / len) * 1.4]);
  }, index);
  await activateAndSettle(page);
}

/** Aims from inside a room at one of its doors and opens it. */
export async function openRoomDoor(page: Page, match: (door: any) => boolean | string): Promise<void> {
  const doors = (await state(page)).room.doors as any[];
  const door = doors.find(match as (door: any) => boolean);
  if (!door) throw new Error('No matching door');
  await page.evaluate((d) => {
    // Doors on the end walls face along the room, and those on the side walls across it.
    const inward = Math.abs(Math.sin(d.rotationY)) < 0.5;
    const x = inward ? d.x : d.x - Math.sign(d.x) * 2;
    const z = inward ? d.z - Math.sign(d.z) * 2 : d.z;
    window.__vrb.aim(x, z, [d.x, 1.15, d.z]);
  }, door);
  await activateAndSettle(page);
}

export async function activateAndSettle(page: Page): Promise<void> {
  // A frame must pass for the camera's new orientation to reach its world matrix.
  await page.waitForTimeout(100);
  await page.evaluate(() => window.__vrb.activate());
  await waitIdle(page);
}

export async function waitIdle(page: Page): Promise<void> {
  // Door swing precedes the busy flag, so allow it to begin, then wait for it to finish.
  await page.waitForTimeout(650);
  await expect.poll(async () => (await state(page)).busy, { timeout: 30_000 }).toBe(false);
}

/** Where a HUD button is on screen. */
export const hudPoint = (page: Page, id: string) => page.evaluate((button) => window.__vrb.hudPoint(button), id);

/** Clicks a HUD button with the real mouse. */
export async function clickHud(page: Page, id: string): Promise<void> {
  const { x, y } = await hudPoint(page, id);
  await page.mouse.click(x, y);
}

/** Clicks an earlier breadcrumb, such as Valley, through the real HUD raycast path. */
export async function clickCrumb(page: Page, index: number): Promise<void> {
  const point = await page.evaluate((i) => window.__vrb.crumbPoint(i), index);
  if (!point) throw new Error(`No clickable breadcrumb at index ${index}`);
  await page.mouse.click(point.x, point.y);
}
