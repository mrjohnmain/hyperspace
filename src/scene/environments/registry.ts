/**
 * The environments the village can stand in. Every module in ./styles is loaded and its default
 * export registered; each must be in ./catalog.ts too, which is what settings and pickers read.
 */
import type { TreeAdapter } from '../trees/contract';
import { DEFAULT_ENVIRONMENT, ENVIRONMENT_NAMES, type EnvironmentName } from './catalog';
import type { EnvironmentAdapter } from './contract';

export interface EnvironmentRegistry {
  readonly environments: readonly EnvironmentAdapter[];
  /** The named environment, or the default one for a name that isn't known. */
  environmentFor(name: string): EnvironmentAdapter;
}

function checkEnvironment(candidate: unknown, source: string): EnvironmentAdapter {
  const adapter = candidate as Partial<EnvironmentAdapter> | null;
  const problems = [
    typeof adapter?.name !== 'string' || !(ENVIRONMENT_NAMES as readonly string[]).includes(adapter.name) ? 'a name listed in ./catalog.ts' : '',
    typeof adapter?.dimensions !== 'function' ? 'a dimensions function' : '',
    typeof adapter?.terrainHeight !== 'function' ? 'a terrainHeight function' : '',
    adapter?.trees !== 'any' && !Array.isArray(adapter?.trees) ? "trees: 'any' or a list of styles" : '',
    typeof adapter?.lighting !== 'object' || !adapter.lighting ? 'lighting' : '',
    typeof adapter?.build !== 'function' ? 'a build function' : '',
  ].filter(Boolean);
  if (problems.length) throw new Error(`Environment from ${source} needs ${problems.join(', ')}.`);
  return adapter as EnvironmentAdapter;
}

export function createEnvironmentRegistry(adapters: readonly EnvironmentAdapter[], source = 'the given list'): EnvironmentRegistry {
  const byName = new Map<string, EnvironmentAdapter>();
  for (const adapter of adapters) {
    checkEnvironment(adapter, source);
    if (byName.has(adapter.name)) throw new Error(`Two environments are called "${adapter.name}".`);
    byName.set(adapter.name, adapter);
  }
  const fallback = byName.get(DEFAULT_ENVIRONMENT) ?? adapters[0];
  if (!fallback) throw new Error('There must be at least one environment.');
  return {
    environments: adapters,
    environmentFor: (name) => byName.get(name) ?? fallback,
  };
}

/**
 * The tree styles that grow in an environment, at the weights they have there. Order follows the
 * given styles, so planting is the same each time.
 */
export function treesFor(environment: EnvironmentAdapter, styles: readonly TreeAdapter[]): TreeAdapter[] {
  const grows = (tree: TreeAdapter) =>
    environment.trees === 'any' ? !tree.habitats || tree.habitats.includes(environment.name) : environment.trees.includes(tree.style);
  const weights = environment.treeWeights ?? {};
  return styles.filter(grows).map((tree) => (weights[tree.style] ? { ...tree, weight: weights[tree.style] } : tree));
}

const modules = import.meta.glob<EnvironmentAdapter>('./styles/*.ts', { eager: true, import: 'default' });

export const ENVIRONMENT_ADAPTERS: readonly EnvironmentAdapter[] = Object.entries(modules).map(([file, adapter]) => checkEnvironment(adapter, file));

export const defaultEnvironmentRegistry = createEnvironmentRegistry(ENVIRONMENT_ADAPTERS, './styles');

export type { EnvironmentName };
