/**
 * A small, deterministic server-rendered shop for form rendering, validation and baskets.
 *
 * It deliberately uses ordinary HTML forms and no client framework: search and filters work as URLs,
 * adding to the basket is a real POST with an HttpOnly cookie and a hidden token, and one product page
 * progressively enhances that same POST with a fetch handler. That makes every contract the app is
 * meant to keep executable without depending on a live retailer.
 */
import { randomBytes } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

interface Product { id: string; title: string; price: number; category: string; stock: number; blurb: string; image: string; options?: string[]; }
const PRODUCTS: Product[] = [
  { id: 'pico', title: 'Pico Explorer Board', price: 5.50, category: 'boards', stock: 8, blurb: 'A programmable board for learning and prototyping.', image: 'pico.svg', options: ['Standard', 'Header pins'] },
  { id: 'sensor', title: 'Temperature Sensor', price: 2.25, category: 'sensors', stock: 0, blurb: 'Reads temperature and humidity over a serial line.', image: 'sensor.svg' },
  { id: 'display', title: 'OLED Display 128x64', price: 12.00, category: 'displays', stock: 5, blurb: 'A crisp two-colour display for readouts.', image: 'display.svg', options: ['White', 'Blue'] },
  { id: 'cable', title: 'USB-C Cable 1m', price: 4.50, category: 'accessories', stock: 14, blurb: 'A sturdy cable for power and data.', image: 'cable.svg' },
];

interface CartLine { pid: string; qty: number; option?: string; }
interface Cart { id: string; csrf: string; lines: CartLine[]; }
const carts = new Map<string, Cart>();

function cookies(req: IncomingMessage): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('='); if (at < 0) continue;
    out.set(part.slice(0, at).trim(), part.slice(at + 1).trim());
  }
  return out;
}

function cartFor(req: IncomingMessage, res: ServerResponse): Cart {
  const id = cookies(req).get('shop_cart');
  let cart = id ? carts.get(id) : undefined;
  if (!cart) {
    cart = { id: randomBytes(18).toString('base64url'), csrf: randomBytes(18).toString('base64url'), lines: [] };
    carts.set(cart.id, cart);
    res.setHeader('Set-Cookie', `shop_cart=${cart.id}; Path=/; HttpOnly; SameSite=Lax`);
    if (process.env.SHOP_LOG) console.log('CART NEW', cart.id, 'for', req.method, req.url?.slice(0, 80), 'cookie', id ?? '-');
  } else if (process.env.SHOP_LOG) console.log('CART OLD', cart.id, 'for', req.method, req.url?.slice(0, 80));
  return cart;
}

const money = (n: number) => `$${n.toFixed(2)}`;
const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const count = (cart: Cart) => cart.lines.reduce((n, line) => n + line.qty, 0);

function page(cart: Cart, title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} | Fixture Shop</title><link rel="stylesheet" href="/shop/shop.css"></head><body>
<header><a class="brand" href="/shop/">Fixture Shop</a><nav aria-label="Main navigation"><a href="/shop/search">Search the shop</a> <a href="/shop/cart">Basket (${count(cart)})</a></nav></header>
${body}
<footer><p>Fixture Shop, a stand-in retailer for HyperSpace tests.</p></footer>
</body></html>`;
}

function searchForm(q: string, selectedCategories: string[], inStock: boolean, maxPrice: string, sort: string): string {
  const cat = (value: string, label: string) => `<label><input type="checkbox" name="category" value="${value}"${selectedCategories.includes(value) ? ' checked' : ''}> ${label}</label>`;
  const mp = (value: string, label: string) => `<option value="${value}"${maxPrice === value ? ' selected' : ''}>${label}</option>`;
  return `<form class="search" action="/shop/search" method="get" role="search" aria-label="Search and filter products">
<label for="q">Search products</label><input id="q" name="q" type="search" value="${esc(q)}" placeholder="What are you looking for?">
<fieldset><legend>Filters</legend>
${cat('boards', 'Boards')} ${cat('sensors', 'Sensors')} ${cat('displays', 'Displays')} ${cat('accessories', 'Accessories')}
<label><input type="checkbox" name="inStock" value="1"${inStock ? ' checked' : ''}> In stock only</label>
<label for="maxPrice">Maximum price</label><select id="maxPrice" name="maxPrice">${mp('', 'Any price')}${mp('5', 'Under $5')}${mp('10', 'Under $10')}${mp('20', 'Under $20')}</select>
</fieldset>
<label for="sort">Sort by</label><select id="sort" name="sort"><option value="relevance"${sort === 'relevance' ? ' selected' : ''}>Relevance</option><option value="price-asc"${sort === 'price-asc' ? ' selected' : ''}>Price: low to high</option><option value="price-desc"${sort === 'price-desc' ? ' selected' : ''}>Price: high to low</option></select>
<button type="submit">Search and filter</button>
</form>`;
}

function productCard(p: Product): string {
  return `<article class="product" itemscope itemtype="https://schema.org/Product"><img src="/shop/img/${p.image}" width="160" height="120" alt="${esc(p.title)}"><h2><a href="/shop/product/${p.id}" itemprop="name">${esc(p.title)}</a></h2><p>${esc(p.blurb)}</p><p class="price">${money(p.price)}</p><p>${p.stock > 0 ? `${p.stock} in stock` : 'Out of stock'}</p></article>`;
}

function homePage(cart: Cart): string {
  return page(cart, 'Home', `<main><h1>Fixture Shop</h1><p>Programmable boards, sensors and displays.</p>${searchForm('', [], false, '', 'relevance')}<h2>Featured products</h2>${PRODUCTS.slice(0, 4).map(productCard).join('')}</main>`);
}

function searchPage(cart: Cart, url: URL): string {
  const q = (url.searchParams.get('q') ?? '').trim();
  const categories = url.searchParams.getAll('category');
  const inStock = url.searchParams.has('inStock');
  const maxPrice = url.searchParams.get('maxPrice') ?? '';
  const sort = url.searchParams.get('sort') ?? 'relevance';
  let results = PRODUCTS.filter((p) => {
    const haystack = `${p.title} ${p.category} ${p.blurb}`.toLowerCase();
    return (!q || q.toLowerCase().split(/\s+/).every((word) => haystack.includes(word)))
      && (!categories.length || categories.includes(p.category))
      && (!inStock || p.stock > 0)
      && (!maxPrice || p.price < Number(maxPrice));
  });
  if (sort === 'price-asc') results = [...results].sort((a, b) => a.price - b.price);
  else if (sort === 'price-desc') results = [...results].sort((a, b) => b.price - a.price);
  return page(cart, q ? `Search results for ${q}` : 'Browse products', `<main><h1>${results.length} ${results.length === 1 ? 'product' : 'products'}${q ? ` for “${esc(q)}”` : ''}</h1>${searchForm(q, categories, inStock, maxPrice, sort)}<section aria-label="Products">${results.length ? results.map(productCard).join('') : '<p>No products matched those filters.</p>'}</section></main>`);
}

function addForm(p: Product, cart: Cart, ajax = false): string {
  const options = p.options?.length
    ? `<fieldset><legend>Options</legend>${p.options.map((option, i) => `<label><input type="radio" name="option" value="${esc(option)}"${i === 0 ? ' checked' : ''}> ${esc(option)}</label>`).join('')}</fieldset>`
    : '';
  return `<form id="add-form" action="/shop/cart/add" method="post"${ajax ? ' data-ajax="true"' : ''} aria-label="Add ${esc(p.title)} to your basket">
<input type="hidden" name="_token" value="${cart.csrf}"><input type="hidden" name="pid" value="${p.id}">
<label for="qty">Quantity</label><input id="qty" name="qty" type="number" min="1" max="${p.stock}" required value="1">
${options}
<button type="submit">Add to basket</button>
</form>${ajax ? `<p id="ajax-message" role="status" aria-live="polite"></p><p id="ajax-count"></p>
<script>
document.getElementById('add-form').addEventListener('submit', function (event) {
  event.preventDefault();
  var form = this;
  var qty = form.elements.qty;
  qty.setCustomValidity('');
  if (!form.checkValidity()) { form.reportValidity(); return; }
  var body = '_token=' + encodeURIComponent(form.elements._token.value) + '&pid=' + encodeURIComponent(form.elements.pid.value) + '&qty=' + encodeURIComponent(qty.value) + (form.elements.option ? '&option=' + encodeURIComponent(form.elements.option.value) : '');
  fetch('/shop/cart/add', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' }, body: body })
    .then(function (response) { return response.text().then(function (text) { return { status: response.status, text: text }; }); })
    .then(function (answer) {
      var data = {};
      try { data = JSON.parse(answer.text); } catch (err) { data = { message: answer.text }; }
      if (answer.status >= 200 && answer.status < 300) {
        document.getElementById('ajax-message').textContent = data.message;
        document.getElementById('ajax-count').textContent = 'Basket: ' + data.count + ' item' + (data.count === 1 ? '' : 's');
      } else {
        qty.setCustomValidity(data.message || 'The shop refused that addition.');
        document.getElementById('ajax-message').textContent = data.message || 'The shop refused that addition.';
      }
    })
    .catch(function () { document.getElementById('ajax-message').textContent = 'The shop could not be reached.'; });
});
</script>` : ''}`;
}

function productPage(cart: Cart, p: Product, ajax = false): string {
  const unavailable = p.stock === 0;
  return page(cart, p.title, `<main><p><a href="/shop/search">Back to search</a></p><h1>${esc(p.title)}</h1><img src="/shop/img/${p.image}" width="240" height="180" alt="${esc(p.title)}"><p>${esc(p.blurb)}</p><p class="price">${money(p.price)}</p><p>${unavailable ? 'Out of stock' : `${p.stock} in stock`}</p>${unavailable ? '<p>This product can’t be added to your basket.</p>' : addForm(p, cart, ajax)}</main>`);
}

function validatePage(cart: Cart, hostile = false): string {
  const onsubmit = hostile ? 'while (true) { } return true' : 'return validateCode(event, this)';
  const script = hostile ? '' : `<script>function validateCode(event, form) { var input = form.elements.code; input.setCustomValidity(''); if (input.value === 'ZZ99') { input.setCustomValidity('ZZ codes are not accepted.'); document.getElementById('validate-message').textContent = input.validationMessage; return false; } if (!/^[A-Z]{2}[0-9]{2}$/.test(input.value)) { input.setCustomValidity('Use two capital letters followed by two digits, such as AB12.'); document.getElementById('validate-message').textContent = input.validationMessage; return false; } document.getElementById('validate-message').textContent = 'Code checked by the page.'; return true; }</script>`;
  return page(cart, hostile ? 'Hostile form' : 'Validate an order code', `<main><h1>${hostile ? 'Check an endless code' : 'Validate an order code'}</h1><p>For testing validation and submitted messages.</p><form id="validate-form" action="/shop/validated" method="post" onsubmit="${onsubmit}"><label for="code">Order code</label><input id="code" name="code" required minlength="4" maxlength="6" pattern="[A-Z]{2}[0-9]{2}" title="Two capital letters followed by two digits" aria-describedby="code-help"><p id="code-help">Two capital letters followed by two digits.</p><p id="validate-message" role="alert"></p><button type="submit">Check code</button></form>${script}</main>`);
}

function ajaxPage(cart: Cart): string {
  const p = PRODUCTS[0];
  return page(cart, 'Ajax add', `<main><h1>Add without leaving the page</h1><p>${esc(p.title)} ${money(p.price)}</p>${addForm(p, cart, true)}</main>`);
}

function textareaPage(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Leave a note | Fixture Shop</title></head><body>
<main><h1>Leave a note</h1><form id="note-form" action="/shop/textarea/result" method="post" aria-label="Leave a note">
<label for="note">Note</label><textarea id="note" name="note" rows="4" cols="32" maxlength="80" required></textarea>
<button type="submit">Send note</button>
</form></main></body></html>`;
}

function cartPage(cart: Cart, message = ''): string {
  const lines = cart.lines.map((line) => {
    const p = PRODUCTS.find((c) => c.id === line.pid)!;
    return `<li><h2>${esc(p.title)}</h2><p>${money(p.price)} × ${line.qty}${line.option ? `, ${esc(line.option)}` : ''}</p><form action="/shop/cart/remove" method="post" aria-label="Remove ${esc(p.title)}"><input type="hidden" name="_token" value="${cart.csrf}"><input type="hidden" name="pid" value="${p.id}"><button type="submit">Remove</button></form></li>`;
  }).join('');
  const total = cart.lines.reduce((sum, line) => sum + (PRODUCTS.find((p) => p.id === line.pid)?.price ?? 0) * line.qty, 0);
  return page(cart, 'Basket', `<main><h1>Your basket</h1>${message ? `<p role="status">${esc(message)}</p>` : ''}${lines ? `<ul>${lines}</ul><p>Total ${money(total)}</p>` : '<p>Your basket is empty.</p>'}<p><a href="/shop/search">Continue shopping</a></p></main>`);
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size > 64 * 1024) { req.destroy(); reject(new Error('too large')); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function send(res: ServerResponse, status: number, body: string, type = 'text/html; charset=utf-8', headers: Record<string, string | string[]> = {}): void {
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'Cache-Control': 'no-store', ...headers }).end(body);
}

function intelPage(cart: Cart, title: string, body: string): string {
  const sections: [string, [string, string][]][] = [
    ['Food cupboard', [['/shop/intel/search?q=tea', 'Tea & coffee'], ['/shop/intel/search?q=pasta', 'Pasta & rice'], ['/shop/intel/search?q=beans', 'Tins & jars'], ['/shop/intel/search?q=oil', 'Oil & vinegar'], ['/shop/intel/search?q=cereal', 'Breakfast'], ['/shop/intel/search?q=snacks', 'Crisps & snacks'], ['/shop/intel/search?q=herbs', 'Herbs & spices'], ['/shop/intel/search?q=baking', 'Baking'], ['/shop/intel/search?q=sauces', 'Sauces']]],
    ['Household', [['/shop/intel/search?q=cleaning', 'Cleaning'], ['/shop/intel/search?q=kitchen', 'Kitchen'], ['/shop/intel/search?q=bathroom', 'Bathroom'], ['/shop/intel/search?q=laundry', 'Laundry'], ['/shop/intel/search?q=bins', 'Bins & bags'], ['/shop/intel/search?q=paper', 'Paper & wraps']]],
    ['Fresh', [['/shop/intel/search?q=milk', 'Milk & dairy'], ['/shop/intel/search?q=fruit', 'Fruit'], ['/shop/intel/search?q=vegetables', 'Vegetables'], ['/shop/intel/search?q=meat', 'Meat'], ['/shop/intel/search?q=fish', 'Fish'], ['/shop/intel/search?q=bakery', 'Bakery'], ['/shop/intel/search?q=chilled', 'Chilled'], ['/shop/intel/search?q=frozen', 'Frozen']]],
  ];
  const menus = sections.map(([group, links]) => `<h2>${esc(group)}</h2><ul>${links.map(([href, label]) => `<li><a href="${href}">${esc(label)}</a></li>`).join('')}</ul>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)} | Fieldfare Market fixture</title><link rel="stylesheet" href="/shop/shop.css"><style>h1 { color: rgb(12, 34, 56); }</style><script>window.__fieldfareScriptRan = (window.__fieldfareScriptRan || 0) + 1;</script></head><body>
<header><a class="brand" href="/shop/intel"><img src="/shop/img/market.svg" width="64" height="48" alt="Fieldfare Market logo">Fieldfare Market</a>
<nav aria-label="Main navigation">${menus}<p><a href="/shop/cart">Basket (${count(cart)})</a> <a href="/shop/cart/add?pid=cable&amp;qty=1">Add to Cart</a> <a href="/shop/intel/account">My account</a> <a href="/shop/intel/checkout">Checkout</a></p></nav>
${body}
</header>
<footer><p>Fieldfare Market is a made-up fixture for HyperSpace’s cabin tests, not Tesco or any other retailer.</p></footer>
</body></html>`;
}

interface IntelFilters { categories: string[]; inStock: boolean; maxPrice: string; sort: string; }
const NO_INTEL_FILTERS: IntelFilters = { categories: [], inStock: false, maxPrice: '', sort: 'relevance' };
const INTEL_DEPARTMENTS: Record<string, string> = { pico: 'household', sensor: 'fresh', display: 'household', cable: 'food' };

function intelSearchForm(q: string, detailed: boolean, filters: IntelFilters = NO_INTEL_FILTERS): string {
  const cat = (value: string, label: string) => `<label><input type="checkbox" name="category" value="${value}"${filters.categories.includes(value) ? ' checked' : ''}> ${label}</label>`;
  const mp = (value: string, label: string) => `<option value="${value}"${filters.maxPrice === value ? ' selected' : ''}>${label}</option>`;
  const so = (value: string, label: string) => `<option value="${value}"${filters.sort === value ? ' selected' : ''}>${label}</option>`;
  return `<form class="search" action="/shop/intel/search" method="get" role="search" aria-label="Search Fieldfare Market">
<label for="intel-q">Search products</label><input id="intel-q" name="q" type="search" value="${esc(q)}" placeholder="What are you looking for?">
${detailed ? `<fieldset><legend>Filters</legend>
${cat('food', 'Food cupboard')} ${cat('household', 'Household')} ${cat('fresh', 'Fresh')}
<label><input type="checkbox" name="inStock" value="1"${filters.inStock ? ' checked' : ''}> In stock only</label>
<label for="intel-maxPrice">Maximum price</label><select id="intel-maxPrice" name="maxPrice">${mp('', 'Any price')}${mp('5', 'Under $5')}${mp('10', 'Under $10')}</select>
<label for="intel-sort">Sort by</label><select id="intel-sort" name="sort">${so('relevance', 'Relevance')}${so('price-asc', 'Price: low to high')}</select>
</fieldset>` : ''}
<button type="submit">Search</button>
</form>`;
}

function intelProductCard(p: Product): string {
  return `<article class="product"><img src="/shop/img/${p.image}" width="160" height="120" alt="${esc(p.title)}"><h2><a href="/shop/intel/product/${p.id}">${esc(p.title)}</a></h2><p>${esc(p.blurb)}</p><p class="price">${money(p.price)}</p><p>${p.stock > 0 ? `${p.stock} in stock` : 'Out of stock'}</p></article>`;
}

function intelHome(cart: Cart): string {
  return intelPage(cart, 'Groceries, home and fresh', `<main><h1>Good food, right where you are</h1><p>Programmable boards, sensors and displays are fixture stock standing in for groceries.</p><p>Loading…</p><p>Loading…</p>${intelSearchForm('', false)}<h2>Trending now</h2><div class="grid">${PRODUCTS.slice(0, 4).map(intelProductCard).join('')}</div><p>USB-C Cable 1m</p><p>$4.50</p><p>14 in stock</p></main>`);
}

function intelThinPage(cart: Cart): string {
  return intelPage(cart, 'Original thin groceries fixture', `<main><h1>Good food, right where you are</h1><p>Programmable boards, sensors and displays are fixture stock standing in for groceries.</p><p>Loading…</p><p>Loading…</p>${intelSearchForm('', false)}<h2>Trending now</h2><div class="grid">${PRODUCTS.slice(0, 4).map(intelProductCard).join('')}</div></main>`);
}

function intelLinksPage(cart: Cart): string {
  return intelPage(cart, 'Basket, account and checkout links', `<main><h1>Link checks</h1><p>Content links for the cabin tests, none of them a bulk Add to Cart action or a purchase step.</p><p>USB-C Cable 1m</p><p>$4.50</p><p>14 in stock</p>${intelSearchForm('', false)}<ul aria-label="Basket and account links"><li><a href="/shop/cart?view=content-basket">Basket contents</a></li><li><a href="/shop/cart?view=content-cart">Cart contents</a></li><li><a href="/shop/intel/product/cable">USB-C Cable 1m</a></li><li><a href="/shop/cart/add?pid=cable&amp;qty=2&amp;from=links">Add to Cart</a></li><li><a href="/shop/intel/member">Account</a></li><li><a href="/shop/intel/checkout?from=links">Checkout</a></li><li><a href="/shop/intel/account?from=links">My account</a></li></ul></main>`);
}

function intelSearch(cart: Cart, url: URL): string {
  const q = (url.searchParams.get('q') ?? '').trim();
  const filters: IntelFilters = {
    categories: url.searchParams.getAll('category'),
    inStock: url.searchParams.has('inStock'),
    maxPrice: url.searchParams.get('maxPrice') ?? '',
    sort: url.searchParams.get('sort') ?? 'relevance',
  };
  let results = PRODUCTS.filter((p) => {
    const haystack = `${p.title} ${p.category} ${p.blurb}`.toLowerCase();
    return (!q || q.toLowerCase().split(/\s+/).every((word) => haystack.includes(word)))
      && (!filters.categories.length || filters.categories.includes(INTEL_DEPARTMENTS[p.id]))
      && (!filters.inStock || p.stock > 0)
      && (!filters.maxPrice || p.price < Number(filters.maxPrice));
  });
  if (filters.sort === 'price-asc') results = [...results].sort((a, b) => a.price - b.price);
  const body = results.length
    ? `<h2>${results.length} result${results.length === 1 ? '' : 's'}</h2><div class="grid">${results.map(intelProductCard).join('')}</div>`
    : '<h2>No results</h2><p>Nothing found. Try another search.</p>';
  return intelPage(cart, q ? `Search results for ${q}` : 'Browse all products', `<main><h1>${q ? `Search results for “${esc(q)}”` : 'Browse all products'}</h1>${intelSearchForm(q, true, filters)}${body}</main>`);
}

function intelProduct(cart: Cart, id: string): string | null {
  const p = PRODUCTS.find((product) => product.id === id);
  if (!p) return null;
  return intelPage(cart, p.title, `<main><h1>${esc(p.title)}</h1><img src="/shop/img/${p.image}" width="240" height="180" alt="${esc(p.title)}"><p>${esc(p.blurb)}</p><p class="price">${money(p.price)}</p><p>${p.stock} in stock</p><p><a href="/shop/intel/search">Back to results</a></p><h2>Details</h2><p>A one-metre USB-C cable for power and data, with a moulded connector and a sturdy cable jacket.</p><h2>Delivery and returns</h2><p>Fixture delivery is available on this item; returns are handled by the fixture shop, not a real retailer.</p><h2>Reviews</h2><p>“A sturdy cable for the cabin tests.”</p><p><a href="/shop/intel/search?q=cable">More USB-C cables</a></p>${intelSearchForm('', false)}<form action="/shop/cart/add" method="post" aria-label="Add ${esc(p.title)} to your basket"><input type="hidden" name="_token" value="${cart.csrf}"><input type="hidden" name="pid" value="${p.id}"><label for="qty">Quantity</label><input id="qty" name="qty" type="number" min="1" max="${p.stock}" value="1" required><button type="submit">Add to Basket</button></form></main>`);
}

/** Handles a /shop/* request. Returns false when it isn't ours. */
export async function handleShop(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1:4610');
  const path = url.pathname;
  if (!path.startsWith('/shop/')) return false;
  if (path === '/shop/shop.css') {
    send(res, 200, 'body{font-family:Georgia,serif;margin:2rem;background:#f7f2df;color:#20321f}header{border-bottom:2px solid #204a34;padding-bottom:1rem}nav a{margin-right:1rem}article{border-bottom:1px solid #bbb;padding:1rem 0}.price{font-size:1.4rem;font-weight:bold}form{max-width:32rem;margin:1rem 0}label{display:block;margin:.4rem 0}fieldset{margin:.6rem 0}button{font:inherit;padding:.5rem .9rem;background:#205a38;color:white;border:0;border-radius:6px}#ajax-message{font-weight:bold}', 'text/css; charset=utf-8');
    return true;
  }
  if (path === '/shop/img/market.svg') {
    send(res, 200, '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="64" height="48" fill="#244a32"/><text x="32" y="32" fill="white" font-size="24" text-anchor="middle">F</text></svg>', 'image/svg+xml');
    return true;
  }
  if (path.startsWith('/shop/img/')) {
    const id = path.slice('/shop/img/'.length, -'.svg'.length);
    const product = PRODUCTS.find((p) => p.id === id);
    if (!product) { send(res, 404, '<h1>Not found</h1>'); return true; }
    send(res, 200, `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" fill="#244a32"/><circle cx="120" cy="80" r="42" fill="#d6ad45"/><text x="120" y="150" fill="white" font-size="18" text-anchor="middle">${esc(product.title.slice(0, 24))}</text></svg>`, 'image/svg+xml');
    return true;
  }
  const anonymousIntel = ['/shop/intel', '/shop/intel/search', '/shop/intel/links', '/shop/intel/thin'].includes(path) && req.method === 'GET';
  const cart: Cart = anonymousIntel ? { id: 'anonymous-intel', csrf: 'anonymous-intel-token', lines: [] } : cartFor(req, res);
  if (path === '/shop/' && req.method === 'GET') { send(res, 200, homePage(cart)); return true; }
  if (path === '/shop/search' && req.method === 'GET') { send(res, 200, searchPage(cart, url)); return true; }
  if (path === '/shop/cart' && req.method === 'GET') { send(res, 200, cartPage(cart), 'text/html; charset=utf-8', {}); return true; }
  if (path === '/shop/validate' && req.method === 'GET') { send(res, 200, validatePage(cart)); return true; }
  if (path === '/shop/ajax' && req.method === 'GET') { send(res, 200, ajaxPage(cart)); return true; }
  if (path === '/shop/hostile' && req.method === 'GET') { send(res, 200, validatePage(cart, true)); return true; }
  if (path === '/shop/intel' && req.method === 'GET') { send(res, 200, intelHome(cart)); return true; }
  if (path === '/shop/intel/search' && req.method === 'GET') { send(res, 200, intelSearch(cart, url)); return true; }
  if (path === '/shop/intel/links' && req.method === 'GET') { send(res, 200, intelLinksPage(cart)); return true; }
  if (path === '/shop/intel/thin' && req.method === 'GET') { send(res, 200, intelThinPage(cart)); return true; }
  const intelProductMatch = /^\/shop\/intel\/product\/([a-z]+)$/.exec(path);
  if (intelProductMatch && req.method === 'GET') {
    const html = intelProduct(cart, intelProductMatch[1]);
    send(res, html ? 200 : 404, html ?? page(cart, 'Not found', '<main><h1>No such product</h1></main>')); return true;
  }
  if (path === '/shop/textarea' && req.method === 'GET') { send(res, 200, textareaPage()); return true; }
  if (path === '/shop/textarea/result' && req.method === 'POST') {
    const body = new URLSearchParams((await readBody(req)).toString('utf8'));
    const note = body.get('note') ?? '';
    send(res, 200, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Note received | Fixture Shop</title></head><body><main><h1>Note received</h1><pre>${esc(note)}</pre></main></body></html>`);
    return true;
  }
  const productMatch = /^\/shop\/product\/([a-z]+)$/.exec(path);
  if (productMatch && req.method === 'GET') {
    const product = PRODUCTS.find((p) => p.id === productMatch[1]);
    if (!product) { send(res, 404, page(cart, 'Not found', '<main><h1>No such product</h1></main>')); return true; }
    send(res, 200, productPage(cart, product, url.searchParams.has('ajax')));
    return true;
  }
  if (path === '/shop/cart/add' && req.method === 'POST') {
    const body = new URLSearchParams((await readBody(req)).toString('utf8'));
    const requestedWith = req.headers['x-requested-with']; const ajax = (Array.isArray(requestedWith) ? requestedWith[0] : requestedWith ?? '').toLowerCase() === 'xmlhttprequest';
    if (process.env.SHOP_LOG) console.log('ADD', { token: body.get('_token'), cart: cart.id, csrf: cart.csrf, cookie: cookies(req).get('shop_cart'), qty: body.get('qty'), pid: body.get('pid') });
    if (body.get('_token') !== cart.csrf) {
      send(res, 403, ajax ? JSON.stringify({ message: 'The shop could not verify that form. Reload the page and try again.' }) : page(cart, 'Form refused', '<main><h1>The shop could not verify that form</h1><p>Reload the page and try again.</p></main>'), ajax ? 'application/json' : 'text/html; charset=utf-8');
      return true;
    }
    const product = PRODUCTS.find((p) => p.id === body.get('pid'));
    const qty = Number(body.get('qty'));
    if (!product || !Number.isInteger(qty) || qty < 1 || qty > product.stock) {
      const message = !product ? 'That product is no longer available.' : qty > product.stock ? `Only ${product.stock} of ${product.title} are in stock.` : 'Quantity must be at least 1.';
      send(res, 422, ajax ? JSON.stringify({ message }) : page(cart, 'Cannot add to basket', `<main><h1>Cannot add to basket</h1><p>${esc(message)}</p><p><a href="/shop/product/${product?.id ?? ''}">Back to the product</a></p></main>`), ajax ? 'application/json' : 'text/html; charset=utf-8');
      return true;
    }
    const option = body.get('option') || undefined;
    const line = cart.lines.find((l) => l.pid === product.id && l.option === option);
    if (line) line.qty += qty; else cart.lines.push({ pid: product.id, qty, ...(option ? { option } : {}) });
    if (ajax) {
      send(res, 200, JSON.stringify({ message: `Added ${qty} × ${product.title} to your basket.`, count: count(cart), total: cart.lines.reduce((sum, l) => sum + (PRODUCTS.find((p) => p.id === l.pid)?.price ?? 0) * l.qty, 0) }), 'application/json; charset=utf-8');
      return true;
    }
    res.writeHead(303, { Location: '/shop/cart', 'Cache-Control': 'no-store' }).end();
    return true;
  }
  if (path === '/shop/cart/remove' && req.method === 'POST') {
    const body = new URLSearchParams((await readBody(req)).toString('utf8'));
    if (body.get('_token') !== cart.csrf) { send(res, 403, page(cart, 'Form refused', '<main><h1>The shop could not verify that form</h1></main>')); return true; }
    cart.lines = cart.lines.filter((l) => l.pid !== body.get('pid'));
    res.writeHead(303, { Location: '/shop/cart', 'Cache-Control': 'no-store' }).end();
    return true;
  }
  if (path.startsWith('/shop/outcome/') && req.method === 'GET') {
    const outcomePage = (title: string, body: string) => page(cart, title, body);
    const currentBody = (kind: string, token: string) => {
      const label = `${kind[0]?.toUpperCase() ?? ''}${kind.slice(1)} form`;
      return `<main><h1>Outcome forms</h1><p>Current page content.</p><form class="search" aria-label="${esc(label)}" action="/shop/outcome/${encodeURIComponent(kind)}" method="get"><label for="q">Query</label><input id="q" name="q" type="search" value="Kept"><input type="hidden" name="_token" value="${esc(token)}"><button type="submit">Submit ${esc(label)}</button></form></main>`;
    };
    const token = randomBytes(9).toString('base64url');
    if (path === '/shop/outcome/start') {
      const kind = url.searchParams.get('kind') ?? 'results';
      if (!/^(results|spa|noscript|loading|error403|error500|soft502|same|mixed|gallery|advanced|fail|empty|redirect-same|health|cross)$/.test(kind)) {
        send(res, 404, outcomePage('Not found', '<main><h1>Page not found</h1></main>'));
        return true;
      }
      let body = currentBody(kind, token);
      if (kind === 'cross') {
        const target = url.searchParams.get('target') ?? '';
        let parsed: URL | null = null;
        try { parsed = new URL(target); } catch { parsed = null; }
        if (!parsed || parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
          send(res, 400, outcomePage('Bad target', '<main><h1>Bad target</h1></main>'));
          return true;
        }
        body = body.replace('action="/shop/outcome/cross"', `action="${esc(parsed.href)}"`);
      }
      send(res, 200, outcomePage('Outcome start', body));
      return true;
    }
    const kind = path.slice('/shop/outcome/'.length);
    const query = (url.searchParams.get('q') ?? '').trim();
    if (kind === 'results' || kind === 'mixed') {
      const heading = `${query ? `1 product for “${esc(query)}”` : '1 product'}`;
      const note = kind === 'mixed' ? '<p>Please enable JavaScript to use this site.</p>' : '';
      send(res, 200, outcomePage(query ? `Search results for ${query}` : 'Search results', `<main><h1>${heading}</h1>${note}<ul><li><a href="/shop/product/cable">USB-C Cable 1m</a></li></ul><p>$4.50</p>${currentBody(kind, token).replace('<main><h1>Outcome forms</h1><p>Current page content.</p>', '<div>').replace('</main>', '</div>')}</main>`));
      return true;
    }
    if (kind === 'spa') {
      send(res, 200, '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>SPA results | Fixture Shop</title></head><body><div id="root"></div><script>document.getElementById("root").textContent = "Client rendered results";</script></body></html>');
      return true;
    }
    if (kind === 'noscript') {
      send(res, 200, '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>JavaScript required | Fixture Shop</title></head><body><noscript>Please enable JavaScript to use this site.</noscript></body></html>');
      return true;
    }
    if (kind === 'loading') {
      send(res, 200, '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Loading results | Fixture Shop</title></head><body><p>Loading…</p><div id="root"></div><script>document.getElementById("root").textContent = "Client rendered results";</script></body></html>');
      return true;
    }
    if (kind === 'error403') {
      send(res, 403, outcomePage('Access denied', '<main><h1>Access denied</h1><p>You do not have permission to search.</p></main>'));
      return true;
    }
    if (kind === 'error500') {
      send(res, 500, outcomePage('500 Internal Server Error', '<main><h1>Server error</h1><p>Database on fire.</p></main>'));
      return true;
    }
    if (kind === 'soft502') {
      send(res, 200, outcomePage('502 Bad Gateway', '<main><h1>Bad Gateway</h1><p>The search backend did not answer.</p></main>'));
      return true;
    }
    if (kind === 'same') {
      send(res, 200, outcomePage('Outcome start', currentBody('same', randomBytes(9).toString('base64url'))));
      return true;
    }
    if (kind === 'redirect-same') {
      if (!url.searchParams.has('redirected')) {
        const redirected = new URL(url.toString());
        redirected.searchParams.set('redirected', '1');
        res.writeHead(302, { Location: `${redirected.pathname}${redirected.search}`, 'Cache-Control': 'no-store' }).end();
        return true;
      }
      send(res, 200, outcomePage('Outcome start', currentBody('redirect-same', randomBytes(9).toString('base64url'))));
      return true;
    }
    if (kind === 'gallery') {
      send(res, 200, outcomePage('Gallery', '<main><img src="/shop/img/cable.svg" width="160" height="120" alt="USB-C Cable 1m"></main>'));
      return true;
    }
    if (kind === 'advanced') {
      send(res, 200, outcomePage('Outcome start', '<main><form class="search" aria-label="Advanced search" action="/shop/outcome/advanced" method="get"><label for="aq">Query</label><input id="aq" name="q" value="Kept"><label for="price">Maximum price</label><select id="price" name="maxPrice"><option value="">Any price</option><option value="10">Under $10</option></select><button type="submit">Search advanced</button></form></main>'));
      return true;
    }
    if (kind === 'fail') {
      send(res, 502, 'Upstream search failed', 'text/plain; charset=utf-8');
      return true;
    }
    if (kind === 'empty') {
      res.writeHead(204, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end();
      return true;
    }
    if (kind === 'health') {
      send(res, 200, outcomePage('Healthy', '<main><h1>Healthy</h1><p>Fixture is ready.</p></main>'));
      return true;
    }
    send(res, 404, outcomePage('Not found', '<main><h1>Page not found</h1></main>'));
    return true;
  }
  if (path === '/shop/validated' && req.method === 'POST') {
    const body = new URLSearchParams((await readBody(req)).toString('utf8'));
    const code = body.get('code') ?? '';
    if (!/^[A-Z]{2}[0-9]{2}$/.test(code)) { send(res, 422, page(cart, 'Code refused', '<main><h1>Code refused</h1><p>That code was not accepted.</p></main>')); return true; }
    send(res, 200, page(cart, 'Code accepted', `<main><h1>Code accepted</h1><p>The shop accepted ${esc(code)}.</p></main>`));
    return true;
  }
  send(res, 404, page(cart, 'Not found', '<main><h1>Page not found</h1></main>'));
  return true;
}
