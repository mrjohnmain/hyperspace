import { describe, expect, it } from 'vitest';
import type { Block, FormBlock, FormControl, InlineRun, LinkGridBlock, LinkTarget, ListBlock, ParagraphBlock, SiteModel, TextStyle } from '../../src/site/model';
import { planCabinPage } from '../../src/layout/pagePlan';

const style: TextStyle = { color: '#123456', fontFamily: 'Test Sans, sans-serif', fontSizePx: 18, fontWeight: 400, italic: false };
const run = (text: string, href?: string): InlineRun => ({ text, style, ...(href ? { href } : {}) });
const para = (...runs: InlineRun[]): ParagraphBlock => ({ kind: 'paragraph', align: 'left', runs });
const heading = (level: 1 | 2 | 3 | 4 | 5 | 6, ...runs: InlineRun[]): Block => ({ kind: 'heading', level, align: 'left', runs });
const quote = (...runs: InlineRun[]): Block => ({ kind: 'quote', align: 'left', runs });
const list = (...items: { text: string; href?: string; children?: ListBlock[] }[]): ListBlock => ({ kind: 'list', ordered: false, markers: true, start: 1, items: items.map((item) => ({ runs: item.text ? [run(item.text, item.href)] : [], children: item.children ?? [] })) });
const control = (over: Partial<FormControl> & { id: string }): FormControl => ({ tag: 'input', type: 'text', name: undefined, label: '', value: '', disabled: false, readOnly: false, required: false, visible: true, ...over });
const submit = (over: Partial<FormControl> = {}): FormControl => control({ id: over.id ?? 'submit', tag: 'button', type: 'submit', buttonType: 'submit', label: 'Submit', value: '', ...over });
const searchControl = (over: Partial<FormControl> = {}): FormControl => control({ id: 'q', type: 'search', name: 'q', label: 'Search', ...over });
const form = (over: Partial<FormBlock> & { id: string }): FormBlock => ({ kind: 'form', label: 'Form', action: 'https://shop.test/submit', method: 'get', enctype: 'application/x-www-form-urlencoded', noValidate: false, fieldsets: [], controls: [], ...over });
const nav = (href: string, label: string, over: Partial<LinkTarget> = {}): LinkTarget => ({ href, label, role: 'nav', ...over });
const pager = (href: string, label: string, pagerKind: LinkTarget['pager']): LinkTarget => ({ href, label, role: 'pager', pager: pagerKind });
const grid = (...items: { href: string; label: string }[]): LinkGridBlock => ({ kind: 'links', items });

function model(blocks: Block[] = [], links: LinkTarget[] = [], personalized?: boolean): SiteModel {
  return {
    url: 'https://shop.test/page',
    title: 'Test page',
    palette: { background: '#ffffff', surface: '#ffffff', text: '#123456', heading: '#123456', link: '#0000ff', accent: '#ff0000' },
    style: { wall: { color: '#ffffff' }, nav: { background: '#ffffff', color: '#000000', fontFamily: 'Test Sans', fontWeight: 400 }, radiusPx: 0, swatches: [] },
    fonts: [],
    baseFontPx: 18,
    headingFont: 'Test Sans',
    bodyFont: 'Test Sans',
    blocks,
    links,
    ...(personalized === undefined ? {} : { personalized }),
  };
}

const diagnostic = (plan: ReturnType<typeof planCabinPage>, action: string, kind?: string) => plan.diagnostics.filter((d) => d.action === action && (!kind || d.kind === kind));

describe('form support, intents, and replacement notes', () => {
  it.each([
    ['card number', control({ id: 'card', name: 'cardnumber', label: 'Card number', autocomplete: 'cc-number' }), 'Checkout and payment forms aren’t supported in this Alpha.'],
    ['cvv', control({ id: 'cvv', name: 'cvv', label: 'CVV' }), 'Checkout and payment forms aren’t supported in this Alpha.'],
  ])('refuses a payment form with a %s field and explains without field values', (_name, field, reason) => {
    const payment = form({ id: 'pay', label: 'Payment', method: 'post', action: 'https://shop.test/pay', controls: [field, submit({ id: 'paybtn', label: 'Pay now' })] });
    (payment.controls[0] as FormControl).value = '4111-secret-card';
    const plan = planCabinPage(model([payment]));
    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].kind).toBe('paragraph');
    const note = plan.blocks[0] as ParagraphBlock;
    expect(note.runs[0].text).toContain('This form isn’t supported in this Alpha.');
    expect(note.runs[0].text).toContain(reason);
    expect(note.runs[0].text).toContain('The form was not kept');
    expect(note.runs[0].text).not.toContain('4111-secret-card');
    expect(plan.primary).toBeNull();
    expect(plan.search).toBeNull();
    expect(diagnostic(plan, 'replace unsupported form')).toHaveLength(1);
    expect(diagnostic(plan, 'replace unsupported form')[0].reason).not.toContain('4111-secret-card');
  });

  it('refuses checkout by action and submitter even without card fields', () => {
    const checkout = form({ id: 'checkout', label: 'Order', method: 'post', action: 'https://shop.test/checkout', controls: [submit({ id: 'place', label: 'Place order' })] });
    const plan = planCabinPage(model([checkout]));
    expect(plan.blocks[0].kind).toBe('paragraph');
    expect((plan.blocks[0] as ParagraphBlock).runs[0].text).toContain('Checkout and payment forms aren’t supported in this Alpha.');
    expect(diagnostic(plan, 'replace unsupported form')).toHaveLength(1);
  });

  it('refuses password and file forms while preserving note formatting and custom reasons', () => {
    const password = form({ id: 'pw', label: 'Sign in', method: 'post', controls: [control({ id: 'p', type: 'password', name: 'password', label: 'Password', value: 'hunter2-secret' }), submit({ id: 'in', label: 'Sign in' })], unsupported: ['Custom Alpha note.'], marginTopPx: 23, box: { id: 7, surface: { color: '#abcdef' }, filled: true, edges: {}, radiusPx: 4, wide: false } });
    const file = form({ id: 'file', label: 'Upload', method: 'post', enctype: 'multipart/form-data', controls: [control({ id: 'f', type: 'file', name: 'attachment', label: 'Attachment' }), submit({ id: 'up', label: 'Upload' })] });
    const plan = planCabinPage(model([password, file]));
    const [first, second] = plan.blocks as ParagraphBlock[];
    expect(first.marginTopPx).toBe(23);
    expect(first.box?.id).toBe(7);
    expect(first.runs[0].text).toContain('Password fields aren’t supported in this Alpha.');
    expect(first.runs[0].text).toContain('Custom Alpha note.');
    expect(first.runs[0].text).not.toContain('hunter2-secret');
    expect(second.runs[0].text).toContain('File uploads aren’t supported in this Alpha.');
    expect(plan.primary).toBeNull();
    expect(diagnostic(plan, 'replace unsupported form')).toHaveLength(2);
  });

  it.each([
    ['Contact', form({ id: 'contact', label: 'Contact us', method: 'post', action: 'https://shop.test/contact', controls: [control({ id: 'email', type: 'email', name: 'email', label: 'Email' }), submit({ id: 'send', label: 'Send message' })] })],
    ['Newsletter', form({ id: 'news', label: 'Newsletter', method: 'post', action: 'https://shop.test/subscribe', controls: [control({ id: 'email', type: 'email', name: 'email', label: 'Email' }), submit({ id: 'sub', label: 'Subscribe' })] })],
    ['Add to Basket', form({ id: 'add', label: 'Add to Basket', method: 'post', action: 'https://shop.test/basket/add', controls: [control({ id: 'qty', type: 'number', name: 'quantity', label: 'Quantity', value: '2' }), submit({ id: 'addbtn', label: 'Add to Basket' })] })],
    ['Remove', form({ id: 'remove', label: 'Remove from Basket', method: 'post', action: 'https://shop.test/basket/remove', controls: [submit({ id: 'removebtn', label: 'Remove' })] })],
  ])('keeps a supported %s form and makes its single POST primary', (_name, f) => {
    const plan = planCabinPage(model([para(run('Some ordinary introduction with plenty of words.')), f]));
    expect(plan.blocks).toContain(f);
    expect(plan.primary).toBe(f);
    expect(plan.primarySearch).toBe(false);
    expect(diagnostic(plan, 'podium')[0].reason).toContain('single-POST rule');
  });

  it('keeps a supported filter/search form rather than treating filter controls as a site search', () => {
    const filter = form({ id: 'filter', label: 'Filter products', action: 'https://shop.test/search', controls: [control({ id: 'instock', type: 'checkbox', name: 'inStock', label: 'In stock', value: 'yes', checked: true }), submit({ id: 'apply', label: 'Apply' })] });
    const plan = planCabinPage(model([filter]));
    expect(plan.blocks).toContain(filter);
    expect(plan.search).toBeNull();
    expect(plan.primary).toBeNull();
    expect(diagnostic(plan, 'review', 'podium')).toHaveLength(1);
  });

  it('drops later unsupported duplicates after the first form in content order is kept as a note', () => {
    const first = form({ id: 'p1', label: 'Payment', method: 'post', action: 'https://shop.test/checkout', controls: [control({ id: 'card1', name: 'cardnumber', label: 'Card number' }), submit({ id: 'pay1', label: 'Pay now' })] });
    const second = form({ id: 'p2', label: 'Payment', method: 'post', action: 'https://shop.test/checkout', controls: [control({ id: 'card2', name: 'cardnumber', label: 'Card number' }), submit({ id: 'pay2', label: 'Pay now' })] });
    const plan = planCabinPage(model([first, second]));
    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].kind).toBe('paragraph');
    expect(diagnostic(plan, 'drop', 'form')).toHaveLength(1);
    expect(diagnostic(plan, 'replace unsupported form')).toHaveLength(1);
  });

  it('preserves an empty-label unsupported form as a note and gives a block-index subject and review podium', () => {
    const unnamed = form({ id: 'unnamed', label: '', method: 'post', controls: [control({ id: 'p', type: 'password', name: 'password', label: 'Password' })] });
    const plan = planCabinPage(model([unnamed]));
    expect(diagnostic(plan, 'replace unsupported form')[0].subject).toBe('form block 0');
    expect(plan.primary).toBeNull();
    expect(diagnostic(plan, 'review', 'podium')[0].reason).toContain('the page has no supported form');
  });
});

describe('cautious duplicate form semantics', () => {
  const duplicateSearch = (id: string, over: Partial<FormBlock> = {}, controlOver: Partial<FormControl> = {}) => form({ id, label: 'Search', role: 'search', action: 'https://shop.test/search?from=header', controls: [searchControl({ id: `${id}-q`, ...controlOver }), submit({ id: `${id}-go`, label: 'Search' })], ...over });

  it('keeps the first mobile/desktop search and drops the later repeat with a diagnostic', () => {
    const first = duplicateSearch('mobile');
    const second = duplicateSearch('desktop');
    const plan = planCabinPage(model([para(run('Before')), first, second, para(run('After with plenty of ordinary words.'))]));
    const kept = plan.blocks.filter((block) => block.kind === 'form');
    expect(kept).toEqual([first]);
    expect(plan.search).toBe(first);
    expect(plan.primary).toBe(first);
    expect(diagnostic(plan, 'drop', 'form')).toHaveLength(1);
    expect(diagnostic(plan, 'drop', 'form')[0].reason).toContain('hidden field values');
    expect(diagnostic(plan, 'hoist')).toHaveLength(1);
  });

  it('normalises visible labels and control ids for duplicate searches but not non-search forms', () => {
    const a = duplicateSearch('a', { label: 'Search the site' }, { label: 'Search products' });
    const b = duplicateSearch('b', { label: 'Find' }, { label: 'Query' });
    (b.controls[1] as FormControl).label = 'Go';
    const searchPlan = planCabinPage(model([a, b]));
    expect(searchPlan.blocks.filter((block) => block.kind === 'form')).toEqual([a]);
    const c = form({ id: 'c', label: 'Join', action: 'https://shop.test/join', controls: [control({ id: 'ca', name: 'email', label: 'Email' }), submit({ id: 'cs', label: 'Join' })] });
    const d = form({ id: 'd', label: 'Join', action: 'https://shop.test/join', controls: [control({ id: 'da', name: 'email', label: 'Email address' }), submit({ id: 'ds', label: 'Join' })] });
    expect(planCabinPage(model([c, d])).blocks.filter((block) => block.kind === 'form')).toEqual([c, d]);
  });

  it('does not collapse forms merely because their visible fields repeat when hidden submitted state differs', () => {
    const first = duplicateSearch('first', {}, {});
    first.controls.push(control({ id: 'h1', type: 'hidden', visible: false, name: 'csrf', value: 'token-one', label: 'csrf' }));
    const second = duplicateSearch('second', {}, {});
    second.controls.push(control({ id: 'h2', type: 'hidden', visible: false, name: 'csrf', value: 'token-two', label: 'csrf' }));
    const plan = planCabinPage(model([first, second]));
    expect(plan.blocks.filter((block) => block.kind === 'form')).toEqual([first, second]);
    expect(diagnostic(plan, 'drop', 'form')).toHaveLength(0);
  });

  it('does not collapse forms when hidden field names, visible values, checked state, selections, or actions differ', () => {
    const base = duplicateSearch('base', {}, {});
    const visibleValue = duplicateSearch('visible-value', {}, { value: 'already typed' });
    const checked = duplicateSearch('checked', {}, {});
    checked.controls.push(control({ id: 'cb', type: 'checkbox', name: 'inStock', label: 'In stock', value: 'yes', checked: true }));
    const checkedFalse = duplicateSearch('checked-false', {}, {});
    checkedFalse.controls.push(control({ id: 'cf', type: 'checkbox', name: 'inStock', label: 'In stock', value: 'yes', checked: false }));
    const selectA = duplicateSearch('select-a', {}, {});
    selectA.controls.push(control({ id: 'sa', tag: 'select', type: 'select-one', name: 'dept', label: 'Department', value: 'a', options: [{ value: 'a', label: 'A', selected: true, disabled: false }, { value: 'b', label: 'B', selected: false, disabled: false }] }));
    const selectB = duplicateSearch('select-b', {}, {});
    selectB.controls.push(control({ id: 'sb', tag: 'select', type: 'select-one', name: 'dept', label: 'Department', value: 'b', options: [{ value: 'a', label: 'A', selected: false, disabled: false }, { value: 'b', label: 'B', selected: true, disabled: false }] }));
    const actionB = duplicateSearch('action-b', { action: 'https://shop.test/search?from=footer' }, {});
    const methodB = duplicateSearch('method-b', { method: 'post' }, {});
    const candidates = [base, visibleValue, checked, checkedFalse, selectA, selectB, actionB, methodB];
    const plan = planCabinPage(model(candidates));
    expect(plan.blocks.filter((block) => block.kind === 'form')).toEqual(candidates);
    const hiddenName = duplicateSearch('hidden-name', {}, {});
    hiddenName.controls.push(control({ id: 'hna', type: 'hidden', visible: false, name: 'page', value: '1', label: 'hidden' }));
    const hiddenValue = duplicateSearch('hidden-value', {}, {});
    hiddenValue.controls.push(control({ id: 'hva', type: 'hidden', visible: false, name: 'page', value: '2', label: 'hidden' }));
    const hiddenPlan = planCabinPage(model([hiddenName, hiddenValue]));
    expect(hiddenPlan.blocks.filter((block) => block.kind === 'form')).toHaveLength(2);
  });

  it('does not collapse distinct forms that repeat an id, and does collapse exact repeats despite different control ids', () => {
    const first = form({ id: 'same', label: 'Join', action: 'https://shop.test/join', controls: [control({ id: 'a1', name: 'email', label: 'Email' }), submit({ id: 'a2', label: 'Join' })] });
    const second = form({ id: 'same', label: 'Join', action: 'https://shop.test/other', controls: [control({ id: 'b1', name: 'email', label: 'Email' }), submit({ id: 'b2', label: 'Join' })] });
    const exact = form({ id: 'other-id', label: 'Join', action: 'https://shop.test/join', controls: [control({ id: 'c1', name: 'email', label: 'Email' }), submit({ id: 'c2', label: 'Join' })] });
    const plan = planCabinPage(model([first, second, exact]));
    expect(plan.blocks.filter((block) => block.kind === 'form')).toEqual([first, second]);
    expect(diagnostic(plan, 'drop', 'form')[0].reason).toContain('block 0');
  });

  it('keeps forms with different roles, fieldsets, and submitter overrides distinct', () => {
    const mk = (id: string, over: Partial<FormBlock> = {}, controlOver: Partial<FormControl> = {}) => form({ id, label: 'Go', action: 'https://shop.test/go', role: 'form', controls: [control({ id: `${id}-x`, name: 'q', label: 'Query' }), submit({ id: `${id}-s`, label: 'Go', ...controlOver })], ...over });
    const variants = [mk('role-a'), mk('role-b', { role: 'search' }), mk('field-a', { fieldsets: [{ id: 'f1', legend: 'One', disabled: false }] }), mk('field-b', { fieldsets: [{ id: 'f2', legend: 'Two', disabled: false }] }), mk('over-b', {}, { formAction: 'https://shop.test/other' })];
    const plan = planCabinPage(model(variants));
    expect(new Set(plan.blocks.filter((block) => block.kind === 'form').map((block) => (block as FormBlock).id))).toEqual(new Set(variants.map((variant) => variant.id)));
    // over-a is an exact repeat of role-a aside from control ids, so it collapses.
    const withRepeat = planCabinPage(model([...variants.slice(0, 1), mk('over-a'), ...variants.slice(1)]));
    expect(withRepeat.blocks.filter((block) => block.kind === 'form')).toHaveLength(variants.length);
  });

  it('handles exact duplicate forms with malformed and blank actions deterministically, including non-HTTP actions', () => {
    const a = form({ id: 'a', label: 'Go', action: 'not a url %', controls: [submit({ id: 'as', label: 'Go' })] });
    const b = form({ id: 'b', label: 'Go', action: 'not a url %', controls: [submit({ id: 'bs', label: 'Go' })] });
    const blankA = form({ id: 'blank-a', label: 'Go', action: '', controls: [control({ id: 'bax', name: 'q', label: 'Query' }), submit({ id: 'bas', label: 'Go' })] });
    const blankB = form({ id: 'blank-b', label: 'Go', action: '', controls: [control({ id: 'bbx', name: 'q', label: 'Query' }), submit({ id: 'bbs', label: 'Go' })] });
    const mailA = form({ id: 'mail-a', label: 'Go', action: 'mailto:help@shop.test', controls: [submit({ id: 'mas', label: 'Go' })] });
    const mailB = form({ id: 'mail-b', label: 'Go', action: 'mailto:help@shop.test', controls: [submit({ id: 'mbs', label: 'Go' })] });
    const plan = planCabinPage(model([a, b, blankA, blankB, mailA, mailB]));
    expect(new Set(plan.blocks.filter((block) => block.kind === 'form').map((block) => (block as FormBlock).id))).toEqual(new Set(['a', 'blank-a', 'mail-a']));
    expect(plan.search?.id).toBe('blank-a'); // q is search-field evidence; the blank action alone would not qualify
    expect(plan.blocks[0]).toBe(blankA); // no competing POST, so the only search is hoisted even here
    expect(diagnostic(plan, 'drop', 'form')).toHaveLength(3);
  });

  it('compares duplicate controls after sorting and includes inline behaviour in identity', () => {
    const a = form({ id: 'ha', label: 'Join', action: 'https://shop.test/join', controls: [control({ id: 'a2', name: 'b', label: 'B' }), control({ id: 'a1', name: 'a', label: 'A' }), submit({ id: 'as', label: 'Join' })], inlineHandlers: [{ event: 'submit', element: 'form', scope: 'form' }] });
    const reordered = form({ id: 'hb', label: 'Join', action: 'https://shop.test/join', controls: [control({ id: 'b1', name: 'a', label: 'A' }), submit({ id: 'bs', label: 'Join' }), control({ id: 'b2', name: 'b', label: 'B' })], inlineHandlers: [{ event: 'submit', element: 'form', scope: 'form' }] });
    const otherBehaviour = form({ id: 'hc', label: 'Join', action: 'https://shop.test/join', controls: [control({ id: 'c2', name: 'b', label: 'B' }), control({ id: 'c1', name: 'a', label: 'A' }), submit({ id: 'cs', label: 'Join' })], inlineHandlers: [{ event: 'click', element: 'form', scope: 'form' }] });
    const plan = planCabinPage(model([a, reordered, otherBehaviour]));
    expect(plan.blocks.filter((block) => block.kind === 'form')).toEqual([a, otherBehaviour]);
  });
});

describe('site search identification, preference, hoisting, and podium', () => {
  const GET = (id: string, over: Partial<FormBlock> = {}, controls?: FormControl[]) => form({ id, label: 'Form', action: 'https://shop.test/search', method: 'get', controls: controls ?? [searchControl({ id: `${id}-q`, type: 'text', name: 'plain', label: 'Keywords' }), submit({ id: `${id}-s`, label: 'Go' })], ...over });

  it('requires a useful text query and submitter, not merely an action=/search URL', () => {
    const actionOnly = GET('action-only');
    const plan = planCabinPage(model([actionOnly]));
    expect(plan.search).toBeNull();
    expect(plan.primary).toBeNull();
    expect(plan.blocks).toContain(actionOnly);
    // Same form with search role is a site search and takes a GET podium.
    const roled = GET('roled', { role: 'search' });
    const withRole = planCabinPage(model([roled]));
    expect(withRole.search).toBe(roled);
    expect(withRole.primary).toBe(roled);
    expect(withRole.primarySearch).toBe(true);
    expect(diagnostic(withRole, 'podium')[0].reason).toContain('GET search form');
  });

  it.each([
    ['input type search', [searchControl({ id: 'ti', type: 'search', name: 'plain', label: 'Keywords' }), submit({ id: 'ts', label: 'Go' })]],
    ['recognised query name', [control({ id: 'ni', type: 'text', name: 'q', label: 'Keywords' }), submit({ id: 'ns', label: 'Go' })]],
    ['search label', [control({ id: 'li', type: 'text', name: 'plain', label: 'Search' }), submit({ id: 'ls', label: 'Go' })]],
    ['submitter label', [control({ id: 'si', type: 'text', name: 'plain', label: 'Keywords' }), submit({ id: 'ss', label: 'Search' })]],
    ['hidden Special:Search', [control({ id: 'hi', type: 'text', name: 'plain', label: 'Keywords' }), control({ id: 'hh', type: 'hidden', visible: false, name: 'title', value: 'Special:Search', label: 'title' }), submit({ id: 'hs', label: 'Go' })]],
    ['textarea query', [control({ id: 'ta', tag: 'textarea', type: 'textarea', name: 'plain', label: 'Search terms' }), submit({ id: 'tas', label: 'Go' })]],
  ])('recognises search evidence from %s', (_name, controls) => {
    const f = GET(`evidence-${_name}`, { label: 'Find things' }, controls);
    const plan = planCabinPage(model([f]));
    expect(plan.search).toBe(f);
    expect(plan.primary).toBe(f);
  });

  it.each([
    ['hidden query', searchControl({ id: 'hid', visible: false, type: 'hidden' })],
    ['disabled query', searchControl({ id: 'dis', disabled: true })],
    ['read-only query', searchControl({ id: 'ro', readOnly: true })],
    ['checkbox query', control({ id: 'chk', type: 'checkbox', name: 'q', label: 'Search', value: 'yes' })],
  ])('rejects %s as not a useful query control', (_name, query) => {
    const f = GET(`bad-query-${_name}`, { role: 'search' }, [query, submit({ id: `bad-${_name}`, label: 'Search' })]);
    const plan = planCabinPage(model([f]));
    expect(plan.search).toBeNull();
    expect(plan.primary).toBeNull();
    expect(plan.blocks).toContain(f);
  });

  it.each([
    ['disabled submitter', submit({ id: 'disabled-submit', disabled: true, label: 'Search' })],
    ['hidden submitter', submit({ id: 'hidden-submit', visible: false, label: 'Search' })],
    ['plain button rather than submitter', control({ id: 'plain-button', tag: 'button', type: 'button', buttonType: 'button', label: 'Search' })],
  ])('rejects %s as not a usable submitter', (_name, button) => {
    const f = GET(`bad-submit-${_name}`, { role: 'search' }, [searchControl({ id: `q-${_name}` }), button]);
    const plan = planCabinPage(model([f]));
    expect(plan.search).toBeNull();
    expect(plan.primary).toBeNull();
  });

  it('accepts input submit controls and button tags without an explicit buttonType as submitters', () => {
    const inputSubmit = control({ id: 'input-submit', tag: 'input', type: 'submit', buttonType: undefined, label: 'Search', value: 'Search' });
    const buttonTag = control({ id: 'button-tag', tag: 'button', type: 'button', buttonType: undefined, label: 'Search', value: '' });
    for (const button of [inputSubmit, buttonTag]) {
      const f = GET(`submitter-${button.id}`, { role: 'search' }, [searchControl({ id: `sq-${button.id}` }), button]);
      expect(planCabinPage(model([f])).search).toBe(f);
    }
  });

  it('prefers an explicit search role over an earlier search input, and a search input over a label-only search', () => {
    const labelOnly = GET('label-only', { label: 'Search' }, [control({ id: 'lo-q', type: 'text', name: 'plain', label: 'Keywords' }), submit({ id: 'lo-s', label: 'Go' })]);
    const typeSearch = GET('type-search', { label: 'Find' }, [searchControl({ id: 'ty-q', type: 'search', name: 'plain', label: 'Keywords' }), submit({ id: 'ty-s', label: 'Go' })]);
    const roleSearch = GET('role-search', { label: 'Find', role: 'search' }, [control({ id: 'ro-q', type: 'text', name: 'plain', label: 'Keywords' }), submit({ id: 'ro-s', label: 'Go' })]);
    expect(planCabinPage(model([labelOnly, typeSearch])).search).toBe(typeSearch);
    expect(planCabinPage(model([typeSearch, roleSearch])).search).toBe(roleSearch);
    expect(planCabinPage(model([roleSearch, typeSearch])).search).toBe(roleSearch); // role wins even if later
    expect(planCabinPage(model([typeSearch, labelOnly])).search).toBe(typeSearch);
  });

  it('keeps document order among searches of the same preference tier', () => {
    const first = GET('same-first', { role: 'search' });
    const second = GET('same-second', { role: 'search' });
    // Same action/fields would collapse as duplicates, so vary the action to keep both.
    second.action = 'https://shop.test/other-search';
    expect(planCabinPage(model([first, second])).search).toBe(first);
    expect(planCabinPage(model([second, first])).search).toBe(second);
  });

  it('hoists a buried GET search to the front without duplicating it, and podiums it', () => {
    const buried = GET('buried', { role: 'search', label: 'Search the site' });
    const blocks = [heading(1, run('Welcome to our very large grocery store')), para(run('A first paragraph with enough ordinary content.')), list({ text: 'Apples' }, { text: 'Bread' }), para(run('A third paragraph with enough ordinary content.')), heading(2, run('Featured products')), list({ text: 'Milk' }, { text: 'Eggs' }), buried, para(run('Trailing prose with enough ordinary content.'))];
    const plan = planCabinPage(model(blocks));
    expect(plan.blocks[0]).toBe(buried);
    expect(plan.blocks.filter((block) => block === buried)).toHaveLength(1);
    expect(plan.blocks).toHaveLength(blocks.length);
    expect(plan.search).toBe(buried);
    expect(plan.primary).toBe(buried);
    expect(plan.primarySearch).toBe(true);
    const hoist = diagnostic(plan, 'hoist', 'search');
    expect(hoist).toHaveLength(1);
    expect(hoist[0].reason).toContain('display block 6');
    expect(hoist[0].reason).toContain('original block 6');
    expect(JSON.parse(JSON.stringify(plan.diagnostics))).toHaveLength(plan.diagnostics.length);
  });

  it('hoists an early GET search when there is no competing POST task, but keeps it when already first', () => {
    const early = GET('early', { role: 'search' });
    const first = planCabinPage(model([early]));
    expect(first.blocks[0]).toBe(early);
    expect(diagnostic(first, 'keep', 'search')[0].reason).toContain('already the first');
    const second = GET('second-early', { role: 'search' });
    const plan = planCabinPage(model([para(run('Short intro')), second]));
    expect(plan.blocks[0]).toBe(second);
    expect(diagnostic(plan, 'hoist', 'search')[0].reason).toContain('no higher-priority');
  });

  it('preserves a supported POST product podium while hoisting buried search, and preserves early wall placement with a priority POST', () => {
    const search = GET('search-with-add', { role: 'search' });
    const add = form({ id: 'add', label: 'Add to Basket', method: 'post', action: 'https://shop.test/basket/add', controls: [control({ id: 'qty', type: 'number', name: 'quantity', label: 'Quantity', value: '1' }), submit({ id: 'addbtn', label: 'Add to Basket' })] });
    const buriedBlocks = [para(run('Intro one with plenty of words.')), para(run('Intro two with plenty of words.')), para(run('Intro three with plenty of words.')), para(run('Intro four with plenty of words.')), para(run('Intro five with plenty of words.')), para(run('Intro six with plenty of words.')), search, add];
    const buried = planCabinPage(model(buriedBlocks));
    expect(buried.primary).toBe(add);
    expect(buried.primarySearch).toBe(false);
    expect(buried.blocks[0]).toBe(search); // search is hoisted, but stays in blocks until podium removal
    expect(buried.blocks).toContain(add);
    expect(diagnostic(buried, 'podium')[0].reason).toContain('may be hoisted');
    expect(diagnostic(buried, 'hoist', 'search')[0].reason).toContain('behind');
    const early = planCabinPage(model([add, search]));
    expect(early.primary).toBe(add);
    expect(early.blocks[0]).toBe(add); // already within first six, priority POST wall preserved
    expect(diagnostic(early, 'keep', 'search')[0].reason).toContain('remains the priority podium');
  });

  it('preserves a POST contact podium and search hoist contract for contact forms', () => {
    const search = GET('contact-search', { role: 'search' });
    const contact = form({ id: 'contact', label: 'Contact us', method: 'post', action: 'https://shop.test/contact', controls: [control({ id: 'msg', tag: 'textarea', type: 'textarea', name: 'message', label: 'Message' }), submit({ id: 'send', label: 'Send' })] });
    const blocks = [...Array.from({ length: 7 }, (_, i) => para(run(`Paragraph ${i} with enough ordinary words to be content.`))), search, contact];
    const plan = planCabinPage(model(blocks));
    expect(plan.primary).toBe(contact);
    expect(plan.blocks[0]).toBe(search);
    expect(diagnostic(plan, 'hoist', 'search')).toHaveLength(1);
  });

  it('lets a single POST search take the podium and reports primarySearch, even without a product POST', () => {
    const search = GET('post-search', { method: 'post', role: 'search', action: 'https://shop.test/search' });
    const plan = planCabinPage(model([search]));
    expect(plan.primary).toBe(search);
    expect(plan.primarySearch).toBe(true);
    expect(diagnostic(plan, 'podium')[0].reason).toContain('only supported POST form');
  });

  it('falls back to preferred search when multiple POSTs mean no single-POST primary', () => {
    const search = GET('multi-search', { method: 'post', role: 'search', action: 'https://shop.test/search' });
    const add = form({ id: 'multi-add', label: 'Add', method: 'post', action: 'https://shop.test/add', controls: [submit({ id: 'multi-add-s', label: 'Add to Basket' })] });
    const contact = form({ id: 'multi-contact', label: 'Contact', method: 'post', action: 'https://shop.test/contact', controls: [submit({ id: 'multi-contact-s', label: 'Send' })] });
    const plan = planCabinPage(model([add, contact, search]));
    expect(plan.primary).toBe(search);
    expect(plan.primarySearch).toBe(true);
    expect(diagnostic(plan, 'podium')[0].reason).toContain('no supported single usable POST podium form');
  });

  it('can podium a search on results pages with other filter forms, while leaving the filters on the wall', () => {
    const search = GET('results-search', { role: 'search', label: 'Refine search' });
    const filter = form({ id: 'results-filter', label: 'Filter', action: 'https://shop.test/search', controls: [control({ id: 'rf-cb', type: 'checkbox', name: 'inStock', label: 'In stock', value: 'yes' }), submit({ id: 'rf-s', label: 'Apply' })] });
    const plan = planCabinPage(model([search, filter]));
    expect(plan.search).toBe(search);
    expect(plan.primary).toBe(search);
    expect(plan.blocks).toContain(filter);
  });

  it('does not podium any search when multiple POSTs but no eligible search, and explains multiple POSTs', () => {
    const a = form({ id: 'mp-a', label: 'Add', method: 'post', action: 'https://shop.test/add', controls: [submit({ id: 'mp-as', label: 'Add' })] });
    const b = form({ id: 'mp-b', label: 'Contact', method: 'post', action: 'https://shop.test/contact', controls: [submit({ id: 'mp-bs', label: 'Send' })] });
    const plan = planCabinPage(model([a, b]));
    expect(plan.primary).toBeNull();
    expect(plan.search).toBeNull();
    expect(diagnostic(plan, 'review', 'podium')[0].reason).toContain('2 supported POST forms');
  });

  it('explains a page with no forms at all', () => {
    const plan = planCabinPage(model([para(run('Ordinary content with enough words to stay.'))]));
    expect(plan.search).toBeNull();
    expect(plan.primary).toBeNull();
    expect(diagnostic(plan, 'review', 'podium')[0].reason).toContain('no supported form');
  });

  it('explains a page whose only form has no usable submitter', () => {
    const disabled = form({ id: 'disabled-only', label: 'Contact', method: 'post', action: 'https://shop.test/contact', controls: [control({ id: 'do-msg', tag: 'textarea', type: 'textarea', name: 'message', label: 'Message' }), submit({ id: 'do-sub', label: 'Send', disabled: true })] });
    const plan = planCabinPage(model([disabled]));
    expect(plan.primary).toBeNull();
    expect(diagnostic(plan, 'review', 'podium')[0].reason).toContain('no preferred usable site search');
  });

  it('uses a supported POST form even when it is a non-search task and search is absent, preserving submit identity', () => {
    const add = form({ id: 'only-add', label: 'Add', method: 'post', action: 'https://shop.test/basket/add', controls: [submit({ id: 'oa-s', label: 'Add to Basket' })] });
    const plan = planCabinPage(model([add]));
    expect(plan.primary).toBe(add);
    expect(plan.blocks[0]).toBe(add);
    expect(plan.primarySearch).toBe(false);
  });
});

describe('content link validity and basket/search semantics', () => {
  it('unlinks invalid inline links while keeping their words, preserving valid links and mixed prose', () => {
    const p = para(
      run('Read our '),
      run('delivery guide', 'https://shop.test/delivery'),
      run(', then '),
      run('check out', 'https://shop.test/checkout'),
      run(' or '),
      run('sign in', 'https://shop.test/login'),
      run(' before browsing the '),
      run('Basket', 'https://shop.test/basket'),
      run(' and '),
      run('Cart', 'https://shop.test/cart'),
      run('.'),
    );
    p.background = '#eeeeee';
    p.marginBottomPx = 11;
    const plan = planCabinPage(model([p]));
    const out = plan.blocks[0] as ParagraphBlock;
    expect(out).not.toBe(p);
    expect(out.background).toBe('#eeeeee');
    expect(out.marginBottomPx).toBe(11);
    const links = Object.fromEntries(out.runs.map((r) => [r.text, r.href]));
    expect(links['delivery guide']).toBe('https://shop.test/delivery');
    expect(links['check out']).toBeUndefined();
    expect(links['sign in']).toBeUndefined();
    expect(links['Basket']).toBe('https://shop.test/basket');
    expect(links['Cart']).toBe('https://shop.test/cart');
    expect(out.runs.map((r) => r.text).join('')).toBe(p.runs.map((r) => r.text).join(''));
    expect(diagnostic(plan, 'unlink', 'content')).toHaveLength(1);
    expect(diagnostic(plan, 'unlink', 'content')[0].reason).toContain('checkout');
  });

  it('judges split runs of one inline link by their combined label', () => {
    const p = para(run('Check', 'https://shop.test/checkout'), run('out', 'https://shop.test/checkout'), run(' now'));
    const plan = planCabinPage(model([p]));
    const out = plan.blocks[0] as ParagraphBlock;
    expect(out.runs.every((r) => r.href === undefined)).toBe(true);
    expect(diagnostic(plan, 'unlink', 'content')[0].reason).toContain('checkout');
  });

  it('keeps inline link occurrences separated by ordinary text as separate judgments', () => {
    const p = para(run('Product details', 'https://shop.test/product'), run(' then '), run('checkout', 'https://shop.test/checkout'));
    const plan = planCabinPage(model([p]));
    const out = plan.blocks[0] as ParagraphBlock;
    expect(out.runs[0].href).toBe('https://shop.test/product');
    expect(out.runs[2].href).toBeUndefined();
  });

  it('keeps search links and drops add-to-basket, file, feed, and unreadable links', () => {
    const p = para(
      run('Search results', 'https://shop.test/search?q=tea'), run(' '),
      run('Add to Basket', 'https://shop.test/add-to-basket?id=1'), run(' '),
      run('PDF guide', 'https://shop.test/guide.pdf'), run(' '),
      run('RSS', 'https://shop.test/feed'), run(' '),
      run('Broken', 'http://['), run(' '),
      run('Products', 'https://shop.test/products'),
    );
    const plan = planCabinPage(model([p]));
    const out = plan.blocks[0] as ParagraphBlock;
    expect(out.runs[0].href).toContain('/search');
    for (const index of [2, 4, 6, 8]) expect(out.runs[index].href).toBeUndefined();
    expect(out.runs[10].href).toBe('https://shop.test/products');
  });

  it('drops a block consisting only of low-value link runs, including headings and quotes', () => {
    const blocks = [
      para(run('Checkout', 'https://shop.test/checkout')),
      heading(2, run('Sign in', 'https://shop.test/login')),
      quote(run('Add to Cart', 'https://shop.test/products?add=1')),
      para(run('   ')), // empty handled later as a fragment, not a link block
    ];
    const plan = planCabinPage(model(blocks));
    expect(plan.blocks.map((b) => b.kind)).toEqual([]);
    expect(diagnostic(plan, 'drop', 'content').some((d) => d.reason.includes('low-value link runs'))).toBe(true);
    expect(diagnostic(plan, 'drop', 'content').some((d) => d.reason.includes('fragment'))).toBe(true);
  });

  it('drops action-only link grids, keeps basket/cart/search content grids, and trims mixed grids with diagnostics', () => {
    const actions = grid({ href: 'https://shop.test/login', label: 'Sign in' }, { href: 'https://shop.test/checkout', label: 'Checkout' }, { href: 'https://shop.test/products?add=1', label: 'Add to Cart' }, { href: 'https://shop.test/guide.pdf', label: 'Guide' });
    const mixed = grid({ href: 'https://shop.test/products', label: 'Products' }, { href: 'https://shop.test/basket', label: 'Basket' }, { href: 'https://shop.test/cart', label: 'Cart' }, { href: 'https://shop.test/search', label: 'Search' }, { href: 'https://shop.test/checkout', label: 'Checkout' }, { href: 'https://shop.test/login', label: 'Sign in' });
    const empty: LinkGridBlock = { kind: 'links', items: [] };
    const plan = planCabinPage(model([actions, mixed, empty]));
    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0]).toMatchObject({ kind: 'links', items: [{ label: 'Products' }, { label: 'Basket' }, { label: 'Cart' }, { label: 'Search' }] });
    const drops = diagnostic(plan, 'drop', 'content');
    expect(drops.some((d) => d.reason.includes('every one of its 4'))).toBe(true);
    expect(drops.some((d) => d.reason.includes('Trimmed links grid'))).toBe(true);
    expect(drops.some((d) => d.reason.includes('no links'))).toBe(true);
  });

  it('keeps LinkCard extra fields on retained grid links while dropping invalid items', () => {
    const g: LinkGridBlock = { kind: 'links', items: [
      { href: 'https://shop.test/products', label: 'Products', detail: 'Browse products', description: 'All our products', imageSrc: '/p.png', group: 'Shop', current: true },
      { href: 'https://shop.test/checkout', label: 'Checkout', detail: 'Pay' },
    ] };
    const plan = planCabinPage(model([g]));
    expect((plan.blocks[0] as LinkGridBlock).items).toEqual([g.items[0]]);
  });

  it('preserves anonymous default for account links but keeps them on personalised pages, while checkout/add/files stay low-value', () => {
    const accounts = grid({ href: 'https://shop.test/login', label: 'Sign in' }, { href: 'https://shop.test/account', label: 'My account' }, { href: 'https://shop.test/orders', label: 'Your orders' });
    const anonymous = planCabinPage(model([accounts]));
    expect(anonymous.blocks).toHaveLength(0);
    const personal = planCabinPage(model([accounts], [], true));
    expect((personal.blocks[0] as LinkGridBlock).items.map((i) => i.label)).toEqual(['Sign in', 'My account', 'Your orders']);
    const stillInvalid = grid({ href: 'https://shop.test/checkout', label: 'Checkout' }, { href: 'https://shop.test/add-to-basket?id=1', label: 'Add to Basket' }, { href: 'https://shop.test/feed', label: 'RSS' });
    const personalInvalid = planCabinPage(model([stillInvalid], [], true));
    expect(personalInvalid.blocks).toHaveLength(0);
  });

  it('keeps Basket/Cart views in lists and definitions while unlinking invalid action links and dropping all-invalid lists', () => {
    const l: ListBlock = { kind: 'list', ordered: true, markers: true, markerType: 'decimal', start: 3, marginTopPx: 9, items: [
      { runs: [run('Products', 'https://shop.test/products')], children: [list({ text: 'Nested Checkout', href: 'https://shop.test/checkout' })] },
      { runs: [run('Basket', 'https://shop.test/basket'), run(' and '), run('Checkout', 'https://shop.test/checkout')], children: [] },
    ] };
    const plan = planCabinPage(model([l]));
    const out = plan.blocks[0] as ListBlock;
    expect(out).not.toBe(l);
    expect(out.ordered).toBe(true);
    expect(out.markerType).toBe('decimal');
    expect(out.start).toBe(3);
    expect(out.marginTopPx).toBe(9);
    expect(out.items[0].runs[0].href).toBe('https://shop.test/products');
    expect(out.items[0].children[0].items[0].runs[0].href).toBeUndefined();
    expect(out.items[1].runs[0].href).toBe('https://shop.test/basket');
    expect(out.items[1].runs[2].href).toBeUndefined();
    const onlyInvalid = list({ text: 'Checkout', href: 'https://shop.test/checkout' }, { text: 'Sign in', href: 'https://shop.test/login' });
    const dropped = planCabinPage(model([onlyInvalid]));
    expect(dropped.blocks).toHaveLength(0);
  });

  it('filters definitions with term and detail links, cloning only when links change', () => {
    const d: Block = { kind: 'definitions', marginBottomPx: 13, entries: [
      { term: [run('Products', 'https://shop.test/products')], details: [[run('Checkout', 'https://shop.test/checkout'), run(' details')]] },
      { term: [run('Plain term')], details: [[run('Plain detail')]] },
    ] };
    const plan = planCabinPage(model([d]));
    const out = plan.blocks[0] as Extract<Block, { kind: 'definitions' }>;
    expect(out.marginBottomPx).toBe(13);
    expect(out.entries[0].term[0].href).toBe('https://shop.test/products');
    expect(out.entries[0].details[0][0].href).toBeUndefined();
    expect(out.entries[1]).toBe((d as Extract<Block, { kind: 'definitions' }>).entries[1]);
    const onlyInvalid: Block = { kind: 'definitions', entries: [{ term: [run('Checkout', 'https://shop.test/checkout')], details: [[run('Sign in', 'https://shop.test/login')]] }] };
    expect(planCabinPage(model([onlyInvalid])).blocks).toHaveLength(0);
  });

  it('filters tables including captions, cells, and row headers, cloning only changed rows', () => {
    const t: Block = { kind: 'table', caption: [run('Prices and '), run('checkout', 'https://shop.test/checkout')], ruleColor: '#123123', rows: [
      { header: true, cells: [[run('Product')], [run('Sign in', 'https://shop.test/login')]], cellStyles: [{ align: 'left', rowHeader: true }, { align: 'right' }] },
      { header: false, cells: [[run('Tea')], [run('£2', 'https://shop.test/tea')]] },
    ] };
    const plan = planCabinPage(model([t]));
    const out = plan.blocks[0] as Extract<Block, { kind: 'table' }>;
    expect(out.ruleColor).toBe('#123123');
    expect(out.caption?.map((r) => [r.text, r.href])).toEqual([['Prices and ', undefined], ['checkout', undefined]]);
    expect(out.rows[0].cells[1][0].href).toBeUndefined();
    expect(out.rows[0].cellStyles).toEqual((t as Extract<Block, { kind: 'table' }>).rows[0].cellStyles);
    expect(out.rows[1]).toBe((t as Extract<Block, { kind: 'table' }>).rows[1]);
    const noCaption: Block = { kind: 'table', rows: [{ header: false, cells: [[run('Checkout', 'https://shop.test/checkout')]] }] };
    expect(planCabinPage(model([noCaption])).blocks).toHaveLength(0);
  });

  it('unlinks invalid image hrefs but keeps the image, and filters caption links without dropping visual content', () => {
    const image: Block = { kind: 'image', src: '/tea.png', alt: 'A cup of tea', widthPx: 400, heightPx: 300, href: 'https://shop.test/checkout', caption: [run('Buy: '), run('checkout', 'https://shop.test/checkout')] };
    const plan = planCabinPage(model([image]));
    const out = plan.blocks[0] as Extract<Block, { kind: 'image' }>;
    expect(out.href).toBeUndefined();
    expect(out.caption?.map((r) => [r.text, r.href])).toEqual([['Buy: ', undefined], ['checkout', undefined]]);
    expect(out.widthPx).toBe(400);
    expect(diagnostic(plan, 'unlink', 'content')).toHaveLength(1);
    const valid: Block = { kind: 'image', src: '/tea2.png', alt: 'A cup of tea', widthPx: 400, heightPx: 300, href: 'https://shop.test/tea', caption: [run('Tea')] };
    expect(planCabinPage(model([valid])).blocks[0]).toBe(valid); // untouched blocks keep identity
    const captionOnly: Block = { kind: 'image', src: '/tea3.png', alt: '', widthPx: 400, heightPx: 300, caption: [run('Sign in', 'https://shop.test/login')] };
    const cap = planCabinPage(model([captionOnly])).blocks[0] as Extract<Block, { kind: 'image' }>;
    expect(cap.caption?.[0].href).toBeUndefined(); // image remains even if every caption link is low-value
  });

  it('uses the image alt, caption, then href to judge its link and keeps Basket as a content destination', () => {
    const withAlt: Block = { kind: 'image', src: '/x.png', alt: 'Checkout', widthPx: 100, heightPx: 100, href: 'https://shop.test/products' };
    // The alt says checkout, so the link is judged by its accessible words and removed.
    expect((planCabinPage(model([withAlt])).blocks[0] as Extract<Block, { kind: 'image' }>).href).toBeUndefined();
    const caption: Block = { kind: 'image', src: '/y.png', alt: '', widthPx: 100, heightPx: 100, href: 'https://shop.test/checkout', caption: [run('Basket')] };
    // Caption words are used when alt is absent.
    expect((planCabinPage(model([caption])).blocks[0] as Extract<Block, { kind: 'image' }>).href).toBeUndefined(); // checkout path still low-value
  });

  it('keeps code and rule blocks untouched because they carry no actionable link runs', () => {
    const code: Block = { kind: 'code', text: 'Checkout https://shop.test/checkout', style };
    const rule: Block = { kind: 'rule', color: '#000000' };
    const plan = planCabinPage(model([code, rule]));
    expect(plan.blocks).toEqual([code, rule]);
    expect(plan.blocks[0]).toBe(code);
    expect(plan.blocks[1]).toBe(rule);
  });

  it('keeps grid links that point to Basket/Cart even when labelled as basket views, but drops add-to-basket mutations', () => {
    const g = grid({ href: 'https://shop.test/basket', label: 'Basket' }, { href: 'https://shop.test/cart', label: 'Cart' }, { href: 'https://shop.test/add-to-cart?id=7', label: 'Add to Cart' }, { href: 'https://shop.test/basket/add', label: 'Add to Basket' });
    const plan = planCabinPage(model([g]));
    expect((plan.blocks[0] as LinkGridBlock).items.map((i) => i.label)).toEqual(['Basket', 'Cart']);
  });
});

describe('text fragments, conservative keeps, and diagnostics', () => {
  it('drops empty paragraphs and generic interface fragments while keeping headings and meaningful short content', () => {
    const blocks = [
      heading(1, run('Close')), // structural heading retained
      para(run('Close')),
      para(run('×')),
      para(run('Menu')),
      para(run('Loading…')),
      para(run('Tea')), // meaningful short content
      quote(run('Menu')), // quotation retained as structure
      para(run('   ')), // empty
    ];
    const plan = planCabinPage(model(blocks));
    expect(plan.blocks.map((b) => [b.kind, (b as ParagraphBlock).runs?.map((r) => r.text).join('') ?? ''])).toEqual([
      ['heading', 'Close'],
      ['paragraph', 'Menu'],
      ['paragraph', 'Tea'],
      ['quote', 'Menu'],
    ]);
    const drop = diagnostic(plan, 'drop', 'content').find((d) => d.reason.includes('disconnected short'))!;
    expect(drop.reason).toContain('Close');
    expect(drop.reason).toContain('Loading');
    expect(drop.reason).not.toContain('Menu');
    const review = diagnostic(plan, 'review', 'content').find((d) => d.reason.includes('Kept'))!;
    expect(review.reason).toContain('Menu');
  });

  it('drops only the latter of consecutive duplicate Menu fragments, keeping the first for review', () => {
    const plan = planCabinPage(model([para(run('Menu')), para(run('Menu')), para(run('Search')), para(run('Search'))]));
    expect(plan.blocks.map((b) => (b as ParagraphBlock).runs.map((r) => r.text).join(''))).toEqual(['Menu', 'Search']);
    const drop = diagnostic(plan, 'drop', 'content').find((d) => d.reason.includes('disconnected short'))!;
    expect(drop.reason).toContain('repeats the consecutive short interface fragment');
    expect(drop.reason.match(/repeats the consecutive short interface fragment/g)).toHaveLength(2);
  });

  it('keeps numbers, prices, and stock fragments even when very short', () => {
    const blocks = [para(run('5')), para(run('£2')), para(run('$9')), para(run('€3')), para(run('In stock')), para(run('Out of stock')), para(run('Available')), para(run('Sold out'))];
    const plan = planCabinPage(model(blocks));
    expect(plan.blocks).toHaveLength(blocks.length);
    const review = diagnostic(plan, 'review', 'content').find((d) => d.reason.includes('Kept'))!;
    expect(review.reason).toContain('stock');
  });

  it('keeps repeated short prose and headings, but collapses interface chrome', () => {
    const blocks = [para(run('Tea')), para(run('Tea')), para(run('Hello there friend')), para(run('Tea')), heading(2, run('Menu')), heading(2, run('Menu')), para(run('Loading…')), para(run('Menu')), para(run('Menu'))];
    const plan = planCabinPage(model(blocks));
    const paragraphs = plan.blocks.filter((b) => b.kind === 'paragraph').map((b) => (b as ParagraphBlock).runs.map((r) => r.text).join(''));
    expect(paragraphs).toEqual(['Tea', 'Tea', 'Hello there friend', 'Tea', 'Menu']);
    const headings = plan.blocks.filter((b) => b.kind === 'heading');
    expect(headings).toHaveLength(2); // headings kept even when repeated
    const drop = diagnostic(plan, 'drop', 'content').find((d) => d.reason.includes('disconnected short'))!;
    expect(drop.reason).toContain('repeats the consecutive short interface fragment');
  });

  it('resets duplicate-fragment detection across non-text blocks', () => {
    const blocks = [para(run('Hello')), list({ text: 'An intervening list with enough words' }), para(run('Hello'))];
    const plan = planCabinPage(model(blocks));
    expect(plan.blocks.filter((b) => b.kind === 'paragraph')).toHaveLength(2);
  });

  it('aggregates and caps fragment drop and review diagnostics deterministically', () => {
    const plan = planCabinPage(model([
      para(run('Loading…')), para(run('Loading…')), para(run('Loading…')), para(run('Loading…')), para(run('Loading…')), para(run('Loading…')),
      ...Array.from({ length: 5 }, (_, i) => para(run(`R${i}`))),
    ]));
    const drop = diagnostic(plan, 'drop', 'content').find((d) => d.reason.includes('disconnected short'))!;
    const review = diagnostic(plan, 'review', 'content').find((d) => d.reason.includes('Kept'))!;
    expect(drop.reason).toContain('and 3 more');
    expect(drop.subject).toBe('Text fragments');
    expect(review.reason).toContain('and 2 more');
    expect(review.subject).toBe('Text fragments');
  });

  it('retains an unsupported-form explanation note even though it is long prose, and does not fragment it', () => {
    const f = form({ id: 'note-form', label: 'Payment', method: 'post', action: 'https://shop.test/checkout', controls: [control({ id: 'card', name: 'cardnumber', label: 'Card number' })] });
    const plan = planCabinPage(model([f]));
    expect(plan.blocks).toHaveLength(1);
    expect(plan.blocks[0].kind).toBe('paragraph');
    expect(diagnostic(plan, 'review', 'content').some((d) => d.reason.includes('Kept'))).toBe(false);
  });

  it('handles a page consisting only of removable fragments without inventing a podium or summary', () => {
    const plan = planCabinPage(model([para(run('Close')), para(run('Loading…'))]));
    expect(plan.blocks).toHaveLength(0);
    expect(diagnostic(plan, 'review', 'content').some((d) => d.subject === 'Page content')).toBe(false);
    expect(diagnostic(plan, 'review', 'podium')).toHaveLength(1);
  });
});

describe('navigation doors, pagers, diversity, and overflow', () => {
  it('preserves flat navigation order and caps doors at eight with deterministic overflow', () => {
    const links = Array.from({ length: 10 }, (_, i) => nav(`https://shop.test/p${i}`, `Product ${i}`));
    const plan = planCabinPage(model([], links));
    expect(plan.nav).toEqual(links);
    expect(plan.doorLinks).toEqual(links.slice(0, 8));
    expect(plan.overflow).toEqual(links.slice(8));
    const door = diagnostic(plan, 'door', 'navigation')[0];
    expect(door.reason).toContain('8 of 10');
    expect(door.reason).toContain('Flat navigation');
    const overflow = diagnostic(plan, 'overflow', 'navigation')[0];
    expect(overflow.reason).toContain('2 eligible links');
    expect(overflow.reason).toContain('Product 8');
  });

  it('selects category-diverse doors by first of each group in first-appearance order, then additional rounds', () => {
    const links = [
      nav('https://shop.test/f1', 'Fruit', { group: 'Food' }),
      nav('https://shop.test/f2', 'Bread', { group: 'Food' }),
      nav('https://shop.test/f3', 'Milk', { group: 'Food' }),
      nav('https://shop.test/f4', 'Eggs', { group: 'Food' }),
      nav('https://shop.test/h1', 'Cleaner', { group: 'Household' }),
      nav('https://shop.test/h2', 'Soap', { group: 'Household' }),
      nav('https://shop.test/c1', 'Shirt', { group: 'Clothing' }),
      nav('https://shop.test/c2', 'Socks', { group: 'Clothing' }),
      nav('https://shop.test/f5', 'Cheese', { group: 'Food' }),
    ];
    const plan = planCabinPage(model([], links));
    expect(plan.nav.map((l) => l.label)).toEqual(['Fruit', 'Cleaner', 'Shirt', 'Bread', 'Soap', 'Socks', 'Milk', 'Eggs', 'Cheese']);
    expect(plan.doorLinks.map((l) => l.label)).toEqual(plan.nav.slice(0, 8).map((l) => l.label));
    expect(plan.overflow.map((l) => l.label)).toEqual(['Cheese']);
    const door = diagnostic(plan, 'door', 'navigation')[0];
    expect(door.reason).toContain('Category-diverse');
    expect(door.reason).toContain('Food ×5');
    expect(door.reason).toContain('Household ×2');
    expect(door.reason).toContain('Clothing ×2');
  });

  it('treats ungrouped links in a grouped menu as their own first-appearance category, and normalises group whitespace without merging case', () => {
    const links = [
      nav('https://shop.test/home', 'Home'), // ungrouped first
      nav('https://shop.test/f1', 'Fruit', { group: '  Food   ' }),
      nav('https://shop.test/f2', 'Bread', { group: 'Food' }), // normalised to same group as Fruit
      nav('https://shop.test/f3', 'Cake', { group: 'food' }), // distinct by case
      nav('https://shop.test/home2', 'Home two'),
    ];
    const plan = planCabinPage(model([], links));
    expect(plan.nav.map((l) => l.label)).toEqual(['Home', 'Fruit', 'Cake', 'Home two', 'Bread']);
    expect(diagnostic(plan, 'door', 'navigation')[0].reason).toContain('3 visible groups');
  });

  it('preserves order when every navigation link shares one group', () => {
    const links = [nav('https://shop.test/a', 'A', { group: 'Shop' }), nav('https://shop.test/b', 'B', { group: 'Shop' }), nav('https://shop.test/c', 'C', { group: 'Shop' })];
    const plan = planCabinPage(model([], links));
    expect(plan.nav).toEqual(links);
    expect(diagnostic(plan, 'door', 'navigation')[0].reason).toContain('single group');
  });

  it('drops invalid anonymous doors but keeps content destinations, search, and Basket/Cart views', () => {
    const links = [
      nav('https://shop.test/products', 'Products'),
      nav('https://shop.test/basket', 'Basket'),
      nav('https://shop.test/cart', 'Cart'),
      nav('https://shop.test/search', 'Search'),
      nav('https://shop.test/login', 'Sign in'),
      nav('https://shop.test/account', 'My account'),
      nav('https://shop.test/checkout', 'Checkout'),
      nav('https://shop.test/add-to-basket?id=1', 'Add to Basket'),
      nav('https://shop.test/guide.pdf', 'Guide'),
      nav('https://shop.test/feed', 'RSS'),
      nav('http://[', 'Broken'),
    ];
    const plan = planCabinPage(model([], links));
    expect(plan.nav.map((l) => l.label)).toEqual(['Products', 'Basket', 'Cart', 'Search']);
    const drop = diagnostic(plan, 'drop', 'navigation')[0];
    expect(drop.reason).toContain('7 main-navigation');
    expect(drop.reason).toContain('account');
    expect(drop.reason).toContain('checkout');
  });

  it('keeps account doors on personalised pages while still dropping checkout, add actions, and files', () => {
    const links = [nav('https://shop.test/login', 'Sign in'), nav('https://shop.test/account', 'My account'), nav('https://shop.test/checkout', 'Checkout'), nav('https://shop.test/add-to-basket?id=1', 'Add to Basket'), nav('https://shop.test/feed', 'RSS')];
    const plan = planCabinPage(model([], links, true));
    expect(plan.nav.map((l) => l.label)).toEqual(['Sign in', 'My account']);
  });

  it('drops duplicate navigation links by trimmed href while keeping the first and reporting repeats', () => {
    const links = [nav('https://shop.test/products', 'Products'), nav('https://shop.test/products', 'All products'), nav('  https://shop.test/products  ', 'Products again'), nav('https://shop.test/other', 'Other')];
    const plan = planCabinPage(model([], links));
    expect(plan.nav.map((l) => l.label)).toEqual(['Products', 'Other']);
    const drop = diagnostic(plan, 'drop', 'navigation')[0];
    expect(drop.reason).toContain('duplicates');
    expect(drop.reason).toContain('All products');
  });

  it('gives pagers precedence over menu doors, normalises their labels, and excludes flanking previous/next from side doors', () => {
    const links = [
      ...Array.from({ length: 9 }, (_, i) => nav(`https://shop.test/p${i}`, `Product ${i}`)),
      pager('https://shop.test/first', 'First page', 'first'),
      pager('https://shop.test/random', 'Random', 'random'),
      pager('https://shop.test/prev', 'Previous page', 'prev'),
      pager('https://shop.test/next', 'Next page', 'next'),
      pager('https://shop.test/last', 'Latest', 'last'),
    ];
    const plan = planCabinPage(model([], links));
    expect(plan.doorLinks.slice(0, 3).map((l) => [l.label, l.pager])).toEqual([['First', 'first'], ['Random', 'random'], ['Latest', 'last']]);
    expect(plan.doorLinks.map((l) => l.label)).not.toContain('Previous');
    expect(plan.doorLinks.map((l) => l.label)).not.toContain('Next');
    expect(plan.doorLinks).toHaveLength(8);
    expect(plan.overflow.map((l) => l.label)).toEqual(['Product 5', 'Product 6', 'Product 7', 'Product 8']);
    expect(diagnostic(plan, 'door', 'navigation')[0].reason).toContain('Paging doors come first');
  });

  it('skips invalid pagers in favour of the next valid pager and reports extra pagers', () => {
    const links = [
      pager('https://shop.test/login', 'Sign in', 'first'), // invalid first, must not block valid later first
      pager('https://shop.test/first', 'First page', 'first'),
      pager('https://shop.test/first-2', 'Another first', 'first'),
      pager('https://shop.test/feed', 'Feed', 'random'),
      pager('https://shop.test/random', 'Random page', 'random'),
      pager('https://shop.test/next', 'Next page', 'next'),
    ];
    const plan = planCabinPage(model([], links));
    expect(plan.doorLinks.map((l) => [l.label, l.href])).toEqual([['First', 'https://shop.test/first'], ['Random', 'https://shop.test/random']]);
    const drop = diagnostic(plan, 'drop', 'navigation').find((d) => d.subject.includes('Pager') || d.subject.includes('Sign in'))!;
    expect(drop.reason).toContain('another first pager');
    expect(drop.reason).toContain('feed');
  });

  it('drops a pager with no pager kind and keeps remaining pagers untouched except label normalisation', () => {
    const links: LinkTarget[] = [{ href: 'https://shop.test/odd', label: 'Odd', role: 'pager' }, pager('https://shop.test/last', 'Newest', 'last')];
    const plan = planCabinPage(model([], links));
    expect(plan.doorLinks.map((l) => [l.label, l.href])).toEqual([['Latest', 'https://shop.test/last']]);
    expect(diagnostic(plan, 'drop', 'navigation')[0].reason).toContain('pager link has no pager kind');
  });

  it('deduplicates paging doors against main-navigation links, keeping pager precedence', () => {
    const links = [pager('https://shop.test/shared', 'First page', 'first'), nav('https://shop.test/shared', 'Shared'), nav('https://shop.test/other', 'Other')];
    const plan = planCabinPage(model([], links));
    expect(plan.doorLinks.map((l) => [l.label, l.href])).toEqual([['First', 'https://shop.test/shared'], ['Other', 'https://shop.test/other']]);
    expect(diagnostic(plan, 'drop', 'navigation').some((d) => d.reason.includes('between paging doors and the main menu'))).toBe(true);
  });

  it('reports navigation with no doors and empty overflow accurately', () => {
    const plan = planCabinPage(model([], [nav('https://shop.test/checkout', 'Checkout')]));
    expect(plan.nav).toEqual([]);
    expect(plan.doorLinks).toEqual([]);
    expect(plan.overflow).toEqual([]);
    const door = diagnostic(plan, 'review', 'navigation')[0];
    expect(door.reason).toContain('No eligible');
    expect(diagnostic(plan, 'overflow', 'navigation')).toHaveLength(0);
  });

  it('handles a page with no links at all as a navigation review decision', () => {
    const plan = planCabinPage(model([para(run('Substantive prose for the room with more than enough words.'))]));
    expect(plan.nav).toEqual([]);
    expect(plan.doorLinks).toEqual([]);
    expect(diagnostic(plan, 'review', 'navigation')).toHaveLength(1);
    expect(diagnostic(plan, 'door', 'navigation')).toHaveLength(0);
  });

  it('aggregates and caps overflow and navigation drop diagnostics for large Tesco-like menus', () => {
    const links = [
      ...Array.from({ length: 30 }, (_, i) => nav(`https://shop.test/${i < 15 ? 'food' : 'home'}/${i}`, `Item ${i}`, { group: i < 15 ? 'Food' : 'Home' })),
      ...Array.from({ length: 6 }, (_, i) => nav('https://shop.test/checkout', `Checkout ${i}`)),
    ];
    const plan = planCabinPage(model([], links));
    expect(plan.doorLinks).toHaveLength(8);
    expect(plan.overflow.length).toBeGreaterThan(20);
    const drop = diagnostic(plan, 'drop', 'navigation')[0];
    expect(drop.subject).toBe('Navigation links');
    expect(drop.reason).toContain('and 3 more');
    const overflow = diagnostic(plan, 'overflow', 'navigation')[0];
    expect(overflow.reason).toContain('and');
    expect(JSON.stringify(plan.diagnostics).length).toBeLessThan(12000);
  });

  it('keeps pager doors even when they duplicate each other by href across kinds by dropping the later one', () => {
    const links = [pager('https://shop.test/step', 'First page', 'first'), pager('https://shop.test/step', 'Latest', 'last')];
    const plan = planCabinPage(model([], links));
    expect(plan.doorLinks.map((l) => l.label)).toEqual(['First']);
    expect(diagnostic(plan, 'drop', 'navigation').some((d) => d.reason.includes('between paging doors'))).toBe(true);
  });
});

describe('Tesco-like mixed fixture and stable development diagnostics', () => {
  const tescoBlocks = (): Block[] => [
    heading(1, run('Thousands of products for your weekly shop')),
    para(run('Browse our groceries, household essentials, and clothing with delivery or collection.')),
    grid({ href: 'https://shop.test/account', label: 'My account' }, { href: 'https://shop.test/checkout', label: 'Checkout' }, { href: 'https://shop.test/products', label: 'Shop groceries' }, { href: 'https://shop.test/basket', label: 'Basket' }),
    para(run('Checkout', 'https://shop.test/checkout'), run(' securely, or visit your '), run('Basket', 'https://shop.test/basket'), run('.')),
    para(run('Close')),
    list({ text: 'Fresh fruit' }, { text: 'Bakery' }, { text: 'Checkout', href: 'https://shop.test/checkout' }),
    ...Array.from({ length: 7 }, (_, i) => para(run(`Product story ${i} with enough words to be substantive content.`))),
    form({ id: 'tesco-search', label: 'Search our store', role: 'search', action: 'https://shop.test/search', method: 'get', controls: [searchControl({ id: 'tesco-q', name: 'query', label: 'Search products' }), submit({ id: 'tesco-go', label: 'Search' })] }),
    form({ id: 'tesco-add', label: 'Add to Basket', method: 'post', action: 'https://shop.test/basket/add', controls: [control({ id: 'tesco-qty', type: 'number', name: 'quantity', label: 'Quantity', value: '1' }), submit({ id: 'tesco-addbtn', label: 'Add to Basket' })] }),
  ];

  it('combines huge menu diversity, buried GET search hoist, POST basket podium, link filtering, and fragments', () => {
    const links = [
      ...Array.from({ length: 18 }, (_, i) => nav(`https://shop.test/food/${i}`, `Food ${i}`, { group: 'Food' })),
      ...Array.from({ length: 18 }, (_, i) => nav(`https://shop.test/home/${i}`, `Home ${i}`, { group: 'Home' })),
      ...Array.from({ length: 18 }, (_, i) => nav(`https://shop.test/clothing/${i}`, `Clothing ${i}`, { group: 'Clothing' })),
      nav('https://shop.test/account', 'My account'),
      nav('https://shop.test/checkout', 'Checkout'),
    ];
    const plan = planCabinPage(model(tescoBlocks(), links));
    // Search is hoisted, but the single POST Add to Basket remains the podium.
    expect(plan.search?.id).toBe('tesco-search');
    expect(plan.blocks[0].kind).toBe('form');
    expect((plan.blocks[0] as FormBlock).id).toBe('tesco-search');
    expect(plan.primary?.id).toBe('tesco-add');
    expect(plan.primarySearch).toBe(false);
    // The duplicate grid keeps only content destinations; prose checkout is unlinked but basket survives.
    const linkGrid = plan.blocks.find((b): b is LinkGridBlock => b.kind === 'links')!;
    expect(linkGrid.items.map((i) => i.label)).toEqual(['Shop groceries', 'Basket']);
    const prose = plan.blocks.find((b): b is ParagraphBlock => b.kind === 'paragraph' && b.runs.some((r) => r.text === 'Checkout'))!;
    expect(prose.runs.find((r) => r.text === 'Checkout')?.href).toBeUndefined();
    expect(prose.runs.find((r) => r.text === 'Basket')?.href).toBe('https://shop.test/basket');
    // The Close fragment was dropped; heading/prose survive.
    expect(plan.blocks.some((b) => b.kind === 'paragraph' && b.runs.map((r) => r.text).join('') === 'Close')).toBe(false);
    // Large grouped menu gets category-diverse doors and a retained overflow board.
    expect(plan.doorLinks).toHaveLength(8);
    expect(new Set(plan.doorLinks.map((l) => l.group)).size).toBeGreaterThanOrEqual(3);
    expect(plan.overflow.length).toBeGreaterThan(30);
    expect(diagnostic(plan, 'overflow', 'navigation')).toHaveLength(1);
    expect(diagnostic(plan, 'door', 'navigation')[0].reason).toContain('Category-diverse');
    // Every primary/hoist/removal/filter decision is represented and ids are contiguous.
    expect(diagnostic(plan, 'hoist', 'search')).toHaveLength(1);
    expect(diagnostic(plan, 'podium')).toHaveLength(1);
    expect(diagnostic(plan, 'unlink', 'content').length).toBeGreaterThan(0);
    expect(diagnostic(plan, 'drop', 'navigation').length).toBeGreaterThan(0);
    expect(plan.diagnostics.map((d) => d.id)).toEqual(plan.diagnostics.map((_, i) => `d${i + 1}`));
  });

  it('returns deep-equal deterministic plans for identical models and survives JSON round trip', () => {
    const one = model(tescoBlocks(), [nav('https://shop.test/f', 'Food', { group: 'Food' }), nav('https://shop.test/h', 'Home', { group: 'Home' }), nav('https://shop.test/checkout', 'Checkout')]);
    const two = structuredClone(one);
    const a = planCabinPage(one);
    const b = planCabinPage(two);
    expect(a).toEqual(b);
    const json = JSON.parse(JSON.stringify(a)) as typeof a;
    expect(json).toEqual(a);
    expect(json.diagnostics.every((d) => typeof d.id === 'string' && typeof d.kind === 'string' && typeof d.subject === 'string' && typeof d.action === 'string' && typeof d.reason === 'string')).toBe(true);
    expect(json.blocks).toHaveLength(a.blocks.length);
  });

  it('does not mutate the source model while planning', () => {
    const input = model(tescoBlocks(), [nav('https://shop.test/f', 'Food', { group: 'Food' }), nav('https://shop.test/h', 'Home', { group: 'Home' })], false);
    const before = JSON.parse(JSON.stringify(input));
    planCabinPage(input);
    expect(JSON.parse(JSON.stringify(input))).toEqual(before);
  });

  it('keeps unchanged block identity and formatting while cloning only filtered blocks', () => {
    const unchanged = para(run('A complete ordinary paragraph with more than enough words.'));
    const changed = para(run('Read the '), run('checkout', 'https://shop.test/checkout'), run(' notes with enough words.'));
    changed.box = { id: 99, surface: { color: '#eeeeee' }, filled: true, edges: {}, radiusPx: 2, wide: false };
    changed.marginTopPx = 17;
    const plan = planCabinPage(model([unchanged, changed]));
    expect(plan.blocks[0]).toBe(unchanged);
    expect(plan.blocks[1]).not.toBe(changed);
    expect((plan.blocks[1] as ParagraphBlock).box).toBe(changed.box); // formatting carried by reference, other fields intact
    expect((plan.blocks[1] as ParagraphBlock).marginTopPx).toBe(17);
    expect(changed.runs.some((r) => r.href === 'https://shop.test/checkout')).toBe(true); // source not mutated
  });

  it('reports short labels with ellipsis in diagnostics rather than unbounded text', () => {
    const long = 'L'.repeat(200);
    const g = grid({ href: 'https://shop.test/checkout', label: long }, { href: 'https://shop.test/products', label: 'Products' });
    const plan = planCabinPage(model([g]));
    const serialised = JSON.stringify(plan.diagnostics);
    expect(serialised).not.toContain(long);
    expect(serialised).toContain('…');
  });

  it('keeps diagnostic subjects and reasons string-only even for unusual labels', () => {
    const g = grid({ href: 'https://shop.test/checkout', label: 'Check\n\tout   now' }, { href: 'https://shop.test/products', label: 'Products' });
    const plan = planCabinPage(model([g]));
    for (const d of plan.diagnostics) {
      expect(typeof d.subject).toBe('string');
      expect(typeof d.reason).toBe('string');
      expect(d.subject).not.toContain('\n');
      expect(d.reason).not.toContain('\n');
    }
  });
});

describe('coverage-driven edge semantics without weakening behaviour', () => {
  it('describes empty-label invalid grid links by address and unlabelled links when both are empty', () => {
    const g: LinkGridBlock = { kind: 'links', items: [{ href: 'http://[', label: '' }, { href: 'https://shop.test/products', label: 'Products' }] };
    const plan = planCabinPage(model([g]));
    expect((plan.blocks[0] as LinkGridBlock).items).toEqual([{ href: 'https://shop.test/products', label: 'Products' }]);
    const d = diagnostic(plan, 'drop', 'content')[0];
    expect(d.reason).toContain('http://['); // address stands in when the visible label is empty
    expect(JSON.parse(JSON.stringify(plan))).toBeTruthy();
  });

  it('handles an entirely unlabelled valid grid link without inventing diagnostics', () => {
    const g: LinkGridBlock = { kind: 'links', items: [{ href: 'https://shop.test/products', label: '' }] };
    const plan = planCabinPage(model([g]));
    expect(plan.blocks).toEqual([g]);
  });

  it('aggregates exactly one or several overflow links/link occurrences in link diagnostics', () => {
    const fourInvalid = grid(
      { href: 'https://shop.test/checkout', label: 'Checkout' },
      { href: 'https://shop.test/login', label: 'Sign in' },
      { href: 'https://shop.test/add-to-basket?id=1', label: 'Add' },
      { href: 'https://shop.test/guide.pdf', label: 'Guide' },
      { href: 'https://shop.test/products', label: 'Products' },
    );
    const exactlyFour = diagnostic(planCabinPage(model([fourInvalid])), 'drop', 'content')[0];
    expect(exactlyFour.reason).toContain('and 1 more link');
    const sixInvalid = grid(
      { href: 'https://shop.test/checkout', label: 'Checkout' },
      { href: 'https://shop.test/login', label: 'Sign in' },
      { href: 'https://shop.test/add-to-basket?id=1', label: 'Add' },
      { href: 'https://shop.test/guide.pdf', label: 'Guide' },
      { href: 'https://shop.test/feed', label: 'Feed' },
      { href: 'https://shop.test/payment', label: 'Payment' },
      { href: 'https://shop.test/products', label: 'Products' },
    );
    expect(diagnostic(planCabinPage(model([sixInvalid])), 'drop', 'content')[0].reason).toContain('and 3 more links');
  });

  it('treats malformed bracketed form actions as duplicate identities safely, and normalises select search labels/groups', () => {
    const a = form({ id: 'bad-a', label: 'Go', action: 'http://[', controls: [submit({ id: 'bad-as', label: 'Go' })] });
    const b = form({ id: 'bad-b', label: 'Go', action: 'http://[', controls: [submit({ id: 'bad-bs', label: 'Go' })] });
    expect(planCabinPage(model([a, b])).blocks.filter((block) => block.kind === 'form')).toEqual([a]);
    // Search duplicate identity normalises visible option labels and groups, but keeps values/selection.
    const makeSearch = (id: string, optionLabel: string, group: string) => form({ id, label: 'Search', role: 'search', action: 'https://shop.test/search', controls: [
      searchControl({ id: `${id}-q` }),
      control({ id: `${id}-sel`, tag: 'select', type: 'select-one', name: 'dept', label: 'Department', value: 'a', options: [{ value: 'a', label: optionLabel, selected: true, disabled: false, group }] }),
      submit({ id: `${id}-s`, label: 'Search' }),
    ] });
    expect(planCabinPage(model([makeSearch('so-a', 'Apples', 'Food'), makeSearch('so-b', 'Oranges', 'Other')])).blocks.filter((block) => block.kind === 'form')).toHaveLength(1);
    expect(planCabinPage(model([makeSearch('sv-a', 'Apples', 'Food'), { ...makeSearch('sv-b', 'Apples', 'Food'), controls: [...makeSearch('sv-b', 'Apples', 'Food').controls.slice(0, 1), control({ id: 'sv-b-sel', tag: 'select', type: 'select-one', name: 'dept', label: 'Department', value: 'b', options: [{ value: 'b', label: 'Apples', selected: true, disabled: false, group: 'Food' }] }), makeSearch('sv-b', 'Apples', 'Food').controls[2]] }])).blocks.filter((block) => block.kind === 'form')).toHaveLength(2);
    const plain = form({ id: 'plain-a', label: 'Go', action: 'https://shop.test/go', fieldsets: [{ id: 'no-legend', disabled: true }], controls: [submit({ id: 'pa-s', label: 'Go' })] });
    const plainAgain = form({ id: 'plain-b', label: 'Go', action: 'https://shop.test/go', fieldsets: [{ id: 'other-no-legend', disabled: true }], controls: [submit({ id: 'pb-s', label: 'Go' })] });
    expect(planCabinPage(model([plain, plainAgain])).blocks.filter((block) => block.kind === 'form')).toEqual([plain]);
  });

  it('preserves disabled/readonly submitter semantics and disabled fieldsets in duplicate identity', () => {
    const a = form({ id: 'd-a', label: 'Go', action: 'https://shop.test/go', fieldsets: [{ id: 'f', legend: 'Group', disabled: true }], controls: [submit({ id: 'd-as', label: 'Go', disabled: true })] });
    const b = form({ id: 'd-b', label: 'Go', action: 'https://shop.test/go', fieldsets: [{ id: 'f2', legend: 'Group', disabled: false }], controls: [submit({ id: 'd-bs', label: 'Go', disabled: true })] });
    expect(planCabinPage(model([a, b])).blocks.filter((block) => block.kind === 'form')).toEqual([a, b]);
  });

  it('preserves background, margins, and replaced text for unsupported forms while omitting absent optional formatting', () => {
    const background = form({ id: 'bg', label: 'Payment', method: 'post', action: 'https://shop.test/checkout', controls: [control({ id: 'bg-card', name: 'cardnumber', label: 'Card number' })], background: '#ffeeee', marginBottomPx: 31 });
    const plan = planCabinPage(model([background]));
    const note = plan.blocks[0] as ParagraphBlock;
    expect(note.background).toBe('#ffeeee');
    expect(note.marginBottomPx).toBe(31);
    expect(note.marginTopPx).toBeUndefined();
    expect(note.box).toBeUndefined();
    // Custom-only unsupported reason still uses the preserved replacement, and duplicate forms include hidden values.
    const custom = form({ id: 'custom', label: 'Odd form', method: 'post', action: 'https://shop.test/odd', controls: [submit({ id: 'cu-s', label: 'Go' })], unsupported: ['This Alpha cannot operate that form.'] });
    const customPlan = planCabinPage(model([custom]));
    expect((customPlan.blocks[0] as ParagraphBlock).runs[0].text).toContain('This Alpha cannot operate that form.');
    expect(diagnostic(customPlan, 'replace unsupported form')[0].reason).toContain('This Alpha cannot operate that form.');
  });

  it('keeps list filters local to changed branches and preserves nested list formatting', () => {
    const nested: ListBlock = { kind: 'list', ordered: true, markers: false, markerType: 'lower-roman', start: 4, marginBottomPx: 21, items: [
      { runs: [run('Keep nested words')], children: [
        { kind: 'list', ordered: false, markers: true, start: 1, marginTopPx: 5, items: [{ runs: [run('Checkout', 'https://shop.test/checkout')], children: [] }] },
        { kind: 'list', ordered: false, markers: false, start: 1, items: [{ runs: [run('Already plain')], children: [] }] },
      ] },
    ] };
    const plan = planCabinPage(model([nested]));
    const out = plan.blocks[0] as ListBlock;
    expect(out.markerType).toBe('lower-roman');
    expect(out.marginBottomPx).toBe(21);
    expect(out.items[0].children[0].marginTopPx).toBe(5);
    expect(out.items[0].children[0].items[0].runs[0].href).toBeUndefined();
    expect(out.items[0].children[1]).toBe(nested.items[0].children[1]); // unchanged branch preserved
  });

  it('filters definitions and tables with no links without cloning them', () => {
    const d: Block = { kind: 'definitions', entries: [{ term: [run('Tea')], details: [[run('A drink')]] }] };
    const t: Block = { kind: 'table', rows: [{ header: false, cells: [[run('Tea')]] }] };
    const plan = planCabinPage(model([d, t]));
    expect(plan.blocks[0]).toBe(d);
    expect(plan.blocks[1]).toBe(t);
  });

  it('filters tables without captions while retaining valid cells and dropping captions only when they change', () => {
    const t: Block = { kind: 'table', rows: [{ header: true, cells: [[run('Product')], [run('Sign in', 'https://shop.test/login')]] }, { header: false, cells: [[run('Tea')], [run('£2', 'https://shop.test/tea')]] }] };
    const plan = planCabinPage(model([t]));
    const out = plan.blocks[0] as Extract<Block, { kind: 'table' }>;
    expect(out.caption).toBeUndefined();
    expect(out.rows[0].cells[1][0].href).toBeUndefined();
    expect(out.rows[1]).toBe((t as Extract<Block, { kind: 'table' }>).rows[1]);
  });

  it('uses image alt, caption, then address as accessible link words, and keeps valid hrefs when only captions change', () => {
    const noAltNoCaption: Block = { kind: 'image', src: '/a.png', alt: '', widthPx: 10, heightPx: 10, href: 'https://shop.test/checkout' };
    expect((planCabinPage(model([noAltNoCaption])).blocks[0] as Extract<Block, { kind: 'image' }>).href).toBeUndefined();
    const altWins: Block = { kind: 'image', src: '/b.png', alt: 'Teapot', widthPx: 10, heightPx: 10, href: 'https://shop.test/checkout', caption: [run('Checkout')] };
    // Alt wins over caption: Teapot is not low-value, but the checkout path is still invalid.
    expect((planCabinPage(model([altWins])).blocks[0] as Extract<Block, { kind: 'image' }>).href).toBeUndefined();
    const contentImage: Block = { kind: 'image', src: '/c.png', alt: 'Teapot', widthPx: 10, heightPx: 10, href: 'https://shop.test/products', caption: [run('Checkout', 'https://shop.test/checkout')] };
    const out = planCabinPage(model([contentImage])).blocks[0] as Extract<Block, { kind: 'image' }>;
    expect(out.href).toBe('https://shop.test/products');
    expect(out.caption?.[0].href).toBeUndefined();
    const captionWordsOnly: Block = { kind: 'image', src: '/d.png', alt: '', widthPx: 10, heightPx: 10, href: 'https://shop.test/products', caption: [run('Basket')] }; // caption label keeps content link
    expect((planCabinPage(model([captionWordsOnly])).blocks[0] as Extract<Block, { kind: 'image' }>).href).toBe('https://shop.test/products');
  });

  it('reports empty and mixed fragment drops with empty drop text, and aggregates exactly two drops', () => {
    const plan = planCabinPage(model([para(run('   ')), para(run('Close'))]));
    const drop = diagnostic(plan, 'drop', 'content').find((d) => d.reason.includes('disconnected short'))!;
    expect(drop.reason).toContain('(empty)');
    expect(drop.subject).toContain('Close');
    expect(drop.reason).not.toContain('more');
  });

  it('mixes invalid and duplicate navigation links in one deterministic drop diagnostic', () => {
    const links = [
      nav('https://shop.test/products', 'Products'),
      nav('https://shop.test/products', 'Products again'),
      nav('https://shop.test/checkout', 'Checkout'),
      nav('https://shop.test/login', 'Sign in'),
    ];
    const plan = planCabinPage(model([], links));
    expect(plan.nav.map((l) => l.label)).toEqual(['Products']);
    const drop = diagnostic(plan, 'drop', 'navigation')[0];
    expect(drop.subject).toBe('Navigation links');
    expect(drop.reason).toContain('Products again');
    expect(drop.reason).toContain('Checkout');
    expect(drop.reason).toContain('Sign in');
  });

  it('reports more than three category groups with a count of the remaining groups', () => {
    const links = ['Food', 'Home', 'Clothing', 'Beauty', 'Toys'].flatMap((group, gi) => [nav(`https://shop.test/${gi}/1`, `${group} one`, { group }), nav(`https://shop.test/${gi}/2`, `${group} two`, { group })]);
    const plan = planCabinPage(model([], links));
    const door = diagnostic(plan, 'door', 'navigation')[0];
    expect(door.reason).toContain('5 visible groups');
    expect(door.reason).toContain('and 2 more groups');
  });

  it('reports exactly one eligible flat navigation link as a singular link', () => {
    const plan = planCabinPage(model([], [nav('https://shop.test/products', 'Products')]));
    expect(diagnostic(plan, 'door', 'navigation')[0].reason).toContain('original order of 1 eligible link preserved');
  });

  it('reports a single dropped pager as singular and caps multiple pager drops', () => {
    const one = planCabinPage(model([], [pager('https://shop.test/login', 'Sign in', 'first')]));
    const oneDrop = diagnostic(one, 'drop', 'navigation')[0];
    expect(oneDrop.reason).toContain('1 paging link');
    expect(oneDrop.subject).toBe('Sign in');
    const many = planCabinPage(model([], [
      pager('https://shop.test/login', 'Sign in', 'first'),
      pager('https://shop.test/feed', 'Feed', 'random'),
      pager('https://shop.test/payment', 'Payment', 'last'),
      pager('https://shop.test/add-to-basket?id=1', 'Add', 'prev'),
      pager('http://[', 'Broken', 'next'),
    ]));
    const manyDrop = diagnostic(many, 'drop', 'navigation')[0];
    expect(manyDrop.subject).toBe('Pager links');
    expect(manyDrop.reason).toContain('and 2 more');
  });

  it('reports a single side-door duplicate and caps multiple side-door duplicates', () => {
    const oneLinks = [pager('https://shop.test/shared', 'First page', 'first'), nav('https://shop.test/shared', 'Shared')];
    const one = planCabinPage(model([], oneLinks));
    const oneDrop = diagnostic(one, 'drop', 'navigation').find((d) => d.reason.includes('between paging doors'))!;
    expect(oneDrop.reason).toContain('Dropped 1 duplicate ');
    const first = pager('https://shop.test/first-shared', 'First page', 'first');
    const random = pager('https://shop.test/random-shared', 'Random', 'random');
    const last = pager('https://shop.test/last-shared', 'Latest', 'last');
    const manyLinks = [first, random, last, nav(first.href, 'First nav'), nav(random.href, 'Random nav'), nav(last.href, 'Last nav'), nav('https://shop.test/elsewhere', 'Elsewhere')];
    const many = planCabinPage(model([], manyLinks));
    const manyDrop = diagnostic(many, 'drop', 'navigation').find((d) => d.reason.includes('between paging doors'))!;
    expect(manyDrop.reason).toContain('Dropped 3 duplicates');
  });

  it('reports a one-item all-action grid as singular and a one-item trim as singular', () => {
    const single = planCabinPage(model([grid({ href: 'https://shop.test/checkout', label: 'Checkout' })]));
    expect(diagnostic(single, 'drop', 'content')[0].reason).toContain('every one of its 1 link is');
    const mixed = grid({ href: 'https://shop.test/checkout', label: 'Checkout' }, { href: 'https://shop.test/products', label: 'Products' });
    const trimmed = planCabinPage(model([mixed]));
    const d = diagnostic(trimmed, 'drop', 'content')[0];
    expect(d.reason).toContain('dropped 1 invalid or low-value link');
    expect(d.reason).toContain('keeping 1 content link');
  });
});

describe('last residual semantics for duplicate state and diagnostics', () => {
  it('distinguishes duplicate non-search selects by option labels and groups, while identical selects collapse', () => {
    const make = (id: string, optionLabel: string, optionGroup: string) => form({ id, label: 'Choose', action: 'https://shop.test/choose', controls: [
      control({ id: `${id}-sel`, tag: 'select', type: 'select-one', name: 'dept', label: 'Department', value: 'a', options: [{ value: 'a', label: optionLabel, selected: true, disabled: false, group: optionGroup }] }),
      submit({ id: `${id}-s`, label: 'Choose' }),
    ] });
    const first = make('sel-a', 'Apples', 'Food');
    const same = make('sel-b', 'Apples', 'Food');
    const labelDiff = make('sel-c', 'Oranges', 'Food');
    const groupDiff = make('sel-d', 'Apples', 'Other');
    const plan = planCabinPage(model([first, same, labelDiff, groupDiff]));
    expect(plan.blocks.filter((b) => b.kind === 'form').map((b) => (b as FormBlock).id)).toEqual(['sel-a', 'sel-c', 'sel-d']);
  });

  it('keeps a table with a valid caption unchanged rather than cloning it', () => {
    const t: Block = { kind: 'table', caption: [run('Prices')], rows: [{ header: false, cells: [[run('£2')]] }] };
    const plan = planCabinPage(model([t]));
    expect(plan.blocks[0]).toBe(t);
  });

  it('caps side-door duplicate diagnostics when several menu links repeat paging doors', () => {
    const first = pager('https://shop.test/first-shared', 'First page', 'first');
    const random = pager('https://shop.test/random-shared', 'Random', 'random');
    const last = pager('https://shop.test/last-shared', 'Latest', 'last');
    const links = [first, random, last,
      nav(first.href, 'First nav one'), nav(first.href, 'First nav two'), nav(random.href, 'Random nav'), nav(last.href, 'Last nav'),
      nav('https://shop.test/elsewhere', 'Elsewhere')];
    const plan = planCabinPage(model([], links));
    expect(plan.doorLinks.map((l) => l.href)).toEqual([first.href, random.href, last.href, 'https://shop.test/elsewhere']);
    const drop = diagnostic(plan, 'drop', 'navigation').find((d) => d.reason.includes('between paging doors'))!;
    expect(drop.reason).toContain('Dropped 3 duplicates');
    expect(drop.reason).toContain('Random nav');
  });
});

describe('form submitter override identity', () => {
  it('normalises relative and absolute submitter override actions to the same duplicate identity', () => {
    const absolute = form({ id: 'absolute-override', label: 'Go', action: 'https://shop.test/go', controls: [control({ id: 'abs-q', name: 'q', label: 'Query' }), submit({ id: 'abs-s', label: 'Go', formAction: 'https://shop.test/override?x=1' })] });
    const relative = form({ id: 'relative-override', label: 'Go', action: 'https://shop.test/go', controls: [control({ id: 'rel-q', name: 'q', label: 'Query' }), submit({ id: 'rel-s', label: 'Go', formAction: '/override?x=1' })] });
    const plan = planCabinPage(model([absolute, relative]));
    expect(plan.blocks.filter((b) => b.kind === 'form')).toEqual([absolute]);
  });
});
