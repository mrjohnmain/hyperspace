import { afterEach, describe, expect, it, vi } from 'vitest';
import { Throttle, WindowLimit } from '../../server/throttle';

afterEach(() => vi.useRealTimers());

/** A throttle on a clock the test moves by hand. */
function setup(options: ConstructorParameters<typeof Throttle>[0]) {
  vi.useFakeTimers();
  const throttle = new Throttle(options, () => Date.now());
  return throttle;
}

describe('Throttle', () => {
  it('lets a burst straight through, up to its allowance', async () => {
    const throttle = setup({ rate: 1, burst: 5, maxWaitMs: 0 });
    const results = await Promise.all(Array.from({ length: 5 }, () => throttle.admit('a')));
    expect(results.every((r) => r.ok)).toBe(true);
    const sixth = await throttle.admit('a');
    expect(sixth.ok).toBe(false);
    if (!sixth.ok) expect(sixth.retryAfterS).toBeGreaterThan(0);
  });

  it('queues a short overrun and spaces it out, rather than refusing it', async () => {
    const throttle = setup({ rate: 10, burst: 2, maxWaitMs: 1000 });
    const order: number[] = [];
    const all = Array.from({ length: 5 }, (_, i) =>
      throttle.admit('a').then((r) => {
        order.push(i);
        if (r.ok) r.release(0);
        return r.ok;
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual([0, 1]);
    // A tenth of a second each, at ten a second.
    await vi.advanceTimersByTimeAsync(100);
    expect(order).toEqual([0, 1, 2]);
    await vi.advanceTimersByTimeAsync(200);
    expect(await Promise.all(all)).toEqual([true, true, true, true, true]);
  });

  it('refuses once the wait would be too long, saying when to come back', async () => {
    const throttle = setup({ rate: 1, burst: 1, maxWaitMs: 2000 });
    const first = await throttle.admit('a');
    expect(first.ok).toBe(true);
    void throttle.admit('a');
    void throttle.admit('a');
    const refused = await throttle.admit('a');
    expect(refused).toMatchObject({ ok: false, reason: expect.stringMatching(/slow down/) });
  });

  it('keeps each caller to their own allowance', async () => {
    const throttle = setup({ rate: 1, burst: 1, maxWaitMs: 0 });
    expect((await throttle.admit('a')).ok).toBe(true);
    expect((await throttle.admit('a')).ok).toBe(false);
    expect((await throttle.admit('b')).ok).toBe(true);
  });

  it('refills over time', async () => {
    const throttle = setup({ rate: 2, burst: 1, maxWaitMs: 0 });
    expect((await throttle.admit('a')).ok).toBe(true);
    expect((await throttle.admit('a')).ok).toBe(false);
    vi.advanceTimersByTime(500);
    expect((await throttle.admit('a')).ok).toBe(true);
  });

  it('stops a caller who has downloaded too much, until the allowance comes back', async () => {
    const throttle = setup({ byteRate: 1000, byteBurst: 5000 });
    const first = await throttle.admit('a');
    if (first.ok) first.release(9000);
    const next = await throttle.admit('a');
    expect(next).toMatchObject({ ok: false, reason: expect.stringMatching(/downloaded/) });
    if (!next.ok) expect(next.retryAfterS).toBe(4);
    vi.advanceTimersByTime(4000);
    expect((await throttle.admit('a')).ok).toBe(true);
  });

  it('holds a caller to a few fetches at once, handing slots on as they finish', async () => {
    const throttle = setup({ perKeyConcurrency: 2 });
    const [a, b] = await Promise.all([throttle.admit('a'), throttle.admit('a')]);
    let third = false;
    const waiting = throttle.admit('a').then((r) => {
      third = true;
      return r;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(third).toBe(false);
    if (a.ok) a.release(0);
    expect((await waiting).ok).toBe(true);
    if (b.ok) b.release(0);
  });

  it('holds everyone together to a cap', async () => {
    const throttle = setup({ globalConcurrency: 1 });
    const first = await throttle.admit('a');
    let other = false;
    const waiting = throttle.admit('b').then((r) => {
      other = true;
      return r;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(other).toBe(false);
    if (first.ok) first.release(0);
    expect((await waiting).ok).toBe(true);
  });

  it('gives up the turn of a request no longer wanted', async () => {
    const throttle = setup({ perKeyConcurrency: 1 });
    const first = await throttle.admit('a');
    let wanted = true;
    const waiting = throttle.admit('a', () => wanted);
    wanted = false;
    if (first.ok) first.release(0);
    expect((await waiting).ok).toBe(false);
    // And its slot went back: the next one gets straight in.
    expect((await throttle.admit('a')).ok).toBe(true);
  });

  it('forgets idle callers, so memory stays small', async () => {
    const throttle = setup({ rate: 100, burst: 10 });
    for (let i = 0; i < 50; i++) {
      const r = await throttle.admit(`caller-${i}`);
      if (r.ok) r.release(0);
    }
    expect(throttle.size).toBe(50);
    vi.advanceTimersByTime(1000);
    throttle.sweep();
    expect(throttle.size).toBe(0);
  });

  it('a release counts once, however often it is called', async () => {
    const throttle = setup({ perKeyConcurrency: 1, byteRate: 1, byteBurst: 100 });
    const first = await throttle.admit('a');
    if (first.ok) {
      first.release(10);
      first.release(10);
    }
    const second = await throttle.admit('a');
    expect(second.ok).toBe(true);
  });
});

describe('WindowLimit', () => {
  it('allows so many in a window, then none until it passes', () => {
    let now = 0;
    const limit = new WindowLimit(2, 1000, () => now);
    expect([limit.allow('x'), limit.allow('x'), limit.allow('x')]).toEqual([true, true, false]);
    expect(limit.allow('y')).toBe(true);
    now = 1000;
    expect(limit.allow('x')).toBe(true);
  });
});
