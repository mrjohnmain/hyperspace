/**
 * What development mode can honestly say about a cabin.
 *
 * The app accepts two optional pieces of information that Stream A will add to the shared models:
 * a script-free source document on SiteModel, and layout-intelligence diagnostics on BuildingPlan.
 * They are declared here structurally, rather than edited into those models, so this stream can
 * consume them as soon as they land without inventing another contract. Everything else is derived
 * from the building that is actually in the room, and is labelled as derived.
 */
import { isIgnoredLink, type IgnoreRule } from '../site/ignoreRules';
import type { Block, FormBlock, SiteModel } from '../site/model';
import type { BuildingPlan } from '../layout/rooms';

/** The optional source document Stream A adds to SiteModel. Kept structural and validated at use. */
export interface DevelopmentSource {
  /** The script-free layout document HyperSpace fetched and laid out. */
  srcdoc: string;
  /** The response URL after redirects. */
  finalUrl: string;
}

/** One layout decision, reported by the planner. */
export interface DevelopmentDiagnostic {
  id: string;
  kind: string;
  subject: string;
  action: string;
  reason: string;
}

export type DevelopmentSiteModel = SiteModel & { source?: DevelopmentSource };
export type DevelopmentBuildingPlan = BuildingPlan & { intelligence?: { diagnostics: DevelopmentDiagnostic[] } };

/** What the app's building can supply, whether or not the optional fields have landed. */
export interface DevelopmentBuilding {
  url: string;
  model: SiteModel & { source?: unknown };
  formsModel: SiteModel;
  plan?: BuildingPlan & { intelligence?: unknown };
}

export interface OriginalPageView {
  /** Whether there is a usable source document to show. */
  available: boolean;
  /** The cabin's URL as the app entered it. */
  buildingUrl: string;
  /** The URL the model itself reports, when different from the cabin URL. */
  modelUrl?: string;
  /** The final response URL, only when the source document reports one. */
  finalUrl?: string;
  title: string;
  srcdoc?: string;
  /** True when the document exists but has no visible text. */
  empty?: boolean;
  /** Why there is nothing to show, when there isn't. */
  reason?: string;
}

/** Validates the optional source without trusting half-landed or fixture data. */
export function originalPageView(building: DevelopmentBuilding | null | undefined): OriginalPageView | null {
  if (!building) return null;
  const model = building.model;
  const base: OriginalPageView = {
    available: false,
    buildingUrl: building.url,
    ...(model.url && model.url !== building.url ? { modelUrl: model.url } : {}),
    title: model.title || 'Untitled page',
  };
  const source = model.source;
  if (source === undefined || source === null) {
    return { ...base, reason: 'This page did not carry a source document. It may be an older cached page, an error page, or a fixture that predates source reporting.' };
  }
  if (typeof source !== 'object') {
    return { ...base, reason: 'This page’s source document was not in the expected form, so it cannot be shown faithfully.' };
  }
  const rec = source as Record<string, unknown>;
  if (typeof rec.srcdoc !== 'string') {
    return { ...base, reason: 'This page did not carry a source document to show.' };
  }
  const finalUrl = typeof rec.finalUrl === 'string' && rec.finalUrl.trim() ? rec.finalUrl : undefined;
  return {
    ...base,
    available: true,
    srcdoc: rec.srcdoc,
    empty: !rec.srcdoc.trim(),
    ...(finalUrl ? { finalUrl } : {}),
  };
}

export type IntelligenceView =
  | { status: 'absent' }
  | { status: 'invalid'; problem: string }
  | { status: 'present'; diagnostics: DevelopmentDiagnostic[]; omitted: number };

/** Validates planner diagnostics exactly as contracted; malformed entries are omitted, never repaired into invented decisions. */
export function intelligenceView(plan: (BuildingPlan & { intelligence?: unknown }) | null | undefined): IntelligenceView {
  const intelligence = plan?.intelligence;
  if (intelligence === undefined || intelligence === null) return { status: 'absent' };
  if (typeof intelligence !== 'object') return { status: 'invalid', problem: 'The planner’s intelligence was not an object.' };
  const diagnostics = (intelligence as Record<string, unknown>).diagnostics;
  if (!Array.isArray(diagnostics)) return { status: 'invalid', problem: 'The planner’s intelligence did not carry a diagnostics list.' };
  const valid: DevelopmentDiagnostic[] = [];
  let omitted = 0;
  for (const entry of diagnostics) {
    if (!entry || typeof entry !== 'object') { omitted += 1; continue; }
    const e = entry as Record<string, unknown>;
    if (typeof e.id !== 'string' || typeof e.kind !== 'string' || typeof e.subject !== 'string' || typeof e.action !== 'string' || typeof e.reason !== 'string') { omitted += 1; continue; }
    valid.push({ id: e.id, kind: e.kind, subject: e.subject, action: e.action, reason: e.reason });
  }
  return { status: 'present', diagnostics: valid, omitted };
}

export interface BlockCount { kind: string; count: number }

/** Block types in first-appearance order, which is the order someone reads a page in. */
export function blockCounts(blocks: readonly Block[] | undefined): BlockCount[] {
  const counts = new Map<string, number>();
  for (const block of blocks ?? []) {
    const kind = typeof block?.kind === 'string' && block.kind ? block.kind : 'unknown';
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts].map(([kind, count]) => ({ kind, count }));
}

export interface IgnoreRuleDecision { label: string; matches: number }

export interface IgnoreDecision {
  /** Rules in force when the cabin was built. */
  inForce: number;
  /** Rules that actually match at least one link in the page’s link index. */
  matched: IgnoreRuleDecision[];
  /** Distinct page links matched by at least one rule. */
  matchedLinks: number;
}

/** Which of the app’s ignore rules actually reach this page’s links. This is link-index truth, not a claim about every element. */
export function ignoreDecision(rules: readonly IgnoreRule[] | undefined, model: SiteModel): IgnoreDecision {
  const list = rules ?? [];
  const links = model.links ?? [];
  const matched = list
    .map((rule) => ({
      label: `${rule.fragment}${rule.site ? ` @ ${rule.site}` : ''}`,
      matches: links.filter((link) => {
        try { return isIgnoredLink(link.href, model.url, [rule]); } catch { return false; }
      }).length,
    }))
    .filter((rule) => rule.matches > 0);
  const matchedLinks = links.filter((link) => {
    try { return isIgnoredLink(link.href, model.url, list); } catch { return false; }
  }).length;
  return { inForce: list.length, matched, matchedLinks };
}

export interface RoomDecision {
  count: number;
  posters: number;
  doors: number;
  /** The form on the podium, derived from the room’s sign page, if any. */
  podiumForm?: string;
}

/** Layout facts visible in the plan, not a second run of the planner. */
export function roomDecision(plan: BuildingPlan | null | undefined): RoomDecision {
  const rooms = plan?.rooms ?? [];
  let posters = 0;
  let doors = 0;
  for (const room of rooms) {
    posters += room.posters?.length ?? 0;
    doors += room.doors?.length ?? 0;
  }
  const forms = rooms[0]?.sign?.page?.forms;
  const primary = forms?.find((form) => form.kind === 'form');
  return {
    count: rooms.length,
    posters,
    doors,
    ...(primary ? { podiumForm: primary.label || primary.id || 'Unnamed form' } : {}),
  };
}

export interface FormAttention {
  formId: string;
  formLabel: string;
  controlId: string;
  controlLabel: string;
  keyboard: boolean;
  status: string;
  message?: string;
}

/** Which form control, if any, has the room’s attention, and any non-idle outcome the page needs read. */
export function formAttention(model: SiteModel | undefined): FormAttention[] {
  const out: FormAttention[] = [];
  for (const block of model?.blocks ?? []) {
    if (block.kind !== 'form') continue;
    const form = block as FormBlock;
    const runtime = form.runtime;
    if (!runtime) continue;
    const focus = runtime.focus ? form.controls.find((control) => control.id === runtime.focus) : undefined;
    const noteworthyStatus = runtime.status && runtime.status !== 'idle';
    if (!focus && !noteworthyStatus && !runtime.message?.trim()) continue;
    out.push({
      formId: form.id,
      formLabel: form.label || form.id || 'Form',
      controlId: focus?.id ?? '',
      controlLabel: focus?.label || focus?.name || focus?.id || '',
      keyboard: !!runtime.keyboard,
      status: runtime.status || 'idle',
      ...(runtime.message?.trim() ? { message: runtime.message.trim() } : {}),
    });
  }
  return out;
}

export interface DecisionView {
  buildingUrl: string;
  modelUrl?: string;
  title: string;
  problem?: string;
  problemStatus?: number;
  /** Blocks as fetched, before ignore rules. */
  sourceBlocks: BlockCount[];
  sourceBlockTotal: number;
  /** Blocks actually planned/rendered, after ignore rules. */
  plannedBlocks: BlockCount[];
  plannedBlockTotal: number;
  sourceLinks: number;
  plannedLinks: number;
  ignore: IgnoreDecision;
  rooms: RoomDecision;
  forms: FormAttention[];
  intelligence: IntelligenceView;
}

/** The rendering truth for one cabin, derived at render time from the models in use. */
export function decisionView(building: DevelopmentBuilding | null | undefined, rules?: readonly IgnoreRule[]): DecisionView | null {
  if (!building) return null;
  const model = building.model;
  const planned = building.formsModel;
  return {
    buildingUrl: building.url,
    ...(model.url && model.url !== building.url ? { modelUrl: model.url } : {}),
    title: model.title || 'Untitled page',
    ...(model.problem ? { problem: model.problem } : {}),
    ...(typeof model.problemStatus === 'number' ? { problemStatus: model.problemStatus } : {}),
    sourceBlocks: blockCounts(model.blocks),
    sourceBlockTotal: model.blocks?.length ?? 0,
    plannedBlocks: blockCounts(planned.blocks),
    plannedBlockTotal: planned.blocks?.length ?? 0,
    sourceLinks: model.links?.length ?? 0,
    plannedLinks: planned.links?.length ?? 0,
    ignore: ignoreDecision(rules, model),
    rooms: roomDecision(building.plan),
    forms: formAttention(planned),
    intelligence: intelligenceView(building.plan),
  };
}
