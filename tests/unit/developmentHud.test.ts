/** Development HUD buttons: absent unless configured, laid out with the controls, hit as real meshes. */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordingContext } from './helpers';

vi.mock('../../src/scene/canvas', () => ({
  createCanvas: (width: number, height: number) => ({ width, height }),
  context2d: () => recordingContext(),
  canvasTexture: () => new THREE.Texture(),
  loadImage: () => Promise.reject(new Error('no images in these tests')),
}));

const { DEFAULT_CONFIG, parseConfig, setConfig } = await import('../../src/config');
const { Hud, HUD_BUTTONS, DEVELOPMENT_HUD_BUTTONS, hudLayout, shownDevelopmentButtons, paintWordButton } = await import('../../src/app/hud');

afterEach(() => setConfig(DEFAULT_CONFIG));
const enable = () => setConfig(parseConfig({ development: { enabled: true } }).config);
const disable = () => setConfig(parseConfig({ development: { enabled: false } }).config);

describe('shownDevelopmentButtons', () => {
  it('is on by default for the Alpha review build and can be switched off', () => {
    // The shipped review default is visible, not privacy-gated; the config switch still works both ways.
    expect(shownDevelopmentButtons().map((b) => b.id)).toEqual(['originalPage', 'decisions']);
    disable();
    expect(shownDevelopmentButtons()).toEqual([]);
    enable();
    expect(shownDevelopmentButtons().map((b) => b.id)).toEqual(['originalPage', 'decisions']);
    expect(new Set(shownDevelopmentButtons().map((b) => b.label)).size).toBe(2);
    expect(DEVELOPMENT_HUD_BUTTONS.every((b) => /\(development\)/.test(b.label))).toBe(true);
  });
});

describe('hudLayout development buttons', () => {
  it('are present by default, absent when disabled, and do not disturb the normal grid', () => {
    disable();
    const normal = hudLayout(1.24, 0.7);
    expect(normal.development).toBeUndefined();
    expect(Object.keys(normal.buttons).sort()).toEqual(HUD_BUTTONS.map((b) => b.id).sort());
    enable();
    const withDevelopment = hudLayout(1.24, 0.7);
    expect(Object.keys(withDevelopment.development!).sort()).toEqual(['decisions', 'originalPage']);
    expect(Object.keys(withDevelopment.buttons).sort()).toEqual(HUD_BUTTONS.map((b) => b.id).sort());
    // Only the column below the ordinary buttons gives way; their places are untouched.
    for (const id of ['origin', 'forward', 'bookmarks', 'places'] as const) {
      expect(withDevelopment.buttons[id]).toEqual(normal.buttons[id]);
    }
    disable();
    expect(hudLayout(1.24, 0.7)).toEqual(normal);
  });

  it.each([[1.24, 0.7], [0.62, 0.46], [0.35, 0.7], [2.4, 0.7]] as [number, number][])('fit below Places and above the slider in a %f x %f view', (w, h) => {
    enable();
    const layout = hudLayout(w, h);
    const dev = layout.development!;
    expect(Object.keys(dev)).toEqual(['originalPage', 'decisions']);
    // Both are full-width rows, after Places, in order, never overlapping the slider/corner.
    expect(dev.originalPage.y).toBeLessThan(layout.buttons.places.y);
    expect(dev.decisions.y).toBeLessThan(dev.originalPage.y);
    expect(dev.originalPage.width).toBeCloseTo(layout.buttons.places.width);
    expect(dev.decisions.width).toBeCloseTo(layout.buttons.places.width);
    expect(dev.decisions.y - dev.decisions.size / 2).toBeGreaterThan(layout.slider.y + layout.slider.height / 2);
    for (const place of [...Object.values(layout.buttons), ...Object.values(dev)]) {
      expect(place.x - place.width / 2).toBeGreaterThanOrEqual(-w - 1e-9);
      expect(place.x + place.width / 2).toBeLessThanOrEqual(w + 1e-9);
      expect(place.y - place.size / 2).toBeGreaterThanOrEqual(-h - 1e-9);
      expect(place.y + place.size / 2).toBeLessThanOrEqual(h + 1e-9);
    }
  });

  it('shrinks to give way on a narrow, short view rather than run off the bottom', () => {
    enable();
    const phone = { halfW: 0.22, halfH: 0.48 };
    const perPx = (phone.halfH * 2) / 844;
    const layout = hudLayout(phone.halfW, phone.halfH, 1, new Set(), { minSize: 44 * perPx, brandRoom: 0.05 });
    expect(layout.development!.decisions.y - layout.development!.decisions.size / 2).toBeGreaterThanOrEqual(-phone.halfH - 1e-9);
    expect(layout.buttons.settings.y - layout.buttons.settings.size / 2).toBeGreaterThanOrEqual(-phone.halfH - 1e-9);
  });
});

describe('Hud development buttons', () => {
  const camera = () => new THREE.PerspectiveCamera();
  it('are built by default, absent when disabled, and built, laid out, hovered, pressed and recoverable when on', () => {
    const reviewDefault = new Hud(camera());
    expect(reviewDefault.hasButton('originalPage')).toBe(true);
    expect(reviewDefault.hasButton('decisions')).toBe(true);
    disable();
    const plain = new Hud(camera());
    expect(plain.hasButton('originalPage' as never)).toBe(false);
    expect(plain.hasButton('decisions' as never)).toBe(false);
    enable();
    const hud = new Hud(camera());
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
    hud.setCollapsed(true);
    for (const def of DEVELOPMENT_HUD_BUTTONS) expect(hud.isShown(def.id)).toBe(false);
    hud.setCollapsed(false);
    for (const def of DEVELOPMENT_HUD_BUTTONS) expect(hud.isShown(def.id)).toBe(true);
  });

  it('lays the meshes where the development layout puts them, and follows another viewport', () => {
    enable();
    const hud = new Hud(camera());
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
