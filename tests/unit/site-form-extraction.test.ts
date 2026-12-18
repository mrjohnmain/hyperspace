import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { extractSite } from '../../src/site/extract';
import type { FormBlock } from '../../src/site/model';
import type { PageMeta } from '../../src/site/sanitize';

const META: PageMeta = { title: 'Site', icons: [] };
const URL_ = 'https://shop.test/products/1';

const extractForms = (html: string, url = URL_): FormBlock[] => {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, { url });
  return extractSite(dom.window.document, url, META, []).blocks.filter((block): block is FormBlock => block.kind === 'form');
};

describe('payment-aware form extraction', () => {
  it('marks a real checkout form unsupported and keeps its stable extractor identity and controls', () => {
    const [checkout] = extractForms(`<form action="/checkout" method="post" aria-label="Checkout">
      <label for="card">Card number</label><input id="card" name="cardNumber" autocomplete="cc-number" inputmode="numeric">
      <label for="expiry">Expiry date</label><input id="expiry" name="expiry" autocomplete="cc-exp">
      <label for="cvv">CVV</label><input id="cvv" name="cvv" autocomplete="cc-csc">
      <label for="name">Name on card</label><input id="name" name="nameOnCard" autocomplete="cc-name">
      <button>Pay now</button></form>`);
    expect(checkout.key).toBe('f1');
    expect(checkout.controls.map(({ key }) => key)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5']);
    expect(checkout.controls.map(({ id }) => id)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5']);
    expect(checkout.unsupported).toEqual(['Checkout and payment forms aren’t supported in this Alpha.']);
    expect(checkout.controls.map(({ name }) => name)).toEqual(['cardNumber', 'expiry', 'cvv', 'nameOnCard', undefined]);
    expect(checkout.label).toBe('Checkout');
  });

  it.each([
    ['place order', '<button>Place order</button>'],
    ['pay now', '<button>Pay now</button>'],
    ['checkout button', '<button>Checkout</button>'],
  ])('marks a checkout form with only a %s submission control, without payment fields', (_name, submitter) => {
    const [checkout] = extractForms(`<form action="/checkout" method="post">${submitter}</form>`);
    expect(checkout.unsupported).toEqual(['Checkout and payment forms aren’t supported in this Alpha.']);
  });

  it('keeps add-to-cart and basket-remove forms supported and submitted semantics available', () => {
    const [add, remove] = extractForms(`<form action="/cart" method="post"><input type="hidden" name="product_id" value="sku-1"><input type="number" name="quantity" aria-label="Quantity" value="2"><button>Add to Cart</button></form><form action="/basket" method="post"><input type="hidden" name="line_id" value="line-1"><button>Remove</button></form>`);
    expect(add).toMatchObject({ action: 'https://shop.test/cart', method: 'post', label: 'Add to Cart' });
    expect(add.unsupported).toBeUndefined();
    expect(add.controls.map(({ name, value, visible }) => [name, value, visible])).toEqual([['product_id', 'sku-1', false], ['quantity', '2', true], [undefined, '', true]]);
    expect(remove.unsupported).toBeUndefined();
    expect(remove.label).toBe('Remove');
  });

  it('keeps address and payment-worded contact forms supported', () => {
    const [contact, address] = extractForms(`<form action="/contact" method="post"><label for="message">Your message</label><textarea id="message" name="message">Payment failed for my order; the card number was declined and CVV was wrong.</textarea><button>Send message</button></form><form action="/address" method="post"><label for="address">Address</label><input id="address" name="address" autocomplete="street-address"><label for="city">City</label><input id="city" name="city" autocomplete="address-level2"><button>Save address</button></form>`);
    expect(contact.unsupported).toBeUndefined();
    expect(address.unsupported).toBeUndefined();
  });

  it('keeps password/file reasons beside payment reasons, and unusable action reasons first', () => {
    const [checkout] = extractForms(`<form action="javascript:alert(1)" method="post"><input type="password" name="password" aria-label="Password"><input type="file" name="upload" aria-label="Upload"><input name="cardnumber" aria-label="Card number" autocomplete="cc-number"><button>Pay now</button></form>`);
    expect(checkout.unsupported).toEqual(['This form’s address can’t be used.', 'Password fields aren’t supported in this Alpha.', 'File uploads aren’t supported in this Alpha.', 'Checkout and payment forms aren’t supported in this Alpha.']);
    expect(checkout.action).toBe('javascript:alert(1)');
  });

  it('does not treat a hidden generic checkout field as payment, but does retain hidden card signals', () => {
    const [ordinary, card] = extractForms(`<form action="/cart"><input type="hidden" name="checkout" value="1"><button>Add to cart</button></form><form action="/cart"><input type="hidden" name="cardnumber" value="4111" autocomplete="cc-number"><button>Add to cart</button></form>`);
    expect(ordinary.unsupported).toBeUndefined();
    expect(card.unsupported).toEqual(['Checkout and payment forms aren’t supported in this Alpha.']);
  });

  it('uses fieldset legends as payment context when an expiry field is otherwise generic', () => {
    const [checkout] = extractForms(`<form action="/submit"><fieldset><legend>Payment details</legend><label for="month">Expiry month</label><input id="month" name="expMonth" autocomplete="cc-exp-month"></fieldset><button>Continue</button></form>`);
    expect(checkout.unsupported).toEqual(['Checkout and payment forms aren’t supported in this Alpha.']);
  });

  it('does not mistake a product review form with search-like text for a search', () => {
    const [review] = extractForms(`<form action="/products/1/reviews" method="post"><label for="review">Your review</label><textarea id="review" name="review">Search results on this product page were confusing.</textarea><label for="rating">Rating</label><select id="rating" name="rating"><option>1</option><option>5</option></select><button>Submit review</button></form>`);
    expect(review.unsupported).toBeUndefined();
    expect(review.label).toBe('Submit review');
  });
});

describe('form role semantics', () => {
  it('preserves a search role even when a submitter label becomes the podium label', () => {
    const [search] = extractForms('<form role="search" action="/filter" method="get"><input name="q" aria-label="Keywords"><button>Go</button></form>');
    expect(search).toMatchObject({ role: 'search', label: 'Search' });
  });

  it('preserves non-search roles verbatim for downstream analysis, and omits an empty role', () => {
    const [group, none] = extractForms('<form role="group" aria-label="Preferences"><button>Save</button></form><form aria-label="Plain"><button>Save</button></form>');
    expect(group.role).toBe('group');
    expect(none.role).toBeUndefined();
  });
});
