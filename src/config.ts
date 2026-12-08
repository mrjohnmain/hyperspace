/**
 * The app's main settings, read from /config.json when it starts. Anything missing or unusable in
 * that file falls back to the defaults here, so a partial file is fine and a broken one can't stop
 * the app. The defaults and public/config.json are kept the same by a test.
 */
import type { HudButtonId } from './app/hud';
import { parseBookmarks, type Bookmark } from './app/bookmarks';

export interface AppConfig {
  app: {
    /** Shown in the corner, the window title and the search results cabin. */
    name: string;
    logo: string;
    /** Greets people on their first visit, until they choose not to see it again. */
    splash: boolean;
  };
  movement: {
    /** Metres a second. */
    walkSpeed: number;
    runSpeed: number;
    /** Radians a second, turning and looking up and down. */
    lookSpeed: number;
    /** The speed slider's setting until someone moves it, as a multiple of normal: 0.25 to 4. */
    defaultSpeed: number;
  };
  hud: {
    compass: boolean;
    breadcrumbs: boolean;
    speedSlider: boolean;
    /** The app's name and logo in the corner. */
    brand: boolean;
    /** The line of keyboard help along the bottom. */
    help: boolean;
    /** Which buttons the HUD has. Their keys work either way. */
    buttons: Record<HudButtonId, boolean>;
  };
  bookmarks: {
    /** What a new account starts with. They're then the person's own, to change or remove. */
    newAccount: Bookmark[];
  };
  rooms: {
    /** Pot plants, ornaments and the like, at most this many to a room, around its edges. 0 for none. */
    decorations: number;
  };
  world: {
    /** How many trees stand around the village. */
    trees: number;
    /** Change it for a different arrangement of trees. */
    treeSeed: number;
    /** How long the stars take to turn once round the sky. The moon goes a little faster. 0 keeps the sky still. */
    skyTurnMinutes: number;
  };
}

export const DEFAULT_CONFIG: AppConfig = {
  app: { name: 'Log Inn', logo: '/logo.svg', splash: true },
  movement: { walkSpeed: 6.4, runSpeed: 13, lookSpeed: 1.7, defaultSpeed: 1 },
  hud: {
    compass: true,
    breadcrumbs: true,
    speedSlider: true,
    brand: true,
    help: true,
    buttons: {
      back: true,
      open: true,
      home: true,
      turnLeft: true,
      forward: true,
      turnRight: true,
      strafeLeft: true,
      backward: true,
      strafeRight: true,
      lookUp: true,
      origin: true,
      lookDown: true,
      bookmarks: true,
    },
  },
  bookmarks: {
    newAccount: [
      { url: 'https://www.nasa.gov/', title: 'NASA' },
      { url: 'https://www.bbc.co.uk/news', title: 'BBC News' },
      { url: 'https://www.bbc.co.uk/weather', title: 'BBC Weather' },
      { url: 'https://xkcd.com/', title: 'xkcd' },
    ],
  },
  rooms: { decorations: 6 },
  world: { trees: 40, treeSeed: 7, skyTurnMinutes: 30 },
};

const MAX_TREES = 400;
const MAX_DECORATIONS = 12;

/** Limits that go beyond a value's type. Out of range is clamped rather than refused. */
const LIMITS: Record<string, (value: number) => number> = {
  'movement.walkSpeed': (v) => Math.max(0.1, v),
  'movement.runSpeed': (v) => Math.max(0.1, v),
  'movement.lookSpeed': (v) => Math.max(0.1, v),
  'movement.defaultSpeed': (v) => Math.min(4, Math.max(0.25, v)),
  'world.trees': (v) => Math.min(MAX_TREES, Math.max(0, Math.round(v))),
  'rooms.decorations': (v) => Math.min(MAX_DECORATIONS, Math.max(0, Math.round(v))),
  'world.treeSeed': (v) => Math.round(v),
  'world.skyTurnMinutes': (v) => Math.max(0, v),
};

/** Reads settings over the defaults, keeping each default the given value can't replace. */
export function parseConfig(data: unknown): { config: AppConfig; problems: string[] } {
  const problems: string[] = [];
  const merge = (defaults: Record<string, unknown>, given: unknown, path: string): Record<string, unknown> => {
    if (given === undefined) return structuredClone(defaults);
    if (typeof given !== 'object' || given === null || Array.isArray(given)) {
      problems.push(`${path || 'The settings'} should be an object`);
      return structuredClone(defaults);
    }
    const source = given as Record<string, unknown>;
    for (const key of Object.keys(source)) if (!(key in defaults)) problems.push(`Unknown setting ${path ? `${path}.` : ''}${key}`);
    const out: Record<string, unknown> = {};
    for (const [key, fallback] of Object.entries(defaults)) {
      const at = path ? `${path}.${key}` : key;
      const value = source[key];
      if (Array.isArray(fallback)) {
        // Lists are of bookmarks, checked as the bookmarks file is: unusable entries are left out.
        if (value === undefined) out[key] = structuredClone(fallback);
        else if (!Array.isArray(value)) {
          problems.push(`${at} should be a list`);
          out[key] = structuredClone(fallback);
        } else {
          const { bookmarks, rejected } = parseBookmarks(value);
          if (rejected) problems.push(`${rejected} of the entries in ${at} aren't usable web addresses, or repeat one`);
          out[key] = bookmarks;
        }
      } else if (typeof fallback === 'object' && fallback !== null) {
        out[key] = merge(fallback as Record<string, unknown>, value, at);
      } else if (value === undefined) {
        out[key] = fallback;
      } else if (typeof value !== typeof fallback || (typeof value === 'number' && !Number.isFinite(value)) || (typeof value === 'string' && !value.trim())) {
        problems.push(`${at} should be a ${typeof fallback}`);
        out[key] = fallback;
      } else {
        out[key] = typeof value === 'number' && LIMITS[at] ? LIMITS[at](value) : value;
      }
    }
    return out;
  };
  return { config: merge(DEFAULT_CONFIG as unknown as Record<string, unknown>, data, '') as unknown as AppConfig, problems };
}

let current: AppConfig = DEFAULT_CONFIG;

/** The settings in force: the defaults until loadConfig has run. */
export function config(): AppConfig {
  return current;
}

export function setConfig(next: AppConfig): void {
  current = next;
}

/** Loads /config.json over the defaults. Without it, or if it's unreadable, the defaults are used. */
export async function loadConfig(path = '/config.json', fetchFn: typeof fetch = fetch.bind(globalThis)): Promise<AppConfig> {
  let data: unknown;
  try {
    const response = await fetchFn(path);
    if (!response.ok) throw new Error(`status ${response.status}`);
    data = await response.json();
  } catch (err) {
    console.warn(`Using the default settings: could not read ${path} (${err instanceof Error ? err.message : String(err)})`);
    setConfig(DEFAULT_CONFIG);
    return DEFAULT_CONFIG;
  }
  const { config: loaded, problems } = parseConfig(data);
  for (const problem of problems) console.warn(`${path}: ${problem}; using the default`);
  setConfig(loaded);
  return loaded;
}
