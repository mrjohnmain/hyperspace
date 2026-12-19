import { JSDOM } from 'jsdom';
import { extractSite } from '../../src/site/extract';
import type { SiteModel } from '../../src/site/model';

export const ADDED_URL = 'https://shop.example/added';

export const addedFixtureHtml = `<!doctype html><html><head><style>
body { background: #fff; color: #000; }
.added-black-row { background-color: #000; padding: 12px 0; }
.white-right { border-right: 1px solid #fff; }
.added-product-title-white, .added-product-qty-white, .added-product-price-white, .added-black-cart { color: #fff; }
.added-checkout-or-return { align-items: center; display: flex; flex-direction: row-reverse; flex-wrap: wrap; justify-content: space-between; }
.added-checkout-or-return > a { width: 50%; }
.blue-button { border-radius: 4px; background-color: #0062c7; color: #fff; border: 0; padding-left: 15px; padding-right: 15px; font-size: 14px; height: 30px; line-height: 30px; font-weight: 500; box-sizing: border-box; text-align: center; text-decoration: none !important; display: inline-block; }
.added-checkout-or-return span.lighter { font-weight: 100; }
.added-checkout-or-return span.bold { font-weight: 500; }
.added-black-row a { color: #fff; text-decoration: underline; }
.white { color: #fff; }
h1 { color: #fff; font-size: 30px; font-weight: 300; }
</style></head><body>
<div class="added-black-row" role="region" aria-labelledby="addedHeader"><div class="container"><div class="added-to-cart row top-twenty">
<div class="col-lg-4 col-md-4 col-sm-12 col-xs-12 white-right padding-right-20">
<h1 id="addedHeader">Item added to your cart</h1>
<p class="added-product-title-white">Fixed generic prototyping board</p>
<p class="added-product-qty-white">Product ID: 5200</p>
<p class="added-product-price-white">Price: $1.95</p>
<p class="added-product-qty-white">Qty: 1</p>
</div>
<div class="col-lg-4 col-md-4 col-sm-12 col-xs-12 padding-left-20">
<div class="added-checkout-or-return"><a href="/shopping_cart" class="blue-button">View Your Cart <i class="fa fa-chevron-right"></i></a><span class="lighter white">or</span><span class="bold"><a href="#" onclick="goBack();">Return to Shopping</a></span></div>
<hr class="hr-white"/>
<div class="added-black-cart"><span>Items in Your Cart:</span> <span class="bold added-cart-count">1</span></div>
<div class="added-black-cart"><span>Subtotal:</span> <span class="bold added-cart-subtotal">$1.95</span></div>
</div>
</div></div></div>
</body></html>`;

export function extractFixture(html = addedFixtureHtml, url = ADDED_URL, layout = true): SiteModel {
  const dom = new JSDOM(html, { url });
  if (layout) {
    const win = dom.window;
    win.HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      const element = this as HTMLElement;
      const cls = element.className.toString();
      const tag = element.tagName.toLowerCase();
      let width = 600;
      let height = 60;
      if (element === win.document.body || tag === 'html') { width = 1280; height = 900; }
      else if (/\badded-black-row\b/.test(cls)) { width = 1280; height = 500; }
      else if (/\bwhite-right\b/.test(cls)) { width = 400; height = 360; }
      else if (/\bblue-button\b/.test(cls)) { width = 303; height = 30; }
      else if (tag === 'h1') { width = 360; height = 36; }
      else if (/\bcontainer\b/.test(cls)) { width = 1170; height = 500; }
      else if (/\brow\b/.test(cls)) { width = 1170; height = 460; }
      else if (tag === 'p') { width = 360; height = 24; }
      else if (tag === 'span' || tag === 'a') { width = 120; height = 20; }
      return { width, height, x: 0, y: 0, top: 0, left: 0, right: width, bottom: height, toJSON: () => ({}) } as DOMRect;
    };
  }
  return extractSite(dom.window.document, url, { title: 'Added to Cart', icons: [] }, []);
}
