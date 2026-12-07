import { describe, expect, it, vi } from 'vitest';
import { aliasFaces, aliasStack, loadFaces, relevantFaces, type FontEnvironment } from '../../src/site/fonts';
import type { FontFaceDef } from '../../src/site/model';

const raw = (family: string, extra = {}) => ({ family, src: `/${family}.woff2`, weight: '400', style: 'normal', ...extra });

describe('aliasFaces', () => {
  it('namespaces per origin', () => {
    const [a] = aliasFaces([raw('Inter')], 'https://a.test/page');
    const [b] = aliasFaces([raw('Inter')], 'https://b.test/other');
    const [a2] = aliasFaces([raw('Inter')], 'https://a.test/elsewhere');
    expect(a.alias).not.toBe(b.alias);
    expect(a.alias).toBe(a2.alias);
    expect(a.alias).toMatch(/Inter$/);
  });
  it('makes names safe, and tolerates a bad URL', () => {
    expect(aliasFaces([raw('Open "Sans" 2')], 'nope')[0].alias).toMatch(/Open__Sans__2$/);
  });
});

describe('aliasStack', () => {
  const faces = aliasFaces([raw('My Font')], 'https://a.test/');
  it('replaces site fonts and leaves others, quoted appropriately', () => {
    expect(aliasStack('"My Font", Georgia, "Times New Roman", serif', faces)).toBe(`"${faces[0].alias}", "Georgia", "Times New Roman", serif`);
  });
  it('is case-insensitive and keeps generics bare', () => {
    expect(aliasStack("'MY FONT', system-ui, ui-monospace, monospace", faces)).toBe(`"${faces[0].alias}", system-ui, ui-monospace, monospace`);
  });
});

describe('relevantFaces', () => {
  const faces: FontFaceDef[] = aliasFaces(
    [
      raw('Used'),
      raw('Unused'),
      raw('Used', { src: '/cyr.woff2', unicodeRange: 'U+0400-04FF' }),
      raw('Used', { src: '/latin.woff2', unicodeRange: 'U+0000-00FF, U+2000-206F' }),
      raw('Used', { src: '/wild.woff2', unicodeRange: 'U+00??' }),
    ],
    'https://a.test/',
  );
  const stack = `"${faces[0].alias}", serif`;

  it('drops families the page does not use', () => {
    expect(relevantFaces(faces, [stack], 'abc').map((f) => f.family)).not.toContain('Unused');
  });
  it('drops subsets covering none of the text', () => {
    const srcs = relevantFaces(faces, [stack], 'hello').map((f) => f.src);
    expect(srcs).toContain('/latin.woff2');
    expect(srcs).toContain('/wild.woff2');
    expect(srcs).not.toContain('/cyr.woff2');
  });
  it('keeps subsets the text needs', () => {
    expect(relevantFaces(faces, [stack], 'привет').map((f) => f.src)).toContain('/cyr.woff2');
  });
  it('caps how many are fetched', () => {
    const many = aliasFaces(Array.from({ length: 40 }, () => raw('Used')), 'https://a.test/');
    expect(relevantFaces(many, [`"${many[0].alias}"`], 'a')).toHaveLength(16);
  });
});

describe('loadFaces', () => {
  const def = (id: string): FontFaceDef => ({ family: 'F', alias: `alias-${id}`, src: `/${id}.woff2`, weight: '400', style: 'normal' });
  const env = (load: () => Promise<unknown>) => {
    const added: unknown[] = [];
    const created: unknown[][] = [];
    const environment: FontEnvironment = {
      create: (...args) => {
        created.push(args);
        return { load } as unknown as FontFace;
      },
      add: (face) => added.push(face),
    };
    return { environment, added, created };
  };

  it('creates and registers each face', async () => {
    const { environment, added, created } = env(async () => undefined);
    await expect(loadFaces([{ ...def('a'), unicodeRange: 'U+0-FF' }], environment)).resolves.toBe(1);
    expect(added).toHaveLength(1);
    expect(created[0]).toEqual(['alias-a', 'url("/a.woff2")', { weight: '400', style: 'normal', unicodeRange: 'U+0-FF' }]);
  });
  it('tolerates failures', async () => {
    const { environment, added } = env(async () => Promise.reject(new Error('bad font')));
    await expect(loadFaces([def('b')], environment)).resolves.toBe(0);
    expect(added).toHaveLength(0);
  });
  it('gives up on slow fonts', async () => {
    vi.useFakeTimers();
    const { environment } = env(() => new Promise(() => undefined));
    const pending = loadFaces([def('c')], environment, 100);
    await vi.advanceTimersByTimeAsync(150);
    await expect(pending).resolves.toBe(0);
    vi.useRealTimers();
  });
  it('registers a face once', async () => {
    const { environment, added } = env(async () => undefined);
    await loadFaces([def('d')], environment);
    await loadFaces([def('d')], environment);
    expect(added).toHaveLength(1);
  });
});
