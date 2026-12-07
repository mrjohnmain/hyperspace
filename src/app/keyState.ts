/**
 * Which keys are held. A browser doesn't always say when a key comes up, and a key wrongly
 * thought to be held keeps you walking, so this errs towards letting go. On a Mac in particular,
 * keys released while Cmd is down never report it.
 */
export interface KeyEventLike {
  code: string;
  repeat?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

const isMeta = (code: string) => code === 'MetaLeft' || code === 'MetaRight' || code === 'OSLeft' || code === 'OSRight';

export class KeyState {
  private readonly keys = new Set<string>();

  get held(): ReadonlySet<string> {
    return this.keys;
  }

  /** Takes in a key press. Returns false if it isn't for the app, as with browser shortcuts. */
  down(event: KeyEventLike): boolean {
    if (isMeta(event.code)) {
      this.clear();
      return false;
    }
    if (event.metaKey || event.ctrlKey || event.altKey) return false;
    this.syncShift(event.shiftKey ?? false);
    // A repeat doesn't bring back a key that has been let go of, such as on leaving the window.
    if (event.repeat && !this.keys.has(event.code)) return false;
    this.keys.add(event.code);
    return true;
  }

  up(event: KeyEventLike): void {
    if (isMeta(event.code)) this.clear();
    this.keys.delete(event.code);
    this.syncShift(event.shiftKey ?? false);
  }

  /** Every input event says whether Shift is down, which corrects a missed release of it. */
  syncShift(isDown: boolean): void {
    if (isDown) return;
    this.keys.delete('ShiftLeft');
    this.keys.delete('ShiftRight');
  }

  clear(): void {
    this.keys.clear();
  }
}
