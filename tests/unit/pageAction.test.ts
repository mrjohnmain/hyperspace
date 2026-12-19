import { describe, expect, it } from 'vitest';
import { analysePageAction } from '../../src/layout/pageAction';
import type { Block, BoxStyle, FormBlock, ParagraphBlock } from '../../src/site/model';
import { run, style } from './helpers';

const box = (over: Partial<BoxStyle> = {}): BoxStyle => ({ id: 7, surface: { color: '#0062c7' }, filled: true, edges: {}, radiusPx: 4, wide: false, metrics: { heightPx: 36, paddingPx: { top: 8, right: 18, bottom: 8, left: 18 } }, ...over });
const cta = (over: Partial<ParagraphBlock> = {}): ParagraphBlock => ({ kind: 'paragraph', align: 'center', box: box(), runs: [run('View Your Cart', { href: 'https://shop.example/shopping_cart', style: style({ fontSizePx: 15, lineHeight: 36 / 15, color: '#ffffff' }) })], ...over });
const heading = (text: string, level: 1 | 2 | 3 = 1): Block => ({ kind: 'heading', level, align: 'left', runs: [run(text)] });
const prose = (text: string): Block => ({ kind: 'paragraph', align: 'left', runs: [run(text)] });
const post = (label = 'Add to Cart'): FormBlock => ({ kind: 'form', id: 'f', label, action: 'https://shop.example/added', method: 'post', enctype: 'application/x-www-form-urlencoded', noValidate: false, fieldsets: [], controls: [] });
const analyse = (over: Partial<Parameters<typeof analysePageAction>[0]> = {}) => analysePageAction({ pageUrl: 'https://shop.example/added', blocks: [heading('Item added to your cart'), prose('Fixed-width board'), cta()], ...over });

describe('generic follow-up action acceptance', () => {
  it('accepts a visible add outcome with a unique prominent basket-view link and no POST task', () => {
    const decision = analyse();
    expect(decision).toMatchObject({ status: 'accepted', href: 'https://shop.example/shopping_cart', label: 'View Your Cart', ctaIndex: 2, outcomeIndex: 0, outcomeText: 'Item added to your cart' });
    if (decision.status !== 'accepted') throw new Error('expected acceptance');
    expect(decision.blocks.map((block) => block.kind)).toEqual(['heading', 'paragraph', 'paragraph']);
    expect(decision.reason).toContain('Item added to your cart');
    expect(decision.reason).toContain('View Your Cart');
    expect(decision.reason).toContain('https://shop.example/shopping_cart');
    expect(decision.reason).toMatch(/not an Add, checkout, payment, account, order, or form submission/);
  });

  it.each([
    'Item added to your cart',
    'Items added to your basket',
    'Product has been added',
    'Successfully added',
    'Order confirmed',
    'Order placed',
    'Purchase successful',
    'Payment received',
    'Message sent',
    'Thank you, your order',
    'Added to the bag',
    'Submission received',
  ])('treats “%s” as outcome evidence', (text) => {
    expect(analyse({ blocks: [heading(text), cta()] }).status).toBe('accepted');
  });

  it.each([
    'View My Cart',
    'View Cart',
    'Cart',
    'Basket (2)',
    'Your Bag',
    'Shopping Cart, 1 items.',
  ])('keeps distinct visible basket-view labels “%s”', (label) => {
    const href = label === 'Basket (2)' ? 'https://shop.example/basket' : label === 'Your Bag' ? 'https://shop.example/bag' : 'https://shop.example/shopping_cart';
    const decision = analyse({ blocks: [heading('Item added to your cart'), cta({ runs: [run(label, { href, style: style({ fontSizePx: 15, lineHeight: 36 / 15, color: '#ffffff' }) })] })] });
    expect(decision).toMatchObject({ status: 'accepted', label });
  });

  it.each([
    'https://shop.example/cart',
    'https://shop.example/cart/',
    'https://shop.example/my/cart',
    'https://shop.example/my-basket',
    'https://shop.example/shopping_cart?source=added',
    'https://shop.example/en-gb/basket#items',
  ])('recognises basket-view destination %s', (href) => {
    expect(analyse({ blocks: [heading('Item added to your cart'), cta({ runs: [run('View Your Cart', { href, style: style({ fontSizePx: 15, lineHeight: 36 / 15, color: '#ffffff' }) })] })] }).status).toBe('accepted');
  });

  it('lets intervening product details belong to the outcome region but stops at a later section heading', () => {
    const longRegion = [heading('Order received'), prose('Product one'), prose('ID 42'), prose('$4.00'), prose('Qty 1'), prose('—'), cta()];
    expect(analyse({ blocks: longRegion }).status).toBe('accepted');
    expect(analyse({ blocks: [heading('Order received'), ...Array.from({ length: 7 }, (_, i) => prose(`Detail ${i}`)), cta()] }).status).toBe('accepted');
    expect(analyse({ blocks: [heading('Order received'), ...Array.from({ length: 8 }, (_, i) => prose(`Detail ${i}`)), cta()] }).status).toBe('rejected');
    expect(analyse({ blocks: [heading('Item added to your cart'), heading('Customers also bought', 2), prose('Other'), cta()] }).status).toBe('rejected');
  });

  it('proposes only the first content slice from outcome through CTA for a later presentation layer', () => {
    const decision = analyse({ blocks: [prose('Skip'), heading('Item added to your cart'), prose('Title'), cta(), prose('After')] });
    expect(decision).toMatchObject({ status: 'accepted', blocks: [expect.objectContaining({ kind: 'heading' }), expect.objectContaining({ kind: 'paragraph' }), expect.objectContaining({ kind: 'paragraph' })] });
  });
});

describe('generic follow-up action rejections', () => {
  it('rejects a single supported POST task even when the outcome CTA is otherwise eligible', () => {
    const decision = analyse({ taskPost: post() });
    expect(decision).toMatchObject({ status: 'rejected', ctaIndex: 2, href: 'https://shop.example/shopping_cart' });
    if (decision.status !== 'rejected') throw new Error('expected rejection');
    expect(decision.reason).toContain('Add to Cart');
    expect(decision.reason).toMatch(/takes precedence/);
    expect(decision.reason).toMatch(/ordinary poster control/);
  });

  it('uses the form action as the task name when no label is available', () => {
    const decision = analyse({ taskPost: post('') });
    if (decision.status !== 'rejected') throw new Error('expected rejection');
    expect(decision.reason).toContain('https://shop.example/added');
  });

  it('rejects when no outcome precedes the prominent cart-view link', () => {
    const decision = analyse({ blocks: [heading('Our products'), cta()] });
    expect(decision.status).toBe('rejected');
    if (decision.status !== 'rejected') return;
    expect(decision.reason).toMatch(/no visible success or outcome block/);
    expect(decision.reason).toMatch(/styling alone/);
  });

  it('rejects when several prominent cart-view links compete, even to the same destination', () => {
    const second = cta({ runs: [run('Cart', { href: 'https://shop.example/shopping_cart', style: style({ fontSizePx: 15, lineHeight: 36 / 15, color: '#ffffff' }) })] });
    const decision = analyse({ blocks: [heading('Item added to your cart'), cta(), second] });
    expect(decision.status).toBe('rejected');
    if (decision.status !== 'rejected') return;
    expect(decision.reason).toContain('2 prominent cart-view links');
    expect(decision.reason).toContain('block 1');
    expect(decision.reason).toContain('block 2');
  });

  it('distinguishes many cart-view links without one prominent action from a unique CTA', () => {
    const plain = (href = 'https://shop.example/shopping_cart', label = 'Cart'): ParagraphBlock => ({ kind: 'paragraph', align: 'left', runs: [run(label, { href })] });
    expect(analyse({ blocks: [heading('Item added to your cart'), plain()] })).toMatchObject({ status: 'rejected', label: 'Cart' });
    const none = analyse({ blocks: [heading('Item added to your cart'), prose('No links')] });
    expect(none.status).toBe('none');
    const duplicatePlain = analyse({ blocks: [heading('Item added to your cart'), plain('https://shop.example/cart', 'Cart'), plain('https://shop.example/cart', 'Cart')] });
    expect(duplicatePlain.status).toBe('rejected');
  });

  it('rejects prominent links to bags that are actually mutations, checkout, payment, orders, account, or files', () => {
    for (const href of [
      'https://shop.example/cart/add?product=5200',
      'https://shop.example/cart/remove?item=5200',
      'https://shop.example/cart/update',
      'https://shop.example/cart?action=add',
      'https://shop.example/cart?remove=5200',
      'https://shop.example/checkout/cart',
      'https://shop.example/cart/checkout',
      'https://shop.example/orders/cart',
      'https://shop.example/account/cart',
      'https://shop.example/cart.pdf',
      'javascript:void(0)',
      'not a url',
    ]) {
      const block = cta({ runs: [run('View Your Cart', { href, style: style({ fontSizePx: 15, lineHeight: 36 / 15, color: '#ffffff' }) })] });
      expect(analyse({ blocks: [heading('Item added to your cart'), block] }).status, href).toBe('none');
    }
  });

  it('rejects action-labelled links even when the destination is a basket view', () => {
    for (const label of ['Add to Cart', 'Put in basket', 'Buy now', 'Checkout', 'Proceed to Checkout', 'View orders', 'Sign in']) {
      const block = cta({ runs: [run(label, { href: 'https://shop.example/shopping_cart', style: style({ fontSizePx: 15, lineHeight: 36 / 15, color: '#ffffff' }) })] });
      expect(analyse({ blocks: [heading('Item added to your cart'), block] }).status, label).toBe('none');
    }
  });

  it('rejects the redundant action when the current page is already the same basket view', () => {
    const decision = analyse({ pageUrl: 'https://shop.example/shopping_cart?items=1#top', blocks: [heading('Order received'), cta()] });
    expect(decision).toMatchObject({ status: 'rejected', href: 'https://shop.example/shopping_cart' });
    if (decision.status !== 'rejected') return;
    expect(decision.reason).toMatch(/already being shown/);
    expect(decision.reason).toMatch(/current-location/);
  });

  it('still treats the same basket path on another origin as a real destination', () => {
    const decision = analyse({ pageUrl: 'https://other.example/shopping_cart', blocks: [heading('Order received'), cta()] });
    expect(decision.status).toBe('accepted');
  });

  it('does not invent an action from outcome words plus an ordinary unstyled cart link', () => {
    const plain: ParagraphBlock = { kind: 'paragraph', align: 'left', runs: [run('View Your Cart', { href: 'https://shop.example/shopping_cart' })] };
    const decision = analyse({ blocks: [heading('Item added to your cart'), plain] });
    expect(decision).toMatchObject({ status: 'rejected', ctaIndex: 1, label: 'View Your Cart' });
    if (decision.status !== 'rejected') return;
    expect(decision.reason).toMatch(/not a prominent filled, padded action box/);
  });

  it('does not treat cart-view prose without an outcome as a page action', () => {
    expect(analyse({ blocks: [prose('Cart'), { ...cta(), align: 'left' }] }).status).toBe('none');
    expect(analyse({ blocks: [prose('Cart'), { kind: 'list', ordered: false, markers: true, start: 1, items: [{ runs: [run('x')], children: [] }] }] }).status).toBe('none');
  });

  it('lets a personalized visitor keep personal links ordinary while still rejecting mutation destinations', () => {
    const decision = analyse({ personalized: true, blocks: [heading('Order received'), cta()] });
    expect(decision.status).toBe('accepted');
    const mutation = analyse({ personalized: true, blocks: [heading('Order received'), cta({ runs: [run('View Your Cart', { href: 'https://shop.example/cart/add?product=1', style: style({ fontSizePx: 15, lineHeight: 36 / 15, color: '#ffffff' }) })] })] });
    expect(mutation.status).toBe('none');
  });

  it('walks nested list and table text when looking for an outcome', () => {
    const list: Block = { kind: 'list', ordered: false, markers: true, start: 1, items: [{ runs: [run('Order received')], children: [{ kind: 'list', ordered: false, markers: true, start: 1, items: [{ runs: [run('nested')], children: [] }] }] }] };
    const table: Block = { kind: 'table', rows: [{ header: false, cells: [[run('Order received')]] }] };
    expect(analyse({ blocks: [list, cta()] }).status).toBe('accepted');
    expect(analyse({ blocks: [table, cta()] }).status).toBe('accepted');
    const definitions: Block = { kind: 'definitions', entries: [{ term: [run('Outcome')], details: [[run('Order received')]] }] };
    expect(analyse({ blocks: [definitions, cta()] }).status).toBe('accepted');
    expect(analyse({ blocks: [{ kind: 'code', text: 'Order received', style: style() }, cta()] }).status).toBe('accepted');
    expect(analyse({ blocks: [{ kind: 'links', items: [{ href: 'https://shop.example/cart', label: 'Cart' }] }, cta()] }).status).toBe('rejected');
  });

  it('ignores rules, images, and forms while looking back for an outcome', () => {
    const image: Block = { kind: 'image', src: '/p.png', alt: '', widthPx: 10, heightPx: 10 };
    const form = post();
    expect(analyse({ blocks: [heading('Item added to your cart'), { kind: 'rule', color: '#fff' }, image, form, prose('Qty 1'), cta()] }).status).toBe('accepted');
  });

  it('requires a real web destination and handles malformed percent escapes without throwing', () => {
    const malformed = cta({ runs: [run('View Your Cart', { href: 'https://shop.example/cart/%E0%A4%A', style: style({ fontSizePx: 15, lineHeight: 36 / 15, color: '#ffffff' }) })] });
    expect(() => analyse({ blocks: [heading('Order received'), malformed] })).not.toThrow();
    const ftp = cta({ runs: [run('View Your Cart', { href: 'ftp://shop.example/cart', style: style({ fontSizePx: 15, lineHeight: 36 / 15, color: '#ffffff' }) })] });
    expect(analyse({ blocks: [heading('Order received'), ftp] }).status).toBe('none');
  });
});

describe('current basket-view comparison', () => {
  it('only suppresses the same normalized basket-view path, not a different basket destination on that site', () => {
    const decision = analyse({ pageUrl: 'https://shop.example/cart', blocks: [heading('Order received'), cta({ runs: [run('View Your Cart', { href: 'https://shop.example/basket', style: style({ fontSizePx: 15, lineHeight: 36 / 15, color: '#ffffff' }) })] })] });
    expect(decision.status).toBe('accepted');
    const otherPage = analyse({ pageUrl: 'https://shop.example/checkout', blocks: [heading('Order received'), cta()] });
    expect(otherPage.status).toBe('accepted');
  });
});
