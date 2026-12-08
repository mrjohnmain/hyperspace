/**
 * Limits how hard any one caller can drive the proxy, and how hard everyone together can.
 *
 * A room's pictures arrive in a burst, so a caller gets a generous allowance up front and short
 * overruns are queued and spaced out rather than refused. Only sustained overuse is turned away,
 * with a time to come back. Three limits work together:
 *  - requests: a token bucket, refilling steadily, that queues a request when empty if its turn
 *    will come soon enough
 *  - bytes: a second bucket, charged as each response is sent, so one caller can't take all the
 *    bandwidth with a few large files
 *  - concurrency: a few fetches at a time per caller, and a cap across everyone, so slow sites
 *    can't tie the server up
 * Everything is in memory: a Map lookup and some arithmetic per request. Idle callers are swept away.
 */

export interface ThrottleOptions {
  /** Requests a second, sustained. */
  rate: number;
  /** Requests that can be made at once before the rate applies. */
  burst: number;
  /** Longest a request will be held for its turn before being refused. */
  maxWaitMs: number;
  /** Bytes a second, sustained. */
  byteRate: number;
  byteBurst: number;
  /** Fetches at once for one caller; more wait. */
  perKeyConcurrency: number;
  /** Fetches at once for everyone. */
  globalConcurrency: number;
  /** Requests waiting for a fetch slot, per caller, before more are refused. */
  maxQueued: number;
}

export const DEFAULT_THROTTLE: ThrottleOptions = {
  rate: 8,
  burst: 120,
  maxWaitMs: 10_000,
  byteRate: 2 * 1024 * 1024,
  byteBurst: 200 * 1024 * 1024,
  perKeyConcurrency: 6,
  globalConcurrency: 64,
  maxQueued: 200,
};

export type Admission =
  | { ok: true; /** Call once the response is done, with the bytes it sent. */ release(bytes: number): void }
  | { ok: false; retryAfterS: number; reason: string };

/** Counts things in use, queueing those that have to wait, first come first served. */
class Slots {
  private used = 0;
  private readonly waiting: (() => void)[] = [];

  constructor(private readonly size: number) {}

  get busy(): boolean {
    return this.used > 0 || this.waiting.length > 0;
  }

  get queued(): number {
    return this.waiting.length;
  }

  take(): Promise<void> {
    if (this.used < this.size) {
      this.used++;
      return Promise.resolve();
    }
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  give(): void {
    const next = this.waiting.shift();
    // Handed straight on, so the count stays the same.
    if (next) next();
    else this.used--;
  }
}

interface Caller {
  tokens: number;
  bytes: number;
  /** When the buckets were last topped up. */
  at: number;
  slots: Slots;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class Throttle {
  private readonly callers = new Map<string, Caller>();
  private readonly everyone: Slots;
  readonly options: ThrottleOptions;

  constructor(options: Partial<ThrottleOptions> = {}, private readonly now: () => number = Date.now) {
    this.options = { ...DEFAULT_THROTTLE, ...options };
    this.everyone = new Slots(this.options.globalConcurrency);
  }

  private caller(key: string): Caller {
    const now = this.now();
    let caller = this.callers.get(key);
    if (!caller) {
      caller = { tokens: this.options.burst, bytes: this.options.byteBurst, at: now, slots: new Slots(this.options.perKeyConcurrency) };
      this.callers.set(key, caller);
      return caller;
    }
    const seconds = Math.max(0, now - caller.at) / 1000;
    caller.tokens = Math.min(this.options.burst, caller.tokens + seconds * this.options.rate);
    caller.bytes = Math.min(this.options.byteBurst, caller.bytes + seconds * this.options.byteRate);
    caller.at = now;
    return caller;
  }

  /**
   * Waits for this caller's turn. `stillWanted` is checked before fetching, so a request the
   * browser has given up on doesn't use a slot.
   */
  async admit(key: string, stillWanted: () => boolean = () => true): Promise<Admission> {
    const caller = this.caller(key);
    if (caller.bytes < 0) {
      return { ok: false, retryAfterS: Math.ceil(-caller.bytes / this.options.byteRate), reason: 'Too much downloaded; slow down' };
    }
    // Short of a token, a request waits for one, if one will come soon enough.
    const waitMs = caller.tokens >= 1 ? 0 : ((1 - caller.tokens) / this.options.rate) * 1000;
    if (waitMs > this.options.maxWaitMs) {
      return { ok: false, retryAfterS: Math.ceil((waitMs - this.options.maxWaitMs) / 1000) + 1, reason: 'Too many requests; slow down' };
    }
    if (caller.slots.queued >= this.options.maxQueued) {
      return { ok: false, retryAfterS: 2, reason: 'Too many requests waiting' };
    }
    // Taken now, though it may go below zero: that's the queue, and later requests wait longer.
    caller.tokens -= 1;
    if (waitMs > 0) await sleep(waitMs);
    await caller.slots.take();
    if (!stillWanted()) {
      caller.slots.give();
      return { ok: false, retryAfterS: 0, reason: 'Gone' };
    }
    await this.everyone.take();
    let released = false;
    return {
      ok: true,
      release: (bytes: number) => {
        if (released) return;
        released = true;
        this.everyone.give();
        caller.slots.give();
        this.caller(key).bytes -= Math.max(0, bytes);
      },
    };
  }

  /** Forgets callers with full allowances and nothing in hand, who'd start the same anyway. */
  sweep(): void {
    for (const [key] of this.callers) {
      const caller = this.caller(key);
      if (!caller.slots.busy && caller.tokens >= this.options.burst && caller.bytes >= this.options.byteBurst) this.callers.delete(key);
    }
  }

  get size(): number {
    return this.callers.size;
  }
}

/** A plain fixed-window count, for things like sign-in attempts where there's nothing to queue. */
export class WindowLimit {
  private readonly counts = new Map<string, { count: number; until: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Whether this one is allowed, counting it. */
  allow(key: string): boolean {
    const now = this.now();
    const entry = this.counts.get(key);
    if (!entry || entry.until <= now) {
      if (this.counts.size > 10_000) for (const [k, e] of this.counts) if (e.until <= now) this.counts.delete(k);
      this.counts.set(key, { count: 1, until: now + this.windowMs });
      return true;
    }
    entry.count++;
    return entry.count <= this.limit;
  }
}
