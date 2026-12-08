/** <nav> and role="navigation": the main menu becomes doors. Any other menu is ordinary content, after the page itself. */
import { defineTag } from '../contract';

export default defineTag({
  tag: 'NAV',
  display: true,
  roles: ['navigation'],
  extract: (el, ctx, page) => {
    if (ctx.inNav || page.isMainNav(el)) return page.walkChildren(el, { ...ctx, inNav: true });
    page.afterContent(() => page.walkChildren(el, ctx));
  },
});
