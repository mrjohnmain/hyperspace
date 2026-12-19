/**
 * The history trail's meaning, kept apart from the player's room and from site fetching.
 *
 * A trail is the landscape at index zero, followed by the pages the player has come through. It is
 * not a log of every navigation. The entry for a page is the point on the breadcrumbs for that
 * page, and a navigation that reaches a page already on the trail goes back to that point instead of
 * adding another visit.
 *
 * There are two kinds of arrival, and they deliberately have different places:
 *
 * - An entry arrival is a normal navigation into a page, from a link, a direct jump or a form. The
 *   page being left is sealed with the pose the player had there. The page being entered starts in
 *   room zero with no saved pose, because it is a new arrival, even when it is a page revisited
 *   from an earlier point of the trail.
 * - A replacement arrival stands in for the current page, as an Ajax reply shown as the page does.
 *   It never lengthens the trail. A refresh can keep the place; a replacement shown instead of the
 *   page starts the entry over. Neither can keep the current place when it reaches an earlier page,
 *   because then the earlier page is where the player is arriving, not a place to preserve from the
 *   page being discarded.
 *
 * Same-page entry arrivals still reset the one entry. Replacement arrivals of the same page instead
 * update that entry and, when asked to, keep its room and pose. This is what makes an Ajax refresh
 * different from following a link to the page already open.
 *
 * Form uses get an arrival stamp. This is not the HTTP request and not the response. It is a fact
 * about the form on the page the player was using, for deciding whether the next navigation is just
 * another use of that form. The rules are in `formStamp`, `formUseResult` and `planTrailCommit`.
 */
import { pageKey } from '../site/proxyUrl';
import type { FormBlock, FormControl, FormFieldset } from '../site/model';

/** Where the player stood, in the landscape's coordinates. Pitch deliberately belongs to the room. */
export interface TrailPose {
  x: number;
  z: number;
  yaw: number;
}

/** The places the trail can lead to. Pages are sites; there are never page entries for rooms. */
export type TrailLocation = { kind: 'world' } | { kind: 'site'; url: string; room: number };

/**
 * What a form use means for the trail, not what was sent.
 *
 * `sourceKey` is the canonical key of the page the form was used on. For an entry that replaces an
 * earlier form-result entry, it names the breadcrumb predecessor the collapsed trail continues from;
 * see `planTrailCommit`. `signature` identifies the logical form itself, and `occurrence` distinguishes
 * another copy of the same form on that page. Submitted values, hidden tokens, chosen submitter and
 * the page the response reaches are never part of it.
 */
export interface TrailFormStamp {
  /** Canonical key of the source page, as returned by `canonicalPageKey`. */
  sourceKey: string;
  /** Stable hash of the form's authored structure, never of runtime values. */
  signature: string;
  /** The form's stable occurrence on its page, when it has one. */
  occurrence?: string;
}

/** One crumb. A form stamp describes why this page was entered, not what state the form is in now. */
export interface TrailEntry {
  location: TrailLocation;
  /** What to call it in the breadcrumbs. */
  title?: string;
  /** Where the player stood when leaving this entry, for restoring on the way back. */
  pose?: TrailPose;
  /** Present when this page is the result of a form use. */
  form?: TrailFormStamp;
}

/**
 * Limits for stamps coming from storage. A stamp is a fact for history replacement, never a trust
 * boundary, and a bad one must cost only its own stamp. It must not cost the page, its title or the
 * pose, and it must not make a session unreadable.
 */
export const FORM_STAMP_LIMITS = {
  /** Long enough for ordinary page URLs, short enough to keep sessions bounded. */
  sourceKey: 2048,
  /** Our own signatures are much shorter; this leaves room for other producers without abuse. */
  signature: 256,
  occurrence: 128,
} as const;

/** The canonical identity of a page, for both duplicate detection and form-source matching. */
export function canonicalPageKey(url: string): string {
  // This is intentionally the extractor/loader's page identity: absolute URL href, fragment removed,
  // with URL parsing normalising case, default ports and dot segments. It does not sort or deduplicate
  // the query, because ?a=1&b=2, ?b=2&a=1 and ?a=1&a=1 are different pages to a site. Invalid input is
  // left as given rather than throwing during a navigation commit.
  return pageKey(url);
}

const squash = (value: string | null | undefined, max = 300): string =>
  (value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** The form's logical submission method, normalised. */
const methodOf = (form: LogicalForm): string => squash(form.method ?? 'get', 40).toLowerCase() || 'get';

/**
 * A submission target as the form itself declares it, not as this particular submission reached a
 * page. Fragments are not targets. GET replaces a query string with the fields being submitted, so a
 * query written in a GET action does not distinguish one use of the form from another; the POST target
 * keeps its query, in its written order and with duplicates. The target is resolved against the source
 * page when a caller hands us a relative action.
 */
function actionOf(form: LogicalForm, sourceUrl: string | undefined, method: string): string {
  const raw = squash(form.action ?? '', 2000);
  if (!raw) return '';
  let resolved = raw;
  try {
    resolved = sourceUrl ? new URL(raw, sourceUrl).href : new URL(raw).href;
  } catch {
    // A malformed authored action is still structure. Keep a bounded literal rather than fail a commit.
  }
  const key = canonicalPageKey(resolved);
  if (method !== 'get' && method !== 'dialog') return key;
  try {
    const url = new URL(key);
    url.search = '';
    return url.href;
  } catch {
    return key;
  }
}

/** What a control contributes: its place in the form and its authored semantics, never its value. */
function controlOf(control: LogicalControl, index: number, fieldsets: ReadonlyMap<string, string>): unknown[] {
  const tag = squash(control?.tag, 40).toLowerCase();
  const type = squash(control?.type, 60).toLowerCase();
  const name = squash(control?.name, 300);
  // Labels are what the page calls the field. Values in text controls are exactly what repeated uses
  // are allowed to change, so they are not here. A checkbox's value is likewise a submission value.
  const label = squash(control?.label, 300);
  const fieldset = control?.fieldset ? squash(fieldsets.get(control.fieldset) ?? '', 300) : '';
  const multiple = control?.multiple === true || type === 'select-multiple';
  // Options are stable choices, not the choice currently made. Their values matter; `selected` does not.
  const options = Array.isArray(control?.options)
    ? control.options.slice(0, 200).map((option) => [squash(option?.value, 500), squash(option?.label, 300), squash(option?.group, 200)])
    : [];
  return [index, tag, type, squash(control?.buttonType, 40).toLowerCase(), name, label, fieldset, multiple, options];
}

/** A form may be structurally typed in tests and hand-fed pages; only absent collections are tolerated. */
export type LogicalControl = Pick<Partial<FormControl>,
  | 'id' | 'key' | 'tag' | 'type' | 'name' | 'label' | 'detail' | 'fieldset'
  | 'buttonType' | 'formAction' | 'formMethod' | 'formEnctype' | 'formNoValidate' | 'formTarget'
  | 'multiple' | 'options' | 'value' | 'checked' | 'disabled' | 'readOnly' | 'required'>;

export type LogicalFieldset = Pick<Partial<FormFieldset>, 'id' | 'key' | 'legend' | 'disabled'>;

/**
 * The authored form, not a submission. Only the fields that make it this form are accepted. Control
 * values, checkedness, selected options and per-button `form*` overrides are deliberately absent from
 * what `formStamp` reads.
 */
export type LogicalForm = Pick<Partial<FormBlock>, 'id' | 'key' | 'label' | 'role' | 'action' | 'method' | 'enctype'> & {
  fieldsets?: readonly LogicalFieldset[];
  controls?: readonly LogicalControl[];
};

interface NormalizedForm {
  occurrence: string;
  label: string;
  role: string;
  method: string;
  action: string;
  enctype: string;
  fieldsets: string[];
  controls: unknown[];
}

/** Stable occurrence for a form in a page's form order. Duplicate copies have different occurrences. */
const occurrenceOf = (form: LogicalForm): string => squash(form.id ?? form.key ?? '', FORM_STAMP_LIMITS.occurrence);

/** The authored structure, before hashing. Kept internal so only the bounded stamp is persisted. */
function normalizedForm(form: LogicalForm, sourceUrl?: string): NormalizedForm {
  const fieldsets = new Map<string, string>();
  const fieldsetList = (Array.isArray(form.fieldsets) ? form.fieldsets : []).map((fieldset) => {
    const legend = squash(fieldset?.legend, 300);
    if (fieldset?.id) fieldsets.set(fieldset.id, legend);
    if (fieldset?.key) fieldsets.set(fieldset.key, legend);
    return legend;
  });
  const controls = (Array.isArray(form.controls) ? form.controls : []).map((control, index) => controlOf(control, index, fieldsets));
  const method = methodOf(form);
  return {
    occurrence: occurrenceOf(form),
    label: squash(form.label, 300),
    role: squash(form.role, 100).toLowerCase(),
    method,
    action: actionOf(form, sourceUrl, method),
    enctype: squash(form.enctype, 100).toLowerCase(),
    fieldsets: fieldsetList,
    controls,
  };
}

/** Deterministic, non-cryptographic hashes. Stamps distinguish forms; they protect nothing. */
function hashes(text: string): [string, string, string, string] {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  let h3 = 0x9e3779b9;
  let h4 = 0x85ebca77;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
    h3 = Math.imul(h3 ^ code, 2246822519);
    h4 = Math.imul(h4 ^ code, 3266489917);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  h3 = Math.imul(h3 ^ (h3 >>> 16), 2246822507) ^ Math.imul(h4 ^ (h4 >>> 13), 3266489909);
  h4 = Math.imul(h4 ^ (h4 >>> 16), 2246822507) ^ Math.imul(h3 ^ (h3 >>> 13), 3266489909);
  return [h1, h2, h3, h4].map((value) => (value >>> 0).toString(36)) as [string, string, string, string];
}

/**
 * The signature of the logical form. It is a bounded hash of method, effective action, encoding, label,
 * role, fieldsets and, for every control in order, its tag, type, declared submit-button kind, name,
 * page label, fieldset and stable options.
 *
 * This is the part of a form that makes two uses the same use. It does not read:
 * - any control value, so a search query, quantity, checkbox value or button value is discarded;
 * - checkedness, selectedness or runtime disabled state;
 * - hidden-input values, so CSRF tokens and product identifiers in hidden inputs do not matter, while
 *   hidden input names still do;
 * - per-submitter `formaction`/`formmethod`/`formtarget` overrides, so the same authored form used
 *   through different submit buttons is the same form;
 * - the submission's body or final URL, including a POST/redirect/GET landing page.
 *
 * The authored form-level action and method do matter: two otherwise identical forms posting to different
 * endpoints are different forms. The form's occurrence is included, so two copies of one form on a page
 * remain distinct even when every visible word is the same.
 */
export function logicalFormSignature(form: LogicalForm, sourceUrl?: string): string {
  const normalized = normalizedForm(form, sourceUrl);
  // occurrence is deliberately both in the signature and carried beside it (see formStamp).
  const json = JSON.stringify(normalized);
  return `fs1-${json.length.toString(36)}-${hashes(json).join('-')}`;
}

/**
 * Stamps one use of an authored form from a source page. This is computed from the page being used,
 * before and independently of the submission result. The response URL is not an argument, because a
 * POST/Redirect/GET may land anywhere and still is the same form use.
 *
 * `sourceUrl` is stored canonically; a fragment is not a different page. Forms with no occurrence get
 * the same stamp as any other occurrence-less structurally identical form; pages read by HyperSpace always
 * have an occurrence (`f1`, `f2`, ...), and distinct copies must pass distinct ids.
 */
export function formStamp(sourceUrl: string, form: LogicalForm): TrailFormStamp {
  const occurrence = occurrenceOf(form);
  return {
    sourceKey: canonicalPageKey(sourceUrl),
    signature: logicalFormSignature(form, sourceUrl),
    ...(occurrence ? { occurrence } : {}),
  };
}

/**
 * Checks a stamp from storage or from a caller. The entry survives even when the stamp does not:
 * oversized, malformed or merely unexpected stamp fields are dropped, and the page is kept. Strings are
 * trimmed for comparison, source pages are canonicalised, and only occurrence, signature and sourceKey are
 * retained. A world entry never keeps a form stamp.
 */
export function sanitizeFormStamp(value: unknown): TrailFormStamp | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  let source: unknown;
  let signature: unknown;
  let occurrence: unknown;
  try {
    source = (value as { sourceKey?: unknown }).sourceKey;
    signature = (value as { signature?: unknown }).signature;
    occurrence = (value as { occurrence?: unknown }).occurrence;
  } catch {
    return undefined;
  }
  if (typeof source !== 'string' || typeof signature !== 'string') return undefined;
  if (source.length === 0 || source.length > FORM_STAMP_LIMITS.sourceKey * 2 || signature.length > FORM_STAMP_LIMITS.signature * 2) return undefined;
  // pageKey never throws; malformed URLs pass through as themselves and simply cannot match a real page entry.
  const sourceKey = canonicalPageKey(source);
  const sig = signature.trim();
  if (!sourceKey || sourceKey.length > FORM_STAMP_LIMITS.sourceKey || !sig || sig.length > FORM_STAMP_LIMITS.signature) return undefined;
  if (occurrence !== undefined && typeof occurrence !== 'string') return undefined;
  const occ = typeof occurrence === 'string' ? occurrence.trim() : undefined;
  if (occ && occ.length > FORM_STAMP_LIMITS.occurrence) return undefined;
  return { sourceKey, signature: sig, ...(occ ? { occurrence: occ } : {}) };
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function clonePose(pose: unknown): TrailPose | undefined {
  if (!pose || typeof pose !== 'object') return undefined;
  const candidate = pose as Partial<TrailPose>;
  return isFiniteNumber(candidate.x) && isFiniteNumber(candidate.z) && isFiniteNumber(candidate.yaw)
    ? { x: candidate.x, z: candidate.z, yaw: candidate.yaw }
    : undefined;
}

const cloneLocation = (location: TrailLocation): TrailLocation =>
  location.kind === 'world'
    ? { kind: 'world' }
    : { kind: 'site', url: location.url, room: isFiniteNumber(location.room) && location.room >= 0 ? Math.floor(location.room) : 0 };

/**
 * Copies one trail entry, including the form stamp, so callers cannot mutate live history through a saved
 * session, a returned location or the history getter. Titles remain as the owner supplied them; session
 * parsing applies its own text bound. Invalid stamps are discarded, not allowed to poison the entry.
 */
export function cloneTrailEntry(entry: TrailEntry): TrailEntry {
  const location = cloneLocation(entry.location);
  const pose = clonePose(entry.pose);
  const form = location.kind === 'site' ? sanitizeFormStamp(entry.form) : undefined;
  return {
    location,
    ...(typeof entry.title === 'string' && entry.title ? { title: entry.title } : {}),
    ...(pose ? { pose } : {}),
    ...(form ? { form } : {}),
  };
}

/** Copies a whole trail. Used at every history boundary. */
export function cloneTrail(trail: readonly TrailEntry[]): TrailEntry[] {
  return trail.map(cloneTrailEntry);
}

/**
 * What the next arrival is. `entry` is a normal navigation into a page; it can push. `replacement` is an
 * Ajax reply shown instead of the current page; it never pushes. `preservePlace` is for a refresh of the
 * same page where the room is to be kept; a duplicate arrival elsewhere still resets it.
 */
export type TrailArrivalMode = 'entry' | 'replacement';

/** Everything a successful arrival may change. Failed and stayed submissions must not call this. */
export interface TrailCommitInput {
  /** Requested URL. Used only when no final entered URL is available. */
  requestedUrl?: string;
  /** The page actually entered, after redirects or a form response, when known. */
  enteredUrl?: string;
  /** Where the player stands as the current entry is left. Used for a push; a fresh arrival has no pose. */
  leavingFrom?: TrailPose;
  /** Page title, when the entered page has one. Absent means the fresh entry has no title. */
  title?: string;
  /**
   * The logical form whose use caused this navigation, if any. This is read only on a successful arrival.
   * For replacement arrivals, `undefined` means "keep the current stamp when showing the same page",
   * `null` means "this arrival has no form context", and a stamp means use it.
   */
  form?: TrailFormStamp | null;
  /** Ajax refresh: keep the room and pose of a replacement arrival. Defaults to false. */
  preservePlace?: boolean;
  /**
   * Replacement arrival of a page as a fresh arrival: room zero and no pose. Use for an Ajax response shown instead of the
   * current page when the previous entry should not carry its pose onto it. Defaults to false, which preserves the pose and resets
   * the room, matching the original replaceCurrent behaviour; preservePlace wins if both are asked for.
   */
  freshArrival?: boolean;
}

/** What happened, for callers that lay the room or just assert the contract. */
export type TrailCommitAction = 'push' | 'reset' | 'replace';

/** A committed trail, freshly allocated. The caller replaces its live history with `entries`. */
export interface TrailCommitResult {
  /** The complete trail after the arrival. Never aliases the input. */
  entries: TrailEntry[];
  /** Index of the entered page. */
  index: number;
  action: TrailCommitAction;
  /** The entry's location, copied. */
  location: TrailLocation;
  /** Depth of the new trail: entries after the landscape. */
  depth: number;
  /** The place Back would lead to, copied. Every committed arrival lands after the Valley, so this is always a crumb. */
  previous: TrailLocation;
}

const pageKeyOf = (entry: TrailEntry | undefined): string | null =>
  entry?.location.kind === 'site' ? canonicalPageKey(entry.location.url) : null;

/**
 * Finds the entry this arrival goes back to. Freshly built trails contain each page at most once. Trails saved
 * by older versions may contain duplicates, and those are preserved until the next successful arrival. For that
 * arrival, an already-current page resets itself, as it does on a unique trail; otherwise the leftmost matching
 * page is the point the trail is reset to. Earlier visits keep their rooms and poses, but the one arrived page
 * becomes current afresh.
 */
function duplicateEntry(entries: readonly TrailEntry[], target: string): number | null {
  const tip = entries.length - 1;
  if (tip >= 1 && pageKeyOf(entries[tip]) === target) return tip;
  for (let index = 1; index < entries.length; index++) {
    if (pageKeyOf(entries[index]) === target) return index;
  }
  return null;
}

/**
 * The form-result entry test for replacing rather than adding. An entry can only be replaced when all of these hold:
 *
 * - it is the current tip, with a site predecessor in this trail;
 * - its stamp's `sourceKey` names that immediate predecessor, so it is the result of a form used on the
 *   page Back would lead to, not a stamp left by some page no longer before it;
 * - this navigation is itself a form use from the current tip page, so its stamp names that tip;
 * - the two stamps describe the same logical form: signature and occurrence.
 *
 * The submitted values, hidden tokens, submitter overrides and response URL are absent from stamps, so a repeated
 * search or add can land anywhere and still replace. The source is deliberately not required to be the same between the
 * two uses: the second search is normally submitted from the first search's results page. What must be the same is the
 * form. The predecessor is what anchors the collapsed trail.
 */
function sameFormResult(entries: readonly TrailEntry[], tipIndex: number, next: TrailFormStamp | undefined): boolean {
  if (!next || tipIndex < 1) return false;
  const tip = entries[tipIndex];
  const predecessor = entries[tipIndex - 1];
  if (tip.location.kind !== 'site') return false;
  const tipStamp = sanitizeFormStamp(tip.form);
  const predecessorKey = pageKeyOf(predecessor);
  const tipKey = pageKeyOf(tip);
  if (!tipStamp || !predecessorKey || !tipKey) return false;
  if (tipStamp.sourceKey !== predecessorKey) return false; // stale/earlier context cannot be collapsed onto
  if (next.sourceKey !== tipKey) return false; // the new use must come from the page now open
  return tipStamp.signature === next.signature && (tipStamp.occurrence ?? '') === (next.occurrence ?? '');
}

/** Titles are entry contents, not identity. Available titles replace; unavailable titles are absent on a fresh arrival. */
const titleOf = (title: string | undefined): string | undefined => (typeof title === 'string' && title ? title : undefined);

/**
 * Plans a successful arrival. It is pure: the input trail is not changed, and a failure before this function
 * (validation, declined confirmation, unsupported form, no content, network error, Ajax stay) leaves everything alone simply
 * by not being a call to it. There is no partial mutation to roll back.
 *
 * Logic, in order:
 *
 * 1. The entered page's canonical key is compared with the site entries. If it already occurs, the trail is cut to that
 *    entry and the arrival makes it current afresh: room zero, the new title or none, no pose, and this arrival's form
 *    stamp or none. The discarded suffix entries cannot be reached by Back or Forward. Earlier entries keep their rooms,
 *    poses and stamps. This happens before any form replacement, including when the page is the current tip itself, and
 *    is not treated as Back, so the arrived entry does not recover its old room or pose.
 * 2. Otherwise, on an entry arrival, if the tip is a form-result entry from its immediate predecessor and this navigation is
 *    another use of that same logical form, the tip is replaced in place. Depth and Back target stay as they are. The new
 *    page starts room zero with no pose and the supplied title/stamp. The stamp's source remains the predecessor named by the
 *    old tip, not the just-left results page, so a third and later use can still replace the same trailing entry.
 * 3. Otherwise an entry arrival pushes a new site entry, as before. A replacement arrival instead replaces the tip in place.
 *
 * The entered URL is used whenever available; otherwise the requested URL is. Titles never decide sameness.
 */
export function planTrailCommit(current: readonly TrailEntry[], input: TrailCommitInput, mode: TrailArrivalMode = 'entry'): TrailCommitResult | null {
  if (!current.length || current[0]?.location.kind !== 'world') return null;
  const requested = input.requestedUrl;
  const entered = input.enteredUrl !== undefined ? input.enteredUrl : requested;
  if (typeof entered !== 'string' || !entered) return null;
  const targetKey = canonicalPageKey(entered);
  const entries = cloneTrail(current);
  const tipIndex = entries.length - 1;
  const duplicateIndex = duplicateEntry(entries, targetKey);
  const isReplacement = mode === 'replacement';
  // An Ajax reply can only stand in for the page now shown. It cannot replace the landscape, nor a later
  // malformed world entry; history keeps its Valley root and pages are the only replaceable entries.
  if (isReplacement && entries[tipIndex]?.location.kind !== 'site') return null;
  // A replacement arrival shown as the current page updates that page, rather than treating it as a fresh re-entry.
  const samePageReplacement = isReplacement && duplicateIndex === tipIndex;
  const nextForm = sanitizeFormStamp(input.form);
  const title = titleOf(input.title);
  const leavingFrom = clonePose(input.leavingFrom);

  let index: number;
  let action: TrailCommitAction;
  if (duplicateIndex !== null && !samePageReplacement) {
    index = duplicateIndex;
    action = 'reset';
  } else if (isReplacement) {
    index = tipIndex;
    action = 'replace';
  } else if (sameFormResult(entries, tipIndex, nextForm)) {
    index = tipIndex;
    action = 'replace';
  } else {
    // A fresh page is pushed. The trail is rooted at the landscape and an entry is never pushed onto it as anything else.
    index = entries.length;
    action = 'push';
  }

  if (action === 'push') {
    const tip = entries[tipIndex];
    if (leavingFrom) tip.pose = { ...leavingFrom };
    entries.push({ location: { kind: 'site', url: targetKey, room: 0 }, ...(title ? { title } : {}), ...(nextForm ? { form: { ...nextForm } } : {}) });
  } else {
    const prior = entries[index];
    // Reset/replace make this page current afresh. Replacement may keep the place when it is a refresh of the same page
    // or when the caller is replacing a page in place; a reset never can, because the old tip is being discarded.
    const preserve = isReplacement && action === 'replace' && input.preservePlace === true;
    const replacement = isReplacement && action === 'replace';
    const fresh = replacement && input.freshArrival === true && !preserve;
    // Only site entries reach here: a duplicate is a site, and a replacement is checked above.
    const targetRoom = preserve && prior.location.kind === 'site' ? prior.location.room : 0;
    const targetPose = action === 'reset'
      ? undefined
      : fresh
        ? undefined // fresh replacement arrival, not carrying the old entry's pose
        : replacement
          ? clonePose(prior.pose) // historical replaceCurrent leaves the pose alone
          : undefined; // a normal form-result replacement starts the new entry afresh
    // Form context: a normal repeated form use keeps the breadcrumb source, so later uses keep collapsing. An Ajax
    // replacement of another page gets the form that caused it. A refresh showing the same page keeps the old stamp unless
    // the caller supplies one, because an Ajax mutation is not a new trail entry.
    let form: TrailFormStamp | undefined;
    if (action === 'replace' && sameFormResult(entries, index, nextForm)) {
      const old = sanitizeFormStamp(prior.form)!;
      form = { sourceKey: old.sourceKey, signature: nextForm!.signature, ...(nextForm!.occurrence ? { occurrence: nextForm!.occurrence } : {}) };
    } else if (isReplacement && action === 'replace' && duplicateIndex === index && input.form === undefined) {
      form = sanitizeFormStamp(prior.form);
    } else {
      form = nextForm ? { ...nextForm } : undefined;
    }
    entries.length = index + 1; // drops every later crumb, hence no forward trail
    entries[index] = {
      location: { kind: 'site', url: targetKey, room: targetRoom },
      ...(title ? { title } : {}),
      ...(targetPose ? { pose: targetPose } : {}),
      ...(form ? { form } : {}),
    };
  }

  // Every arrival lands on a site entry at index one or later; the Valley at zero is never the target.
  return {
    entries,
    index,
    action,
    location: cloneLocation(entries[index].location),
    depth: entries.length - 1,
    previous: cloneLocation(entries[index - 1].location),
  };
}
