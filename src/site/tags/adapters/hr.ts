/** <hr>: a rule across the poster. */
import { composite, parseColor, toHex } from '../../color';
import { defineTag } from '../contract';

export default defineTag({
  tag: 'HR',
  display: true,
  breaksText: true,
  extract(el, _ctx, page) {
    const c = parseColor(page.css(el).borderTopColor) ?? parseColor(page.inherited(el, 'color'));
    page.emit({ kind: 'rule', color: toHex(composite(c ?? { r: 128, g: 128, b: 128, a: 1 }, page.backgroundOf(el))) });
  },
});
