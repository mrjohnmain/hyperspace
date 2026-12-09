/**
 * The creatures that live round the villages. Every module in ./styles is loaded and its default
 * export registered, so adding a creature is a matter of adding a file there.
 */
import type { CreatureAdapter } from './contract';

export interface WildlifeRegistry {
  /** The styles in use, leaving out any whose display is inhibited. */
  readonly styles: readonly CreatureAdapter[];
  byStyle(style: string): CreatureAdapter | undefined;
  /** The styles that live in an environment, in registry order. */
  livingIn(environment: string): CreatureAdapter[];
}

const GAITS = ['walk', 'hop', 'scuttle', 'fly', 'hover'];

function checkCreature(candidate: unknown, source: string): CreatureAdapter {
  const adapter = candidate as Partial<CreatureAdapter> | null;
  const positive = (value: unknown) => typeof value === 'number' && value > 0;
  const range = (value: unknown) => Array.isArray(value) && value.length === 2 && value[0] >= 0 && value[1] >= value[0];
  const flight = adapter?.flight;
  const problems = [
    typeof adapter?.style !== 'string' || !adapter.style ? 'a style name' : '',
    typeof adapter?.display !== 'boolean' ? 'a display setting' : '',
    !Array.isArray(adapter?.habitats) || !adapter.habitats.length || adapter.habitats.some((h) => typeof h !== 'string') ? 'habitats as a list of environment names' : '',
    !positive(adapter?.weight) ? 'a weight above 0' : '',
    !Array.isArray(adapter?.sizes) || !positive(adapter.sizes[0]) || !(adapter.sizes[1] >= adapter.sizes[0]) ? 'sizes from smallest to largest' : '',
    !positive(adapter?.radius) ? 'a radius above 0' : '',
    !GAITS.includes(adapter?.gait as string) ? `a gait (${GAITS.join(', ')})` : '',
    !positive(adapter?.speed) ? 'a speed above 0' : '',
    adapter?.gait === 'fly' && (!flight || !range(flight.altitude) || !range(flight.circle) || !(flight.lands >= 0 && flight.lands <= 1)) ? 'a flight, with altitude and circle ranges and a chance of landing' : '',
    adapter?.gait === 'hover' && !positive(adapter.hover?.altitude) ? 'a hover altitude' : '',
    typeof adapter?.colors !== 'object' || !adapter.colors ? 'colors' : '',
    adapter?.glow?.some((name) => !(name in (adapter.colors ?? {}))) ? 'glowing colours among its colors' : '',
    typeof adapter?.build !== 'function' ? 'a build function' : '',
  ].filter(Boolean);
  if (problems.length) throw new Error(`Creature style from ${source} needs ${problems.join(', ')}.`);
  return adapter as CreatureAdapter;
}

/** Creatures can all be inhibited: the land is just quiet. */
export function createWildlifeRegistry(adapters: readonly CreatureAdapter[], source = 'the given list'): WildlifeRegistry {
  const byStyle = new Map<string, CreatureAdapter>();
  for (const adapter of adapters) {
    checkCreature(adapter, source);
    if (byStyle.has(adapter.style)) throw new Error(`Two creature styles are called "${adapter.style}".`);
    byStyle.set(adapter.style, adapter);
  }
  const styles = adapters.filter((adapter) => adapter.display);
  return {
    styles,
    byStyle: (style) => byStyle.get(style),
    livingIn: (environment) => styles.filter((adapter) => adapter.habitats.includes(environment)),
  };
}

const modules = import.meta.glob<CreatureAdapter>('./styles/*.ts', { eager: true, import: 'default' });

/** Every style in ./styles, in file order, including any whose display is inhibited. */
export const CREATURE_ADAPTERS: readonly CreatureAdapter[] = Object.entries(modules).map(([file, adapter]) => checkCreature(adapter, file));

export const defaultWildlifeRegistry = createWildlifeRegistry(CREATURE_ADAPTERS, './styles');
