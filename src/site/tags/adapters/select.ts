/** <select>: a choice or several. On a podium every choice is visible rather than hidden behind a menu. */
import { defineTag } from '../contract';
import { controlBase, squash } from '../forms';
import type { FormControl, FormOption } from '../../model';

export default defineTag({
  tag: 'SELECT',
  display: true,
  breaksText: true,
  formControl(el, _page, form): FormControl | null {
    const multiple = el.hasAttribute('multiple');
    const base = controlBase(el, form, multiple ? 'select-multiple' : 'select-one');
    const out: FormControl = { ...base, tag: 'select', multiple };
    const size = el.getAttribute('size');
    if (size != null && /^\d+$/.test(size.trim())) out.size = Number(size.trim());
    const options: FormOption[] = [];
    let truncated = false;
    const all = Array.from(el.querySelectorAll('option'));
    for (const option of all) {
      if (options.length >= 80) {
        truncated = true;
        break;
      }
      const groupEl = option.parentElement?.tagName === 'OPTGROUP' ? option.parentElement : null;
      const opt = option as HTMLOptionElement;
      const disabled = option.hasAttribute('disabled') || !!groupEl?.hasAttribute('disabled');
      const label = squash(option.textContent, 160);
      const value = option.getAttribute('value') ?? option.textContent ?? '';
      const selected = typeof opt.selected === 'boolean' ? opt.selected : option.hasAttribute('selected');
      options.push({ value, label, selected, disabled, ...(groupEl ? { group: squash(groupEl.getAttribute('label'), 120) || undefined } : {}) });
    }
    // A single-select with no chosen option selects its first one, as a browser does.
    if (!multiple && options.length && !options.some((o) => o.selected)) options[0] = { ...options[0], selected: true };
    out.options = options;
    out.value = (options.find((o) => o.selected) ?? options[0])?.value ?? '';
    if (truncated) out.detail = [out.detail, 'Only the first 80 choices are shown.'].filter(Boolean).join(' ');
    return out;
  },
  extract: () => {},
});
