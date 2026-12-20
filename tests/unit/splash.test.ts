// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, parseConfig, setConfig } from '../../src/config';
import { Splash, SPLASH_KEY, splashWanted } from '../../src/app/splash';

const memory = () => {
  const values = new Map<string, string>();
  return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, v), removeItem: (k: string) => void values.delete(k) };
};
const box = () => document.querySelector<HTMLInputElement>('#splash input[type=checkbox]')!;
const start = () => document.querySelector<HTMLButtonElement>('#splash button')!;

beforeEach(() => document.body.replaceChildren());
afterEach(() => setConfig(DEFAULT_CONFIG));

describe('the welcome', () => {
  it('greets a first visit, and says what the app is for and how to use it', () => {
    const storage = memory();
    expect(splashWanted(storage)).toBe(true);
    const splash = new Splash(document.body, storage);
    splash.open();
    expect(splash.isOpen).toBe(true);
    const text = document.getElementById('splash')!.textContent!;
    expect(text).toContain('Welcome to HyperSpace');
    expect(text).toContain('web browser you walk through');
    for (const words of ['Walk forward and backward', 'Turn left and right', 'Back a page', 'Bookmarks', 'Places', 'searches the web', 'Enter VR']) expect(text).toContain(words);
    expect(text).toContain('Show this guide again');
    expect(document.activeElement).toBe(start());
  });

  it('comes back next time unless told not to', () => {
    const storage = memory();
    const splash = new Splash(document.body, storage);
    splash.open();
    start().click();
    expect(splash.isOpen).toBe(false);
    expect(splashWanted(storage)).toBe(true);
    splash.open();
    box().checked = true;
    start().click();
    expect(storage.getItem(SPLASH_KEY)).toBe('hidden');
    expect(splashWanted(storage)).toBe(false);
  });

  it('shows the choice already made when opened again, and can be changed back', () => {
    const storage = memory();
    storage.setItem(SPLASH_KEY, 'hidden');
    const splash = new Splash(document.body, storage);
    splash.open();
    expect(box().checked).toBe(true);
    box().checked = false;
    start().click();
    expect(splashWanted(storage)).toBe(true);
  });

  it('closes with Escape, and keeps its keys from walking you about behind it', () => {
    const closed = vi.fn();
    const splash = new Splash(document.body, memory(), closed);
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    splash.open();
    start().dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
    expect(behind).not.toHaveBeenCalled();
    start().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(splash.isOpen).toBe(false);
    expect(closed).toHaveBeenCalledOnce();
    window.removeEventListener('keydown', behind);
  });

  it('hands the keyboard back once closed, so you can walk straight away', () => {
    const splash = new Splash(document.body, memory());
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    splash.open();
    start().click();
    expect(document.activeElement).not.toBe(start());
    // Even a key that does reach its old button gets through.
    start().dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
    expect(behind).toHaveBeenCalledTimes(2);
    window.removeEventListener('keydown', behind);
  });

  it('uses the app\'s name from the settings, and can be turned off there', () => {
    setConfig(parseConfig({ app: { name: 'Cabin Web' } }).config);
    new Splash(document.body, memory()).open();
    expect(document.getElementById('splash-title')!.textContent).toBe('Welcome to Cabin Web');
    setConfig(parseConfig({ app: { splash: false } }).config);
    expect(splashWanted(memory())).toBe(false);
  });

  it('still greets people when storage is unavailable, rather than failing', () => {
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); }, removeItem: () => { throw new Error('blocked'); } };
    expect(splashWanted(broken)).toBe(true);
    const splash = new Splash(document.body, broken);
    splash.open();
    expect(() => start().click()).not.toThrow();
    expect(splashWanted(null)).toBe(true);
  });
});
