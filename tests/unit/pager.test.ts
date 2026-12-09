import { describe, expect, it } from 'vitest';
import { pagerKind } from '../../src/site/pager';

describe('pagerKind', () => {
  it.each([
    ['|<', 'first'],
    ['« First', 'first'],
    ['Last »', 'last'],
    ['First', 'first'],
    ['< Prev', 'prev'],
    ['‹ Previous', 'prev'],
    ['Previous', 'prev'],
    ['Older posts', 'prev'],
    ['←', 'prev'],
    ['Random', 'random'],
    ['Next >', 'next'],
    ['Next', 'next'],
    ['Newer posts', 'next'],
    ['Read next →', 'next'],
    ['→', 'next'],
    ['>|', 'last'],
    ['Latest', 'last'],
    ['About', null],
    ['Archive', null],
    ['Next steps for climate policy', 'next'],
  ])('reads %s as %s', (label, kind) => {
    // The last is a headline that happens to begin with "Next": only a list mostly of paging links counts as paging.
    expect(pagerKind(label)).toBe(kind);
  });
  it('goes by rel first, whatever the words', () => {
    expect(pagerKind('Schrödinger', 'prev')).toBe('prev');
    expect(pagerKind('Onwards', 'next nofollow')).toBe('next');
  });
});
