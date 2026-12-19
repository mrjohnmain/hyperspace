import { describe, expect, it } from 'vitest';
import {
  canonicalPageKey,
  cloneTrailEntry,
  formStamp,
  logicalFormSignature,
  sanitizeFormStamp,
  planTrailCommit,
  type LogicalForm,
  type TrailEntry,
} from '../../src/app/historyTrail';

const searchForm = (overrides: Partial<LogicalForm> = {}): LogicalForm => ({
  id: 'f1',
  label: 'Search',
  role: 'search',
  action: 'https://shop.test/search',
  method: 'get',
  enctype: 'application/x-www-form-urlencoded',
  fieldsets: [{ id: 'fs1', legend: 'Catalog', disabled: false }],
  controls: [
    { tag: 'input', type: 'search', name: 'q', label: 'Search words', fieldset: 'fs1', value: 'cats' },
    { tag: 'input', type: 'hidden', name: 'csrf', label: '', value: 'token-one', visible: false } as never,
    { tag: 'button', type: 'submit', buttonType: 'submit', label: 'Go', value: 'go' },
  ],
  ...overrides,
});

describe('page identity', () => {
  it('drops only the fragment and uses URL href normalisation', () => {
    expect(canonicalPageKey(' HTTPS://WWW.Shop.Test:443/a/./b/../c?b=2&a=1#frag '.trim())).toBe('https://www.shop.test/a/c?b=2&a=1');
    expect(canonicalPageKey('https://shop.test/p?b=2&a=1&b=2')).toBe('https://shop.test/p?b=2&a=1&b=2');
    expect(canonicalPageKey('https://shop.test/p?b=2&a=1')).not.toBe(canonicalPageKey('https://shop.test/p?a=1&b=2'));
    expect(canonicalPageKey('https://shop.test/p?b=2')).not.toBe(canonicalPageKey('https://shop.test/p?b=2&b=2'));
    expect(canonicalPageKey('not a url')).toBe('not a url');
  });
});

describe('logical form stamps', () => {
  it('ignores submitted values, hidden token values and response-independent state', () => {
    const a = searchForm();
    const b = searchForm({
      controls: [
        { tag: 'input', type: 'search', name: 'q', label: 'Search words', fieldset: 'fs1', value: 'dogs', required: true } as never,
        { tag: 'input', type: 'hidden', name: 'csrf', label: '', value: 'token-two', disabled: true } as never,
        { tag: 'button', type: 'submit', buttonType: 'submit', label: 'Go', value: 'other', formAction: 'https://else.test/', formMethod: 'post' } as never,
      ],
    });
    expect(logicalFormSignature(b, 'https://shop.test/catalog')).toBe(logicalFormSignature(a, 'https://shop.test/catalog'));
  });

  it('does not depend on the final response page', () => {
    // formStamp has no response parameter; using two different source pages is not the same claim. This pins
    // that the target of submission is not smuggled in by building a stamp differently per landing page.
    const form = searchForm({ method: 'post', action: 'https://shop.test/cart/add' });
    const stamp = formStamp('https://shop.test/product/1', form);
    expect(stamp.sourceKey).toBe('https://shop.test/product/1');
    expect(stamp.signature).toBe(logicalFormSignature(form, 'https://shop.test/product/1'));
    expect(JSON.stringify(stamp)).not.toContain('response');
  });

  it('treats submitter overrides as uses, not as a different authored form', () => {
    const a = searchForm({
      controls: [
        { tag: 'button', type: 'submit', buttonType: 'submit', name: 'intent', label: 'Add', value: 'one', formAction: 'https://shop.test/add', formMethod: 'post' } as never,
      ],
    });
    const b = searchForm({
      controls: [
        { tag: 'button', type: 'submit', buttonType: 'submit', name: 'intent', label: 'Add', value: 'two', formAction: 'https://other.test/add', formMethod: 'dialog', formTarget: '_blank' } as never,
      ],
    });
    expect(logicalFormSignature(a, 'https://shop.test/p')).toBe(logicalFormSignature(b, 'https://shop.test/p'));
  });

  it('collapses differing identities of one add form but not a review form', () => {
    const add1 = searchForm({
      id: 'f2', label: 'Add to basket', method: 'post', action: 'https://shop.test/basket/add',
      controls: [
        { tag: 'input', type: 'hidden', name: 'product', value: '111' },
        { tag: 'input', type: 'hidden', name: 'csrf', value: 'tok-a' },
        { tag: 'input', type: 'number', name: 'qty', label: 'Quantity', value: '1' },
        { tag: 'button', type: 'submit', buttonType: 'submit', label: 'Add', value: 'add' },
      ],
    });
    const add2 = searchForm({
      id: 'f2', label: 'Add to basket', method: 'post', action: 'https://shop.test/basket/add',
      controls: [
        { tag: 'input', type: 'hidden', name: 'product', value: '222' },
        { tag: 'input', type: 'hidden', name: 'csrf', value: 'tok-b' },
        { tag: 'input', type: 'number', name: 'qty', label: 'Quantity', value: '9' },
        { tag: 'button', type: 'submit', buttonType: 'submit', label: 'Add', value: 'add' },
      ],
    });
    const review = searchForm({
      id: 'f3', label: 'Product review', method: 'post', action: 'https://shop.test/product/review',
      controls: [
        { tag: 'textarea', type: 'textarea', name: 'body', label: 'Your review', value: 'good' },
        { tag: 'button', type: 'submit', buttonType: 'submit', label: 'Review', value: 'review' },
      ],
    });
    expect(formStamp('https://shop.test/p/1', add1).signature).toBe(formStamp('https://shop.test/p/1', add2).signature);
    expect(formStamp('https://shop.test/p/1', add1).signature).not.toBe(formStamp('https://shop.test/p/1', review).signature);
  });

  it('distinguishes method, action, fields, labels, options and occurrence', () => {
    const base = searchForm();
    const sign = (form: LogicalForm) => logicalFormSignature(form, 'https://shop.test/catalog');
    expect(sign(base)).not.toBe(sign(searchForm({ method: 'post' })));
    expect(sign(base)).not.toBe(sign(searchForm({ action: 'https://shop.test/other' })));
    expect(sign(base)).not.toBe(sign(searchForm({ label: 'Browse' })));
    expect(sign(base)).not.toBe(sign(searchForm({ id: 'f2' }))); // same everything, second copy on the page
    expect(sign(base)).not.toBe(sign(searchForm({ role: 'form' })));
    expect(sign(base)).not.toBe(sign(searchForm({ enctype: 'multipart/form-data' })));
    expect(sign(base)).not.toBe(sign(searchForm({ fieldsets: [{ id: 'fs1', legend: 'Other', disabled: false }] })));
    expect(sign(base)).not.toBe(sign(searchForm({ controls: [{ tag: 'input', type: 'text', name: 'q', label: 'Search words', fieldset: 'fs1' }] }))); // fewer controls
    expect(sign(base)).not.toBe(sign(searchForm({ controls: [
      { tag: 'input', type: 'search', name: 'query', label: 'Search words', fieldset: 'fs1' },
      ...(base.controls ?? []).slice(1),
    ] }))); // renamed field
    expect(sign(base)).not.toBe(sign(searchForm({ controls: [
      { tag: 'input', type: 'search', name: 'q', label: 'Find', fieldset: 'fs1' },
      ...(base.controls ?? []).slice(1),
    ] }))); // relabelled field
    expect(sign(base)).not.toBe(sign(searchForm({ controls: [
      { tag: 'input', type: 'search', name: 'q', label: 'Search words', fieldset: 'fs1' },
      { tag: 'select', type: 'select-one', name: 'sort', label: 'Sort', options: [{ value: 'new', label: 'Newest', selected: false, disabled: false }] },
    ] }))); // added field
  });

  it('includes option labels and values but not which option is selected', () => {
    const withOptions = (selected: string, value = 'new') => searchForm({ controls: [{
      tag: 'select', type: 'select-one', name: 'sort', label: 'Sort',
      options: [
        { value, label: 'Newest', selected: selected === value, disabled: false },
        { value: 'old', label: 'Oldest', selected: selected === 'old', disabled: false },
      ],
    }] });
    expect(logicalFormSignature(withOptions('new'), 'https://shop.test/')).toBe(logicalFormSignature(withOptions('old'), 'https://shop.test/'));
    expect(logicalFormSignature(withOptions('new'), 'https://shop.test/')).not.toBe(logicalFormSignature(withOptions('new', 'fresh'), 'https://shop.test/'));
  });

  it('distinguishes field order', () => {
    const one = searchForm({ controls: [
      { tag: 'input', type: 'text', name: 'a', label: 'A' },
      { tag: 'input', type: 'text', name: 'b', label: 'B' },
    ] });
    const two = searchForm({ controls: [
      { tag: 'input', type: 'text', name: 'b', label: 'B' },
      { tag: 'input', type: 'text', name: 'a', label: 'A' },
    ] });
    expect(logicalFormSignature(one, 'https://shop.test/')).not.toBe(logicalFormSignature(two, 'https://shop.test/'));
  });

  it('normalises GET action queries away and preserves POST action queries', () => {
    const get1 = searchForm({ action: 'https://shop.test/search?audience=all' });
    const get2 = searchForm({ action: 'https://shop.test/search?audience=none' });
    expect(logicalFormSignature(get1, 'https://shop.test/')).toBe(logicalFormSignature(get2, 'https://shop.test/'));
    const post1 = searchForm({ method: 'post', action: 'https://shop.test/search?audience=all&sort=new&sort=old' });
    const post2 = searchForm({ method: 'post', action: 'https://shop.test/search?audience=all&sort=old&sort=new' });
    const post3 = searchForm({ method: 'post', action: 'https://shop.test/search?audience=other&sort=new&sort=old' });
    expect(logicalFormSignature(post1, 'https://shop.test/')).not.toBe(logicalFormSignature(post2, 'https://shop.test/'));
    expect(logicalFormSignature(post1, 'https://shop.test/')).not.toBe(logicalFormSignature(post3, 'https://shop.test/'));
  });

  it('resolves relative actions and drops fragments on both methods', () => {
    const get = searchForm({ action: './search#results' });
    expect(logicalFormSignature(get, 'https://shop.test/catalog/page')).toBe(logicalFormSignature(searchForm({ action: 'https://shop.test/catalog/search' }), 'https://shop.test/catalog/page'));
    const post = searchForm({ method: 'post', action: '/cart/add#items' });
    expect(logicalFormSignature(post, 'https://shop.test/p')).toBe(logicalFormSignature(searchForm({ method: 'post', action: 'https://shop.test/cart/add' }), 'https://shop.test/p'));
  });

  it('accepts missing collections without throwing', () => {
    expect(() => logicalFormSignature({ action: 'https://shop.test/' }, 'https://shop.test/')).not.toThrow();
  });
});

describe('stamp sanitising', () => {
  it('round-trips an ordinary stamp and canonicalises its source', () => {
    expect(sanitizeFormStamp({ sourceKey: 'https://Shop.Test:443/p#frag', signature: ' fs1-abc ', occurrence: ' f3 ', extra: 'ignored' }))
      .toEqual({ sourceKey: 'https://shop.test/p', signature: 'fs1-abc', occurrence: 'f3' });
  });

  it.each([
    null, undefined, 0, 1, 'stamp', [], true,
    { signature: 'fs1-x' },
    { sourceKey: 'https://shop.test/' },
    { sourceKey: '', signature: 'fs1-x' },
    { sourceKey: 'https://shop.test/', signature: '' },
    { sourceKey: 'https://shop.test/', signature: '   ' },
    { sourceKey: 'x'.repeat(4097), signature: 'fs1-x' },
    { sourceKey: 'https://shop.test/', signature: 'x'.repeat(513) },
    { sourceKey: 'https://shop.test/', signature: 'fs1-x', occurrence: 'x'.repeat(129) },
    { sourceKey: 'https://shop.test/', signature: 'fs1-x', occurrence: 2 },
    { sourceKey: 3, signature: 'fs1-x' },
  ])('drops malformed stamp %j without throwing', (value) => {
    expect(sanitizeFormStamp(value)).toBeUndefined();
  });

  it('accepts the limits exactly and handles a throwing object', () => {
    expect(sanitizeFormStamp({ sourceKey: `https://shop.test/${'a'.repeat(2048 - 'https://shop.test/'.length)}`, signature: 'x'.repeat(256), occurrence: 'o'.repeat(128) })).toBeDefined();
    const throwing = {};
    Object.defineProperty(throwing, 'sourceKey', { get() { throw new Error('nope'); } });
    expect(sanitizeFormStamp(throwing)).toBeUndefined();
  });
});

describe('entry cloning', () => {
  it('deep copies locations, poses and stamps', () => {
    const original: TrailEntry = {
      location: { kind: 'site', url: 'https://shop.test/', room: 2 },
      title: 'Shop',
      pose: { x: 1, z: 2, yaw: 3 },
      form: { sourceKey: 'https://shop.test/', signature: 'fs1-x', occurrence: 'f1' },
    };
    const copy = cloneTrailEntry(original);
    expect(copy).toEqual(original);
    expect(copy.location).not.toBe(original.location);
    expect(copy.pose).not.toBe(original.pose);
    expect(copy.form).not.toBe(original.form);
  });

  it('drops stamps on world entries and invalid stamps elsewhere', () => {
    expect(cloneTrailEntry({ location: { kind: 'world' }, form: { sourceKey: 'https://shop.test/', signature: 'fs1-x' } }).form).toBeUndefined();
    expect(cloneTrailEntry({ location: { kind: 'site', url: 'https://shop.test/', room: 0 }, form: { sourceKey: 'https://shop.test/', signature: 'x'.repeat(257) } }).form).toBeUndefined();
  });
});

describe('planTrailCommit contract', () => {
  it('rejects a trail that does not start at the landscape and an empty entered page', () => {
    expect(planTrailCommit([], { enteredUrl: 'https://a.test/' })).toBeNull();
    expect(planTrailCommit([{ location: { kind: 'site', url: 'https://a.test/', room: 0 } }], { enteredUrl: 'https://b.test/' })).toBeNull();
    expect(planTrailCommit([{ location: { kind: 'world' } }], {})).toBeNull();
    expect(planTrailCommit([{ location: { kind: 'world' } }], { enteredUrl: '' }, 'replacement')).toBeNull();
  });

  it('rejects a replacement at the landscape, preserving the Valley', () => {
    expect(planTrailCommit([{ location: { kind: 'world' } }], { enteredUrl: 'https://a.test/' }, 'replacement')).toBeNull();
  });

  it('uses enteredUrl over requestedUrl, and requestedUrl as fallback', () => {
    const start: TrailEntry[] = [{ location: { kind: 'world' } }];
    const final = planTrailCommit(start, { requestedUrl: 'https://requested.test/', enteredUrl: 'https://final.test/page#frag' })!;
    expect(final.location).toEqual({ kind: 'site', url: 'https://final.test/page', room: 0 });
    const fallback = planTrailCommit(start, { requestedUrl: 'https://requested.test/#frag' })!;
    expect(fallback.location).toEqual({ kind: 'site', url: 'https://requested.test/', room: 0 });
  });
});
