import type { Block, FormBlock, InlineRun } from '../site/model';
import { analyseLink } from '../site/intelligence';
import type { LinkTarget } from '../site/model';
import { analyseActionBox } from './blockFormat';

export interface PageActionInput {
  pageUrl?: string;
  blocks: readonly Block[];
  taskPost?: FormBlock | null;
  personalized?: boolean;
}

export interface AcceptedPageAction {
  status: 'accepted';
  href: string;
  label: string;
  ctaIndex: number;
  outcomeIndex: number;
  outcomeText: string;
  blocks: readonly Block[];
  reason: string;
}

export interface RejectedPageAction {
  status: 'rejected';
  reason: string;
  ctaIndex?: number;
  href?: string;
  label: string;
}

export type PageActionDecision = AcceptedPageAction | RejectedPageAction | { status: 'none' };

const MUTATION_WORDS = new Set(['add', 'put', 'remove', 'delete', 'clear', 'empty', 'update', 'buy', 'checkout', 'pay']);
const CART_SEGMENT = /^(?:(?:my|your|shopping)\s+)?(?:cart|basket|bag)$/;
const OUTCOME = /\b(?:(?:item|product|order)s?(?:\s+(?:has|have))?(?:\s+been)?\s+added|successfully\s+(?:added|ordered|placed|purchased|submitted|sent)|(?:order|purchase|payment|message|request)\s+(?:confirmation|confirmed|placed|received|complete|completed|submitted|sent|successful|approved)|thank\s+you[,.!]?\s+(?:your\s+)?(?:order|purchase|message|request)|added\s+to\s+(?:your|the|my)\s+(?:cart|basket|bag)|submission\s+(?:received|sent|successful))\b/i;

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function decodedPath(url: URL): string {
  try {
    return decodeURIComponent(url.pathname);
  } catch {
    return url.pathname;
  }
}

function segmentWords(segment: string): string {
  return segment.toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function mutationQuery(url: URL): boolean {
  for (const [key, value] of url.searchParams) {
    if (MUTATION_WORDS.has(segmentWords(key))) return true;
    if (MUTATION_WORDS.has(segmentWords(value))) return true;
  }
  return false;
}

function pathSegments(url: URL): string[] {
  return decodedPath(url).split('/').map(segmentWords).filter(Boolean);
}

function basketViewDestination(href: string): boolean {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return false;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  const segments = pathSegments(url);
  if (segments.some((segment) => MUTATION_WORDS.has(segment))) return false;
  if (mutationQuery(url)) return false;
  return segments.some((segment) => CART_SEGMENT.test(segment));
}

function sameBasketViewPage(pageUrl: string | undefined, href: string): boolean {
  if (!pageUrl || !basketViewDestination(pageUrl)) return false;
  return new URL(pageUrl).origin === new URL(href).origin &&
    pathSegments(new URL(pageUrl)).join('/') === pathSegments(new URL(href)).join('/');
}

function linkInsight(href: string, label: string, personalized: boolean): ReturnType<typeof analyseLink> {
  const link: LinkTarget = { href, label, role: 'standalone' };
  return analyseLink(link, !personalized);
}

function blockText(block: Block): string {
  if ('runs' in block) return collapse(block.runs.map((run: InlineRun) => run.text).join(''));
  if (block.kind === 'definitions') {
    return collapse(block.entries.flatMap((entry) => [
      entry.term.map((run) => run.text).join(''),
      ...entry.details.map((runs) => runs.map((run) => run.text).join('')),
    ]).join(' '));
  }
  if (block.kind === 'list') {
    return collapse(block.items.flatMap((item) => [
      item.runs.map((run) => run.text).join(''),
      ...item.children.flatMap((child) => child.items.flatMap((nested) => nested.runs.map((run) => run.text))),
    ]).join(' '));
  }
  if (block.kind === 'table') return collapse(block.rows.flatMap((row) => row.cells.map((cell) => cell.map((run) => run.text).join(''))).join(' '));
  if (block.kind === 'code') return collapse(block.text);
  return '';
}

interface ProminentCartCta {
  href: string;
  label: string;
  index: number;
}

function prominentCartCtas(blocks: readonly Block[], personalized: boolean): ProminentCartCta[] {
  const found: ProminentCartCta[] = [];
  blocks.forEach((block, index) => {
    const action = analyseActionBox(block);
    if (!action || !basketViewDestination(action.href)) return;
    const insight = linkInsight(action.href, action.label, personalized);
    if (insight.validity !== 'valid') return;
    found.push({ href: action.href, label: action.label, index });
  });
  return found;
}

function unpromotedCartLinks(blocks: readonly Block[], personalized: boolean): ProminentCartCta[] {
  const found: ProminentCartCta[] = [];
  blocks.forEach((block, index) => {
    if (!('runs' in block)) return;
    const hrefs = new Set(block.runs.map((run) => run.href).filter((href): href is string => !!href));
    hrefs.forEach((href) => {
      if (!basketViewDestination(href)) return;
      const label = collapse(block.runs.filter((run) => run.href === href).map((run) => run.text).join(''));
      if (!label || linkInsight(href, label, personalized).validity !== 'valid') return;
      found.push({ href, label, index });
    });
  });
  return found;
}

function outcomeBefore(blocks: readonly Block[], ctaIndex: number): { index: number; text: string } | null {
  for (let index = ctaIndex - 1; index >= Math.max(0, ctaIndex - 8); index--) {
    const block = blocks[index];
    if (block.kind === 'rule' || block.kind === 'image' || block.kind === 'form') continue;
    const text = blockText(block);
    if (OUTCOME.test(text)) return { index, text };
    if (block.kind === 'heading') break;
  }
  return null;
}

export function analysePageAction(input: PageActionInput): PageActionDecision {
  const { blocks, taskPost = null, pageUrl } = input;
  const personalized = input.personalized ?? false;
  const prominent = prominentCartCtas(blocks, personalized);
  const plainLinks = prominent.length ? prominent : unpromotedCartLinks(blocks, personalized);
  if (prominent.length > 1) {
    return {
      status: 'rejected',
      ctaIndex: prominent[0].index,
      href: prominent[0].href,
      label: prominent[0].label,
      reason: `${prominent.length} prominent cart-view links appear in the page content (${prominent.map((candidate) => `“${candidate.label}” at block ${candidate.index}`).join(', ')}), so none is a unique page action. Keep each as an ordinary poster link instead of choosing among them.`,
    };
  }
  if (prominent.length === 0) {
    if (!plainLinks.length) return { status: 'none' };
    const first = plainLinks[0];
    const outcome = outcomeBefore(blocks, first.index);
    if (!outcome) return { status: 'none' };
    return {
      status: 'rejected',
      ctaIndex: first.index,
      href: first.href,
      label: first.label,
      reason: `“${first.label}” at block ${first.index} follows the visible outcome “${outcome.text}” at block ${outcome.index}, but it is not a prominent filled, padded action box, so it remains an ordinary poster link rather than a page action.`,
    };
  }
  const cta = prominent[0];
  if (sameBasketViewPage(pageUrl, cta.href)) {
    return {
      status: 'rejected',
      ctaIndex: cta.index,
      href: cta.href,
      label: cta.label,
      reason: `“${cta.label}” at block ${cta.index} points back to the basket-view page already being shown at ${pageUrl}, so it is current-location/content, not a follow-up action to emphasise.`,
    };
  }
  const outcome = outcomeBefore(blocks, cta.index);
  if (!outcome) {
    return {
      status: 'rejected',
      ctaIndex: cta.index,
      href: cta.href,
      label: cta.label,
      reason: `“${cta.label}” at block ${cta.index} is a prominent cart-view link, but no visible success or outcome block within the eight blocks before it supports treating it as the page’s next step. Keep it as an ordinary poster control rather than promoting it on words or styling alone.`,
    };
  }
  if (taskPost) {
    return {
      status: 'rejected',
      ctaIndex: cta.index,
      href: cta.href,
      label: cta.label,
      reason: `“${cta.label}” at block ${cta.index} follows the visible outcome “${outcome.text}” at block ${outcome.index}, but supported POST task “${taskPost.label || taskPost.action}” is the only usable task podium on this page and takes precedence. The cart-view link remains an ordinary poster control, not a rival form or basket submission.`,
    };
  }
  return {
    status: 'accepted',
    href: cta.href,
    label: cta.label,
    ctaIndex: cta.index,
    outcomeIndex: outcome.index,
    outcomeText: outcome.text,
    blocks: blocks.slice(outcome.index, cta.index + 1),
    reason: `“${outcome.text}” at block ${outcome.index} is a visible outcome, and “${cta.label}” at block ${cta.index} is the unique prominent cart-view link in the page content, styled as a control and leading to ${cta.href}. There is no single supported POST task to put on the podium, so this link is the page’s follow-up action. It stays a real link to a basket-view page, not an Add, checkout, payment, account, order, or form submission, and it carries no basket state or hidden fields.`,
  };
}
