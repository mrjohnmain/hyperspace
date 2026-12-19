import { describe, expect, it } from 'vitest';
import {
  cloneTrailEntry,
  logicalFormSignature,
  planTrailCommit,
  sanitizeFormStamp,
  formStamp,
  type LogicalForm,
  type TrailEntry,
} from '../../src/app/historyTrail';

const form = (overrides: Partial<LogicalForm> = {}): LogicalForm => ({
  id: 'f1', label: 'Search', action: '/search', method: 'get',
  enctype: 'application/x-www-form-urlencoded', fieldsets: [], controls: [],
  ...overrides,
});

describe('signature edge shapes', () => {
  it('handles absent action, method and controls, and an empty method', () => {
    expect(() => logicalFormSignature({}, 'https://shop.test/')).not.toThrow();
    expect(logicalFormSignature({ method: '' as never, action: '/search' }, 'https://shop.test/'))
      .toBe(logicalFormSignature({ method: 'get', action: '/search' }, 'https://shop.test/'));
  });

  it('handles an invalid action with and without a base, for GET and POST', () => {
    expect(() => logicalFormSignature({ method: 'get', action: '::::' })).not.toThrow();
    expect(() => logicalFormSignature({ method: 'post', action: '::::' })).not.toThrow();
    // A relative action uses the page it is declared on; an absolute action does not need one.
    expect(logicalFormSignature(form({ action: './search' }), 'https://shop.test/catalog/page'))
      .toBe(logicalFormSignature(form({ action: 'https://shop.test/catalog/search' })));
    // Dialog forms have no submission navigation, but still have an authored target.
    expect(logicalFormSignature(form({ method: 'dialog', action: '/search?q=secret' }), 'https://shop.test/'))
      .toBe(logicalFormSignature(form({ method: 'dialog', action: '/search' }), 'https://shop.test/'));
  });

  it('tolerates controls whose fieldset is not declared, and fieldsets identified by key', () => {
    const missing = form({ controls: [{ tag: 'input', type: 'text', name: 'q', label: 'Q', fieldset: 'absent' }] });
    expect(() => logicalFormSignature(missing, 'https://shop.test/')).not.toThrow();
    const keyed = form({
      fieldsets: [{ key: 'fieldset-key', legend: 'Catalog', disabled: false }],
      controls: [{ tag: 'input', type: 'text', name: 'q', label: 'Q', fieldset: 'fieldset-key' }],
    });
    expect(logicalFormSignature(keyed, 'https://shop.test/'))
      .not.toBe(logicalFormSignature(form({ controls: [{ tag: 'input', type: 'text', name: 'q', label: 'Q' }] }), 'https://shop.test/'));
    const neither = form({ fieldsets: [{ legend: 'Loose', disabled: false }] });
    expect(() => logicalFormSignature(neither, 'https://shop.test/')).not.toThrow();
  });

  it('gives identical occurrence-less forms the same stamp, and includes occurrence only when present', () => {
    const a = formStamp('https://shop.test/', form({ id: undefined, key: undefined }));
    const b = formStamp('https://shop.test/', form({ id: undefined, key: undefined }));
    expect(a).toEqual(b);
    expect(a.occurrence).toBeUndefined();
  });
});

describe('stamp and entry edge cases', () => {
  it('trims and accepts an occurrence that is only whitespace as absent, but rejects non-strings', () => {
    expect(sanitizeFormStamp({ sourceKey: 'https://shop.test/', signature: 'fs1-x', occurrence: '   ' })).toEqual({
      sourceKey: 'https://shop.test/', signature: 'fs1-x',
    });
    expect(sanitizeFormStamp({ sourceKey: 'https://shop.test/', signature: 'fs1-x', occurrence: ' f1 ' })).toEqual({
      sourceKey: 'https://shop.test/', signature: 'fs1-x', occurrence: 'f1',
    });
  });

  it('normalises odd rooms and poses only at entry boundaries', () => {
    const entry: TrailEntry = { location: { kind: 'site', url: 'https://shop.test/', room: -3 }, pose: { x: Number.NaN, z: 0, yaw: 0 }, form: { sourceKey: 'https://shop.test/', signature: 'fs1-x' } };
    const clone = cloneTrailEntry(entry);
    expect(clone.location).toEqual({ kind: 'site', url: 'https://shop.test/', room: 0 });
    expect(clone.pose).toBeUndefined();
    const floatRoom = cloneTrailEntry({ ...entry, location: { kind: 'site', url: 'https://shop.test/', room: 2.9 }, pose: { x: 1.5, z: -2, yaw: Math.PI } });
    expect(floatRoom.location).toMatchObject({ room: 2 });
    expect(floatRoom.pose).toEqual({ x: 1.5, z: -2, yaw: Math.PI });
  });

  it('canonicalises an ordinary source fragment away during sanitising', () => {
    expect(sanitizeFormStamp({ sourceKey: 'https://Shop.Test/p#part', signature: 'fs1-x' })?.sourceKey).toBe('https://shop.test/p');
  });
});

describe('planner and commit edges', () => {
  it('can replace a tip without an occurrence, keeping no occurrence in the replacement stamp', () => {
    const f = form({ id: undefined, key: undefined });
    const s = 'https://shop.test/';
    const first = formStamp(s, f);
    const entries: TrailEntry[] = [
      { location: { kind: 'world' } },
      { location: { kind: 'site', url: s, room: 0 } },
      { location: { kind: 'site', url: 'https://shop.test/one', room: 0 }, form: first },
    ];
    const result = planTrailCommit(entries, { enteredUrl: 'https://shop.test/two', form: formStamp('https://shop.test/one', f) }, 'entry')!;
    expect(result.action).toBe('replace');
    expect(result.entries[2].form).toEqual({ sourceKey: s, signature: first.signature });
  });

  it('does not collapse a tip result whose predecessor is not a site (forged legacy trail)', () => {
    const f = form();
    const entries: TrailEntry[] = [
      { location: { kind: 'world' } },
      { location: { kind: 'world' } }, // malformed legacy interior Valley; still no site predecessor for the tip
      { location: { kind: 'site', url: 'https://shop.test/one', room: 0 }, form: { sourceKey: 'https://shop.test/', signature: formStamp('https://shop.test/', f).signature, occurrence: 'f1' } },
    ];
    const result = planTrailCommit(entries, { enteredUrl: 'https://shop.test/two', form: formStamp('https://shop.test/one', f) })!;
    expect(result.action).toBe('push');
  });

  it('does not replace a non-site tip in replacement mode, preserving history', () => {
    const entries: TrailEntry[] = [{ location: { kind: 'world' } }, { location: { kind: 'world' } }];
    expect(planTrailCommit(entries, { enteredUrl: 'https://shop.test/' }, 'replacement')).toBeNull();
  });

  it('falls back to requestedUrl when enteredUrl is absent, even through a replacement', () => {
    const entries: TrailEntry[] = [{ location: { kind: 'world' } }, { location: { kind: 'site', url: 'https://shop.test/one', room: 2 }, title: 'One' }];
    const result = planTrailCommit(entries, { requestedUrl: 'https://shop.test/two#frag', title: 'Two' }, 'replacement')!;
    expect(result.location).toEqual({ kind: 'site', url: 'https://shop.test/two', room: 0 });
    expect(result.depth).toBe(1);
    expect(result.previous).toEqual({ kind: 'world' });
  });

  it('result previous is always the crumb before the entry, even at depth one', () => {
    const entries: TrailEntry[] = [{ location: { kind: 'world' } }];
    const result = planTrailCommit(entries, { enteredUrl: 'https://shop.test/' })!;
    expect(result.previous).toEqual({ kind: 'world' });
    expect(result.depth).toBe(1);
  });
});

describe('forged trail shapes', () => {
  it('a normal arrival does not treat a trailing world entry as a form-result tip', () => {
    const entries: TrailEntry[] = [{ location: { kind: 'world' } }, { location: { kind: 'world' } }];
    const result = planTrailCommit(entries, { enteredUrl: 'https://shop.test/', form: formStamp('https://shop.test/', form()) })!;
    expect(result.action).toBe('push');
    expect(result.depth).toBe(2); // preserves the entered history, even when it is not a well-formed unique trail
    expect(result.entries[2].form?.sourceKey).toBe('https://shop.test/');
  });
});
