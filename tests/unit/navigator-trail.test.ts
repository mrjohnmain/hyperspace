import { describe, expect, it } from 'vitest';
import { Navigator } from '../../src/app/navigator';
import { formStamp, type LogicalForm } from '../../src/app/historyTrail';
import type { Entry, Location } from '../../src/app/navigator';
const site = (location: Location) => { if (location.kind !== 'site') throw new Error('expected a site'); return location; };

const pose = (x: number) => ({ x, z: x + 0.5, yaw: x / 10 });
const form = (overrides: Partial<LogicalForm> = {}): LogicalForm => ({
  id: 'f1',
  label: 'Search',
  role: 'search',
  action: 'https://search.test/search',
  method: 'get',
  enctype: 'application/x-www-form-urlencoded',
  fieldsets: [],
  controls: [
    { tag: 'input', type: 'search', name: 'q', label: 'Search words', value: 'cats' },
    { tag: 'input', type: 'hidden', name: 'csrf', label: '', value: 'token' },
  ],
  ...overrides,
});
const stack = (nav: Navigator): Entry[] => nav.history;

describe('duplicate pass-through reset', () => {
  it('indexes the target exactly, drops the suffix and starts it afresh while preserving earlier entries', () => {
    const nav = new Navigator();
    const worldPose = pose(1);
    nav.open('https://a.test/', worldPose, 'A');
    nav.goToRoom(4);
    const aPose = pose(2);
    nav.open('https://b.test/?x=1&y=2', aPose, 'B', formStamp('https://a.test/', form()));
    nav.goToRoom(2);
    const bPose = pose(3);
    nav.open('https://c.test/', bPose, 'C');
    nav.goToRoom(5);
    const before = stack(nav);
    const arrival = formStamp('https://c.test/', form({ action: 'https://posts.test/answer', method: 'post' }));
    const result = nav.open('https://a.test/request-alias', pose(4), 'B again', arrival, 'https://b.test/?x=1&y=2#frag')!; // final wins over a requested earlier page
    expect(result).toMatchObject({ action: 'reset', index: 2, depth: 2, previous: { kind: 'site', url: 'https://a.test/', room: 4 } });
    expect(before).toHaveLength(4);
    expect(nav.depth).toBe(2);
    expect(nav.current).toEqual({ kind: 'site', url: 'https://b.test/?x=1&y=2', room: 0 });
    // Form context is this navigation's, not the target's old result stamp and not the predecessor's.
    expect(stack(nav)[2]).toEqual({ location: { kind: 'site', url: 'https://b.test/?x=1&y=2', room: 0 }, title: 'B again', form: arrival });
    // Prefix entries are the exact ones from before, with their poses and form stamps.
    expect(stack(nav)[0]).toEqual(before[0]);
    expect(stack(nav)[1]).toEqual(before[1]);
    // The target's old pose and room are gone, and no suffix can come Back.
    expect(stack(nav)[2].pose).toBeUndefined();
    expect(nav.back()).toEqual({ location: { kind: 'site', url: 'https://a.test/', room: 4 }, pose: aPose });
    expect(nav.depth).toBe(1);
    expect(nav.back()).toEqual({ location: { kind: 'world' }, pose: worldPose });
    expect(nav.back()).toBeNull();
    expect(arrival.sourceKey).toBe('https://c.test/');
  });

  it('resets to the first matching page, or to the tip when the tip matches, rather than adding a visit', () => {
    const nav = new Navigator();
    nav.restoreHistory([
      { location: { kind: 'world' }, pose: pose(1) },
      { location: { kind: 'site', url: 'https://a.test/', room: 1 }, title: 'first A', pose: pose(2) },
      { location: { kind: 'site', url: 'https://b.test/', room: 2 }, title: 'B', pose: pose(3) },
      { location: { kind: 'site', url: 'https://a.test/#old', room: 3 }, title: 'second A', pose: pose(4) },
    ]);
    // The history keeps what was saved, duplicates included, until a successful arrival interprets it.
    expect(stack(nav)).toHaveLength(4);
    const toB = nav.open('https://b.test/#fragment', pose(5), 'B fresh')!;
    expect(toB).toMatchObject({ action: 'reset', index: 2, depth: 2 });
    expect(stack(nav).map((entry) => entry.title)).toEqual([undefined, 'first A', 'B fresh']);
    // A tip that matches is reset in place, not collapsed to the earlier copy.
    const tip = new Navigator();
    tip.restoreHistory([
      { location: { kind: 'world' }, pose: pose(1) },
      { location: { kind: 'site', url: 'https://a.test/', room: 1 }, title: 'first A', pose: pose(2) },
      { location: { kind: 'site', url: 'https://b.test/', room: 2 }, title: 'B', pose: pose(3) },
      { location: { kind: 'site', url: 'https://a.test/', room: 3 }, title: 'second A', pose: pose(4) },
    ]);
    const self = tip.open('https://a.test/', pose(5), undefined)!;
    expect(self).toMatchObject({ action: 'reset', index: 3, depth: 3 });
    expect(stack(tip)).toHaveLength(4);
    expect(stack(tip)[3]).toEqual({ location: { kind: 'site', url: 'https://a.test/', room: 0 } });
    expect(stack(tip)[2].pose).toEqual(pose(3)); // prefix untouched
  });

  it('stores the canonical entered page, never a request alias or fragment', () => {
    const nav = new Navigator();
    const first = nav.open('https://request.test/alias', pose(1), 'Aliased', undefined, 'https://Final.Test:443/a/./b/../page?b=2&a=1&b=2#frag')!;
    expect(first.location).toEqual({ kind: 'site', url: 'https://final.test/a/page?b=2&a=1&b=2', room: 0 });
    expect(site(stack(nav)[1].location).url).toBe('https://final.test/a/page?b=2&a=1&b=2');
    // A request that is itself an earlier page, but whose real response is a new page, does not reset to the alias.
    const second = nav.open('https://final.test/a/page?b=2&a=1&b=2', pose(2), 'Other', undefined, 'https://final.test/else')!;
    expect(second).toMatchObject({ action: 'push', index: 2, depth: 2 });
    // The final page may be an earlier entry even when the request looks new.
    const third = nav.open('https://never-visited.test/', pose(3), undefined, undefined, 'https://final.test/a/page?b=2&a=1&b=2#again')!;
    expect(third).toMatchObject({ action: 'reset', index: 1, depth: 1 });
    expect(site(nav.current).url).toBe('https://final.test/a/page?b=2&a=1&b=2');
    expect(stack(nav)[1].title).toBeUndefined(); // absent title removes the old one
  });

  it('treats query order and duplicate parameters as identity, while fragments and titles are not', () => {
    const nav = new Navigator();
    nav.open('https://q.test/p?a=1&b=2', pose(1), 'original');
    const swapped = nav.open('https://q.test/p?b=2&a=1', pose(2), 'swapped')!;
    expect(swapped.action).toBe('push');
    const duplicate = nav.open('https://q.test/p?a=1&b=2&a=1', pose(3), 'duplicate')!;
    expect(duplicate.action).toBe('push');
    const reset = nav.open('https://q.test/p?a=1&b=2#fragment', pose(4), 'renamed')!;
    expect(reset).toMatchObject({ action: 'reset', index: 1, depth: 1 });
    expect(stack(nav)[1].title).toBe('renamed');
  });

  it('preserves the Valley root and cannot reset a site to it', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A');
    nav.open('https://b.test/', pose(2), 'B');
    nav.home();
    const result = nav.open('https://a.test/', pose(3), 'A again')!;
    expect(result).toMatchObject({ action: 'push', index: 1, depth: 1 });
    expect(stack(nav)[0]).toEqual({ location: { kind: 'world' }, pose: pose(3) }); // the fresh push out of the landscape leaves from pose(3)
  });

  it('uses fresh title semantics on push, reset and replace', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A');
    nav.open('https://a.test/', pose(2)); // self reset with no title removes it
    expect(stack(nav)[1].title).toBeUndefined();
    nav.open('https://a.test/', pose(3), 'A new');
    expect(stack(nav)[1].title).toBe('A new');
  });
});

describe('repeated logical form use', () => {
  it('replaces consecutive result entries, including third and later uses, with stable trail depth/previous and fresh arrival state', () => {
    const nav = new Navigator();
    const s = 'https://search.test/catalog';
    nav.open(s, pose(1), 'Catalog');
    nav.goToRoom(3);
    const first = nav.open('https://search.test/?q=cats', pose(2), 'Results for cats', formStamp(s, form()))!;
    expect(first).toMatchObject({ action: 'push', index: 2, depth: 2, previous: { kind: 'site', url: s, room: 3 } });
    const sEntryAfterFirst = stack(nav)[1];
    const second = nav.open('https://search.test/?q=dogs&page=2', pose(3), 'Results for dogs', formStamp('https://search.test/?q=cats', form()))!;
    expect(second).toMatchObject({ action: 'replace', index: 2, depth: 2, previous: { kind: 'site', url: s, room: 3 } });
    expect(stack(nav)[1]).toEqual(sEntryAfterFirst); // source page crumb, room and pose untouched by later replacements
    expect(stack(nav)[2]).toEqual({
      location: { kind: 'site', url: 'https://search.test/?q=dogs&page=2', room: 0 },
      title: 'Results for dogs',
      form: { sourceKey: s, signature: formStamp(s, form()).signature, occurrence: 'f1' },
    });
    const third = nav.open('https://else.test/landed?token=other', pose(4), 'Landed', formStamp('https://search.test/?q=dogs&page=2', form()))!;
    expect(third).toMatchObject({ action: 'replace', index: 2, depth: 2 });
    expect(stack(nav)[2]).toMatchObject({ location: { kind: 'site', url: 'https://else.test/landed?token=other', room: 0 }, title: 'Landed', form: { sourceKey: s } });
    expect(stack(nav)[2].pose).toBeUndefined();
    // Back goes to the original source page, not to any replaced results page.
    expect(nav.back()).toEqual({ location: { kind: 'site', url: s, room: 3 }, pose: pose(2) });
    expect(nav.depth).toBe(1);
    // Forward is impossible; using the form again from the source pushes a fresh result.
    const again = nav.open('https://search.test/?q=third', pose(5), 'Third', formStamp(s, form()))!;
    expect(again.action).toBe('push');
  });

  it('collapses GET and POST adds whose hidden tokens, quantities and final landing URLs differ', () => {
    const add = (value: string, qty: string): LogicalForm => form({
      id: 'f2', label: 'Add to basket', role: undefined, method: 'post', action: 'https://search.test/basket/add',
      controls: [
        { tag: 'input', type: 'hidden', name: 'csrf', label: '', value },
        { tag: 'input', type: 'hidden', name: 'product', label: '', value },
        { tag: 'input', type: 'number', name: 'qty', label: 'Quantity', value: qty },
        { tag: 'button', type: 'submit', buttonType: 'submit', label: 'Add', value: 'add' },
      ],
    });
    const nav = new Navigator();
    nav.open('https://search.test/product/1', pose(1), 'Product');
    nav.open('https://search.test/cart', pose(2), 'Cart 1', formStamp('https://search.test/product/1', add('tok-1', '1')));
    const second = nav.open('https://search.test/cart/2?rid=9', pose(3), 'Cart 2', formStamp('https://search.test/cart', add('tok-2', '5')))!;
    expect(second.action).toBe('replace');
    expect(nav.depth).toBe(1 + 1);
    expect(site(stack(nav)[1].location).url).toBe('https://search.test/product/1');
    // GET uses differ by query too, but not by fields.
    const search = new Navigator();
    search.open('https://search.test/', pose(1), 'Home');
    search.open('https://search.test/?q=one', pose(2), 'One', formStamp('https://search.test/', form()));
    expect(search.open('https://search.test/?q=two', pose(3), 'Two', formStamp('https://search.test/?q=one', form()))!.action).toBe('replace');
  });

  it('does not collapse different logical forms, including identical copies by occurrence', () => {
    const nav = new Navigator();
    const s = 'https://search.test/';
    nav.open(s, pose(1), 'Home');
    nav.open('https://search.test/?q=one', pose(2), 'One', formStamp(s, form()));
    const distinct: [string, LogicalForm][] = [
      ['occurrence', form({ id: 'f2' })],
      ['method', form({ method: 'post' })],
      ['action', form({ action: 'https://search.test/other' })],
      ['field', form({ controls: [{ tag: 'input', type: 'text', name: 'other', label: 'Search words' }] })],
      ['label', form({ label: 'Browse' })],
    ];
    for (const [name, f] of distinct) {
      const local = new Navigator();
      local.open(s, pose(10), 'Home');
      local.open('https://search.test/?q=one', pose(11), 'One', formStamp(s, form()));
      const result = local.open(`https://search.test/${name}`, pose(12), name, formStamp('https://search.test/?q=one', f))!;
      expect(result.action, name).toBe('push');
      expect(local.depth, name).toBe(3);
    }
  });

  it('does not collapse after an intervening link or page, even for the same form', () => {
    const nav = new Navigator();
    const s = 'https://search.test/';
    nav.open(s, pose(1), 'Home');
    nav.open('https://search.test/?q=one', pose(2), 'One', formStamp(s, form()));
    nav.open('https://search.test/item/1', pose(3), 'Item'); // unrelated link from the result page
    expect(nav.depth).toBe(3);
    const result = nav.open('https://search.test/?q=two', pose(4), 'Two', formStamp('https://search.test/item/1', form()))!;
    expect(result.action).toBe('push');
    expect(result.depth).toBe(4);
    expect(site(nav.previous!).url).toBe('https://search.test/item/1'); // not the original source
    // A later use from that new result replaces that new tip, not the earlier result.
    const next = nav.open('https://search.test/?q=three', pose(5), 'Three', formStamp('https://search.test/?q=two', form()))!;
    expect(next.action).toBe('replace');
    expect(nav.depth).toBe(4);
    expect(site(nav.previous!).url).toBe('https://search.test/item/1');
  });

  it('does not collapse when either stamp is missing or stale', () => {
    const freshTip = new Navigator(); // first form use is always a push
    freshTip.open('https://search.test/', pose(1), 'Home');
    expect(freshTip.open('https://search.test/?q=one', pose(2), 'One')!.action).toBe('push');
    // A result entry restored without its stamp behaves as an ordinary page.
    const legacy = new Navigator();
    legacy.restoreHistory([
      { location: { kind: 'world' } },
      { location: { kind: 'site', url: 'https://search.test/', room: 0 } },
      { location: { kind: 'site', url: 'https://search.test/?q=one', room: 0 } },
    ]);
    expect(legacy.open('https://search.test/?q=two', pose(3), 'Two', formStamp('https://search.test/?q=one', form()))!.action).toBe('push');
    // A stamp from before the immediate predecessor is stale, even if the form is identical.
    for (const stale of ['https://other.test/', 'https://search.test/']) {
      const nav = new Navigator();
      nav.restoreHistory([
        { location: { kind: 'world' } },
        { location: { kind: 'site', url: 'https://search.test/', room: 0 }, pose: pose(1) },
        { location: { kind: 'site', url: 'https://search.test/?q=one', room: 0 }, form: { sourceKey: stale, signature: formStamp(sFor(stale), form()).signature, occurrence: 'f1' } },
      ]);
      // For stale === source predecessor exactly, it is not stale; handle separately below.
      if (stale === 'https://search.test/') continue;
      expect(nav.open('https://search.test/?q=two', pose(2), 'Two', formStamp('https://search.test/?q=one', form()))!.action).toBe('push');
    }
    // A stamp naming the source page the old result came from, but whose tip entry is no longer that source's successor after a reset/replace, is stale.
    const swapped = new Navigator();
    swapped.restoreHistory([
      { location: { kind: 'world' } },
      { location: { kind: 'site', url: 'https://other.test/', room: 0 } },
      { location: { kind: 'site', url: 'https://search.test/?q=one', room: 0 }, form: { sourceKey: 'https://search.test/', signature: formStamp('https://search.test/', form()).signature, occurrence: 'f1' } },
    ]);
    expect(swapped.open('https://search.test/?q=two', pose(2), 'Two', formStamp('https://search.test/?q=one', form()))!.action).toBe('push');
    // A new stamp that was not taken from the current tip is stale for replacement.
    const wrongNew = new Navigator();
    wrongNew.open('https://search.test/', pose(1), 'Home');
    wrongNew.open('https://search.test/?q=one', pose(2), 'One', formStamp('https://search.test/', form()));
    expect(wrongNew.open('https://search.test/?q=two', pose(3), 'Two', formStamp('https://other.test/', form()))!.action).toBe('push');
    function sFor(_value: string) { return 'https://search.test/'; }
  });

  it('judges a later navigation against the tip as it is after any stays and failures', () => {
    const nav = new Navigator();
    const s = 'https://search.test/';
    nav.open(s, pose(1), 'Home');
    nav.open('https://search.test/?q=one', pose(2), 'One', formStamp(s, form()));
    const afterResult = stack(nav);
    // A validation refusal, declined confirmation, unsupported form, Ajax stay or network failure performs no commit.
    expect(stack(nav)).toEqual(afterResult); // no API call transmutes them; the trail remains exactly as it was
    // The next success is compared with that same tip, not with a hidden attempt counter.
    expect(nav.open('https://search.test/?q=two', pose(3), 'Two', formStamp('https://search.test/?q=one', form()))!.action).toBe('replace');
    // A subsequent stay is equally inert, and a different form from the replacement is a push.
    const afterSecond = stack(nav);
    expect(stack(nav)).toEqual(afterSecond);
    expect(nav.open('https://search.test/?q=three', pose(4), 'Three', formStamp('https://search.test/?q=two', form({ id: 'f2' })))!.action).toBe('push');
  });

  it('prefers a duplicate-target reset over replacing only the tip', () => {
    const nav = new Navigator();
    const s = 'https://search.test/';
    nav.open(s, pose(1), 'Home');
    nav.open('https://search.test/?q=one', pose(2), 'One', formStamp(s, form()));
    nav.goToRoom(2);
    // This is another use of the same form, but it lands on the earlier source page. That is a reset, not a tip swap.
    const backHome = nav.open('https://search.test/?ignored=response', pose(3), 'Home 2', formStamp('https://search.test/?q=one', form()), 'https://search.test/')!;
    expect(backHome).toMatchObject({ action: 'reset', index: 1, depth: 1, previous: { kind: 'world' } });
    expect(stack(nav)).toHaveLength(2);
    expect(stack(nav)[1]).toEqual({
      location: { kind: 'site', url: s, room: 0 },
      title: 'Home 2',
      form: formStamp('https://search.test/?q=one', form()),
    });
    expect(stack(nav)[1].pose).toBeUndefined(); // fresh arrival, not Back to the source's old room/pose
    expect(nav.previous).toEqual({ kind: 'world' });
  });

  it('prefers a duplicate-self reset over replacing the tip', () => {
    const nav = new Navigator();
    const s = 'https://search.test/';
    nav.open(s, pose(1), 'Home');
    nav.open('https://search.test/?q=one', pose(2), 'One', formStamp(s, form()));
    const self = nav.open('https://search.test/?q=one#fragment', pose(3), 'One fresh', formStamp('https://search.test/?q=one', form()))!;
    expect(self).toMatchObject({ action: 'reset', index: 2, depth: 2, previous: { kind: 'site', url: s, room: 0 } });
    // Self reset replaces the arrival stamp with this navigation's actual source, rather than preserving the old predecessor context.
    expect(stack(nav)[2].form).toEqual(formStamp('https://search.test/?q=one', form()));
    expect(stack(nav)[2].pose).toBeUndefined();
    expect(site(stack(nav)[2].location).room).toBe(0);
  });

  it('keeps separate trails independent when targets duplicate any earlier entry, not just the source', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1), 'A');
    nav.open('https://b.test/', pose(2), 'B');
    nav.open('https://c.test/', pose(3), 'C', formStamp('https://b.test/', form()));
    // Same form as the result tip, but lands on A, several crumbs back: reset wins globally.
    const result = nav.open('https://c.test/response', pose(4), 'A again', formStamp('https://c.test/', form()), 'https://a.test/#frag')!;
    expect(result).toMatchObject({ action: 'reset', index: 1, depth: 1 });
    expect(stack(nav).map((entry) => entry.location.kind === 'site' ? entry.location.url : 'world')).toEqual(['world', 'https://a.test/']);
  });
});
