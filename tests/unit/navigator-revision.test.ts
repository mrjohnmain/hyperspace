import { describe, expect, it } from 'vitest';
import { Navigator } from '../../src/app/navigator';

const pose = (n = 1) => ({ x: n, z: n + 0.5, yaw: n / 10 });

describe('Navigator revision for stale asynchronous form guards', () => {
  it('starts at zero and increments on committed arrivals, including reset/replace, but not on refused commits', () => {
    const nav = new Navigator(); const initial = nav.revision;
    expect(initial).toBe(0);
    expect(nav.commitNavigation({})).toBeNull(); expect(nav.revision).toBe(0);
    nav.open('https://a.test/', pose(1), 'A'); expect(nav.revision).toBe(1);
    nav.open('https://b.test/', pose(2), 'B'); expect(nav.revision).toBe(2);
    nav.open('https://a.test/#frag', pose(3), 'A fresh'); expect(nav.revision).toBe(3); // reset also mutates
    nav.replaceCurrent('https://a.test/', 'A replaced'); expect(nav.revision).toBe(4);
  });

  it('increments on trail/entry edits for Back, crumb, Home and room, but only when room actually changes', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A'); nav.open('https://b.test/', pose(2), 'B');
    const atB = nav.revision;
    nav.goToRoom(0); expect(nav.revision).toBe(atB); // same room
    nav.goToRoom(2); expect(nav.revision).toBe(atB + 1);
    nav.goToRoom(Number.NaN); nav.goToRoom(-1); expect(nav.revision).toBe(atB + 1);
    nav.goTo(0); expect(nav.revision).toBe(atB + 2); // crumb truncates
    nav.goTo(99); expect(nav.revision).toBe(atB + 2); // refused crumb
    nav.open('https://c.test/', pose(3), 'C'); nav.home(); expect(nav.revision).toBeGreaterThan(atB + 2);
    const atWorld = nav.revision; nav.back(); expect(nav.revision).toBe(atWorld); // root cannot Back
    nav.open('https://d.test/', pose(1), 'D'); const atD = nav.revision; nav.back(); expect(nav.revision).toBe(atD + 1);
  });

  it('increments on restore, including invalid-history refusal leaves it alone', () => {
    const nav = new Navigator(); const before = nav.revision;
    nav.restoreHistory(null as never); expect(nav.revision).toBe(before);
    nav.restoreHistory([{ location: { kind: 'world' } }]); expect(nav.revision).toBe(before + 1);
  });
});

describe('Navigator revision edge branches', () => {
  it('ignores room changes before a site entry, on non-site tips, and non-finite/negative rooms', () => {
    const nav = new Navigator(); const initial = nav.revision;
    nav.goToRoom(2); expect(nav.revision).toBe(initial); // landscape
    nav.restoreHistory([{ location: { kind: 'world' } }, { location: { kind: 'site', url: 'https://a.test/', room: Number.NaN } }]);
    const restored = nav.revision;
    nav.goToRoom(Number.POSITIVE_INFINITY); nav.goToRoom(-1); expect(nav.revision).toBe(restored);
    nav.goToRoom(1.9); expect(nav.revision).toBe(restored + 1); // fractional floor, real change
    nav.goToRoom(1); expect(nav.revision).toBe(restored + 1); // floored to same room, no mutation
  });

  it('restored legacy entries keep stamps but still get a revision for later guards', () => {
    const nav = new Navigator();
    nav.restoreHistory([{ location: { kind: 'world' } }, { location: { kind: 'site', url: 'https://a.test/', room: 0 }, form: { sourceKey: 'https://a.test/', signature: 'fs1-x-y' } }]);
    expect(nav.revision).toBe(1); // restore is an entry/trail replacement even when data is legacy-shaped
    nav.restoreHistory(null as never); expect(nav.revision).toBe(1); // refused restore is not a mutation
  });
});
