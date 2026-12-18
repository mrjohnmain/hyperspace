import { describe, expect, it } from 'vitest';
import { analyseLink, analysePage } from '../../src/site/intelligence';
import type { Block, FormBlock, FormControl, ImageBlock, InlineRun, LinkTarget, ParagraphBlock, SiteModel, TableBlock, TextStyle } from '../../src/site/model';

const style: TextStyle = { color: '#000000', fontFamily: 'serif', fontSizePx: 16, fontWeight: 400, italic: false };
const run = (text: string): InlineRun => ({ text, style });
const para = (...texts: string[]): ParagraphBlock => ({ kind: 'paragraph', align: 'left', runs: texts.map(run) });
const heading = (level: 1 | 2 | 3 | 4 | 5 | 6, ...texts: string[]): Block => ({ kind: 'heading', level, align: 'left', runs: texts.map(run) });
const control = (over: Partial<FormControl> & { id: string }): FormControl => ({ tag: 'input', type: 'text', label: '', value: '', disabled: false, readOnly: false, required: false, visible: true, ...over } as FormControl);
const button = (id: string, label: string, over: Partial<FormControl> = {}): FormControl => control({ id, tag: 'button', type: 'submit', buttonType: 'submit', label, value: '', ...over });
const form = (over: Partial<FormBlock> & { id: string }): FormBlock => ({ kind: 'form', label: 'Form', action: 'https://shop.test/submit', method: 'get', enctype: 'application/x-www-form-urlencoded', noValidate: false, fieldsets: [], controls: [], ...over });
const link = (href: string, label: string, over: Partial<LinkTarget> = {}): LinkTarget => ({ href, label, role: 'standalone', ...over });
const page = (blocks: Block[], links: LinkTarget[] = [], personalized?: boolean) => ({ blocks, links, ...(personalized === undefined ? {} : { personalized }) });

describe('link insight', () => {
  it.each([
    ['https://shop.test/products', 'Products', 'content', 'valid', 'normal'],
    ['https://shop.test/basket', 'Basket', 'content', 'valid', 'normal'],
    ['https://shop.test/search', 'Search', 'search', 'valid', 'normal'],
    ['https://shop.test/login', 'Sign in', 'account', 'low-value', 'low'],
    ['https://shop.test/account', 'My account', 'account', 'low-value', 'low'],
    ['https://shop.test/settings', 'Settings', 'account', 'low-value', 'low'],
    ['https://shop.test/orders', 'Your orders', 'account', 'low-value', 'low'],
    ['https://shop.test/checkout', 'Checkout', 'checkout', 'low-value', 'low'],
    ['https://shop.test/payment', 'Payment', 'checkout', 'low-value', 'low'],
    ['https://shop.test/products?add=1', 'Add to cart', 'action', 'low-value', 'low'],
    ['https://shop.test/guide.pdf', 'Guide', 'file', 'low-value', 'low'],
    ['https://shop.test/feed', 'RSS', 'file', 'low-value', 'low'],
  ])('classifies %s as %s', (href, label, kind, validity, priority) => {
    const insight = analyseLink(link(href, label));
    expect(insight).toMatchObject({ href, label, kind, validity, priority });
    expect(insight.reasons.length > 0).toBe(validity === 'low-value');
  });

  it.each([
    ['https://shop.test/login', 'Sign in'],
    ['https://shop.test/account', 'My account'],
    ['https://shop.test/orders', 'Your orders'],
    ['https://shop.test/register', 'Register'],
    ['https://shop.test/profile', 'Profile'],
    ['https://shop.test/wishlist', 'Wish list'],
    ['https://shop.test/my.pdf', 'Document'],
  ])('treats account/order link %s as anonymous content validity but not on personalised pages', (href, label) => {
    expect(analyseLink(link(href, label), true).validity).toBe('low-value');
    if (!href.endsWith('.pdf')) expect(analyseLink(link(href, label), false).validity).toBe('valid');
  });

  it('keeps checkout and add actions low-value even on personalised pages, and preserves group/current', () => {
    expect(analyseLink(link('https://shop.test/checkout', 'Checkout', { group: 'Shop', current: true }), false)).toMatchObject({ kind: 'checkout', validity: 'low-value', group: 'Shop', current: true });
    expect(analyseLink(link('https://shop.test/cart', 'Add to Cart'), false)).toMatchObject({ kind: 'action', validity: 'low-value' });
    expect(analyseLink(link('https://shop.test/buy-now', 'Buy now'), false)).toMatchObject({ kind: 'checkout', validity: 'low-value' });
  });

  it('handles relative, malformed, encoded and file addresses without hostname special-casing', () => {
    expect(analyseLink(link('/search', 'Find')).kind).toBe('search');
    expect(analyseLink(link('https://pdf.example.test/page', 'Report')).kind).toBe('content');
    expect(analyseLink(link('https://shop.test/%64ocument.pdf', 'Document')).kind).toBe('file');
    expect(analyseLink(link('http://[', 'Broken')).kind).toBe('invalid');
    expect(analyseLink(link('https://shop.test/download.CSV', 'Data')).kind).toBe('file');
    expect(analyseLink(link('https://shop.test/atom.xml', 'Feed')).kind).toBe('file');
  });

  it('uses path segments rather than arbitrary substrings for account and checkout words', () => {
    expect(analyseLink(link('https://shop.test/accounting', 'Accounting services')).kind).toBe('content');
    expect(analyseLink(link('https://shop.test/checkouts', 'Checkouts')).kind).toBe('content'); // only exact segment is an action
    expect(analyseLink(link('https://shop.test/cartwheel', 'Cartwheel')).kind).toBe('content');
    expect(analyseLink(link('https://shop.test/pay', 'Pay')).kind).toBe('checkout');
    expect(analyseLink(link('https://shop.test/paid', 'Paid article')).kind).toBe('content');
  });
});

describe('block content metrics and validity', () => {
  it('reports runs, collapsed length and words for heading, paragraph, quote and code blocks', () => {
    const blocks: Block[] = [
      heading(1, 'Welcome', ' ', 'home'),
      para('  One\n', ' two', '   three '),
      { kind: 'quote', align: 'left', runs: [run('Quoted'), run(' words')] },
      { kind: 'code', text: '  const x = 1;\n  use(x);  ', style },
      { kind: 'code', text: '   ', style },
      { kind: 'rule', color: '#000000' },
    ];
    const insight = analysePage(page(blocks));
    expect(insight.blocks.map(({ kind, content }) => [kind, content])).toEqual([
      ['heading', { runs: 3, length: 12, words: 2 }],
      ['paragraph', { runs: 3, length: 13, words: 3 }],
      ['quote', { runs: 2, length: 12, words: 2 }],
      ['code', { runs: 1, length: 20, words: 5 }],
      ['code', { runs: 0, length: 0, words: 0 }],
      ['rule', undefined],
    ]);
    expect(insight.blocks.every(({ validity }) => validity === 'valid' || validity === 'fragmented')).toBe(true);
  });

  it('counts list items recursively, including nested children', () => {
    const list: Block = { kind: 'list', ordered: false, markers: true, start: 1, items: [
      { runs: [run('Parent')], children: [{ kind: 'list', ordered: true, markers: true, start: 1, items: [{ runs: [run('Child'), run(' words')], children: [] }] }] },
      { runs: [], children: [] },
    ] };
    const [insight] = analysePage(page([list])).blocks;
    expect(insight.content).toEqual({ runs: 3, length: 18, words: 3 });
    expect(insight.validity).toBe('valid');
  });

  it('counts table headers, cells and captions; and definitions terms and details', () => {
    const table: TableBlock = { kind: 'table', caption: [run('Prices')], rows: [
      { header: true, cells: [[run('Item')], [run('Price')]] },
      { header: false, cells: [[run('Apples')], [run('£1')]] },
    ] };
    const definitions: Block = { kind: 'definitions', entries: [
      { term: [run('Term')], details: [[run('Meaning'), run(' here')], [run('Second')]] },
      { term: [], details: [] },
    ] };
    const [t, d] = analysePage(page([table, definitions])).blocks;
    expect(t.content?.runs).toBe(5);
    expect(t.content?.words).toBe(5);
    expect(d.content?.runs).toBe(4);
    expect(d.content?.length).toBe('Term Meaning here Second'.length);
  });

  it('marks very short text fragments for review, without discarding them or marking code/list/image as fragments', () => {
    const image: ImageBlock = { kind: 'image', src: '/a.png', alt: 'A', widthPx: 10, heightPx: 10 };
    const blocks: Block[] = [heading(1, 'Home'), heading(2, 'Announcements'), para('OK'), para('The archive opens tomorrow morning.'), { kind: 'quote', align: 'left', runs: [run('')] }, { kind: 'code', text: 'x', style }, { kind: 'list', ordered: false, markers: true, start: 1, items: [{ runs: [run('x')], children: [] }] }, image];
    const insight = analysePage(page(blocks));
    expect(insight.blocks.map(({ kind, validity, priority, decision }) => [kind, validity, priority, decision])).toEqual([
      ['heading', 'fragmented', 'normal', 'review'],
      ['heading', 'valid', 'normal', 'keep'],
      ['paragraph', 'fragmented', 'normal', 'review'],
      ['paragraph', 'valid', 'normal', 'keep'],
      ['quote', 'fragmented', 'normal', 'review'],
      ['code', 'valid', 'normal', 'keep'],
      ['list', 'valid', 'normal', 'keep'],
      ['image', 'valid', 'normal', 'keep'],
    ]);
    const fragment = insight.blocks[0];
    expect(fragment.reasons).toEqual([{ code: 'short-fragment', detail: 'Only 4 characters in 1 word.' }]);
    expect(fragment.content).toEqual({ runs: 1, length: 4, words: 1 });
    const empty = analysePage(page([para('   ')])).blocks[0];
    expect(empty.content).toEqual({ runs: 1, length: 0, words: 0 });
    expect(empty.reasons[0].detail).toBe('Only 0 characters in 0 words.');
  });

  it('uses image alt as content metrics when present, and leaves alt-less images without metrics', () => {
    const withAlt = analysePage(page([{ kind: 'image', src: '/a.png', alt: 'A bright red bicycle', widthPx: 2, heightPx: 2 }])).blocks[0];
    expect(withAlt.content).toEqual({ runs: 1, length: 20, words: 4 });
    const withoutAlt = analysePage(page([{ kind: 'image', src: '/a.png', alt: ' ', widthPx: 2, heightPx: 2 }])).blocks[0];
    expect(withoutAlt.content).toBeUndefined();
  });
});

describe('link-grid block insight', () => {
  it('keeps a grid with any real content link, reporting repeated links as diagnostics', () => {
    const grid: Block = { kind: 'links', items: [
      { href: 'https://shop.test/products', label: 'Products' },
      { href: 'https://shop.test/products', label: 'Again' },
      { href: 'https://shop.test/checkout', label: 'Checkout' },
    ] };
    const [block] = analysePage(page([grid])).blocks;
    expect(block).toMatchObject({ validity: 'valid', priority: 'normal', decision: 'keep' });
    expect(block.reasons.map(({ code }) => code)).toEqual(['duplicate-links']);
    expect(block.reasons[0].detail).toContain('1 repeated link');
  });

  it('marks an all-action grid action-only, and an empty grid low-value, with reasons', () => {
    const actions: Block = { kind: 'links', items: [
      { href: 'https://shop.test/login', label: 'Sign in' },
      { href: 'https://shop.test/checkout', label: 'Checkout' },
      { href: 'https://shop.test/products?add=1', label: 'Add to Cart' },
    ] };
    const [actionBlock] = analysePage(page([actions])).blocks;
    expect(actionBlock).toMatchObject({ validity: 'action-only', priority: 'low', decision: 'deprioritize' });
    expect(actionBlock.reasons.map(({ code }) => code)).toEqual(['action-only-links']);
    const [empty] = analysePage(page([{ kind: 'links', items: [] }])).blocks;
    expect(empty).toMatchObject({ validity: 'low-value', priority: 'low', decision: 'deprioritize' });
    expect(empty.content).toEqual({ runs: 0, length: 0, words: 0 });
  });

  it('reports several repeated links with truncation after three', () => {
    const grid: Block = { kind: 'links', items: ['a', 'b', 'c', 'd', 'e'].flatMap((name) => [name, name].map((label) => ({ href: `https://shop.test/${label}`, label }))).concat([{ href: 'https://shop.test/content', label: 'Content' }]) };
    const [block] = analysePage(page([grid])).blocks;
    expect(block.reasons[0]).toMatchObject({ code: 'duplicate-links' });
    expect(block.reasons[0].detail).toContain('5 repeated links');
    expect(block.reasons[0].detail).toContain('…');
  });

  it('uses anonymous validity by default and personalized state on the page', () => {
    const grid: Block = { kind: 'links', items: [{ href: 'https://shop.test/account', label: 'My account' }, { href: 'https://shop.test/settings', label: 'Settings' }, { href: 'https://shop.test/orders', label: 'Orders' }] };
    expect(analysePage(page([grid])).blocks[0].validity).toBe('action-only');
    expect(analysePage(page([grid], [], true)).blocks[0].validity).toBe('valid');
    expect(analysePage(page([grid]), { personalized: true }).blocks[0].validity).toBe('valid');
    expect(analysePage(page([grid], [], true), { personalized: false }).blocks[0].validity).toBe('action-only');
  });
});

describe('form insight on a page', () => {
  it('keys intents by block id and reports intent, support, duplicates and boilerplate', () => {
    const search = form({ id: 'search', label: 'Search', action: 'https://shop.test/search', controls: [control({ id: 'q', type: 'search', name: 'q', label: 'Search' }), button('go', 'Go')] });
    const unsupported = form({ id: 'pay', label: 'Pay now', action: 'https://shop.test/checkout', method: 'post', controls: [control({ id: 'card', name: 'cardnumber', label: 'Card number', autocomplete: 'cc-number' }), button('pay', 'Pay now')] });
    const insight = analysePage(page([search, unsupported]));
    expect(Object.keys(insight.formIntents)).toEqual(['search', 'pay']);
    expect(insight.formIntents.search.purpose).toBe('search');
    expect(insight.formIntents.pay.purpose).toBe('checkout');
    expect(insight.forms.search).toMatchObject({ formId: 'search', support: { status: 'supported', reasons: [] }, boilerplateControls: ['go'] });
    expect(insight.forms.pay.support).toEqual({ status: 'unsupported', reasons: ['Checkout and payment forms aren’t supported in this Alpha.'] });
    expect(insight.blocks.map(({ id, validity, priority, decision }) => [id, validity, priority, decision])).toEqual([
      ['search', 'valid', 'normal', 'keep'],
      ['pay', 'action-only', 'low', 'deprioritize'],
    ]);
  });

  it('preserves models that already carry support reasons, including password/file reasons', () => {
    const f = form({ id: 'pw', label: 'Sign in', action: 'https://shop.test/login', controls: [control({ id: 'p', type: 'password', label: 'Password' })], unsupported: ['Custom issue.'] });
    const [block] = analysePage(page([f])).blocks;
    expect(block.reasons.map(({ detail }) => detail)).toEqual(['Custom issue.', 'Password fields aren’t supported in this Alpha.']);
    expect(block.validity).toBe('action-only');
  });

  it('flags exact duplicate visible controls, but not legitimate radio/checkbox choices or unlabelled generic fields', () => {
    const f = form({ id: 'dup', label: 'Update', controls: [
      control({ id: 'a', name: 'qty', label: 'Quantity' }),
      control({ id: 'b', name: 'qty', label: 'Quantity' }),
      control({ id: 'c', name: 'qty', label: 'Quantity' }),
      button('s1', 'Submit'), button('s2', 'Submit'),
      control({ id: 'r1', type: 'radio', name: 'choice', label: 'Yes', value: 'yes' }),
      control({ id: 'r2', type: 'radio', name: 'choice', label: 'No', value: 'no' }),
      control({ id: 'r3', type: 'radio', name: 'choice', label: 'Yes', value: 'yes' }),
      control({ id: 'u1', type: 'text', label: 'Field' }),
      control({ id: 'u2', type: 'text', label: 'Field' }),
    ] });
    const [analysis] = [analysePage(page([f])).forms.dup];
    expect(analysis.duplicateControls).toEqual([
      { label: 'Quantity', name: 'qty', type: 'text', count: 3 },
      { label: 'Submit', type: 'submit', count: 2 },
      { label: 'Yes', name: 'choice', type: 'radio', count: 2 },
    ]);
    const [block] = analysePage(page([f])).blocks;
    expect(block.reasons).toContainEqual({ code: 'duplicate-controls', detail: '3 × Quantity (qty), 2 × Submit, 2 × Yes (choice).' });
    expect(block.validity).toBe('valid');
  });

  it('does not treat hidden controls as visible duplicates', () => {
    const f = form({ id: 'hidden', label: 'Go', controls: [
      control({ id: 'h1', type: 'hidden', visible: false, name: 'csrf', label: 'csrf' }),
      control({ id: 'h2', type: 'hidden', visible: false, name: 'csrf', label: 'csrf' }),
      button('go', 'Submit'),
    ] });
    expect(analysePage(page([f])).forms.hidden.duplicateControls).toEqual([]);
  });

  it('marks later forms that repeat an earlier form, ignoring control ids and hidden values', () => {
    const first = form({ id: 'first', label: 'Sign up', action: 'https://shop.test/join?x=1', controls: [control({ id: 'a', name: 'email', label: 'Email', value: 'one@example.test' }), button('b1', 'Join'), control({ id: 'h1', type: 'hidden', visible: false, name: 'csrf', value: 'token-one', label: 'csrf' })] });
    const second = form({ id: 'second', label: 'Sign up', action: 'https://shop.test/join?x=1', controls: [control({ id: 'c', name: 'email', label: 'Email', value: 'two@example.test' }), button('b2', 'Join'), control({ id: 'h2', type: 'hidden', visible: false, name: 'csrf', value: 'token-two', label: 'csrf' })] });
    const different = form({ id: 'different', label: 'Contact', action: 'https://shop.test/contact', controls: [button('b3', 'Send')] });
    const insight = analysePage(page([first, second, different]));
    expect(insight.forms.first.duplicateOf).toBeUndefined();
    expect(insight.forms.second.duplicateOf).toBe('first');
    expect(insight.forms.different.duplicateOf).toBeUndefined();
    expect(insight.blocks.map(({ id, validity, priority, decision, reasons }) => [id, validity, priority, decision, reasons.map(({ code }) => code)])).toEqual([
      ['first', 'valid', 'normal', 'keep', []],
      ['second', 'low-value', 'low', 'deprioritize', ['duplicate-form']],
      ['different', 'valid', 'normal', 'keep', []],
    ]);
  });

  it('compares duplicate form actions by path and query, not hostname', () => {
    const a = form({ id: 'a', action: 'https://one.test/join', controls: [button('a', 'Join')] });
    const b = form({ id: 'b', action: 'https://two.test/join', controls: [button('b', 'Join')] });
    expect(analysePage(page([a, b])).forms.b.duplicateOf).toBe('a');
  });

  it('flags a form that is only a generic submit control, but not search, cart, or meaningful fields', () => {
    const generic = form({ id: 'generic', label: 'Send', controls: [button('s', 'Submit')] });
    const [genericBlock] = analysePage(page([generic])).blocks;
    expect(genericBlock).toMatchObject({ validity: 'low-value', priority: 'low', decision: 'deprioritize' });
    expect(genericBlock.reasons.map(({ code }) => code)).toEqual(['boilerplate-form']);
    expect(analysePage(page([generic])).forms.generic.boilerplateControls).toEqual(['s']);
    const search = form({ id: 'search', label: 'Search', controls: [button('go', 'Go')] });
    expect(analysePage(page([search])).blocks[0].validity).toBe('valid');
    const cart = form({ id: 'cart', label: 'Add to Cart', action: 'https://shop.test/cart', controls: [button('a', 'Add to Cart', { buttonType: 'submit' })] });
    expect(analysePage(page([cart])).blocks[0].validity).toBe('valid');
    const field = form({ id: 'field', label: 'Go', controls: [control({ id: 'x', label: 'Name', name: 'name' }), button('s', 'Submit')] });
    expect(analysePage(page([field])).blocks[0].validity).toBe('valid');
    const hiddenOnly = form({ id: 'hidden', label: 'Go', controls: [control({ id: 'h', type: 'hidden', visible: false, name: 'csrf', value: 'x', label: 'csrf' }), button('s', 'Submit')] });
    expect(analysePage(page([hiddenOnly])).blocks[0].validity).toBe('low-value');
  });

  it('reports duplicate forms even when they already carry an unsupported reason, prioritising action', () => {
    const first = form({ id: 'p1', label: 'Pay', action: 'https://shop.test/checkout', controls: [button('pay1', 'Pay now')] });
    const second = form({ id: 'p2', label: 'Pay', action: 'https://shop.test/checkout', controls: [button('pay2', 'Pay now')] });
    const insight = analysePage(page([first, second]));
    expect(insight.blocks.map(({ id, validity, reasons }) => [id, validity, reasons.map(({ code }) => code)])).toEqual([
      ['p1', 'action-only', ['unsupported-form']],
      ['p2', 'action-only', ['unsupported-form', 'duplicate-form']],
    ]);
  });

  it('does not confuse checkbox/radio values with duplicate text controls', () => {
    const f = form({ id: 'boxes', label: 'Choose', controls: [
      control({ id: 'c1', type: 'checkbox', name: 'opt', label: 'Same', value: 'one' }),
      control({ id: 'c2', type: 'checkbox', name: 'opt', label: 'Same', value: 'two' }),
      control({ id: 'c3', type: 'checkbox', name: 'opt', label: 'Same', value: 'one' }),
    ] });
    expect(analysePage(page([f])).forms.boxes.duplicateControls).toEqual([{ label: 'Same', name: 'opt', type: 'checkbox', count: 2 }]);
  });
});

describe('navigation groups and whole-page insight', () => {
  it('preserves first-appearance order for grouped and ungrouped navigation links, excluding non-nav links', () => {
    const links: LinkTarget[] = [
      link('https://shop.test/a', 'A', { role: 'nav' }),
      link('https://shop.test/b', 'B', { role: 'nav', group: 'Food' }),
      link('https://shop.test/c', 'C', { role: 'nav', group: 'Help' }),
      link('https://shop.test/d', 'D', { role: 'nav', group: 'Food' }),
      link('https://shop.test/e', 'E', { role: 'standalone', group: 'Food' }),
      link('https://shop.test/f', 'F', { role: 'nav' }),
      link('https://shop.test/g', 'G', { role: 'pager', group: 'Food' }),
    ];
    const insight = analysePage(page([], links));
    expect(insight.navigationGroups.map(({ group, links: groupLinks }) => [group ?? null, groupLinks.map(({ label }) => label)])).toEqual([
      [null, ['A', 'F']],
      ['Food', ['B', 'D']],
      ['Help', ['C']],
    ]);
    expect(insight.links.map(({ label, group, current }) => [label, group, current])).toContainEqual(['E', 'Food', undefined]);
  });

  it('returns deterministic deep-equal insight for identical page models, including reason order', () => {
    const model: Pick<SiteModel, 'blocks' | 'links'> & { personalized?: boolean } = {
      personalized: false,
      blocks: [
        heading(1, 'Home'),
        form({ id: 'cart', label: 'Add to Cart', action: 'https://shop.test/cart', controls: [button('add', 'Add to Cart')] }),
        { kind: 'links', items: [{ href: 'https://shop.test/checkout', label: 'Checkout' }, { href: 'https://shop.test/checkout', label: 'Checkout again' }] },
      ],
      links: [link('https://shop.test/checkout', 'Checkout', { role: 'nav', group: 'Shop', current: true })],
    };
    expect(analysePage(model)).toEqual(analysePage(structuredClone(model)));
  });

  it('keeps mixed-validity and grouped blocks as keep even when some links are actions', () => {
    const grid: Block = { kind: 'links', items: [{ href: 'https://shop.test/checkout', label: 'Checkout' }, { href: 'https://shop.test/products', label: 'Products', group: 'Shop', current: true }] };
    const [block] = analysePage(page([grid])).blocks;
    expect(block).toMatchObject({ validity: 'valid', priority: 'normal', decision: 'keep' });
    expect(block.content).toEqual({ runs: 2, length: 17, words: 2 });
  });
});

describe('insight branch corners', () => {
  it('falls back to link addresses when labels are empty, and tolerates malformed percent escapes in paths', () => {
    const account = analyseLink(link('https://shop.test/account', ''));
    expect(account.reasons[0].detail).toContain('https://shop.test/account');
    const checkout = analyseLink(link('https://shop.test/checkout', ''));
    expect(checkout.reasons[0].detail).toContain('https://shop.test/checkout');
    const add = analyseLink(link('https://shop.test/add-to-cart', ''));
    expect(add.reasons[0].detail).toContain('cart');
    const malformed = analyseLink(link('https://shop.test/%E0%A4%A/account', ''));
    expect(['account', 'content']).toContain(malformed.kind);
  });

  it('uses button values for boilerplate when no label is present, and skips disabled submitters', () => {
    const f = form({ id: 'vals', label: 'Go', controls: [
      control({ id: 'v1', tag: 'input', type: 'submit', label: '', value: 'Submit' }),
      control({ id: 'v2', tag: 'input', type: 'submit', label: '', value: 'Submit' }),
      button('disabled', 'Submit', { disabled: true }),
    ] });
    const insight = analysePage(page([f]));
    expect(insight.forms.vals.boilerplateControls).toEqual(['v1', 'v2', 'disabled']);
    expect(insight.forms.vals.duplicateControls).toEqual([{ label: 'Submit', type: 'submit', count: 2 }]);
  });

  it('keeps the first form insight when blocks repeat an id, while analysing later blocks independently', () => {
    const first = form({ id: 'dup-id', label: 'Search', action: 'https://shop.test/search', controls: [control({ id: 'q', type: 'search', label: 'Search' })] });
    const second = form({ id: 'dup-id', label: 'Pay now', action: 'https://shop.test/checkout', method: 'post', controls: [button('pay', 'Pay now')] });
    const insight = analysePage(page([first, second]));
    expect(insight.formIntents['dup-id'].purpose).toBe('search');
    expect(insight.forms['dup-id'].support.status).toBe('supported');
    expect(insight.blocks.map(({ id, validity }) => [id, validity])).toEqual([['dup-id', 'valid'], ['dup-id', 'action-only']]);
  });

  it('does not count checkbox or radio controls with missing values as duplicates beyond their actual signatures', () => {
    const f = form({ id: 'missing-values', label: 'Choose', controls: [
      control({ id: 'c1', type: 'checkbox', name: 'opt', label: 'Option', value: undefined as unknown as string }),
      control({ id: 'c2', type: 'checkbox', name: 'opt', label: 'Option', value: undefined as unknown as string }),
      control({ id: 'r1', type: 'radio', name: 'choice', label: 'Choice', value: undefined as unknown as string }),
      control({ id: 'r2', type: 'radio', name: 'choice', label: 'Choice', value: undefined as unknown as string }),
    ] });
    expect(analysePage(page([f])).forms['missing-values'].duplicateControls).toEqual([
      { label: 'Option', name: 'opt', type: 'checkbox', count: 2 },
      { label: 'Choice', name: 'choice', type: 'radio', count: 2 },
    ]);
  });

  it('reports control duplicates in deterministic first-appearance order apart from counts', () => {
    const f = form({ id: 'order', label: 'Go', controls: [
      button('s1', 'Submit'), button('s2', 'Submit'),
      control({ id: 'a1', name: 'alpha', label: 'Alpha' }), control({ id: 'a2', name: 'alpha', label: 'Alpha' }),
      control({ id: 'a3', name: 'alpha', label: 'Alpha' }),
    ] });
    expect(analysePage(page([f])).forms.order.duplicateControls.map(({ label, count }) => [label, count])).toEqual([['Alpha', 3], ['Submit', 2]]);
  });

  it('duplicate form signatures ignore hidden values but include visible control semantics', () => {
    const a = form({ id: 'a', label: 'Join', action: '/join', controls: [control({ id: 'e', name: 'email', label: 'Email' }), control({ id: 'h', type: 'hidden', visible: false, name: 'csrf', value: 'one', label: 'csrf' })] });
    const b = form({ id: 'b', label: 'Join', action: '/join', controls: [control({ id: 'f', name: 'email', label: 'Email' }), control({ id: 'h2', type: 'hidden', visible: false, name: 'csrf', value: 'two', label: 'csrf' })] });
    const c = form({ id: 'c', label: 'Join', action: '/join', controls: [control({ id: 'e2', name: 'email', label: 'Email address' })] });
    expect(analysePage(page([a, b, c])).forms.b.duplicateOf).toBe('a');
    expect(analysePage(page([a, b, c])).forms.c.duplicateOf).toBeUndefined();
  });

  it('keeps table content metrics when there is no caption, and treats short one-word fragments exactly at the threshold', () => {
    const table: Block = { kind: 'table', rows: [{ header: false, cells: [[run('Only cell')]] }] };
    expect(analysePage(page([table])).blocks[0].content).toEqual({ runs: 1, length: 9, words: 2 });
    expect(analysePage(page([heading(1, 'Twelve chars')])).blocks[0].validity).toBe('valid');
    expect(analysePage(page([heading(1, 'Eleven chr')])).blocks[0].validity).toBe('fragmented');
  });

  it('reports more than three duplicate control groups even when the form remains valid', () => {
    const f = form({ id: 'many', label: 'Go', controls: ['a', 'b', 'c', 'd', 'e'].flatMap((name) => [0, 1].map((i) => control({ id: `${name}${i}`, name, label: name.toUpperCase() }))) });
    const [block] = analysePage(page([f])).blocks;
    expect(block.reasons.find(({ code }) => code === 'duplicate-controls')?.detail).toContain('…');
    expect(block.validity).toBe('valid');
  });
});

describe('page insight residual branches', () => {
  it('emits a type as a duplicate-control label when a named control has no label', () => {
    const f = form({ id: 'unlabelled-named', label: 'Go', controls: [
      control({ id: 'a', type: 'number', name: 'qty', label: '' }),
      control({ id: 'b', type: 'number', name: 'qty', label: '' }),
    ] });
    expect(analysePage(page([f])).forms['unlabelled-named'].duplicateControls).toEqual([{ label: 'number', name: 'qty', type: 'number', count: 2 }]);
  });

  it('compares duplicate forms with unusable actions by words rather than URL parsing', () => {
    const a = form({ id: 'bad-a', label: 'Go', action: 'not a url %', controls: [button('a', 'Go')] });
    const b = form({ id: 'bad-b', label: 'Go', action: 'not a url %', controls: [button('b', 'Go')] });
    expect(analysePage(page([a, b])).forms['bad-b'].duplicateOf).toBe('bad-a');
  });

  it('does not duplicate already-supported reasons and preserves reasons that are not produced by intelligence', () => {
    const f = form({ id: 'pre-supported', label: 'Sign in', action: 'https://shop.test/login', controls: [control({ id: 'p', type: 'password', label: 'Password' })], unsupported: ['Password fields aren’t supported in this Alpha.', 'Custom Alpha note.'] });
    const analysis = analysePage(page([f])).forms['pre-supported'];
    expect(analysis.support.reasons).toEqual(['Password fields aren’t supported in this Alpha.', 'Custom Alpha note.']);
  });

  it('keeps duplicate ids in blocks but exposes only the first form analysis, while block insight stands alone', () => {
    const first = form({ id: 'same', label: 'Search', action: 'https://shop.test/search', controls: [control({ id: 'q', type: 'search', label: 'Search' })] });
    const second = form({ id: 'same', label: 'Sign in', action: 'https://shop.test/login', controls: [control({ id: 'p', type: 'password', label: 'Password' }), button('signin', 'Sign in')] });
    const insight = analysePage(page([first, second]));
    expect(insight.formIntents.same.purpose).toBe('search');
    expect(insight.forms.same.support.status).toBe('supported');
    expect(insight.blocks.map(({ id, validity }) => [id, validity])).toEqual([['same', 'valid'], ['same', 'action-only']]);
  });
});

describe('final branch corners', () => {
  it('compares forms with blank and malformed actions without URL parsing', () => {
    const blankA = form({ id: 'blank-a', label: 'Go', action: '', controls: [button('a', 'Go')] });
    const blankB = form({ id: 'blank-b', label: 'Go', action: '', controls: [button('b', 'Go')] });
    expect(analysePage(page([blankA, blankB])).forms['blank-b'].duplicateOf).toBe('blank-a');
    const badA = form({ id: 'bad2-a', label: 'Go', action: 'http://[', controls: [button('a', 'Go')] });
    const badB = form({ id: 'bad2-b', label: 'Go', action: 'http://[', controls: [button('b', 'Go')] });
    expect(analysePage(page([badA, badB])).forms['bad2-b'].duplicateOf).toBe('bad2-a');
  });
});

describe('duplicate form role semantics', () => {
  it('does not collapse identical forms that carry different ARIA roles', () => {
    const plain = form({ id: 'plain', label: 'Go', action: 'https://shop.test/filter', controls: [button('p', 'Go')] });
    const search = form({ id: 'search2', role: 'search', label: 'Go', action: 'https://shop.test/filter', controls: [button('s', 'Go')] });
    const insight = analysePage(page([plain, search]));
    expect(insight.forms.search2.duplicateOf).toBeUndefined();
  });
});
