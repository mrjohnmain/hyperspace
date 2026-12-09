/**
 * The tree styles the landscape is planted with. Every module in ./styles is loaded and its default
 * export registered, so adding a style is a matter of adding a file there.
 */
import type { TreeAdapter } from './contract';

export interface TreeRegistry {
  /** The styles in use, leaving out any whose display is inhibited. */
  readonly styles: readonly TreeAdapter[];
  byStyle(style: string): TreeAdapter | undefined;
}

function checkTree(candidate: unknown, source: string): TreeAdapter {
  const adapter = candidate as Partial<TreeAdapter> | null;
  const positive = (value: unknown) => typeof value === 'number' && value > 0;
  const problems = [
    typeof adapter?.style !== 'string' || !adapter.style ? 'a style name' : '',
    typeof adapter?.display !== 'boolean' ? 'a display setting' : '',
    !positive(adapter?.weight) ? 'a weight above 0' : '',
    !positive(adapter?.spread) || !positive(adapter?.trunkRadius) ? 'a spread and trunk radius above 0' : '',
    !Array.isArray(adapter?.sizes) || !positive(adapter.sizes[0]) || !(adapter.sizes[1] >= adapter.sizes[0]) ? 'sizes from smallest to largest' : '',
    adapter?.habitats !== undefined && (!Array.isArray(adapter.habitats) || adapter.habitats.some((h) => typeof h !== 'string')) ? 'habitats as a list of environment names' : '',
    typeof adapter?.build !== 'function' ? 'a build function' : '',
  ].filter(Boolean);
  if (problems.length) throw new Error(`Tree style from ${source} needs ${problems.join(', ')}.`);
  return adapter as TreeAdapter;
}

/** Unlike cabins, trees can all be inhibited: the landscape is just bare. */
export function createTreeRegistry(adapters: readonly TreeAdapter[], source = 'the given list'): TreeRegistry {
  const byStyle = new Map<string, TreeAdapter>();
  for (const adapter of adapters) {
    checkTree(adapter, source);
    if (byStyle.has(adapter.style)) throw new Error(`Two tree styles are called "${adapter.style}".`);
    byStyle.set(adapter.style, adapter);
  }
  return {
    styles: adapters.filter((adapter) => adapter.display),
    byStyle: (style) => byStyle.get(style),
  };
}

const modules = import.meta.glob<TreeAdapter>('./styles/*.ts', { eager: true, import: 'default' });

/** Every style in ./styles, in file order, including any whose display is inhibited. */
export const TREE_ADAPTERS: readonly TreeAdapter[] = Object.entries(modules).map(([file, adapter]) => checkTree(adapter, file));

export const defaultTreeRegistry = createTreeRegistry(TREE_ADAPTERS, './styles');
