/**
 * Shared reading for <form> and its controls. Every control's own semantics live in its adapter;
 * this works out the things a control can only know in the company of the rest of its form:
 * labels, fieldsets, disabled state and whether it is shown.
 */
import type { FormFieldset } from '../model';
import type { ExtractionContext, FormReading } from './contract';
import { controlKey, fieldsetKey } from '../keys';

export const squash = (text: string | null | undefined, max = 300): string =>
  (text ?? '').replace(/\s+/g, ' ').trim().slice(0, max).trimEnd();

/** A form's place among the page's forms, stable for one extraction. */
export function formOrdinal(form: Element): number {
  const forms = Array.from(form.ownerDocument?.querySelectorAll('form') ?? []);
  const at = forms.indexOf(form as HTMLFormElement);
  return at < 0 ? 0 : at;
}

/** Label text, with any control inside a wrapping label taken out of its words. */
function labelText(label: Element): string {
  const copy = label.cloneNode(true) as Element;
  copy.querySelectorAll('input, textarea, select, button').forEach((control) => control.remove());
  return squash(copy.textContent, 200);
}

function labelsById(doc: Document | null): Map<string, string> {
  const labels = new Map<string, string>();
  if (!doc) return labels;
  doc.querySelectorAll('label[for]').forEach((label) => {
    const id = label.getAttribute('for');
    if (!id) return;
    const text = labelText(label);
    if (text && !labels.has(id)) labels.set(id, text);
  });
  return labels;
}

/** The elements named by an ID reference list, in order. */
function idRefs(doc: Document | null, value: string | null): Element[] {
  if (!doc || !value) return [];
  return value.trim().split(/\s+/).flatMap((id) => {
    const found = doc.getElementById(id);
    return found ? [found] : [];
  });
}

function firstLegend(fieldset: Element): Element | null {
  for (const child of Array.from(fieldset.children)) {
    if (child.tagName === 'LEGEND') return child;
  }
  return null;
}

/**
 * Fieldsets of a form, numbered on their own so a control can name the one around it. Disabled is
 * the state a control actually gets: a disabled fieldset disables it unless it is in that fieldset's
 * first legend, or an inner fieldset is what disabled it.
 */
export function fieldsetsOf(form: Element): { fieldsets: FormFieldset[]; byElement: Map<Element, string> } {
  const fieldsets: FormFieldset[] = [];
  const byElement = new Map<Element, string>();
  form.querySelectorAll('fieldset').forEach((fieldset) => {
    const key = fieldsetKey(fieldset);
    const id = key;
    const legend = squash(firstLegend(fieldset)?.textContent, 200) || undefined;
    byElement.set(fieldset, id);
    fieldsets.push({ id, ...(key ? { key } : {}), ...(legend ? { legend } : {}), disabled: fieldsetDisabled(fieldset, form) });
  });
  return { fieldsets, byElement };
}

/** The actual disabled state of a fieldset, including disabled ancestors. */
function fieldsetDisabled(fieldset: Element, form: Element): boolean {
  return disabledFor(fieldset, form);
}

/**
 * Whether `el` is disabled, taking every fieldset around it into account and the spec's exception for
 * controls in the first legend of a disabled fieldset.
 */
function disabledFor(el: Element, form: Element): boolean {
  if (el.hasAttribute('disabled')) return true;
  let current = el.parentElement;
  while (current && current !== form) {
    if (current.tagName === 'FIELDSET' && current.hasAttribute('disabled')) {
      const legend = firstLegend(current);
      // Controls in the first legend stay enabled; the legend itself only escapes an outer fieldset.
      if (!(legend && (legend === el || legend.contains(el)))) return true;
    }
    current = current.parentElement;
  }
  return false;
}

/** Builds what control adapters need to know about the form around an element. */
export function formReading(form: Element, page: ExtractionContext, byElement: Map<Element, string>): FormReading {
  const doc = form.ownerDocument;
  const labels = labelsById(doc);
  return {
    action: formAction(form, page.pageUrl),
    labels,
    describedBy: (el) => squash(idRefs(doc, el.getAttribute('aria-describedby')).map((n) => n.textContent ?? '').join(' '), 300),
    fieldsetOf: (el) => {
      let current: Element | null = el.parentElement;
      while (current && current !== form) {
        const id = byElement.get(current);
        if (id) return id;
        current = current.parentElement;
      }
      return undefined;
    },
    disabled: (el) => disabledFor(el, form),
    visible: (el) => {
      if ((el as HTMLElement).tagName === 'INPUT' && (el.getAttribute('type') ?? '').toLowerCase() === 'hidden') return false;
      return !page.isHidden(el);
    },
    controlId: (el) => controlKey(el),
    label: (el) => controlLabel(el, doc, labels),
  };
}

/** The accessible-ish name used on the podium, in the order a person would meet it. */
function controlLabel(el: Element, doc: Document | null, labels: Map<string, string>): string {
  const ariaLabelledBy = squash(idRefs(doc, el.getAttribute('aria-labelledby')).map((n) => n.textContent ?? '').join(' '), 200);
  if (ariaLabelledBy) return ariaLabelledBy;
  const ariaLabel = squash(el.getAttribute('aria-label'), 200);
  if (ariaLabel) return ariaLabel;
  const id = el.getAttribute('id');
  if (id && labels.has(id)) return labels.get(id) as string;
  const wrapping = el.closest('label');
  if (wrapping) {
    const text = labelText(wrapping);
    if (text) return text;
  }
  const title = squash(el.getAttribute('title'), 200);
  if (title) return title;
  const placeholder = squash(el.getAttribute('placeholder'), 200);
  if (placeholder) return placeholder;
  // A submit button's own words are its name, including screen-reader-only product words.
  if (el.tagName === 'BUTTON') {
    const text = squash(el.textContent, 200);
    if (text) return text;
  }
  if (el.tagName === 'INPUT') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    if (['submit', 'reset', 'button'].includes(type)) {
      const value = squash(el.getAttribute('value'), 200);
      if (value) return value;
    }
    if (type === 'image') {
      const alt = squash(el.getAttribute('alt'), 200);
      if (alt) return alt;
    }
  }
  const name = squash(el.getAttribute('name'), 200);
  if (name) return name;
  const value = squash(el.getAttribute('value'), 120);
  if (value && el.tagName !== 'INPUT') return value;
  return el.tagName === 'TEXTAREA' ? 'Text' : el.tagName === 'SELECT' ? 'Choice' : el.tagName === 'BUTTON' ? 'Button' : 'Field';
}

/** The submitter's override for a control's form attributes, resolved like the form's own. */
export function submitterOverride(raw: string | null, pageUrl: string, _action: string): { action?: string; method?: string; enctype?: string } {
  const out: { action?: string; method?: string; enctype?: string } = {};
  if (raw?.trim()) {
    try {
      out.action = new URL(raw.trim(), pageUrl).href;
    } catch {
      // An unusable override does not change the form; the room can say so when it matters.
    }
  }
  return out;
}

/** A form action, with an empty one meaning the page itself. */
export function formAction(form: Element, pageUrl: string): string {
  const raw = form.getAttribute('action')?.trim();
  if (!raw) return pageUrl;
  try {
    return new URL(raw, pageUrl).href;
  } catch {
    return '';
  }
}

/** Common control facts before the tag’s own adapter adds what is particular to it. */
export function controlBase(el: Element, form: FormReading, type: string): { id: string; key?: string; tag: 'input' | 'textarea' | 'select' | 'button'; type: string; name?: string; label: string; detail?: string; fieldset?: string; disabled: boolean; readOnly: boolean; required: boolean; value: string; visible: boolean } {
  const key = controlKey(el);
  const name = el.getAttribute('name')?.trim() || undefined;
  const detail = squash(form.describedBy(el) || el.getAttribute('title'), 300) || undefined;
  const label = form.label(el);
  return {
    id: form.controlId(el),
    ...(key ? { key } : {}),
    tag: el.tagName.toLowerCase() as 'input' | 'textarea' | 'select' | 'button',
    type,
    ...(name ? { name } : {}),
    label: label && detail && label === detail ? label : label,
    ...(detail && detail !== label ? { detail } : {}),
    ...(form.fieldsetOf(el) ? { fieldset: form.fieldsetOf(el) } : {}),
    disabled: form.disabled(el),
    readOnly: el.hasAttribute('readonly'),
    required: el.hasAttribute('required'),
    value: '',
    visible: form.visible(el),
  };
}

/** Adds submitter overrides from a button/input button to a base control. */
export function buttonOverrides(el: Element, pageUrl: string): Partial<{ formAction: string; formMethod: string; formEnctype: string; formNoValidate: boolean; formTarget: string }> {
  const out: Partial<{ formAction: string; formMethod: string; formEnctype: string; formNoValidate: boolean; formTarget: string }> = {};
  const action = el.getAttribute('formaction');
  if (action?.trim()) {
    try {
      out.formAction = new URL(action.trim(), pageUrl).href;
    } catch {
      out.formAction = '';
    }
  }
  const method = el.getAttribute('formmethod')?.trim().toLowerCase();
  if (method) out.formMethod = method;
  const enctype = el.getAttribute('formenctype')?.trim().toLowerCase();
  if (enctype) out.formEnctype = enctype;
  if (el.hasAttribute('formnovalidate')) out.formNoValidate = true;
  const target = el.getAttribute('formtarget')?.trim();
  if (target) out.formTarget = target;
  return out;
}
