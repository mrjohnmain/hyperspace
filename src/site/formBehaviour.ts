import type { FormInlineHandler } from './model';

export const FORM_BEHAVIOUR_ATTRIBUTE = 'data-hyperspace-inline-behaviour';

const SCOPES = new Set(['form', 'control', 'fieldset', 'label', 'legend', 'descendant', 'ancestor']);
const CONTROLS = new Set(['input', 'textarea', 'select', 'button']);
const MAX_DETECTION_ATTR_CHARS = 512;

const inert = (el: Element): boolean => !!el.closest('noscript, template');

function handlerEvents(el: Element): string[] {
  const out: string[] = [];
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (name.startsWith('on')) out.push(name.slice(2));
  }
  return out;
}

function add(out: Map<string, FormInlineHandler>, el: Element, scope: FormInlineHandler['scope']): void {
  const element = (el.localName || el.tagName).toLowerCase().slice(0, 64);
  for (const event of handlerEvents(el)) {
    const cleanEvent = event.slice(0, MAX_DETECTION_ATTR_CHARS);
    const handler: FormInlineHandler = { event: cleanEvent, element, scope };
    out.set(`${handler.event}\u0000${handler.element}\u0000${handler.scope}`, handler);
  }
}

export function sortFormInlineHandlers(out: Map<string, FormInlineHandler>): FormInlineHandler[] {
  return [...out.values()].sort((a, b) =>
    a.event < b.event ? -1 : a.event > b.event ? 1 :
    a.element < b.element ? -1 : a.element > b.element ? 1 :
    a.scope < b.scope ? -1 : a.scope > b.scope ? 1 : 0,
  );
}

function topLevelForms(doc: Document): Element[] {
  const forms = Array.from(doc.body?.querySelectorAll('form') ?? []);
  return forms.filter((form) => {
    const parent = form.parentElement?.closest('form');
    return !parent || parent === form;
  });
}

export function detectFormInlineBehaviour(doc: Document): Map<Element, FormInlineHandler[]> {
  const result = new Map<Element, FormInlineHandler[]>();
  for (const form of topLevelForms(doc)) {
    if (inert(form)) continue;
    const found = new Map<string, FormInlineHandler>();
    add(found, form, 'form');
    form.querySelectorAll('*').forEach((el) => {
      if (inert(el)) return;
      const tag = (el.localName || el.tagName).toLowerCase();
      const closest = el.closest('form');
      if (closest !== form && tag !== 'fieldset') return;
      const scope: FormInlineHandler['scope'] =
        CONTROLS.has(tag) ? 'control'
        : tag === 'fieldset' ? 'fieldset'
        : tag === 'label' ? 'label'
        : tag === 'legend' ? 'legend'
        : 'descendant';
      add(found, el, scope);
    });
    let ancestor = form.parentElement;
    while (ancestor) {
      if (!inert(ancestor)) add(found, ancestor, 'ancestor');
      ancestor = ancestor.parentElement;
    }
    const handlers = sortFormInlineHandlers(found);
    if (handlers.length) result.set(form, handlers);
  }
  return result;
}

export function stripFormBehaviourAnnotations(doc: Document): void {
  doc.querySelectorAll(`[${FORM_BEHAVIOUR_ATTRIBUTE}]`).forEach((el) => el.removeAttribute(FORM_BEHAVIOUR_ATTRIBUTE));
}

export function encodeFormInlineBehaviour(handlers: readonly FormInlineHandler[]): string {
  return JSON.stringify(handlers.map(({ event, element, scope }) => ({ event, element, scope })));
}

export function parseFormInlineBehaviour(raw: string | null): FormInlineHandler[] {
  if (!raw) return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  const found = new Map<string, FormInlineHandler>();
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const { event, element, scope } = item as Record<string, unknown>;
    if (typeof event !== 'string' || typeof element !== 'string' || typeof scope !== 'string') continue;
    if (!SCOPES.has(scope)) continue;
    const handler: FormInlineHandler = { event: event.slice(0, MAX_DETECTION_ATTR_CHARS), element: element.slice(0, 64).toLowerCase(), scope: scope as FormInlineHandler['scope'] };
    found.set(`${handler.event}\u0000${handler.element}\u0000${handler.scope}`, handler);
  }
  return sortFormInlineHandlers(found);
}
