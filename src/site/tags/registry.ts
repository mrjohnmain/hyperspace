/**
 * Finds the adapter for each element. Every module in ./adapters is loaded and its default export
 * registered, so adding a tag is a matter of adding a file there. Tags with no adapter, such as
 * <div> and <span>, are read as plain containers of text and other elements.
 */
import type { TagAdapter } from './contract';
import { containerAdapter } from './container';

/** Generic block containers: an element holding one of these isn't part of a line of text. */
const BLOCK_CONTAINERS = ['p', 'div', 'section', 'article'];
const TAG_NAME = /^[A-Z][A-Z0-9-]*$/;

export interface TagRegistry {
  readonly adapters: readonly TagAdapter[];
  /** The element's own adapter, or the one its ARIA role stands for, or the plain container. */
  adapterFor(el: Element): TagAdapter;
  breaksText(el: Element): boolean;
  usesMargins(el: Element): boolean;
  /** Matches any element that can't sit inside a line of text. */
  readonly blockSelector: string;
}

function checkAdapter(candidate: unknown, source: string): TagAdapter {
  const adapter = candidate as Partial<TagAdapter> | null;
  const problems = [
    typeof adapter?.tag !== 'string' || !TAG_NAME.test(adapter.tag.toUpperCase()) ? 'a tag name' : '',
    typeof adapter?.display !== 'boolean' ? 'a display setting' : '',
    typeof adapter?.extract !== 'function' ? 'an extract function' : '',
  ].filter(Boolean);
  if (problems.length) throw new Error(`Tag adapter from ${source} needs ${problems.join(', ')}.`);
  return adapter as TagAdapter;
}

export function createTagRegistry(adapters: readonly TagAdapter[], source = 'the given list'): TagRegistry {
  const byTag = new Map<string, TagAdapter>();
  const byRole = new Map<string, TagAdapter>();
  for (const candidate of adapters) {
    const adapter = checkAdapter(candidate, source);
    const tag = adapter.tag.toUpperCase();
    if (byTag.has(tag)) throw new Error(`Two tag adapters are registered for <${tag.toLowerCase()}>.`);
    byTag.set(tag, adapter);
    for (const role of adapter.roles ?? []) {
      if (byRole.has(role)) throw new Error(`Two tag adapters claim role="${role}".`);
      byRole.set(role, adapter);
    }
  }
  const blockTags = [...byTag.entries()].filter(([, adapter]) => adapter.breaksText).map(([tag]) => tag.toLowerCase());
  const adapterFor = (el: Element): TagAdapter => {
    const own = byTag.get(el.tagName.toUpperCase());
    if (own) return own;
    const role = el.getAttribute('role');
    return (role && byRole.get(role)) || containerAdapter;
  };
  return {
    adapters: [...byTag.values()],
    adapterFor,
    breaksText: (el) => !!adapterFor(el).breaksText,
    usesMargins: (el) => !!adapterFor(el).usesMargins,
    blockSelector: [...blockTags, ...BLOCK_CONTAINERS].join(', '),
  };
}

const modules = import.meta.glob<TagAdapter | TagAdapter[]>('./adapters/*.ts', { eager: true, import: 'default' });

/** Every adapter in ./adapters, in file order. */
export const TAG_ADAPTERS: readonly TagAdapter[] = Object.entries(modules).flatMap(([file, exported]) =>
  (Array.isArray(exported) ? exported : [exported]).map((adapter) => checkAdapter(adapter, file)),
);

export const defaultTagRegistry = createTagRegistry(TAG_ADAPTERS, './adapters');
