import type { LinkCard, LinkTarget } from './model';

const MAX_GROUP_CHARACTERS = 80;
const HEADINGS = 'h1, h2, h3, h4, h5, h6, [role="heading"]';
const ITEMS = 'li, details, [role="menuitem"], [role="treeitem"]';
const MENU_CONTAINERS = 'nav, [role="navigation"], [role="menu"], [role="menubar"]';
const LIST_CONTAINERS = 'ul, ol, menu, dl';
const PLAIN_LABELS = new Set(['P', 'SPAN', 'DIV', 'STRONG', 'B', 'EM', 'SMALL', 'LABEL']);
const SKIPPED_TEXT = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT']);
const ROLE_RANK: Record<LinkTarget['role'], number> = { inline: 0, standalone: 1, nav: 2, pager: 3 };

type Visible = (element: Element) => boolean;
type TextOf = (element: Element) => string;

export interface LinkSemantics {
  group?: string;
  current?: boolean;
}

export interface LinkSemanticsOptions {
  visible?: Visible;
  text?: TextOf;
}

const defaultVisible: Visible = (element) => {
  const marked = element.closest('[hidden], [aria-hidden="true"]');
  if (marked) return false;
  const html = element as HTMLElement;
  const style = html.style;
  return !(style?.display === 'none' || style?.visibility === 'hidden' || style?.visibility === 'collapse');
};

export function collapseText(text: string | null | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

export function normaliseGroupLabel(text: string | null | undefined): string | undefined {
  const label = collapseText(text);
  return label && label.length <= MAX_GROUP_CHARACTERS ? label : undefined;
}

function visibleText(element: Element, visible: Visible): string {
  const parts: string[] = [];
  const visit = (node: Node): void => {
    if (node.nodeType === 3) {
      parts.push(node.textContent as string);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (SKIPPED_TEXT.has(el.tagName.toUpperCase()) || !visible(el)) return;
    el.childNodes.forEach(visit);
  };
  visit(element);
  return collapseText(parts.join(' '));
}

function semanticsOptions(options: LinkSemanticsOptions): { visible: Visible; text: TextOf } {
  const visible = options.visible ?? defaultVisible;
  return { visible, text: options.text ?? ((el) => visibleText(el, visible)) };
}

export function isMenuContext(element: Element): boolean {
  return inMenu(element);
}

function inPageHeader(element: Element): boolean {
  const header = element.closest('header, [role="banner"]');
  return !!header && !header.closest('article, section, main, aside');
}

function inMenu(element: Element): boolean {
  return !!element.closest(MENU_CONTAINERS) || inPageHeader(element);
}

function itemKind(element: Element, target: Element, menu: boolean): 'plain' | 'link' | null {
  const tag = element.tagName.toUpperCase();
  const role = (element.getAttribute('role') ?? '').toLowerCase();
  if (element.matches(ITEMS)) return 'plain';
  if (!menu || target.parentElement === element) return null;
  if (tag === 'DIV' || tag === 'SECTION' || tag === 'SPAN' || role === 'group') return 'link';
  return null;
}

function isNestedMenu(element: Element): boolean {
  return element.matches(`${LIST_CONTAINERS}, [role="menu"], [role="menubar"]`);
}

function isBefore(node: Node, target: Node): boolean {
  return !!(node.compareDocumentPosition(target) & 4);
}

function hasNestedMenuBetween(item: Element, target: Element, menu: boolean): boolean {
  let node = target.parentElement;
  while (node && node !== item) {
    const tag = node.tagName.toUpperCase();
    if (node.matches(ITEMS) || isNestedMenu(node)) return true;
    if (menu && (tag === 'DIV' || tag === 'SECTION' || tag === 'SPAN')) return true;
    node = node.parentElement;
  }
  return false;
}

function itemLabel(item: Element, target: Element, kind: 'plain' | 'link', visible: Visible, text: TextOf): string | undefined {
  let heading: { order: number; value: string } | undefined;
  let link: { order: number; value: string } | undefined;
  let plain: { order: number; value: string } | undefined;
  let order = 0;
  const visit = (node: Node): void => {
    if (node.nodeType !== 1) {
      if (node.nodeType === 3) {
        if (!isBefore(node, target)) { order++; return; }
        const value = collapseText(node.textContent);
        if (value && !plain) plain = { order: order++, value };
        else order++;
      }
      return;
    }
    const el = node as Element;
    const at = order++;
    if (!visible(el) || el.contains(target) || isNestedMenu(el) || !isBefore(el, target)) return;
    const value = normaliseGroupLabel(text(el));
    if (!value) return;
    if (el.matches(HEADINGS) || el.matches('summary, legend')) {
      if (!heading || at < heading.order) heading = { order: at, value };
      return;
    }
    if (el.matches('a[href], button, [role="button"]')) {
      if (!link || at < link.order) link = { order: at, value };
      return;
    }
    if (!plain || at < plain.order) plain = { order: at, value };
    if (el.querySelector('a[href], button, [role="button"]')) el.childNodes.forEach(visit);
  };
  item.childNodes.forEach(visit);
  if (heading) return heading.value;
  if (link) return link.value;
  return kind === 'plain' ? plain?.value : undefined;
}

function headingLabel(sibling: Element, visible: Visible, text: TextOf): string | undefined {
  if (sibling.matches(`${HEADINGS}, summary, legend, caption, dt`)) return normaliseGroupLabel(text(sibling));
  const heading = Array.from(sibling.querySelectorAll(`${HEADINGS}, summary, legend`)).find((el) => visible(el));
  return heading ? normaliseGroupLabel(text(heading)) : undefined;
}

function singleLink(sibling: Element, visible: Visible): Element | undefined {
  const links = [...(sibling.matches('a[href]') ? [sibling] : []), ...Array.from(sibling.querySelectorAll('a[href]'))]
    .filter((link) => visible(link));
  return links.length === 1 ? links[0] : undefined;
}

function isContainer(element: Element): boolean {
  return element.matches(`${LIST_CONTAINERS}, div, section, article, details`) || /^H[1-6]$/.test(element.tagName.toUpperCase());
}

const LINE_SEPARATORS = /^[\s|·•,/–—<>»›-]*$/;

function isLinkOnlyLine(child: Element, target: Element, visible: Visible, text: TextOf): boolean {
  if (!child.matches('p') || !child.contains(target)) return false;
  const links = Array.from(child.querySelectorAll('a[href]')).filter((link) => visible(link));
  let rest = text(child);
  for (const link of links) rest = rest.replace(text(link), '');
  return LINE_SEPARATORS.test(rest);
}

function previousSiblingLabel(sibling: Element, parent: Element, child: Element, target: Element, menu: boolean, visible: Visible, text: TextOf): string | undefined {
  if (!visible(sibling) || sibling.contains(target)) return undefined;
  const headingAllowed = menu || child.matches(LIST_CONTAINERS) || isLinkOnlyLine(child, target, visible, text);
  const heading = headingAllowed ? headingLabel(sibling, visible, text) : undefined;
  if (heading) return heading;
  if (!menu || isNestedMenu(sibling)) return undefined;
  const link = singleLink(sibling, visible);
  const parentTag = parent.tagName.toUpperCase();
  const labelOf = (el: Element) => collapseText(text(el));
  const siblingIsLinkOnly = link && labelOf(sibling) === labelOf(link);
  if (link && siblingIsLinkOnly && !/^(UL|OL|MENU|DL)$/.test(parentTag) && isContainer(child)) return normaliseGroupLabel(text(link));
  if (PLAIN_LABELS.has(sibling.tagName.toUpperCase()) && isContainer(child) && !sibling.querySelector('a[href], button, input, select, textarea, ul, ol, menu, table, img, svg')) {
    return normaliseGroupLabel(text(sibling));
  }
  return undefined;
}

function itemGroups(target: Element, visible: Visible, text: TextOf, menu: boolean): string | undefined {
  let el = target.parentElement;
  while (el && el.tagName.toUpperCase() !== 'BODY' && el.tagName.toUpperCase() !== 'HTML') {
    const kind = itemKind(el, target, menu);
    if (kind && hasNestedMenuBetween(el, target, menu)) {
      const label = itemLabel(el, target, kind, visible, text);
      if (label) return label;
    }
    el = el.parentElement;
  }
  return undefined;
}

function siblingGroups(target: Element, visible: Visible, text: TextOf, menu: boolean): string | undefined {
  let child: Element = target;
  let parent = child.parentElement;
  while (parent && parent.tagName.toUpperCase() !== 'HTML') {
    let sibling = child.previousElementSibling;
    while (sibling) {
      const label = previousSiblingLabel(sibling, parent, child, target, menu, visible, text);
      if (label) return label;
      sibling = sibling.previousElementSibling;
    }
    child = parent;
    parent = child.parentElement;
  }
  return undefined;
}

export function groupForAnchor(anchor: Element, options: LinkSemanticsOptions = {}): string | undefined {
  const { visible, text } = semanticsOptions(options);
  if (!visible(anchor)) return undefined;
  const menu = inMenu(anchor);
  return itemGroups(anchor, visible, text, menu) ?? siblingGroups(anchor, visible, text, menu);
}

export function currentForAnchor(anchor: Element, options: LinkSemanticsOptions = {}): boolean {
  const { visible } = semanticsOptions(options);
  if (!visible(anchor)) return false;
  const current = anchor.getAttribute('aria-current');
  return current !== null && collapseText(current).toLowerCase() !== 'false';
}

export function linkSemantics(anchor: Element, options: LinkSemanticsOptions = {}): LinkSemantics {
  const settings = semanticsOptions(options);
  const group = groupForAnchor(anchor, settings);
  const current = currentForAnchor(anchor, settings);
  return { ...(group ? { group } : {}), ...(current ? { current: true } : {}) };
}

function groupPart(link: Pick<LinkTarget, 'group'> | Pick<LinkCard, 'group'>): string | undefined {
  return normaliseGroupLabel(link.group);
}

function currentPart(link: Pick<LinkTarget, 'current'> | Pick<LinkCard, 'current'>): boolean {
  return link.current === true;
}

export function mergeLinkTarget(existing: LinkTarget, arriving: LinkTarget): LinkTarget {
  const out: LinkTarget = { ...existing };
  const stronger = ROLE_RANK[arriving.role] > ROLE_RANK[existing.role];
  if (stronger) {
    out.role = arriving.role;
    if (arriving.pager) out.pager = arriving.pager;
  }
  if (!out.imageSrc && arriving.imageSrc) out.imageSrc = arriving.imageSrc;
  if (existing.label === hostnameOf(existing.href) && arriving.label.trim()) out.label = arriving.label.trim();
  const arrivingGroup = groupPart(arriving);
  if (stronger) {
    if (arrivingGroup) out.group = arrivingGroup;
    else delete out.group;
  } else if (!groupPart(out) && arrivingGroup) out.group = arrivingGroup;
  else if (groupPart(out)) out.group = groupPart(out);
  else delete out.group;
  if (currentPart(existing) || currentPart(arriving)) out.current = true;
  else delete out.current;
  return out;
}

export function fillLinkTargetSemantics(existing: LinkTarget, semantics: LinkSemantics): LinkTarget {
  const out: LinkTarget = { ...existing };
  const group = groupPart(semantics);
  if (!groupPart(out) && group) out.group = group;
  else if (groupPart(out)) out.group = groupPart(out);
  else delete out.group;
  if (!out.current && currentPart(semantics)) out.current = true;
  return out;
}

function hostnameOf(href: string): string {
  try {
    return new URL(href).hostname;
  } catch {
    return href;
  }
}
