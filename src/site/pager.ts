/**
 * Paging links: first, previous, next, last and random, as a web comic, a blog or a gallery has
 * to step through its pages. They're recognised by rel="prev" and rel="next", or by the words and
 * arrows sites use for them, and become doors of their own.
 */
import type { PagerKind } from './model';

/** In the order they're met, stepping back and forth. */
export const PAGER_ORDER: readonly PagerKind[] = ['first', 'prev', 'random', 'next', 'last'];

export const PAGER_LABEL: Record<PagerKind, string> = {
  first: 'First',
  prev: 'Previous',
  random: 'Random',
  next: 'Next',
  last: 'Latest',
};

const BY_WORDS: [PagerKind, RegExp][] = [
  ['first', /^(\|<|\|‹|\|←|<<|«|⏮)$|^((\|<|<<|«|⏮)\s*)?(first|oldest)\b.*$/i],
  ['prev', /^(<|‹|←|◀)?\s*(prev(ious)?|older|back)\b.*$|^(<|‹|←|◀)$/i],
  ['next', /^(next|newer)\b.*(>|›|→|▶)?$|^(>|›|→|▶)$|^.*\b(next|newer)\s*(>|›|→|▶)$/i],
  ['last', /^(>\||›\||→\||>>|»|⏭)$|^(last|latest|newest)\b.*?(\s*(>\||>>|»|⏭))?$/i],
  ['random', /^(random|surprise me|shuffle)$/i],
];

/** What paging link this is, if any: by its rel first, then by its words. */
export function pagerKind(label: string, rel: string | null = null): PagerKind | null {
  const rels = (rel ?? '').toLowerCase().split(/\s+/);
  if (rels.includes('prev') || rels.includes('previous')) return 'prev';
  if (rels.includes('next')) return 'next';
  if (rels.includes('first') || rels.includes('start')) return 'first';
  if (rels.includes('last')) return 'last';
  const text = label.replace(/\s+/g, ' ').trim();
  for (const [kind, words] of BY_WORDS) if (words.test(text)) return kind;
  return null;
}
