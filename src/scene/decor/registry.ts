/**
 * The decoration styles rooms are furnished with. Every module in ./styles is loaded and its
 * default export registered, so adding a style is a matter of adding a file there.
 */
import type { DecorAdapter } from './contract';

export interface DecorRegistry {
  /** The styles in use, leaving out any whose display is inhibited. */
  readonly styles: readonly DecorAdapter[];
  byStyle(style: string): DecorAdapter | undefined;
}

function checkDecor(candidate: unknown, source: string): DecorAdapter {
  const adapter = candidate as Partial<DecorAdapter> | null;
  const positive = (value: unknown) => typeof value === 'number' && value > 0;
  const problems = [
    typeof adapter?.style !== 'string' || !adapter.style ? 'a style name' : '',
    typeof adapter?.display !== 'boolean' ? 'a display setting' : '',
    !positive(adapter?.weight) ? 'a weight above 0' : '',
    !positive(adapter?.radius) ? 'a radius above 0' : '',
    !Array.isArray(adapter?.sizes) || !positive(adapter.sizes[0]) || !(adapter.sizes[1] >= adapter.sizes[0]) ? 'sizes from smallest to largest' : '',
    !Array.isArray(adapter?.stretch) || !positive(adapter.stretch[0]) || !(adapter.stretch[1] >= adapter.stretch[0]) ? 'a stretch from least to most' : '',
    !positive(adapter?.height) ? 'a height above 0' : '',
    !Array.isArray(adapter?.places) || !adapter.places.length || adapter.places.some((p) => p !== 'corner' && p !== 'wall') ? "places: 'corner' and/or 'wall'" : '',
    typeof adapter?.build !== 'function' ? 'a build function' : '',
  ].filter(Boolean);
  if (problems.length) throw new Error(`Decoration style from ${source} needs ${problems.join(', ')}.`);
  return adapter as DecorAdapter;
}

/** Like trees, they can all be inhibited: rooms are just bare. */
export function createDecorRegistry(adapters: readonly DecorAdapter[], source = 'the given list'): DecorRegistry {
  const byStyle = new Map<string, DecorAdapter>();
  for (const adapter of adapters) {
    checkDecor(adapter, source);
    if (byStyle.has(adapter.style)) throw new Error(`Two decoration styles are called "${adapter.style}".`);
    byStyle.set(adapter.style, adapter);
  }
  return { styles: adapters.filter((adapter) => adapter.display), byStyle: (style) => byStyle.get(style) };
}

const modules = import.meta.glob<DecorAdapter>('./styles/*.ts', { eager: true, import: 'default' });

/** Every style in ./styles, in file order, including any whose display is inhibited. */
export const DECOR_ADAPTERS: readonly DecorAdapter[] = Object.entries(modules).map(([file, adapter]) => checkDecor(adapter, file));

export const defaultDecorRegistry = createDecorRegistry(DECOR_ADAPTERS, './styles');
