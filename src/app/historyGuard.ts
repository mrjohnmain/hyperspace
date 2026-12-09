/**
 * Keeps the browser's own back and forward from taking you out of HyperSpace.
 *
 * - An extra history entry (the guard), with the same URL, sits on top of the page's own. The
 *   browser's Back lands on the page's entry instead of leaving; we hear `popstate`, treat it as
 *   the app's own "back a page", and put the guard back. Pushing it again leaves nothing ahead,
 *   so Forward has nowhere to go.
 * - Chrome skips, on Back, entries a page added without the user having done anything, so the
 *   guard is put back on the next press of a key or button too, if it isn't already there.
 * - A mouse's back and forward buttons, and the keyboard's back and forward shortcuts (outside
 *   text fields, where Cmd+Left moves the caret), are stopped before the browser acts on them.
 *
 * Trackpad swipes are dealt with by `overscroll-behavior` in app/index.html; any that get through
 * are just another Back, and land on the guard.
 */

const GUARD_KEY = 'logInnGuard';

export interface GuardHistory {
  readonly state: unknown;
  pushState(data: unknown, unused: string, url?: string | URL | null): void;
}

export interface GuardWindow {
  readonly history: GuardHistory;
  readonly location: { readonly href: string };
  addEventListener(type: string, listener: (event: Event) => void, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, listener: (event: Event) => void, options?: boolean | EventListenerOptions): void;
}

/** True when the entry is one of the guard's own. */
export function isGuardState(state: unknown): boolean {
  return typeof state === 'object' && state !== null && (state as Record<string, unknown>)[GUARD_KEY] === true;
}

/** Input types where the arrow keys and their shortcuts edit text. */
const NON_TEXT_INPUTS = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit']);

/** True for a text field, where Cmd+Left and Alt+Left move the caret rather than go back. */
export function isTextEntry(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; type?: string; isContentEditable?: boolean } | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA') return true;
  return tag === 'INPUT' && !NON_TEXT_INPUTS.has((el.type ?? 'text').toLowerCase());
}

/** The browser's keyboard shortcuts for back and forward. */
export function isHistoryShortcut(event: Pick<KeyboardEvent, 'key' | 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>): boolean {
  if (event.key === 'BrowserBack' || event.key === 'BrowserForward') return true;
  const arrow = event.code === 'ArrowLeft' || event.code === 'ArrowRight';
  // Windows and Linux.
  if (event.altKey && !event.ctrlKey && !event.metaKey && arrow) return true;
  // macOS.
  if (event.metaKey && !event.ctrlKey && !event.altKey && (arrow || event.code === 'BracketLeft' || event.code === 'BracketRight')) return true;
  return false;
}

/** Mouse buttons 3 and 4 are back and forward. */
const isSideButton = (event: Event) => {
  const button = (event as MouseEvent).button;
  return button === 3 || button === 4;
};

export interface HistoryGuard {
  /** Whether the guard is the current entry. */
  readonly armed: boolean;
  /** Takes every listener away. The guard entry itself stays, harmlessly. */
  dispose(): void;
}

/**
 * Starts guarding. `onBack` is called for each Back the browser tries; it should step back
 * within the app, or do nothing when there's nowhere to go.
 */
export function installHistoryGuard(win: GuardWindow, onBack: () => void): HistoryGuard {
  const arm = () => {
    if (isGuardState(win.history.state)) return;
    // The same address, so ?debug and the like stay put.
    win.history.pushState({ [GUARD_KEY]: true }, '', win.location.href);
  };
  const onPopState = () => {
    // Coming forward onto the guard (rare, as nothing is ever left ahead of it): nothing to do.
    if (isGuardState(win.history.state)) return;
    arm();
    onBack();
  };
  // A press counts as the user doing something, which Chrome wants before it honours the entry.
  const onActivation = () => arm();
  const onSideButton = (event: Event) => {
    if (isSideButton(event)) event.preventDefault();
  };
  const onKey = (event: Event) => {
    const key = event as KeyboardEvent;
    if (isHistoryShortcut(key) && !isTextEntry(key.target)) key.preventDefault();
  };

  const listeners: [string, (event: Event) => void][] = [
    ['popstate', onPopState],
    ['pointerdown', onActivation],
    ['keydown', onActivation],
    ['mousedown', onSideButton],
    ['mouseup', onSideButton],
    ['auxclick', onSideButton],
    ['keydown', onKey],
  ];
  for (const [type, listener] of listeners) win.addEventListener(type, listener, { capture: true });
  arm();

  return {
    get armed() {
      return isGuardState(win.history.state);
    },
    dispose() {
      for (const [type, listener] of listeners) win.removeEventListener(type, listener, { capture: true });
    },
  };
}
