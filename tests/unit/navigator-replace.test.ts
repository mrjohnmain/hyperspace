import { describe, expect, it } from 'vitest';
import { Navigator } from '../../src/app/navigator';
import { formStamp, type LogicalForm } from '../../src/app/historyTrail';
import type { Location } from '../../src/app/navigator';
const site = (location: Location) => { if (location.kind !== 'site') throw new Error('expected a site'); return location; };
const roomOf = (entry: { location: Location }) => site(entry.location).room;

const pose = (x: number) => ({ x, z: x + 0.5, yaw: x / 10 });
const form = (id = 'f1'): LogicalForm => ({
  id, label: 'Search', role: 'search', action: 'https://search.test/search', method: 'get',
  enctype: 'application/x-www-form-urlencoded', fieldsets: [],
  controls: [{ tag: 'input', type: 'search', name: 'q', label: 'Search words', value: 'cats' }],
});

describe('replaceCurrent, for Ajax replies shown as the page', () => {
  it('is a no-op at the landscape and leaves the Valley intact', () => {
    const nav = new Navigator();
    expect(nav.replaceCurrent('https://a.test/', 'A')).toBeNull();
    expect(nav.history).toEqual([{ location: { kind: 'world' } }]);
    expect(nav.depth).toBe(0);
  });

  it('replaces URL, title and room in place while keeping depth and Back target, and default pose', () => {
    const nav = new Navigator();
    nav.open('https://a.test/#old', pose(1), 'A'); // stores canonical now; use restore for legacy below
    nav.open('https://b.test/', pose(2), 'B');
    nav.back(); // tip is A with pose where we left A
    nav.goToRoom(3);
    const before = nav.history;
    const result = nav.replaceCurrent('https://a.test/#new', 'A fresh')!;
    expect(result).toMatchObject({ action: 'replace', index: 1, depth: 1, previous: { kind: 'world' } });
    expect(nav.depth).toBe(1);
    expect(nav.previous).toEqual({ kind: 'world' });
    expect(nav.current).toEqual({ kind: 'site', url: 'https://a.test/', room: 0 });
    expect(nav.history[1]).toEqual({ location: { kind: 'site', url: 'https://a.test/', room: 0 }, title: 'A fresh', pose: before[1].pose });
    // Omitted title removes it; omitted URL keeps the current page.
    nav.replaceCurrent(undefined, undefined);
    expect(nav.history[1].title).toBeUndefined();
    expect(site(nav.current).url).toBe('https://a.test/');
    // Stored room is exactly zero after a non-preserving replace, even before App puts it back.
  });

  it('preserves room and pose when asked, as an Ajax refresh of the shown page', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A');
    nav.open('https://b.test/', pose(2), 'B');
    nav.back();
    nav.goToRoom(4);
    const before = nav.history[1];
    const result = nav.replaceCurrent('https://a.test/', 'A refreshed', undefined, { preservePlace: true })!;
    expect(result.action).toBe('replace');
    expect(nav.history[1]).toEqual({ ...before, title: 'A refreshed', location: { ...before.location, url: 'https://a.test/', room: 4 } });
    expect(nav.history[1].pose).toEqual(before.pose);
  });

  it('keeps or clears or replaces form context according to the displayed page and stamp argument', () => {
    const nav = new Navigator();
    const s = 'https://search.test/';
    nav.open(s, pose(1), 'Home');
    const stamp = formStamp(s, form());
    nav.open('https://search.test/?q=one', pose(2), 'One', stamp);
    // Same canonical page, fragment aside: an Ajax refresh is not a new trail arrival, so keep the stamp.
    nav.replaceCurrent('https://search.test/?q=one#results', 'One refreshed', undefined, { preservePlace: true });
    expect(nav.history[2].form).toEqual(stamp);
    // Explicit null clears even on the same page.
    nav.replaceCurrent('https://search.test/?q=one', 'One cleared', null);
    expect(nav.history[2].form).toBeUndefined();
    // Re-stamp, then change the page without a form: the old form result must not leak onto another page.
    nav.replaceCurrent('https://search.test/?q=one', 'One', stamp);
    nav.replaceCurrent('https://search.test/else', 'Else', undefined);
    expect(nav.history[2].form).toBeUndefined();
    // Changed page with a form gets that form, not the old result's stamp.
    const other = formStamp('https://search.test/else', form('f2'));
    nav.replaceCurrent('https://search.test/else2', 'Else 2', other);
    expect(nav.history[2].form).toEqual(other);
  });

  it('treats a changed Ajax page reached by the same form as a replacement, keeping the collapsed source', () => {
    const nav = new Navigator();
    const s = 'https://search.test/';
    nav.open(s, pose(1), 'Home');
    const first = formStamp(s, form());
    nav.open('https://search.test/?q=one', pose(2), 'One', first);
    const second = formStamp('https://search.test/?q=one', form());
    const result = nav.replaceCurrent('https://search.test/?q=two', 'Two', second, { preservePlace: true })!;
    expect(result.action).toBe('replace');
    expect(nav.depth).toBe(2);
    expect(nav.history[2].form).toEqual({ sourceKey: s, signature: first.signature, occurrence: 'f1' });
    expect(nav.history[1].pose).toEqual(pose(2)); // still the pose from the original departure
  });

  it('resets to an earlier entry instead of replacing the tip, even when asked to preserve place and stamp', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A');
    nav.goToRoom(3);
    nav.open('https://b.test/', pose(2), 'B');
    nav.goToRoom(2);
    nav.open('https://c.test/', pose(3), 'C');
    nav.goToRoom(5);
    const stamp = formStamp('https://c.test/', form());
    const result = nav.replaceCurrent('https://a.test/#frag', 'A fresh', stamp, { preservePlace: true })!;
    expect(result).toMatchObject({ action: 'reset', index: 1, depth: 1, previous: { kind: 'world' } });
    expect(nav.current).toEqual({ kind: 'site', url: 'https://a.test/', room: 0 });
    expect(nav.history[1]).toEqual({ location: { kind: 'site', url: 'https://a.test/', room: 0 }, title: 'A fresh', form: stamp });
    expect(nav.history[0].pose).toEqual(pose(1)); // prefix untouched
    // Back cannot reach B or C.
    expect(nav.back()).toEqual({ location: { kind: 'world' }, pose: pose(1) });
    expect(nav.depth).toBe(0);
  });

  it('updates the current entry in place on a same-page replacement, preserving place/stamp by request', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A');
    nav.open('https://b.test/', pose(2), 'B');
    nav.back();
    nav.goToRoom(4);
    const before = nav.history[1];
    const stamp = formStamp('https://a.test/', form());
    nav.replaceCurrent('https://a.test/#frag', undefined, undefined, { preservePlace: true });
    expect(nav.history[1]).toEqual({ location: { kind: 'site', url: 'https://a.test/', room: 4 }, pose: before.pose });
    expect(nav.history[1].form).toBeUndefined();
    nav.replaceCurrent('https://a.test/', 'A stamped', stamp);
    expect(nav.history[1].form).toEqual(stamp);
    // A later same-page refresh without a stamp keeps it.
    nav.replaceCurrent('https://a.test/?x=1#frag', 'X', undefined); // query differs: this is not the same page
    expect(nav.history[1].form).toBeUndefined(); // changed page without form clears it
    expect(roomOf(nav.history[1])).toBe(0);
  });

  it('replacing with a stamp from an ineligible source just makes that entry a form result, not a collapse', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A');
    nav.open('https://b.test/', pose(2), 'B');
    const foreign = formStamp('https://foreign.test/', form());
    nav.replaceCurrent('https://b.test/2', 'B2', foreign);
    expect(nav.depth).toBe(2);
    expect(nav.history[2].form).toEqual(foreign);
    // A later use cannot collapse onto the earlier predecessor, because this stamp names a foreign page.
    const next = nav.open('https://b.test/3', pose(3), 'B3', formStamp('https://b.test/2', form()))!;
    expect(next.action).toBe('push');
  });
});

describe('history boundaries', () => {
  it('copies entries, locations, poses and stamps through history and restoreHistory', () => {
    const nav = new Navigator();
    const stamp = formStamp('https://a.test/', form());
    nav.open('https://a.test/', pose(1), 'A', stamp); // stamp source is Valley, irrelevant here
    nav.goToRoom(2);
    const saved = nav.history;
    saved[0].location = { kind: 'site', url: 'https://evil.test/', room: 9 };
    site(saved[1].location).room = 99;
    saved[1].pose = { x: 99, z: 99, yaw: 99 };
    saved[1].form!.sourceKey = 'https://evil.test/';
    saved[1].form!.occurrence = 'f9';
    expect(nav.history[0].location).toEqual({ kind: 'world' });
    expect(roomOf(nav.history[1])).toBe(2);
    expect(nav.history[1].pose).toBeUndefined(); // this entry was never left, only its source was
    expect(nav.history[1].form?.sourceKey).toBe(stamp.sourceKey);
    expect(nav.history[1].form?.occurrence).toBe(stamp.occurrence);
    // restore does not alias the caller's objects either.
    const raw = nav.history;
    const restored = new Navigator();
    restored.restoreHistory(raw);
    site(raw[1].location).room = 123;
    raw[1].form!.signature = 'mutated';
    expect(roomOf(restored.history[1])).toBe(2);
    expect(restored.history[1].form?.signature).toBe(stamp.signature);
  });

  it('keeps legacy and duplicate trails on restore, sanitizes only stamps, and intelligently resets on the next arrival', () => {
    const nav = new Navigator();
    nav.restoreHistory([
      { location: { kind: 'world' }, pose: pose(10) },
      { location: { kind: 'site', url: 'https://a.test/', room: 4 }, title: 'First A', pose: pose(11), form: { sourceKey: 'https://a.test/', signature: 'x'.repeat(257) } },
      { location: { kind: 'site', url: 'https://b.test/', room: 5 }, title: 'B', pose: pose(12), form: null as never },
      { location: { kind: 'site', url: 'https://a.test/#legacy', room: 6 }, title: 'Second A', pose: pose(13) }, // legacy duplicate
    ]);
    const restored = nav.history;
    expect(restored).toHaveLength(4);
    expect(restored[1].form).toBeUndefined(); // oversized stamp costs only itself
    expect(restored[1]).toMatchObject({ title: 'First A', location: { room: 4 }, pose: pose(11) });
    expect(restored[2].form).toBeUndefined();
    expect(restored[3].form).toBeUndefined(); // legacy entries simply cannot collapse
    // The duplicate trail stays until the next successful arrival; then another entry decides the reset point.
    const result = nav.open('https://b.test/#frag', pose(14), 'B fresh', formStamp('https://a.test/#legacy', form()))!;
    expect(result).toMatchObject({ action: 'reset', index: 2, depth: 2 });
    expect(nav.history.map((entry) => entry.location.kind === 'site' ? entry.location.url : 'world')).toEqual(['world', 'https://a.test/', 'https://b.test/']);
    expect(nav.history[2].form?.sourceKey).toBe('https://a.test/#legacy'.replace('#legacy', '')); // stamp source canonical, target B fresh
    expect(nav.history[2].pose).toBeUndefined();
    // A second legacy restore with a self-matching tip resets that tip, keeping earlier duplicates.
    const tip = new Navigator();
    tip.restoreHistory([
      { location: { kind: 'world' } },
      { location: { kind: 'site', url: 'https://a.test/', room: 1 }, title: 'First', pose: pose(1) },
      { location: { kind: 'site', url: 'https://a.test/', room: 2 }, title: 'Second', pose: pose(2) },
    ]);
    expect(tip.open('https://a.test/', pose(3), 'Second fresh')!.action).toBe('reset');
    expect(tip.history).toHaveLength(3);
    expect(tip.history[2]).toEqual({ location: { kind: 'site', url: 'https://a.test/', room: 0 }, title: 'Second fresh' });
    expect(tip.history[1]).toEqual({ location: { kind: 'site', url: 'https://a.test/', room: 1 }, title: 'First', pose: pose(1) });
  });

  it('a reload-equivalent restore keeps depth and reports previous, then Back/Home discard reset suffixes permanently', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A');
    nav.open('https://b.test/', pose(2), 'B');
    nav.open('https://c.test/', pose(3), 'C');
    nav.open('https://a.test/#again', pose(4), 'A again'); // reset to A
    const resumed = new Navigator();
    resumed.restoreHistory(JSON.parse(JSON.stringify(nav.history)));
    expect(resumed.depth).toBe(1);
    expect(resumed.previous).toEqual({ kind: 'world' });
    expect(resumed.current).toEqual({ kind: 'site', url: 'https://a.test/', room: 0 });
    // There is no Forward; Back walks only what remains.
    expect(resumed.back()).toEqual({ location: { kind: 'world' }, pose: pose(1) });
    expect(resumed.depth).toBe(0);
    expect(resumed.back()).toBeNull();
    // Home after a later trail clears pages and stamps.
    resumed.open('https://d.test/', pose(5), 'D', formStamp('https://a.test/', form()));
    expect(resumed.home()).toEqual({ location: { kind: 'world' }, pose: pose(5) });
    expect(resumed.history).toEqual([{ location: { kind: 'world' }, pose: pose(5) }]);
  });

  it('goTo truncates a replaced trail and later arrivals judge the new tip exactly then', () => {
    const nav = new Navigator();
    const s = 'https://search.test/';
    nav.open(s, pose(1), 'Home');
    nav.open('https://search.test/?q=one', pose(2), 'One', formStamp(s, form()));
    nav.goToRoom(2);
    nav.open('https://search.test/?q=two', pose(3), 'Two', formStamp('https://search.test/?q=one', form()));
    expect(nav.depth).toBe(2);
    expect(nav.goTo(1)).toEqual({ location: { kind: 'site', url: s, room: 0 /* source room? see below */ }, pose: pose(2) });
    // After Back, the tip is the source, not the result. The same form now pushes, rather than replacing a phantom.
    const push = nav.open('https://search.test/?q=three', pose(4), 'Three', formStamp(s, form()))!;
    expect(push.action).toBe('push');
    expect(nav.depth).toBe(2);
    // goTo invalid input changes nothing.
    const before = nav.history;
    for (const index of [-1, 2, 2.5, Number.NaN]) expect(nav.goTo(index)).toBeNull();
    expect(nav.history).toEqual(before);
  });
});

describe('replaceCurrent fresh arrivals', () => {
  it('freshArrival clears the pose and keeps room zero, while preservePlace wins when both are asked for', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A');
    nav.open('https://b.test/', pose(2), 'B');
    nav.back();
    nav.goToRoom(4);
    const before = nav.history[1];
    const refreshed = nav.replaceCurrent('https://a.test/', 'A refresh', undefined, { preservePlace: true, freshArrival: true })!;
    expect(refreshed.action).toBe('replace');
    expect(nav.history[1]).toMatchObject({ location: { room: 4 }, pose: before.pose, title: 'A refresh' }); // preserve wins
    const fresh = nav.replaceCurrent('https://a.test/2', 'A2', undefined, { freshArrival: true })!;
    expect(fresh.action).toBe('replace');
    expect(nav.history[1]).toEqual({ location: { kind: 'site', url: 'https://a.test/2', room: 0 }, title: 'A2' });
  });

  it('a reset still starts afresh even when freshArrival was not asked for', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A');
    nav.open('https://b.test/', pose(2), 'B');
    nav.back();
    nav.goToRoom(4);
    const result = nav.replaceCurrent('https://a.test/', 'A again', undefined, {})!; // same page, not reset: pose preserved
    expect(result.action).toBe('replace');
    expect(nav.history[1].pose).toBeDefined();
    nav.open('https://b.test/', pose(3), 'B');
    const reset = nav.replaceCurrent('https://a.test/', 'A reset', undefined, { preservePlace: true })!; // earlier entry wins over preservation
    expect(reset.action).toBe('reset');
    expect(nav.history[1].pose).toBeUndefined();
    expect(nav.history[1].location).toMatchObject({ room: 0 });
  });
});
