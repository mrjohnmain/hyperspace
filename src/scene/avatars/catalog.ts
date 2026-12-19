/**
 * Who can be worn, in the order a settings picker should show them. This module deliberately names
 * no Three.js, geometry, materials, storage or browser API, so it is safe to import from jsdom tests
 * and from a settings UI that only wants labels. The registry checks these entries against the adapters
 * in ./styles exactly, in both directions; an avatar cannot be offered without its model, nor built
 * without being offered.
 *
 * The five are friendly job caricatures, not portrayals of particular officials, hospitals, employers
 * or brands. The descriptions avoid readable insignia: cap badges and crosses are generic shapes.
 */

/** The stable ids stored in AccountStorage/local storage under avatarChoice's key. */
export interface AvatarCatalogEntry {
  readonly id: string;
  readonly label: string;
  readonly description: string;
}

/** The whole cast, exactly five, in picker order. */
export const AVATAR_CATALOG = [
  {
    id: 'doctor',
    label: 'Doctor',
    description: 'A cheerful physician caricature in teal scrubs and an off-white coat, with a red cross, head mirror and stethoscope.',
  },
  {
    id: 'engineer',
    label: 'Engineer',
    description: 'A sturdy builder caricature in an orange high-visibility vest with pale stripes, a hard hat, safety glasses and an oversized wrench.',
  },
  {
    id: 'police',
    label: 'Police officer',
    description: 'A friendly public-safety caricature in navy, with a peaked cap, plain gold badge, belt pouches, baton and linked cuffs.',
  },
  {
    id: 'farmer',
    label: 'Farmer',
    description: 'A sturdy rural caricature in a red shirt and denim overalls, with a wide straw hat, neckerchief, boots and an upright pitchfork.',
  },
  {
    id: 'chef',
    label: 'Chef',
    description: 'A round, welcoming cook caricature in a white double-breasted coat with black buttons, a red scarf and apron, a tall toque and a big spoon.',
  },
] as const satisfies readonly AvatarCatalogEntry[];

/** The actual desktop/flat versus headset contract, shown in Settings and flashed when entering XR with a selection. */
export const HEADSET_AVATAR_NOTICE = 'Avatars are shown from a third-person camera in desktop/flat viewing; headsets browse in first person in this Alpha.';

/** The id of any catalog entry. */
export type AvatarId = (typeof AVATAR_CATALOG)[number]['id'];

/** The ids in picker order. Derived from the catalog so there is only one list to keep. */
export const AVATAR_IDS: readonly AvatarId[] = AVATAR_CATALOG.map((entry) => entry.id);

/**
 * Largest avatar value allowed through browser storage or the account state API, in UTF-16 code units.
 * Real ids are at most 8, so this is not a meaningful choice limit; it is a boundary against a corrupt,
 * hostile or accidentally huge account row. The server applies the same cap to the whole JSON value.
 */
export const MAX_AVATAR_STATE_LENGTH = 64;

/** True only for an exact catalog id; no trimming, case folding or aliases. */
export function isAvatarId(value: unknown): value is AvatarId {
  return typeof value === 'string' && (AVATAR_IDS as readonly string[]).includes(value);
}

/**
 * Whether a value coming from storage or the account is a usable avatar choice. Unlike the catalog check,
 * this also caps length before looking anything up, so a corrupt account row cannot make every startup walk a
 * megabyte-sized string. Stored null/absent are handled by the caller as “no avatar”; this predicate is only for a value present.
 */
export function isAvatarStateValue(value: unknown): value is AvatarId {
  return typeof value === 'string' && value.length <= MAX_AVATAR_STATE_LENGTH && isAvatarId(value);
}

/** One entry, or undefined for an unknown id. Useful for a picker that stores raw strings. */
export function catalogEntry(id: unknown): (typeof AVATAR_CATALOG)[number] | undefined {
  return isAvatarId(id) ? AVATAR_CATALOG.find((entry) => entry.id === id) : undefined;
}
