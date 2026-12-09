import { describe, expect, it, vi } from 'vitest';
import { installHistoryGuard, isGuardState, isHistoryShortcut, isTextEntry, type GuardWindow } from '../../src/app/historyGuard';

/** A window with a history stack that behaves like a browser's, as far as the guard can tell. */
class FakeWindow implements GuardWindow {
  entries: { state: unknown; url: string }[] = [{ state: null, url: 'http://app.test/?debug' }];
  index = 0;
  pushes = 0;
  private listeners = new Map<string, Set<(event: Event) => void>>();

  readonly history: GuardWindow['history'];

  get location() {
    return { href: this.entries[this.index].url };
  }

  constructor() {
    const entry = () => this.entries[this.index];
    this.history = {
      get state(): unknown {
        return entry().state;
      },
      pushState: (data: unknown, _unused: string, url?: string | URL | null) => {
        this.pushes++;
        // As in a browser: anything ahead is dropped.
        this.entries = this.entries.slice(0, this.index + 1);
        this.entries.push({ state: structuredClone(data), url: String(url ?? this.location.href) });
        this.index++;
      },
    };
  }

  addEventListener(type: string, listener: (event: Event) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }

  removeEventListener(type: string, listener: (event: Event) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, props: Record<string, unknown> = {}): { defaultPrevented: boolean } {
    const event = { type, defaultPrevented: false, target: null, ...props, preventDefault() { event.defaultPrevented = true; } };
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event as unknown as Event);
    return event;
  }

  /** The browser's Back button. */
  back(): void {
    if (this.index === 0) throw new Error('Left the app');
    this.index--;
    this.dispatch('popstate');
  }

  forward(): void {
    if (this.index === this.entries.length - 1) return;
    this.index++;
    this.dispatch('popstate');
  }

  listenerCount(): number {
    return [...this.listeners.values()].reduce((n, set) => n + set.size, 0);
  }
}

const setup = () => {
  const win = new FakeWindow();
  const onBack = vi.fn();
  const guard = installHistoryGuard(win, onBack);
  return { win, onBack, guard };
};

describe('history guard', () => {
  it('arms straight away, at the same address', () => {
    const { win, guard } = setup();
    expect(guard.armed).toBe(true);
    expect(win.entries).toHaveLength(2);
    expect(win.location.href).toBe('http://app.test/?debug');
    expect(win.entries[0].state).toBeNull();
  });

  it('re-arms on a press when it is not armed', () => {
    const { win, guard } = setup();
    // As if the page had been put back on its own entry some other way.
    win.index = 0;
    expect(guard.armed).toBe(false);
    win.dispatch('pointerdown');
    expect(guard.armed).toBe(true);
    win.index = 0;
    win.dispatch('keydown', { key: 'w', code: 'KeyW' });
    expect(guard.armed).toBe(true);
  });

  it('does not pile up entries on every press', () => {
    const { win } = setup();
    for (let i = 0; i < 20; i++) {
      win.dispatch('pointerdown');
      win.dispatch('keydown', { key: 'w', code: 'KeyW' });
    }
    expect(win.pushes).toBe(1);
    expect(win.entries).toHaveLength(2);
  });

  it('turns the browser Back into the app going back, and stays in the app', () => {
    const { win, onBack, guard } = setup();
    for (let i = 1; i <= 5; i++) {
      win.back();
      expect(onBack).toHaveBeenCalledTimes(i);
      expect(guard.armed).toBe(true);
    }
    // Never more than the page's own entry and the guard.
    expect(win.entries).toHaveLength(2);
    expect(win.location.href).toBe('http://app.test/?debug');
  });

  it('leaves nothing for Forward to go to', () => {
    const { win, onBack } = setup();
    win.back();
    const before = win.index;
    win.forward();
    expect(win.index).toBe(before);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('ignores popstate that lands on its own entry', () => {
    const { win, onBack } = setup();
    win.dispatch('popstate');
    expect(onBack).not.toHaveBeenCalled();
    expect(win.pushes).toBe(1);
  });

  it('keeps an existing guard entry after a reload rather than adding another', () => {
    const win = new FakeWindow();
    installHistoryGuard(win, vi.fn());
    // A reload keeps the entries and their states; a fresh guard is installed on the new page.
    installHistoryGuard(win, vi.fn());
    expect(win.pushes).toBe(1);
  });

  it('stops the mouse back and forward buttons', () => {
    const { win } = setup();
    for (const type of ['mousedown', 'mouseup', 'auxclick']) {
      expect(win.dispatch(type, { button: 3 }).defaultPrevented).toBe(true);
      expect(win.dispatch(type, { button: 4 }).defaultPrevented).toBe(true);
      expect(win.dispatch(type, { button: 0 }).defaultPrevented).toBe(false);
      expect(win.dispatch(type, { button: 1 }).defaultPrevented).toBe(false);
      expect(win.dispatch(type, { button: 2 }).defaultPrevented).toBe(false);
    }
  });

  it('stops back and forward shortcuts, but not in text fields', () => {
    const { win } = setup();
    const key = (code: string, mods: Record<string, boolean>, target: unknown = null) =>
      win.dispatch('keydown', { key: code, code, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...mods, target }).defaultPrevented;
    expect(key('ArrowLeft', { altKey: true })).toBe(true);
    expect(key('ArrowRight', { altKey: true })).toBe(true);
    expect(key('ArrowLeft', { metaKey: true })).toBe(true);
    expect(key('ArrowRight', { metaKey: true })).toBe(true);
    expect(key('BracketLeft', { metaKey: true })).toBe(true);
    expect(key('BracketRight', { metaKey: true })).toBe(true);
    // Plain arrows are for turning, and others are other shortcuts.
    expect(key('ArrowLeft', {})).toBe(false);
    expect(key('ArrowLeft', { shiftKey: true })).toBe(false);
    expect(key('ArrowLeft', { ctrlKey: true })).toBe(false);
    expect(key('KeyN', { metaKey: true })).toBe(false);
    // In a text field, these move the caret.
    const field = { tagName: 'INPUT', type: 'text' };
    expect(key('ArrowLeft', { metaKey: true }, field)).toBe(false);
    expect(key('ArrowRight', { altKey: true }, { tagName: 'INPUT', type: 'search' })).toBe(false);
    expect(key('ArrowLeft', { altKey: true }, { tagName: 'TEXTAREA' })).toBe(false);
    expect(key('ArrowLeft', { metaKey: true }, { tagName: 'DIV', isContentEditable: true })).toBe(false);
    // A checkbox or button isn't for typing.
    expect(key('ArrowLeft', { metaKey: true }, { tagName: 'INPUT', type: 'checkbox' })).toBe(true);
    expect(key('ArrowLeft', { altKey: true }, { tagName: 'BUTTON' })).toBe(true);
  });

  it('takes its listeners away when disposed', () => {
    const { win, guard } = setup();
    expect(win.listenerCount()).toBeGreaterThan(0);
    guard.dispose();
    expect(win.listenerCount()).toBe(0);
  });
});

describe('helpers', () => {
  it('recognises its own entries only', () => {
    expect(isGuardState({ logInnGuard: true })).toBe(true);
    expect(isGuardState(null)).toBe(false);
    expect(isGuardState({ other: 1 })).toBe(false);
    expect(isGuardState('logInnGuard')).toBe(false);
  });

  it('knows a text field', () => {
    expect(isTextEntry(null)).toBe(false);
    expect(isTextEntry({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(isTextEntry({ tagName: 'input', type: 'url' } as unknown as EventTarget)).toBe(true);
    expect(isTextEntry({ tagName: 'INPUT', type: 'radio' } as unknown as EventTarget)).toBe(false);
    expect(isTextEntry({ tagName: 'CANVAS' } as unknown as EventTarget)).toBe(false);
  });

  it('knows the media keys', () => {
    const base = { code: '', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };
    expect(isHistoryShortcut({ ...base, key: 'BrowserBack' })).toBe(true);
    expect(isHistoryShortcut({ ...base, key: 'BrowserForward' })).toBe(true);
    expect(isHistoryShortcut({ ...base, key: 'Backspace', code: 'Backspace' })).toBe(false);
  });
});
