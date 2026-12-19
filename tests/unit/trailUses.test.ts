import { describe, expect, it } from 'vitest';
import { captureTrailUse, resolveTrailUse, type TrailUseContext } from '../../src/app/trailUses';
import type { TrailLocation } from '../../src/app/historyTrail';
import type { FormBlock, SiteModel } from '../../src/site/model';

const site = (url: string, room = 0): TrailLocation => ({ kind: 'site', url, room });
const block = (overrides: Partial<FormBlock> = {}): FormBlock => ({
  kind: 'form', id: 'f1', key: 'f1', label: 'Search', role: 'search', action: '/search', method: 'get', enctype: 'application/x-www-form-urlencoded',
  noValidate: false, fieldsets: [], controls: [
    { id: 'q', tag: 'input', type: 'search', name: 'q', label: 'Search', value: 'cats', checked: false, disabled: false, readOnly: false, required: false, visible: true, options: [] },
    { id: 'hidden', tag: 'input', type: 'hidden', name: 'csrf', label: '', value: 'secret-token', checked: false, disabled: false, readOnly: false, required: false, visible: false },
    { id: 'go', tag: 'button', type: 'submit', buttonType: 'submit', name: 'go', label: 'Go', value: 'sent', checked: false, disabled: false, readOnly: false, required: false, visible: true },
  ],
  ...overrides,
} as FormBlock);
const model = (forms: FormBlock[] = [block()]): Pick<SiteModel, 'blocks'> => ({ blocks: forms });
const building = (url = 'https://shop.test/page', formsModel: Pick<SiteModel, 'blocks'> = model()) => ({ url, formsModel });
const ctx = (b = building(), controller: unknown = { c: 1 }, revision = 7, tip: TrailLocation | null = site('https://shop.test/page'), formId = 'f1') => ({ b, controller, revision, tip, formId });

describe('captureTrailUse', () => {
  it('captures the logical form against the trail tip, canonicalizing its source, never submission values or the response', () => {
    const { b, controller, revision, tip } = ctx(building('https://shop.test/page?ignored=building'), { c: 1 }, 3, site('https://shop.test/page/../page?b=2&a=1#fragment'));
    const first = captureTrailUse(b, controller, revision, tip, 'f1');
    const secondBlock = block({ controls: [
      { ...block().controls[0], value: 'dogs' },
      { ...block().controls[1], value: 'different-token' },
      { ...block().controls[2], value: 'other-button-value' },
    ] });
    const second = captureTrailUse(building('https://shop.test/page?ignored=other', model([secondBlock])), controller, revision, site('https://shop.test/page?b=2&a=1#other'), 'f1');
    expect(first.intended).toBe(true);
    expect(first.stamp?.sourceKey).toBe('https://shop.test/page?b=2&a=1');
    expect(second.stamp).toEqual(first.stamp);
    expect(JSON.stringify(first.stamp)).not.toContain('cats');
    expect(JSON.stringify(first.stamp)).not.toContain('secret-token');
  });

  it('uses occurrence and authored form structure, while submitter buttons do not distinguish a form', () => {
    const { b, controller, revision, tip } = ctx();
    const stamp = (f: FormBlock) => captureTrailUse({ ...b, formsModel: model([f]) }, controller, revision, tip, 'f1').stamp?.signature;
    const base = block();
    const addButton = block({ controls: [...base.controls, { ...base.controls[2], id: 'go2', label: 'Search again', value: 'second' }] });
    expect(stamp(addButton)).not.toBe(stamp(base)); // authored controls still matter; submitter overrides are ignored by historyTrail itself
    expect(stamp(block({ id: 'f2', key: 'f2' }))).not.toBe(stamp(base));
    expect(stamp(block({ action: '/other' }))).not.toBe(stamp(base));
    expect(stamp(block({ method: 'post' }))).not.toBe(stamp(base));
    expect(stamp(block({ enctype: 'text/plain' }))).not.toBe(stamp(base));
    expect(stamp(block({ label: 'Find' }))).not.toBe(stamp(base));
    expect(stamp(block({ controls: [{ ...base.controls[0], name: 'query' }, base.controls[1], base.controls[2]] }))).not.toBe(stamp(base));
    expect(stamp(block({ controls: [{ ...base.controls[0], label: 'Keywords' }, base.controls[1], base.controls[2]] }))).not.toBe(stamp(base));
    expect(stamp(block({ controls: [base.controls[0], { ...base.controls[1], name: 'token' }, base.controls[2]] }))).not.toBe(stamp(base));
    expect(stamp(block({ controls: [base.controls[0], base.controls[1], { ...base.controls[2], buttonType: 'button' }] }))).not.toBe(stamp(base));
    const withOptions = block({ controls: [{ ...base.controls[0], tag: 'select', type: 'select-one', options: [{ value: 'a', label: 'A', selected: true, disabled: false }] }, base.controls[1], base.controls[2]] });
    const changedSelection = block({ controls: [{ ...withOptions.controls[0], value: 'b', options: [{ value: 'a', label: 'A', selected: false, disabled: false }] }, base.controls[1], base.controls[2]] });
    expect(stamp(withOptions)).toBe(stamp(changedSelection));
    const changedOptions = block({ controls: [{ ...withOptions.controls[0], options: [{ value: 'b', label: 'B', selected: true, disabled: false }] }, base.controls[1], base.controls[2]] });
    expect(stamp(withOptions)).not.toBe(stamp(changedOptions));
  });

  it('GET action queries are not structure, but POST action queries are', () => {
    const { b, controller, revision, tip } = ctx();
    const stamp = (f: FormBlock) => captureTrailUse({ ...b, formsModel: model([f]) }, controller, revision, tip, 'f1').stamp?.signature;
    expect(stamp(block({ action: '/search?tracking=1', method: 'get' }))).toBe(stamp(block({ action: '/search?tracking=2', method: 'get' })));
    expect(stamp(block({ action: '/search?tracking=1', method: 'post' }))).not.toBe(stamp(block({ action: '/search?tracking=2', method: 'post' })));
  });

  it('fails closed with no tip, non-site tip, missing/absent/wrong form id, or a non-form block with that id', () => {
    const { b, controller, revision } = ctx();
    for (const tip of [null, { kind: 'world' as const }]) {
      const c = captureTrailUse(b, controller, revision, tip, 'f1');
      expect(c).toMatchObject({ intended: false, tipKey: null });
      expect(c.stamp).toBeUndefined();
    }
    for (const formId of [undefined, '', 'missing']) {
      const c = captureTrailUse(b, controller, revision, { kind: 'site', url: 'https://shop.test/page', room: 0 }, formId);
      expect(c.intended).toBe(false);
      expect(c.stamp).toBeUndefined();
    }
    const notForm = { ...b, formsModel: { blocks: [{ kind: 'paragraph', id: 'f1' } as never] } };
    expect(captureTrailUse(notForm, controller, revision, { kind: 'site', url: 'https://shop.test/page', room: 0 }, 'f1').intended).toBe(false);
  });

  it('turns malformed form-reading/stamp failures into no opportunity to replace, not an exception', () => {
    const throwingBlocks = { get blocks(): never { throw new Error('broken model'); } };
    const c = captureTrailUse({ url: 'https://shop.test/page', formsModel: throwingBlocks }, { c: 1 }, 1, { kind: 'site', url: 'https://shop.test/page', room: 0 }, 'f1');
    expect(c).toMatchObject({ intended: false });
    expect(c.stamp).toBeUndefined();
    // A block that throws while read still cannot escape capture.
    const hostile = new Proxy(block(), { get(target, prop) { if (prop === 'method') throw new Error('hostile'); return Reflect.get(target, prop); } });
    const d = captureTrailUse({ url: 'https://shop.test/page', formsModel: model([hostile]) }, { c: 1 }, 1, { kind: 'site', url: 'https://shop.test/page', room: 0 }, 'f1');
    expect(d).toMatchObject({ intended: true });
    expect(d.stamp).toBeUndefined();
  });
});

describe('resolveTrailUse', () => {
  const setup = (overrides: Partial<TrailUseContext> = {}): { use: TrailUseContext; b: ReturnType<typeof building>; controller: object } => {
    const b = building(); const controller = { c: 1 };
    const use = { ...captureTrailUse(b, controller, 7, site('https://shop.test/page'), 'f1'), ...overrides };
    return { use, b, controller };
  };

  it('returns a fresh equal stamp only while building, controller, trail revision and tip all match', () => {
    const { use, b, controller } = setup();
    const resolved = resolveTrailUse(use, b, controller, 7, site('https://shop.test/page#different', 4))!; // fragment is not page identity
    expect(resolved).toEqual(use.stamp);
    expect(resolved).not.toBe(use.stamp);
    expect(resolved.sourceKey).toBe('https://shop.test/page');
  });

  it.each([
    ['rebuilt same-address building', (s: ReturnType<typeof setup>) => ({ b: building(s.b.url, s.b.formsModel), controller: s.controller, revision: 7, tip: site('https://shop.test/page') })],
    ['different controller/teardown', (s: ReturnType<typeof setup>) => ({ b: s.b, controller: { c: 2 }, revision: 7, tip: site('https://shop.test/page') })],
    ['trail mutation/revision', (s: ReturnType<typeof setup>) => ({ b: s.b, controller: s.controller, revision: 8, tip: site('https://shop.test/page') })],
    ['tip navigated elsewhere', (s: ReturnType<typeof setup>) => ({ b: s.b, controller: s.controller, revision: 7, tip: site('https://shop.test/other') })],
    ['tip query differs', (s: ReturnType<typeof setup>) => ({ b: s.b, controller: s.controller, revision: 7, tip: site('https://shop.test/page?x=1') })],
    ['tip back to landscape', (s: ReturnType<typeof setup>) => ({ b: s.b, controller: s.controller, revision: 7, tip: { kind: 'world' as const } })],
    ['tip unavailable', (s: ReturnType<typeof setup>) => ({ b: s.b, controller: s.controller, revision: 7, tip: null })],
    ['building gone', (s: ReturnType<typeof setup>) => ({ b: null, controller: s.controller, revision: 7, tip: site('https://shop.test/page') })],
  ] as const)('refuses stale stamps when %s', (_label, arrange) => {
    const s = setup(); const a = arrange(s);
    expect(resolveTrailUse(s.use, a.b, a.controller, a.revision, a.tip)).toBeUndefined();
  });

  it('refuses absent contexts, absent stamps and already-consumed intent without throwing', () => {
    const { b, controller } = setup();
    expect(resolveTrailUse(undefined, b, controller, 7, site('https://shop.test/page'))).toBeUndefined();
    expect(resolveTrailUse({ building: b, controller, revision: 7, tipKey: 'https://shop.test/page', intended: true }, b, controller, 7, site('https://shop.test/page'))).toBeUndefined();
  });

  it('two pending uses cannot make the later trail match an older stamp once the newer one commits', () => {
    // First use from results r1, then another page intervenes, then first completion must not collapse onto it.
    const b1 = { ...building('https://shop.test/r1'), formsModel: model([block()]) }; const controller = { c: 1 };
    const first = captureTrailUse(b1, controller, 4, site('https://shop.test/r1'), 'f1');
    const second = captureTrailUse(b1, controller, 5, site('https://shop.test/r2'), 'f1'); // revision/tip after first arrival
    expect(resolveTrailUse(first, b1, controller, 5, site('https://shop.test/r2'))).toBeUndefined();
    expect(resolveTrailUse(second, b1, controller, 5, site('https://shop.test/r2'))?.sourceKey).toBe('https://shop.test/r2');
  });

  it('stamps from reset/replaced trails remain facts, not authorization across a different predecessor', () => {
    const b = building('https://shop.test/r1');
    const use = captureTrailUse(b, { c: 1 }, 2, site('https://shop.test/r1'), 'f1');
    // Same page but new trail revision after a reset, even if tip looks identical: fail closed.
    expect(resolveTrailUse(use, b, { c: 1 }, 3, site('https://shop.test/r1'))).toBeUndefined();
  });
});

describe('trailUses branch edges', () => {
  it('preserves a missing occurrence through capture and resolve, including resolve copies that omit it', () => {
    const b = building('https://shop.test/page', model([block({ id: undefined, key: undefined })])); const controller = { c: 1 }; const tip: TrailLocation = { kind: 'site', url: 'https://shop.test/page', room: 0 };
    const use = captureTrailUse(b, controller, 1, tip, 'f1'); // id absent: cannot find by f1, so no stamp
    expect(use.intended).toBe(false);
    // Same block found by its key is also impossible when both absent; instead exercise stamp occurrence omission through a stamped entry directly.
    const stamped = captureTrailUse(building('https://shop.test/page', model([block({ id: 'f9', key: undefined })])), controller, 1, tip, 'f9');
    expect(stamped.stamp?.occurrence).toBe('f9');
    const noOcc = { ...stamped, stamp: { sourceKey: stamped.stamp!.sourceKey, signature: stamped.stamp!.signature } };
    const resolved = resolveTrailUse(noOcc, stamped.building, controller, 1, tip)!;
    expect(resolved).toEqual(noOcc.stamp); expect('occurrence' in resolved).toBe(false);
  });

  it('uses tip fragment-insensitive canonical keys but distinguishes query order and repeated values', () => {
    const b = building(); const controller = { c: 1 };
    const a = captureTrailUse(b, controller, 1, { kind: 'site', url: 'https://shop.test/p?a=1&b=2&a=1#f', room: 0 }, 'f1');
    const reordered = captureTrailUse(b, controller, 1, { kind: 'site', url: 'https://shop.test/p?b=2&a=1&a=1#g', room: 0 }, 'f1');
    const once = captureTrailUse(b, controller, 1, { kind: 'site', url: 'https://shop.test/p?a=1&b=2', room: 0 }, 'f1');
    expect(a.tipKey).toBe('https://shop.test/p?a=1&b=2&a=1');
    expect(reordered.tipKey).not.toBe(a.tipKey); // order kept, not sorted
    expect(once.tipKey).not.toBe(a.tipKey); // duplicate query value kept
    // Resolve must use the current tip's exact canonical key, not merely the same path.
    expect(resolveTrailUse(a, b, controller, 1, { kind: 'site', url: 'https://shop.test/p?a=1&b=2&a=1#other', room: 9 })?.sourceKey).toBe(a.tipKey);
    expect(resolveTrailUse(a, b, controller, 1, { kind: 'site', url: 'https://shop.test/p?b=2&a=1&a=1', room: 0 })).toBeUndefined();
  });

  it('missing occurrence in a stored stamp is a valid distinct absence, not a wildcard against occurrence-bearing forms', () => {
    const b = building(); const controller = { c: 1 }; const tip: TrailLocation = { kind: 'site', url: 'https://shop.test/page', room: 0 };
    const withOccurrence = captureTrailUse(b, controller, 1, tip, 'f1');
    const without = { ...withOccurrence, stamp: { sourceKey: withOccurrence.stamp!.sourceKey, signature: withOccurrence.stamp!.signature } };
    expect(resolveTrailUse(without, b, controller, 1, tip)?.occurrence).toBeUndefined(); // resolves, caller module compares absence strictly
    expect(resolveTrailUse(withOccurrence, b, controller, 1, tip)?.occurrence).toBe('f1');
  });
});
