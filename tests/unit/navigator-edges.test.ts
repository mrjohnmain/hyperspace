import { describe, expect, it } from 'vitest';
import { Navigator } from '../../src/app/navigator';
import { formStamp } from '../../src/app/historyTrail';

const pose = (x: number) => ({ x, z: x + 1, yaw: x / 10 });

describe('Navigator defensive contract', () => {
  it('failed commits leave the live trail, including room and stamps, untouched', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A', formStamp('https://a.test/', { id: 'f1', action: '/a', method: 'get' }));
    nav.goToRoom(3.9);
    const before = nav.history;
    expect(nav.commitNavigation({} as never)).toBeNull();
    expect(nav.commitNavigation({ enteredUrl: '' })).toBeNull();
    expect(nav.history).toEqual(before);
    expect(nav.history[1].location).toMatchObject({ room: 3 }); // floored once, then stable
    nav.goToRoom(Number.POSITIVE_INFINITY);
    nav.goToRoom(-1);
    nav.goToRoom(Number.NaN);
    expect(nav.history[1].location).toMatchObject({ room: 3 });
    nav.goToRoom(4);
    expect(nav.history[1].location).toMatchObject({ room: 4 });
  });

  it('ignores moves in the landscape, including odd room numbers', () => {
    const nav = new Navigator();
    nav.goToRoom(3);
    expect(nav.current).toEqual({ kind: 'world' });
    nav.goToRoom(Number.NaN);
    expect(nav.current).toEqual({ kind: 'world' });
  });

  it('commit results are copies and cannot mutate the live trail', () => {
    const nav = new Navigator();
    const result = nav.open('https://a.test/', pose(1), 'A')!;
    result.entries[0].location = { kind: 'site', url: 'https://evil.test/', room: 9 };
    result.entries[1].title = 'tampered';
    result.location = { kind: 'site', url: 'https://evil.test/', room: 9 };
    result.previous = { kind: 'site', url: 'https://evil.test/', room: 9 };
    expect(nav.current).toEqual({ kind: 'site', url: 'https://a.test/', room: 0 });
    expect(nav.history[1].title).toBe('A');
    expect(nav.previous).toEqual({ kind: 'world' });
    // replace results are copies too.
    const replaced = nav.replaceCurrent('https://a.test/2', 'A2')!;
    replaced.entries[1].title = 'tampered';
    replaced.location = { kind: 'world' };
    expect(nav.history[1].title).toBe('A2');
    expect(nav.current).toMatchObject({ kind: 'site', url: 'https://a.test/2' });
  });

  it('back, goTo and Home hand out copies of poses, not live entries', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A');
    nav.open('https://b.test/', pose(2), 'B');
    const target = nav.back()!;
    target.pose!.x = 999;
    (target.location as { kind: string }).kind = 'world';
    expect(nav.current).toEqual({ kind: 'site', url: 'https://a.test/', room: 0 });
    // Actually back() returns current entry location; mutating it must not alter history.
    expect(nav.history[1].location).toEqual({ kind: 'site', url: 'https://a.test/', room: 0 });
    const home = nav.home();
    home.pose!.x = 123;
    (home.location as { kind: string }).kind = 'site';
    expect(nav.current).toEqual({ kind: 'world' });
    expect(nav.history[0].pose?.x).toBe(1);
    // goTo copies too.
    const again = new Navigator();
    again.open('https://a.test/', pose(1), 'A');
    again.open('https://b.test/', pose(2), 'B');
    const toA = again.goTo(1)!;
    toA.pose!.x = 321;
    (toA.location as { kind: string }).kind = 'world';
    expect(again.current).toEqual({ kind: 'site', url: 'https://a.test/', room: 0 });
    expect(again.history[1].pose?.x).toBe(2);
  });

  it('Home at the root hands out no pose when there is none', () => {
    const nav = new Navigator();
    expect(nav.home()).toEqual({ location: { kind: 'world' } });
  });

  it('restoreHistory ignores history not rooted at the landscape and copies reductions', () => {
    const nav = new Navigator();
    nav.restoreHistory([{ location: { kind: 'site', url: 'https://a.test/', room: 0 } }]);
    expect(nav.history).toEqual([{ location: { kind: 'world' } }]);
    nav.restoreHistory(null as never);
    expect(nav.history).toEqual([{ location: { kind: 'world' } }]);
    // A title that is not a string is dropped, but the page remains.
    nav.restoreHistory([{ location: { kind: 'world' } }, { location: { kind: 'site', url: 'https://a.test/', room: 0 }, title: 3 as never }]);
    expect(nav.history[1]).toEqual({ location: { kind: 'site', url: 'https://a.test/', room: 0 } });
  });

  it('titles with meaningful whitespace are kept, and blank titles are absent', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), '   ');
    expect(nav.history[1].title).toBe('   ');
    nav.open('https://a.test/', pose(2), '');
    expect(nav.history[1].title).toBeUndefined();
  });
});
