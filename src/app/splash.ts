/**
 * The welcome shown on a first visit: what the app is for and how to get about in it. It stays
 * away once someone ticks "Don't show this again", and ? brings it back.
 */
import { config } from '../config';
import type { KeyValueStore } from './bookmarkStore';

export const SPLASH_KEY = 'vr-browser.splash';
const HIDDEN = 'hidden';

/** Keys and what they do, for the desktop. */
const CONTROLS: [string[], string][] = [
  [['W', 'S', '↑', '↓'], 'Walk forward and backward'],
  [['A', 'D', '←', '→'], 'Turn left and right, or drag with the mouse (M for mouse look)'],
  [['Shift', '←', '→'], 'Step sideways'],
  [['Shift', '↑', '↓'], 'Look up and down'],
  [['Space', 'E', 'Enter', 'Click'], 'Open the door or link the ring is on'],
  [['Backspace'], 'Back a page'],
  [['B'], 'Bookmarks: move to a cabin, or add, rename and reorder sites'],
  [['P'], 'Places: move to a feed or a friend'],
  [['U'], 'Hide or restore the HUD controls'],
  [['?'], 'Show this guide again; use the HUD ? button too'],
];

/** Whether to greet someone as the app starts. Storage that can't be read means greeting them. */
export function splashWanted(storage: KeyValueStore | null): boolean {
  if (!config().app.splash) return false;
  try {
    return storage?.getItem(SPLASH_KEY) !== HIDDEN;
  } catch {
    return true;
  }
}

export class Splash {
  private readonly backdrop: HTMLDivElement;
  private readonly dontShow: HTMLInputElement;
  private readonly startButton: HTMLButtonElement;

  constructor(
    container: HTMLElement,
    private readonly storage: KeyValueStore | null,
    private readonly closed: () => void = () => {},
  ) {
    const { name } = config().app;
    this.backdrop = this.el('div');
    this.backdrop.id = 'splash';
    this.backdrop.hidden = true;
    const dialog = this.el('div');
    dialog.className = 'splash-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'splash-title');
    const title = this.el('h2', `Welcome to ${name}`);
    title.id = 'splash-title';

    const purpose = this.el(
      'p',
      `${name} is a web browser you walk through. Your bookmarks are cabins in a moonlit valley. Open a cabin's door and you step into ` +
        "that site as a building: its words and pictures hang on the walls as posters, in its own colours and fonts, and its links are more doors.",
    );

    const controls = this.el('dl');
    controls.className = 'splash-keys';
    for (const [keys, what] of CONTROLS) {
      const term = this.el('dt');
      keys.forEach((key) => term.append(this.el('kbd', key)));
      controls.append(term, this.el('dd', what));
    }

    const search = this.el('p', 'The podium where the paths meet searches the web. Click its box and type, or press its keys; the results go up as a cabin beside it.');
    const headset = this.el(
      'p',
      'In a headset, press Enter VR. The left stick walks, the right stick turns, the trigger opens what the ray points at or presses a button on the display, and B goes back.',
    );
    const note = this.el('p', "Pages are read without running their scripts, for safety, so sites built entirely by scripts show little. Forms and signing in aren't supported.");
    note.className = 'splash-note';

    const footer = this.el('div');
    footer.className = 'splash-footer';
    const label = this.el('label');
    this.dontShow = this.el('input');
    this.dontShow.type = 'checkbox';
    this.dontShow.name = 'dont-show';
    label.append(this.dontShow, " Don't show this again");
    this.startButton = this.el('button', 'Start exploring');
    this.startButton.type = 'button';
    this.startButton.addEventListener('click', () => this.close());
    footer.append(label, this.startButton);

    dialog.append(title, purpose, this.el('h3', 'Getting about'), controls, this.el('h3', 'Searching'), search, this.el('h3', 'In a headset'), headset, note, footer);
    this.backdrop.append(dialog);
    // Keys typed here are for the dialog, not for walking about behind it, while it's open.
    this.backdrop.addEventListener('keydown', (event) => {
      if (!this.isOpen) return;
      if (event.key === 'Escape') this.close();
      event.stopPropagation();
    });
    container.append(this.backdrop);
  }

  private el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  }

  get isOpen(): boolean {
    return !this.backdrop.hidden;
  }

  open(): void {
    if (this.isOpen) return;
    try {
      this.dontShow.checked = this.storage?.getItem(SPLASH_KEY) === HIDDEN;
    } catch {
      this.dontShow.checked = false;
    }
    this.backdrop.hidden = false;
    this.startButton.focus();
  }

  /** Closes it, remembering whether to show it next time. */
  close(): void {
    if (!this.isOpen) return;
    // Its button would keep the keyboard otherwise, hidden as it is, and keys would go nowhere.
    const focused = this.backdrop.ownerDocument.activeElement;
    if (focused instanceof HTMLElement && this.backdrop.contains(focused)) focused.blur();
    this.backdrop.hidden = true;
    try {
      if (this.dontShow.checked) this.storage?.setItem(SPLASH_KEY, HIDDEN);
      else this.storage?.removeItem(SPLASH_KEY);
    } catch {
      // It just won't be remembered.
    }
    this.closed();
  }
}
