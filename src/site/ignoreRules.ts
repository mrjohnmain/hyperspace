/**
 * Bits of address that a person has decided aren't worth following, such as Wikipedia's "Talk:"
 * and "File:" pages. They apply to a site's links to itself, for every site or for one in
 * particular. Links that match show no door and can't be clicked, while their words stay.
 */
import type { KeyValueStore } from '../app/bookmarkStore';
import type { Block, InlineRun, ListBlock, SiteModel } from './model';

const STORAGE_KEY = 'vr-browser.ignore';

export interface IgnoreRule {
  fragment: string;
  /** A site's domain, or null for every site. */
  site: string | null;
}

const DEFAULTS: IgnoreRule[] = [
  { fragment: 'Talk:', site: 'wikipedia.org' },
  { fragment: 'File:', site: 'wikipedia.org' },
];

const bareHost = (host: string) => host.toLowerCase().replace(/^www\./, '');

function hostOf(url: string): string | null {
  try {
    return bareHost(new URL(url).hostname);
  } catch {
    return null;
  }
}

/** Reads what someone typed as a site: a domain or a whole address. Null if it's neither. */
export function normalizeSite(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  const host = hostOf(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  return host?.includes('.') ? host : null;
}

const onSite = (host: string, site: string) => host === site || host.endsWith(`.${site}`);

/** Addresses are often escaped, as in Talk%3AFoo, which shouldn't hide them from a rule. */
function searchableAddress(url: URL): string {
  const address = `${url.pathname}${url.search}${url.hash}`;
  try {
    return decodeURIComponent(address).toLowerCase();
  } catch {
    return address.toLowerCase();
  }
}

/** Whether a link on a page should be ignored. Links to other sites never are. */
export function isIgnoredLink(href: string, pageUrl: string, rules: readonly IgnoreRule[]): boolean {
  let target: URL;
  try {
    target = new URL(href);
  } catch {
    return false;
  }
  const pageHost = hostOf(pageUrl);
  if (!pageHost || bareHost(target.hostname) !== pageHost) return false;
  const address = searchableAddress(target);
  return rules.some((rule) => (rule.site === null || onSite(pageHost, rule.site)) && address.includes(rule.fragment.toLowerCase()));
}

/** The page without the ignored links. Their words and pictures remain, but lead nowhere. */
export function applyIgnoreRules(model: SiteModel, rules: readonly IgnoreRule[]): SiteModel {
  if (!rules.length) return model;
  const ignored = (href: string | undefined) => !!href && isIgnoredLink(href, model.url, rules);
  const cleanRuns = (runs: InlineRun[]): InlineRun[] =>
    runs.map((run) => {
      if (!ignored(run.href)) return run;
      const { href: _href, ...rest } = run;
      return rest;
    });
  const cleanList = (list: ListBlock): ListBlock => ({
    ...list,
    items: list.items.map((item) => ({ runs: cleanRuns(item.runs), children: item.children.map(cleanList) })),
  });
  const cleanBlock = (block: Block): Block => {
    switch (block.kind) {
      case 'heading':
      case 'paragraph':
      case 'quote':
        return { ...block, runs: cleanRuns(block.runs) };
      case 'list':
        return cleanList(block);
      case 'table':
        return { ...block, rows: block.rows.map((row) => ({ ...row, cells: row.cells.map(cleanRuns) })) };
      case 'definitions':
        return { ...block, entries: block.entries.map((entry) => ({ term: cleanRuns(entry.term), details: entry.details.map(cleanRuns) })) };
      case 'links':
        // An ignored link has no hatch: there's nothing else to it.
        return { ...block, items: block.items.filter((item) => !ignored(item.href)) };
      case 'image': {
        const captioned = block.caption ? { ...block, caption: cleanRuns(block.caption) } : block;
        if (!ignored(block.href)) return captioned;
        const { href: _href, ...rest } = captioned;
        return rest;
      }
      default:
        return block;
    }
  };
  return { ...model, blocks: model.blocks.map(cleanBlock), links: model.links.filter((link) => !ignored(link.href)) };
}

export class IgnoreRules {
  private items: IgnoreRule[];

  constructor(private readonly storage: KeyValueStore | null) {
    this.items = this.read();
  }

  private read(): IgnoreRule[] {
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (!raw) return [...DEFAULTS];
      const data = JSON.parse(raw) as unknown;
      if (!Array.isArray(data)) return [...DEFAULTS];
      return data.flatMap((entry: { fragment?: unknown; site?: unknown }) => {
        if (typeof entry?.fragment !== 'string' || !entry.fragment.trim()) return [];
        const site = typeof entry.site === 'string' ? normalizeSite(entry.site) : null;
        return [{ fragment: entry.fragment.trim(), site }];
      });
    } catch {
      return [...DEFAULTS];
    }
  }

  private write(): void {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(this.items));
    } catch {
      // They'll last until the page is closed.
    }
  }

  get list(): readonly IgnoreRule[] {
    return this.items;
  }

  /** Adds a rule. A blank site means every site. Returns a message for the person if it can't be. */
  add(fragment: string, siteInput: string): string | null {
    const text = fragment.trim();
    if (!text) return 'Enter part of an address to ignore.';
    const site = siteInput.trim() ? normalizeSite(siteInput) : null;
    if (siteInput.trim() && !site) return "That doesn't look like a website.";
    if (this.items.some((rule) => rule.site === site && rule.fragment.toLowerCase() === text.toLowerCase())) return 'That is already being ignored.';
    this.items = [...this.items, { fragment: text, site }];
    this.write();
    return null;
  }

  remove(rule: IgnoreRule): void {
    this.items = this.items.filter((item) => item.site !== rule.site || item.fragment !== rule.fragment);
    this.write();
  }
}
