// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HudOverlay, DEFAULT_DEVELOPMENT_TRANSPARENCY, domOverlayUsable, panelBackgroundAlpha, vrSessionInit } from '../../src/app/hudOverlay';
import { hudKeyboardModel } from '../../src/app/hudKeyboard';
import { decisionView, originalPageView, type DecisionView, type DevelopmentBuilding, type OriginalPageView } from '../../src/app/development';
import type { FormControl, SiteModel } from '../../src/site/model';
import type { HudKeyboardModel } from '../../src/app/hudKeyboard';
import { FORM_KEYBOARD_ROWS } from '../../src/layout/formKeyboard';

const control = (overrides: Partial<FormControl> = {}): FormControl => ({ id: 'f', tag: 'input', type: 'text', label: 'Order code', value: '', disabled: false, readOnly: false, required: true, visible: true, ...overrides });
const modelFor = (value: string, caret?: number, layer: string = 'letters', c = control()) => hudKeyboardModel('Check code', c, { value }, caret, layer)!;
const siteModel = (overrides: Partial<SiteModel> & { source?: unknown } = {}): SiteModel => ({
  url: 'https://shop.test/product', title: 'Pico', palette: { background: '#fff', surface: '#eee', text: '#111', heading: '#111', link: '#00f', accent: '#f00' },
  style: { wall: { color: '#fff' }, nav: { color: '#000', background: '#fff', fontFamily: 'serif', fontWeight: 400 }, radiusPx: 0, swatches: [] },
  fonts: [], baseFontPx: 16, headingFont: 'serif', bodyFont: 'serif', blocks: [], links: [], ...overrides,
});
const building = (overrides: Partial<DevelopmentBuilding> = {}): DevelopmentBuilding => ({ url: 'https://shop.test/product', model: siteModel(), formsModel: siteModel(), ...overrides });

describe('vrSessionInit', () => {
  it('requests dom-overlay as optional and hands VRButton the live overlay root', () => {
    const root = document.createElement('div');
    const init = vrSessionInit(root);
    expect(init).toEqual({ domOverlay: { root }, optionalFeatures: ['dom-overlay'] });
    expect(init.domOverlay.root).toBe(root);
  });
});

describe('domOverlayUsable', () => {
  it('is true on a screen whatever the session type, false in VR without a granted DOM overlay, true with one', () => {
    expect(domOverlayUsable(false, null)).toBe(true);
    expect(domOverlayUsable(false, 'screen')).toBe(true);
    expect(domOverlayUsable(true, null)).toBe(false);
    expect(domOverlayUsable(true, 'screen')).toBe(true);
    expect(domOverlayUsable(true, 'floating')).toBe(true);
    expect(domOverlayUsable(true, 'head-locked')).toBe(true);
  });
});

describe('panelBackgroundAlpha', () => {
  it('reads transparency as the share showing through, clamped', () => {
    expect(panelBackgroundAlpha(0)).toBe(1);
    expect(panelBackgroundAlpha(25)).toBe(0.75);
    expect(panelBackgroundAlpha(100)).toBe(0);
    expect(panelBackgroundAlpha(-10)).toBe(1);
    expect(panelBackgroundAlpha(120)).toBe(0);
    expect(panelBackgroundAlpha(NaN)).toBe(0.75);
  });
});

describe('HudOverlay keyboard', () => {
  let container: HTMLElement;
  beforeEach(() => { document.body.innerHTML = ''; container = document.createElement('div'); document.body.append(container); });

  it('hides until a field is shown, then exposes the field, requirement, form and value with a caret', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    const panel = container.querySelector('#hud-keyboard') as HTMLElement;
    expect(panel.hidden).toBe(true);
    expect(overlay.keyboardVisible).toBe(false);
    const model = modelFor('AéB', 2);
    overlay.showKeyboard(model);
    expect(overlay.keyboardVisible).toBe(true);
    expect(panel.textContent).toContain('Order code');
    expect(panel.textContent).toContain('Required');
    expect(panel.textContent).toContain('Check code');
    expect(panel.textContent).toContain('Enter sends the form');
    expect(overlay.keyboardValueText).toBe('AéB');
    const caret = panel.querySelector('.keyboard-caret')!;
    expect(caret.parentElement!.textContent).toBe('AéB');
    // Caret sits between the two text nodes, not as an extra character.
    expect(caret.previousSibling!.textContent).toBe('Aé');
    expect(caret.nextSibling!.textContent).toBe('B');
    overlay.showKeyboard(modelFor('AéB', 3, 'shift'));
    expect((panel.querySelector('.keyboard-shift') as HTMLButtonElement).getAttribute('aria-pressed')).toBe('true');
    expect(panel.querySelector('.keyboard-value')!.textContent).toBe('AéB');
    overlay.showKeyboard(modelFor('x', 1, 'symbols'));
    expect((panel.querySelector('.keyboard-symbols') as HTMLButtonElement).textContent).toBe('ABC');
    overlay.hideKeyboard();
    expect(overlay.keyboardVisible).toBe(false);
    overlay.dispose();
    expect(document.getElementById('hud-keyboard')).toBeNull();
  });

  it('renders textarea newlines as text and grows the value box semantics, never as markup', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('one\n<b>two</b>', 5, 'letters', control({ tag: 'textarea', type: 'textarea' })));
    expect(overlay.keyboardValueText).toBe('one\n<b>two</b>');
    expect(container.querySelector('.keyboard-value b')).toBeNull();
    expect((container.querySelector('.keyboard-hint') as HTMLElement).textContent).toBe('Enter adds a line. Done when finished.');
  });

  it('hides characters that the current layer does not have and shows them when it does', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('', 0, 'letters'));
    const cells = [...container.querySelectorAll('.keyboard-character')] as HTMLButtonElement[];
    expect(cells.filter((c) => !c.hidden).map((c) => c.dataset.action)).toContain('q');
    expect(cells.some((c) => c.hidden)).toBe(true);
    overlay.showKeyboard(modelFor('', 0, 'symbols'));
    expect((cells.filter((c) => !c.hidden).map((c) => c.dataset.action))).toContain('@');
    expect(cells.every((c) => c.disabled === c.hidden)).toBe(true);
  });

  it('keeps every key an exact, non-submitting button that reports its action once per click', () => {
    const keys: string[] = [];
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: (key) => keys.push(key) });
    overlay.showKeyboard(modelFor('', 0, 'letters'));
    for (const key of overlay.keyboardKeys) {
      expect(key.type).toBe('button');
      expect(key.tabIndex).toBe(-1);
      expect(key.getAttribute('aria-label')).toBeTruthy();
    }
    const a = overlay.keyboardKeys.find((k) => k.dataset.action === 'a')!;
    expect(a.textContent).toBe('a');
    const pointer = new Event('pointerdown', { cancelable: true });
    a.dispatchEvent(pointer);
    expect(pointer.defaultPrevented).toBe(true); // focus stays on the real field
    const mouse = new Event('mousedown', { cancelable: true });
    a.dispatchEvent(mouse);
    expect(mouse.defaultPrevented).toBe(true);
    a.click();
    expect(keys).toEqual(['a']);
    // Switch layer: the same slots are re-labelled, and the click sends the live key, not the painted one.
    overlay.showKeyboard(modelFor('', 0, 'shift'));
    const shifted = overlay.keyboardKeys.find((k) => k.dataset.action === 'A')!;
    shifted.click();
    expect(keys).toEqual(['a', 'A']);
    const done = overlay.keyboardKeys.find((k) => k.dataset.action === 'Done')!;
    done.click();
    expect(keys).toEqual(['a', 'A', 'Done']);
    // A key with no live action is inert.
    const stray = container.querySelector('.keyboard-character[hidden]') as HTMLButtonElement;
    stray.click();
    expect(keys).toHaveLength(3);
  });

  it('stops keyboard events at the overlay so a focused range cannot steer the scene, but leaves default behaviour', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    const range = container.querySelector('#development-transparency') as HTMLInputElement;
    const event = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    range.dispatchEvent(event);
    expect(outside).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false); // native range behaviour survives
    const keyup = new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true });
    range.dispatchEvent(keyup);
    document.removeEventListener('keydown', outside);
    overlay.dispose();
  });
});

describe('HudOverlay development panel', () => {
  let container: HTMLElement;
  beforeEach(() => { document.body.innerHTML = ''; container = document.createElement('div'); document.body.append(container); });

  it('has no development DOM when the config is off, even if toggled', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    expect(container.querySelector('#development-panel')).toBeNull();
    expect(overlay.toggleDevelopmentPanel('originalPage')).toBeNull();
    expect(overlay.developmentPanel).toBeNull();
    expect(() => overlay.setOriginalPage(originalPageView(building()))).not.toThrow();
    expect(() => overlay.setDecisions(decisionView(building()))).not.toThrow();
    expect(() => overlay.resetDevelopmentPanel()).not.toThrow();
    expect(overlay.transparency).toBe(DEFAULT_DEVELOPMENT_TRANSPARENCY);
    overlay.dispose();
  });

  it('toggles each panel, switches instead of stacking, and closes with its button', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    const panel = container.querySelector('#development-panel') as HTMLElement;
    expect(panel.hidden).toBe(true);
    expect(overlay.toggleDevelopmentPanel('originalPage')).toBe('originalPage');
    expect(panel.hidden).toBe(false);
    expect((container.querySelector('#development-title') as HTMLElement).textContent).toBe('Original page');
    expect((container.querySelector('#development-original') as HTMLElement).hidden).toBe(false);
    expect((container.querySelector('#development-decisions') as HTMLElement).hidden).toBe(true);
    expect(overlay.toggleDevelopmentPanel('decisions')).toBe('decisions');
    expect((container.querySelector('#development-title') as HTMLElement).textContent).toBe('Rendering decisions');
    expect((container.querySelector('#development-original') as HTMLElement).hidden).toBe(true);
    expect(overlay.toggleDevelopmentPanel('decisions')).toBeNull();
    expect(panel.hidden).toBe(true);
    overlay.toggleDevelopmentPanel('decisions');
    (container.querySelector('#development-close') as HTMLButtonElement).click();
    expect(overlay.developmentPanel).toBeNull();
    expect(panel.hidden).toBe(true);
    expect((container.querySelector('#development-close') as HTMLButtonElement).getAttribute('aria-label')).toBe('Close rendering decisions panel');
    overlay.dispose();
  });

  it('shows source truth with the reported response URL, sandboxed, inert, and scaled; or an honest absence', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    const frame = container.querySelector('#development-original-frame') as HTMLIFrameElement;
    overlay.setOriginalPage(null);
    expect((container.querySelector('#development-original-missing') as HTMLElement).textContent).toContain('No cabin');
    expect(frame.hidden).toBe(true);
    const srcdoc = '<h1>Original <em>Layout</em></h1><script>window.__pwned = 1</script><form action="/submit"><button>Go</button></form>';
    const sourceBuilding = building({ model: siteModel({ source: { srcdoc, finalUrl: 'https://shop.test/after-redirect' } }) });
    overlay.setOriginalPage(originalPageView(sourceBuilding));
    expect(frame.hidden).toBe(false);
    expect(frame.getAttribute('sandbox')).toBe('allow-same-origin');
    expect(frame.getAttribute('srcdoc')).toContain('<script>');
    expect(frame.getAttribute('tabindex')).toBe('-1');
    expect(frame.getAttribute('title')).toContain('Pico');
    const urls = (container.querySelector('.development-urls') as HTMLElement).textContent!;
    expect(urls).toContain('Cabin URL: https://shop.test/product');
    expect(urls).toContain('Final response URL: https://shop.test/after-redirect');
    // Scale calculation is reachable even before layout, with a desktop fallback width.
    overlay.fitFrame();
    expect(frame.style.width).toBe('1280px');
    expect(frame.style.transform).toContain('scale(');
    // Missing source: no iframe, reason shown.
    overlay.setOriginalPage(originalPageView(building()));
    expect(frame.hidden).toBe(true);
    expect(frame.getAttribute('srcdoc')).toBeNull();
    expect((container.querySelector('#development-original-missing') as HTMLElement).hidden).toBe(false);
    // Empty source: iframe shown, but said to be empty.
    const emptyBuilding = building({ model: siteModel({ source: { srcdoc: '  ', finalUrl: '' } }) });
    overlay.setOriginalPage(originalPageView(emptyBuilding));
    expect(frame.hidden).toBe(false);
    expect((container.querySelector('#development-original-missing') as HTMLElement).hidden).toBe(false);
    overlay.dispose();
  });

  it('shows derived layout facts and actual diagnostics when reported, and nothing invented otherwise', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    const content = () => (container.querySelector('#development-decisions-content') as HTMLElement).textContent ?? '';
    overlay.setDecisions(null);
    expect(content()).toContain('No cabin is loaded');
    overlay.setDecisions(decisionView(building())!);
    expect(content()).toContain('no planner diagnostics');
    expect(content()).toContain('derived from the rooms');
    expect(content()).toContain('Rooms: 0');
    expect(content()).toContain('Podium form: none');
    expect(content()).toContain('Source page (0)');
    // Diagnostics present but none for this page.
    overlay.setDecisions(decisionView(building({ plan: { title: 'Pico', palette: siteModel().palette, rooms: [], intelligence: { diagnostics: [] } } as unknown as DevelopmentBuilding['plan'] }))!);
    expect(content()).toContain('there are none for this page');
    // Malformed diagnostics list and entries.
    overlay.setDecisions(decisionView(building({ plan: { title: 'Pico', palette: siteModel().palette, rooms: [], intelligence: { diagnostics: 'x' } } as unknown as DevelopmentBuilding['plan'] }))!);
    expect(content()).toContain('could not be read');
    overlay.setDecisions(decisionView(building({ plan: { title: 'Pico', palette: siteModel().palette, rooms: [], intelligence: { diagnostics: [null, { id: 'd1', kind: 'podium', subject: 'Add Pico', action: 'placed on the podium', reason: 'single POST' }] } } as unknown as DevelopmentBuilding['plan'] }))!);
    expect(content()).toContain('#d1 · [podium] Add Pico — placed on the podium: single POST');
    expect(content()).toContain('1 diagnostic entry was not in the expected form');
    expect(container.querySelector('[data-diagnostic-id="d1"]')).not.toBeNull();
    // Rich facts: problem, ignore rules, focus/outcome and planner diagnostics together.
    const formBlock = { kind: 'form', id: 'add', label: 'Add Pico', action: '/add', method: 'post', enctype: 'application/x-www-form-urlencoded', noValidate: false, fieldsets: [], controls: [{ id: 'qty', tag: 'input', type: 'number', label: 'Quantity', value: '1', disabled: false, readOnly: false, required: true, visible: true }], runtime: { controls: {}, focus: 'qty', caret: 1, errors: {}, status: 'validation', message: 'Required', keyboard: true } };
    const withFacts = building({
      url: 'https://shop.test/entry',
      model: siteModel({ url: 'https://shop.test/final', title: 'Pico', problem: 'Too large', problemStatus: 413, blocks: [formBlock] as unknown as SiteModel['blocks'], links: [{ href: 'https://shop.test/Talk:x', label: 'Talk', role: 'nav' }] }),
      formsModel: siteModel({ blocks: [formBlock] as unknown as SiteModel['blocks'], links: [] }),
    });
    overlay.setDecisions(decisionView(withFacts, [{ fragment: 'Talk:', site: null }])!);
    expect(content()).toContain('Page URL from the model: https://shop.test/final');
    expect(content()).toContain('Problem: 413 Too large');
    expect(content()).toContain('Rooms: 0');
    expect(content()).toContain('Planned page (1)');
    expect(content()).toContain('1 page link matched 1 of 1 rule');
    expect(content()).toContain('Talk: — 1 link');
    expect(content()).toContain('Add Pico: validation; focused: Quantity (typing layer) — Required');
    overlay.dispose();
  });

  it('transparency slider is centered, labelled, keyboard reachable and applies live to the panel', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn(), transparency: 40 });
    const panel = container.querySelector('#development-panel') as HTMLElement;
    const range = container.querySelector('#development-transparency') as HTMLInputElement;
    const note = container.querySelector('#development-transparency-note') as HTMLElement;
    expect(range.type).toBe('range');
    expect(range.min).toBe('0');
    expect(range.max).toBe('100');
    expect(range.value).toBe('40');
    expect(range.getAttribute('aria-describedby')).toContain('development-transparency-note');
    expect(note.textContent).toContain('0 opaque');
    expect(note.textContent).toContain('100 clear');
    expect(panel.style.getPropertyValue('--development-panel-alpha')).toBe('0.6');
    const label = container.querySelector('label[for="development-transparency"]') as HTMLLabelElement;
    expect(label.textContent).toBe('Transparency');
    overlay.setTransparency(75);
    expect(range.value).toBe('75');
    expect(panel.style.getPropertyValue('--development-panel-alpha')).toBe('0.25');
    expect(range.getAttribute('aria-valuetext')).toBe('75% transparent');
    // User input event is the same path.
    range.value = '10';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    expect(overlay.transparency).toBe(10);
    expect(panel.style.getPropertyValue('--development-panel-alpha')).toBe('0.9');
    expect((container.querySelector('#development-transparency-value') as HTMLOutputElement).value).toBe('10%');
    // Out-of-range programmatic values clamp, never break the panel.
    overlay.setTransparency(140);
    expect(overlay.transparency).toBe(100);
    expect(panel.style.getPropertyValue('--development-panel-alpha')).toBe('0');
    overlay.setTransparency(-5);
    expect(overlay.transparency).toBe(0);
    expect(panel.style.getPropertyValue('--development-panel-alpha')).toBe('1');
    overlay.setTransparency(Number.NaN);
    expect(overlay.transparency).toBe(DEFAULT_DEVELOPMENT_TRANSPARENCY);
    overlay.dispose();
  });

  it('main HUD opacity affects keyboard UI but leaves Original Page and Decisions opacity alone', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    const devPanel = container.querySelector('#development-panel') as HTMLElement;
    const keyboard = container.querySelector('#hud-keyboard') as HTMLElement;
    devPanel.style.opacity = '0.8';
    overlay.setHudOpacity(25);
    expect(keyboard.style.opacity).toBe('0.25');
    expect(devPanel.style.opacity).toBe('0.8');
    overlay.setHudOpacity(100);
    expect(keyboard.style.opacity).toBe('1');
    expect(devPanel.style.opacity).toBe('0.8');
    overlay.dispose();
  });

  it('reset hides the panel, clears its content/source and returns transparency to the default', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    overlay.toggleDevelopmentPanel('originalPage');
    const originalBuilding = building({ model: siteModel({ source: { srcdoc: '<h1>Original</h1>', finalUrl: 'https://shop.test/final' } }) });
    overlay.setOriginalPage(originalPageView(originalBuilding));
    overlay.setDecisions(decisionView(building())!);
    overlay.setTransparency(80);
    overlay.resetDevelopmentPanel();
    expect(overlay.developmentPanel).toBeNull();
    expect((container.querySelector('#development-panel') as HTMLElement).hidden).toBe(true);
    expect(overlay.transparency).toBe(DEFAULT_DEVELOPMENT_TRANSPARENCY);
    expect((container.querySelector('.development-urls') as HTMLElement).textContent).toBe('');
    expect((container.querySelector('#development-decisions-content') as HTMLElement).textContent).toBe('');
    expect((container.querySelector('#development-original-frame') as HTMLIFrameElement).getAttribute('srcdoc')).toBeNull();
    expect((container.querySelector('#development-original-missing') as HTMLElement).hidden).toBe(true);
    overlay.dispose();
  });
});

describe('HudOverlay install and transparency edges', () => {
  beforeEach(() => { document.head.innerHTML = ''; document.body.innerHTML = ''; });

  it('installs one stylesheet in the document head and reuses it for later overlays', () => {
    const first = document.createElement('div');
    const second = document.createElement('div');
    document.body.append(first, second);
    new HudOverlay(first, { development: false, onKeyboardKey: vi.fn() });
    const style = document.head.querySelector('#hyperspace-hud-overlay-style') as HTMLStyleElement;
    expect(style).not.toBeNull();
    expect(style.textContent).toContain('#hud-keyboard');
    expect(style.textContent).toContain('#development-panel');
    const originalText = style.textContent;
    new HudOverlay(second, { development: true, onKeyboardKey: vi.fn() });
    const styles = document.head.querySelectorAll('#hyperspace-hud-overlay-style');
    expect(styles).toHaveLength(1);
    expect(styles[0]).toBe(style);
    expect(style.textContent).toBe(originalText);
  });

  it('falls back to the document element when an XHTML document has no head', () => {
    const doc = document.implementation.createDocument('http://www.w3.org/1999/xhtml', 'html', null);
    const container = doc.createElement('div') as unknown as HTMLElement;
    doc.documentElement.append(container);
    expect(doc.head).toBeFalsy();
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    const style = doc.documentElement.querySelector('#hyperspace-hud-overlay-style');
    expect(style).not.toBeNull();
    expect(style!.parentNode).toBe(doc.documentElement);
    expect(style!.textContent).toContain('#hud-overlay');
    overlay.dispose();
    expect(doc.documentElement.querySelector('#hud-overlay')).toBeNull();
  });

  it('clamps and rounds programmatic transparency for every panel state', () => {
    const container = document.createElement('div'); document.body.append(container);
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn(), transparency: 10.6 });
    expect(overlay.transparency).toBe(11);
    const panel = container.querySelector('#development-panel') as HTMLElement;
    const range = container.querySelector('#development-transparency') as HTMLInputElement;
    const output = container.querySelector('#development-transparency-value') as HTMLOutputElement;
    expect(range.value).toBe('11');
    expect(output.value).toBe('11%');
    expect(output.textContent).toBe('11%');
    expect(range.getAttribute('aria-valuetext')).toBe('11% transparent');
    overlay.setTransparency(49.5);
    expect(overlay.transparency).toBe(50);
    expect(panel.style.getPropertyValue('--development-panel-alpha')).toBe('0.5');
    overlay.setTransparency(Infinity);
    expect(overlay.transparency).toBe(DEFAULT_DEVELOPMENT_TRANSPARENCY);
    expect(panel.style.getPropertyValue('--development-panel-alpha')).toBe('0.75');
    overlay.setTransparency(-Infinity);
    expect(overlay.transparency).toBe(DEFAULT_DEVELOPMENT_TRANSPARENCY);
    overlay.setTransparency(0.4);
    expect(overlay.transparency).toBe(0);
    expect(panel.style.getPropertyValue('--development-panel-alpha')).toBe('1');
    expect(range.getAttribute('aria-valuetext')).toBe('0% transparent');
    overlay.setTransparency(99.6);
    expect(overlay.transparency).toBe(100);
    expect(output.value).toBe('100%');
    expect(panel.style.getPropertyValue('--development-panel-alpha')).toBe('0');
    // Showing the other panel must not reset the live transparency.
    overlay.toggleDevelopmentPanel('originalPage');
    overlay.toggleDevelopmentPanel('decisions');
    expect(overlay.transparency).toBe(100);
    expect(panel.style.getPropertyValue('--development-panel-alpha')).toBe('0');
  });

  it('keeps transparency state without a development panel and applies it only when present', () => {
    const container = document.createElement('div'); document.body.append(container);
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn(), transparency: 61.2 });
    expect(overlay.transparency).toBe(61);
    overlay.setTransparency(88.8);
    expect(overlay.transparency).toBe(89);
    expect(container.querySelector('#development-panel')).toBeNull();
    // Invalid input falls back rather than producing an invalid panel state later.
    overlay.setTransparency(NaN);
    expect(overlay.transparency).toBe(DEFAULT_DEVELOPMENT_TRANSPARENCY);
    overlay.setTransparency(Infinity);
    expect(overlay.transparency).toBe(DEFAULT_DEVELOPMENT_TRANSPARENCY);
  });

  it('panelBackgroundAlpha treats infinities as invalid, like NaN', () => {
    expect(panelBackgroundAlpha(Infinity)).toBe(0.75);
    expect(panelBackgroundAlpha(-Infinity)).toBe(0.75);
    expect(panelBackgroundAlpha(Number.POSITIVE_INFINITY)).toBe(0.75);
  });
});

describe('HudOverlay keyboard state replacement', () => {
  let container: HTMLElement;
  beforeEach(() => { document.body.innerHTML = ''; document.head.innerHTML = ''; container = document.createElement('div'); document.body.append(container); });

  const full = (required: boolean) => modelFor('', 0, 'letters', control({ required }));

  it('clears and restores field semantics when the edited field changes', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    const field = container.querySelector('.keyboard-field') as HTMLElement;
    const form = container.querySelector('.keyboard-form') as HTMLElement;
    const required = container.querySelector('.keyboard-required') as HTMLElement;
    const hint = container.querySelector('.keyboard-hint') as HTMLElement;
    overlay.showKeyboard(full(true));
    expect(field.textContent).toBe('Order code');
    expect(form.textContent).toBe('Check code');
    expect(required.textContent).toBe('Required');
    expect(required.hidden).toBe(false);
    expect(hint.textContent).toBe('Enter sends the form. Done when finished.');
    // The same open keyboard is reused for another, optional textarea field.
    const optional = modelFor('draft', 2, 'letters', control({ label: 'Notes', tag: 'textarea', type: 'textarea', required: false }));
    optional.formLabel = 'Review order';
    overlay.showKeyboard(optional);
    expect(container.querySelector('#hud-keyboard')!.getAttribute('hidden')).toBeNull();
    expect(field.textContent).toBe('Notes');
    expect(form.textContent).toBe('Review order');
    expect(required.textContent).toBe('');
    expect(required.hidden).toBe(true);
    expect(hint.textContent).toBe('Enter adds a line. Done when finished.');
    // And back to a required single-line field; nothing from the textarea remains.
    overlay.showKeyboard(full(true));
    expect(field.textContent).toBe('Order code');
    expect(required.textContent).toBe('Required');
    expect(required.hidden).toBe(false);
    expect(hint.textContent).toBe('Enter sends the form. Done when finished.');
  });

  it('keeps the caret anchored through repeated value/caret updates and HTML-looking text', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    const value = container.querySelector('.keyboard-value') as HTMLElement;
    const show = (v: string, caret: number) => overlay.showKeyboard(modelFor(v, caret, 'letters', control({ tag: 'textarea', type: 'textarea' })));
    show('<img src=x onerror=alert(1)>\nline 2', 10);
    expect(overlay.keyboardValueText).toBe('<img src=x onerror=alert(1)>\nline 2');
    expect(value.querySelector('img')).toBeNull();
    let caret = value.querySelector('.keyboard-caret') as HTMLElement;
    expect(caret.previousSibling!.textContent).toBe('<img src=x');
    expect(caret.nextSibling!.textContent).toBe(' onerror=alert(1)>\nline 2');
    expect(caret.getAttribute('aria-hidden')).toBe('true');
    // Caret at both ends, then a replacement with fewer characters must not retain stale text nodes.
    show('abc', 0);
    caret = value.querySelector('.keyboard-caret') as HTMLElement;
    expect(caret.previousSibling!.textContent).toBe('');
    expect(caret.nextSibling!.textContent).toBe('abc');
    show('abc', 3);
    caret = value.querySelector('.keyboard-caret') as HTMLElement;
    expect(caret.previousSibling!.textContent).toBe('abc');
    expect(caret.nextSibling!.textContent).toBe('');
    show('é😀x', 1); // inside the UTF-16 pair before the astral character, as controller carets may be
    expect(overlay.keyboardValueText).toBe('é😀x');
    show('x', 1);
    expect(value.textContent).toBe('x');
    expect(value.querySelectorAll('.keyboard-caret')).toHaveLength(1);
    expect(value.querySelector('.keyboard-caret')!.previousSibling!.textContent).toBe('x');
  });

  it('scrolls the caret into view when supported and keeps editing when scrolling cannot run', () => {
    const proto = Element.prototype as Element & { scrollIntoView?: (arg?: unknown) => void };
    const had = Object.prototype.hasOwnProperty.call(proto, 'scrollIntoView');
    const original = proto.scrollIntoView;
    try {
      const calls: unknown[] = [];
      Object.defineProperty(proto, 'scrollIntoView', { configurable: true, writable: true, value: (arg: unknown) => calls.push(arg) });
      const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
      overlay.showKeyboard(modelFor('abcdef', 4));
      expect(calls).toEqual([{ block: 'nearest', inline: 'nearest' }]);
      expect((container.querySelector('.keyboard-caret') as HTMLElement).previousSibling!.textContent).toBe('abcd');
      // A layout-free/throwing implementation must not break the value update.
      Object.defineProperty(proto, 'scrollIntoView', { configurable: true, writable: true, value: () => { throw new Error('no layout'); } });
      expect(() => overlay.showKeyboard(modelFor('abcdef', 2))).not.toThrow();
      expect(overlay.keyboardValueText).toBe('abcdef');
      expect((container.querySelector('.keyboard-caret') as HTMLElement).previousSibling!.textContent).toBe('ab');
    } finally {
      if (had) Object.defineProperty(proto, 'scrollIntoView', { configurable: true, writable: true, value: original });
      else delete (proto as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });

  it('shows only the live layer slots and clears stale keys when rows or cells disappear', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('', 0, 'symbols'));
    const cells = [...container.querySelectorAll('.keyboard-character')] as HTMLButtonElement[];
    const visibleAt = (r: number, c: number) => cells.find((b) => b.dataset.slot === `${r}-${c}`)!;
    expect(visibleAt(0, 0).textContent).toBe('-');
    expect(visibleAt(0, 0).dataset.action).toBe('-');
    expect(visibleAt(0, 0).hidden).toBe(false);
    expect(overlay.keyboardKeys[0]).toBe(visibleAt(0, 0));
    // Replace with a deliberately ragged model: first row has one key, second row is absent entirely.
    const base = modelFor('', 0, 'letters');
    const ragged: HudKeyboardModel = {
      ...base,
      characters: [[{ ...base.characters[0][0], action: 'only', label: 'Only', ariaLabel: 'Only key', active: true }]],
    };
    overlay.showKeyboard(ragged);
    expect(visibleAt(0, 0).hidden).toBe(false);
    expect(visibleAt(0, 0).disabled).toBe(false);
    expect(visibleAt(0, 0).dataset.action).toBe('only');
    expect(visibleAt(0, 0).textContent).toBe('Only');
    expect(visibleAt(0, 0).getAttribute('aria-label')).toBe('Only key');
    expect(visibleAt(0, 0).getAttribute('aria-pressed')).toBe('false');
    expect(visibleAt(0, 0).classList.contains('keyboard-character-active')).toBe(true);
    for (const cell of cells.filter((c) => c !== visibleAt(0, 0))) {
      expect(cell.hidden, cell.dataset.slot).toBe(true);
      expect(cell.disabled).toBe(true);
      expect(cell.dataset.action).toBeUndefined();
    }
    expect(overlay.keyboardKeys.slice(0, -9).map((b) => b.dataset.slot)).toEqual(['0-0']);
    // Restore a full layer; every cell becomes usable again with its new action and active state cleared.
    const restored = modelFor('', 0, 'shift');
    restored.characters[1][0] = { ...restored.characters[1][0], active: false };
    overlay.showKeyboard(restored);
    expect(visibleAt(0, 0).hidden).toBe(false);
    expect(visibleAt(0, 0).dataset.action).toBe('1');
    expect(visibleAt(0, 0).classList.contains('keyboard-character-active')).toBe(false);
    expect(visibleAt(3, 8).hidden).toBe(false); // last cell of the short row exists in the grid
    expect(visibleAt(3, 9).hidden).toBe(true); // beyond that row: no key
    expect(visibleAt(3, 8).dataset.action).toBe('.');
    expect(visibleAt(3, 8).textContent).toBe('.');
  });

  it('drops the active class when the same slot is reused for an inactive key', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    const base = modelFor('', 0, 'letters');
    const active: HudKeyboardModel = { ...base, characters: base.characters.map((row) => row.map((k) => ({ ...k, active: true }))) };
    overlay.showKeyboard(active);
    const key = container.querySelector('.keyboard-character[data-action="q"]') as HTMLButtonElement;
    expect(key.classList.contains('keyboard-character-active')).toBe(true);
    overlay.showKeyboard(modelFor('', 0, 'letters'));
    expect(key.classList.contains('keyboard-character-active')).toBe(false);
    expect(key.getAttribute('aria-pressed')).toBe('false');
  });

  it('renders every control with live labels and only layer keys pressed', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('', 0, 'shift'));
    const by = (id: string) => container.querySelector(`[data-control="${id}"]`) as HTMLButtonElement;
    expect(by('Shift').getAttribute('aria-pressed')).toBe('true');
    expect(by('Shift').className).toContain('keyboard-shift');
    expect(by('Symbols').getAttribute('aria-pressed')).toBe('false');
    for (const id of ['Space', 'Left', 'Right', 'Backspace', 'Clear', 'Enter', 'Done']) {
      expect(by(id).hasAttribute('aria-pressed'), id).toBe(false);
    }
    expect(by('Left').textContent).toBe('←');
    expect(by('Left').getAttribute('aria-label')).toBe('Left');
    expect(by('Right').textContent).toBe('→');
    expect(by('Backspace').textContent).toBe('⌫');
    // Switch to symbols: the same buttons take the new labels and pressed state, with nothing stale.
    overlay.showKeyboard(modelFor('', 0, 'symbols'));
    expect(by('Shift').getAttribute('aria-pressed')).toBe('false');
    expect(by('Symbols').getAttribute('aria-pressed')).toBe('true');
    expect(by('Symbols').textContent).toBe('ABC');
    // And back to letters: pressed state clears on the previously active layer key.
    overlay.showKeyboard(modelFor('', 0, 'letters'));
    expect(by('Shift').getAttribute('aria-pressed')).toBe('false');
    expect(by('Symbols').getAttribute('aria-pressed')).toBe('false');
    expect(by('Symbols').textContent).toBe('Symbols');
  });

  it('reports character, space, edit and done actions exactly as rendered, in either layer state', () => {
    const keys: string[] = [];
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: (key) => keys.push(key) });
    overlay.showKeyboard(modelFor('', 0, 'symbols'));
    for (const action of ['@', 'Space', 'Left', 'Right', 'Backspace', 'Clear', 'Enter', 'Done', 'Symbols']) {
      const button = overlay.keyboardKeys.find((k) => k.dataset.action === action)!;
      expect(button).toBeDefined();
      button.click();
    }
    expect(keys).toEqual(['@', 'Space', 'Left', 'Right', 'Backspace', 'Clear', 'Enter', 'Done', 'Symbols']);
    // A character slot emptied in a later model is inert even if a click is dispatched directly.
    const base = modelFor('', 0, 'symbols');
    const emptied: HudKeyboardModel = { ...base, characters: base.characters.map((row) => row.map((k) => ({ ...k, action: '' }))) };
    overlay.showKeyboard(emptied);
    const cell = container.querySelector('.keyboard-character[data-slot="0-0"]') as HTMLButtonElement;
    expect(cell.dataset.action).toBe('');
    cell.click();
    cell.dispatchEvent(new Event('click'));
    expect(keys).toHaveLength(9);
    // Removing the slot entirely disables it; a programmatic click cannot resurrect its stale action.
    overlay.showKeyboard(modelFor('', 0, 'symbols'));
    overlay.showKeyboard({ ...base, characters: [] });
    expect(cell.hidden).toBe(true);
    expect(cell.disabled).toBe(true);
    expect(cell.dataset.action).toBeUndefined();
    cell.dispatchEvent(new Event('click'));
    expect(keys).toHaveLength(9);
  });

  it('fresh keyboard buttons with no model action are inert while the panel is hidden', () => {
    const keys: string[] = [];
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: (k) => keys.push(k) });
    const panel = container.querySelector('#hud-keyboard') as HTMLElement;
    expect(panel.hidden).toBe(true);
    const cell = panel.querySelector('.keyboard-character') as HTMLButtonElement;
    expect(cell.dataset.action).toBeUndefined();
    expect(cell.disabled).toBe(false); // only the hidden panel makes it unreachable to a user
    cell.click();
    expect(keys).toEqual([]);
    // A control button likewise has no action until a model renders one.
    const control = panel.querySelector('[data-control="Space"]') as HTMLButtonElement;
    control.click();
    expect(keys).toEqual([]);
    overlay.dispose();
  });

  it('stops keydown, keyup and keypress at the overlay root without cancelling default behaviour', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    const outside = vi.fn();
    document.addEventListener('keydown', outside);
    document.addEventListener('keyup', outside);
    document.addEventListener('keypress', outside);
    try {
      for (const type of ['keydown', 'keyup', 'keypress']) {
        const target = type === 'keypress' ? container.querySelector('#development-panel')! : container.querySelector('.keyboard-caret') ?? container.querySelector('#hud-keyboard')!;
        // Use a real child for each event; even dispatch from nested content is stopped at the root.
        const event = new KeyboardEvent(type, { key: 'a', bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        expect(event.defaultPrevented, type).toBe(false);
      }
      expect(outside).not.toHaveBeenCalled();
      // And directly on child buttons/inputs, where a scene controller would normally hear it.
      overlay.showKeyboard(modelFor('', 0));
      const key = container.querySelector('.keyboard-character:not([hidden])') as HTMLButtonElement;
      for (const type of ['keydown', 'keyup', 'keypress']) key.dispatchEvent(new KeyboardEvent(type, { key: 'a', bubbles: true, cancelable: true }));
      expect(outside).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('keydown', outside); document.removeEventListener('keyup', outside); document.removeEventListener('keypress', outside);
    }
  });
});

describe('HudOverlay development panel rendering boundaries', () => {
  let container: HTMLElement;
  beforeEach(() => { document.body.innerHTML = ''; document.head.innerHTML = ''; container = document.createElement('div'); document.body.append(container); });

  const original = (overrides: Partial<OriginalPageView> = {}): OriginalPageView => ({
    available: true,
    buildingUrl: 'https://shop.test/cabin',
    title: 'Pico <b>&</b>',
    srcdoc: '<h1>Source</h1>',
    ...overrides,
  });
  const decision = (overrides: Partial<DecisionView> = {}): DecisionView => ({
    buildingUrl: 'https://shop.test/cabin',
    title: 'Pico',
    sourceBlocks: [], sourceBlockTotal: 0,
    plannedBlocks: [], plannedBlockTotal: 0,
    sourceLinks: 0, plannedLinks: 0,
    ignore: { inForce: 0, matched: [], matchedLinks: 0 },
    rooms: { count: 0, posters: 0, doors: 0 },
    forms: [],
    intelligence: { status: 'absent' },
    ...overrides,
  });
  const urlsText = () => (container.querySelector('.development-urls') as HTMLElement).textContent ?? '';
  const decisionsText = () => (container.querySelector('#development-decisions-content') as HTMLElement).textContent ?? '';

  it('reports model URL and missing final URL honestly, and clears stale source/missing content on every update', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    const frame = container.querySelector('#development-original-frame') as HTMLIFrameElement;
    const wrap = container.querySelector('.development-frame') as HTMLElement;
    const missing = container.querySelector('#development-original-missing') as HTMLElement;
    overlay.setOriginalPage(original({ modelUrl: 'https://model.test/page', finalUrl: undefined }));
    expect(urlsText()).toContain('Cabin URL: https://shop.test/cabin');
    expect(urlsText()).toContain('Page URL from the model: https://model.test/page');
    expect(urlsText()).toContain('Final response URL: not reported by this page source.');
    expect(frame.hidden).toBe(false);
    expect(wrap.hidden).toBe(false);
    expect(missing.hidden).toBe(true);
    expect(frame.getAttribute('title')).toBe('Original page, script-free: Pico <b>&</b>');
    // A second source without model/final URL and without a document replaces every prior fact.
    overlay.setOriginalPage(original({ available: false, srcdoc: undefined, reason: 'HTTP 503 from origin.', modelUrl: undefined, finalUrl: undefined }));
    expect(urlsText()).not.toContain('Page URL from the model');
    expect(urlsText()).toContain('Final response URL: not reported by this page source.');
    expect(frame.hidden).toBe(true);
    expect(frame.getAttribute('srcdoc')).toBeNull();
    expect(wrap.hidden).toBe(true);
    expect(missing.hidden).toBe(false);
    expect(missing.textContent).toBe('HTTP 503 from origin.');
    // Available but unusable source, with no reason supplied, gets the honest default rather than inventing one.
    overlay.setOriginalPage(original({ available: true, srcdoc: undefined, reason: undefined }));
    expect(missing.textContent).toBe('This page has no source document to show.');
    expect(frame.hidden).toBe(true);
    // Null with resetOnly suppresses the no-cabin message but still clears source/frame state.
    overlay.setOriginalPage(original());
    overlay.setOriginalPage(null, true);
    expect(urlsText()).toBe('');
    expect(missing.hidden).toBe(true);
    expect(missing.textContent).toBe('');
    expect(frame.hidden).toBe(true);
    expect(frame.getAttribute('srcdoc')).toBeNull();
    expect(wrap.hidden).toBe(true);
    // resetOnly false shows the honest absence again.
    overlay.setOriginalPage(null, false);
    expect(missing.hidden).toBe(false);
    expect(missing.textContent).toContain('No cabin is loaded');
    // An empty but available document is painted and explicitly described.
    overlay.setOriginalPage(original({ srcdoc: '  \n\t ', empty: true, finalUrl: 'https://final.test/empty' }));
    expect(frame.hidden).toBe(false);
    expect(frame.getAttribute('srcdoc')).toBe('  \n\t ');
    expect(missing.hidden).toBe(false);
    expect(missing.textContent).toBe('The source document is empty, so there is nothing to paint.');
    expect(urlsText()).toContain('Final response URL: https://final.test/empty');
    // A later non-empty source hides the empty warning again.
    overlay.setOriginalPage(original({ srcdoc: '<p>filled</p>', empty: false }));
    expect(missing.hidden).toBe(true);
    expect(missing.textContent).toBe('');
    expect(frame.getAttribute('srcdoc')).toBe('<p>filled</p>');
  });

  it('writes URL, problem, podium and diagnostic text literally, never as markup', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    const evil = '<img src=x onerror=alert(1)>';
    overlay.setOriginalPage(original({ buildingUrl: evil, modelUrl: evil, finalUrl: evil, title: evil }));
    expect(container.querySelector('.development-urls img')).toBeNull();
    expect(urlsText()).toContain(`Cabin URL: ${evil}`);
    expect(urlsText()).toContain(`Page URL from the model: ${evil}`);
    expect(urlsText()).toContain(`Final response URL: ${evil}`);
    overlay.setDecisions(decision({
      buildingUrl: evil, modelUrl: evil, title: evil, problem: evil, problemStatus: 500,
      rooms: { count: 2, posters: 3, doors: 4, podiumForm: evil },
      intelligence: { status: 'present', omitted: 0, diagnostics: [{ id: 'd<1>', kind: '<kind>', subject: evil, action: '<act>', reason: '<why>' }] },
      forms: [{ formId: 'f<1>', formLabel: evil, controlId: 'c', controlLabel: '<b>qty</b>', keyboard: true, status: '<validation>', message: evil }],
      ignore: { inForce: 1, matched: [{ label: evil, matches: 2 }], matchedLinks: 2 },
      sourceBlocks: [{ kind: evil, count: 2 }], sourceBlockTotal: 2,
      plannedBlocks: [{ kind: 'Form', count: 1 }], plannedBlockTotal: 1,
    }));
    expect(container.querySelector('#development-decisions-content img')).toBeNull();
    expect(container.querySelector('#development-decisions-content b')).toBeNull();
    expect(decisionsText()).toContain(`Title: ${evil}`);
    expect(decisionsText()).toContain(`Problem: 500 ${evil}`);
    expect(decisionsText()).toContain(`Podium form: ${evil}`);
    expect(decisionsText()).toContain(`#d<1> · [<kind>] ${evil} — <act>: <why>`);
    expect(decisionsText()).toContain(`${evil}: <validation>; focused: <b>qty</b> (typing layer) — ${evil}`);
    const item = container.querySelector('[data-diagnostic-id="d<1>"]') as HTMLElement;
    expect(item.title).toBe('Diagnostic d<1>');
    expect(item.textContent).toContain(evil);
  });

  it('renders problem diagnostics with and without a numeric status, including zero', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    overlay.setDecisions(decision({ problem: 'Refused' }));
    expect(decisionsText()).toContain('Problem: Refused');
    expect(decisionsText()).not.toContain('Problem: undefined');
    overlay.setDecisions(decision({ problem: 'Refused', problemStatus: 0 }));
    expect(decisionsText()).toContain('Problem: 0 Refused');
    overlay.setDecisions(decision({ problem: undefined, problemStatus: 418 }));
    expect(decisionsText()).not.toContain('Problem:');
    // No model URL means no model line; a same-page value would have been removed upstream, but render absent faithfully.
    overlay.setDecisions(decision({ modelUrl: undefined }));
    expect(decisionsText()).not.toContain('Page URL from the model');
  });

  it('renders planner diagnostics for empty, omitted, singular and plural cases', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    // Present but empty and nothing omitted: explicitly no diagnostics for this page.
    overlay.setDecisions(decision({ intelligence: { status: 'present', diagnostics: [], omitted: 0 } }));
    expect(decisionsText()).toContain('The planner reported diagnostics; there are none for this page.');
    // Empty but some omitted: say how many could not be read, not "none for this page".
    overlay.setDecisions(decision({ intelligence: { status: 'present', diagnostics: [], omitted: 2 } }));
    expect(decisionsText()).toContain('Planner diagnostics were present, but 2 could not be read. No usable decisions were reported.');
    // Diagnostics with nothing omitted: list them and add no omission footnote.
    overlay.setDecisions(decision({ intelligence: { status: 'present', diagnostics: [
      { id: 'a', kind: 'podium', subject: 'Form', action: 'placed', reason: 'single POST' },
      { id: 'b', kind: 'poster', subject: 'Map', action: 'shown', reason: 'image' },
    ], omitted: 0 } }));
    expect(decisionsText()).toContain('#a · [podium] Form — placed: single POST');
    expect(decisionsText()).toContain('#b · [poster] Map — shown: image');
    expect(decisionsText()).not.toContain('not in the expected form');
    // One omitted entry: singular wording and both verbs.
    overlay.setDecisions(decision({ intelligence: { status: 'present', diagnostics: [
      { id: 'a', kind: 'podium', subject: 'Form', action: 'placed', reason: 'single POST' },
    ], omitted: 1 } }));
    expect(decisionsText()).toContain('1 diagnostic entry was not in the expected form and is not shown.');
    // Two or more: plural wording.
    overlay.setDecisions(decision({ intelligence: { status: 'present', diagnostics: [
      { id: 'a', kind: 'podium', subject: 'Form', action: 'placed', reason: 'single POST' },
    ], omitted: 2 } }));
    expect(decisionsText()).toContain('2 diagnostic entries were not in the expected form and are not shown.');
    // Invalid diagnostics name the exact problem and say the layout facts are derived.
    overlay.setDecisions(decision({ intelligence: { status: 'invalid', problem: 'diagnostics was not a list.' }, rooms: { count: 1, posters: 2, doors: 3 } }));
    expect(decisionsText()).toContain('Planner diagnostics could not be read: diagnostics was not a list. Layout facts below are derived, not reported.');
    expect(decisionsText()).toContain('Rooms: 1 · Posters: 2 · Doors: 3');
  });

  it('renders absent planner diagnostics as derived, not as reported decisions', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    overlay.setDecisions(decision({ intelligence: { status: 'absent' } }));
    expect(decisionsText()).toContain('This cabin carries no planner diagnostics.');
    expect(decisionsText()).toContain('layout facts below are derived from the rooms that are actually built, not reported decisions.');
  });

  it('names a podium form when present and says none otherwise', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    overlay.setDecisions(decision({ rooms: { count: 1, posters: 1, doors: 1, podiumForm: 'Add Pico' } }));
    expect(decisionsText()).toContain('Podium form: Add Pico');
    expect(decisionsText()).not.toContain('forms are shown on posters');
    overlay.setDecisions(decision({ rooms: { count: 1, posters: 1, doors: 1 } }));
    expect(decisionsText()).toContain('Podium form: none; forms are shown on posters rather than the podium.');
  });

  it('counts blocks in first-appearance order and says none for empty ledgers', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    overlay.setDecisions(decision());
    expect(decisionsText()).toContain('Source page (0): none');
    expect(decisionsText()).toContain('Planned page (0): none');
    overlay.setDecisions(decision({
      sourceBlocks: [{ kind: 'paragraph', count: 3 }, { kind: 'image', count: 1 }], sourceBlockTotal: 4,
      plannedBlocks: [{ kind: 'form', count: 2 }], plannedBlockTotal: 2,
      sourceLinks: 7, plannedLinks: 5,
    }));
    expect(decisionsText()).toContain('Source page (4): paragraph ×3, image ×1');
    expect(decisionsText()).toContain('Planned page (2): form ×2');
    expect(decisionsText()).toContain('Links: source 7 · planned 5');
  });

  it('renders ignore-rule outcomes for none, singular/plural nonmatches and singular/plural matches', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    overlay.setDecisions(decision({ ignore: { inForce: 0, matched: [], matchedLinks: 0 } }));
    expect(decisionsText()).toContain('No ignore rules were in force.');
    overlay.setDecisions(decision({ ignore: { inForce: 1, matched: [], matchedLinks: 0 } }));
    expect(decisionsText()).toContain('1 rule was in force; none match this page’s links.');
    overlay.setDecisions(decision({ ignore: { inForce: 2, matched: [], matchedLinks: 0 } }));
    expect(decisionsText()).toContain('2 rules were in force; none match this page’s links.');
    overlay.setDecisions(decision({ ignore: { inForce: 1, matched: [{ label: 'Talk:', matches: 1 }], matchedLinks: 1 } }));
    expect(decisionsText()).toContain('1 page link matched 1 of 1 rule.');
    expect(decisionsText()).toContain('Talk: — 1 link');
    expect(decisionsText()).not.toContain('Talk: — 1 links');
    overlay.setDecisions(decision({ ignore: { inForce: 3, matched: [{ label: 'Talk:', matches: 2 }, { label: '*.pdf', matches: 1 }], matchedLinks: 2 } }));
    expect(decisionsText()).toContain('2 page links matched 2 of 3 rules.');
    expect(decisionsText()).toContain('Talk: — 2 links');
    expect(decisionsText()).toContain('*.pdf — 1 link');
    expect(decisionsText()).not.toContain('*.pdf — 1 links');
  });

  it('renders form attention with and without focus, typing layer and message', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    overlay.setDecisions(decision());
    expect(decisionsText()).toContain('No form control has the room’s attention, and no form has a non-idle status.');
    overlay.setDecisions(decision({ forms: [
      { formId: 'plain', formLabel: 'Plain form', controlId: '', controlLabel: '', keyboard: false, status: 'idle' },
      { formId: 'focus', formLabel: 'Focus form', controlId: 'qty', controlLabel: 'Quantity', keyboard: false, status: 'validation' },
      { formId: 'typing', formLabel: 'Typing form', controlId: 'notes', controlLabel: 'Notes', keyboard: true, status: 'validation', message: 'Required' },
    ] }));
    expect(decisionsText()).toContain('Plain form: idle');
    expect(decisionsText()).not.toContain('Plain form: idle; focused');
    expect(decisionsText()).toContain('Focus form: validation; focused: Quantity');
    expect(decisionsText()).not.toContain('Focus form: validation; focused: Quantity (typing layer)');
    expect(decisionsText()).toContain('Typing form: validation; focused: Notes (typing layer) — Required');
    // A message without focus still reports the outcome; focus without a message omits the dash.
    overlay.setDecisions(decision({ forms: [
      { formId: 'msg', formLabel: 'Message form', controlId: '', controlLabel: '', keyboard: false, status: 'error', message: 'Server refused' },
      { formId: 'focusmsg', formLabel: 'Focus message form', controlId: 'email', controlLabel: 'Email', keyboard: true, status: 'idle', message: 'Saved' },
    ] }));
    expect(decisionsText()).toContain('Message form: error — Server refused');
    expect(decisionsText()).toContain('Focus message form: idle; focused: Email (typing layer) — Saved');
  });

  it('replacing decisions clears diagnostic list and outcome content from the prior cabin', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    overlay.setDecisions(decision({
      intelligence: { status: 'present', diagnostics: [{ id: 'old', kind: 'podium', subject: 'Old form', action: 'placed', reason: 'old' }], omitted: 0 },
      rooms: { count: 1, posters: 1, doors: 1, podiumForm: 'Old form' },
    }));
    expect(decisionsText()).toContain('#old');
    expect(container.querySelector('[data-diagnostic-id="old"]')).not.toBeNull();
    overlay.setDecisions(decision({ title: 'New cabin', intelligence: { status: 'absent' } }));
    expect(decisionsText()).not.toContain('#old');
    expect(container.querySelector('[data-diagnostic-id="old"]')).toBeNull();
    expect(decisionsText()).not.toContain('Old form');
    expect(decisionsText()).toContain('Title: New cabin');
    // resetOnly clears everything and does not invent a no-cabin paragraph.
    overlay.setDecisions(decision({ title: 'Soon gone' }));
    overlay.setDecisions(null, true);
    expect(decisionsText()).toBe('');
    overlay.setDecisions(null, false);
    expect(decisionsText()).toContain('No cabin is loaded. Open a site to see how it is rendered.');
  });

  it('development methods are safe no-ops when development is disabled', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    expect(() => overlay.showDevelopmentPanel('decisions')).not.toThrow();
    expect(overlay.developmentPanel).toBeNull();
    expect(container.querySelector('#development-panel')).toBeNull();
    expect(() => overlay.hideDevelopmentPanel()).not.toThrow();
    expect(() => overlay.resetDevelopmentPanel()).not.toThrow();
    expect(overlay.transparency).toBe(DEFAULT_DEVELOPMENT_TRANSPARENCY);
    expect(() => overlay.setOriginalPage(original())).not.toThrow();
    expect(() => overlay.setDecisions(decision())).not.toThrow();
    expect(() => overlay.fitFrame()).not.toThrow();
    expect(() => overlay.refreshFrameFit()).not.toThrow();
    overlay.dispose();
  });
});

describe('HudOverlay source-frame fit', () => {
  let container: HTMLElement;
  beforeEach(() => { document.body.innerHTML = ''; document.head.innerHTML = ''; container = document.createElement('div'); document.body.append(container); });
  const withSource = (overlay: HudOverlay) => overlay.setOriginalPage({ available: true, buildingUrl: 'https://shop.test/cabin', title: 'Pico', srcdoc: '<p>Source</p>' });
  const widthOf = (wrap: HTMLElement, value: number) => Object.defineProperty(wrap, 'clientWidth', { configurable: true, get: () => value });

  it('scales desktop layout to narrow, exact and wide panels and sizes the scroll wrapper', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    withSource(overlay);
    const frame = container.querySelector('#development-original-frame') as HTMLIFrameElement;
    const wrap = container.querySelector('.development-frame') as HTMLElement;
    const inner = wrap.querySelector('.development-frame-inner') as HTMLElement;
    widthOf(wrap, 640);
    overlay.fitFrame();
    expect(frame.style.width).toBe('1280px');
    expect(frame.style.height).toBe('2400px');
    expect(frame.style.transform).toBe('scale(0.5)');
    expect(frame.style.transformOrigin).toContain('left');
    expect(frame.style.transformOrigin).toContain('top');
    expect(inner.style.width).toBe('640px');
    expect(inner.style.height).toBe('1200px');
    // Exactly desktop width: no upscaling.
    widthOf(wrap, 1280);
    overlay.fitFrame();
    expect(frame.style.transform).toBe('scale(1)');
    expect(inner.style.width).toBe('1280px');
    expect(inner.style.height).toBe('2400px');
    // Wider than desktop: capped at 1, not blown up.
    widthOf(wrap, 2000);
    overlay.fitFrame();
    expect(frame.style.transform).toBe('scale(1)');
    expect(inner.style.width).toBe('1280px');
    // A measured width of zero (not yet laid out) uses the desktop fallback, as before measurement exists.
    widthOf(wrap, 0);
    overlay.fitFrame();
    expect(frame.style.transform).toBe(`scale(${720 / 1280})`);
    expect(inner.style.width).toBe('720px');
    expect(inner.style.height).toBe(`${Math.round(2400 * (720 / 1280))}px`);
  });

  it('refits after a resize through refreshFrameFit, keeping the current document', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    withSource(overlay);
    const frame = container.querySelector('#development-original-frame') as HTMLIFrameElement;
    const wrap = container.querySelector('.development-frame') as HTMLElement;
    const inner = wrap.querySelector('.development-frame-inner') as HTMLElement;
    widthOf(wrap, 640);
    overlay.fitFrame();
    expect(frame.style.transform).toBe('scale(0.5)');
    widthOf(wrap, 320);
    overlay.refreshFrameFit();
    expect(frame.style.transform).toBe('scale(0.25)');
    expect(inner.style.width).toBe('320px');
    expect(inner.style.height).toBe('600px');
    // Refresh on a fresh, hidden panel is inert, not a stale-scale write.
    const other = new HudOverlay(document.createElement('div'), { development: true, onKeyboardKey: vi.fn() });
    expect(() => other.refreshFrameFit()).not.toThrow();
  });

  it('does not scale a hidden, cleared or unavailable frame, leaving prior styles alone', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    const frame = container.querySelector('#development-original-frame') as HTMLIFrameElement;
    const wrap = container.querySelector('.development-frame') as HTMLElement;
    // Cleared before any source: hidden, so no styles are written.
    overlay.setOriginalPage(null, true);
    widthOf(wrap, 640);
    overlay.fitFrame();
    expect(frame.style.width).toBe('');
    expect(frame.style.transform).toBe('');
    // Available source, then clear it: hidden again, styles from the last fit are not rewritten.
    withSource(overlay);
    overlay.fitFrame();
    const width = frame.style.width; const transform = frame.style.transform;
    overlay.setOriginalPage(null);
    expect(frame.hidden).toBe(true);
    widthOf(wrap, 320);
    overlay.fitFrame();
    expect(frame.style.width).toBe(width);
    expect(frame.style.transform).toBe(transform);
    // Unavailable source hides it too.
    overlay.setOriginalPage({ available: false, buildingUrl: 'https://shop.test/cabin', title: 'Pico', reason: 'No source.' });
    overlay.fitFrame();
    expect(frame.style.width).toBe(width);
  });

  it('still scales the iframe when the scroll wrapper has been replaced or reclassified, but only sizes a recognised inner', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    withSource(overlay);
    const frame = container.querySelector('#development-original-frame') as HTMLIFrameElement;
    const wrap = container.querySelector('.development-frame') as HTMLElement;
    const inner = wrap.querySelector('.development-frame-inner') as HTMLElement;
    // Ignore the initial automatic fit; start from an unsized inner and a 640px panel.
    inner.style.width = ''; inner.style.height = '';
    widthOf(wrap, 640);
    // Reclassified wrapper: scale is applied, but no inner size is written.
    inner.className = 'unexpected-wrapper';
    overlay.fitFrame();
    expect(frame.style.transform).toBe('scale(0.5)');
    expect(inner.style.width).toBe('');
    expect(inner.style.height).toBe('');
    // Missing inner entirely: still no throw and frame scaled.
    inner.remove();
    overlay.fitFrame();
    expect(frame.style.transform).toBe('scale(0.5)');
    expect(wrap.firstElementChild).toBeNull();
  });

  it('fits only the frame’s own wrapper, not an unrelated first child', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    withSource(overlay);
    const wrap = container.querySelector('.development-frame') as HTMLElement;
    const inner = wrap.querySelector('.development-frame-inner') as HTMLElement;
    inner.className = 'development-frame-inner extra'; // classList.contains is true despite extra class
    widthOf(wrap, 640);
    overlay.fitFrame();
    expect(inner.style.width).toBe('640px');
    // Replace the recognised inner with a section that merely contains the words in its class name is not enough;
    // classList contains does exact token matching, so this must not be sized.
    inner.className = 'development-frame-innerness';
    inner.style.width = ''; inner.style.height = '';
    overlay.fitFrame();
    expect(inner.style.width).toBe('');
  });
});

describe('HudOverlay defensive keyboard invariants', () => {
  // The constructor always builds a keyboard in production; these cases pin the documented optional
  // field's inert behaviour if the keyboard is unavailable, rather than letting a panel half-render.
  let container: HTMLElement;
  beforeEach(() => { document.body.innerHTML = ''; container = document.createElement('div'); document.body.append(container); });

  it('public keyboard surface is inert and non-throwing when no keyboard was built', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    Reflect.deleteProperty(overlay, 'keyboard');
    expect(overlay.keyboardVisible).toBe(false);
    expect(overlay.keyboardKeys).toEqual([]);
    expect(overlay.keyboardValueText).toBe('');
    expect(() => overlay.hideKeyboard()).not.toThrow();
    expect(() => overlay.showKeyboard(modelFor('abc', 1))).not.toThrow();
    // No hidden panel was filled in or exposed by the call.
    expect(overlay.keyboardVisible).toBe(false);
    expect((container.querySelector('.keyboard-value') as HTMLElement).textContent).toBe('');
    expect((container.querySelector('.keyboard-field') as HTMLElement).textContent).toBe('');
  });

  it('the private update path is a no-op if keyboard state disappears before rendering', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    Reflect.deleteProperty(overlay, 'keyboard');
    const update = (overlay as unknown as { updateKeyboard(model: HudKeyboardModel): void }).updateKeyboard.bind(overlay);
    expect(() => update(modelFor('abc', 1))).not.toThrow();
    expect((container.querySelector('.keyboard-value') as HTMLElement).textContent).toBe('');
    expect((container.querySelector('.keyboard-field') as HTMLElement).textContent).toBe('');
    expect((container.querySelector('#hud-keyboard') as HTMLElement).hidden).toBe(true);
  });
});

describe('HudOverlay keyboard transparency slider', () => {
  let container: HTMLElement;
  beforeEach(() => { document.body.innerHTML = ''; document.head.innerHTML = ''; container = document.createElement('div'); document.body.append(container); });
  const keyboardPanel = () => container.querySelector('#hud-keyboard') as HTMLElement;
  const keyboardRange = () => container.querySelector('#hud-keyboard-transparency') as HTMLInputElement;
  const keyboardOutput = () => container.querySelector('#hud-keyboard-transparency-value') as HTMLOutputElement;
  const keyboardNote = () => container.querySelector('#hud-keyboard-transparency-note') as HTMLElement;
  const model = (value = '', caret = 0) => modelFor(value, caret);

  it('sits between the hint and the character grid, named, horizontal, visible and fresh at 25', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(model());
    const panel = keyboardPanel();
    expect([...panel.children].map((child) => child.className)).toEqual([
      'keyboard-context', 'keyboard-value', 'keyboard-hint', 'keyboard-transparency',
      ...Array.from({ length: Math.max(...Object.values(FORM_KEYBOARD_ROWS).map((rows) => rows.length)) }, () => 'keyboard-row'), 'keyboard-controls',
    ]);
    const range = keyboardRange();
    expect(range.type).toBe('range');
    expect(range.min).toBe('0'); expect(range.max).toBe('100'); expect(range.step).toBe('1');
    expect(range.value).toBe('25'); expect(range.tabIndex).toBe(0);
    expect(range.getAttribute('aria-orientation')).toBe('horizontal');
    const label = container.querySelector('label[for="hud-keyboard-transparency"]') as HTMLLabelElement;
    expect(label.id).toBe('hud-keyboard-transparency-label');
    expect(label.textContent).toBe('Transparency');
    expect(label).toBe(container.querySelector('#hud-keyboard-transparency-label'));
    expect(keyboardNote().textContent).toBe('0 opaque · 100 clear');
    expect(keyboardOutput().textContent).toBe('25%');
    expect(keyboardOutput().getAttribute('for')).toBe('hud-keyboard-transparency');
    expect(range.getAttribute('aria-describedby')).toBe('hud-keyboard-transparency-note hud-keyboard-transparency-value');
    expect(range.getAttribute('aria-valuetext')).toBe('25% transparent');
    // 25% of what is behind shows through: 75% of the backing remains.
    expect(panel.style.getPropertyValue('--hud-keyboard-alpha')).toBe('0.75');
    expect(panel.getAttribute('aria-describedby')).toBe('hud-keyboard-hint');
    overlay.dispose();
  });

  it('keeps keyboard and Development sliders and state independent while both are open', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn(), transparency: 80 });
    overlay.showKeyboard(model('abc', 3));
    overlay.setKeyboardTransparency(40);
    overlay.toggleDevelopmentPanel('decisions');
    // Both surfaces visible at once, each carrying its own value; showing/switching one leaves the other alone.
    expect(keyboardPanel().hidden).toBe(false);
    const development = container.querySelector('#development-panel') as HTMLElement;
    expect(development.hidden).toBe(false);
    expect(development.style.getPropertyValue('--development-panel-alpha')).toBe('0.2');
    expect(keyboardPanel().style.getPropertyValue('--hud-keyboard-alpha')).toBe('0.6');
    expect(keyboardOutput().textContent).toBe('40%');
    expect((container.querySelector('#development-transparency-value') as HTMLOutputElement).textContent).toBe('80%');
    overlay.setTransparency(10);
    expect(keyboardRange().value).toBe('40');
    expect(keyboardPanel().style.getPropertyValue('--hud-keyboard-alpha')).toBe('0.6');
    overlay.setKeyboardTransparency(90);
    expect((container.querySelector('#development-transparency') as HTMLInputElement).value).toBe('10');
    expect(development.style.getPropertyValue('--development-panel-alpha')).toBe('0.9');
    overlay.toggleDevelopmentPanel('originalPage');
    expect(keyboardRange().value).toBe('90');
    overlay.hideDevelopmentPanel();
    expect(keyboardPanel().hidden).toBe(false);
    expect(keyboardRange().value).toBe('90');
    overlay.dispose();
  });

  it('keeps keyboard state through Development being absent, toggles and resets separately', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(model());
    overlay.setKeyboardTransparency(77);
    expect(overlay.transparency).toBe(25); // Development state untouched even with no panel
    overlay.resetDevelopmentPanel();
    expect(overlay.keyboardTransparency).toBe(25); // teardown/fresh boundary resets keyboard too
    expect(keyboardRange().value).toBe('25');
    overlay.dispose();
  });

  it('clamps, rounds and defaults non-finite programmatic values at both ends', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(model());
    const cases: [number, number, string][] = [
      [0, 0, '1'], [100, 100, '0'], [-5, 0, '1'], [105, 100, '0'], [24.4, 24, '0.76'], [24.6, 25, '0.75'], [NaN, 25, '0.75'], [Infinity, 25, '0.75'], [-Infinity, 25, '0.75'],
    ];
    for (const [input, expected, alpha] of cases) {
      overlay.setKeyboardTransparency(input);
      expect(overlay.keyboardTransparency).toBe(expected);
      expect(keyboardRange().value).toBe(String(expected));
      expect(keyboardOutput().value).toBe(`${expected}%`);
      expect(keyboardOutput().textContent).toBe(`${expected}%`);
      expect(keyboardRange().getAttribute('aria-valuetext')).toBe(`${expected}% transparent`);
      expect(keyboardPanel().style.getPropertyValue('--hud-keyboard-alpha')).toBe(alpha);
    }
    overlay.dispose();
  });

  it('applies a native range input event live, including semirange clamps and text output', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(model());
    const range = keyboardRange();
    range.value = '63';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    expect(overlay.keyboardTransparency).toBe(63);
    expect(keyboardOutput().textContent).toBe('63%');
    expect(keyboardPanel().style.getPropertyValue('--hud-keyboard-alpha')).toBe('0.37');
    range.value = '0';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    expect(keyboardPanel().style.getPropertyValue('--hud-keyboard-alpha')).toBe('1');
    range.value = '100';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    expect(keyboardPanel().style.getPropertyValue('--hud-keyboard-alpha')).toBe('0');
    // An unusable input cannot park the panel at NaN; it falls back to the fresh default.
    const getter = vi.spyOn(range, 'value', 'get').mockReturnValue('not-a-number');
    range.dispatchEvent(new Event('input', { bubbles: true }));
    getter.mockRestore();
    expect(overlay.keyboardTransparency).toBe(25);
    overlay.dispose();
  });

  it('preserves choice across repaints and field updates within an editing session, then resets on hide/fresh show', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(model('a', 1));
    overlay.setKeyboardTransparency(64);
    // Text/caret repaints, layer switches and control updates are the same editing session.
    overlay.showKeyboard(modelFor('aB', 2, 'shift'));
    overlay.showKeyboard(modelFor('aB\n', 3, 'symbols', control({ tag: 'textarea', type: 'textarea' })));
    expect(overlay.keyboardTransparency).toBe(64);
    expect(keyboardRange().value).toBe('64');
    expect(keyboardPanel().style.getPropertyValue('--hud-keyboard-alpha')).toBe('0.36');
    expect(keyboardPanel().hidden).toBe(false);
    overlay.hideKeyboard();
    expect(overlay.keyboardTransparency).toBe(25);
    expect(keyboardPanel().style.getPropertyValue('--hud-keyboard-alpha')).toBe('0.75');
    expect(keyboardOutput().textContent).toBe('25%');
    expect(keyboardRange().getAttribute('aria-valuetext')).toBe('25% transparent');
    overlay.showKeyboard(model('fresh', 5));
    expect(overlay.keyboardTransparency).toBe(25);
    expect(keyboardRange().value).toBe('25');
    overlay.dispose();
  });

  it('resets on teardown/fresh even while hidden, and on cabin reset without disturbing Development', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn(), transparency: 60 });
    overlay.showKeyboard(model());
    overlay.setKeyboardTransparency(91);
    overlay.hideKeyboard();
    overlay.setKeyboardTransparency(72); // hidden/teardown remnant; a fresh show must not reuse it
    overlay.showKeyboard(model('new', 3));
    expect(overlay.keyboardTransparency).toBe(25);
    overlay.setKeyboardTransparency(88);
    overlay.showKeyboard(model('again', 5)); overlay.setKeyboardTransparency(88);
    overlay.resetDevelopmentPanel(); // teardown boundary: keyboard surface hides and resets too
    expect(overlay.keyboardVisible).toBe(false);
    expect(overlay.keyboardTransparency).toBe(25);
    expect(keyboardPanel().style.getPropertyValue('--hud-keyboard-alpha')).toBe('0.75');
    overlay.showKeyboard(model('fresh again', 11)); // next editing session starts default
    expect(overlay.keyboardTransparency).toBe(25);
    expect(overlay.transparency).toBe(25); // Development reset behavior is unchanged
    overlay.dispose();
  });

  it('label click focuses the range whether the field or the range had focus, without ending editing', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(model());
    const range = keyboardRange(); const label = container.querySelector('label[for="hud-keyboard-transparency"]') as HTMLLabelElement;
    const field = document.createElement('input'); field.id = 'label-field'; document.body.append(field); field.focus();
    for (const type of ['pointerdown', 'mousedown'] as const) {
      field.focus();
      const event = new Event(type, { cancelable: true });
      label.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(range);
    }
    expect(keyboardPanel().hidden).toBe(false);
    range.focus();
    const event = new Event('pointerdown', { cancelable: true });
    label.dispatchEvent(event);
    expect(document.activeElement).toBe(range);
    overlay.dispose();
    field.remove();
  });

  it('hide while the range owns focus returns focus to nobody, resets, and makes the panel inert', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(model());
    const range = keyboardRange();
    range.focus();
    expect(document.activeElement).toBe(range);
    overlay.hideKeyboard();
    expect(document.activeElement).not.toBe(range);
    expect(range.value).toBe('25');
    expect(keyboardPanel().hidden).toBe(true);
    overlay.dispose();
  });

  it('exposes layout hooks for responsive scroll, finger targets and centered slider', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(model());
    const style = (document.getElementById('hyperspace-hud-overlay-style') as HTMLStyleElement).textContent!;
    // Desktop/intermediate: width never forces overflow and the panel itself scrolls vertically.
    expect(style).toContain('width: min(700px, calc(100vw - 240px)); min-width: 520px; max-height: calc(100vh - 36px); max-height: calc(100dvh - 36px); overflow-y: auto; overflow-x: hidden');
    // Narrow portrait: five >=44px columns and a scrollable max-height panel.
    expect(style).toMatch(/@media \(max-width: 560px\)[\s\S]*minmax\(44px, 1fr\)/);
    // Short landscape/phone sideways: keep >=44px keys, scroll rather than hiding the hint or sending keys offscreen.
    const short = style.slice(style.indexOf('@media (max-height: 560px)'));
    expect(short).toContain('bottom: 6px');
    expect(short).toContain('max-height: calc(100vh - 12px)');
    expect(short).toContain('button { min-height: 44px; }');
    expect(short).not.toContain('keyboard-hint { display: none; }');
    // Horizontal, centred, focusable and a real touch target.
    expect(style).toMatch(/#hud-keyboard input\[type="range"\] \{ height: 44px; touch-action: pan-y; \}/);
    expect(style).toMatch(/:is\(#development-panel \.development-transparency, #hud-keyboard \.keyboard-transparency\) \{[^}]*width: min\(440px, 100%\)/);
    expect(style).toContain('#hud-keyboard .keyboard-transparency { box-sizing: border-box; margin: 0 auto 8px;');
    // Contrast floors: field/help/slider labels stay on dark chips even when the backing is clear.
    expect((style.match(/calc\(0\.68 \+ var\(--hud-keyboard-alpha, 0\.75\) \* 0\.25\)/g) ?? []).length).toBeGreaterThanOrEqual(3);
    // Background and border follow the backing alpha; contents are all on their own dark surfaces.
    expect(style).toContain('background: rgb(3 5 15 / var(--hud-keyboard-alpha, 0.75));');
    expect(style).toContain('border: 1px solid rgb(220 228 255 / calc(0.16 + var(--hud-keyboard-alpha, 0.75) * 0.30));');
    expect(style).toContain('text-shadow:'); // field, form, requirement, hint and slider labelling stay readable when clear
    expect(keyboardRange().parentElement!.className).toBe('keyboard-transparency');
    overlay.dispose();
  });
});

describe('HudOverlay keyboard range focus contract', () => {
  let container: HTMLElement;
  let field: HTMLInputElement;
  let area: HTMLTextAreaElement;
  beforeEach(() => {
    document.body.innerHTML = ''; document.head.innerHTML = '';
    container = document.createElement('div'); document.body.append(container);
    field = document.createElement('input'); field.id = 'form-entry'; field.value = 'abc'; document.body.append(field);
    area = document.createElement('textarea'); area.id = 'form-entry-textarea'; area.value = 'abc'; document.body.append(area);
  });
  const keyboard = () => container.querySelector('#hud-keyboard') as HTMLElement;
  const range = () => container.querySelector('#hud-keyboard-transparency') as HTMLInputElement;
  const key = (name: string) => container.querySelector(`.keyboard-${name}`) as HTMLButtonElement;
  const caret = () => [field.selectionStart, field.selectionEnd];

  it('moves focus from the hidden field to the range without delivering blur to the app, and preserves the selection', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 2));
    field.focus(); field.setSelectionRange(1, 2);
    const blur = vi.fn(); const focusout = vi.fn();
    field.addEventListener('blur', blur); field.addEventListener('focusout', focusout);
    range().focus();
    expect(document.activeElement).toBe(range());
    expect(blur).not.toHaveBeenCalled(); // App's blur listener would otherwise end editing and hide the keyboard
    expect(focusout).not.toHaveBeenCalled();
    expect(keyboard().hidden).toBe(false);
    expect(caret()).toEqual([1, 2]); // value/caret selection remains until focus returns
    overlay.dispose();
  });

  it('keys stay pointer-only, preventDefault, and hand focus back to the real field before editing', () => {
    const onKey = vi.fn(() => { expect(document.activeElement).toBe(field); });
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: onKey });
    overlay.showKeyboard(modelFor('abc', 2));
    field.focus(); field.setSelectionRange(1, 2); range().focus();
    expect(document.activeElement).toBe(range());
    const backspace = key('backspace');
    backspace.dataset.action = 'Backspace';
    const pointer = new Event('pointerdown', { cancelable: true });
    backspace.dispatchEvent(pointer);
    expect(pointer.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(field);
    expect(caret()).toEqual([1, 2]); // App will read the live selection and restore it after editing
    backspace.click();
    expect(onKey).toHaveBeenCalledExactlyOnceWith('Backspace');
    expect(document.activeElement).toBe(field);
    // A direct click (no pointer) also returns focus, rather than leaving physical typing on the range.
    range().focus();
    expect(document.activeElement).toBe(range());
    backspace.click();
    expect(onKey).toHaveBeenCalledTimes(2);
    expect(document.activeElement).toBe(field);
    overlay.dispose();
  });

  it('key activation uses the live key after a layer repaint and does not change keyboard transparency', () => {
    const onKey = vi.fn();
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: onKey });
    overlay.showKeyboard(modelFor('a', 1));
    overlay.setKeyboardTransparency(70);
    overlay.showKeyboard(modelFor('a', 1, 'shift'));
    field.focus(); range().focus();
    const shifted = container.querySelector('.keyboard-character[data-action="A"]') as HTMLButtonElement;
    shifted.click();
    expect(onKey).toHaveBeenCalledExactlyOnceWith('A');
    expect(overlay.keyboardTransparency).toBe(70);
    expect(keyboard().hidden).toBe(false);
    overlay.dispose();
  });

  it('arrow/home/end page keys stay native on the range and never reach the app or walker', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 3));
    field.focus(); range().focus();
    const walker = vi.fn(); const appField = vi.fn();
    document.addEventListener('keydown', walker);
    field.addEventListener('keydown', appField);
    for (const keyName of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']) {
      const event = new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true });
      range().dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false); // browser default may move the range
      expect(document.activeElement).toBe(range()); // focus stays for the next native key
    }
    expect(walker).not.toHaveBeenCalled(); // overlay root stopped them before the app's walker
    expect(appField).not.toHaveBeenCalled();
    document.removeEventListener('keydown', walker);
    overlay.dispose();
  });

  it('typing keys hand focus back before default, keeping caret and value for ordinary input', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 2));
    field.focus(); field.setSelectionRange(1, 2); range().focus();
    const appKeydown = vi.fn(); field.addEventListener('keydown', appKeydown);
    for (const keyName of ['x', 'Backspace', 'Delete', ' ', 'Dead', 'Process']) {
      range().focus(); field.setSelectionRange(1, 2);
      const event = new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true });
      range().dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false); // browser still performs text editing on the now-focused field
      expect(document.activeElement).toBe(field);
      expect(caret()).toEqual([1, 2]);
    }
    expect(appKeydown).not.toHaveBeenCalled(); // keydown target remains the range; default editing lands on the field
    overlay.dispose();
  });

  it('Shift/Ctrl/Alt/Meta keydowns do not yank focus away from the range before the arrow', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 3));
    field.focus(); range().focus();
    for (const keyName of ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock']) {
      range().dispatchEvent(new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true }));
      expect(document.activeElement).toBe(range());
    }
    overlay.dispose();
  });

  it('single-line Enter is delivered to the real field keydown exactly once, as the app expects', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 1));
    field.focus(); field.setSelectionRange(1, 1); range().focus();
    const app = vi.fn((event: KeyboardEvent) => { event.preventDefault(); event.stopPropagation(); field.blur(); overlay.hideKeyboard(); }); // as App.formEntryKeydown does
    field.addEventListener('keydown', app);
    const docWalker = vi.fn(); document.addEventListener('keydown', docWalker);
    const original = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, shiftKey: true });
    range().dispatchEvent(original);
    expect(original.defaultPrevented).toBe(true); // no double submit/default on the range
    expect(app).toHaveBeenCalledTimes(1);
    expect(app.mock.calls[0]![0]).toBeInstanceOf(KeyboardEvent);
    expect((app.mock.calls[0]![0] as KeyboardEvent).key).toBe('Enter');
    expect((app.mock.calls[0]![0] as KeyboardEvent).shiftKey).toBe(true);
    expect(docWalker).not.toHaveBeenCalled(); // the synthetic field event is stopped by the field listener itself
    expect(keyboard().hidden).toBe(true); // Enter can end editing once, through the real app path
    document.removeEventListener('keydown', docWalker);
    overlay.dispose();
  });

  it('textarea Enter is not stolen: focus returns and the browser can insert its newline', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 3, 'letters', control({ tag: 'textarea', type: 'textarea' })));
    area.focus(); area.setSelectionRange(3, 3);
    // Focus blur from area to range is captured just like the input field.
    range().focus();
    expect(document.activeElement).toBe(range());
    const app = vi.fn(); area.addEventListener('keydown', app);
    const original = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    range().dispatchEvent(original);
    expect(app).not.toHaveBeenCalled(); // the app returns early for textarea; default newline stays with the browser
    expect(original.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(area);
    overlay.dispose();
  });

  it('Escape is delivered once to the real field keydown, even from a textarea', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 3, 'letters', control({ tag: 'textarea', type: 'textarea' })));
    area.focus(); range().focus();
    const app = vi.fn((event: KeyboardEvent) => { event.preventDefault(); area.blur(); overlay.hideKeyboard(); });
    area.addEventListener('keydown', app);
    const original = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    range().dispatchEvent(original);
    expect(app).toHaveBeenCalledTimes(1);
    expect(original.defaultPrevented).toBe(true);
    expect(keyboard().hidden).toBe(true);
    overlay.dispose();
  });

  it('composition/IME keys are left alone rather than half-delivered to a blurred field', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 3));
    field.focus(); range().focus();
    const event = new KeyboardEvent('keydown', { key: 'Process', bubbles: true, cancelable: true, isComposing: true });
    range().dispatchEvent(event);
    expect(document.activeElement).toBe(range());
    expect(event.defaultPrevented).toBe(false);
    overlay.dispose();
  });

  it('Tab lets focus leave naturally, then delivers the withheld field blur once to end editing', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 2));
    field.focus(); range().focus();
    const walker = vi.fn(); document.addEventListener('keydown', walker); // app walker stays stopped by overlay root
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    range().dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(range()); // browser performs the Tab move; jsdom does not
    // Simulate the browser's subsequent focus change to a control outside the editing surface.
    const outside = document.createElement('button'); document.body.append(outside);
    const blur = vi.fn(() => overlay.hideKeyboard()); field.addEventListener('blur', blur);
    outside.focus(); // real jsdom focus transition if supported; otherwise dispatch below
    if (document.activeElement === range()) {
      range().dispatchEvent(new FocusEvent('blur', { relatedTarget: outside }));
      range().dispatchEvent(new FocusEvent('focusout', { relatedTarget: outside, bubbles: true }));
    }
    expect(blur).toHaveBeenCalledTimes(1); // not twice for blur+focusout
    expect(keyboard().hidden).toBe(true);
    expect(walker).not.toHaveBeenCalled();
    document.removeEventListener('keydown', walker);
    overlay.dispose();
  });

  it('focus returning from range to the real field is not an edit and never blurs/commits it', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 2));
    field.focus(); range().focus();
    const blur = vi.fn(); field.addEventListener('blur', blur);
    field.focus();
    expect(document.activeElement).toBe(field);
    expect(blur).not.toHaveBeenCalled();
    expect(keyboard().hidden).toBe(false);
    // Normal direct focus change field → somewhere outside still reaches the app untouched.
    const outside = document.createElement('button'); document.body.append(outside);
    outside.focus();
    expect(blur).toHaveBeenCalledTimes(1);
    overlay.dispose();
  });

  it('picks the textarea over the input when that is the live editing field', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 2, 'letters', control({ tag: 'textarea', type: 'textarea' })));
    area.focus(); range().focus();
    const inputKey = vi.fn(); const areaKey = vi.fn();
    field.addEventListener('keydown', inputKey); area.addEventListener('keydown', areaKey);
    range().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(areaKey).toHaveBeenCalledTimes(1);
    expect(inputKey).not.toHaveBeenCalled();
    overlay.dispose();
  });

  it('does not invent focus for headset/painted editing with no real field focused', () => {
    const onKey = vi.fn();
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: onKey });
    overlay.showKeyboard(modelFor('abc', 1));
    // Hidden fields exist in the document, but headset editing never focuses either of them.
    expect(document.activeElement).toBe(document.body);
    const rangeEl = range(); rangeEl.focus(); expect(document.activeElement).toBe(rangeEl);
    rangeEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(rangeEl); // no field to type into; native range keeps handling keys that apply
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    rangeEl.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false); // no hidden App field path in a headset
    field.value = 'untouched';
    key('backspace').click();
    expect(document.activeElement).toBe(rangeEl); // key must not steal a system field into headset editing
    expect(onKey).toHaveBeenCalledExactlyOnceWith('Backspace');
    expect(field.value).toBe('untouched');
    overlay.dispose();
  });

  it('stale/disconnected saved fields are not refocused or delivered a blur', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 1));
    field.focus(); range().focus(); field.remove();
    const blur = vi.fn(); field.addEventListener('blur', blur);
    const backspace = key('backspace'); backspace.dataset.action = 'Backspace';
    backspace.click(); // no live field to return to, but key still acts through the controller/app seam
    range().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    range().dispatchEvent(new FocusEvent('blur', { relatedTarget: document.body }));
    expect(blur).not.toHaveBeenCalled();
    overlay.dispose();
  });

  it('focus leaving the range delivers exactly one blur even if both blur and focusout reach capture', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 1));
    field.focus(); range().focus();
    const blur = vi.fn(); field.addEventListener('blur', blur); // no hide; session stays visible for the duplicate check
    const outside = document.createElement('button'); document.body.append(outside);
    range().dispatchEvent(new FocusEvent('blur', { relatedTarget: outside }));
    range().dispatchEvent(new FocusEvent('focusout', { relatedTarget: outside, bubbles: true }));
    expect(blur).toHaveBeenCalledTimes(1);
    overlay.dispose();
  });

  it('focusout-only environments end editing rather than stranding it', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 1));
    field.focus(); range().focus();
    const blur = vi.fn(); field.addEventListener('blur', blur);
    range().dispatchEvent(new FocusEvent('focusout', { relatedTarget: document.body, bubbles: true }));
    expect(blur).toHaveBeenCalledTimes(1);
    overlay.dispose();
  });

  it('focus moving from field to Development range is not kept, so Development behaves as before', () => {
    const overlay = new HudOverlay(container, { development: true, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 1));
    const dev = container.querySelector('#development-transparency') as HTMLInputElement;
    field.focus();
    const blur = vi.fn(() => overlay.hideKeyboard()); field.addEventListener('blur', blur);
    // jsdom focus transition field → Development range must reach the field listener.
    field.dispatchEvent(new FocusEvent('blur', { relatedTarget: dev }));
    field.dispatchEvent(new FocusEvent('focusout', { relatedTarget: dev, bubbles: true }));
    // A real focus() transition is the stronger pinned behavior; accept either delivery count from DOM implementations.
    expect(blur.mock.calls.length).toBeGreaterThanOrEqual(1);
    overlay.dispose();
  });

  it('slider keydown is inert when the keyboard session is over or its elements are gone', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 1));
    field.focus(); range().focus(); overlay.hideKeyboard();
    // Panel hidden and session ended: a stray range keydown must not refocus the field behind its back.
    const stray = range();
    field.focus(); // field may still be used by the next, unrelated edit; overlay is not listening
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    stray.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(field);
    // Defensive no-keyboard state: public transparency still records state, but no paint/key routing happens.
    Reflect.deleteProperty(overlay, 'keyboard');
    expect(() => overlay.setKeyboardTransparency(88)).not.toThrow();
    expect(overlay.keyboardTransparency).toBe(88);
    expect(() => stray.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true }))).not.toThrow();
    expect(() => overlay.hideKeyboard()).not.toThrow();
    overlay.dispose();
  });

  it('does not route typing to a live-session field that is no longer connected', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 1));
    field.focus();
    // A field can be disconnected by a browser/app edge while it remains the document activeElement in jsdom.
    Object.defineProperty(field, 'isConnected', { configurable: true, get: () => false });
    const event = new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true });
    range().dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    overlay.dispose();
  });

  it('uses the live focused field directly when no range has taken focus this session', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 1));
    field.focus();
    // Dispatching at the range while the field is still the document active element: the field is the live target.
    const event = new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true });
    range().dispatchEvent(event);
    expect(document.activeElement).toBe(field); // already there, not blurred/refocused into a selection change
    expect((overlay as unknown as { editingFocus: HTMLElement | null }).editingFocus).toBe(null);
    overlay.dispose();
  });

  it('falls back to a no-options focus call when an implementation rejects preventScroll', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 1));
    field.focus(); range().focus();
    const focus = vi.fn((options?: FocusOptions) => { if (options) throw new Error('unsupported'); HTMLElement.prototype.focus.call(field); });
    Object.defineProperty(field, 'focus', { configurable: true, value: focus });
    const event = new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true });
    range().dispatchEvent(event);
    expect(focus).toHaveBeenCalledTimes(2);
    expect(focus.mock.calls[0]![0]).toEqual({ preventScroll: true });
    expect(focus.mock.calls[1]!.length).toBe(0);
    overlay.dispose();
  });

  it('focus capture is inert when keyboard is hidden, disposed, or absent; dispose removes the document listeners', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    // Never shown: no session, no interception.
    field.focus(); range().focus();
    const blur = vi.fn(); field.addEventListener('blur', blur);
    field.dispatchEvent(new FocusEvent('blur', { relatedTarget: range() }));
    expect(blur).toHaveBeenCalledTimes(1);
    overlay.dispose();
    field.dispatchEvent(new FocusEvent('blur', { relatedTarget: range() }));
    expect(blur).toHaveBeenCalledTimes(2); // listener reached the field twice, overlay did not swallow either
  });

  it('mousedown paths also return focus, and focus-visible styling is provided by the stylesheet', () => {
    const overlay = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    overlay.showKeyboard(modelFor('abc', 1));
    field.focus(); range().focus();
    const backspace = key('backspace'); backspace.dataset.action = 'Backspace';
    const mouse = new Event('mousedown', { cancelable: true });
    backspace.dispatchEvent(mouse);
    expect(mouse.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(field);
    overlay.dispose();
    container.innerHTML = '';
    const overlay2 = new HudOverlay(container, { development: false, onKeyboardKey: vi.fn() });
    expect((document.getElementById('hyperspace-hud-overlay-style') as HTMLStyleElement).textContent).toContain('#hud-keyboard input[type="range"]:focus-visible');
    overlay2.dispose();
  });
});
