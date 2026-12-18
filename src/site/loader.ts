/** Fetches a URL through the proxy and turns it into a SiteModel. */
import { isErrorTitle } from './errorTitle';
import { extractSite } from './extract';
import { chooseUsableLogo } from './logoCheck';
import { aliasFaces, browserFonts, loadFaces, relevantFaces } from './fonts';
import type { Block, FontFaceDef, InlineRun, ListBlock, SiteModel } from './model';
import { pageKey, proxied } from './proxyUrl';
import { prepareDocument } from './sanitize';

const IFRAME_TIMEOUT_MS = 8000;

export class SiteLoadError extends Error {
  /** The site's own HTTP status, when it answered with an error rather than not at all. */
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

export interface FetchedPage {
  body: string;
  contentType: string;
  finalUrl: string;
  /** False for a site's own error page. */
  ok?: boolean;
  status?: number;
  /** True when the proxy saw or set site cookies for this page; its contents are per-browser. */
  personalized?: boolean;
}

/** Fetches through the proxy, distinguishing proxy failures from a site's own error pages. */
export async function fetchPage(url: string, fetchFn: typeof fetch = fetch): Promise<FetchedPage> {
  let response: Response;
  try {
    response = await fetchFn(proxied(url));
  } catch {
    throw new SiteLoadError('The proxy could not be reached');
  }
  if (response.headers.get('X-Proxy-Error')) throw new SiteLoadError(await response.text());
  const contentType = response.headers.get('Content-Type') ?? '';
  const final = response.headers.get('X-Final-URL');
  if (!response.ok && !/html/i.test(contentType)) throw new SiteLoadError(`The site responded with ${response.status}`, response.status);
  let body: string;
  try {
    body = await response.text();
  } catch {
    // The connection dropped part way through the page.
    throw new SiteLoadError('The page stopped arriving part way through');
  }
  const personalized = response.headers.get('X-HyperSpace-Personalized') === '1';
  return { body, contentType, finalUrl: final ? decodeHeaderUrl(final) : url, ok: response.ok, status: response.status, ...(personalized ? { personalized: true } : {}) };
}

/** The proxy escapes the final address to keep the header ASCII; a malformed one is taken as it is. */
function decodeHeaderUrl(value: string): string {
  try {
    return decodeURI(value);
  } catch {
    return value;
  }
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Wraps non-HTML responses that a browser could display in a minimal page. */
export function asHtml(page: FetchedPage): string {
  const type = page.contentType.toLowerCase();
  if (type.includes('html') || type.includes('xml') || type === '') return page.body;
  if (type.startsWith('image/')) return `<!doctype html><title>${escapeHtml(page.finalUrl)}</title><img src="${escapeHtml(page.finalUrl)}" alt="">`;
  if (type.startsWith('text/') || type.includes('json') || type.includes('+json') || type.includes('javascript')) {
    return `<!doctype html><title>${escapeHtml(page.finalUrl)}</title><main><h1>Response from ${escapeHtml(new URL(page.finalUrl).hostname)}</h1><pre>${escapeHtml(page.body)}</pre></main>`;
  }
  throw new SiteLoadError(`Can't display ${type.split(';')[0]} content`);
}

/** Lays the document out in an invisible, script-less iframe and hands it to `use`. */
async function withLaidOutDocument<T>(srcdoc: string, use: (doc: Document) => T): Promise<T> {
  const iframe = document.createElement('iframe');
  // allow-same-origin lets us read the DOM; omitting allow-scripts means no site code ever runs.
  iframe.setAttribute('sandbox', 'allow-same-origin');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  iframe.style.cssText = 'position:fixed;left:-20000px;top:0;width:1280px;height:900px;border:0;pointer-events:none;';
  try {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, IFRAME_TIMEOUT_MS);
      iframe.addEventListener('load', () => {
        clearTimeout(timer);
        resolve();
      });
      iframe.srcdoc = srcdoc;
      document.body.appendChild(iframe);
    });
    const doc = iframe.contentDocument;
    if (!doc) throw new SiteLoadError('The page could not be laid out');
    return use(doc);
  } finally {
    iframe.remove();
  }
}

function blockText(block: Block): string {
  const runsText = (runs: InlineRun[]) => runs.map((r) => r.text).join('');
  const listText = (list: ListBlock): string => list.items.map((i) => runsText(i.runs) + i.children.map(listText).join('')).join('');
  switch (block.kind) {
    case 'heading':
    case 'paragraph':
    case 'quote':
      return runsText(block.runs);
    case 'list':
      return listText(block);
    case 'code':
      return block.text;
    case 'table':
      return block.rows.map((row) => row.cells.map(runsText).join('')).join('');
    case 'definitions':
      return block.entries.map((entry) => runsText(entry.term) + entry.details.map(runsText).join('')).join('');
    case 'links':
      return block.items.map((item) => item.label + (item.description ?? '')).join('');
    case 'form':
      return block.label + block.controls.map((control) => control.label + ' ' + control.value).join('') + block.fieldsets.map((fieldset) => fieldset.legend ?? '').join('');
    default:
      return '';
  }
}

function usedStacks(model: SiteModel): Set<string> {
  const stacks = new Set<string>([model.headingFont, model.bodyFont]);
  const addRuns = (runs: InlineRun[]) => runs.forEach((r) => stacks.add(r.style.fontFamily));
  const addList = (list: ListBlock) => list.items.forEach((i) => {
    addRuns(i.runs);
    i.children.forEach(addList);
  });
  for (const block of model.blocks) {
    if (block.kind === 'heading' || block.kind === 'paragraph' || block.kind === 'quote') addRuns(block.runs);
    if (block.kind === 'list') addList(block);
    if (block.kind === 'code') stacks.add(block.style.fontFamily);
    if (block.kind === 'table') block.rows.forEach((row) => row.cells.forEach(addRuns));
    if (block.kind === 'definitions') block.entries.forEach((entry) => [entry.term, ...entry.details].forEach(addRuns));
    if (block.kind === 'image' && block.caption) addRuns(block.caption);
  }
  return stacks;
}

/** Runs the whole pipeline for one URL. Browser only. */
export async function loadSite(url: string, fetchFn: typeof fetch = fetch.bind(globalThis)): Promise<SiteModel> {
  return loadFetchedPage(await fetchPage(url, fetchFn), fetchFn);
}

/** Turns an already-received page into a model, for form submissions that must not be fetched twice. */
export async function loadFetchedPage(page: FetchedPage, fetchFn: typeof fetch = fetch.bind(globalThis)): Promise<SiteModel> {
  const fetchCss = async (cssUrl: string) => {
    const res = await fetchFn(proxied(cssUrl));
    if (!res.ok) throw new Error(`stylesheet ${res.status}`);
    return res.text();
  };
  const prepared = await prepareDocument(asHtml(page), page.finalUrl, fetchCss);
  const faces: FontFaceDef[] = aliasFaces(prepared.faces, page.finalUrl);
  const model = await withLaidOutDocument(prepared.srcdoc, (doc) => extractSite(doc, page.finalUrl, prepared.meta, faces));
  const sample = model.title + model.blocks.map(blockText).join('');
  await loadFaces(relevantFaces(faces, usedStacks(model), sample), browserFonts());
  const logo = await chooseUsableLogo(model.logo, model.palette.background);
  // Either the status says it's an error page, or the page does: some answer 200 with one.
  const failed = page.ok === false || isErrorTitle(model.title);
  const problem = failed ? (isErrorTitle(model.title) ? model.title : `Error ${page.status}`) : undefined;
  return {
    ...model,
    logo,
    execution: prepared.execution,
    source: { srcdoc: prepared.srcdoc, finalUrl: page.finalUrl },
    ...(page.personalized ? { personalized: true } : {}),
    ...(problem ? { problem, ...(page.ok === false && page.status ? { problemStatus: page.status } : {}) } : {}),
  };
}

/** Memoises loads (including in-flight ones) and evicts the least recently used. */
export class SiteCache {
  private readonly entries = new Map<string, Promise<SiteModel>>();
  /** Bumped whenever the cache is emptied, so an older in-flight page cannot reappear afterwards. */
  private generation = 0;
  /** Per-page epochs, bumped by invalidate(); a page loaded before a form submission is stale. */
  private readonly epochs = new Map<string, number>();

  constructor(
    private readonly load: (url: string) => Promise<SiteModel>,
    private readonly capacity = 32,
  ) {}

  /** Forgets one page, so a form submission to it reads it afresh rather than reusing its room. */
  invalidate(url: string): void {
    const key = pageKey(url);
    this.entries.delete(key);
    this.epochs.set(key, (this.epochs.get(key) ?? 0) + 1);
  }

  /** Forgets everything, so that pages are fetched afresh. */
  clear(): void {
    this.entries.clear();
    this.generation++;
    this.epochs.clear(); // A global clear makes every per-page epoch stale at once.
  }

  get(url: string): Promise<SiteModel> {
    const key = pageKey(url);
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      this.entries.set(key, existing);
      return existing;
    }
    const epoch = this.epochs.get(key) ?? 0;
    const generation = this.generation;
    const promise = this.load(url);
    this.entries.set(key, promise);
    // Failures aren't cached, so walking back through the door retries.
    const forget = () => {
      if (this.entries.get(key) === promise) this.entries.delete(key);
    };
    const stale = () => this.generation !== generation || (this.epochs.get(key) ?? 0) !== epoch;
    promise.then((model) => {
      // A clear/invalidate while this was in flight makes it stale; don't put it back.
      if (stale() || model.problem) forget();
    }, forget);
    while (this.entries.size > this.capacity) {
      this.entries.delete(this.entries.keys().next().value as string);
    }
    return promise;
  }
}
