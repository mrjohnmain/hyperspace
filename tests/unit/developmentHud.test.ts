/** Development HUD buttons: always built, hidden or shown by the app Settings preference, hit as real meshes. */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { recordingContext } from './helpers';

vi.mock('../../src/scene/canvas', () => ({
  createCanvas: (width: number, height: number) => ({ width, height }),
  context2d: () => recordingContext(),
  canvasTexture: () => new THREE.Texture(),
  loadImage: () => Promise.reject(new Error('no images in these tests')),
}));

const { Hud, HUD_BUTTONS, DEVELOPMENT_HUD_BUTTONS, hudLayout, shownDevelopmentButtons, paintWordButton } = await import('../../src/app/hud');


describe('shownDevelopmentButtons', () => {
  it('keeps both icon controls available for the in-app visibility switch', () => {
    // Both controls are always constructed; the app's Settings → Display preference controls visibility.
    expect(shownDevelopmentButtons().map((b) => b.id)).toEqual(['originalPage', 'decisions']);
    expect(shownDevelopmentButtons().map((b) => b.id)).toEqual(['originalPage', 'decisions']);
    expect(new Set(shownDevelopmentButtons().map((b) => b.label)).size).toBe(2);
    expect(DEVELOPMENT_HUD_BUTTONS.every((b) => /\(development\)/.test(b.label))).toBe(true);
  });
});

describe('hudLayout development buttons', () => {
  it('keeps icon positions stable while visibility is changed in Settings', () => {
    const normal = hudLayout(1.24, 0.7);
    expect(Object.keys(normal.development!).sort()).toEqual(['decisions', 'originalPage']);
    expect(Object.keys(normal.buttons).sort()).toEqual(HUD_BUTTONS.map((b) => b.id).sort());
    const withDevelopment = hudLayout(1.24, 0.7);
    expect(Object.keys(withDevelopment.development!).sort()).toEqual(['decisions', 'originalPage']);
    expect(Object.keys(withDevelopment.buttons).sort()).toEqual(HUD_BUTTONS.map((b) => b.id).sort());
    // Development icons are in their own top-left row and never disturb the navigation column.
    for (const id of ['forward', 'bookmarks', 'places'] as const) {
      expect(withDevelopment.buttons[id]).toEqual(normal.buttons[id]);
    }
    expect(hudLayout(1.24, 0.7)).toEqual(normal);
  });

  it.each([[1.24, 0.7], [0.62, 0.46], [0.35, 0.7], [2.4, 0.7]] as [number, number][])('fit below breadcrumbs in a %f x %f view', (w, h) => {
    const layout = hudLayout(w, h);
    const dev = layout.development!;
    expect(Object.keys(dev)).toEqual(['originalPage', 'decisions']);
    // Both icons share one compact row below the breadcrumbs.
    expect(dev.originalPage.y).toBeCloseTo(dev.decisions.y);
    expect(dev.originalPage.x).toBeLessThan(dev.decisions.x);
    expect(dev.originalPage.width).toBeCloseTo(dev.originalPage.size);
    expect(dev.decisions.width).toBeCloseTo(dev.decisions.size);
    expect(dev.originalPage.y + dev.originalPage.size / 2).toBeLessThan(layout.crumbs.y - layout.crumbs.height / 2);
    for (const place of [...Object.values(layout.buttons), ...Object.values(dev)]) {
      expect(place.x - place.width / 2).toBeGreaterThanOrEqual(-w - 1e-9);
      expect(place.x + place.width / 2).toBeLessThanOrEqual(w + 1e-9);
      expect(place.y - place.size / 2).toBeGreaterThanOrEqual(-h - 1e-9);
      expect(place.y + place.size / 2).toBeLessThanOrEqual(h + 1e-9);
    }
  });

  it('shrinks to give way on a narrow, short view rather than run off the bottom', () => {
    const phone = { halfW: 0.22, halfH: 0.48 };
    const perPx = (phone.halfH * 2) / 844;
    const layout = hudLayout(phone.halfW, phone.halfH, 1, new Set(), { minSize: 44 * perPx, brandRoom: 0.05 });
    expect(layout.development!.decisions.y - layout.development!.decisions.size / 2).toBeGreaterThanOrEqual(-phone.halfH - 1e-9);
    expect(layout.buttons.settings.y - layout.buttons.settings.size / 2).toBeGreaterThanOrEqual(-phone.halfH - 1e-9);
  });
});

describe('Hud development buttons', () => {
  const camera = () => new THREE.PerspectiveCamera();
  it('builds both controls hidden, then shows, lays out, hovers, presses and hides them from the Settings preference', () => {
    const hud = new Hud(camera());
    expect(hud.hasButton('originalPage')).toBe(true);
    expect(hud.hasButton('decisions')).toBe(true);
    expect(hud.isShown('originalPage')).toBe(false);
    expect(hud.isShown('decisions')).toBe(false);
    hud.setDevelopmentEnabled(true);
    for (const def of DEVELOPMENT_HUD_BUTTONS) {
      expect(hud.hasButton(def.id)).toBe(true);
      const mesh = hud.buttonMesh(def.id);
      expect(mesh.name).toBe(`hud-${def.id}`);
      expect(mesh.userData.label).toBe(def.label);
      expect(hud.isShown(def.id)).toBe(true);
      const material = mesh.material as THREE.MeshBasicMaterial;
      expect(material.opacity).toBeCloseTo(0.82);
      hud.setHoveredButton(def.id);
      expect(material.opacity).toBe(1);
      hud.setPressed(def.id, true);
      expect(material.color.getHex()).toBe(0xffd166);
      hud.setPressed(def.id, false);
      hud.setHoveredButton(null);
      expect(material.opacity).toBeCloseTo(0.82);
      // Disabled buttons still exist but fade, as Development uses availability for headsets.
      hud.setEnabled(def.id, false);
      expect(hud.isEnabled(def.id)).toBe(false);
      expect(material.opacity).toBeCloseTo(0.28);
      hud.setEnabled(def.id, true);
    }
    // The controls include the new buttons for window-fit checks.
    expect(hud.controls.map((m) => m.name)).toEqual(expect.arrayContaining(['hud-originalPage', 'hud-decisions']));
    hud.setDevelopmentEnabled(false);
    for (const def of DEVELOPMENT_HUD_BUTTONS) expect(hud.isShown(def.id)).toBe(false);
    hud.setDevelopmentEnabled(true);
    hud.setCollapsed(true);
    for (const def of DEVELOPMENT_HUD_BUTTONS) expect(hud.isShown(def.id)).toBe(false);
    hud.setCollapsed(false);
    for (const def of DEVELOPMENT_HUD_BUTTONS) expect(hud.isShown(def.id)).toBe(true);
  });

  it('lays the meshes where the development layout puts them, and follows another viewport', () => {
    const hud = new Hud(camera());
    hud.setDevelopmentEnabled(true);
    hud.setViewport(2, 70, 800);
    let layout = hud.layout;
    for (const def of DEVELOPMENT_HUD_BUTTONS) {
      const place = layout.development![def.id];
      const mesh = hud.buttonMesh(def.id);
      expect(mesh.position.x).toBeCloseTo(place.x);
      expect(mesh.position.y).toBeCloseTo(place.y);
      expect(mesh.scale.x).toBeCloseTo(place.width);
      expect(mesh.scale.y).toBeCloseTo(place.size);
    }
    hud.setImmersive();
    layout = hud.layout;
    for (const def of DEVELOPMENT_HUD_BUTTONS) {
      const place = layout.development![def.id];
      const mesh = hud.buttonMesh(def.id);
      expect(mesh.position.x).toBeCloseTo(place.x);
      expect(mesh.scale.y).toBeCloseTo(place.size);
    }
  });
});

describe('paintWordButton', () => {
  it('keeps short labels at full size and shrinks long ones to the face', () => {
    const short = recordingContext();
    paintWordButton(short as unknown as CanvasRenderingContext2D, 288, 96, 'Home');
    const shortFont = short.calls.find((c) => c.op === 'fillText')!.font!;
    const long = recordingContext();
    paintWordButton(long as unknown as CanvasRenderingContext2D, 288, 96, 'A very long development word that cannot fit');
    const longCall = long.calls.find((c) => c.op === 'fillText')!;
    const longFont = longCall.font!;
    const size = (font: string) => parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)![1]);
    expect(size(longFont)).toBeLessThan(size(shortFont));
    expect(Number(longCall.args[3])).toBeLessThanOrEqual(288 - 96 * 0.3 + 1e-9);
  });
});
