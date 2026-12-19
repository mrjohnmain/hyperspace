/**
 * Where someone was and how they like things, kept with their account when they're signed in, so
 * that another browser or another computer picks up where they left off: the session (where they
 * stood, which way they looked, their history and the search cabin), the links they ignore, their
 * walking speed, whether to show the welcome, and the desktop avatar choice. The landscape and the layout are account settings,
 * saved through SocialState; here they're only remembered for this visit.
 *
 * AccountStorage stands in for the browser's storage. It's loaded once as the app starts, answers
 * from memory, and saves changes a few seconds later, several together, so that walking about
 * isn't a request a frame. Whatever's waiting goes as the page is hidden or closed. Everything that
 * isn't personal, such as the cache of page titles, stays in the browser's own storage.
 */
import { isAvatarStateValue } from '../scene/avatars/catalog';
import { isEnvironmentName } from '../scene/environments/catalog';
import { ENVIRONMENT_KEY } from '../scene/environments/choice';
import type { KeyValueStore } from './bookmarkStore';
import { isVillageLayout, LAYOUT_KEY } from './layoutChoice';
import { isTreeDensity, LOCAL_TREES_KEY } from './social';

/** The browser storage keys kept with the account, by the server's name for each. */
export const ACCOUNT_STATE_KEYS = {
  'vr-browser.session': 'session',
  'vr-browser.ignore': 'ignore',
  'vr-browser.speed': 'speed',
  'vr-browser.splash': 'splash',
  'vr-browser.help': 'help',
  'vr-browser.avatar': 'avatar',
} as const;
export type StateName = (typeof ACCOUNT_STATE_KEYS)[keyof typeof ACCOUNT_STATE_KEYS];

/** Kept with the account's settings rather than here: remembered for this visit only. */
export const ACCOUNT_SETTING_KEYS = ['vr-browser.environment', 'vr-browser.layout', 'vr-browser.trees'] as const;

const STATE_PATH = '/api/state';
/** Changes wait this long, so that a walk is one save every few seconds rather than many. */
export const STATE_SAVE_DELAY_MS = 4000;
const RETRY_MS = [5000, 15000, 30000, 60000];

const nameOf = (key: string): StateName | null => (Object.hasOwn(ACCOUNT_STATE_KEYS, key) ? ACCOUNT_STATE_KEYS[key as keyof typeof ACCOUNT_STATE_KEYS] : null);
const isSettingKey = (key: string) => (ACCOUNT_SETTING_KEYS as readonly string[]).includes(key);

/** Storage holds text; the account holds JSON, so a session is kept as itself rather than as a string. */
function toValue(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const toText = (value: unknown): string => (typeof value === 'string' ? value : JSON.stringify(value));

export interface AccountStorageOptions {
  /** Where everything that isn't personal is kept: the browser's own storage. */
  fallback: KeyValueStore | null;
  fetchFn?: typeof fetch;
  /** Told when saving goes wrong, with a message fit to show. */
  onProblem?: (message: string) => void;
  delayMs?: number;
}

/** What GET /api/state answered. */
export async function fetchAccountState(fetchFn: typeof fetch = fetch.bind(globalThis)): Promise<Record<string, unknown>> {
  const response = await fetchFn(STATE_PATH, { credentials: 'same-origin' });
  if (!response.ok) throw new Error(`Could not load where you left off: ${response.status}`);
  const body = (await response.json()) as { state?: unknown };
  const state = body.state;
  if (!state || typeof state !== 'object' || Array.isArray(state)) throw new Error('Could not read where you left off');
  return state as Record<string, unknown>;
}

export class AccountStorage implements KeyValueStore {
  private readonly values = new Map<StateName, unknown>();
  /** The landscape and layout, for this visit. */
  private readonly settings = new Map<string, string>();
  private readonly dirty = new Set<StateName>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private saving = false;
  private failures = 0;
  /** Signed out, or refused for good: nothing more is sent. */
  private stopped = false;
  private readonly fetchFn: typeof fetch;
  private readonly delayMs: number;

  constructor(
    state: Record<string, unknown>,
    private readonly options: AccountStorageOptions,
  ) {
    this.fetchFn = options.fetchFn ?? fetch.bind(globalThis);
    this.delayMs = options.delayMs ?? STATE_SAVE_DELAY_MS;
    for (const name of Object.values(ACCOUNT_STATE_KEYS)) {
      if (state[name] === undefined || state[name] === null) continue;
      // Avatar choices are validated at the account boundary too. An invalid/oversized row from an old client, a manual PUT or a bug
      // must not become the person's starting view; it is simply treated as absent (first person). Other state keeps its existing contract.
      if (name === 'avatar' && !isAvatarStateValue(state[name])) continue;
      this.values.set(name, state[name]);
    }
  }

  /** Loads the account's state. Throws if it can't be had. */
  static async load(options: AccountStorageOptions): Promise<AccountStorage> {
    return new AccountStorage(await fetchAccountState(options.fetchFn ?? fetch.bind(globalThis)), options);
  }

  /** The account has nothing kept yet, as on a first sign-in. */
  get isEmpty(): boolean {
    return this.values.size === 0;
  }

  /**
   * Brings up what this browser had kept for itself, for an account that has nothing yet, so that
   * signing in for the first time loses nothing. The browser's copies are left, for signed out.
   * Returns the keys brought up.
   */
  adoptLocal(): string[] {
    if (!this.isEmpty) return [];
    const adopted: string[] = [];
    for (const [key, name] of Object.entries(ACCOUNT_STATE_KEYS)) {
      let text: string | null | undefined;
      try {
        text = this.options.fallback?.getItem(key);
      } catch {
        text = null;
      }
      if (text === null || text === undefined) continue;
      // Do not upload a corrupt browser choice to a first sign-in account. Only the five catalog ids can be adopted.
      if (name === 'avatar' && !isAvatarStateValue(text)) continue;
      this.values.set(name, toValue(text));
      this.dirty.add(name);
      adopted.push(key);
    }
    if (adopted.length) this.schedule(this.delayMs);
    return adopted;
  }

  /** Remembers the landscape or layout for this visit, as the account's settings say. */
  remember(key: (typeof ACCOUNT_SETTING_KEYS)[number], value: string | null | undefined): void {
    if (value) this.settings.set(key, value);
  }

  /** What this browser's own storage holds, or null. */
  local(key: string): string | null {
    try {
      return this.options.fallback?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  getItem(key: string): string | null {
    const name = nameOf(key);
    if (name) return this.values.has(name) ? toText(this.values.get(name)) : null;
    if (isSettingKey(key)) return this.settings.get(key) ?? null;
    return this.options.fallback?.getItem(key) ?? null;
  }

  setItem(key: string, text: string): void {
    const name = nameOf(key);
    if (name) {
      const value = toValue(text);
      if (this.values.has(name) && JSON.stringify(this.values.get(name)) === JSON.stringify(value)) return;
      this.values.set(name, value);
      this.changed(name);
    } else if (isSettingKey(key)) this.settings.set(key, text);
    else this.options.fallback?.setItem(key, text);
  }

  removeItem(key: string): void {
    const name = nameOf(key);
    if (name) {
      if (!this.values.has(name)) return;
      this.values.delete(name);
      this.changed(name);
    } else if (isSettingKey(key)) this.settings.delete(key);
    else this.options.fallback?.removeItem(key);
  }

  private changed(name: StateName): void {
    this.dirty.add(name);
    // Not put back each time: a steady stream of changes is still saved every few seconds.
    if (!this.timer && !this.saving) this.schedule(this.delayMs);
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.send(), ms);
  }

  /** The waiting changes, taken: each name's current value, or null where it's been forgotten. */
  private take(): Record<string, unknown> | null {
    if (!this.dirty.size) return null;
    const body: Record<string, unknown> = {};
    for (const name of this.dirty) body[name] = this.values.has(name) ? this.values.get(name) : null;
    this.dirty.clear();
    return body;
  }

  private request(body: Record<string, unknown>, keepalive = false): Promise<Response> {
    return this.fetchFn(STATE_PATH, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive,
    });
  }

  private async send(): Promise<void> {
    this.timer = null;
    if (this.saving || this.stopped) return;
    const body = this.take();
    if (!body) return;
    this.saving = true;
    try {
      const response = await this.request(body);
      if (response.status === 401) {
        this.stopped = true;
        this.options.onProblem?.('You have been signed out, so where you are can’t be saved. Reload to sign in again.');
        return;
      }
      if (response.status === 400 || response.status === 413) {
        // Sending it again won't help; later changes may still be fine.
        this.options.onProblem?.('Where you are couldn’t be saved to your account.');
      } else if (!response.ok) throw new Error(String(response.status));
      else this.failures = 0;
    } catch {
      // Whatever has changed since goes with it next time.
      for (const name of Object.keys(body) as StateName[]) this.dirty.add(name);
      if (this.failures === 1) this.options.onProblem?.('Where you are couldn’t be saved to your account; trying again.');
      this.schedule(RETRY_MS[Math.min(this.failures, RETRY_MS.length - 1)]);
      this.failures++;
      return;
    } finally {
      this.saving = false;
    }
    if (this.dirty.size) this.schedule(this.delayMs);
  }

  /** Sends whatever is waiting now, in a request that outlives the page, for when it's going away. */
  flush(): void {
    if (this.stopped) return;
    const body = this.take();
    if (!body) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    void this.request(body, true).catch(() => {});
  }

  /** Changes not yet saved, or being saved. */
  get hasPending(): boolean {
    return this.dirty.size > 0 || this.saving;
  }

  /** Flushes as the page is hidden or closed: the last moment that's sure to come. */
  flushOnLeave(target: Pick<Window, 'addEventListener'> & { document: Pick<Document, 'visibilityState' | 'addEventListener'> }): void {
    target.addEventListener('pagehide', () => this.flush());
    target.document.addEventListener('visibilitychange', () => {
      if (target.document.visibilityState === 'hidden') this.flush();
    });
  }
}

/**
 * Readies the account's storage as the app starts: the account's landscape and layout are where
 * you start. On a first sign-in, when the account has nothing kept yet, what this browser had is
 * brought up instead, so nothing is lost: where you were, your speed, ignored links, the welcome,
 * and the layout, which is returned when it should be saved to the account's settings.
 */
export function settleAccountStorage(
  kept: AccountStorage,
  settings: { environment: string | null; layout?: string; treeDensity?: number },
): { adopted: string[]; layout: string | null; treeDensity: number | null } {
  if (settings.environment && isEnvironmentName(settings.environment)) kept.remember(ENVIRONMENT_KEY, settings.environment);
  const first = kept.isEmpty;
  const adopted = kept.adoptLocal();
  let layout: string | null = null;
  let treeDensity: number | null = null;
  const localLayout = kept.local(LAYOUT_KEY);
  if (first && isVillageLayout(localLayout)) {
    kept.remember(LAYOUT_KEY, localLayout);
    adopted.push(LAYOUT_KEY);
    if (localLayout !== settings.layout) layout = localLayout;
  } else if (isVillageLayout(settings.layout)) kept.remember(LAYOUT_KEY, settings.layout);
  const rawTrees = kept.local(LOCAL_TREES_KEY);
  const localTrees = rawTrees ? Number(rawTrees) : NaN;
  if (first && isTreeDensity(localTrees)) {
    kept.remember(LOCAL_TREES_KEY, String(localTrees));
    adopted.push(LOCAL_TREES_KEY);
    if (localTrees !== settings.treeDensity) treeDensity = localTrees;
  } else if (isTreeDensity(settings.treeDensity)) kept.remember(LOCAL_TREES_KEY, String(settings.treeDensity));
  return { adopted, layout, treeDensity };
}

/**
 * Forgets this browser's copies of your own things, as when the account has been deleted:
 * where you were, speed, ignored links, the welcome, landscape, layout and trees. Caches stay.
 */
export function forgetPersonalData(storage: KeyValueStore | null): void {
  for (const key of [...Object.keys(ACCOUNT_STATE_KEYS), ...ACCOUNT_SETTING_KEYS]) {
    try {
      storage?.removeItem(key);
    } catch {
      // Nothing more can be done.
    }
  }
}
