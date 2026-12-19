/**
 * Discovers the avatar styles and checks them against the catalog. Every module in ./styles whose default export
 * is an adapter is registered; the five catalog entries are the only buildable ids. Checks run eagerly at import time,
 * so a future style with a missing catalog entry, a duplicate, a bad height declaration or no build function fails loudly
 * instead of appearing halfway in a settings picker. Building is separate and per style: build() creates fresh parts for just
 * that avatar, decorates build errors with its id, and leaves every other adapter untouched.
 */
import { AVATAR_CATALOG } from './catalog';
import { MAX_AVATAR_HEIGHT, MIN_AVATAR_HEIGHT, type AvatarAdapter, type AvatarGroup } from './contract';
import { assembleAvatar } from './parts';

interface CatalogEntry { readonly id: string; readonly label: string; readonly description: string; }

/** Validates catalog entries independently of any adapter, so catalog-only mistakes have catalog-specific errors. */
export function validateAvatarCatalog(catalog: readonly unknown[], source = 'the avatar catalog'): readonly CatalogEntry[] {
  if (!Array.isArray(catalog)) throw new Error(`Avatar catalog from ${source} needs an array of entries.`);
  const seen = new Set<string>();
  const entries: CatalogEntry[] = [];
  catalog.forEach((candidate, index) => {
    const at = `${source} entry ${index}`;
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new Error(`Avatar catalog ${at} needs an object with id, label and description.`);
    const entry = candidate as Partial<CatalogEntry>;
    if (typeof entry.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(entry.id)) throw new Error(`Avatar catalog ${at} needs a lower-case id starting with a letter, received ${stringify(entry.id)}.`);
    if (seen.has(entry.id)) throw new Error(`Avatar catalog from ${source} lists "${entry.id}" more than once; ids must be unique.`);
    seen.add(entry.id);
    if (typeof entry.label !== 'string' || !entry.label.trim()) throw new Error(`Avatar catalog entry "${entry.id}" from ${source} needs a non-empty label.`);
    if (typeof entry.description !== 'string' || !entry.description.trim()) throw new Error(`Avatar catalog entry "${entry.id}" from ${source} needs a non-empty description.`);
    entries.push({ id: entry.id, label: entry.label, description: entry.description });
  });
  return entries;
}

/** Validates one adapter's shape and height declaration without building it. */
export function checkAvatarAdapter(candidate: unknown, source: string): AvatarAdapter {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw new Error(`Avatar adapter from ${source} needs a default-exported object.`);
  const adapter = candidate as Partial<AvatarAdapter>;
  if (typeof adapter.id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(adapter.id)) throw new Error(`Avatar adapter from ${source} needs a lower-case id starting with a letter, received ${stringify(adapter.id)}.`);
  if (typeof adapter.height !== 'number' || !Number.isFinite(adapter.height) || adapter.height < MIN_AVATAR_HEIGHT || adapter.height > MAX_AVATAR_HEIGHT) {
    throw new Error(`Avatar adapter "${adapter.id}" from ${source} needs a finite height from ${MIN_AVATAR_HEIGHT} to ${MAX_AVATAR_HEIGHT} m including props, received ${stringify(adapter.height)}.`);
  }
  if (typeof adapter.build !== 'function') throw new Error(`Avatar adapter "${adapter.id}" from ${source} needs a build(parts) function.`);
  return adapter as AvatarAdapter;
}

export interface AvatarRegistryOptions {
  /** Catalog to check against. Defaults to the real five-avatar catalog. */
  readonly catalog?: readonly unknown[];
  /** Overall source name for errors. */
  readonly source?: string;
  /** Per-adapter source names, parallel to the adapters array, such as glob file paths. */
  readonly sources?: readonly string[];
}

export interface AvatarRegistry {
  /** Adapters in catalog order, not filesystem/glob order. */
  readonly adapters: readonly AvatarAdapter[];
  /** Looks up an exact id. Returns undefined for anything not in the catalog/registry. */
  byId(id: unknown): AvatarAdapter | undefined;
  /** Builds one avatar independently. Unknown ids and build failures throw with the id named; no other avatar is built. */
  build(id: unknown): AvatarGroup;
}

/**
 * Checks a list of adapters against a catalog in both directions and returns a lookup/build registry.
 * Duplicate ids name both sources; an adapter absent from the catalog is rejected; every catalog id must have
 * exactly one adapter. Height violations are rejected at registration time with the style named. This function does
 * not call any adapter.build(), so registering styles cannot throw for a model-specific reason.
 */
export function createAvatarRegistry(adapters: readonly unknown[], options: AvatarRegistryOptions | string = {}): AvatarRegistry {
  const opts = typeof options === 'string' ? { source: options } : options;
  const source = opts.source ?? 'the given list';
  const catalog = validateAvatarCatalog(opts.catalog ?? AVATAR_CATALOG, opts.catalog ? 'the given catalog' : 'the avatar catalog');
  const known = new Set(catalog.map((entry) => entry.id));
  const byId = new Map<string, AvatarAdapter>();
  const sources = new Map<string, string>();
  adapters.forEach((candidate, index) => {
    const adapterSource = opts.sources?.[index] ?? source;
    const adapter = checkAvatarAdapter(candidate, adapterSource);
    const existing = sources.get(adapter.id);
    if (existing !== undefined) throw new Error(`Two avatar adapters from ${existing} and ${adapterSource} are called "${adapter.id}"; avatar ids must be unique.`);
    if (!known.has(adapter.id)) throw new Error(`Avatar adapter "${adapter.id}" from ${adapterSource} is not in the avatar catalog. Expected one of: ${catalog.map((entry) => entry.id).join(', ') || '(none)'}. Add it to catalog.ts or rename the style.`);
    sources.set(adapter.id, adapterSource);
    byId.set(adapter.id, adapter);
  });
  const missing = catalog.filter((entry) => !byId.has(entry.id)).map((entry) => entry.id);
  if (missing.length) throw new Error(`Avatar catalog from ${source} needs an adapter for ${missing.map((id) => `"${id}"`).join(', ')}; found ${byId.size ? [...byId.keys()].map((id) => `"${id}"`).join(', ') : 'no avatar adapters'} in ${source}.`);
  const ordered = catalog.map((entry) => byId.get(entry.id)!);
  return {
    adapters: ordered,
    byId: (id) => (typeof id === 'string' && byId.has(id) ? byId.get(id) : undefined),
    build: (id) => {
      const adapter = typeof id === 'string' ? byId.get(id) : undefined;
      if (!adapter) throw new Error(`Cannot build avatar ${stringify(id)}: expected one of ${ordered.map((a) => `"${a.id}"`).join(', ')}.`);
      return assembleAvatar(adapter);
    },
  };
}

function stringify(value: unknown): string {
  if (typeof value === 'symbol') return value.toString();
  try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
}

const modules = import.meta.glob<unknown>('./styles/*.ts', { eager: true, import: 'default' });
const moduleEntries = Object.entries(modules).sort(([a], [b]) => a.localeCompare(b));

/** Every default-exported style in ./styles, checked file-by-file at module load. */
export const AVATAR_ADAPTERS: readonly AvatarAdapter[] = moduleEntries.map(([file, adapter]) => checkAvatarAdapter(adapter, file));

/** The app-ready registry: exact catalog match, catalog-ordered adapters, independent build(). */
export const defaultAvatarRegistry = createAvatarRegistry(AVATAR_ADAPTERS, { source: './styles', sources: moduleEntries.map(([file]) => file) });
