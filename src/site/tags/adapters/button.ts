/** <button>: a submitter, a reset, or a plain button whose page script has something to do. */
import { defineTag } from '../contract';
import { buttonOverrides, controlBase } from '../forms';
import type { FormControl } from '../../model';

export default defineTag({
  tag: 'BUTTON',
  display: true,
  breaksText: true,
  formControl(el, page, form): FormControl | null {
    const type = (el.getAttribute('type') ?? 'submit').trim().toLowerCase();
    const buttonType = type === 'reset' ? 'reset' : type === 'button' ? 'button' : 'submit';
    const base = controlBase(el, form, 'button');
    return {
      ...base,
      tag: 'button',
      buttonType,
      value: el.getAttribute('value') ?? '',
      ...buttonOverrides(el, page.pageUrl),
    };
  },
  extract: () => {},
});
