/** Where you were, kept so that a reload puts you back there. */
import type { KeyValueStore } from './bookmarkStore';
import type { Entry } from './navigator';
import { sanitizeFormStamp } from './historyTrail';

const STORAGE_KEY = 'vr-browser.session';
const MAX_HISTORY = 50;
const MAX_TEXT = 200;

export interface Session {
  /** Browsing history, ending with where you are now. */
  history: Entry[];
  pose: { x: number; z: number; yaw: number };
  pitch: number;
  /** What's typed in the podium's search box. */
  searchText: string;
  /** The search standing in the results cabin. */
  searchCabin?: { query: string; detail?: string };
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function validPose(value: unknown): Session['pose'] | null {
  const pose = value as Session['pose'] | null;
  return pose && isNumber(pose.x) && isNumber(pose.z) && isNumber(pose.yaw) ? { x: pose.x, z: pose.z, yaw: pose.yaw } : null;
}

function isWebUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function validEntry(value: unknown): Entry | null {
  const entry = value as { location?: { kind?: unknown; url?: unknown; room?: unknown }; pose?: unknown } | null;
  const location = entry?.location;
  const pose = validPose(entry?.pose);
  const title = (entry as { title?: unknown } | null)?.title;
  const form = location?.kind === 'site' ? sanitizeFormStamp((entry as { form?: unknown } | null)?.form) : undefined;
  const extra = {
    ...(pose ? { pose } : {}),
    ...(typeof title === 'string' && title ? { title: title.slice(0, MAX_TEXT) } : {}),
    // A malformed or oversized stamp costs only the stamp. The page, title and pose are still worth restoring.
    ...(form ? { form } : {}),
  };
  if (location?.kind === 'world') return { location: { kind: 'world' }, ...extra };
  if (location?.kind === 'site' && isWebUrl(location.url)) {
    const room = isNumber(location.room) && location.room >= 0 ? Math.floor(location.room) : 0;
    return { location: { kind: 'site', url: location.url, room }, ...extra };
  }
  return null;
}

/** Checks everything, as storage can hold anything. Null if it isn't a usable session. */
export function parseSession(raw: string | null | undefined): Session | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<Session>;
    const pose = validPose(data.pose);
    if (!pose || !Array.isArray(data.history) || !data.history.length) return null;
    // A long-lived trail keeps the landscape and the most recent pages, rather than dropping the landscape and refusing the whole session.
    const entries = data.history.length > MAX_HISTORY
      ? [data.history[0], ...data.history.slice(-(MAX_HISTORY - 1))]
      : data.history;
    const history = entries.map(validEntry);
    if (history.some((entry) => !entry) || (history[0] as Entry).location.kind !== 'world') return null;
    const query = data.searchCabin?.query;
    const detail = data.searchCabin?.detail;
    return {
      history: history as Entry[],
      pose,
      pitch: isNumber(data.pitch) ? data.pitch : 0,
      searchText: typeof data.searchText === 'string' ? data.searchText.slice(0, MAX_TEXT) : '',
      ...(typeof query === 'string' && query ? { searchCabin: { query, ...(typeof detail === 'string' ? { detail } : {}) } } : {}),
    };
  } catch {
    return null;
  }
}

export function loadSession(storage: KeyValueStore | null): Session | null {
  try {
    return parseSession(storage?.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Saves only what has changed, as this is called often. */
export class SessionWriter {
  private last = '';

  constructor(private readonly storage: KeyValueStore | null) {}

  save(session: Session): void {
    const text = JSON.stringify(session);
    if (text === this.last) return;
    this.last = text;
    try {
      this.storage?.setItem(STORAGE_KEY, text);
    } catch {
      // It just won't come back after a reload.
    }
  }
}
