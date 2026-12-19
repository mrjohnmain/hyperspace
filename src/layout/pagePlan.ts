import type {
  Block,
  DefinitionsBlock,
  FormBlock,
  FormControl,
  ImageBlock,
  InlineRun,
  LinkCard,
  LinkGridBlock,
  LinkTarget,
  ListBlock,
  ParagraphBlock,
  TableBlock,
  TextStyle,
  SiteModel,
} from '../site/model';
import { analyseLink, analysePage, formIntent, normalizeFormIntelligence } from '../site/intelligence';
import type { LinkInsight } from '../site/intelligence';
import { PAGER_LABEL, PAGER_ORDER } from '../site/pager';
import { collapseText } from '../site/navigation';
import { analysePageAction, type AcceptedPageAction } from './pageAction';

export interface CabinDiagnostic {
  id: string;
  kind: 'navigation' | 'form' | 'content' | 'search' | 'feature' | 'podium';
  subject: string;
  action: string;
  reason: string;
}

export interface CabinPagePlan {
  /** Blocks after content semantics/hoists but before primary-form podium removal. */
  blocks: Block[];
  /** Main navigation before door selection but after validity filtering, group diversity. */
  nav: LinkTarget[];
  /** Main-nav doors to hang (<=8) and overflow retained for entrance-adjacent placement, both in display policy. */
  doorLinks: LinkTarget[];
  overflow: LinkTarget[];
  /** Site search field form if any, for diagnostics/planner; primary may differ. */
  search: FormBlock | null;
  /** Existing one usable POST rule, or a preferred search if no POST primary. */
  primary: FormBlock | null;
  /** Whether primary is a search (GET relief/podium even without POST). */
  primarySearch: boolean;
  diagnostics: CabinDiagnostic[];
  pageAction?: AcceptedPageAction;
}

interface DiagnosticSeed {
  kind: CabinDiagnostic['kind'];
  subject: string;
  action: string;
  reason: string;
}

const DOOR_LIMIT = 8;
const SEARCH_PROMINENCE_WINDOW = 6;
const LINK_DIAGNOSTIC_LIMIT = 3;
const TEXT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'number', 'textarea']);
const CONTENT_CHARACTER = /[\p{L}\p{N}\p{S}]/u;
const FRAGMENT_BOILERPLATE = new Set(['close', '×', '✕', '✖', '⨯', 'loading', 'back to top', 'skip to content', 'skip to main content']);
/** Interface words whose repetition is chrome, unlike ordinary short prose or product names. */
const INTERFACE_FRAGMENT = new Set([...FRAGMENT_BOILERPLATE, 'menu', 'search']);
const PRICE_STOCK_NUMBER = /\d|[£$€¥]|\b(?:in|out of)\s+stock\b|\bavailable\b|\bsold\s+out\b/iu;

function shortText(text: string, maximum = 72): string {
  const collapsed = collapseText(text);
  const characters = Array.from(collapsed);
  return characters.length > maximum ? `${characters.slice(0, maximum - 1).join('')}…` : collapsed;
}

function quoted(text: string, maximum = 42): string {
  return `“${shortText(text, maximum)}”`;
}

interface LinkHit {
  link: LinkTarget;
  insight: LinkInsight;
}

function linkLabel(link: Pick<LinkTarget, 'label' | 'href'>): string {
  return shortText(link.label, 48) || shortText(link.href, 48);
}

function describeHit(hit: LinkHit): string {
  const reason = hit.insight.reasons[0].detail;
  return `${quoted(linkLabel(hit.link), 36)} (${hit.insight.kind}: ${shortText(reason, 72)})`;
}

function summariseHits(hits: readonly LinkHit[]): string {
  const shown = hits.slice(0, LINK_DIAGNOSTIC_LIMIT).map(describeHit);
  const remainder = hits.length - shown.length;
  return `${shown.join('; ')}${remainder > 0 ? `; and ${remainder} more ${remainder === 1 ? 'link' : 'links'}` : ''}`;
}

function hitSubject(hits: readonly LinkHit[], fallback: string): string {
  return hits.length > 0 && hits.length <= 2
    ? shortText(hits.map((hit) => linkLabel(hit.link)).join(', '), 64)
    : fallback;
}

function groupKey(group: string | undefined): string {
  return collapseText(group ?? '');
}

function linkKey(href: string): string {
  return collapseText(href);
}

function isSubmitter(control: FormControl): boolean {
  if (!control.visible || control.disabled) return false;
  const buttonType = control.buttonType?.toLowerCase();
  if (buttonType !== undefined) return buttonType === 'submit';
  const type = control.type.toLowerCase();
  const tag = control.tag.toLowerCase();
  return type === 'submit' || type === 'image' || tag === 'button';
}

function isTextQuery(control: FormControl): boolean {
  if (!control.visible || control.disabled || control.readOnly) return false;
  const tag = control.tag.toLowerCase();
  if (tag === 'textarea') return true;
  return tag === 'input' && TEXT_TYPES.has(control.type.toLowerCase());
}

function formActionSignature(action: string): string {
  const raw = collapseText(action);
  if (!raw) return '';
  try {
    const url = new URL(raw, 'https://pageplan.invalid/');
    const path = `${url.pathname}${url.search}`;
    return url.protocol === 'http:' || url.protocol === 'https:' ? path : `${url.protocol}${path}`;
  } catch {
    return raw;
  }
}

function controlSignature(control: FormControl, search: boolean): string {
  const type = control.type.toLowerCase();
  const tag = control.tag.toLowerCase();
  const hidden = !control.visible || type === 'hidden';
  const label = search && !hidden ? '' : collapseText(control.label);
  const placeholder = search && !hidden ? '' : collapseText(control.placeholder ?? '');
  const options = (control.options ?? []).map((option) => [
    option.value,
    search ? '' : collapseText(option.label),
    option.selected,
    option.disabled,
    search ? '' : groupKey(option.group),
  ]);
  const parts = [
    tag,
    type,
    collapseText(control.name ?? ''),
    label,
    placeholder,
    collapseText(control.autocomplete ?? '').toLowerCase(),
    collapseText(control.fieldset ?? ''),
    control.disabled,
    control.readOnly,
    control.required,
    control.value,
    control.checked ?? null,
    control.multiple ?? null,
    control.min ?? null,
    control.max ?? null,
    control.step ?? null,
    control.minLength ?? null,
    control.maxLength ?? null,
    control.size ?? null,
    control.rows ?? null,
    control.cols ?? null,
    control.pattern ?? null,
    control.buttonType ?? null,
    control.formAction ? formActionSignature(control.formAction) : '',
    control.formMethod ?? null,
    control.formEnctype ?? null,
    control.formNoValidate ?? null,
    control.formTarget ?? null,
    options,
  ];
  return JSON.stringify(parts);
}

function formSignature(form: FormBlock, intentPurpose: string, search: boolean): string {
  const controls = form.controls.map((control) => controlSignature(control, search)).sort();
  const fieldsets = form.fieldsets
    .map((fieldset) => JSON.stringify([collapseText(fieldset.legend ?? ''), fieldset.disabled]))
    .sort();
  const handlers = (form.inlineHandlers ?? [])
    .map((handler) => JSON.stringify([handler.event, handler.scope]))
    .sort();
  return JSON.stringify([
    search ? 'search' : intentPurpose,
    form.method.toLowerCase(),
    formActionSignature(form.action),
    collapseText(form.role ?? ''),
    form.enctype,
    form.noValidate,
    collapseText(form.target ?? ''),
    collapseText(form.autocomplete ?? ''),
    fieldsets,
    handlers,
    controls,
  ]);
}

function actionlessForm(form: FormBlock): FormBlock {
  const controls = form.controls.map((control) => {
    const { formAction: _formAction, ...rest } = control;
    return rest;
  });
  return { ...form, action: '', controls };
}

function roleHasSearch(form: FormBlock): boolean {
  return groupKey(form.role).toLowerCase().split(' ').includes('search');
}

function hasSearchType(form: FormBlock): boolean {
  return form.controls.some((control) => control.visible && control.type.toLowerCase() === 'search');
}

interface FormAnalysis {
  form: FormBlock;
  normalized: FormBlock;
  intentPurpose: string;
  search: boolean;
  signature: string;
}

function analyseFormForPlan(form: FormBlock): FormAnalysis {
  const normalized = normalizeFormIntelligence(form);
  const intent = formIntent(normalized);
  const searchEvidence = formIntent(actionlessForm(normalized)).scores.search;
  const search = searchEvidence > 0;
  return {
    form,
    normalized,
    intentPurpose: intent.purpose,
    search,
    signature: formSignature(normalized, intent.purpose, search),
  };
}

function isSearchCandidate(analysis: FormAnalysis): boolean {
  return (
    analysis.search &&
    analysis.normalized.controls.some(isTextQuery) &&
    analysis.normalized.controls.some(isSubmitter)
  );
}

function preferredSearchIndex(analyses: readonly (FormAnalysis | null)[], blocks: readonly Block[]): number {
  let best = -1;
  let bestTier = -1;
  for (let index = 0; index < blocks.length; index++) {
    const analysis = analyses[index];
    if (!analysis || !isSearchCandidate(analysis)) continue;
    const tier = roleHasSearch(analysis.normalized) ? 2 : hasSearchType(analysis.normalized) ? 1 : 0;
    if (best === -1 || tier > bestTier) {
      best = index;
      bestTier = tier;
    }
  }
  return best;
}

function formSubject(form: FormBlock, index: number): string {
  return shortText(form.label, 60) || `form block ${index}`;
}

function styleFor(model: SiteModel): TextStyle {
  return {
    color: model.palette.text,
    fontFamily: model.bodyFont,
    fontSizePx: model.baseFontPx,
    fontWeight: 400,
    italic: false,
  };
}

function replacementParagraph(model: SiteModel, form: FormBlock, reasons: readonly string[]): ParagraphBlock {
  const detail = ` ${reasons.join(' ')}`;
  const text = `This form isn’t supported in this Alpha.${detail} The form was not kept, so its controls and submit buttons are not available.`;
  return {
    kind: 'paragraph',
    align: 'left',
    runs: [{ text, style: styleFor(model) }],
    ...(form.background !== undefined ? { background: form.background } : {}),
    ...(form.box !== undefined ? { box: form.box } : {}),
    ...(form.marginTopPx !== undefined ? { marginTopPx: form.marginTopPx } : {}),
    ...(form.marginBottomPx !== undefined ? { marginBottomPx: form.marginBottomPx } : {}),
  };
}

interface RunFilterResult {
  runs: InlineRun[];
  hits: LinkHit[];
  retained: number;
  invalid: number;
  changed: boolean;
}

/** Groups consecutive runs of one link so split link words are judged as the link they form. */
function filterRuns(runs: readonly InlineRun[], anonymous: boolean): RunFilterResult {
  const occurrences: { indexes: number[]; href: string }[] = [];
  for (let index = 0; index < runs.length; index++) {
    const href = runs[index].href;
    if (href === undefined) continue;
    let occurrence = occurrences[occurrences.length - 1];
    const immediatelyPrevious = occurrence?.indexes[occurrence.indexes.length - 1] === index - 1;
    if (!occurrence || !immediatelyPrevious || occurrence.href !== href) {
      occurrence = { indexes: [], href };
      occurrences.push(occurrence);
    }
    occurrence.indexes.push(index);
  }

  const hits: LinkHit[] = [];
  const invalidIndexes = new Set<number>();
  for (const occurrence of occurrences) {
    const label = occurrence.indexes.map((index) => runs[index].text).join('');
    const link: LinkTarget = { href: occurrence.href, label, role: 'inline' };
    const insight = analyseLink(link, anonymous);
    if (insight.validity !== 'low-value') continue;
    hits.push({ link, insight });
    occurrence.indexes.forEach((index) => invalidIndexes.add(index));
  }

  let retained = 0;
  let invalid = 0;
  for (let index = 0; index < runs.length; index++) {
    const text = collapseText(runs[index].text);
    if (!CONTENT_CHARACTER.test(text)) continue;
    if (invalidIndexes.has(index)) invalid++;
    else retained++;
  }

  if (!invalidIndexes.size) return { runs: runs as InlineRun[], hits, retained, invalid, changed: false };
  const nextRuns = runs.map((run, index) => {
    if (!invalidIndexes.has(index)) return run;
    const { href: _href, ...rest } = run;
    return rest;
  });
  return { runs: nextRuns, hits, retained, invalid, changed: true };
}

interface ListFilterResult {
  list: ListBlock;
  hits: LinkHit[];
  retained: number;
  invalid: number;
  changed: boolean;
}

function filterList(list: ListBlock, anonymous: boolean): ListFilterResult {
  let hits: LinkHit[] = [];
  let retained = 0;
  let invalid = 0;
  let changed = false;
  const items = list.items.map((item) => {
    const runs = filterRuns(item.runs, anonymous);
    hits = [...hits, ...runs.hits];
    retained += runs.retained;
    invalid += runs.invalid;
    let childrenChanged = false;
    const children = item.children.map((child) => {
      const filtered = filterList(child, anonymous);
      hits = [...hits, ...filtered.hits];
      retained += filtered.retained;
      invalid += filtered.invalid;
      if (filtered.changed) childrenChanged = true;
      return filtered.list;
    });
    if (runs.changed || childrenChanged) {
      changed = true;
      return { ...item, runs: runs.runs, children };
    }
    return item;
  });
  return { list: changed ? { ...list, items } : list, hits, retained, invalid, changed };
}

interface DefinitionsFilterResult {
  block: DefinitionsBlock;
  hits: LinkHit[];
  retained: number;
  invalid: number;
  changed: boolean;
}

function filterDefinitions(block: DefinitionsBlock, anonymous: boolean): DefinitionsFilterResult {
  let hits: LinkHit[] = [];
  let retained = 0;
  let invalid = 0;
  let changed = false;
  const entries = block.entries.map((entry) => {
    const term = filterRuns(entry.term, anonymous);
    hits = [...hits, ...term.hits];
    retained += term.retained;
    invalid += term.invalid;
    let detailsChanged = false;
    const details = entry.details.map((runs) => {
      const filtered = filterRuns(runs, anonymous);
      hits = [...hits, ...filtered.hits];
      retained += filtered.retained;
      invalid += filtered.invalid;
      if (filtered.changed) detailsChanged = true;
      return filtered.runs;
    });
    if (term.changed || detailsChanged) {
      changed = true;
      return { ...entry, term: term.runs, details };
    }
    return entry;
  });
  return { block: changed ? { ...block, entries } : block, hits, retained, invalid, changed };
}

interface TableFilterResult {
  block: TableBlock;
  hits: LinkHit[];
  retained: number;
  invalid: number;
  changed: boolean;
}

function filterTable(block: TableBlock, anonymous: boolean): TableFilterResult {
  let hits: LinkHit[] = [];
  let retained = 0;
  let invalid = 0;
  let changed = false;
  let caption = block.caption;
  if (caption) {
    const filtered = filterRuns(caption, anonymous);
    hits = [...hits, ...filtered.hits];
    retained += filtered.retained;
    invalid += filtered.invalid;
    if (filtered.changed) changed = true;
    caption = filtered.runs;
  }
  const rows = block.rows.map((row) => {
    let rowChanged = false;
    const cells = row.cells.map((cell) => {
      const filtered = filterRuns(cell, anonymous);
      hits = [...hits, ...filtered.hits];
      retained += filtered.retained;
      invalid += filtered.invalid;
      if (filtered.changed) rowChanged = true;
      return filtered.runs;
    });
    if (rowChanged) {
      changed = true;
      return { ...row, cells };
    }
    return row;
  });
  return {
    block: changed ? { ...block, ...(caption !== undefined ? { caption } : {}), rows } : block,
    hits,
    retained,
    invalid,
    changed,
  };
}

function gridLinkTarget(item: LinkCard): LinkTarget {
  return {
    href: item.href,
    label: item.label,
    role: 'standalone',
    ...(item.group !== undefined ? { group: item.group } : {}),
    ...(item.current !== undefined ? { current: item.current } : {}),
    ...(item.detail !== undefined ? { detail: item.detail } : {}),
    ...(item.imageSrc !== undefined ? { imageSrc: item.imageSrc } : {}),
  };
}

interface GridFilterResult {
  block: LinkGridBlock | null;
  hits: LinkHit[];
  kept: number;
  total: number;
}

function filterGrid(grid: LinkGridBlock, anonymous: boolean): GridFilterResult {
  const hits: LinkHit[] = [];
  const items = grid.items.filter((item) => {
    const link = gridLinkTarget(item);
    const insight = analyseLink(link, anonymous);
    if (insight.validity !== 'low-value') return true;
    hits.push({ link, insight });
    return false;
  });
  if (!items.length) return { block: null, hits, kept: 0, total: grid.items.length };
  return { block: hits.length ? { ...grid, items } : grid, hits, kept: items.length, total: grid.items.length };
}

interface ImageFilterResult {
  image: ImageBlock;
  hits: LinkHit[];
  changed: boolean;
}

function filterImage(image: ImageBlock, anonymous: boolean): ImageFilterResult {
  const hits: LinkHit[] = [];
  let changed = false;
  let href = image.href;
  if (href !== undefined) {
    const captionText = image.caption?.map((run) => run.text).join('') ?? '';
    const label = collapseText(image.alt) || collapseText(captionText) || href;
    const link: LinkTarget = { href, label, role: 'standalone' };
    const insight = analyseLink(link, anonymous);
    if (insight.validity === 'low-value') {
      hits.push({ link, insight });
      href = undefined;
      changed = true;
    }
  }
  let caption = image.caption;
  if (caption) {
    const filtered = filterRuns(caption, anonymous);
    hits.push(...filtered.hits);
    if (filtered.changed) changed = true;
    caption = filtered.runs;
  }
  if (!changed) return { image, hits, changed };
  const { href: _href, caption: _caption, ...rest } = image;
  return {
    image: { ...rest, ...(href !== undefined ? { href } : {}), ...(caption !== undefined ? { caption } : {}) },
    hits,
    changed,
  };
}

interface BlockFilterResult {
  block: Block | null;
  hits: LinkHit[];
  retained: number;
  invalid: number;
  changed: boolean;
  grid?: { kept: number; total: number };
}

const dropIfOnlyInvalid = (block: Block, hits: LinkHit[], retained: number, invalid: number, changed: boolean, next: Block): BlockFilterResult => {
  if (hits.length > 0 && retained === 0) return { block: null, hits, retained, invalid, changed: true };
  return { block: hits.length ? next : block, hits, retained, invalid, changed };
};

function filterBlock(block: Block, anonymous: boolean): BlockFilterResult {
  switch (block.kind) {
    case 'heading':
    case 'paragraph':
    case 'quote': {
      const filtered = filterRuns(block.runs, anonymous);
      return dropIfOnlyInvalid(block, filtered.hits, filtered.retained, filtered.invalid, filtered.changed, { ...block, runs: filtered.runs });
    }
    case 'list': {
      const filtered = filterList(block, anonymous);
      return dropIfOnlyInvalid(block, filtered.hits, filtered.retained, filtered.invalid, filtered.changed, filtered.list);
    }
    case 'definitions': {
      const filtered = filterDefinitions(block, anonymous);
      return dropIfOnlyInvalid(block, filtered.hits, filtered.retained, filtered.invalid, filtered.changed, filtered.block);
    }
    case 'table': {
      const filtered = filterTable(block, anonymous);
      return dropIfOnlyInvalid(block, filtered.hits, filtered.retained, filtered.invalid, filtered.changed, filtered.block);
    }
    case 'links': {
      const filtered = filterGrid(block, anonymous);
      return {
        block: filtered.block,
        hits: filtered.hits,
        retained: filtered.kept,
        invalid: filtered.hits.length,
        changed: filtered.hits.length > 0 || filtered.block === null,
        grid: { kept: filtered.kept, total: filtered.total },
      };
    }
    case 'image': {
      const filtered = filterImage(block, anonymous);
      return { block: filtered.image, hits: filtered.hits, retained: 1, invalid: 0, changed: filtered.changed };
    }
    default:
      return { block, hits: [], retained: 1, invalid: 0, changed: false };
  }
}

interface FragmentPlan {
  blocks: Block[];
  diagnostics: DiagnosticSeed[];
}

function textOfRuns(runs: readonly InlineRun[]): string {
  return runs.map((run) => run.text).join('');
}

function fragmentText(block: Block): string | null {
  return block.kind === 'heading' || block.kind === 'paragraph' || block.kind === 'quote' ? textOfRuns(block.runs) : null;
}

function boilerplateFragment(text: string): boolean {
  const normalised = collapseText(text).toLowerCase().replace(/[.…!?:;]+$/u, '').trim();
  return FRAGMENT_BOILERPLATE.has(normalised);
}

function filterFragments(blocks: readonly Block[], origins: ReadonlyMap<Block, number>, protectedBlocks: ReadonlySet<Block>, personalized: boolean): FragmentPlan {
  const insight = analysePage({ blocks: [...blocks], links: [], personalized }, { personalized });
  const kept: Block[] = [];
  const drops: { index: number; text: string; reason: string }[] = [];
  const reviews: { index: number; text: string }[] = [];
  let previous: { text: string; index: number } | undefined;

  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    const text = fragmentText(block);
    if (text === null || protectedBlocks.has(block)) {
      previous = undefined;
      kept.push(block);
      continue;
    }
    const blockInsight = insight.blocks[index];
    const collapsed = collapseText(text);
    const fragmented = blockInsight.validity === 'fragmented';
    if (!fragmented) {
      previous = undefined;
      kept.push(block);
      continue;
    }
    const originalIndex = origins.get(block)!;
    if (!collapsed) {
      drops.push({ index: originalIndex, text: '', reason: 'empty text block' });
      continue;
    }
    const meaningfulShort = PRICE_STOCK_NUMBER.test(collapsed);
    if (block.kind === 'paragraph' && !meaningfulShort && boilerplateFragment(collapsed)) {
      drops.push({ index: originalIndex, text: collapsed, reason: 'generic interface boilerplate' });
      continue;
    }
    const normalised = collapsed.toLowerCase();
    // Repeated ordinary prose or product wording is content, even when short. Only interface chrome earns removal on repetition.
    const interfaceFragment = INTERFACE_FRAGMENT.has(normalised.replace(/[.…!?:;]+$/u, '').trim());
    if (block.kind === 'paragraph' && previous?.text === normalised && interfaceFragment) {
      drops.push({ index: originalIndex, text: collapsed, reason: `repeats the consecutive short interface fragment at block ${previous.index}` });
      continue;
    }
    kept.push(block);
    reviews.push({ index: originalIndex, text: collapsed });
    // Fragment runs break at headings, quotes and other structure, not merely across paragraphs.
    previous = block.kind === 'paragraph' ? { text: normalised, index: originalIndex } : undefined;
  }

  const diagnostics: DiagnosticSeed[] = [];
  if (drops.length) {
    const shown = drops.slice(0, LINK_DIAGNOSTIC_LIMIT).map((drop) => `${quoted(drop.text || '(empty)', 30)} at block ${drop.index} (${drop.reason})`);
    const remainder = drops.length - shown.length;
    diagnostics.push({
      kind: 'content',
      subject: drops.length <= 2 ? shortText(drops.map((drop) => drop.text || '(empty)').join(', '), 64) : 'Text fragments',
      action: 'drop',
      reason: `Dropped ${drops.length} disconnected short ${drops.length === 1 ? 'fragment' : 'fragments'} with no product, price, stock, number, or other meaningful structure: ${shown.join('; ')}${remainder > 0 ? `; and ${remainder} more` : ''}.`,
    });
  }
  if (reviews.length) {
    const shown = reviews.slice(0, LINK_DIAGNOSTIC_LIMIT).map((review) => `${quoted(review.text, 30)} at block ${review.index}`);
    const remainder = reviews.length - shown.length;
    diagnostics.push({
      kind: 'content',
      subject: reviews.length <= 2 ? shortText(reviews.map((review) => review.text).join(', '), 64) : 'Text fragments',
      action: 'review',
      reason: `Kept ${reviews.length} short text ${reviews.length === 1 ? 'fragment' : 'fragments'} for review rather than deleting meaningful content: ${shown.join('; ')}${remainder > 0 ? `; and ${remainder} more` : ''}. Headings and quotations are retained as structure, and prices, stock, numbers, or otherwise meaningful words are not treated as debris.`,
    });
  }
  return { blocks: kept, diagnostics };
}

interface NavigationPlan {
  nav: LinkTarget[];
  doorLinks: LinkTarget[];
  overflow: LinkTarget[];
  diagnostics: DiagnosticSeed[];
}

function diverseNavigation(nav: readonly LinkTarget[]): { ordered: LinkTarget[]; groups: { group?: string; count: number }[]; grouped: boolean } {
  const groupOrder: string[] = [];
  const queues = new Map<string, LinkTarget[]>();
  for (const link of nav) {
    const key = groupKey(link.group);
    if (!queues.has(key)) {
      queues.set(key, []);
      groupOrder.push(key);
    }
    queues.get(key)!.push(link);
  }
  const grouped = groupOrder.some((key) => key !== '') && groupOrder.length > 1;
  if (!grouped) return { ordered: [...nav], groups: groupOrder.map((group) => ({ ...(group ? { group } : {}), count: queues.get(group)!.length })), grouped };
  const ordered: LinkTarget[] = [];
  while (ordered.length < nav.length) {
    for (const key of groupOrder) {
      const queue = queues.get(key)!;
      const next = queue.shift();
      if (next) ordered.push(next);
    }
  }
  return { ordered, groups: groupOrder.map((group) => ({ ...(group ? { group } : {}), count: nav.filter((link) => groupKey(link.group) === group).length })), grouped };
}

function navigationPlan(model: SiteModel, anonymous: boolean): NavigationPlan {
  const diagnostics: DiagnosticSeed[] = [];
  const dropped: { link: LinkTarget; insight: LinkInsight; why: string }[] = [];
  const valid: LinkTarget[] = [];
  for (const link of model.links.filter((link) => link.role === 'nav')) {
    const insight = analyseLink(link, anonymous);
    if (insight.validity === 'low-value') {
      dropped.push({ link, insight, why: 'invalid or low-value' });
      continue;
    }
    if (valid.some((other) => linkKey(other.href) === linkKey(link.href))) {
      const duplicateOf = valid.find((other) => linkKey(other.href) === linkKey(link.href))!;
      dropped.push({ link, insight: analyseLink(link, anonymous), why: `duplicates ${quoted(linkLabel(duplicateOf), 36)} at the same address` });
      continue;
    }
    valid.push(link);
  }
  if (dropped.length) {
    const hits = dropped.map((drop) => ({ link: drop.link, insight: drop.insight }));
    const reasons = dropped.map((drop) => `${quoted(linkLabel(drop.link), 32)}: ${drop.why === 'invalid or low-value' ? `${drop.insight.kind} — ${shortText(drop.insight.reasons[0].detail, 64)}` : drop.why}`);
    const shown = reasons.slice(0, LINK_DIAGNOSTIC_LIMIT);
    const remainder = reasons.length - shown.length;
    diagnostics.push({
      kind: 'navigation',
      subject: hitSubject(hits, 'Navigation links'),
      action: 'drop',
      reason: `Dropped ${dropped.length} main-navigation ${dropped.length === 1 ? 'link' : 'links'} before door selection: ${shown.join('; ')}${remainder > 0 ? `; and ${remainder} more` : ''}. Basket and cart views, search, and (on a personalised page) account links remain content; accounts, checkout, basket-changing actions, files, feeds, and unreadable addresses do not become doors.`,
    });
  }

  const { ordered, groups, grouped } = diverseNavigation(valid);
  const diversity = grouped
    ? `Category-diverse door order across ${groups.length} visible groups (${groups.slice(0, LINK_DIAGNOSTIC_LIMIT).map((group) => `${shortText(group.group ?? 'ungrouped', 28)} ×${group.count}`).join(', ')}${groups.length > LINK_DIAGNOSTIC_LIMIT ? `, and ${groups.length - LINK_DIAGNOSTIC_LIMIT} more groups` : ''}): the first link of each group in first-appearance order, then additional rounds.`
    : groups.length === 1 && groups[0].group
      ? `All ${valid.length} eligible navigation links are in the single group ${quoted(groups[0].group, 36)}; their original order is preserved.`
      : `Flat navigation: original order of ${valid.length} eligible ${valid.length === 1 ? 'link' : 'links'} preserved.`;

  const pagerDrops: { link: LinkTarget; reason: string }[] = [];
  const selectedPagers: LinkTarget[] = [];
  for (const kind of PAGER_ORDER) {
    const candidates = model.links.filter((link) => link.role === 'pager' && link.pager === kind);
    let selected = false;
    for (const link of candidates) {
      const insight = analyseLink(link, anonymous);
      if (insight.validity === 'low-value') {
        pagerDrops.push({ link, reason: `${insight.kind} — ${shortText(insight.reasons[0].detail, 64)}` });
        continue;
      }
      if (selected) {
        pagerDrops.push({ link, reason: `another ${kind} pager already takes precedence` });
        continue;
      }
      selectedPagers.push({ ...link, label: PAGER_LABEL[kind] });
      selected = true;
    }
  }
  for (const link of model.links.filter((link) => link.role === 'pager' && !link.pager)) {
    pagerDrops.push({ link, reason: 'pager link has no pager kind' });
  }
  if (pagerDrops.length) {
    const shown = pagerDrops.slice(0, LINK_DIAGNOSTIC_LIMIT).map((drop) => `${quoted(linkLabel(drop.link), 32)}: ${drop.reason}`);
    const remainder = pagerDrops.length - shown.length;
    diagnostics.push({
      kind: 'navigation',
      subject: pagerDrops.length <= 2 ? shortText(pagerDrops.map((drop) => linkLabel(drop.link)).join(', '), 64) : 'Pager links',
      action: 'drop',
      reason: `Excluded ${pagerDrops.length} paging ${pagerDrops.length === 1 ? 'link' : 'links'} from door selection: ${shown.join('; ')}${remainder > 0 ? `; and ${remainder} more` : ''}. Paging links that remain keep their existing precedence and labels.`,
    });
  }

  const sidePagers = selectedPagers.filter((link) => link.pager !== 'prev' && link.pager !== 'next');
  const side: LinkTarget[] = [];
  const sideDropLabels: string[] = [];
  for (const link of [...sidePagers, ...ordered]) {
    if (side.some((other) => linkKey(other.href) === linkKey(link.href))) {
      const kept = side.find((other) => linkKey(other.href) === linkKey(link.href))!;
      sideDropLabels.push(`${quoted(linkLabel(link), 32)} duplicates ${quoted(linkLabel(kept), 32)} at the same address`);
      continue;
    }
    side.push(link);
  }
  if (sideDropLabels.length) {
    // Main-navigation duplicates are already gone, so at most one menu link can repeat each side pager.
    diagnostics.push({
      kind: 'navigation',
      subject: 'Navigation links',
      action: 'drop',
      reason: `Dropped ${sideDropLabels.length} ${sideDropLabels.length === 1 ? 'duplicate' : 'duplicates'} between paging doors and the main menu, keeping the earlier door in precedence order: ${sideDropLabels.join('; ')}.`,
    });
  }

  const doorLinks = side.slice(0, DOOR_LIMIT);
  const overflow = side.slice(DOOR_LIMIT);
  if (doorLinks.length) {
    diagnostics.push({
      kind: 'navigation',
      subject: 'Main navigation',
      action: 'door',
      reason: `Hanging ${doorLinks.length} of ${side.length} eligible doors, within the ${DOOR_LIMIT}-door room limit, in display policy: ${doorLinks.map((link) => quoted(linkLabel(link), 24)).join(', ')}. ${sidePagers.length ? `Paging doors come first (${sidePagers.map((link) => linkLabel(link)).join(', ')}), ahead of the menu. ` : ''}${diversity}`,
    });
  } else {
    diagnostics.push({
      kind: 'navigation',
      subject: 'Main navigation',
      action: 'review',
      reason: `No eligible main-navigation or side paging doors to hang. ${diversity}`,
    });
  }
  if (overflow.length) {
    const shown = overflow.slice(0, LINK_DIAGNOSTIC_LIMIT).map((link) => quoted(linkLabel(link), 32));
    const remainder = overflow.length - shown.length;
    diagnostics.push({
      kind: 'navigation',
      subject: 'Navigation overflow',
      action: 'overflow',
      reason: `${overflow.length} eligible ${overflow.length === 1 ? 'link is' : 'links are'} beyond the ${DOOR_LIMIT}-door limit and retained for the entrance-adjacent overflow board in the same display policy: ${shown.join(', ')}${remainder > 0 ? `, and ${remainder} more` : ''}.`,
    });
  }
  return { nav: ordered, doorLinks, overflow, diagnostics };
}

/**
 * Turns page intelligence into the cabin's planning decisions.
 *
 * The result is a plan, not a rendered building: `blocks` still contains the primary form because
 * `planBuilding` removes it for the podium later. Navigation is already in display policy, but rooms,
 * posters, features and podiums are not sized or placed here.
 */
export function planCabinPage(model: SiteModel): CabinPagePlan {
  const diagnostics: DiagnosticSeed[] = [];
  const anonymous = !model.personalized;
  const originalInsight = analysePage({ blocks: model.blocks, links: model.links, personalized: model.personalized }, { personalized: model.personalized });

  const formAnalyses = new Map<Block, FormAnalysis>();
  const firstBySignature = new Map<string, { index: number; form: FormBlock }>();
  const duplicateOf = new Map<Block, { index: number; form: FormBlock }>();
  for (const [index, block] of model.blocks.entries()) {
    if (block.kind !== 'form') continue;
    const analysis = analyseFormForPlan(block);
    formAnalyses.set(block, analysis);
    const first = firstBySignature.get(analysis.signature);
    if (first) duplicateOf.set(block, first);
    else firstBySignature.set(analysis.signature, { index, form: block });
  }

  const preliminary: Block[] = [];
  const origins = new Map<Block, number>();
  const protectedBlocks = new Set<Block>();
  for (const [index, block] of model.blocks.entries()) {
    if (block.kind === 'form') {
      const duplicate = duplicateOf.get(block);
      if (duplicate) {
        diagnostics.push({
          kind: 'form',
          subject: formSubject(block, index),
          action: 'drop',
          reason: `Repeats the ${formAnalyses.get(block)!.search ? 'search ' : ''}form ${quoted(formSubject(duplicate.form, duplicate.index), 40)} at block ${duplicate.index} in content order, with the same intent, fields, action, method, and submitted state (including hidden field values). Keeping the first form and dropping this later repeat.`,
        });
        continue;
      }
      const reasons = originalInsight.blocks[index].reasons
        .filter((reason) => reason.code === 'unsupported-form')
        .map((reason) => reason.detail);
      const uniqueReasons = [...new Set(reasons)];
      if (uniqueReasons.length) {
        const paragraph = replacementParagraph(model, block, uniqueReasons);
        protectedBlocks.add(paragraph);
        preliminary.push(paragraph);
        origins.set(paragraph, index);
        diagnostics.push({
          kind: 'form',
          subject: formSubject(block, index),
          action: 'replace unsupported form',
          reason: `${uniqueReasons.join(' ')} The form is not usable by this Alpha, so it was replaced with a non-control explanation; its fields and submit buttons were not kept and no field values or credentials were copied into the page.`,
        });
        continue;
      }
      preliminary.push(block);
      origins.set(block, index);
      continue;
    }
    preliminary.push(block);
    origins.set(block, index);
  }

  const filteredBlocks: Block[] = [];
  const filteredOrigins = new Map<Block, number>();
  for (const block of preliminary) {
    const index = origins.get(block)!;
    if (block.kind === 'form') {
      filteredBlocks.push(block);
      filteredOrigins.set(block, index);
      continue;
    }
    const filtered = filterBlock(block, anonymous);
    if (!filtered.block) {
      if (block.kind === 'links') {
        const total = filtered.grid!.total;
        diagnostics.push({
          kind: 'content',
          subject: filtered.hits.length ? hitSubject(filtered.hits, `links block ${index}`) : `links block ${index}`,
          action: 'drop',
          reason: total === 0
            ? `Dropped links grid block ${index} because it had no links to show.`
            : `Dropped links grid block ${index} because every one of its ${total} ${total === 1 ? 'link is' : 'links are'} invalid or low-value for this page: ${summariseHits(filtered.hits)}. No content link remains for a board.`,
        });
      } else {
        diagnostics.push({
          kind: 'content',
          subject: hitSubject(filtered.hits, `${block.kind} block ${index}`),
          action: 'drop',
          reason: `Dropped ${block.kind} block ${index} because it consisted only of invalid, low-value link runs: ${summariseHits(filtered.hits)}. Their words were not kept as actionable controls or as a standalone link block.`,
        });
      }
      continue;
    }
    if (filtered.changed) {
      if (block.kind === 'links') {
        diagnostics.push({
          kind: 'content',
          subject: hitSubject(filtered.hits, `links block ${index}`),
          action: 'drop',
          reason: `Trimmed links grid block ${index}: dropped ${filtered.hits.length} invalid or low-value ${filtered.hits.length === 1 ? 'link' : 'links'} (${summariseHits(filtered.hits)}), keeping ${filtered.grid!.kept} content ${filtered.grid?.kept === 1 ? 'link' : 'links'} on the board.`,
        });
      } else {
        diagnostics.push({
          kind: 'content',
          subject: hitSubject(filtered.hits, `${block.kind} block ${index}`),
          action: 'unlink',
          reason: `Removed the link destination from ${filtered.hits.length} low-value ${filtered.hits.length === 1 ? 'link' : 'links'} in ${block.kind} block ${index} while keeping its visible words as content: ${summariseHits(filtered.hits)}.`,
        });
      }
    }
    filteredBlocks.push(filtered.block);
    filteredOrigins.set(filtered.block, index);
  }

  const fragmented = filterFragments(filteredBlocks, filteredOrigins, protectedBlocks, model.personalized ?? false);
  diagnostics.push(...fragmented.diagnostics);

  const finalOrigins = new Map<Block, number>();
  for (const block of fragmented.blocks) finalOrigins.set(block, filteredOrigins.get(block)!);

  const contentKept = fragmented.blocks.filter((block) => block.kind !== 'form').length;
  if (contentKept > 0) {
    diagnostics.push({
      kind: 'content',
      subject: 'Page content',
      action: 'review',
      reason: `${contentKept} non-form content ${contentKept === 1 ? 'block is' : 'blocks are'} present after validity, duplicate, and fragment decisions; ordinary substantive text, media, tables, lists, and link grids were retained rather than rewritten.`,
    });
  }

  const analysedBlocks = fragmented.blocks.map((block) => (block.kind === 'form' ? formAnalyses.get(block)! : null));
  const searchIndex = preferredSearchIndex(analysedBlocks, fragmented.blocks);
  const searchBlock = searchIndex >= 0 ? (fragmented.blocks[searchIndex] as FormBlock) : null;

  const posts = fragmented.blocks.filter(
    (block): block is FormBlock => block.kind === 'form' && block.method === 'post' && block.controls.some(isSubmitter),
  );
  const singlePost = posts.length === 1 ? posts[0] : null;
  const searchCandidates = fragmented.blocks.flatMap((block, index) => {
    if (block.kind !== 'form') return [];
    const analysis = analysedBlocks[index];
    return analysis && isSearchCandidate(analysis) ? [block] : [];
  });
  const primary = singlePost ?? searchBlock;
  const primarySearch = !!primary && searchCandidates.includes(primary);

  let displayBlocks = [...fragmented.blocks];
  if (searchBlock) {
    const before = displayBlocks.indexOf(searchBlock);
    const buried = before >= SEARCH_PROMINENCE_WINDOW;
    const competingTask = !!singlePost && !searchCandidates.includes(singlePost);
    const shouldHoist = before > 0 && (buried || !competingTask);
    const origin = finalOrigins.get(searchBlock)!;
    const preference = roleHasSearch(searchBlock) ? 'its explicit search role' : hasSearchType(searchBlock) ? 'its search input' : 'its search label, field name, or other search evidence';
    if (shouldHoist) {
      displayBlocks = [searchBlock, ...displayBlocks.filter((block) => block !== searchBlock)];
      diagnostics.push({
        kind: 'search',
        subject: formSubject(searchBlock, origin),
        action: 'hoist',
        reason: `Preferred site search ${quoted(formSubject(searchBlock, origin), 48)} by ${preference} over other search forms in content order. It was at display block ${before} (original block ${origin})${competingTask ? ', behind page content, so it was moved to the front wall while the competing POST form kept the podium' : ' and there was no higher-priority supported POST task podium, so it was moved to the front rather than left buried'}; the block is moved once, not copied, and remains available for the podium decision.`,
      });
    } else {
      diagnostics.push({
        kind: 'search',
        subject: formSubject(searchBlock, origin),
        action: 'keep',
        reason: before === 0
          ? `Preferred site search ${quoted(formSubject(searchBlock, origin), 48)} by ${preference}; it is already the first display block, so no hoist was needed.`
          : `Preferred site search ${quoted(formSubject(searchBlock, origin), 48)} by ${preference}; it is already within the first ${SEARCH_PROMINENCE_WINDOW} display blocks at index ${before}, and the other supported POST form ${quoted(formSubject(singlePost!, finalOrigins.get(singlePost!)!), 48)} remains the priority podium, so its wall placement was preserved.`,
      });
    }
  }

  if (primary) {
    const origin = finalOrigins.get(primary)!;
    if (primarySearch && !singlePost) {
      diagnostics.push({
        kind: 'podium',
        subject: formSubject(primary, origin),
        action: 'podium',
        reason: `${primary.method === 'post' ? 'This POST search form' : 'This GET search form'} is the preferred site search and there is no supported single usable POST podium form on the page, so it takes the primary podium even though it is a search rather than a product or contact task form.`,
      });
    } else if (primarySearch) {
      diagnostics.push({
        kind: 'podium',
        subject: formSubject(primary, origin),
        action: 'podium',
        reason: `The only supported POST form with a usable submit button is site search ${quoted(formSubject(primary, origin), 48)}, so under the existing single-POST rule it takes the primary podium and is reported as a search podium.`,
      });
    } else {
      diagnostics.push({
        kind: 'podium',
        subject: formSubject(primary, origin),
        action: 'podium',
        reason: `The only supported POST form with a usable submit button is ${quoted(formSubject(primary, origin), 48)} at block ${origin}; under the existing single-POST rule it stays primary and will take the podium${searchBlock ? `, while preferred search ${quoted(formSubject(searchBlock, finalOrigins.get(searchBlock)!), 48)} may be hoisted onto the first wall but does not take the podium` : ''}.`,
      });
    }
  } else {
    const postCount = posts.length;
    diagnostics.push({
      kind: 'podium',
      subject: 'Primary form',
      action: 'review',
      reason: postCount > 1
        ? `${postCount} supported POST forms have usable submit buttons, so the existing single-POST rule selects no primary and no podium form; no search form was eligible to relieve the page either.`
        : `No supported form qualifies for the primary podium: ${fragmented.blocks.some((block) => block.kind === 'form') ? 'no preferred usable site search was found, and no single supported POST form with a usable submit button exists' : 'the page has no supported form to place there'}.`,
    });
  }

  const navPlan = navigationPlan(model, anonymous);
  diagnostics.push(...navPlan.diagnostics);

  const pageAction = analysePageAction({ pageUrl: model.url, blocks: displayBlocks, taskPost: singlePost, personalized: model.personalized });
  let acceptedAction: AcceptedPageAction | undefined;
  if (pageAction.status === 'accepted') {
    acceptedAction = pageAction;
    const podiumContext = primary
      ? ` Preferred form ${quoted(formSubject(primary, finalOrigins.get(primary)!), 48)} remains the real form podium; this link is not a second podium or a form.`
      : ' No supported form qualifies for the podium, so the link stands as the page’s emphasised poster action rather than a form.';
    diagnostics.push({
      kind: 'feature',
      subject: pageAction.label,
      action: 'emphasise poster CTA',
      reason: `${pageAction.reason}${podiumContext} It stays where the outcome content appears in the reading order, as a real link hotspot rather than a podium control, form submission, or basket mutation.`,
    });
  } else if (pageAction.status === 'rejected') {
    diagnostics.push({
      kind: 'content',
      subject: pageAction.label,
      action: 'ordinary poster link',
      reason: pageAction.reason,
    });
  }

  const finalDiagnostics: CabinDiagnostic[] = diagnostics.map((diagnostic, index) => ({ id: `d${index + 1}`, ...diagnostic }));
  return {
    blocks: displayBlocks,
    nav: navPlan.nav,
    doorLinks: navPlan.doorLinks,
    overflow: navPlan.overflow,
    search: searchBlock,
    primary,
    primarySearch,
    ...(acceptedAction ? { pageAction: acceptedAction } : {}),
    diagnostics: finalDiagnostics,
  };
}
