/**
 * The DOM side of the HUD: a semi-transparent keyboard over a dark backing, and the two
 * development panels. The same root is handed to WebXR as its optional DOM overlay, so these
 * controls can be shown in a headset that supports it; on one that does not, the room's painted
 * typing keys remain the fallback and the app says development panels are unavailable there.
 *
 * All site/form text is written with textContent. The only HTML ever interpreted is the source
 * document's, inside a script-free sandbox that can load same-origin proxied assets.
 */
import { FORM_KEYBOARD_ROWS } from '../layout/formKeyboard';
import type { HudKeyboardModel } from './hudKeyboard';
import type { DecisionView, OriginalPageView } from './development';

export type DevelopmentPanelKind = 'originalPage' | 'decisions';

export interface HudOverlayOptions {
  /** Whether the saved in-app Development tools preference is on at startup. */
  development: boolean;
  /** A key pressed on the HUD keyboard. The app routes it through FormController.typeKey. */
  onKeyboardKey: (key: string) => void;
  /** Development panel transparency, 0-100. Development-only; tests and screenshots can set it. */
  transparency?: number;
}

/** Transparency is the share of what is behind that shows through: 0 is opaque, 100 clear. */
export const DEFAULT_DEVELOPMENT_TRANSPARENCY = 25;
/** The keyboard has its own session-only transparency, independent of the Development panel. */
export const DEFAULT_KEYBOARD_TRANSPARENCY = DEFAULT_DEVELOPMENT_TRANSPARENCY;

/** The width a page is laid out at before scaling to the development panel. */
const SOURCE_LAYOUT_WIDTH = 1280;
/** Reserved layout height for the sandboxed source; scripts cannot be run to measure it. */
const SOURCE_LAYOUT_HEIGHT = 2400;

/**
 * The session init handed to VRButton for an immersive-vr session. DOM Overlay is requested as an
 * optional feature, so headsets without it still enter VR; domOverlay.root is the live HUD overlay.
 * VRButton adds local-floor, bounded-floor and layers itself.
 */
export function vrSessionInit(root: Element): { domOverlay: { root: Element }; optionalFeatures: string[] } {
  return { domOverlay: { root }, optionalFeatures: ['dom-overlay'] };
}

/**
 * Whether DOM overlay content can be seen: always on a screen, and in an immersive session only
 * when the browser granted a DOM overlay. Painted podium keys still work without one.
 */
export function domOverlayUsable(presenting: boolean, overlayType: string | null): boolean {
  return !presenting || overlayType !== null;
}

/** Background opacity for a transparency percentage, clamped to what a range input can produce. */
export function panelBackgroundAlpha(transparency: number): number {
  const safe = Number.isFinite(transparency) ? Math.max(0, Math.min(100, transparency)) : DEFAULT_DEVELOPMENT_TRANSPARENCY;
  return (100 - safe) / 100;
}

const STYLE_ID = 'hyperspace-hud-overlay-style';
const STYLE = `
#hud-overlay { position: fixed; inset: 0; z-index: 8; pointer-events: none; font: 14px/1.35 system-ui, sans-serif; color: #eef2ff; }
#hud-overlay [hidden] { display: none !important; }
#hud-overlay button, #hud-overlay input { font: inherit; }
#hud-keyboard { z-index: 2; position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); box-sizing: border-box; width: min(700px, calc(100vw - 240px)); min-width: 520px; max-height: calc(100vh - 36px); max-height: calc(100dvh - 36px); overflow-y: auto; overflow-x: hidden; padding: 10px 12px 12px; border-radius: 14px; pointer-events: auto; background: rgb(3 5 15 / var(--hud-keyboard-alpha, 0.75)); border: 1px solid rgb(220 228 255 / calc(0.16 + var(--hud-keyboard-alpha, 0.75) * 0.30)); box-shadow: 0 10px 32px rgb(0 0 0 / 52%); backdrop-filter: blur(5px); -webkit-backdrop-filter: blur(5px); }
#hud-keyboard .keyboard-context { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; box-sizing: border-box; margin: 0 0 6px; padding: 4px 7px; border-radius: 8px; /* Contrast floor: the panel backing may be fully clear, these reading surfaces never are. */ background: rgb(3 5 15 / calc(0.68 + var(--hud-keyboard-alpha, 0.75) * 0.25)); border: 1px solid rgb(220 228 255 / calc(0.14 + var(--hud-keyboard-alpha, 0.75) * 0.14)); }
#hud-keyboard .keyboard-field { min-width: 0; font-weight: 750; color: #fff; overflow-wrap: anywhere; text-shadow: 0 1px 2px rgb(0 0 0 / 92%), 0 0 8px rgb(0 0 0 / 82%); }
#hud-keyboard .keyboard-form { color: #c3cbe8; font-size: 12px; text-shadow: 0 1px 2px rgb(0 0 0 / 92%), 0 0 7px rgb(0 0 0 / 82%); }
#hud-keyboard .keyboard-required { color: #ffd166; font-size: 12px; margin-left: 6px; text-shadow: 0 1px 2px rgb(0 0 0 / 92%); }
#hud-keyboard .keyboard-value { box-sizing: border-box; min-height: 38px; max-height: 88px; overflow: auto; margin: 0 0 6px; padding: 7px 9px; border-radius: 8px; background: rgb(10 14 31 / 82%); border: 1px solid rgb(223 230 255 / 24%); color: #fff; font: 15px/1.25 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
#hud-keyboard .keyboard-caret { display: inline-block; width: 2px; height: 1.05em; margin: 0 -1px; vertical-align: -0.18em; background: #ffd166; animation: hud-caret-blink 1.05s steps(1) infinite; }
@keyframes hud-caret-blink { 0%, 58% { opacity: 1; } 59%, 100% { opacity: 0.18; } }
#hud-keyboard .keyboard-hint { box-sizing: border-box; display: block; width: fit-content; max-width: 100%; margin: -2px 0 7px; padding: 3px 7px; border-radius: 7px; color: #c3cbe8; font-size: 11px; background: rgb(3 5 15 / calc(0.68 + var(--hud-keyboard-alpha, 0.75) * 0.25)); border: 1px solid rgb(220 228 255 / calc(0.14 + var(--hud-keyboard-alpha, 0.75) * 0.14)); text-shadow: 0 1px 2px rgb(0 0 0 / 92%), 0 0 7px rgb(0 0 0 / 82%); }
#hud-keyboard .keyboard-row { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 5px; margin: 0 0 5px; }
#hud-keyboard .keyboard-controls { display: flex; flex-wrap: wrap; gap: 5px; }
#hud-keyboard button { box-sizing: border-box; min-width: 44px; min-height: 44px; padding: 4px 7px; border: 1px solid rgb(223 230 255 / 24%); border-radius: 8px; background: rgb(39 42 61 / 84%); color: #f5f1e2; font-weight: 650; text-align: center; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
#hud-keyboard .keyboard-row button { min-width: 0; padding-left: 2px; padding-right: 2px; }
#hud-keyboard .keyboard-controls button { flex: 1 1 74px; }
#hud-keyboard button:hover { background: rgb(61 66 94 / 92%); }
#hud-keyboard button:active { transform: translateY(1px); }
#hud-keyboard button:focus-visible, #hud-keyboard input[type="range"]:focus-visible { outline: 3px solid #ffd166; outline-offset: 2px; }
#hud-keyboard button[aria-pressed="true"] { color: #181820; background: rgb(213 169 63 / 92%); border-color: #ffd166; }
#hud-keyboard button.keyboard-enter, #hud-keyboard button.keyboard-done { color: #181820; background: rgb(213 169 63 / 92%); }
@media (max-width: 900px) { #hud-keyboard { width: calc(100vw - 20px); min-width: 0; bottom: 58px; max-height: calc(100vh - 70px); max-height: calc(100dvh - 70px); padding-left: 8px; padding-right: 8px; } #hud-keyboard .keyboard-row { gap: 3px; } #hud-keyboard .keyboard-controls button { flex-basis: 62px; padding-left: 4px; padding-right: 4px; } }
@media (max-width: 560px) {
  /* Five usable columns on a narrow screen, rather than ten tiny ones. Rows wrap; the panel scrolls if height forces it. */
  #hud-keyboard { max-height: calc(100vh - 12px); max-height: calc(100dvh - 12px); bottom: 6px; }
  #hud-keyboard .keyboard-row { grid-template-columns: repeat(5, minmax(44px, 1fr)); gap: 4px; }
  #hud-keyboard button { min-height: 48px; font-size: 15px; }
}
@media (max-height: 560px) {
  /* Short landscape: keep the complete control reachable by scrolling, never shrink hit targets below a finger. */
  #hud-keyboard { bottom: 6px; max-height: calc(100vh - 12px); max-height: calc(100dvh - 12px); padding-top: 6px; }
  #hud-keyboard .keyboard-value { min-height: 28px; max-height: 52px; padding-top: 4px; padding-bottom: 4px; }
  #hud-keyboard .keyboard-hint { margin-bottom: 5px; }
  #hud-keyboard button { min-height: 44px; }
  #hud-keyboard .keyboard-row { margin-bottom: 3px; }
  #hud-keyboard .keyboard-transparency { margin-bottom: 5px; }
  #hud-keyboard .keyboard-transparency output { font-size: 12px; }
}
#development-panel { z-index: 1; position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); box-sizing: border-box; width: min(760px, calc(100vw - 32px)); max-height: calc(100vh - 48px); overflow: auto; padding: 16px 18px 18px; border-radius: 14px; pointer-events: auto; color: #eef2ff; background: rgb(3 5 15 / var(--development-panel-alpha, 0.75)); border: 1px solid rgb(223 230 255 / calc(0.16 + var(--development-panel-alpha, 0.75) * 0.30)); box-shadow: 0 12px 38px rgb(0 0 0 / 58%); backdrop-filter: blur(5px); }
#development-panel .development-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 0 0 4px; }
#development-panel h2 { margin: 0; font-size: 19px; }
#development-panel button { border: 1px solid rgb(223 230 255 / 28%); border-radius: 8px; padding: 7px 12px; color: #eef2ff; background: rgb(35 39 60 / calc(0.36 + var(--development-panel-alpha, 0.75) * 0.62)); font-weight: 650; cursor: pointer; }
#development-panel button:focus-visible, #development-panel input:focus-visible { outline: 3px solid #ffd166; outline-offset: 2px; }
:is(#development-panel .development-transparency, #hud-keyboard .keyboard-transparency) { display: flex; flex-direction: column; align-items: stretch; gap: 2px; width: min(440px, 100%); font-weight: 650; }
#development-panel .development-transparency { margin: 8px auto 12px; }
#hud-keyboard .keyboard-transparency { box-sizing: border-box; margin: 0 auto 8px; padding: 5px 9px 7px; border-radius: 10px; color: #eef2ff; background: rgb(3 5 15 / calc(0.68 + var(--hud-keyboard-alpha, 0.75) * 0.25)); border: 1px solid rgb(220 228 255 / calc(0.14 + var(--hud-keyboard-alpha, 0.75) * 0.14)); }
:is(#development-panel .development-transparency-head, #hud-keyboard .keyboard-transparency-head) { display: flex; align-items: baseline; justify-content: center; gap: 10px; text-align: center; }
:is(#development-panel .development-transparency, #hud-keyboard .keyboard-transparency) output { font-variant-numeric: tabular-nums; color: #ffd166; }
#hud-keyboard .keyboard-transparency-head label, #hud-keyboard .keyboard-transparency-note, #hud-keyboard .keyboard-transparency output { text-shadow: 0 1px 2px rgb(0 0 0 / 92%), 0 0 7px rgb(0 0 0 / 82%); }
:is(#development-panel input[type="range"], #hud-keyboard input[type="range"]) { box-sizing: border-box; width: 100%; margin: 0; accent-color: #ffd166; cursor: pointer; }
#development-panel input[type="range"] { height: 28px; }
#hud-keyboard input[type="range"] { height: 44px; touch-action: pan-y; }
:is(#development-panel .development-transparency-note, #hud-keyboard .keyboard-transparency-note) { color: #c3cbe8; font-size: 11px; font-weight: 500; text-align: center; }
#development-panel .development-url { margin: 4px 0; overflow-wrap: anywhere; color: #c3cbe8; font-size: 12px; }
#development-panel .development-url strong { color: #fff; }
#development-panel .development-note { margin: 8px 0 10px; color: #c3cbe8; font-size: 12px; }
#development-panel .development-frame { height: min(58vh, 620px); min-height: 220px; overflow: auto; border-radius: 9px; background: #fff; border: 1px solid rgb(223 230 255 / 30%); }
#development-panel .development-frame-inner { position: relative; }
#development-panel .development-frame iframe { position: absolute; left: 0; top: 0; border: 0; background: #fff; pointer-events: none; }
#development-panel .development-missing { margin: 14px 0 4px; padding: 12px; border-radius: 8px; color: #ffe8a3; background: rgb(83 60 10 / calc(0.34 + var(--development-panel-alpha, 0.75) * 0.45)); }
#development-panel .development-section { margin: 12px 0 0; padding: 10px 12px; border-radius: 9px; background: rgb(12 15 32 / calc(0.28 + var(--development-panel-alpha, 0.75) * 0.55)); border: 1px solid rgb(223 230 255 / calc(0.10 + var(--development-panel-alpha, 0.75) * 0.16)); }
#development-panel .development-section h3 { margin: 0 0 7px; font-size: 13px; color: #ffd166; }
#development-panel .development-section p { margin: 4px 0; overflow-wrap: anywhere; }
#development-panel .development-section ul { margin: 4px 0 0; padding: 0 0 0 19px; }
#development-panel .development-section li { margin: 3px 0; overflow-wrap: anywhere; }
#development-panel .development-derived { color: #aeb7d8; font-size: 11px; font-style: italic; }
@media (max-width: 620px) { #development-panel { width: calc(100vw - 16px); max-height: calc(100vh - 16px); padding: 12px; } #development-panel .development-frame { height: 48vh; } }
`;

interface KeyboardElements {
  panel: HTMLElement;
  field: HTMLElement;
  form: HTMLElement;
  required: HTMLElement;
  value: HTMLElement;
  hint: HTMLElement;
  characterSlots: { row: number; col: number; button: HTMLButtonElement }[];
  controlButtons: Map<string, HTMLButtonElement>;
  transparency: TransparencyControlElements;
}

/** The shared slider DOM used by the Development panel and the keyboard, with separate state/ids. */
interface TransparencyControlElements {
  row: HTMLElement;
  label: HTMLLabelElement;
  slider: HTMLInputElement;
  note: HTMLElement;
  output: HTMLOutputElement;
}

interface TransparencyControlSpec {
  inputId: string;
  labelId: string;
  noteId: string;
  outputId: string;
  rowClass: string;
  headClass: string;
  noteClass: string;
  initial: number;
  onInput: (value: number) => void;
}

interface DevelopmentElements {
  panel: HTMLElement;
  title: HTMLElement;
  close: HTMLButtonElement;
  slider: HTMLInputElement;
  output: HTMLOutputElement;
  transparency: TransparencyControlElements;
  original: HTMLElement;
  frame: HTMLIFrameElement;
  frameWrap: HTMLElement;
  originalUrls: HTMLElement;
  originalMissing: HTMLElement;
  decisions: HTMLElement;
  decisionsContent: HTMLElement;
}

/** Appends a labelled line, using text only. */
function line(parent: HTMLElement, className: string, label: string, text: string): void {
  const p = parent.ownerDocument.createElement('p');
  p.className = className;
  const strong = parent.ownerDocument.createElement('strong');
  strong.textContent = label;
  p.append(strong, parent.ownerDocument.createTextNode(text));
  parent.append(p);
}

/** A titled section for decision content. */
function section(parent: HTMLElement, title: string): HTMLElement {
  const div = parent.ownerDocument.createElement('div');
  div.className = 'development-section';
  const h = parent.ownerDocument.createElement('h3');
  h.textContent = title;
  div.append(h);
  parent.append(div);
  return div;
}

function paragraph(parent: HTMLElement, text: string, className = ''): void {
  const p = parent.ownerDocument.createElement('p');
  if (className) p.className = className;
  p.textContent = text;
  parent.append(p);
}

/** Counts as a compact ledger line. */
function countLine(counts: readonly { kind: string; count: number }[]): string {
  return counts.length ? counts.map(({ kind, count }) => `${kind} ×${count}`).join(', ') : 'none';
}

/** The one overlay root shared by the keyboard and the development panels. */
export class HudOverlay {
  readonly root: HTMLDivElement;
  private readonly doc: Document;
  private keyboard?: KeyboardElements;
  private development?: DevelopmentElements;
  private activePanel: DevelopmentPanelKind | null = null;
  private transparencyValue = DEFAULT_DEVELOPMENT_TRANSPARENCY;
  private keyboardTransparencyValue = DEFAULT_KEYBOARD_TRANSPARENCY;
  private keyboardSessionActive = false;
  /** The real editing field whose focus a keyboard slider may temporarily take, on a screen. */
  private editingFocus: HTMLElement | null = null;
  private readonly options: HudOverlayOptions;
  private readonly onFocusCapture = (event: FocusEvent): void => this.keyboardFocusCapture(event);

  constructor(container: HTMLElement, options: HudOverlayOptions) {
    this.options = options;
    this.doc = container.ownerDocument;
    this.installStyle();
    const root = this.doc.createElement('div');
    root.id = 'hud-overlay';
    // Keys and panels are inert to the app's canvas/window handlers; the browser still performs
    // default button/key behaviour inside, such as moving a focused range input.
    for (const type of ['keydown', 'keyup', 'keypress']) root.addEventListener(type, (event) => event.stopPropagation());
    container.append(root);
    this.root = root;
    // A focused range necessarily blurs the hidden editing field. Intercept that blur before it
    // reaches the app, which would otherwise hear it and finish editing, hiding the keyboard.
    for (const type of ['blur', 'focusout'] as const) this.doc.addEventListener(type, this.onFocusCapture, true);
    this.transparencyValue = this.clampTransparency(options.transparency ?? DEFAULT_DEVELOPMENT_TRANSPARENCY);
    this.keyboard = this.buildKeyboard();
    if (options.development) this.development = this.buildDevelopmentPanel();
  }

  dispose(): void {
    for (const type of ['blur', 'focusout'] as const) this.doc.removeEventListener(type, this.onFocusCapture, true);
    this.root.remove();
  }

  /** The keyboard is hidden until a text control is actually being edited. */
  showKeyboard(model: HudKeyboardModel): void {
    const keyboard = this.keyboard;
    if (!keyboard) return;
    // A hidden keyboard is a finished editing session. A visible one being painted again
    // (every keystroke, layer change or caret move) keeps the person's chosen transparency.
    if (!this.keyboardSessionActive) {
      this.keyboardSessionActive = true;
      this.editingFocus = null;
      this.setKeyboardTransparency(this.transparencyValue);
    }
    this.updateKeyboard(model);
    keyboard.panel.hidden = false;
  }

  /** Ends the keyboard editing surface and leaves it at its fresh default, ready for next time. */
  hideKeyboard(): void {
    const keyboard = this.keyboard;
    if (!keyboard) return;
    keyboard.panel.hidden = true;
    this.keyboardSessionActive = false;
    this.editingFocus = null;
    const active = this.doc.activeElement;
    if (active && keyboard.panel.contains(active)) (active as HTMLElement).blur();
    this.setKeyboardTransparency(this.transparencyValue);
  }

  get keyboardVisible(): boolean {
    return !!this.keyboard && !this.keyboard.panel.hidden;
  }

  /** Key elements for tests/hit layout checks, in DOM order. */
  get keyboardKeys(): HTMLButtonElement[] {
    if (!this.keyboard) return [];
    return [...this.keyboard.characterSlots.filter((slot) => !slot.button.hidden).map((slot) => slot.button), ...this.keyboard.controlButtons.values()];
  }

  get keyboardValueText(): string {
    return this.keyboard?.value.textContent ?? '';
  }

  /** Turns review tools on or off from the app's Settings menu. */
  setDevelopmentEnabled(enabled: boolean): void {
    if (enabled && !this.development) this.development = this.buildDevelopmentPanel();
    if (!enabled) this.hideDevelopmentPanel();
  }

  /** Which development panel is open, if any. */
  get developmentPanel(): DevelopmentPanelKind | null {
    return this.activePanel;
  }

  /** Transparency as shown, 0 (opaque) to 100 (clear). */
  get transparency(): number {
    return this.transparencyValue;
  }

  /** Sets the slider as a user would, including its visible value and live panel opacity. */
  setTransparency(value: number): void {
    this.transparencyValue = this.clampTransparency(value);
    this.keyboardTransparencyValue = this.transparencyValue;
    if (this.development) this.paintTransparencyControl(this.development.transparency, this.development.panel, '--development-panel-alpha', this.transparencyValue);
    if (this.keyboard) this.paintTransparencyControl(this.keyboard.transparency, this.keyboard.panel, '--hud-keyboard-alpha', this.transparencyValue);
  }

  /** Applies the main HUD opacity to keyboard/shortcut UI only, never to Original Page or Decisions. */
  setHudOpacity(opacity: number): void {
    const safe = Math.max(25, Math.min(100, Number.isFinite(opacity) ? opacity : 100));
    if (this.keyboard) this.keyboard.panel.style.opacity = String(safe / 100);
  }

  /** Keyboard transparency as shown, independently of the Development panel's, 0 to 100. */
  get keyboardTransparency(): number {
    return this.keyboardTransparencyValue;
  }

  /**
   * Sets the keyboard slider as a user would: value/output/ARIA and live backing alpha.
   * This is per editing session, not persisted config or shared with Development.
   */
  setKeyboardTransparency(value: number): void {
    this.keyboardTransparencyValue = this.clampTransparency(value);
    if (this.keyboard) this.paintTransparencyControl(this.keyboard.transparency, this.keyboard.panel, '--hud-keyboard-alpha', this.keyboardTransparencyValue);
  }

  /** Toggles one of the two development panels; showing the other switches rather than stacks. */
  toggleDevelopmentPanel(kind: DevelopmentPanelKind): DevelopmentPanelKind | null {
    if (!this.development) return null;
    if (this.activePanel === kind) {
      this.hideDevelopmentPanel();
      return null;
    }
    this.showDevelopmentPanel(kind);
    return kind;
  }

  showDevelopmentPanel(kind: DevelopmentPanelKind): void {
    const development = this.development;
    if (!development) return;
    this.activePanel = kind;
    development.panel.hidden = false;
    development.original.hidden = kind !== 'originalPage';
    development.decisions.hidden = kind !== 'decisions';
    development.title.textContent = kind === 'originalPage' ? 'Original page' : 'Rendering decisions';
    development.close.setAttribute('aria-label', kind === 'originalPage' ? 'Close original page panel' : 'Close rendering decisions panel');
  }

  hideDevelopmentPanel(): void {
    if (!this.development) return;
    this.activePanel = null;
    this.development.panel.hidden = true;
  }

  /** Reset when leaving the cabin/rebuilding it, so no page’s source or decisions lingers. */
  resetDevelopmentPanel(): void {
    if (this.development) {
      this.setOriginalPage(null, true);
      this.setDecisions(null, true);
      this.hideDevelopmentPanel();
    }
    // Cabin teardown/fresh edit is the boundary for the keyboard too, even in a build with Development off:
    // hide its surface and leave it at the fresh default, independently of Development's own reset.
    this.hideKeyboard();
    this.setKeyboardTransparency(this.transparencyValue); // covers the no-keyboard defensive case
  }

  /** Shows (or clears) the source panel. Null is an honest "no cabin loaded", not an error look. */
  setOriginalPage(view: OriginalPageView | null, resetOnly = false): void {
    const d = this.development;
    if (!d) return;
    d.originalUrls.replaceChildren();
    d.originalMissing.hidden = true;
    d.originalMissing.textContent = '';
    d.frame.hidden = true;
    d.frame.removeAttribute('srcdoc');
    d.frameWrap.hidden = true;
    if (!view) {
      if (!resetOnly) {
        d.originalMissing.textContent = 'No cabin is loaded. Open a site to see the page HyperSpace laid out.';
        d.originalMissing.hidden = false;
      }
      return;
    }
    line(d.originalUrls, 'development-url', 'Cabin URL: ', view.buildingUrl);
    if (view.modelUrl) line(d.originalUrls, 'development-url', 'Page URL from the model: ', view.modelUrl);
    if (view.finalUrl) line(d.originalUrls, 'development-url', 'Final response URL: ', view.finalUrl);
    else line(d.originalUrls, 'development-url', 'Final response URL: ', 'not reported by this page source.');
    if (view.available && view.srcdoc !== undefined) {
      // The script-free frame needs the app origin so its same-origin proxied images can load.
      d.frame.setAttribute('sandbox', 'allow-same-origin');
      d.frame.setAttribute('srcdoc', view.srcdoc);
      d.frame.setAttribute('title', `Original page, script-free: ${view.title}`);
      d.frame.setAttribute('tabindex', '-1');
      d.frame.hidden = false;
      d.frameWrap.hidden = false;
      this.fitFrame();
      if (view.empty) {
        d.originalMissing.textContent = 'The source document is empty, so there is nothing to paint.';
        d.originalMissing.hidden = false;
      }
    } else {
      d.originalMissing.textContent = view.reason ?? 'This page has no source document to show.';
      d.originalMissing.hidden = false;
    }
  }

  /** Shows (or clears) the rendering decisions. */
  setDecisions(view: DecisionView | null, resetOnly = false): void {
    const d = this.development;
    if (!d) return;
    const content = d.decisionsContent;
    content.replaceChildren();
    if (!view) {
      if (!resetOnly) paragraph(content, 'No cabin is loaded. Open a site to see how it is rendered.', 'development-missing');
      return;
    }
    const page = section(content, 'Page');
    line(page, 'development-url', 'Cabin URL: ', view.buildingUrl);
    if (view.modelUrl) line(page, 'development-url', 'Page URL from the model: ', view.modelUrl);
    line(page, 'development-url', 'Title: ', view.title);
    if (view.problem) line(page, 'development-url', 'Problem: ', `${view.problemStatus !== undefined ? `${view.problemStatus} ` : ''}${view.problem}`);

    const intelligence = section(content, 'Planner diagnostics');
    if (view.intelligence.status === 'absent') {
      paragraph(intelligence, 'This cabin carries no planner diagnostics. The layout facts below are derived from the rooms that are actually built, not reported decisions.', 'development-derived');
    } else if (view.intelligence.status === 'invalid') {
      paragraph(intelligence, `Planner diagnostics could not be read: ${view.intelligence.problem} Layout facts below are derived, not reported.`, 'development-derived');
    } else if (view.intelligence.diagnostics.length === 0) {
      paragraph(intelligence, view.intelligence.omitted ? `Planner diagnostics were present, but ${view.intelligence.omitted} could not be read. No usable decisions were reported.` : 'The planner reported diagnostics; there are none for this page.', 'development-derived');
    } else {
      const list = this.doc.createElement('ul');
      for (const diagnostic of view.intelligence.diagnostics) {
        const item = this.doc.createElement('li');
        item.textContent = `#${diagnostic.id} · [${diagnostic.kind}] ${diagnostic.subject} — ${diagnostic.action}: ${diagnostic.reason}`;
        item.dataset.diagnosticId = diagnostic.id;
        item.title = `Diagnostic ${diagnostic.id}`;
        list.append(item);
      }
      intelligence.append(list);
      if (view.intelligence.omitted) paragraph(intelligence, `${view.intelligence.omitted} diagnostic entr${view.intelligence.omitted === 1 ? 'y was' : 'ies were'} not in the expected form and ${view.intelligence.omitted === 1 ? 'is' : 'are'} not shown.`, 'development-derived');
    }

    const derived = section(content, 'Rooms, derived from the plan');
    paragraph(derived, `Rooms: ${view.rooms.count} · Posters: ${view.rooms.posters} · Doors: ${view.rooms.doors}`, 'development-derived');
    paragraph(derived, view.rooms.podiumForm ? `Podium form: ${view.rooms.podiumForm}` : 'Podium form: none; forms are shown on posters rather than the podium.', 'development-derived');

    const blocks = section(content, 'Blocks, before and after ignore rules');
    paragraph(blocks, `Source page (${view.sourceBlockTotal}): ${countLine(view.sourceBlocks)}`);
    paragraph(blocks, `Planned page (${view.plannedBlockTotal}): ${countLine(view.plannedBlocks)}`);
    paragraph(blocks, `Links: source ${view.sourceLinks} · planned ${view.plannedLinks}`);

    const ignores = section(content, 'Ignore rules');
    if (view.ignore.inForce === 0) paragraph(ignores, 'No ignore rules were in force.');
    else if (view.ignore.matched.length === 0) paragraph(ignores, `${view.ignore.inForce} rule${view.ignore.inForce === 1 ? ' was' : 's were'} in force; none match this page’s links.`);
    else {
      paragraph(ignores, `${view.ignore.matchedLinks} page link${view.ignore.matchedLinks === 1 ? '' : 's'} matched ${view.ignore.matched.length} of ${view.ignore.inForce} rule${view.ignore.inForce === 1 ? '' : 's'}.`);
      const list = this.doc.createElement('ul');
      for (const rule of view.ignore.matched) {
        const item = this.doc.createElement('li');
        item.textContent = `${rule.label} — ${rule.matches} link${rule.matches === 1 ? '' : 's'}`;
        list.append(item);
      }
      ignores.append(list);
    }

    const forms = section(content, 'Form attention and outcomes');
    if (!view.forms.length) paragraph(forms, 'No form control has the room’s attention, and no form has a non-idle status.');
    else for (const form of view.forms) {
      const focus = form.controlLabel ? `; focused: ${form.controlLabel}${form.keyboard ? ' (typing layer)' : ''}` : '';
      const message = form.message ? ` — ${form.message}` : '';
      paragraph(forms, `${form.formLabel}: ${form.status}${focus}${message}`);
    }
  }

  private installStyle(): void {
    if (this.doc.getElementById(STYLE_ID)) return;
    const style = this.doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE;
    (this.doc.head ?? this.doc.documentElement).append(style);
  }

  private clampTransparency(value: number): number {
    return Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100, value))) : DEFAULT_DEVELOPMENT_TRANSPARENCY;
  }

  /** The hidden real field behind HUD editing, if the target is one. Never a control inside the HUD. */
  private editingField(target: EventTarget | null): HTMLElement | null {
    const el = target as HTMLElement | null;
    if (!el || el.nodeType !== 1 || this.root.contains(el)) return null;
    const tag = el.tagName?.toLowerCase();
    return tag === 'input' || tag === 'textarea' ? el : null;
  }

  /** The live field to type into for this keyboard session, or null for headset/painted editing. */
  private keyboardEditingField(): HTMLElement | null {
    if (!this.keyboard || !this.keyboardSessionActive || this.keyboard.panel.hidden) return null;
    const active = this.editingField(this.doc.activeElement);
    if (active?.isConnected) return active;
    return this.editingFocus?.isConnected ? this.editingFocus : null;
  }

  /** Hand focus back to the real field before a HUD key edits, if this is a screen editing session. */
  private focusKeyboardEditingField(): void {
    const active = this.doc.activeElement as HTMLElement | null;
    const activeField = this.editingField(active);
    if (activeField) { this.editingFocus = activeField; return; } // keys must not disturb an already-focused field
    const field = this.keyboardEditingField();
    if (!field || active === field) return;
    this.focusElement(field);
  }

  private focusElement(field: HTMLElement): void {
    try { field.focus({ preventScroll: true }); } catch { field.focus(); } // jsdom/older DOM implementations
  }

  /** Native range keyboard behaviour that must reach the slider rather than be turned into typing. */
  private static readonly RANGE_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);
  private static readonly MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'NumLock', 'ScrollLock']);

  /**
   * Keyboard contract for the transparency range: arrows/Home/End/PageUp/PageDown stay native and never
   * become app input (the overlay root stops their bubbles). Any other editing key means “type in the
   * field again”: focus the live hidden field before the browser performs the key's default action, so
   * letters, Backspace, Delete, selection shortcuts and textarea newlines keep working after the slider
   * has been used. Enter in a single-line field and Escape need the app's own keydown path, so they are
   * delivered there exactly once; the original range event is cancelled.
   */
  private keyboardSliderKeydown(event: KeyboardEvent): void {
    const field = this.keyboardEditingField();
    if (!field || event.isComposing) return;
    const key = event.key;
    if (HudOverlay.RANGE_KEYS.has(key) || HudOverlay.MODIFIER_KEYS.has(key) || key === 'Tab') return;
    const textarea = field.tagName?.toLowerCase() === 'textarea';
    if (key === 'Escape' || (key === 'Enter' && !textarea)) {
      event.preventDefault();
      this.focusElement(field);
      const delivered = new KeyboardEvent('keydown', {
        key, code: event.code, bubbles: true, cancelable: true,
        shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, altKey: event.altKey, metaKey: event.metaKey, repeat: event.repeat,
      });
      field.dispatchEvent(delivered);
      return;
    }
    // The keydown target remains the range, but the default editing action happens on the element that
    // is focused by default-action time. Moving focus here preserves the field's selection and lets the
    // browser do ordinary text input rather than reimplementing it in the overlay.
    this.focusElement(field);
  }

  /**
   * Document-capture focus policy for the keyboard range. Moving focus field → range must not reach the
   * app's blur listener (which commits and hides editing); the controller's value/caret stay live and the
   * hidden field keeps its selection for when focus returns. When focus later leaves the range (to anything
   * other than that same field), deliver one real blur to the preserved field so the app ends editing exactly
   * as if focus had left it normally. Focus returning to the field is not an edit and must not commit twice.
   */
  private keyboardFocusCapture(event: FocusEvent): void {
    const keyboard = this.keyboard;
    if (!keyboard || !this.keyboardSessionActive || keyboard.panel.hidden) return;
    const target = event.target;
    const related = event.relatedTarget;
    const slider = keyboard.transparency.slider;
    const targetField = this.editingField(target);
    if (targetField && related === slider) {
      // Stop at document capture, ahead of the field's own blur listener; focus() still completes normally.
      this.editingFocus = targetField;
      event.stopPropagation();
      return;
    }
    if (target !== slider || !this.editingFocus) return;
    if (related === this.editingFocus) return; // HUD key or manual return; the field never sees a blur
    const field = this.editingFocus;
    this.editingFocus = null;
    // A focus leaving the editing surface must behave like a field blur, even though the field was already
    // blurred physically when the range took focus and that blur was deliberately withheld. Real browsers
    // fire blur then focusout; hideKeyboard ends the session on the first, so the second is inert. jsdom
    // tests may fire either one.
    if (field.isConnected) field.dispatchEvent(new Event('blur'));
  }

  /** Builds the labelled horizontal range shared by Development and the keyboard. */
  private buildTransparencyControl(spec: TransparencyControlSpec): TransparencyControlElements {
    const doc = this.doc;
    const row = doc.createElement('div');
    row.className = spec.rowClass;
    const head = doc.createElement('div');
    head.className = spec.headClass;
    const label = doc.createElement('label');
    label.htmlFor = spec.inputId;
    label.id = spec.labelId;
    label.textContent = 'Transparency';
    const output = doc.createElement('output');
    output.id = spec.outputId;
    output.htmlFor = spec.inputId;
    output.setAttribute('aria-live', 'polite');
    const slider = doc.createElement('input');
    slider.type = 'range';
    slider.id = spec.inputId;
    slider.min = '0';
    slider.max = '100';
    slider.step = '1';
    slider.tabIndex = 0; // native range keyboard behaviour, unlike pointer-only keys
    slider.setAttribute('aria-describedby', `${spec.noteId} ${spec.outputId}`);
    const note = doc.createElement('span');
    note.className = spec.noteClass;
    note.id = spec.noteId;
    note.textContent = '0 opaque · 100 clear';
    slider.addEventListener('input', () => spec.onInput(Number(slider.value)));
    head.append(label, output);
    row.append(head, slider, note);
    const control = { row, label, slider, note, output };
    this.paintTransparencyControl(control, null, null, spec.initial);
    return control;
  }

  /**
   * Live transparency: output, ARIA value text and background alpha follow one clamp/round path.
   * The panel variable is the alpha of the backing itself; text and keys stay on their own dark surfaces.
   */
  private paintTransparencyControl(control: TransparencyControlElements, panel: HTMLElement | null, cssVariable: string | null, value: number): void {
    control.slider.value = String(value);
    control.output.value = `${value}%`;
    control.output.textContent = `${value}%`;
    control.slider.setAttribute('aria-valuetext', `${value}% transparent`);
    if (panel && cssVariable) panel.style.setProperty(cssVariable, String(panelBackgroundAlpha(value)));
  }

  /**
   * Lays the source out at a desktop width, then scales that layout to the panel. The panel scrolls
   * over the scaled document; the iframe itself is inert, so links cannot navigate even if the
   * source contains them. Height cannot be measured across the sandbox, so we reserve a generous
   * page height rather than execute anything to learn it.
   */
  fitFrame(): void {
    const d = this.development;
    if (!d || d.frame.hidden) return;
    const width = d.frameWrap.clientWidth || 720;
    const scale = Math.min(1, width / SOURCE_LAYOUT_WIDTH);
    d.frame.style.width = `${SOURCE_LAYOUT_WIDTH}px`;
    d.frame.style.height = `${SOURCE_LAYOUT_HEIGHT}px`;
    d.frame.style.transform = `scale(${scale})`;
    d.frame.style.transformOrigin = 'top left';
    // A wrapper of the scaled size gives the panel its scrollbars without cropping the transform.
    const inner = d.frameWrap.firstElementChild as HTMLElement | null;
    if (inner && inner.classList.contains('development-frame-inner')) {
      inner.style.width = `${Math.round(SOURCE_LAYOUT_WIDTH * scale)}px`;
      inner.style.height = `${Math.round(SOURCE_LAYOUT_HEIGHT * scale)}px`;
    }
  }

  private buildKeyboard(): KeyboardElements {
    const doc = this.doc;
    const panel = doc.createElement('section');
    panel.id = 'hud-keyboard';
    panel.hidden = true;
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', 'HUD keyboard');
    panel.setAttribute('aria-describedby', 'hud-keyboard-hint');
    const context = doc.createElement('div');
    context.className = 'keyboard-context';
    const left = doc.createElement('div');
    const field = doc.createElement('span');
    field.className = 'keyboard-field';
    field.id = 'hud-keyboard-field';
    const required = doc.createElement('span');
    required.className = 'keyboard-required';
    required.id = 'hud-keyboard-required';
    const form = doc.createElement('span');
    form.className = 'keyboard-form';
    form.id = 'hud-keyboard-form';
    left.append(field, required);
    context.append(left, form);
    const value = doc.createElement('div');
    value.className = 'keyboard-value';
    value.id = 'hud-keyboard-value';
    value.setAttribute('aria-live', 'polite');
    value.setAttribute('aria-label', 'Field value');
    const hint = doc.createElement('p');
    hint.className = 'keyboard-hint';
    hint.id = 'hud-keyboard-hint';
    const transparency = this.buildTransparencyControl({
      inputId: 'hud-keyboard-transparency',
      labelId: 'hud-keyboard-transparency-label',
      noteId: 'hud-keyboard-transparency-note',
      outputId: 'hud-keyboard-transparency-value',
      rowClass: 'keyboard-transparency',
      headClass: 'keyboard-transparency-head',
      noteClass: 'keyboard-transparency-note',
      initial: this.keyboardTransparencyValue,
      onInput: (next) => this.setKeyboardTransparency(next),
    });
    // A range is a real focusable control, not a pointer-only key. It keeps native keyboard behaviour,
    // and (on desktop) its focus must not tell the app that the hidden editing field was left.
    transparency.slider.setAttribute('aria-orientation', 'horizontal');
    transparency.slider.addEventListener('keydown', (event) => this.keyboardSliderKeydown(event as KeyboardEvent));
    // Clicking the visible label must mean the same thing as clicking the range, whether the field or the
    // range currently has focus. A plain label click would first mouse-focus nothing, which looks like focus
    // leaving the editing surface and would end a desktop edit; take over pointer focus explicitly instead.
    for (const type of ['pointerdown', 'mousedown'] as const) transparency.label.addEventListener(type, (event) => { event.preventDefault(); this.focusElement(transparency.slider); });
    panel.append(context, value, hint);
    // Build every character slot the three layers can need, then show the live layer in them.
    const rows = Math.max(...Object.values(FORM_KEYBOARD_ROWS).map((layer) => layer.length));
    const cols = Math.max(...Object.values(FORM_KEYBOARD_ROWS).flatMap((layer) => layer.map((row) => row.length)));
    const characterSlots: KeyboardElements['characterSlots'] = [];
    for (let r = 0; r < rows; r += 1) {
      const row = doc.createElement('div');
      row.className = 'keyboard-row';
      row.dataset.row = String(r);
      for (let c = 0; c < cols; c += 1) {
        const button = this.keyButton(`keyboard-character keyboard-cell-${r}-${c}`);
        button.dataset.slot = `${r}-${c}`;
        row.append(button);
        characterSlots.push({ row: r, col: c, button });
      }
      panel.append(row);
    }
    const controls = doc.createElement('div');
    controls.className = 'keyboard-controls';
    const controlButtons = new Map<string, HTMLButtonElement>();
    for (const [id, className] of [['Shift', 'keyboard-shift'], ['Symbols', 'keyboard-symbols'], ['Space', 'keyboard-space'], ['Left', 'keyboard-left'], ['Right', 'keyboard-right'], ['Backspace', 'keyboard-backspace'], ['Clear', 'keyboard-clear'], ['Enter', 'keyboard-enter'], ['Done', 'keyboard-done']] as const) {
      const button = this.keyButton(className);
      button.dataset.control = id;
      controls.append(button);
      controlButtons.set(id, button);
    }
    panel.append(controls);
    this.root.append(panel);
    this.paintTransparencyControl(transparency, panel, '--hud-keyboard-alpha', this.keyboardTransparencyValue);
    return { panel, field, form, required, value, hint, characterSlots, controlButtons, transparency };
  }

  private keyButton(className: string): HTMLButtonElement {
    const button = this.doc.createElement('button');
    button.type = 'button';
    button.className = className;
    button.tabIndex = -1; // typing belongs to the hidden field, not to whichever key was last touched
    // Keep the real field focused and selected, so HUD and system keyboard work together. If the
    // transparency range currently has focus, hand it back before the key acts; otherwise the range
    // would keep physical typing after a pointer keypress.
    for (const type of ['pointerdown', 'mousedown'] as const) button.addEventListener(type, (event) => { event.preventDefault(); this.focusKeyboardEditingField(); });
    button.addEventListener('click', () => {
      this.focusKeyboardEditingField();
      const action = button.dataset.action;
      if (action) this.options.onKeyboardKey(action);
    });
    return button;
  }

  private buildDevelopmentPanel(): DevelopmentElements {
    const doc = this.doc;
    const panel = doc.createElement('section');
    panel.id = 'development-panel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-labelledby', 'development-title');
    const head = doc.createElement('div');
    head.className = 'development-head';
    const title = doc.createElement('h2');
    title.id = 'development-title';
    const close = doc.createElement('button');
    close.type = 'button';
    close.className = 'development-close';
    close.id = 'development-close';
    close.textContent = 'Close';
    close.addEventListener('click', () => this.hideDevelopmentPanel());
    head.append(title, close);
    const transparency = this.buildTransparencyControl({
      inputId: 'development-transparency',
      labelId: 'development-transparency-label',
      noteId: 'development-transparency-note',
      outputId: 'development-transparency-value',
      rowClass: 'development-transparency',
      headClass: 'development-transparency-head',
      noteClass: 'development-transparency-note',
      initial: this.transparencyValue,
      onInput: (next) => this.setTransparency(next),
    });
    const { slider, output } = transparency;
    const original = doc.createElement('div');
    original.id = 'development-original';
    original.hidden = true;
    const originalUrls = doc.createElement('div');
    originalUrls.className = 'development-urls';
    const originalNote = doc.createElement('p');
    originalNote.className = 'development-note';
    originalNote.textContent = 'The script-free layout document HyperSpace actually fetched and laid out, not a pixel-perfect browser render: site scripts did not run, and a server may have answered this browser differently. Shown read-only and scaled to this panel; scroll the panel if it is long.';
    const frameWrap = doc.createElement('div');
    frameWrap.className = 'development-frame';
    frameWrap.hidden = true;
    const inner = doc.createElement('div');
    inner.className = 'development-frame-inner';
    const frame = doc.createElement('iframe');
    frame.id = 'development-original-frame';
    frame.setAttribute('sandbox', 'allow-same-origin');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('title', 'Original page, script-free');
    frame.tabIndex = -1;
    inner.append(frame);
    frameWrap.append(inner);
    const originalMissing = doc.createElement('p');
    originalMissing.className = 'development-missing';
    originalMissing.id = 'development-original-missing';
    originalMissing.hidden = true;
    original.append(originalUrls, originalNote, frameWrap, originalMissing);
    const decisions = doc.createElement('div');
    decisions.id = 'development-decisions';
    decisions.hidden = true;
    const decisionsContent = doc.createElement('div');
    decisionsContent.id = 'development-decisions-content';
    decisions.append(decisionsContent);
    panel.append(head, original, decisions);
    this.root.append(panel);
    this.paintTransparencyControl(transparency, panel, '--development-panel-alpha', this.transparencyValue);
    return { panel, title, close, slider, output, transparency, original, frame, frameWrap, originalUrls, originalMissing, decisions, decisionsContent };
  }

  /** Shows the source panel again after a resize, keeping the scale true to the current panel width. */
  refreshFrameFit(): void { this.fitFrame(); }

  private updateKeyboard(model: HudKeyboardModel): void {
    const keyboard = this.keyboard;
    if (!keyboard) return;
    keyboard.field.textContent = model.fieldLabel;
    keyboard.form.textContent = model.formLabel;
    keyboard.required.textContent = model.required ? 'Required' : '';
    keyboard.required.hidden = !model.required;
    keyboard.hint.textContent = model.hint;
    // Value as text nodes around a separate caret, never as HTML.
    const before = model.value.slice(0, model.caret);
    const after = model.value.slice(model.caret);
    const caret = this.doc.createElement('span');
    caret.className = 'keyboard-caret';
    caret.id = 'hud-keyboard-caret';
    caret.setAttribute('aria-hidden', 'true');
    keyboard.value.replaceChildren(this.doc.createTextNode(before), caret, this.doc.createTextNode(after));
    // Keep the caret in view in long textarea values, without scrolling the page or panel.
    try { caret.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* jsdom has no layout. */ }
    // Character slots
    for (const slot of keyboard.characterSlots) {
      const keyModel = model.characters[slot.row]?.[slot.col];
      const button = slot.button;
      if (!keyModel) { button.hidden = true; button.disabled = true; button.removeAttribute('data-action'); continue; }
      button.hidden = false; button.disabled = false;
      button.dataset.action = keyModel.action;
      button.textContent = keyModel.label;
      button.setAttribute('aria-label', keyModel.ariaLabel);
      button.setAttribute('aria-pressed', 'false');
      button.classList.toggle('keyboard-character-active', keyModel.active);
    }
    // Control keys
    for (const [id, button] of keyboard.controlButtons) {
      const keyModel = model.controls.find((control) => control.action === id)!;
      button.dataset.action = keyModel.action;
      button.textContent = keyModel.label;
      button.setAttribute('aria-label', keyModel.ariaLabel);
      if (keyModel.kind === 'layer') button.setAttribute('aria-pressed', String(keyModel.active));
      else button.removeAttribute('aria-pressed');
    }
  }
}
