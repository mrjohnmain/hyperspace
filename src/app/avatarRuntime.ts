/**
 * Runtime ownership for one built avatar. This is the stateful seam between the pure catalog/registry and App's rig:
 * it builds a profession model only when the selection changes, attaches it to the rig, reuses that same group across frames,
 * rooms, world rebuilds, travel and resume, and disposes it on replacement, deselection or teardown. It deliberately knows nothing about
 * cameras, collision, rooms, panels, persistence keys or XR; avatarCamera.ts and App keep those concerns separate.
 *
 * Build failure is not partial selection. A failed replacement leaves the previous avatar attached and selected; a failed first build leaves
 * first person. Callers receive the effective selection and an error they can put in Settings and the HUD. A failed build never throws through
 * panel input or the animation frame.
 */
import * as THREE from 'three';
import type { AvatarId } from '../scene/avatars/catalog';
import { catalogEntry, isAvatarId } from '../scene/avatars/catalog';
import { defaultAvatarRegistry } from '../scene/avatars/registry';
import type { AvatarGroup } from '../scene/avatars/contract';
import { storeAvatar, type AvatarStorage } from './avatarChoice';

/** Builds one model. Split from the registry so unit tests can force failure/reuse without patching modules. */
export type AvatarBuilderFn = (id: AvatarId) => AvatarGroup;

/** Approximate local bounds of the built model, read from the assembler's measured metadata. Not a collider. */
export interface AvatarBounds {
  readonly height: number;
  readonly width: number;
  readonly depth: number;
  readonly minY: number;
}

/** Outcome of trying to put a selection in the scene. `selection` is what is actually in use afterwards. */
export interface AvatarRuntimeResult {
  readonly ok: boolean;
  /** Requested selection, even when invalid; effective selection is `selection`. */
  readonly requested: AvatarId | null;
  readonly selection: AvatarId | null;
  /** True when a new group was built or an old one was removed. False for a repeated selection. */
  readonly changed: boolean;
  /** Present when a throwing/invalid build or disposal left the previous avatar in place. */
  readonly error?: string;
}

/**
 * Owns the live avatar child of one parent (App's rig in production, any Object3D in tests).
 * Calling select() with the current choice is idempotent and does not rebuild. A different choice is built first;
 * only after a successful build is the old avatar removed and disposed, so a broken style cannot take away a working avatar.
 */
export class AvatarRuntime {
  private current: AvatarId | null = null;
  private group: AvatarGroup | null = null;
  private bounds: AvatarBounds | null = null;
  /** Last build failure, for startup reporting; user-initiated failures are returned directly. */
  private lastError: string | undefined;
  private walkPhase = 0;
  private walkBlend = 0;

  constructor(
    initial: AvatarId | null,
    private readonly build: AvatarBuilderFn = defaultBuild,
    private readonly parent?: THREE.Object3D,
  ) {
    if (initial !== null) {
      const result = this.select(initial);
      this.lastError = result.ok ? undefined : result.error;
    }
  }

  /** Avatar actually in use, or null for first person. */
  get selection(): AvatarId | null { return this.current; }
  /** Live group, reused by callers for debug/bounds; never rebuilt per frame. */
  get avatarGroup(): AvatarGroup | null { return this.group; }
  /** Measured bounds of the live avatar, if any. These are visual extents, never movement colliders. */
  get avatarBounds(): AvatarBounds | null { return this.bounds; }
  /** Startup build failure, if the stored avatar could not be built and first person is being shown instead. */
  get startupFailure(): string | undefined { return this.lastError; }

  /** Applies a selection immediately. Never throws for build/input failures; returns the effective state. */
  select(requested: AvatarId | null): AvatarRuntimeResult {
    if (requested !== null && !isAvatarId(requested)) {
      return this.result(false, requested, false, `Unknown avatar ${stringify(requested)}.`);
    }
    if (requested === this.current && (requested === null || this.group)) {
      return this.result(true, requested, false);
    }
    if (requested === null) {
      this.disposeCurrent();
      this.current = null;
      this.lastError = undefined;
      return this.result(true, requested, true);
    }
    let next: AvatarGroup;
    try {
      next = this.build(requested);
      if (!next) throw new Error(`Avatar builder for "${requested}" returned no group.`);
    } catch (err) {
      // Previous avatar (if any) stays parented and selected; state does not half-change.
      return this.result(false, requested, false, errorMessage(err));
    }
    const previous = this.group;
    const previousSelection = this.current;
    this.group = next;
    this.current = requested;
    this.bounds = measureBounds(next);
    if (previous) this.parent?.remove(previous);
    if (this.parent) this.parent.add(next);
    if (previous) safeDispose(previous);
    // The selection is effective even if old disposal misbehaved; safeDispose has already isolated it.
    this.lastError = undefined;
    void previousSelection;
    return this.result(true, requested, true);
  }

  /** Swings the built arm and leg joints while walking; eases them to rest when movement stops. */
  tickWalking(dt: number, walking: boolean): void {
    if (!this.group || !Number.isFinite(dt) || dt <= 0) return;
    const step = Math.min(0.08, dt);
    this.walkBlend += ((walking ? 1 : 0) - this.walkBlend) * Math.min(1, step * 9);
    if (this.walkBlend > 0.001) this.walkPhase += step * 9.5;
    for (const child of this.group.children) {
      const motion = child.userData?.motion;
      if (motion !== 'arm' && motion !== 'leg') continue;
      const phase = this.walkPhase + Number(child.userData.phase ?? 0) + (motion === 'arm' ? Math.PI : 0);
      child.rotation.x = Math.sin(phase) * (motion === 'arm' ? 0.48 : 0.58) * this.walkBlend;
    }
    this.group.position.y = Math.abs(Math.sin(this.walkPhase * 2)) * 0.035 * this.walkBlend;
  }

  /** Removes and disposes the live avatar, if any. Repeated calls are no-ops; used on App teardown. */
  teardown(): void {
    this.disposeCurrent();
    this.current = null;
    this.lastError = undefined;
  }

  private disposeCurrent(): void {
    const current = this.group;
    if (!current) { this.bounds = null; return; }
    this.group = null;
    this.bounds = null;
    this.parent?.remove(current);
    safeDispose(current);
  }

  private result(ok: boolean, requested: AvatarId | null, changed: boolean, error?: string): AvatarRuntimeResult {
    return { ok, requested, selection: this.current, changed, ...(error ? { error } : {}) };
  }
}

/** Shared default builder: the real catalog-checked registry, not a second avatar list. */
function defaultBuild(id: AvatarId): AvatarGroup { return defaultAvatarRegistry.build(id); }

function measureBounds(group: AvatarGroup): AvatarBounds | null {
  const data = group.userData as Partial<AvatarBounds> | undefined;
  if (data && [data.height, data.width, data.depth, data.minY].every((v) => typeof v === 'number' && Number.isFinite(v))) {
    return { height: data.height!, width: data.width!, depth: data.depth!, minY: data.minY! };
  }
  // A test double or a future builder may not provide assembler metadata; measure rather than trust it.
  const box = new THREE.Box3().setFromObject(group);
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  return { height: size.y, width: size.x, depth: size.z, minY: box.min.y };
}

function safeDispose(group: AvatarGroup): void {
  try { group.dispose(); } catch (err) { console.warn(`Could not dispose avatar ${group.name || 'group'}:`, err); }
}

function errorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : String(err) || 'unknown avatar build error';
}

function stringify(value: unknown): string {
  if (typeof value === 'symbol') return value.toString();
  try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
}

/** Outcome after App applies a runtime selection and then writes its storage lane. */
export interface AvatarCommitResult {
  readonly ok: boolean;
  /** Effective avatar afterwards; on failure this is the previous avatar or null, never the rejected request. */
  readonly selection: AvatarId | null;
  /** True when runtime accepted the request and storage was attempted, whether or not it was kept. False on build/input failure. */
  readonly applied: boolean;
  /** Storage outcome. Null when no storage write was attempted because the build/input failed. */
  readonly kept: boolean | null;
  /** Panel notice/error. Success with kept false always contains “lasts only this visit”. */
  readonly detail?: string;
  /** True when the runtime built/removed an avatar group (rather than re-selecting the current one). */
  readonly changed: boolean;
}

/**
 * Applies a Settings choice immediately and then persists it. This is the exact “build/swap, then write” order:
 * a failed build leaves the previous avatar/first person and does not touch storage; a storage throw or false leaves the new live avatar in place
 * and reports that it lasts only this visit. Null removes the storage key via storeAvatar, never a sentinel string.
 */
export function commitAvatarChoice(runtime: AvatarRuntime, storage: AvatarStorage | null | undefined, requested: AvatarId | null): AvatarCommitResult {
  const built = runtime.select(requested);
  if (!built.ok) {
    const kept = runtime.selection;
    const fallback = kept ? ` The ${catalogEntry(kept)!.label} avatar is still in use.` : ' Showing first person instead.';
    return { ok: false, selection: kept, applied: false, kept: null, changed: false, detail: `Your avatar couldn’t be changed: ${built.error!}.${fallback}` };
  }
  let keptStorage: boolean;
  try {
    keptStorage = storeAvatar(storage, requested);
  } catch (err) {
    // storeAvatar itself throws only for invalid input, which runtime has already rejected; still keep the new avatar and report it as visit-only.
    keptStorage = false;
    console.warn('Avatar choice could not be kept:', err);
  }
  if (!keptStorage) {
    const what = requested === null ? 'Your avatar was removed for this visit' : 'Your avatar changed for this visit';
    return { ok: true, selection: built.selection, applied: true, kept: false, changed: built.changed, detail: `${what}, but your browser or account couldn’t keep it, so it lasts only this visit.` };
  }
  return { ok: true, selection: built.selection, applied: true, kept: true, changed: built.changed };
}

/** The exact side-effect signature App uses when either Settings or a future command changes the avatar. */
export interface AvatarApplyDeps {
  readonly runtime: AvatarRuntime;
  readonly storage: AvatarStorage | null | undefined;
  readonly choice: AvatarId | null;
  /** Re-derives camera/view and avatar visibility immediately from the now-effective selection. Called even when the build fails or storage is visit-only. */
  readonly sync: () => void;
  /** Shows the same detail in the HUD as fallback/notice; Settings receives it separately in the returned result. */
  readonly flash: (message: string) => void;
}

/**
 * Applies a selection through runtime + storage + immediate scene/camera sync + HUD. This is the reusable whole-App selection seam, so tests can drive build failure, visit-only persistence and view sync without constructing an App/browser.
 * Successful kept changes are quiet in the HUD (the radio itself confirms them); failures and visit-only writes flash the exact panel detail.
 */
export function applyAvatarSelection(deps: AvatarApplyDeps): import('./avatarSettings').AvatarSettingsChangeResult {
  const result = commitAvatarChoice(deps.runtime, deps.storage, deps.choice);
  deps.sync();
  if (!result.ok || result.kept === false) deps.flash(result.detail!); // commit guarantees detail on every !ok or visit-only path
  return { ok: result.ok, selection: result.selection, kept: result.kept ?? undefined, ...(result.detail ? { detail: result.detail } : {}) };
}

/** Startup helper: reads nothing itself; App passes startingAvatar(storage). Returns the failure to flash, if any. */
export function startupAvatarFailure(runtime: AvatarRuntime): string | null {
  const failure = runtime.startupFailure;
  return failure ? `Your saved avatar couldn’t be built: ${failure}. Showing first person.` : null;
}
