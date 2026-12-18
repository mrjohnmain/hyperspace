import type { Block, FormBlock, FormControl, InlineRun, ListBlock, SiteModel } from '../site/model';

export interface FormOutcomePageModel {
  url?: string;
  title?: string;
  problem?: string;
  problemStatus?: number;
  blocks?: readonly Block[];
  links?: SiteModel['links'];
  palette?: unknown;
  style?: unknown;
  fonts?: unknown;
  logo?: unknown;
  baseFontPx?: number;
  headingFont?: string;
  bodyFont?: string;
}

export type FormNavigationDecision =
  | { kind: 'enter' }
  | { kind: 'stay'; reason: 'error' | 'no-content' | 'unchanged'; message: string };

const norm = (value: string | undefined | null): string =>
  (value ?? '').normalize('NFKC').replace(/\s+/gu, ' ').trim();

const VOLATILE_QUERY = new Set([
  '_token', 'csrf', 'csrf_token', 'csrfmiddlewaretoken', 'csrftoken',
  'authenticity_token', 'requestverificationtoken', '__requestverificationtoken',
  '_wpnonce', 'nonce', 'form_key', 'formkey',
]);

const normalizedUrl = (href: string | undefined): string => {
  const raw = norm(href);
  if (!raw) return '';
  try {
    const url = new URL(raw, 'https://hyperspace.local/');
    for (const key of [...url.searchParams.keys()]) {
      if (VOLATILE_QUERY.has(key.toLowerCase())) url.searchParams.delete(key);
    }
    const absolute = /^[a-z][a-z\d+.-]*:/i.test(raw) || raw.startsWith('//');
    return absolute ? url.toString() : `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return raw;
  }
};

const stable = (value: unknown): string => {
  const canonicalize = (input: unknown): unknown => {
    if (input === undefined || typeof input === 'function' || typeof input === 'symbol') return undefined;
    if (input === null || typeof input === 'number' || typeof input === 'boolean') return Number.isNaN(input as number) ? null : input;
    if (typeof input === 'bigint') return String(input);
    if (typeof input === 'string') return norm(input);
    if (Array.isArray(input)) return input.map(canonicalize).filter((item) => item !== undefined);
    if (typeof input === 'object') {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(input as Record<string, unknown>).sort()) {
        const item = canonicalize((input as Record<string, unknown>)[key]);
        if (item !== undefined) out[key] = item;
      }
      return out;
    }
    return String(input);
  };
  return JSON.stringify(canonicalize(value));
};

const normalizedRuns = (runs: readonly InlineRun[] | undefined): unknown[] =>
  (runs ?? []).map((run) => ({ text: norm(run.text), ...(run.href ? { href: normalizedUrl(run.href) } : {}) }));

const isHiddenControl = (control: FormControl): boolean =>
  norm(control.type).toLowerCase() === 'hidden' || control.visible === false;

const fieldsetFor = (form: FormBlock, control: FormControl): { legend: string; disabled: boolean } | undefined => {
  if (!control.fieldset) return undefined;
  const fieldset = form.fieldsets?.find((item) => item.id === control.fieldset || item.key === control.fieldset);
  return fieldset ? { legend: norm(fieldset.legend), disabled: !!fieldset.disabled } : undefined;
};

const normalizedControl = (form: FormBlock, control: FormControl, includeValues: boolean): unknown => {
  const type = norm(control.type).toLowerCase();
  const select = control.tag === 'select' || type.startsWith('select');
  const choice = type === 'checkbox' || type === 'radio';
  const options = control.options?.map((option) => ({
    value: norm(option.value),
    label: norm(option.label),
    ...(includeValues ? { selected: !!option.selected } : {}),
    disabled: !!option.disabled,
    ...(option.group ? { group: norm(option.group) } : {}),
  }));
  const state: Record<string, unknown> = {};
  if (includeValues) {
    if (type !== 'password') state.value = norm(control.value);
    if (choice) state.checked = !!control.checked;
  } else if (choice) {
    state.value = norm(control.value);
  } else if (!select && control.tag === 'button') {
    state.value = norm(control.value);
  }
  return {
    tag: norm(control.tag).toLowerCase(),
    type,
    ...(control.name !== undefined ? { name: norm(control.name) } : {}),
    label: norm(control.label),
    ...(control.detail ? { detail: norm(control.detail) } : {}),
    ...(fieldsetFor(form, control) ? { fieldset: fieldsetFor(form, control) } : {}),
    disabled: !!control.disabled,
    readOnly: !!control.readOnly,
    required: !!control.required,
    ...(control.multiple ? { multiple: true } : {}),
    ...(options ? { options } : {}),
    ...(control.placeholder ? { placeholder: norm(control.placeholder) } : {}),
    ...(control.autocomplete ? { autocomplete: norm(control.autocomplete) } : {}),
    ...(control.min !== undefined ? { min: norm(control.min) } : {}),
    ...(control.max !== undefined ? { max: norm(control.max) } : {}),
    ...(control.step !== undefined ? { step: norm(control.step) } : {}),
    ...(control.minLength !== undefined ? { minLength: control.minLength } : {}),
    ...(control.maxLength !== undefined ? { maxLength: control.maxLength } : {}),
    ...(control.pattern !== undefined ? { pattern: norm(control.pattern) } : {}),
    ...(control.size !== undefined ? { size: control.size } : {}),
    ...(control.rows !== undefined ? { rows: control.rows } : {}),
    ...(control.cols !== undefined ? { cols: control.cols } : {}),
    ...(control.buttonType ? { buttonType: norm(control.buttonType) } : {}),
    ...(control.formAction !== undefined ? { formAction: normalizedUrl(control.formAction) } : {}),
    ...(control.formMethod ? { formMethod: norm(control.formMethod).toLowerCase() } : {}),
    ...(control.formEnctype ? { formEnctype: norm(control.formEnctype).toLowerCase() } : {}),
    ...(control.formNoValidate ? { formNoValidate: true } : {}),
    ...(control.formTarget ? { formTarget: norm(control.formTarget) } : {}),
    ...state,
  };
};

const normalizedForm = (form: FormBlock, includeValues: boolean): unknown => {
  const controls = (form.controls ?? []).filter((control) => !isHiddenControl(control));
  const defaultSubmitter = form.defaultSubmitter
    ? controls.find((control) => control.id === form.defaultSubmitter)
    : undefined;
  return {
    kind: 'form',
    label: norm(form.label),
    ...(form.role ? { role: norm(form.role) } : {}),
    action: normalizedUrl(form.action),
    method: norm(form.method).toLowerCase(),
    enctype: norm(form.enctype).toLowerCase(),
    ...(form.target ? { target: norm(form.target) } : {}),
    ...(form.autocomplete ? { autocomplete: norm(form.autocomplete) } : {}),
    noValidate: !!form.noValidate,
    fieldsets: (form.fieldsets ?? []).map((fieldset) => ({ legend: norm(fieldset.legend), disabled: !!fieldset.disabled })),
    controls: controls.map((control) => normalizedControl(form, control, includeValues)),
    ...(defaultSubmitter ? { defaultSubmitter: { tag: norm(defaultSubmitter.tag), type: norm(defaultSubmitter.type).toLowerCase(), label: norm(defaultSubmitter.label), value: norm(defaultSubmitter.value) } } : {}),
    ...(form.unsupported?.length ? { unsupported: form.unsupported.map(norm) } : {}),
    ...(form.inlineHandlers?.length ? { inlineHandlers: form.inlineHandlers.map((handler) => ({ event: norm(handler.event), element: norm(handler.element), scope: norm(handler.scope) })) } : {}),
  };
};

const normalizedList = (list: ListBlock, includeFormValues: boolean): unknown => ({
  kind: 'list',
  ordered: !!list.ordered,
  markers: !!list.markers,
  ...(list.markerType ? { markerType: norm(list.markerType) } : {}),
  start: list.start,
  items: (list.items ?? []).map((item) => ({ runs: normalizedRuns(item.runs), children: (item.children ?? []).map((child) => normalizedList(child, includeFormValues)) })),
});

const normalizedBlock = (block: Block, includeFormValues: boolean): unknown => {
  switch (block.kind) {
    case 'heading':
    case 'paragraph':
    case 'quote':
      return { kind: block.kind, ...(block.kind === 'heading' ? { level: block.level } : {}), align: block.align, runs: normalizedRuns(block.runs) };
    case 'list':
      return normalizedList(block, includeFormValues);
    case 'code':
      return { kind: 'code', text: norm(block.text) };
    case 'image':
      return {
        kind: 'image',
        src: normalizedUrl(block.src),
        alt: norm(block.alt),
        ...(block.href ? { href: normalizedUrl(block.href) } : {}),
        ...(block.caption?.length ? { caption: normalizedRuns(block.caption) } : {}),
        ...(block.cover ? { cover: true } : {}),
      };
    case 'table':
      return {
        kind: 'table',
        ...(block.caption?.length ? { caption: normalizedRuns(block.caption) } : {}),
        rows: (block.rows ?? []).map((row) => ({
          header: !!row.header,
          cells: (row.cells ?? []).map(normalizedRuns),
          ...(row.cellStyles ? { cellStyles: row.cellStyles.map((cell) => ({ ...(cell.align ? { align: cell.align } : {}), ...(cell.rowHeader ? { rowHeader: true } : {}) })) } : {}),
        })),
      };
    case 'rule':
      return { kind: 'rule', color: norm(block.color) };
    case 'links':
      return {
        kind: 'links',
        items: (block.items ?? []).map((item) => ({
          href: normalizedUrl(item.href),
          label: norm(item.label),
          ...(item.detail ? { detail: norm(item.detail) } : {}),
          ...(item.description ? { description: norm(item.description) } : {}),
          ...(item.imageSrc ? { imageSrc: normalizedUrl(item.imageSrc) } : {}),
          ...(item.group ? { group: norm(item.group) } : {}),
          ...(item.current ? { current: true } : {}),
        })),
      };
    case 'definitions':
      return {
        kind: 'definitions',
        entries: (block.entries ?? []).map((entry) => ({ term: normalizedRuns(entry.term), details: (entry.details ?? []).map(normalizedRuns) })),
      };
    case 'form':
      return normalizedForm(block, includeFormValues);
    default:
      return { kind: norm((block as { kind?: string }).kind) };
  }
};

const normalizedLinks = (links: SiteModel['links'] | undefined): unknown[] =>
  (links ?? []).map((link) => ({
    href: normalizedUrl(link.href),
    label: norm(link.label),
    ...(link.detail ? { detail: norm(link.detail) } : {}),
    role: norm(link.role),
    ...(link.imageSrc ? { imageSrc: normalizedUrl(link.imageSrc) } : {}),
    ...(link.pager ? { pager: norm(link.pager) } : {}),
    ...(link.group ? { group: norm(link.group) } : {}),
    ...(link.current ? { current: true } : {}),
  }));

const normalizedFonts = (fonts: unknown): unknown => {
  if (!Array.isArray(fonts)) return fonts === undefined ? null : fonts;
  return fonts.map((font) => font && typeof font === 'object'
    ? {
        family: norm((font as { family?: string }).family),
        src: normalizedUrl((font as { src?: string }).src),
        weight: norm((font as { weight?: string }).weight),
        style: norm((font as { style?: string }).style),
        ...((font as { unicodeRange?: string }).unicodeRange ? { unicodeRange: norm((font as { unicodeRange?: string }).unicodeRange) } : {}),
      }
    : font);
};

const normalizedLogo = (logo: unknown): unknown => {
  if (!logo || typeof logo !== 'object') return logo === undefined ? null : logo;
  const value = logo as { src?: string; alt?: string; background?: string; fallbacks?: readonly string[] };
  return {
    src: normalizedUrl(value.src),
    alt: norm(value.alt),
    ...(value.background ? { background: norm(value.background) } : {}),
    ...(value.fallbacks ? { fallbacks: value.fallbacks.map(normalizedUrl) } : {}),
  };
};

export function formOutcomeFingerprint(model: FormOutcomePageModel): string {
  return stable({
    title: norm(model.title),
    blocks: (model.blocks ?? []).map((block) => normalizedBlock(block, true)),
    links: normalizedLinks(model.links),
    palette: model.palette ?? null,
    style: typeof model.style === 'function' ? null : model.style ?? null,
    fonts: normalizedFonts(model.fonts),
    logo: normalizedLogo(model.logo),
    baseFontPx: model.baseFontPx ?? null,
    headingFont: norm(model.headingFont),
    bodyFont: norm(model.bodyFont),
  });
}

const runsText = (runs: readonly InlineRun[] | undefined): string =>
  norm((runs ?? []).map((run) => run.text).join(''));

const listTexts = (list: ListBlock): string[] =>
  (list.items ?? []).flatMap((item) => [runsText(item.runs), ...(item.children ?? []).flatMap(listTexts)]);

const normalizedText = (text: string): string =>
  norm(text)
    .toLocaleLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/java\s+script/g, 'javascript')
    .replace(/[‐‑‒–—]/g, '-');

const placeholderText = (text: string): string =>
  normalizedText(text).replace(/[.,;:!?…()[\]{}"']/g, ' ').replace(/\s+/g, ' ').trim();

const JS_PLACEHOLDER = [
  /\b(?:please\s+)?(?:enable|turn on|activate|allow)\s+(?:javascript|js)\b/,
  /\b(?:this|our|the|current|your)?\s*(?:site|page|application|app|website|web app|store|shop)?\s*(?:requires?|required|needs?)\s+(?:javascript|js)\b/,
  /\b(?:you|we)\s+(?:need|needs)\s+(?:to\s+)?(?:enable\s+|turn on\s+)?(?:javascript|js)\b/,
  /\b(?:javascript|js)\s+(?:and\s+cookies\s+)?(?:is\s+|are\s+)?(?:required|needed|disabled|unavailable|off)\b/,
  /\b(?:javascript|js)\s+must\s+be\s+enabled\b/,
  /\benable\s+(?:javascript|js)\s+and\s+cookies\b/,
  /\bwithout\s+(?:javascript|js)\b/,
];

const LOADING_ALLOWED = new Set([
  'a', 'an', 'the', 'your', 'our', 'this', 'site', 'page', 'app', 'application', 'website',
  'results', 'result', 'search', 'products', 'product', 'items', 'item', 'content', 'data',
  'orders', 'order', 'basket', 'cart', 'please', 'wait', 'for', 'moment', 'while', 'we',
  'load', 'loading', 'get', 'getting', 'ready', 'preparing', 'initializing', 'initialising',
  'fetching', 'one', 'just', 'best', 'experience', 'stand', 'by', 'is', 'are',
  'still',
]);

const loadingPlaceholder = (text: string): boolean => {
  const unquoted = placeholderText(normalizedText(text).replace(/'[^']*'|"[^"]*"/g, ' ')).replace(/\s+/g, ' ').trim();
  const tokens = unquoted.split(' ').filter(Boolean);
  if (!tokens.length) return false;
  if (tokens[0] === 'please' && tokens[1] === 'wait') return tokens.slice(2).every((token) => LOADING_ALLOWED.has(token));
  if (tokens[0] === 'please' && tokens[1] === 'stand' && tokens[2] === 'by') return true;
  if (tokens[0] === 'just' && tokens[1] === 'a' && tokens[2] === 'moment') return tokens.slice(3).every((token) => LOADING_ALLOWED.has(token));
  if (tokens[0] === 'one' && tokens[1] === 'moment') return tokens.slice(2).every((token) => LOADING_ALLOWED.has(token));
  const loadingIndex = tokens.findIndex((token) => ['loading', 'fetching', 'preparing', 'initializing', 'initialising', 'getting'].includes(token));
  if (loadingIndex < 0) return false;
  return tokens.every((token, index) => index === loadingIndex || LOADING_ALLOWED.has(token));
};

const boilerplatePlaceholder = (text: string): boolean => {
  const s = placeholderText(text);
  if (!s) return true;
  if (/^(?:skip to (?:main |the )?(?:content|navigation|nav)|back to top|all rights reserved)$/.test(s)) return true;
  if (/^(?:\(c\)|©|copyright)(?:\s|$)/.test(normalizedText(text).trim())) return true;
  if (loadingPlaceholder(text)) return true;
  return s.length <= 180 && JS_PLACEHOLDER.some((pattern) => pattern.test(s));
};

const visibleControls = (form: FormBlock): FormControl[] =>
  (form.controls ?? []).filter((control) => !isHiddenControl(control));

const contentInfo = (model: FormOutcomePageModel, reference?: FormOutcomePageModel): { readableStructure: boolean; texts: string[] } => {
  const referenceForms = (reference?.blocks ?? []).filter((block): block is FormBlock => block.kind === 'form');
  const referenceSignatures = new Set(referenceForms.map((form) => stable(normalizedForm(form, false))));
  let readableStructure = false;
  const texts: string[] = [];
  for (const block of model.blocks ?? []) {
    switch (block.kind) {
      case 'heading':
      case 'paragraph':
      case 'quote':
        texts.push(runsText(block.runs));
        break;
      case 'list':
        texts.push(...listTexts(block));
        break;
      case 'code':
        texts.push(norm(block.text));
        break;
      case 'image':
        if (norm(block.src) || norm(block.alt) || (block.caption ?? []).some((run) => norm(run.text))) readableStructure = true;
        if (block.caption?.length) texts.push(runsText(block.caption));
        break;
      case 'table':
        if ((block.rows ?? []).length) readableStructure = true;
        if (block.caption?.length) texts.push(runsText(block.caption));
        for (const row of block.rows ?? []) for (const cell of row.cells ?? []) texts.push(runsText(cell));
        break;
      case 'links':
        if ((block.items ?? []).some((item) => norm(item.href) || norm(item.label) || norm(item.imageSrc))) readableStructure = true;
        for (const item of block.items ?? []) texts.push(norm(`${item.label} ${item.description ?? ''}`));
        break;
      case 'definitions':
        if ((block.entries ?? []).length) readableStructure = true;
        for (const entry of block.entries ?? []) {
          texts.push(runsText(entry.term));
          for (const detail of entry.details ?? []) texts.push(runsText(detail));
        }
        break;
      case 'form': {
        const controls = visibleControls(block);
        const hasVisible = controls.length > 0;
        const newForm = !reference && hasVisible
          ? true
          : hasVisible && !referenceSignatures.has(stable(normalizedForm(block, false)));
        if (reference ? newForm : hasVisible) readableStructure = true;
        else if (!hasVisible) {
          const legends = (block.fieldsets ?? []).map((fieldset) => norm(fieldset.legend)).filter(Boolean);
          if (legends.some((legend) => !boilerplatePlaceholder(legend))) readableStructure = true;
        }
        break;
      }
      case 'rule':
        break;
      default:
        if (norm((block as { kind?: string }).kind)) readableStructure = true;
        break;
    }
  }
  return { readableStructure, texts };
};

const errorDetail = (model: FormOutcomePageModel): string => {
  const status = typeof model.problemStatus === 'number' && Number.isFinite(model.problemStatus)
    ? String(Math.trunc(model.problemStatus))
    : '';
  const rawProblem = norm(model.problem);
  const problem = rawProblem.length > 60 ? `${rawProblem.slice(0, 59).trimEnd()}…` : rawProblem;
  if (status && problem) return `HTTP ${status}: ${problem}`;
  if (status) return `HTTP ${status}`;
  return problem;
};

const isErrorResponse = (model: FormOutcomePageModel): boolean =>
  !!norm(model.problem) || (typeof model.problemStatus === 'number' && Number.isFinite(model.problemStatus));

const readableContent = (model: FormOutcomePageModel, reference?: FormOutcomePageModel): boolean => {
  if (isErrorResponse(model)) return false;
  const content = contentInfo(model, reference);
  return content.readableStructure || content.texts.some((text) => {
    const trimmed = norm(text);
    return trimmed.length > 0 && !boilerplatePlaceholder(trimmed);
  });
};

const errorMessage = (model: FormOutcomePageModel): string =>
  `The site answered with ${errorDetail(model)}. Your entries are still on the form.`;

const NO_CONTENT_MESSAGE = 'This page didn’t provide readable results. It may need JavaScript; your entries are still here. Try an ordinary browser.';
const UNCHANGED_MESSAGE = 'The site returned the same page for this request. No new results or content were shown; your entries are still here.';

export function classifyFormNavigationOutcome(current: FormOutcomePageModel, outcome: FormOutcomePageModel): FormNavigationDecision {
  if (isErrorResponse(outcome)) return { kind: 'stay', reason: 'error', message: errorMessage(outcome) };
  if (!readableContent(outcome, current)) return { kind: 'stay', reason: 'no-content', message: NO_CONTENT_MESSAGE };
  if (readableContent(current, undefined) && formOutcomeFingerprint(current) === formOutcomeFingerprint(outcome)) {
    return { kind: 'stay', reason: 'unchanged', message: UNCHANGED_MESSAGE };
  }
  return { kind: 'enter' };
}

export function formNavigationFailureMessage(error: unknown): string {
  const rawReason = norm(error instanceof Error ? error.message : error == null ? '' : String(error));
  const reason = (rawReason.length > 60 ? `${rawReason.slice(0, 59).trimEnd()}…` : rawReason) || 'something went wrong';
  return `Couldn’t open this page: ${reason}. Your entries are still on the form.`;
}
