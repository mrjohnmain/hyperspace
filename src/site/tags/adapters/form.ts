/**
 * <form>: read as a form, shown as a labelled podium, not flattened into poster words. A form that
 * wraps the page's main content is still read through for that content, because some frameworks and
 * classic server pages put their whole page inside one; its controls are read as a form as well.
 */
import { defineTag } from '../contract';
import { readContainer } from '../container';
import { fieldsetsOf, formAction, formReading, squash } from '../forms';
import type { FormBlock, FormControl } from '../../model';
import { formKey } from '../../keys';
import { FORM_BEHAVIOUR_ATTRIBUTE, parseFormInlineBehaviour } from '../../formBehaviour';
import { normalizeFormIntelligence } from '../../intelligence';

const METHOD = new Set(['get', 'post', 'dialog']);
const ENCTYPE = new Set(['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain']);

function methodOf(form: Element): FormBlock['method'] {
  const raw = form.getAttribute('method')?.trim().toLowerCase();
  return raw && METHOD.has(raw) ? raw as FormBlock['method'] : 'get';
}

function enctypeOf(form: Element): FormBlock['enctype'] {
  const raw = form.getAttribute('enctype')?.trim().toLowerCase();
  return raw && ENCTYPE.has(raw) ? raw as FormBlock['enctype'] : 'application/x-www-form-urlencoded';
}

function isPageWrapper(form: Element): boolean {
  return !!form.querySelector('main, article, nav, h1');
}

function supportedAction(action: string): boolean {
  try {
    const url = new URL(action);
    return (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** What to call a form on its podium, in the order a person would recognise it. */
function formLabel(form: Element, controls: FormControl[], fieldsets: { legend?: string }[], pageUrl: string): string {
  const doc = form.ownerDocument;
  const labelledBy = squash((form.getAttribute('aria-labelledby') ?? '').trim().split(/\s+/).flatMap((id) => {
    const el = id ? doc?.getElementById(id) : null;
    return el ? [el.textContent ?? ''] : [];
  }).join(' '), 200);
  if (labelledBy) return labelledBy;
  const aria = squash(form.getAttribute('aria-label'), 200);
  if (aria) return aria;
  const legend = fieldsets.map((f) => squash(f.legend, 200)).find(Boolean);
  if (legend) return legend;
  if ((form.getAttribute('role') ?? '').toLowerCase() === 'search') return 'Search';
  const submit = controls.find((c) => !c.disabled && c.buttonType === 'submit' && c.label);
  if (submit) return squash(submit.label.replace(/^,\s*/, ''), 200);
  const name = squash(form.getAttribute('name') || form.getAttribute('id'), 120);
  if (name) return name;
  try {
    const url = new URL(formAction(form, pageUrl));
    const segment = url.pathname.split('/').filter(Boolean).pop();
    return squash(segment ? `Form: ${segment}` : `Form: ${url.hostname}`, 120);
  } catch {
    return 'Form';
  }
}

export default defineTag({
  tag: 'FORM',
  display: true,
  breaksText: true,
  usesMargins: true,
  extract(el, ctx, page) {
    // A form nested inside another is not a form at all, but this DOM may still present both; the
    // outer one wins, as a browser's parser would have made it win in real HTML.
    const parentForm = el.parentElement?.closest('form');
    if (parentForm && parentForm !== el) return;

    const id = formKey(el);
    const key = id;
    const { fieldsets, byElement } = fieldsetsOf(el);
    const reading = formReading(el, page, byElement);
    const controls: FormControl[] = [];
    el.querySelectorAll('input, textarea, select, button').forEach((control) => {
      // A nested form's controls belong to it, not to this one.
      if (control.closest('form') !== el) return;
      const read = page.formControl?.(control, reading) ?? null;
      if (read) controls.push(read);
    });

    const unsupported: string[] = [];
    const action = reading.action;
    if (!supportedAction(action)) unsupported.push('This form’s address can’t be used.');
    const target = el.getAttribute('target')?.trim() || undefined;
    const defaultSubmitter = controls.find((c) => !c.disabled && c.buttonType === 'submit')?.id;
    const inlineHandlers = parseFormInlineBehaviour(el.getAttribute(FORM_BEHAVIOUR_ATTRIBUTE));
    const block: FormBlock = {
      kind: 'form',
      id,
      key,
      label: formLabel(el, controls, fieldsets, page.pageUrl),
      ...(squash(el.getAttribute('role'), 200) ? { role: squash(el.getAttribute('role'), 200) } : {}),
      action,
      method: methodOf(el),
      enctype: enctypeOf(el),
      ...(el.getAttribute('autocomplete')?.trim() ? { autocomplete: el.getAttribute('autocomplete')!.trim() } : {}),
      noValidate: el.hasAttribute('novalidate'),
      ...(target ? { target } : {}),
      fieldsets,
      controls,
      ...(defaultSubmitter ? { defaultSubmitter } : {}),
      ...(unsupported.length ? { unsupported } : {}),
      ...(inlineHandlers.length ? { inlineHandlers } : {}),
      ...page.formatting(el),
    };
    page.emit(normalizeFormIntelligence(block));

    // Page-wrapper forms are also ordinary content: read what is shown through them. Control and
    // podium tags have adapters that emit nothing here, so only real content reaches the walls.
    if (isPageWrapper(el)) readContainer(el, ctx, page);
  },
});
