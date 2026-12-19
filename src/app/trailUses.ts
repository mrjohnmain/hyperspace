/**
 * App-level form context for intelligent trail arrivals.
 *
 * The room owns the form and the Navigator owns the trail, but neither sees submission timing by itself.
 * This module captures the small, safe fact App may need after an asynchronous form request: which authored
 * form was being used, on which trail page it was used, and which trail/building state it came from. No field
 * value, hidden token, checkedness, selectedness, submitter override, body or response is read or kept.
 *
 * A captured context is not permission to replace the trail. resolveTrailUse fails closed when the room,
 * controller, trail mutation revision or current tip changed while the request was pending. Callers then commit
 * the navigation without a form stamp, as an ordinary arrival, rather than let a stale submission collapse a
 * page the visitor has since left or changed.
 */
import { formStamp, canonicalPageKey, type TrailFormStamp, type TrailLocation } from './historyTrail';
import type { FormBlock, SiteModel } from '../site/model';

/**
 * The identity of the building/form state a submission belongs to. App passes its actual objects; these are
 * compared by identity, never serialized, so a rebuilt room with the same address is not the old room.
 */
export interface TrailUseBuilding {
  readonly url: string;
  readonly formsModel: Pick<SiteModel, 'blocks'>;
}

/** A captured submission context. Opaque outside App/helper; safe to keep in debug only as a stamp. */
export interface TrailUseContext {
  /** Same building object the room was showing when the submission began. */
  readonly building: TrailUseBuilding;
  /** Same form controller, or null when none existed. */
  readonly controller: unknown;
  /** Navigator revision at capture; any trail or entry mutation invalidates this context. */
  readonly revision: number;
  /** Canonical key of the trail tip at capture, or null when not a site entry. */
  readonly tipKey: string | null;
  /** True when a supported block was found; a present stamp makes repeated-form replacement possible. */
  readonly intended: boolean;
  /** Authored logical form stamp, excluded values/tokens/response/final URL. Absent when unavailable. */
  readonly stamp?: TrailFormStamp;
}

/**
 * Captures one use of a form immediately before App awaits/submits it.
 *
 * @param building current room model; must be the same object still current at commit
 * @param controller current form controller, compared by identity
 * @param revision Navigator.revision at capture
 * @param tip Navigator.current at capture; only a site entry can be a form-result predecessor context
 * @param formId form chosen by the visitor, if any; missing, non-form and unknown ids yield no stamp
 */
export function captureTrailUse(
  building: TrailUseBuilding,
  controller: unknown,
  revision: number,
  tip: TrailLocation | null,
  formId?: string,
): TrailUseContext {
  const tipKey = tip?.kind === 'site' ? canonicalPageKey(tip.url) : null;
  const base = { building, controller, revision, tipKey };
  if (!tipKey || typeof formId !== 'string' || !formId) return { ...base, intended: false };
  let block: FormBlock | undefined;
  try {
    block = building.formsModel.blocks.find(
      (candidate): candidate is FormBlock => candidate?.kind === 'form' && candidate.id === formId,
    );
  } catch {
    return { ...base, intended: false };
  }
  if (!block) return { ...base, intended: false };
  try {
    return { ...base, intended: true, stamp: formStamp(tipKey, block) };
  } catch {
    // A malformed authored form must not make a successful navigation uncommittable. Without a stamp it pushes.
    return { ...base, intended: true };
  }
}

/**
 * Checks a captured context just before a successful arrival commits.
 *
 * Returns the stamp only while all of these remain true: same building object, same controller object, same trail
 * revision, and current tip is still the same site page. Otherwise returns undefined, which callers must treat as no
 * form context. It never alters the trail, room, controller or stamp.
 */
export function resolveTrailUse(
  context: TrailUseContext | undefined,
  building: TrailUseBuilding | null,
  controller: unknown,
  revision: number,
  tip: TrailLocation | null,
): TrailFormStamp | undefined {
  if (!context?.stamp) return undefined;
  if (building !== context.building || controller !== context.controller) return undefined;
  if (revision !== context.revision) return undefined;
  if (!context.tipKey || tip?.kind !== 'site' || canonicalPageKey(tip.url) !== context.tipKey) return undefined;
  // The trail tip is the authority for both source key and entry identity. Reuse a copied stamp so callers cannot mutate it.
  return { sourceKey: context.stamp.sourceKey, signature: context.stamp.signature, ...(context.stamp.occurrence ? { occurrence: context.stamp.occurrence } : {}) };
}
