/**
 * Browser-style history over the landscape and the pages visited from it, with intelligent breadcrumbs.
 *
 * The trail starts at the Valley. Ordinary entries are kept in visit order, but a successful arrival is interpreted
 * against the whole trail, not only the current page:
 *
 * - arriving at a page already on the trail resets the trail to that page, making it current afresh and dropping
 *   the later crumbs;
 * - otherwise, when the current tip is the result of a form use and this is another use of that same logical form,
 *   the tip is replaced rather than lengthening the trail;
 * - otherwise the page is pushed.
 *
 * The decision procedure, the page-identity rules and the form stamps live in historyTrail.ts. This class owns only the
 * live trail and its Back/Home behaviour. It never fetches and never judges whether a form submission succeeded; callers commit
 * only successful arrivals, so a validation failure, declined confirmation, network error or Ajax stay leaves the trail untouched.
 */
import {
  cloneTrail,
  cloneTrailEntry,
  planTrailCommit,
  type TrailCommitInput,
  type TrailCommitResult,
  type TrailEntry,
  type TrailFormStamp,
  type TrailLocation,
  type TrailPose,
} from './historyTrail';

export type Pose = TrailPose;
export type Location = TrailLocation;
/** A history entry. `form` describes the form use that made this page current, when any. */
export type Entry = TrailEntry;
export type { TrailCommitInput, TrailCommitResult, TrailFormStamp } from './historyTrail';

/** Options for replacing the current page, as an Ajax reply shown instead of it. */
export interface ReplaceCurrentOptions {
  /** Keep the room and the pose. Use this for an Ajax refresh of the page already shown, not for a changed page. */
  preservePlace?: boolean;
  /** Replace as a fresh arrival: room zero and no pose, instead of carrying the old entry's pose. Ignored when preservePlace is true. */
  freshArrival?: boolean;
}

/** The live trail, starting at the landscape. */
export class Navigator {
  private stack: Entry[] = [{ location: { kind: 'world' } }];
  /**
   * Incremented whenever the live trail or one of its entries changes. App captures it with a form at
   * submission time and refuses to use that form's stamp if anything else has touched the trail while the
   * request was in flight. It is not persisted and is not part of breadcrumb semantics.
   */
  private revisionValue = 0;

  /** The trail/entry mutation revision, for App-level stale-asynchronous-form guards. */
  get revision(): number {
    return this.revisionValue;
  }

  /** The history, for saving. A copy, including poses and form stamps. */
  get history(): Entry[] {
    return cloneTrail(this.stack);
  }

  /**
   * Puts back saved history. It has to start from the landscape, as all history does. Stamps are validated and
   * copied; an oversized or malformed stamp costs that stamp, not its page. Titles, rooms, poses and duplicate pages
   * are kept as saved, including trails written before form stamps existed. Intelligent arrivals then apply to the tip exactly
   * as they would in a fresh session, and the next successful navigation may reset or replace accordingly.
   */
  restoreHistory(history: Entry[]): void {
    if (!Array.isArray(history) || history[0]?.location?.kind !== 'world') return;
    // A stamp is the only untrusted, optional part. cloneTrailEntry sanitizes it while preserving the entry's other contents.
    this.stack = cloneTrail(history);
    this.revisionValue++;
  }

  /** Where you are. A copy, so mutating it cannot rewrite history. */
  get current(): Location {
    return cloneTrailEntry(this.stack[this.stack.length - 1]).location;
  }

  /** Depth of the trail: pages after the landscape. */
  get depth(): number {
    return this.stack.length - 1;
  }

  /** The location Back would lead to. A copy. */
  get previous(): Location | null {
    return this.stack.length > 1 ? cloneTrailEntry(this.stack[this.stack.length - 2]).location : null;
  }

  /**
   * Commits a successful arrival of a page: a link, direct entry or form result. This is the single history operation App
   * should use for every successful navigation entry.
   *
   * `input.requestedUrl` is the page asked for; `input.enteredUrl`, when available, is the page actually entered after
   * redirects or a form response and wins. The stored crumb is the canonical entered page, with its fragment removed.
   * `leavingFrom` is where the player stands as they leave the current page; it is kept on that page only when this arrival is pushed,
   * not when an earlier page is reset or the current tip replaced.
   * `title` is the entered page's title when it has one; otherwise a fresh/replaced entry has no title.
   * `form` is the stamp from `formStamp(currentPageUrl, formBlock)` when a form use caused this navigation. Omit it for links and direct entries.
   *
   * Returns what happened, or null when there is no landscape-rooted trail or no usable URL. Null leaves history unchanged.
   * The result is a copy.
   */
  commitNavigation(input: TrailCommitInput): TrailCommitResult | null {
    return this.apply(input, 'entry');
  }

  /**
   * Records leaving the current place for a new page. Backward-compatible with the original Navigator; it now performs the
   * intelligent arrival commit rather than always pushing. `url` is what was asked for, and `enteredUrl`, when supplied, is the
   * final page entered after redirects or a form response. `form` is the stamp for a form-caused arrival.
   *
   * Returns the commit, or null without touching history when the trail cannot be committed. Existing callers may ignore it.
   */
  open(url: string, leavingFrom: Pose, title?: string, form?: TrailFormStamp | null, enteredUrl?: string): TrailCommitResult | null {
    return this.commitNavigation({ requestedUrl: url, ...(enteredUrl !== undefined ? { enteredUrl } : {}), leavingFrom, title, form });
  }

  /**
   * Replaces the current page without adding a history entry, for an Ajax reply shown as the page. Returns the commit, or null for
   * the landscape or an unusable URL. `url` is normally the final entered/displayed page; omit it to keep the current page.
   *
   * Optional `form` controls the arrival's form context:
   * - omit it to keep the current entry's stamp when the displayed page is the same canonical page, and to clear it when it changes;
   * - pass a stamp to make this arrival a form result;
   * - pass null to clear it.
   * A repeated use of the form that produced the current tip entry replaces it exactly as `open` would, keeping the trail's depth.
   *
   * `options.preservePlace` keeps that entry's room and pose, for an Ajax refresh of the page already shown. It cannot do so when
   * the displayed page is already an earlier entry: then this is a reset to that earlier page, which starts room zero with no pose.
   * Without it, the entry's room becomes zero and its pose is left as it was, matching the original replaceCurrent behaviour;
   * pass freshArrival to start the replacement with no pose instead.
   * Depth and Back target otherwise stay the same, and a title replaces the old one (absent title removes it).
   */
  replaceCurrent(url?: string, title?: string, form?: TrailFormStamp | null, options: ReplaceCurrentOptions = {}): TrailCommitResult | null {
    const tip = this.stack[this.stack.length - 1];
    if (!tip || tip.location.kind !== 'site') return null;
    const displayed = url !== undefined ? url : tip.location.url;
    return this.apply({ enteredUrl: displayed, ...(form !== undefined ? { form } : {}), title, preservePlace: options.preservePlace, ...(options.freshArrival ? { freshArrival: true } : {}) }, 'replacement');
  }

  private apply(input: TrailCommitInput, mode: 'entry' | 'replacement'): TrailCommitResult | null {
    const planned = planTrailCommit(this.stack, input, mode);
    if (!planned) return null;
    this.stack = planned.entries;
    this.revisionValue++;
    const entries = cloneTrail(planned.entries);
    return {
      ...planned,
      entries,
      location: cloneTrailEntry(entries[planned.index]).location,
      // plan guarantees an arrival after the Valley, so index - 1 is a crumb.
      previous: cloneTrailEntry(entries[planned.index - 1]).location,
    };
  }

  /** Moves within the current building; rooms are not separate history entries. Ignores nonsense room numbers. */
  goToRoom(room: number): void {
    const location = this.stack[this.stack.length - 1]?.location;
    if (location?.kind === 'site' && Number.isFinite(room) && room >= 0) {
      const next = Math.floor(room);
      if (location.room !== next) {
        location.room = next;
        this.revisionValue++;
      }
    }
  }

  /**
   * Goes straight back to an earlier place in the history. The entries after it are forgotten, including their form stamps;
   * there is no forward history. Rooms and poses of the entries that remain are untouched. A reset trail behaves exactly like any other.
   */
  goTo(index: number): { location: Location; pose?: Pose } | null {
    if (!Number.isInteger(index) || index < 0 || index >= this.depth) return null;
    this.stack.length = index + 1;
    this.revisionValue++;
    return this.place(this.stack[index]);
  }

  /** Returns to the place Back would lead to. At the root it stays put and returns null. */
  back(): { location: Location; pose?: Pose } | null {
    if (this.stack.length <= 1) return null;
    this.stack.pop();
    this.revisionValue++;
    return this.place(this.stack[this.stack.length - 1]);
  }

  /** Clears history back to the landscape. Any page poses and form stamps are gone. */
  home(): { location: Location; pose?: Pose } {
    this.stack.length = 1;
    this.revisionValue++;
    return this.place(this.stack[0]);
  }

  private place(entry: Entry): { location: Location; pose?: Pose } {
    const copy = cloneTrailEntry(entry);
    return { location: copy.location, ...(copy.pose ? { pose: copy.pose } : {}) };
  }
}
