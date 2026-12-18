/**
 * Stable identity for forms, controls and fieldsets, shared by the sanitiser's inert execution
 * snapshot and the extractor's form model. It is computed from the sanitised document itself, not
 * stored on elements, so page markup cannot collide with our keys and rooms see no bookkeeping.
 */
const indexIn = (doc: Document | null, selector: string, el: Element): number => {
  if (!doc) return 0;
  return Math.max(0, Array.from(doc.querySelectorAll(selector)).indexOf(el));
};

export const formKey = (form: Element): string => `f${indexIn(form.ownerDocument, 'form', form) + 1}`;
export const controlKey = (control: Element): string => `c${indexIn(control.ownerDocument, 'input, textarea, select, button', control) + 1}`;
export const fieldsetKey = (fieldset: Element): string => `fs${indexIn(fieldset.ownerDocument, 'fieldset', fieldset) + 1}`;
