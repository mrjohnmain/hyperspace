/**
 * The cabin styles the village is built from. Every module in ./styles is loaded and its default
 * export registered, so adding a style is a matter of adding a file there.
 */
import { mulberry32 } from '../../util/random';
import type { CabinAdapter } from './contract';
import { ROOF_FINISHES, WALL_FINISHES } from './finishes';

/** The search results cabin is in this style, if it's shown. */
const SEARCH_STYLE = 'gable';

export interface CabinRegistry {
  /** The styles in use, leaving out any whose display is inhibited. */
  readonly styles: readonly CabinAdapter[];
  /** Goes with a cabin's plot. Each style comes up once in every few, in no set order. */
  cabinFor(placementIndex: number): CabinAdapter;
}

const WALL_NAMES = new Set(WALL_FINISHES.flatMap((finish) => [finish.name, finish.family]));
const ROOF_NAMES = new Set(ROOF_FINISHES.map((finish) => finish.name));
/** No list at all, or a list of finishes that exist. */
const knownFinishes = (list: unknown, names: Set<string>): boolean => list === undefined || (Array.isArray(list) && list.length > 0 && list.every((name) => names.has(name)));

function checkCabin(candidate: unknown, source: string): CabinAdapter {
  const adapter = candidate as Partial<CabinAdapter> | null;
  const problems = [
    typeof adapter?.style !== 'string' || !adapter.style ? 'a style name' : '',
    typeof adapter?.display !== 'boolean' ? 'a display setting' : '',
    typeof adapter?.walls !== 'object' || !knownFinishes(adapter.walls.finishes, WALL_NAMES) ? 'walls' : '',
    typeof adapter?.roof?.shape !== 'function' || !knownFinishes(adapter.roof.finishes, ROOF_NAMES) ? 'a roof' : '',
    typeof adapter?.windows?.width !== 'number' || typeof adapter.windows.height !== 'number' ? 'windows' : '',
  ].filter(Boolean);
  if (problems.length) throw new Error(`Cabin style from ${source} needs ${problems.join(', ')}.`);
  return adapter as CabinAdapter;
}

export function createCabinRegistry(adapters: readonly CabinAdapter[], source = 'the given list'): CabinRegistry {
  const seen = new Set<string>();
  for (const adapter of adapters) {
    checkCabin(adapter, source);
    if (seen.has(adapter.style)) throw new Error(`Two cabin styles are called "${adapter.style}".`);
    seen.add(adapter.style);
  }
  const styles = adapters.filter((adapter) => adapter.display);
  if (!styles.length) throw new Error('Every cabin style is inhibited, so there is nothing to build cabins in.');
  const search = styles.find((adapter) => adapter.style === SEARCH_STYLE) ?? styles[0];
  return {
    styles,
    cabinFor(placementIndex) {
      if (placementIndex < 0) return search;
      const round = Math.floor(placementIndex / styles.length);
      const rng = mulberry32(round + 101);
      const shuffled = [...styles];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      return shuffled[placementIndex % styles.length];
    },
  };
}

const modules = import.meta.glob<CabinAdapter>('./styles/*.ts', { eager: true, import: 'default' });

/** Every style in ./styles, in file order, including any whose display is inhibited. */
export const CABIN_ADAPTERS: readonly CabinAdapter[] = Object.entries(modules).map(([file, adapter]) => checkCabin(adapter, file));

export const defaultCabinRegistry = createCabinRegistry(CABIN_ADAPTERS, './styles');
