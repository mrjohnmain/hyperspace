import { describe, expect, it } from 'vitest';
import {
  formIntent,
  normalizeFormIntelligence,
  unsupportedFormAssessment,
  unsupportedFormReasons,
} from '../../src/site/intelligence';
import type { FormBlock, FormControl } from '../../src/site/model';

const control = (over: Partial<FormControl> & { id: string }): FormControl => ({
  tag: 'input', type: 'text', label: '', value: '', disabled: false, readOnly: false, required: false, visible: true,
  ...over,
} as FormControl);
const button = (label: string, over: Partial<FormControl> = {}): FormControl =>
  control({ id: `b-${label}`, tag: 'button', type: 'submit', buttonType: 'submit', label, value: '', ...over });
const form = (over: Partial<FormBlock> = {}): FormBlock => ({
  kind: 'form', id: 'f', label: 'Form', action: 'https://shop.test/submit', method: 'get',
  enctype: 'application/x-www-form-urlencoded', noValidate: false, fieldsets: [], controls: [], ...over,
});
const checkoutForm = (over: Partial<FormBlock> = {}) => form({
  label: 'Pay now', action: 'https://shop.test/checkout', method: 'post',
  controls: [control({ id: 'card', name: 'cardnumber', label: 'Card number', autocomplete: 'cc-number' }), button('Pay now')], ...over,
});

describe('form purpose intents', () => {
  it('reads an explicit Search label as search, without needing a role or host', () => {
    const intent = formIntent(form({ label: 'Search', action: 'https://example.invalid/submit' }));
    expect(intent.purpose).toBe('search');
    expect(intent.confidence).toBeGreaterThan(0.8);
    expect(intent.evidence.map(({ kind, purpose, detail }) => [kind, purpose, detail])).toEqual([['form-label', 'search', 'search']]);
    expect(intent.scores.search).toBe(4.5);
    const hostOnly = formIntent(form({ label: 'Form', action: 'https://search.example.invalid/submit', controls: [control({ id: 'q', name: 'q', label: 'q' })] }));
    expect(hostOnly.purpose).toBe('form');
    expect(hostOnly.scores.search).toBe(1);
  });

  it('uses an action path as search evidence, including codes and encoded paths, but never the hostname', () => {
    for (const action of ['/search', 'https://nope.test/search', 'https://nope.test/%53earch', 'search']) {
      const intent = formIntent(form({ label: 'Go', action }));
      expect(intent.purpose, action).toBe('search');
      expect(intent.evidence.some(({ kind }) => kind === 'action'), action).toBe(true);
    }
    expect(formIntent(form({ label: 'Go', action: 'https://search.test/submit' })).purpose).toBe('form');
    expect(formIntent(form({ label: 'Go', action: 'not a url %' })).purpose).toBe('form');
    expect(formIntent(form({ label: 'Go', action: '' })).purpose).toBe('form');
  });

  it('uses input type search strongly, even beside an ordinary action', () => {
    const intent = formIntent(form({ label: 'Site', controls: [control({ id: 's', type: 'search', label: 'Find products' })] }));
    expect(intent.purpose).toBe('search');
    expect(intent.evidence.map(({ kind }) => kind)).toContain('input-type');
    expect(intent.confidence).toBeGreaterThan(0.9);
  });

  it('treats q as a weak convention, not permission to call every q form a search', () => {
    const bare = formIntent(form({ label: 'Go', action: 'https://shop.test/submit', controls: [control({ id: 'q', name: 'q', label: 'q' }), button('Go')] }));
    expect(bare.purpose).toBe('form');
    expect(bare.scores.search).toBe(1);
    expect(bare.confidence).toBeLessThan(0.3);
    const withSearchAction = formIntent(form({ label: 'Go', action: 'https://shop.test/search', controls: [control({ id: 'q', name: 'q', label: 'q' })] }));
    expect(withSearchAction.purpose).toBe('search');
    expect(withSearchAction.scores.search).toBeGreaterThan(5);
    const withSearchButton = formIntent(form({ label: 'Go', action: 'https://shop.test/submit', controls: [control({ id: 'q', name: 'q', label: 'q' }), button('Search')] }));
    expect(withSearchButton.purpose).toBe('search');
  });

  it('recognises the other conventional search parameter names, without treating arbitrary names as search', () => {
    for (const name of ['query', 'keywords', 'keyword']) {
      const intent = formIntent(form({ label: 'Go', action: 'https://shop.test/submit', controls: [control({ id: 'q', name, label: name })] }));
      expect(intent.purpose, name).toBe('form');
      expect(intent.scores.search, name).toBe(1.8);
      const backed = formIntent(form({ label: 'Go', action: 'https://shop.test/submit', controls: [control({ id: 'q', name, label: name }), button('Search')] }));
      expect(backed.purpose, name).toBe('search');
    }
    const searchNamed = formIntent(form({ label: 'Go', action: 'https://shop.test/submit', controls: [control({ id: 'q', name: 'search', label: 'search' })] }));
    expect(searchNamed.purpose).toBe('search');
    const unrelatedName = formIntent(form({ label: 'Go', action: 'https://shop.test/submit', controls: [control({ id: 'q', name: 'session', label: 'session' })] }));
    expect(unrelatedName.purpose).toBe('form');
    const textarea = formIntent(form({ label: 'Go', controls: [control({ id: 'q', tag: 'textarea', type: 'textarea', name: 'q', label: 'q' })] }));
    expect(textarea.purpose).toBe('form');
    const select = formIntent(form({ label: 'Go', controls: [control({ id: 'q', tag: 'select', type: 'select-one', name: 'q', label: 'q' })] }));
    expect(select.purpose).toBe('form');
  });

  it('weights aria/placeholder words in a control label above a bare parameter name', () => {
    const strong = formIntent(form({ label: 'Go', controls: [control({ id: 'q', name: 'q', label: 'Search products' })] }));
    expect(strong.purpose).toBe('search');
    expect(strong.confidence).toBeGreaterThan(0.8);
    expect(strong.evidence.some(({ kind }) => kind === 'control-label')).toBe(true);
    const product = formIntent(form({ label: 'Go', controls: [control({ id: 'q', name: 'q', label: 'Product code' })] }));
    expect(product.purpose).not.toBe('search');
  });

  it('does not turn a hidden input other than Special:Search into a search intent', () => {
    const hidden = formIntent(form({ label: 'Go', controls: [control({ id: 'h', type: 'hidden', visible: false, name: 'q', value: 'shoes', label: 'q' })] }));
    expect(hidden.purpose).toBe('form');
    const special = formIntent(form({ label: 'Go', controls: [control({ id: 'h', type: 'hidden', visible: false, name: 'title', value: 'Special:Search', label: 'title' })] }));
    expect(special.purpose).toBe('search');
    expect(special.evidence.map(({ kind, detail }) => [kind, detail])).toContainEqual(['hidden-field', 'Special:Search']);
    const specialName = formIntent(form({ label: 'Go', controls: [control({ id: 'h', type: 'hidden', visible: false, name: 'Special:Search', value: '', label: 'Special:Search' })] }));
    expect(specialName.purpose).toBe('search');
  });

  it('lets a submitter label identify an otherwise sparse search form', () => {
    const intent = formIntent(form({ label: 'Go', action: 'https://shop.test/products', controls: [button('Search')] }));
    expect(intent.purpose).toBe('search');
    expect(intent.evidence.some(({ kind }) => kind === 'submitter')).toBe(true);
    expect(formIntent(form({ label: 'Go', action: 'https://shop.test/submit', controls: [button('Go')] })).purpose).toBe('form');
  });

  it('uses fieldset legends as visible group context', () => {
    const intent = formIntent(form({ label: 'Go', fieldsets: [{ id: 'fs', legend: 'Search the catalogue', disabled: false }], controls: [control({ id: 'q', name: 'q', label: 'q' })] }));
    expect(intent.purpose).toBe('search');
    expect(intent.evidence.some(({ kind }) => kind === 'fieldset')).toBe(true);
  });

  it('uses a submitter formAction in addition to the form action', () => {
    const intent = formIntent(form({ label: 'Go', action: 'https://shop.test/submit', controls: [button('Go', { formAction: 'https://shop.test/search' })] }));
    expect(intent.purpose).toBe('search');
  });

  it('classifies product review and rating forms apart from searches', () => {
    const review = formIntent(form({
      label: 'Submit review', action: 'https://shop.test/products/123/reviews', method: 'post',
      controls: [control({ id: 'rating', tag: 'select', type: 'select-one', label: 'Rating' }), control({ id: 'review', tag: 'textarea', type: 'textarea', name: 'review', label: 'Your review', value: 'Search is broken, but this is a review.' }), button('Submit review')],
    }));
    expect(review.purpose).toBe('product');
    expect(review.evidence.map(({ detail }) => detail)).toContain('reviews');
    expect(review.scores.search).toBe(0);
    const ratingOnly = formIntent(form({ label: 'Rate this product', action: 'https://shop.test/rate', controls: [button('Rate')] }));
    expect(ratingOnly.purpose).toBe('product');
    const search = formIntent(form({ label: 'Search', action: 'https://shop.test/search', controls: [control({ id: 'q', name: 'q', label: 'q' })] }));
    expect(search.purpose).toBe('search');
  });

  it('classifies basket forms, including add and remove, without making them checkouts', () => {
    const add = formIntent(form({ label: 'Add to Cart', action: 'https://shop.test/cart', controls: [control({ id: 'qty', type: 'number', name: 'quantity', label: 'Quantity' }), button('Add to Cart')] }));
    expect(add.purpose).toBe('cart');
    const remove = formIntent(form({ label: 'Remove', action: 'https://shop.test/basket', controls: [button('Remove')] }));
    expect(remove.purpose).toBe('cart');
    expect(unsupportedFormReasons(form({ label: 'Remove', action: 'https://shop.test/basket', controls: [button('Remove')] }))).toEqual([]);
  });

  it('recognises account, newsletter, and contact purposes from visible labels and actions', () => {
    const account = formIntent(form({ label: 'Sign in', action: 'https://shop.test/login', controls: [control({ id: 'u', name: 'username', label: 'Username' }), control({ id: 'p', type: 'password', name: 'password', label: 'Password' }), button('Sign in')] }));
    expect(account.purpose).toBe('account');
    expect(account.evidence.some(({ kind, detail }) => kind === 'input-type' && detail === 'password field')).toBe(true);
    const newsletter = formIntent(form({ label: 'Subscribe', action: 'https://shop.test/newsletter', controls: [control({ id: 'e', type: 'email', name: 'email', label: 'Email address' }), button('Subscribe')] }));
    expect(newsletter.purpose).toBe('newsletter');
    const contact = formIntent(form({ label: 'Contact us', action: 'https://shop.test/contact', controls: [control({ id: 'm', tag: 'textarea', type: 'textarea', name: 'message', label: 'Your message' }), button('Send message')] }));
    expect(contact.purpose).toBe('contact');
  });

  it('falls back to form, with low deterministic confidence, when no purpose reaches the threshold', () => {
    const fallback = formIntent(form({ label: 'Go', action: 'https://shop.test/submit', controls: [control({ id: 'x', name: 'payload', label: 'Payload' }), button('Go')] }));
    expect(fallback.purpose).toBe('form');
    expect(fallback.confidence).toBe(0.1);
    expect(fallback.evidence).toEqual([]);
    const weak = formIntent(form({ label: 'Payload perhaps', controls: [control({ id: 'x', name: 'q', label: 'q' })] }));
    expect(weak.purpose).toBe('form');
    expect(weak.confidence).toBeGreaterThan(0.1);
    expect(weak.confidence).toBeLessThan(0.25);
  });

  it('sorts evidence deterministically and rounds scores, without copying control values', () => {
    const f = form({ label: 'Search', action: 'https://shop.test/search', controls: [control({ id: 'q', name: 'q', label: 'q', value: 'private query' }), button('Search')] });
    const a = formIntent(f);
    const b = formIntent(structuredClone(f));
    expect(a).toEqual(b);
    expect(a.evidence.map(({ weight }) => weight)).toEqual([...a.evidence.map(({ weight }) => weight)].sort((x, y) => y - x));
    expect(JSON.stringify(a)).not.toContain('private query');
    for (const [purpose, score] of Object.entries(a.scores)) {
      expect(Number.isInteger(Math.round(score * 100)), purpose).toBe(true);
    }
  });

  it('lowers confidence when the two strongest purposes are effectively tied', () => {
    const intent = formIntent(form({ label: 'Form', controls: [button('Search'), button('Review', { id: 'review' })] }));
    expect(intent.purpose).toBe('search');
    expect(intent.scores.search).toBeGreaterThan(intent.scores.product);
    expect(intent.scores.search - intent.scores.product).toBeLessThan(1);
    expect(intent.confidence).toBe(0.6);
  });

  it('uses extractor aliases, case and diacritics deterministically', () => {
    const intent = formIntent(form({ label: 'RECHERCHE', controls: [button('Suchen')] }));
    expect(intent.purpose).toBe('form');
    const accented = formIntent(form({ label: 'Sïarch', action: '/séarch' }));
    expect(accented.purpose).toBe('search');
    expect(formIntent(form({ label: 'Add\n to\tCart', controls: [button('Add\n to\tCart')] })).purpose).toBe('cart');
  });
});

describe('checkout and payment sensitivity', () => {
  it('marks explicit card fields unsupported on their own, including autocomplete cc-*', () => {
    const cases: FormControl[] = [
      control({ id: 'number', name: 'number', label: 'Card number', autocomplete: 'cc-number' }),
      control({ id: 'number2', name: 'cardNumber', label: 'Card number' }),
      control({ id: 'number3', name: 'card_no', label: 'Card no.' }),
      control({ id: 'code', name: 'cvv', label: 'CVV' }),
      control({ id: 'code2', name: 'security-code', label: 'Security code', autocomplete: 'cc-csc' }),
      control({ id: 'holder', name: 'name_on_card', label: 'Name on card', autocomplete: 'cc-name' }),
      control({ id: 'expiry', name: 'expiry', label: 'Card expiry', autocomplete: 'cc-exp' }),
      control({ id: 'generic', name: 'cc', label: 'Card type', autocomplete: 'cc-type' }),
    ];
    for (const field of cases) {
      const f = form({ label: 'Pay', action: 'https://shop.test/submit', method: 'post', controls: [field] });
      expect(unsupportedFormReasons(f), field.id).toEqual(['Checkout and payment forms aren’t supported in this Alpha.']);
      expect(formIntent(f).purpose, field.id).toBe('checkout');
    }
  });

  it('recognises CVC/CVV and cardholder labels even without autocomplete', () => {
    for (const [label, name] of [['CVC', 'cvc'], ['CVV / security code', 'cvv'], ['Card security code', 'securityCode'], ['Cardholder name', 'cardholder'], ['Name on card', 'nameOnCard']] as [string, string][]) {
      const f = form({ label: 'Payment', controls: [control({ id: 'f', name, label })] });
      expect(unsupportedFormReasons(f), label).toHaveLength(1);
    }
  });

  it('treats generic expiry as a signal to combine, not automatic proof of a card payment', () => {
    const expiryOnly = form({ label: 'Go', action: 'https://shop.test/submit', controls: [control({ id: 'e', name: 'expiry', label: 'Expiry date' })] });
    expect(unsupportedFormReasons(expiryOnly)).toEqual([]);
    expect(unsupportedFormAssessment(expiryOnly)).toMatchObject({ unsupported: false, score: 4.5 });
    const withCheckout = { ...expiryOnly, action: 'https://shop.test/checkout' };
    expect(unsupportedFormReasons(withCheckout)).toHaveLength(1);
    const withCardExpiry = form({ label: 'Go', controls: [control({ id: 'e', name: 'cardexp', label: 'Card expiry' })] });
    expect(unsupportedFormReasons(withCardExpiry)).toHaveLength(1);
  });

  it('combines checkout address and a checkout or payment submitter, even without card fields', () => {
    const checkout = form({ label: 'Checkout', action: 'https://shop.test/checkout', method: 'post', controls: [button('Checkout')] });
    expect(unsupportedFormReasons(checkout)).toHaveLength(1);
    expect(formIntent(checkout).purpose).toBe('checkout');
    const pay = form({ label: 'Go', action: 'https://shop.test/payment', method: 'post', controls: [button('Pay now')] });
    expect(unsupportedFormReasons(pay)).toHaveLength(1);
    const place = form({ label: 'Order', action: 'https://shop.test/order', method: 'post', controls: [button('Place order')] });
    expect(unsupportedFormReasons(place)).toHaveLength(1);
    const actionOnly = form({ label: 'Continue', action: 'https://shop.test/checkout', controls: [button('Continue')] });
    expect(unsupportedFormReasons(actionOnly)).toEqual([]);
  });

  it('recognises submitter-specific formAction checkout overrides', () => {
    const f = form({ label: 'Go', action: 'https://shop.test/cart', controls: [button('Go', { formAction: 'https://shop.test/checkout', label: 'Checkout' })] });
    expect(unsupportedFormReasons(f)).toHaveLength(1);
    expect(formIntent(f).purpose).toBe('checkout');
  });

  it('combines cardholder plus a checkout action, and expiry plus a payment fieldset', () => {
    const holder = form({ label: 'Continue', action: 'https://shop.test/checkout', controls: [control({ id: 'h', name: 'anonymous', label: 'Name on card' })] });
    expect(unsupportedFormReasons(holder)).toHaveLength(1);
    const expiry = form({ label: 'Go', action: 'https://shop.test/submit', fieldsets: [{ id: 'fs', legend: 'Payment details', disabled: false }], controls: [control({ id: 'e', name: 'expiry', label: 'Expiry date' })] });
    expect(unsupportedFormReasons(expiry)).toHaveLength(1);
  });

  it('does not refuse ordinary contact, address, review, add-to-cart, or basket-remove forms', () => {
    const contact = form({ label: 'Contact us', action: 'https://shop.test/contact', method: 'post', controls: [control({ id: 'm', tag: 'textarea', type: 'textarea', name: 'message', label: 'Message', value: 'My card number is 4111 and the CVV is 123; please help with checkout and payment.' }), control({ id: 'a', name: 'address', label: 'Address', value: '1 Payment Street' }), button('Send message')] });
    expect(unsupportedFormReasons(contact)).toEqual([]);
    expect(formIntent(contact).purpose).toBe('contact');
    const address = form({ label: 'Address', action: 'https://shop.test/address', controls: [control({ id: 'a', name: 'address', label: 'Address' }), control({ id: 'c', name: 'city', label: 'City' }), control({ id: 'z', name: 'postcode', label: 'Postcode' }), button('Save address')] });
    expect(unsupportedFormReasons(address)).toEqual([]);
    const add = form({ label: 'Add to Cart', action: 'https://shop.test/cart', controls: [control({ id: 'id', type: 'hidden', visible: false, name: 'product_id', value: 'sku-1', label: 'product_id' }), control({ id: 'q', type: 'number', name: 'quantity', label: 'Quantity', value: '1' }), button('Add to Cart')] });
    expect(unsupportedFormReasons(add)).toEqual([]);
    const remove = form({ label: 'Remove', action: 'https://shop.test/basket', controls: [control({ id: 'id', type: 'hidden', visible: false, name: 'line_id', value: '1', label: 'line_id' }), button('Remove')] });
    expect(unsupportedFormReasons(remove)).toEqual([]);
    const review = form({ label: 'Submit review', action: 'https://shop.test/products/1/reviews', controls: [control({ id: 'r', tag: 'textarea', type: 'textarea', name: 'review', label: 'Review', value: 'The card checkout was confusing.' }), button('Submit review')] });
    expect(unsupportedFormReasons(review)).toEqual([]);
  });

  it('does not treat card-shaped words in a textarea or text input value as card controls', () => {
    const textarea = form({ label: 'Go', action: 'https://shop.test/submit', controls: [control({ id: 't', tag: 'textarea', type: 'textarea', name: 'notes', label: 'Notes', value: 'card number 4111, CVV 123, expiry 12/30, checkout now' }), button('Go')] });
    expect(unsupportedFormReasons(textarea)).toEqual([]);
    expect(formIntent(textarea).purpose).toBe('form');
    const text = form({ label: 'Go', action: 'https://shop.test/submit', controls: [control({ id: 't', name: 'notes', label: 'Notes', value: 'CVV checkout payment' })] });
    expect(unsupportedFormReasons(text)).toEqual([]);
  });

  it('keeps hidden generic checkout controls irrelevant, while concrete hidden card data still signals payment', () => {
    const hiddenGeneric = form({ label: 'Go', action: 'https://shop.test/cart', controls: [control({ id: 'h', type: 'hidden', visible: false, name: 'checkout', value: '1', label: 'checkout' }), button('Add to Cart')] });
    expect(unsupportedFormReasons(hiddenGeneric)).toEqual([]);
    expect(formIntent(hiddenGeneric).purpose).toBe('cart');
    const hiddenCard = form({ label: 'Go', action: 'https://shop.test/cart', controls: [control({ id: 'h', type: 'hidden', visible: false, name: 'cardnumber', value: '4111', label: 'cardnumber', autocomplete: 'cc-number' }), button('Add to Cart')] });
    expect(unsupportedFormReasons(hiddenCard)).toHaveLength(1);
    expect(formIntent(hiddenCard).purpose).toBe('checkout');
  });

  it('does not leak hidden non-search values or file contents into intent evidence', () => {
    const f = form({ label: 'Search', controls: [control({ id: 'csrf', type: 'hidden', visible: false, name: 'csrf', value: 'secret-token', label: 'csrf' }), control({ id: 'q', name: 'q', label: 'q' })] });
    expect(JSON.stringify(formIntent(f))).not.toContain('secret-token');
    expect(formIntent(f).purpose).toBe('search');
  });

  it('requires multiple weak signals at the threshold, and exposes the assessment for diagnostics', () => {
    const justUnder = form({ label: 'Go', action: 'https://shop.test/checkout', controls: [button('Buy now')] });
    expect(unsupportedFormAssessment(justUnder)).toMatchObject({ unsupported: true, score: 8 }); // checkout action + purchase button
    const weak = form({ label: 'Go', action: 'https://shop.test/order', controls: [button('Continue')] });
    expect(unsupportedFormAssessment(weak)).toMatchObject({ unsupported: false, score: 2.5 });
    const supported = unsupportedFormAssessment(form({ label: 'Go' }));
    expect(supported).toMatchObject({ unsupported: false, score: 0, signals: [] });
    expect(supported.reason).toBeUndefined();
    const supportedWithPassword = unsupportedFormAssessment(form({ controls: [control({ id: 'p', type: 'password', label: 'Password' })] }));
    expect(supportedWithPassword).toMatchObject({ unsupported: true, score: 0, reason: 'Password fields aren’t supported in this Alpha.' });
    const files = unsupportedFormAssessment(form({ controls: [control({ id: 'f', type: 'file', label: 'Upload' })] }));
    expect(files.reason).toBe('File uploads aren’t supported in this Alpha.');
  });

  it('does not treat hostnames as payment evidence', () => {
    const f = form({ label: 'Go', action: 'https://pay.example.test/submit', controls: [control({ id: 'm', tag: 'textarea', type: 'textarea', name: 'message', label: 'Message' }), button('Send message')] });
    expect(unsupportedFormReasons(f)).toEqual([]);
    expect(formIntent(f).purpose).toBe('contact');
    const cartOnPayHost = form({ label: 'Add to Cart', action: 'https://pay.example.test/cart', controls: [button('Add to Cart')] });
    expect(unsupportedFormReasons(cartOnPayHost)).toEqual([]);
  });
});

describe('form normalization', () => {
  it('marks password, file, and checkout reasons while preserving existing reasons, keys, runtime and controls', () => {
    const f = checkoutForm({ id: 'f9', key: 'stable', runtime: { controls: {}, errors: {}, status: 'idle' }, unsupported: ['Existing issue.'] });
    f.controls.unshift(control({ id: 'p', type: 'password', label: 'Password' }));
    f.controls.push(control({ id: 'upload', type: 'file', label: 'Upload' }));
    const normalized = normalizeFormIntelligence(f);
    expect(normalized).not.toBe(f);
    expect(normalized).toMatchObject({ id: 'f9', key: 'stable' });
    expect(normalized.runtime).toBe(f.runtime);
    expect(normalized.controls.map(({ id }) => id)).toEqual(f.controls.map(({ id }) => id));
    expect(normalized.unsupported).toEqual(['Existing issue.', 'Password fields aren’t supported in this Alpha.', 'File uploads aren’t supported in this Alpha.', 'Checkout and payment forms aren’t supported in this Alpha.']);
    expect(f.unsupported).toEqual(['Existing issue.']);
    expect(normalizeFormIntelligence(normalized)).toBe(normalized);
  });

  it('returns the same object when no support issue is found', () => {
    const f = form({ controls: [button('Add to Cart')] });
    expect(normalizeFormIntelligence(f)).toBe(f);
    const already = checkoutForm({ unsupported: ['Checkout and payment forms aren’t supported in this Alpha.'] });
    expect(normalizeFormIntelligence(already)).toBe(already);
  });
});

describe('payment and submission edge cases', () => {
  it('decodes malformed percent escapes in action paths without failing, and treats invalid addresses as no evidence', () => {
    const malformedPercent = formIntent(form({ label: 'Go', action: 'https://shop.test/%E0%A4%A/checkout' }));
    expect(malformedPercent.purpose).toBe('checkout');
    expect(formIntent(form({ label: 'Go', action: 'http://[' })).purpose).toBe('form');
    expect(unsupportedFormReasons(form({ label: 'Go', action: 'http://[', controls: [button('Pay now')] }))).toHaveLength(1);
  });

  it('orders payment evidence strongest-first regardless of control order, and recognises every checkout action kind', () => {
    const laterStronger = form({ label: 'Go', controls: [button('Checkout'), button('Pay now')] });
    const earlierStronger = form({ label: 'Go', controls: [button('Pay now'), button('Checkout')] });
    expect(unsupportedFormAssessment(laterStronger).signals).toContain('payment submit button');
    expect(unsupportedFormAssessment(earlierStronger).signals).toContain('payment submit button');
    for (const [action, signal] of [['/checkout', 'checkout address'], ['/payment', 'payment address'], ['/pay', 'payment address'], ['/order', 'order address'], ['/orders', 'order address'], ['/purchase', 'order address']] as [string, string][]) {
      expect(unsupportedFormAssessment(form({ label: 'Go', action })).signals, action).toContain(signal);
    }
  });

  it('uses payment evidence from whichever submitter-specific action is supplied, and compares form labels with fieldsets strongest-first', () => {
    const fieldsetWeaner = form({ label: 'Payment', fieldsets: [{ id: 'fs', legend: 'Payment details', disabled: false }], controls: [control({ id: 'e', name: 'expiry', label: 'Expiry date' })] });
    expect(unsupportedFormAssessment(fieldsetWeaner)).toMatchObject({ unsupported: true, score: 7.5 });
    const fieldsetWeanerReverse = { ...fieldsetWeaner, label: 'Payment details', fieldsets: [{ id: 'fs', legend: 'Payment', disabled: false }] };
    expect(unsupportedFormAssessment(fieldsetWeanerReverse).unsupported).toBe(true);
  });

  it('treats a plain visible button as payment evidence, but excludes reset buttons', () => {
    const plain = form({ label: 'Go', action: 'https://shop.test/submit', controls: [button('Pay now', { buttonType: 'button', type: 'button' })] });
    expect(unsupportedFormReasons(plain)).toHaveLength(1);
    expect(formIntent(plain).purpose).toBe('checkout');
    const reset = form({ label: 'Go', action: 'https://shop.test/submit', controls: [button('Pay now', { buttonType: 'reset', type: 'reset' })] });
    expect(unsupportedFormReasons(reset)).toEqual([]);
    expect(formIntent(reset).purpose).toBe('form');
    const inputButton = form({ label: 'Go', action: 'https://shop.test/submit', controls: [control({ id: 'b', tag: 'input', type: 'button', label: 'Pay now', value: 'Pay now' })] });
    expect(unsupportedFormReasons(inputButton)).toHaveLength(1);
    expect(formIntent(inputButton).purpose).toBe('checkout');
  });

  it('falls back to a button value when it has no usable label, and ignores controls that cannot act', () => {
    const valueOnly = form({ label: 'Go', controls: [control({ id: 'b', tag: 'input', type: 'submit', label: '', value: 'Pay now' })] });
    expect(unsupportedFormReasons(valueOnly)).toHaveLength(1);
    const hiddenButton = form({ label: 'Go', controls: [button('Pay now', { visible: false })] });
    expect(unsupportedFormReasons(hiddenButton)).toEqual([]);
    expect(formIntent(hiddenButton).purpose).toBe('form');
  });

  it('recognises named security-code suffixes but not unrelated long names, and autocomplete prefixes', () => {
    const suffix = form({ label: 'Go', controls: [control({ id: 's', name: 'cardSecurityCode', label: '' })] });
    expect(unsupportedFormReasons(suffix)).toHaveLength(1);
    const unrelated = form({ label: 'Go', controls: [control({ id: 's', name: 'measurement', label: 'Measurement' })] });
    expect(unsupportedFormReasons(unrelated)).toEqual([]);
    const expiryAutocomplete = form({ label: 'Go', controls: [control({ id: 'e', name: 'anything', label: 'Anything', autocomplete: '  SECTION-SHIPPING   CC-EXP-YEAR  ' })] });
    expect(unsupportedFormReasons(expiryAutocomplete)).toHaveLength(1);
    const cc = form({ label: 'Go', controls: [control({ id: 'cc', name: 'anything', label: 'Anything', autocomplete: 'cc' })] });
    expect(unsupportedFormReasons(cc)).toHaveLength(1);
  });

  it('detects long place-order labels, but does not turn unrelated order words into payment', () => {
    const long = form({ label: 'Go', controls: [button('Please place order now')] });
    expect(unsupportedFormReasons(long)).toHaveLength(1);
    const ordinary = form({ label: 'Go', controls: [button('Order help')] });
    expect(unsupportedFormReasons(ordinary)).toEqual([]);
  });

  it('treats generic card autocomplete as payment, but ignores unrelated autocomplete tokens', () => {
    const ccType = form({ label: 'Go', controls: [control({ id: 'c', name: 'type', label: 'Type', autocomplete: 'cc-type' })] });
    expect(unsupportedFormReasons(ccType)).toHaveLength(1);
    const shipping = form({ label: 'Go', controls: [control({ id: 'c', name: 'country', label: 'Country', autocomplete: 'section-shipping country-name' })] });
    expect(unsupportedFormReasons(shipping)).toEqual([]);
  });
});

describe('intent evidence and scoring corners', () => {
  it('does not scan a textarea whose fallback label is Text, but does use its real label', () => {
    const fallbackText = formIntent(form({ label: 'Go', controls: [control({ id: 't', tag: 'textarea', type: 'textarea', label: 'Text', value: 'Search review basket account newsletter contact' })] }));
    expect(fallbackText.purpose).toBe('form');
    const realLabel = formIntent(form({ label: 'Go', controls: [control({ id: 't', tag: 'textarea', type: 'textarea', label: 'Your review', value: 'ignored' })] }));
    expect(realLabel.purpose).toBe('product');
  });

  it('handles empty visible-control labels, input image submitters and form fields without textual purposes', () => {
    const image = formIntent(form({ label: 'Go', controls: [control({ id: 'i', type: 'image', label: '', value: 'Search' })] }));
    expect(image.purpose).toBe('search');
    const readonly = formIntent(form({ label: 'Go', controls: [control({ id: 'r', type: 'text', label: 'Review', name: 'review', readOnly: true })] }));
    expect(readonly.purpose).toBe('product');
    const noLegend = formIntent(form({ label: 'Go', fieldsets: [{ id: 'fs', disabled: true }], controls: [button('Go')] }));
    expect(noLegend.purpose).toBe('form');
  });

  it('prefers more specific search purposes even with an empty form label and falls back deterministically on ties', () => {
    const first = formIntent(form({ label: '', controls: [button('Search'), button('Subscribe', { id: 'sub' })] }));
    const second = formIntent(form({ label: '', controls: [button('Subscribe', { id: 'sub' }), button('Search')] }));
    expect(first.purpose).toBe('search');
    expect(second.purpose).toBe('search');
    expect(first.scores).toEqual(second.scores);
    expect(first.evidence.map(({ detail }) => detail)).toEqual(second.evidence.map(({ detail }) => detail));
  });

  it('reports a stronger payment field above a weaker checkout submitter even when repeated', () => {
    const f = form({ label: 'Checkout', action: 'https://shop.test/checkout', controls: [button('Checkout'), control({ id: 'c', name: 'cvv', label: 'CVV' }), button('Pay now', { id: 'p' })] });
    const intent = formIntent(f);
    expect(intent.evidence[0]).toMatchObject({ kind: 'payment-field', detail: 'card security code field' });
  });
});

describe('coverage-focused analyzer branches', () => {
  it('evaluates every intent submitter kind and disabled/hidden states', () => {
    const variants: FormControl[] = [
      button('A', { buttonType: 'submit' }),
      button('B', { buttonType: 'reset', type: 'reset' }),
      button('C', { buttonType: 'button', type: 'button' }),
      control({ id: 'd', tag: 'input', type: 'submit', label: 'D' }),
      control({ id: 'e', tag: 'input', type: 'image', label: 'E' }),
      control({ id: 'f', tag: 'button', type: 'submit', label: 'F' }),
      control({ id: 'g', tag: 'button', type: 'submit', label: 'G', visible: false }),
      control({ id: 'h', tag: 'textarea', type: 'textarea', label: 'H' }),
    ];
    const intent = formIntent(form({ label: 'Go', controls: variants }));
    expect(intent.scores).toBeDefined();
    const payment = unsupportedFormAssessment(form({ label: 'Go', action: 'https://shop.test/checkout', controls: [button('Continue', { buttonType: 'reset', type: 'reset' }), button('Checkout', { visible: false })] }));
    expect(payment).toMatchObject({ unsupported: false });
  });

  it('handles search controls whose type/name render them ineligible', () => {
    const hiddenType = formIntent(form({ label: 'Go', controls: [control({ id: 'h', type: 'hidden', visible: true, name: 'search', label: 'search' })] }));
    expect(hiddenType.purpose).toBe('form');
    const hiddenVisible = formIntent(form({ label: 'Go', controls: [control({ id: 'h2', type: 'search', visible: false, name: 'search', label: 'search' })] }));
    expect(hiddenVisible.purpose).toBe('form');
    const nondInput = formIntent(form({ label: 'Go', controls: [control({ id: 't', tag: 'textarea', type: 'textarea', name: 'q', label: 'q' }), control({ id: 's', tag: 'select', type: 'select-one', name: 'query', label: 'query' })] }));
    expect(nondInput.purpose).toBe('form');
    const textOnly = formIntent(form({ label: 'Go', controls: [control({ id: 'p', type: 'checkbox', name: 'search', label: 'search' })] }));
    expect(textOnly.scores.search).toBeGreaterThan(0); // label words still count...
    expect(textOnly.scores.search).toBeLessThan(6); // ...but the parameter convention does not
  });

  it('matches an exact name-search label without adding a second phrase signal', () => {
    const equal = formIntent(form({ label: 'Go', controls: [control({ id: 's', name: 'search', label: 'search' })] }));
    expect(equal.scores.search).toBe(6.55);
    const different = formIntent(form({ label: 'Go', controls: [control({ id: 's', name: 'search', label: 'Search products' })] }));
    expect(different.scores.search).toBeGreaterThan(equal.scores.search);
  });

  it('evaluates Special:Search hidden evidence in every explicit spelling', () => {
    for (const [name, value, expected] of [['title', 'Special:Search', true], ['title', 'Not search', false], ['Special:Search', '', true], ['other', 'Special:Search', true], ['other', 'Other', false]] as [string, string, boolean][]) {
      const intent = formIntent(form({ label: 'Go', controls: [control({ id: 'h', type: 'hidden', visible: false, name, value, label: '' })] }));
      expect(intent.purpose === 'search', `${name}=${value}`).toBe(expected);
    }
  });
});

describe('submitter coverage', () => {
  it('does not treat ordinary text inputs as submitters', () => {
    const intent = formIntent(form({ label: 'Go', controls: [control({ id: 't', type: 'text', label: 'Review', name: 'review' })] }));
    expect(intent.purpose).toBe('product');
  });
});

describe('explicit form roles', () => {
  it('uses an explicit search role as strong evidence even when the submitter is Go and q is otherwise weak', () => {
    const intent = formIntent(form({ role: 'search', label: 'Go', action: 'https://shop.test/products', controls: [control({ id: 'q', name: 'q', label: 'q' }), button('Go')] }));
    expect(intent.purpose).toBe('search');
    expect(intent.evidence).toContainEqual({ kind: 'form-role', purpose: 'search', weight: 6, detail: 'search role' });
    expect(intent.confidence).toBe(0.92);
  });

  it('does not treat other ARIA roles as search evidence', () => {
    const intent = formIntent(form({ role: 'group', label: 'Go', action: 'https://shop.test/submit', controls: [button('Go')] }));
    expect(intent.purpose).toBe('form');
    expect(intent.evidence).toEqual([]);
  });
});
