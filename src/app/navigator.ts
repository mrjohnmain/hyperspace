/** Browser-style history over the landscape and the pages visited from it. */

export interface Pose {
  x: number;
  z: number;
  yaw: number;
}

export type Location = { kind: 'world' } | { kind: 'site'; url: string; room: number };

export interface Entry {
  location: Location;
  /** What to call it in the breadcrumbs. */
  title?: string;
  /** Where the player stood when leaving this entry, for restoring on the way back. */
  pose?: Pose;
}

export class Navigator {
  private stack: Entry[] = [{ location: { kind: 'world' } }];

  /** The history, for saving. */
  get history(): Entry[] {
    return this.stack.map((entry) => ({ ...entry, location: { ...entry.location } }));
  }

  /** Puts back saved history. It has to start from the landscape, as all history does. */
  restoreHistory(history: Entry[]): void {
    if (history[0]?.location.kind === 'world') this.stack = history.map((entry) => ({ ...entry, location: { ...entry.location } }));
  }

  get current(): Location {
    return this.stack[this.stack.length - 1].location;
  }

  get depth(): number {
    return this.stack.length - 1;
  }

  /** The location Back would lead to. */
  get previous(): Location | null {
    return this.stack.length > 1 ? this.stack[this.stack.length - 2].location : null;
  }

  /** Records leaving the current place for a new page. */
  open(url: string, leavingFrom: Pose, title?: string): void {
    this.stack[this.stack.length - 1].pose = leavingFrom;
    this.stack.push({ location: { kind: 'site', url, room: 0 }, ...(title ? { title } : {}) });
  }

  /** Goes straight back to an earlier place in the history. */
  goTo(index: number): { location: Location; pose?: Pose } | null {
    if (index < 0 || index >= this.depth) return null;
    this.stack.length = index + 1;
    const entry = this.stack[index];
    return { location: entry.location, pose: entry.pose };
  }

  /** Replaces the current page without a new history entry, for an Ajax reply shown as the page. */
  replaceCurrent(url?: string, title?: string): void {
    const entry = this.stack[this.stack.length - 1];
    if (entry.location.kind !== 'site') return;
    if (url !== undefined) entry.location.url = url;
    entry.location.room = 0;
    if (title === undefined) delete entry.title; else entry.title = title;
  }

  /** Moves within the current building; rooms are not separate history entries. */
  goToRoom(room: number): void {
    const location = this.current;
    if (location.kind === 'site') location.room = room;
  }

  /** Returns the place to restore. At the root it stays put and returns null. */
  back(): { location: Location; pose?: Pose } | null {
    if (this.stack.length <= 1) return null;
    this.stack.pop();
    const entry = this.stack[this.stack.length - 1];
    return { location: entry.location, pose: entry.pose };
  }

  /** Clears history back to the landscape. */
  home(): { location: Location; pose?: Pose } {
    this.stack.length = 1;
    return { location: this.stack[0].location, pose: this.stack[0].pose };
  }
}
