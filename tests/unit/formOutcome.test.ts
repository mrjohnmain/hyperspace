import { describe, expect, it } from 'vitest';
import {
  classifyFormNavigationOutcome,
  formNavigationFailureMessage,
  formOutcomeFingerprint,
  type FormOutcomePageModel,
} from '../../src/app/formOutcome';
import type { Block, FormBlock, FormControl, SiteModel, TableBlock } from '../../src/site/model';

const text = (text: string): Block => ({ kind: 'paragraph', runs: [{ text, style: {} as never }], align: 'left' } as Block);
const heading = (value: string, level = 1): Block => ({ kind: 'heading', level: level as 1, runs: [{ text: value, style: {} as never }], align: 'left' } as unknown as Block);
const list = (items: string[], nested: string[][] = []): Block => ({ kind: 'list', ordered: false, markers: true, start: 1, items: items.map((text, index) => ({ runs: [{ text, style: {} as never }], children: nested[index] ? [{ kind: 'list', ordered: true, markers: true, start: 1, items: nested[index].map((child) => ({ runs: [{ text: child, style: {} as never }], children: [] })) } as never] : [] })) });
const image = (src = 'https://site.test/a.png', alt = 'Cable'): Block => ({ kind: 'image', src, alt, widthPx: 10, heightPx: 10 });
const links = (href = 'https://site.test/a', label = 'Cable'): Block => ({ kind: 'links', items: href || label ? [{ href, label }] : [] });
const table = (cells: string[][] = [['A', 'B']], caption?: string): Block => ({ kind: 'table', ...(caption ? { caption: [{ text: caption, style: {} as never }] } : {}), rows: cells.map((cells, index) => ({ header: index === 0, cells: cells.map((text) => [{ text, style: {} as never }]) })) });
const definitions = (entries: [string, string[]][] = [['Cable', ['USB-C']]]): Block => ({ kind: 'definitions', entries: entries.map(([term, details]) => ({ term: [{ text: term, style: {} as never }], details: details.map((text) => [{ text, style: {} as never }]) })) });
const code = (value: string): Block => ({ kind: 'code', text: value, style: {} as never });
const quote = (value: string): Block => ({ kind: 'quote', runs: [{ text: value, style: {} as never }], align: 'left' });
const rule = (): Block => ({ kind: 'rule', color: '#123456' });
const control = (patch: Partial<FormControl> = {}): FormControl => ({ id: 'c1', tag: 'input', type: 'search', name: 'q', label: 'Search products', disabled: false, readOnly: false, required: false, value: '', visible: true, ...patch });
const form = (patch: Partial<FormBlock> = {}): FormBlock => ({ kind: 'form', id: 'f1', label: 'Search products', action: 'https://site.test/search', method: 'get', enctype: 'application/x-www-form-urlencoded', noValidate: false, fieldsets: [], controls: [control()], ...patch });
const model = (blocks: Block[] = [heading('Shop'), text('Real content')], patch: Partial<FormOutcomePageModel> = {}): FormOutcomePageModel => ({ title: 'Shop', url: 'https://site.test/', blocks, ...patch });
const unchangedPair = (patch: Partial<FormOutcomePageModel> = {}): [FormOutcomePageModel, FormOutcomePageModel] => [model(undefined, patch), model(undefined, { ...patch, url: 'https://site.test/other?q=x' })];

describe('classifyFormNavigationOutcome errors', () => {
  it('lets HTTP and title/model problems beat readable, unchanged and no-content results', () => {
    for (const outcome of [
      model(undefined, { problem: 'Error 403', problemStatus: 403 }),
      model(undefined, { problem: 'Error 500', problemStatus: 500 }),
      model(undefined, { problem: 'Error Page | Shop' }),
      model(undefined, { problemStatus: 502 }),
    ]) {
      const [current] = unchangedPair();
      const decision = classifyFormNavigationOutcome(current, outcome);
      expect(decision).toMatchObject({ kind: 'stay', reason: 'error' });
      expect((decision as { message: string }).message).toContain(outcome.problemStatus ? String(outcome.problemStatus) : 'Error Page');
      expect((decision as { message: string }).message).toContain('entries are still on the form');
      expect((decision as { message: string }).message).not.toMatch(/results? (found|returned|accepted)|submitted|added|valid/i);
    }
    const [clean] = unchangedPair();
    expect(classifyFormNavigationOutcome({ ...clean, problem: 'Old error' }, clean).kind).toBe('enter');
  });

  it('names exact status and problem text, including redundant and empty cases', () => {
    expect(classifyFormNavigationOutcome(model(), model(undefined, { problem: 'Error 403', problemStatus: 403 }))).toMatchObject({ message: 'The site answered with HTTP 403: Error 403. Your entries are still on the form.' });
    expect(classifyFormNavigationOutcome(model(), model(undefined, { problem: 'Access denied', problemStatus: 403.9 }))).toMatchObject({ message: expect.stringContaining('HTTP 403: Access denied') });
    expect(classifyFormNavigationOutcome(model(), model(undefined, { problemStatus: 500 }))).toMatchObject({ message: expect.stringContaining('HTTP 500.') });
    expect(classifyFormNavigationOutcome(model(), model(undefined, { problem: '   ', problemStatus: 500 }))).toMatchObject({ message: expect.stringContaining('HTTP 500.') });
    expect(classifyFormNavigationOutcome(model(), model(undefined, { problem: 'Access denied' }))).toMatchObject({ message: expect.stringContaining('answered with Access denied.') });
  });

  it('treats an error page with readable content as untrusted and does not enter it', () => {
    const outcome = model([heading('Access denied'), text('Sign in to continue.')], { problem: 'Access denied', problemStatus: 403 });
    expect(classifyFormNavigationOutcome(model(), outcome)).toMatchObject({ kind: 'stay', reason: 'error' });
  });
});

describe('classifyFormNavigationOutcome no-content', () => {
  it('treats no blocks, empty lists/link grids, rules and unsupported unknown-free pages as no content', () => {
    expect(classifyFormNavigationOutcome(model(), model([])).kind).toBe('stay');
    expect(classifyFormNavigationOutcome(model(), model([]))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([rule()]))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([{ kind: 'links', items: [] } as Block]))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([{ kind: 'table', rows: [] } as Block]))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([{ kind: 'definitions', entries: [] } as Block]))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([{ kind: 'list', ordered: false, markers: true, start: 1, items: [] } as Block]))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([{ kind: 'image', src: '', alt: '', widthPx: 0, heightPx: 0 } as Block]))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([{ kind: 'image', src: ' ', alt: ' ', widthPx: 0, heightPx: 0 } as Block]))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model(undefined, { blocks: undefined }))).toMatchObject({ reason: 'no-content' });
  });

  it.each([
    'Please enable JavaScript to use this site.',
    'Enable JavaScript and cookies to continue',
    'You need to enable JavaScript to run this app.',
    'This website requires JavaScript.',
    'JavaScript is required to view this page.',
    'JavaScript is disabled.',
    'JavaScript must be enabled.',
    'Without JavaScript this page cannot work.',
    'Loading…',
    'Loading...',
    'Loading results…',
    'Loading products, please wait.',
    'Please wait while we load your results.',
    'Just a moment…',
    'One moment, please.',
    'Preparing your results',
    'Getting data',
    '© 2026 Fixture Shop',
    'Copyright 2026 Fixture Shop. All rights reserved.',
    'All rights reserved.',
    'Skip to content',
    'Back to top',
  ])('does not mistake placeholder %j for results', (copy) => {
    for (const block of [text(copy), heading(copy), quote(copy), code(copy), list([copy]), table([], copy)]) {
      const outcome = model([block], { title: 'Different title' });
      const decision = classifyFormNavigationOutcome(model(), outcome);
      if (block.kind === 'table') continue;
      expect(decision, copy).toMatchObject({ kind: 'stay', reason: 'no-content' });
      expect((decision as { message: string }).message).toContain('didn’t provide readable results');
      expect((decision as { message: string }).message).toContain('JavaScript');
      expect((decision as { message: string }).message).toContain('entries are still here');
    }
    expect(classifyFormNavigationOutcome(model(), model([table([], copy)], { title: 'Different title' }))).toMatchObject({ reason: 'no-content' });
  });

  it('treats mixed placeholder whitespace/case and nested lists as placeholders only when all text is inert', () => {
    expect(classifyFormNavigationOutcome(model(), model([text('  PLEASE\n ENABLE \t JAVA\nSCRIPT   TO   CONTINUE ')], { title: 'SPA' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([list(['Loading…'], [['Please enable JavaScript.']])], { title: 'SPA' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([list(['Loading…'], [['Cable 1 metre']])], { title: 'SPA' }))).toMatchObject({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([list(['Loading dock hours are 8–5 today.'])], { title: 'Dock' }))).toMatchObject({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([quote('Wait for the next sale.')], { title: 'Sale' }))).toMatchObject({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([code('const waiting = true;')], { title: 'Code' }))).toMatchObject({ kind: 'enter' });
  });

  it('enters lists of results that include a noscript note, and definition/table content', () => {
    const results = [heading('1 product for “Cable”'), text('Please enable JavaScript to use this site.'), list(['USB-C Cable 1m'])];
    expect(classifyFormNavigationOutcome(model(), model(results, { title: 'Results' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([table([['Name'], ['Cable']], 'Results')], { title: 'Results' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([definitions([['Cable', ['USB-C']]])], { title: 'Results' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([heading('')], { title: 'Only title' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([text(''), quote(' ')], { title: 'Only title' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([code(' ')], { title: 'Only title' }))).toMatchObject({ reason: 'no-content' });
  });

  it('counts image-only galleries, including src-less but alt/captioned images', () => {
    for (const outcome of [
      model([image('https://site.test/cable.png', '')], { title: 'Gallery' }),
      model([image('', 'A cable')], { title: 'Gallery' }),
      model([{ ...image('', ''), caption: [{ text: 'Cable photo', style: {} as never }] } as Block], { title: 'Gallery' }),
    ]) expect(classifyFormNavigationOutcome(model(), outcome)).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([image('', '')], { title: 'Gallery' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([{ ...image('https://site.test/a.png', 'Cable'), caption: [{ text: 'Loading…', style: {} as never }] } as Block], { title: 'Gallery' }))).toEqual({ kind: 'enter' });
  });

  it('counts link grids with any meaningful item, but not empty grids or inert-only grids', () => {
    expect(classifyFormNavigationOutcome(model(), model([links('https://site.test/a', '')], { title: 'Links' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([links('', 'Cable')], { title: 'Links' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([{ kind: 'links', items: [{ href: '', label: '', imageSrc: 'https://site.test/a.png' }] } as Block], { title: 'Links' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([{ kind: 'links', items: [{ href: '', label: '' }] } as Block], { title: 'Links' }))).toMatchObject({ reason: 'no-content' });
  });

  it('does not enter a form-only SPA shell repeating the search form, even when the query echoes', () => {
    const current = model([heading('Shop'), form({ controls: [control({ value: '' })] })], { title: 'Search' });
    const placeholder = text('Please enable JavaScript to use this site.');
    expect(classifyFormNavigationOutcome(current, model([placeholder, form({ controls: [control({ value: 'Cable' })] })], { title: 'Results' }))).toMatchObject({ kind: 'stay', reason: 'no-content' });
    expect(classifyFormNavigationOutcome(current, model([placeholder, form({ action: 'https://site.test/other', controls: [control({ value: 'Cable' })] })], { title: 'Results' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, model([placeholder, form({ controls: [control({ value: 'Cable' }), control({ id: 'c2', name: 'sort', type: 'select-one', tag: 'select', label: 'Sort' })] })], { title: 'Results' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, model([placeholder, form({ label: 'Advanced search', controls: [control({ value: 'Cable' })] })], { title: 'Results' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, model([placeholder, form({ method: 'post', controls: [control({ value: 'Cable' })] })], { title: 'Results' }))).toEqual({ kind: 'enter' });
  });

  it('treats hidden/token changes as the same form, but a new useful form as content', () => {
    const current = model([heading('Shop'), form({ controls: [control({ value: 'Cable' }), control({ id: 'tok', type: 'hidden', visible: false, value: 'old-token' })] })], { title: 'Search' });
    const outcome = model([text('Loading…'), form({ controls: [control({ value: 'Cable' }), control({ id: 'tok2', type: 'hidden', visible: false, value: 'new-token' })] })], { title: 'Search' });
    expect(classifyFormNavigationOutcome(current, outcome)).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(current, model([text('Loading…'), form({ controls: [control({ id: 'tok2', type: 'hidden', visible: false, value: 'new-token' })] })], { title: 'Search' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model([heading('Shop')], { title: 'Search' }), model([text('Loading…'), form({ controls: [control({ id: 'tok', type: 'hidden', visible: false, value: 'tok' }), control({ value: 'Cable' })] })], { title: 'Search' }))).toEqual({ kind: 'enter' });
  });

  it('uses fieldset legends to decide whether a control-less form is meaningful', () => {
    const controlLess = (legend: string): Block => form({ controls: [], fieldsets: [{ id: 'fs1', legend, disabled: false }] });
    expect(classifyFormNavigationOutcome(model([heading('Shop')], { title: 'Search' }), model([controlLess('Advanced filters')], { title: 'Advanced' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model([heading('Shop')], { title: 'Search' }), model([controlLess('Please enable JavaScript to use this site.')], { title: 'SPA' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model([heading('Shop')], { title: 'Search' }), model([form({ controls: [] })], { title: 'SPA' }))).toMatchObject({ reason: 'no-content' });
  });

  it('handles links grids, definition details and mixed results independently of boilerplate', () => {
    expect(classifyFormNavigationOutcome(model(), model([text('Loading…'), definitions([['Please enable JavaScript to use this site.', ['Results']]])], { title: 'Defs' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([text('Loading…'), table([['Loading…']])], { title: 'Table' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([text('Loading…'), list(['Loading…'])], { title: 'List' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([text('Loading results for “Cable”…')], { title: 'SPA' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([text('Please enable JavaScript.'), links('https://site.test/cable', 'Cable')], { title: 'Links' }))).toEqual({ kind: 'enter' });
  });

  it('treats unknown extension blocks as content rather than emptying the room', () => {
    const alien = { kind: 'futureWidget', payload: 'Cable' } as unknown as Block;
    expect(classifyFormNavigationOutcome(model(), model([alien], { title: 'Future' }))).toEqual({ kind: 'enter' });
    expect(formOutcomeFingerprint(model([alien]))).toContain('futureWidget');
  });
});

describe('classifyFormNavigationOutcome unchanged and entering', () => {
  it('stays when readable pages have identical significant content despite different addresses', () => {
    const [current, outcome] = unchangedPair();
    const decision = classifyFormNavigationOutcome(current, outcome);
    expect(decision).toMatchObject({ kind: 'stay', reason: 'unchanged' });
    expect((decision as { message: string }).message).toBe('The site returned the same page for this request. No new results or content were shown; your entries are still here.');
    expect(classifyFormNavigationOutcome(current, { ...outcome, url: 'https://other.test/path?query=1#frag' })).toMatchObject({ reason: 'unchanged' });
  });

  it('enters when title or visible block content differs', () => {
    const [current, outcome] = unchangedPair();
    expect(classifyFormNavigationOutcome(current, { ...outcome, title: 'Results' })).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, { ...outcome, title: ' Shop\n ' })).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(current, { ...outcome, blocks: [heading('Shop'), text('Other content')] })).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, { ...outcome, blocks: [heading('Results'), text('Real content')] })).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, { ...outcome, blocks: [heading('Shop', 2), text('Real content')] })).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, { ...outcome, blocks: [{ ...heading('Shop'), align: 'center' } as Block, text('Real content')] })).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, { ...outcome, blocks: [heading('Shop'), quote('Real content')] })).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, { ...outcome, blocks: [heading('Shop'), code('Real content')] })).toEqual({ kind: 'enter' });
  });

  it('compares list structure and nested items recursively', () => {
    const current = model([list(['Cable', 'Sensor'], [['Detail']])]);
    expect(classifyFormNavigationOutcome(current, model([list(['Cable', 'Sensor'], [['Detail']])], { url: 'https://x.test/' }))).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(current, model([list(['Sensor', 'Cable'], [['Detail']])], { url: 'https://x.test/' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, model([list(['Cable', 'Sensor'], [['Other']])], { url: 'https://x.test/' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, model([{ ...list(['Cable', 'Sensor'], [['Detail']]), ordered: true } as Block], { url: 'https://x.test/' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, model([{ ...list(['Cable', 'Sensor'], [['Detail']]), markers: false } as Block], { url: 'https://x.test/' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, model([{ ...list(['Cable', 'Sensor'], [['Detail']]), start: 2 } as Block], { url: 'https://x.test/' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, model([{ ...list(['Cable', 'Sensor'], [['Detail']]), markerType: 'decimal' } as Block], { url: 'https://x.test/' }))).toEqual({ kind: 'enter' });
  });

  it('compares links grids by href, label and item semantics', () => {
    const current = model([links('https://site.test/a', 'Cable')]);
    expect(classifyFormNavigationOutcome(current, model([links('https://site.test/a', 'Cable')], { url: 'https://other.test/' }))).toMatchObject({ reason: 'unchanged' });
    for (const patch of [
      { href: 'https://site.test/b' },
      { label: 'Sensor' },
      { detail: 'In stock' },
      { description: 'USB-C' },
      { imageSrc: 'https://site.test/a.png' },
      { group: 'Cables' },
      { current: true },
    ]) {
      const changed = { kind: 'links', items: [{ href: 'https://site.test/a', label: 'Cable', ...patch }] } as Block;
      expect(classifyFormNavigationOutcome(current, model([changed], { url: 'https://other.test/' })), JSON.stringify(patch)).toEqual({ kind: 'enter' });
    }
  });

  it('compares images by src, alt, link and caption rather than load timing', () => {
    const current = model([{ ...image('https://site.test/a.png', 'Cable'), href: 'https://site.test/a', caption: [{ text: 'Cable', style: {} as never }], widthPx: 10, heightPx: 10 } as Block]);
    const same = model([{ ...image('https://site.test/a.png', 'Cable'), href: 'https://site.test/a', caption: [{ text: 'Cable', style: {} as never }], widthPx: 999, heightPx: 888 } as Block], { url: 'https://other.test/' });
    expect(classifyFormNavigationOutcome(current, same)).toMatchObject({ reason: 'unchanged' });
    const currentImage = current.blocks![0] as import('../../src/site/model').ImageBlock;
    for (const patch of [{ src: 'https://site.test/b.png' }, { alt: 'Sensor' }, { href: 'https://site.test/b' }]) {
      expect(classifyFormNavigationOutcome(current, model([{ ...currentImage, ...patch }], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
    }
    expect(classifyFormNavigationOutcome(current, model([{ ...currentImage, caption: [{ text: 'Other', style: {} as never }] }], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, model([{ ...currentImage, cover: true }], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
  });

  it('compares tables recursively including headers and cell structure', () => {
    const base = table([['Name', 'Price'], ['Cable', '$5']], 'Products');
    const current = model([base]);
    expect(classifyFormNavigationOutcome(current, model([table([['Name', 'Price'], ['Cable', '$5']], 'Products')], { url: 'https://other.test/' }))).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(current, model([table([['Name', 'Price'], ['Cable', '$6']], 'Products')], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, model([table([['Name', 'Price'], ['Cable', '$5']])], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
    const unheaded = { ...table([['Name', 'Price']], 'Products'), rows: [{ header: false, cells: (table([['Name', 'Price']]) as TableBlock).rows[0].cells }] } as Block;
    expect(classifyFormNavigationOutcome(model([table([['Name', 'Price']], 'Products')]), model([unheaded], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
    const aligned = { ...table([['Name']], 'Products'), rows: [{ header: true, cells: (table([['Name']]) as TableBlock).rows[0].cells, cellStyles: [{ align: 'right' as const, rowHeader: true }] }] } as Block;
    expect(classifyFormNavigationOutcome(model([table([['Name']], 'Products')]), model([aligned], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
  });

  it('compares rules and definitions', () => {
    expect(classifyFormNavigationOutcome(model([rule(), definitions([['Cable', ['USB-C']]])]), model([rule(), definitions([['Cable', ['USB-C']]])], { url: 'https://other.test/' }))).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(model([text('Real content'), { ...rule(), color: '#abcdef' } as Block]), model([text('Real content'), rule()], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model([definitions([['Cable', ['USB-C']]])]), model([definitions([['Cable', ['USB-A']]])], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model([definitions([['Cable', ['USB-C']]])]), model([definitions([['Cable', []]])], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
  });

  it('compares inline link destinations in headings/paragraphs', () => {
    const paragraph = (href: string): Block => ({ kind: 'paragraph', runs: [{ text: 'Cable', href, style: {} as never }], align: 'left' });
    expect(classifyFormNavigationOutcome(model([paragraph('https://site.test/a')]), model([paragraph('https://site.test/b')], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model([paragraph('https://site.test/a')]), model([paragraph('HTTPS://SITE.TEST/a')], { url: 'https://other.test/' }))).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(model([paragraph('https://site.test/a')]), model([{ kind: 'paragraph', runs: [{ text: 'Cable' } as never], align: 'left' } as Block], { url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
  });

  it('compares model navigation links as rendered room doors/hatches', () => {
    const linksModel = (href: string, patch: Partial<SiteModel['links'][number]> = {}): FormOutcomePageModel => model(undefined, { links: [{ href, label: 'Cable', role: 'nav', ...patch }] });
    const current = linksModel('https://site.test/a');
    expect(classifyFormNavigationOutcome(current, linksModel('https://site.test/a'))).toMatchObject({ reason: 'unchanged' });
    for (const patch of [{ label: 'Sensor' }, { detail: 'In stock' }, { role: 'pager' as const }, { imageSrc: 'https://site.test/a.png' }, { pager: 'next' as const }, { group: 'Products' }, { current: true }]) {
      expect(classifyFormNavigationOutcome(current, linksModel('https://site.test/a', patch)), JSON.stringify(patch)).toEqual({ kind: 'enter' });
    }
  });
});

describe('form comparison', () => {
  const withForms = (forms: FormBlock[], extra: Block[] = [text('Real content')]): FormOutcomePageModel => model([...extra, ...forms], { title: 'Search' });

  it('ignores hidden inputs and volatile token query parameters, but tracks visible values and checks', () => {
    const hidden = (value: string, name = '_token'): FormControl => control({ id: 'h', type: 'hidden', visible: false, name, value });
    const current = withForms([form({ controls: [control({ value: 'Cable' }), hidden('old')] })]);
    const tokenOnly = withForms([form({ controls: [control({ value: 'Cable' }), hidden('new')] })]);
    expect(classifyFormNavigationOutcome(current, tokenOnly)).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(withForms([form({ action: 'https://site.test/search?_token=old', controls: [control({ value: 'Cable' })] })]), withForms([form({ action: 'https://site.test/search?_token=new', controls: [control({ value: 'Cable' })] })]))).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(current, withForms([form({ controls: [control({ value: 'Sensor' }), hidden('old')] })]))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, withForms([form({ controls: [control({ value: 'Cable', type: 'checkbox', checked: true }), hidden('old')] })]))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(withForms([form({ controls: [control({ type: 'checkbox', value: '1', checked: false })] })]), withForms([form({ controls: [control({ type: 'checkbox', value: '1', checked: true })] })]))).toEqual({ kind: 'enter' });
  });

  it('ignores form runtime state but honors static visible values and options', () => {
    const current = withForms([{ ...form({ controls: [control({ value: 'Cable' })] }), runtime: { controls: { c1: { value: 'typed runtime', checked: true, disabled: true, customValidity: 'bad' } }, errors: { c1: 'bad' }, status: 'error', message: 'runtime', focus: 'c1', caret: 2 } } as FormBlock]);
    const outcome = withForms([form({ controls: [control({ value: 'Cable' })] })]);
    expect(classifyFormNavigationOutcome(current, outcome)).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(current, withForms([form({ controls: [control({ value: 'Cable', disabled: true })] })]))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, withForms([form({ controls: [control({ value: 'Cable', required: true })] })]))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, withForms([form({ controls: [control({ value: 'Cable', readOnly: true })] })]))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, withForms([form({ controls: [control({ value: 'Cable', multiple: true })] })]))).toEqual({ kind: 'enter' });
  });

  it('compares select structure, choices, visible selection and groups', () => {
    const select = (selected: boolean, patch: Partial<FormControl> = {}, optionsPatch: Partial<NonNullable<FormControl['options']>[number]> = {}): FormControl => control({ tag: 'select', type: 'select-one', value: selected ? 'a' : 'b', options: [{ value: 'a', label: 'Alpha', selected, disabled: false, group: 'Letters', ...optionsPatch }], ...patch });
    const current = withForms([form({ controls: [select(false)] })]);
    expect(classifyFormNavigationOutcome(current, withForms([form({ controls: [select(false)] })]))).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(current, withForms([form({ controls: [select(true)] })]))).toEqual({ kind: 'enter' });
    for (const result of [
      withForms([form({ controls: [select(false, {}, { label: 'Beta' })] })]),
      withForms([form({ controls: [select(false, {}, { value: 'b' })] })]),
      withForms([form({ controls: [select(false, {}, { disabled: true })] })]),
      withForms([form({ controls: [select(false, {}, { group: 'Other' })] })]),
      withForms([form({ controls: [select(false, { name: 'other' })] })]),
      withForms([form({ controls: [select(false, { label: 'Other' })] })]),
      withForms([form({ controls: [select(false, { detail: 'Help' })] })]),
      withForms([form({ controls: [select(false, { placeholder: 'Pick' })] })]),
      withForms([form({ controls: [select(false, { autocomplete: 'off' })] })]),
      withForms([form({ controls: [select(false, { min: '1', max: '2', step: '1', minLength: 1, maxLength: 2, size: 4, rows: 3, cols: 5, pattern: 'a+' })] })]),
    ]) expect(classifyFormNavigationOutcome(current, result)).toEqual({ kind: 'enter' });
  });

  it('compares passwords by control structure but not secret values', () => {
    const password = (value: string): FormControl => control({ type: 'password', value });
    const current = withForms([form({ controls: [password('secret-one')] })]);
    expect(classifyFormNavigationOutcome(current, withForms([form({ controls: [password('secret-two')] })]))).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(current, withForms([form({ controls: [{ ...password('secret-one'), label: 'Confirmation' }] })]))).toEqual({ kind: 'enter' });
  });

  it('compares form contracts, fieldsets, submitters, button overrides and behaviour', () => {
    const button = (patch: Partial<FormControl> = {}): FormControl => control({ id: 'b1', tag: 'button', type: 'submit', buttonType: 'submit', label: 'Search', value: 'search', ...patch });
    const base = form({ controls: [control(), button()], defaultSubmitter: 'b1', role: 'search', target: '_self', autocomplete: 'on', noValidate: true, unsupported: ['Needs support.'], inlineHandlers: [{ event: 'submit', element: 'form', scope: 'form' }], fieldsets: [{ id: 'fs', legend: 'Filters', disabled: false }] });
    const current = withForms([base]);
    const same = withForms([{ ...base, controls: [{ ...control(), fieldset: 'fs' }, { ...button(), fieldset: 'fs' }] }]);
    expect(classifyFormNavigationOutcome(current, same)).toEqual({ kind: 'enter' });
    const fieldsetCurrent = withForms([{ ...base, controls: [{ ...control(), fieldset: 'fs' }, { ...button(), fieldset: 'fs' }] }]);
    expect(classifyFormNavigationOutcome(fieldsetCurrent, same)).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(fieldsetCurrent, withForms([{ ...base, controls: [{ ...control(), fieldset: 'missing' }] }]))).toEqual({ kind: 'enter' });
    const cases: FormBlock[] = [
      { ...base, role: 'form' },
      { ...base, target: '_blank' },
      { ...base, autocomplete: 'off' },
      { ...base, noValidate: false },
      { ...base, unsupported: ['Other.'] },
      { ...base, inlineHandlers: [{ event: 'click', element: 'button', scope: 'control' }] },
      { ...base, fieldsets: [{ id: 'fs', legend: 'Other', disabled: false }] },
      { ...base, fieldsets: [{ id: 'fs', legend: 'Filters', disabled: true }] },
      { ...base, defaultSubmitter: undefined },
      { ...base, defaultSubmitter: 'missing' },
      { ...base, controls: [control(), button({ formAction: 'https://site.test/other' })] },
      { ...base, controls: [control(), button({ formMethod: 'post' })] },
      { ...base, controls: [control(), button({ formEnctype: 'text/plain' })] },
      { ...base, controls: [control(), button({ formNoValidate: true })] },
      { ...base, controls: [control(), button({ formTarget: '_blank' })] },
    ];
    for (const next of cases) expect(classifyFormNavigationOutcome(current, withForms([next])), JSON.stringify(next)).toEqual({ kind: 'enter' });
  });

  it('ignores volatile values only for new-form detection, not for unchanged comparison', () => {
    const current = model([text('Real content'), form({ controls: [control({ type: 'checkbox', value: '1', checked: false })] })]);
    const checked = model([text('Real content'), form({ controls: [control({ type: 'checkbox', value: '1', checked: true })] })]);
    expect(classifyFormNavigationOutcome(current, checked)).toEqual({ kind: 'enter' });
    const sigA = formOutcomeFingerprint(current);
    const sigB = formOutcomeFingerprint({ ...current, blocks: [{ ...form({ controls: [control({ type: 'hidden', visible: false, value: 'tok' })] }), kind: 'form' as const }] });
    expect(sigA).not.toBe(sigB);
  });
});

describe('page appearance, title and exclusion semantics', () => {
  it('includes palette, fonts, base size and logo but excludes URL, execution, source and personalization', () => {
    const base = model(undefined, { palette: { background: '#fff', surface: '#eee', text: '#111', heading: '#000', link: '#00f', accent: '#f00' }, fonts: [{ family: 'Serif', alias: 'f1', src: 'https://site.test/f.woff2', weight: '400', style: 'normal' }], headingFont: 'Serif', bodyFont: 'Sans', baseFontPx: 16, logo: { src: 'https://site.test/logo.png', alt: 'Logo', background: '#fff', fallbacks: ['https://site.test/fallback.png'] } });
    expect(classifyFormNavigationOutcome(base, { ...base, url: 'https://other.test/', source: { srcdoc: '<p>Other</p>', finalUrl: 'https://other.test/' }, execution: { elements: [], scripts: [{ id: 's', code: '1' }], handlers: [] }, personalized: true, description: 'Other' } as FormOutcomePageModel)).toMatchObject({ reason: 'unchanged' });
    for (const patch of [
      { palette: { background: '#000' } },
      { fonts: [{ family: 'Other', alias: 'f1', src: 'https://site.test/f.woff2', weight: '400', style: 'normal' }] },
      { fonts: [{ family: 'Serif', alias: 'f2', src: 'https://site.test/other.woff2', weight: '400', style: 'normal' }] },
      { headingFont: 'Mono' },
      { bodyFont: 'Mono' },
      { baseFontPx: 17 },
      { logo: { src: 'https://site.test/other.png', alt: 'Logo' } },
      { logo: { src: 'https://site.test/logo.png', alt: 'Other' } },
      { logo: { src: 'https://site.test/logo.png', alt: 'Logo', background: '#000' } },
      { logo: { src: 'https://site.test/logo.png', alt: 'Logo', fallbacks: ['https://site.test/other.png'] } },
      { style: { wall: { color: '#123456' }, header: { color: '#111111' }, footer: { color: '#222222' }, nav: { background: '#333333', color: '#ffffff', fontFamily: 'Serif', fontWeight: 700 }, radiusPx: 4, borderColor: '#444444', swatches: ['#123456'] } },
    ]) expect(classifyFormNavigationOutcome(base, { ...base, ...patch } as FormOutcomePageModel), JSON.stringify(patch)).toEqual({ kind: 'enter' });
  });

  it('normalizes equivalent links, trailing href whitespace and equivalent logo/image URLs', () => {
    const current = model([links(' HTTPS://SITE.TEST/a ', 'Cable')], { logo: { src: ' https://site.test/logo.png ', alt: ' Logo ' } });
    const outcome = model([links('https://site.test/a', 'Cable')], { logo: { src: 'https://site.test/logo.png', alt: 'Logo' }, url: 'https://other.test/' });
    expect(classifyFormNavigationOutcome(current, outcome)).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(current, model([links('https://site.test/a?_token=new#frag', 'Cable')], { logo: { src: 'https://site.test/logo.png', alt: 'Logo' }, url: 'https://other.test/' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(current, model([links('https://site.test/a?_token=new', 'Cable')], { logo: { src: 'https://site.test/logo.png', alt: 'Logo' }, url: 'https://other.test/' }))).toMatchObject({ reason: 'unchanged' });
  });

  it('keeps font faces comparable when optional fields are absent and ignores extraction aliases', () => {
    const base = model(undefined, { fonts: [{ family: 'Serif', alias: 'generated-one', src: 'https://site.test/f.woff2', weight: '400', style: 'italic', unicodeRange: 'U+0000-00FF' }] });
    expect(classifyFormNavigationOutcome(base, { ...base, fonts: [{ family: 'Serif', alias: 'generated-two', src: 'https://site.test/f.woff2', weight: '400', style: 'italic', unicodeRange: 'U+0000-00FF' }] })).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(base, { ...base, fonts: [{ family: 'Serif', alias: 'generated-one', src: 'https://site.test/f.woff2', weight: '400', style: 'italic' }] })).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome({ ...base, fonts: undefined }, { ...base, fonts: [null, 3, 'serif'] as unknown as FormOutcomePageModel['fonts'] })).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome({ ...base, fonts: 'serif' as unknown as FormOutcomePageModel['fonts'] }, { ...base, fonts: 'serif' as unknown as FormOutcomePageModel['fonts'] })).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome({ ...base, logo: 'logo' as unknown as FormOutcomePageModel['logo'] }, { ...base, logo: 'logo' as unknown as FormOutcomePageModel['logo'] })).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome({ ...base, logo: null as unknown as FormOutcomePageModel['logo'] }, { ...base, logo: false as unknown as FormOutcomePageModel['logo'] })).toEqual({ kind: 'enter' });
  });

  it('handles invalid URLs and token query variants deterministically', () => {
    const current = model([links('not a url', 'Cable')], { logo: { src: 'not a url', alt: 'Logo' } });
    expect(classifyFormNavigationOutcome(current, model([links('not a url', 'Cable')], { logo: { src: 'not a url', alt: 'Logo' } }))).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(model([links('https://site.test/a?b=2&a=1', 'Cable')]), model([links('https://site.test/a?a=1&b=2', 'Cable')]))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model([links('https://site.test/a#one', 'Cable')]), model([links('https://site.test/a#two', 'Cable')]))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model([links('https://user:pass@site.test/a', 'Cable')]), model([links('https://site.test/a', 'Cable')]))).toEqual({ kind: 'enter' });
    expect(formOutcomeFingerprint(model(undefined, { fonts: [3n] as unknown as FormOutcomePageModel['fonts'] }))).toContain('3');
  });

  it('rejects volatile object identity by serializing sorted structural keys', () => {
    const a = model([table([['Name', 'Price']], 'Products')], { palette: { background: '#fff', surface: '#eee' } });
    const b = model([table([['Name', 'Price']], 'Products')], { palette: { surface: '#eee', background: '#fff' } });
    expect(formOutcomeFingerprint(a)).toBe(formOutcomeFingerprint(b));
    expect(formOutcomeFingerprint({ ...a, blocks: undefined })).not.toBe(formOutcomeFingerprint(a));
  });
});

describe('formNavigationFailureMessage', () => {
  it('keeps proof of what failed without implying a successful result', () => {
    for (const error of [new Error('The site responded with 502'), 'proxy down', 503, null, undefined, {}]) {
      const message = formNavigationFailureMessage(error);
      expect(message).toContain('Couldn’t open this page:');
      expect(message).toContain('entries are still on the form');
      expect(message).not.toMatch(/results found|added|accepted|validated/i);
    }
    expect(formNavigationFailureMessage(new Error('  The   site\n responded\twith 502 '))).toBe('Couldn’t open this page: The site responded with 502. Your entries are still on the form.');
    expect(formNavigationFailureMessage(new Error(''))).toContain('something went wrong');
    const long = formNavigationFailureMessage(new Error('x'.repeat(300)));
    expect(long.length).toBeLessThan(180);
  });
});

describe('readability edge cases', () => {
  it('fails closed on non-finite problem statuses but still honors textual problems', () => {
    expect(classifyFormNavigationOutcome(model(), model(undefined, { problemStatus: NaN, url: 'https://x.test/' }))).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(model(), model(undefined, { problemStatus: Infinity, problem: 'Bad gateway' }))).toMatchObject({ reason: 'error' });
    expect(classifyFormNavigationOutcome(model(), model(undefined, { problemStatus: Infinity, url: 'https://x.test/' }))).toMatchObject({ reason: 'unchanged' });
  });

  it('does not call a page with one side of a two-sided form result identical unless both sides are readable', () => {
    const current = model([text('Real content')], { title: 'Search' });
    const outcome = model([text('Real content')], { title: 'Search', problemStatus: 503 });
    expect(classifyFormNavigationOutcome(current, outcome)).toMatchObject({ reason: 'error' });
    expect(classifyFormNavigationOutcome({ ...current, problemStatus: 503 }, outcome)).toMatchObject({ reason: 'error' });
  });
});

describe('coverage-focused fingerprint and readability edges', () => {
  it('accepts sparse structural blocks and optional fields without throwing', () => {
    const sparse: FormOutcomePageModel = {
      blocks: [
        { kind: 'paragraph' } as Block,
        { kind: 'list' } as Block,
        { kind: 'table' } as Block,
        { kind: 'links' } as Block,
        { kind: 'definitions' } as Block,
        { kind: 'image' } as Block,
        { kind: 'form', action: '/search', method: 'get', enctype: 'application/x-www-form-urlencoded', noValidate: false, label: 'Search', controls: [{ tag: 'input', type: 'text', label: 'q', disabled: false, readOnly: false, required: false, value: '', visible: true } as FormControl] } as FormBlock,
        { kind: 'form', action: '/other', method: 'get', enctype: 'application/x-www-form-urlencoded', noValidate: false, label: 'Other' } as FormBlock,
      ],
      links: [{ href: '/relative', label: 'Relative', role: 'nav', pager: 'next', group: 'g', detail: 'd', imageSrc: '/image.png', current: true }],
      fonts: [{ family: 'F', alias: 'a', src: '/f.woff2', weight: '400', style: 'normal', unicodeRange: 'U+0-FF' }, { family: 'G', alias: 'b', src: '/g.woff2', weight: '700', style: 'italic' }],
      logo: { src: '/logo.png', alt: 'Logo', fallbacks: ['/fallback.png'] },
      style: { radiusPx: 1 },
      palette: { background: '#fff' },
    };
    const withText: FormOutcomePageModel = { ...sparse, blocks: [...(sparse.blocks ?? []), text('Real content')] };
    expect(() => formOutcomeFingerprint(sparse)).not.toThrow();
    expect(() => formOutcomeFingerprint(withText)).not.toThrow();
    expect(classifyFormNavigationOutcome(withText, { ...withText, url: 'https://other.test/' })).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(sparse, { ...sparse, blocks: [...(sparse.blocks ?? []), text('New')] })).toEqual({ kind: 'enter' });
  });

  it('normalizes sparse forms, option groups and submitter contracts', () => {
    const first = form({ controls: [control({ name: undefined, detail: 'Help', placeholder: 'Type', autocomplete: 'off', min: '1', max: '9', step: '1', minLength: 1, maxLength: 9, pattern: '\\w+', size: 5, rows: 2, cols: 20 }), control({ id: 'b', tag: 'button', type: 'submit', buttonType: 'submit', label: 'Go', value: 'go' })], defaultSubmitter: 'b', target: '_self', autocomplete: 'on', unsupported: ['x'], inlineHandlers: [{ event: 'submit', element: 'form', scope: 'form' }], fieldsets: [{ id: 'fs', legend: 'Filters', disabled: true, key: 'fs' }] });
    const second = form({ controls: [control({ name: undefined, detail: 'Help', placeholder: 'Type', autocomplete: 'off', min: '1', max: '9', step: '1', minLength: 1, maxLength: 9, pattern: '\\w+', size: 5, rows: 2, cols: 20, fieldset: 'fs' }), control({ id: 'b', tag: 'button', type: 'submit', buttonType: 'submit', label: 'Go', value: 'go', fieldset: 'fs' })], defaultSubmitter: 'b', target: '_self', autocomplete: 'on', unsupported: ['x'], inlineHandlers: [{ event: 'submit', element: 'form', scope: 'form' }], fieldsets: [{ id: 'fs', legend: 'Filters', disabled: true, key: 'fs' }] });
    const current = model([text('Real content'), first]);
    const outcome = model([text('Real content'), second], { url: 'https://other.test/' });
    expect(classifyFormNavigationOutcome(current, outcome)).toEqual({ kind: 'enter' });
    expect(formOutcomeFingerprint(current)).not.toBe(formOutcomeFingerprint(outcome));
    const optionGroups = form({ controls: [control({ tag: 'select', type: 'select-one', value: 'a', options: [{ value: 'a', label: 'A', selected: true, disabled: false, group: 'G' }, { value: 'b', label: 'B', selected: false, disabled: true }] })] });
    expect(formOutcomeFingerprint(model([text('Real content'), optionGroups]))).toContain('G');
    expect(formOutcomeFingerprint(model([text('Real content'), form({ controls: [control({ options: undefined })] })]))).toBeTruthy();
  });

  it('serializes nested unsupported fingerprint values deterministically', () => {
    const withWeird = model(undefined, { palette: { background: '#fff', extra: undefined, fn: () => 'x', sym: Symbol('x'), nan: NaN, bigint: 3n, list: [undefined, 'x'] } as unknown as FormOutcomePageModel['palette'] });
    const withoutWeird = model(undefined, { palette: { background: '#fff', nan: null, bigint: '3', list: ['x'] } as unknown as FormOutcomePageModel['palette'] });
    expect(formOutcomeFingerprint(withWeird)).toBe(formOutcomeFingerprint(withoutWeird));
    expect(formOutcomeFingerprint(model(undefined, { style: () => 'x' } as unknown as Partial<FormOutcomePageModel>))).toBe(formOutcomeFingerprint(model(undefined, { style: undefined })));
  });

  it('normalizes relative and token-bearing URLs in links, images, forms and fonts', () => {
    const current = model([
      { ...image('/assets/a.png?_token=old#frag', 'Cable'), href: '/p/a?authenticity_token=old' } as Block,
      links('/a?CSRF_TOKEN=old#frag', 'Cable'),
      form({ action: '/search?nonce=old#frag', controls: [control({ formAction: '/alt?form_key=old' })] }),
    ], { fonts: [{ family: 'F', alias: 'a', src: '/f.woff2?_wpnonce=old', weight: '400', style: 'normal' }], logo: { src: '/logo.png?requestverificationtoken=old', alt: 'Logo' } });
    const outcome = model([
      { ...image('/assets/a.png?_token=new#frag', 'Cable'), href: '/p/a?authenticity_token=new' } as Block,
      links('/a?CSRF_TOKEN=new#frag', 'Cable'),
      form({ action: '/search?nonce=new#frag', controls: [control({ formAction: '/alt?form_key=new' })] }),
    ], { fonts: [{ family: 'F', alias: 'b', src: '/f.woff2?_wpnonce=new', weight: '400', style: 'normal' }], logo: { src: '/logo.png?requestverificationtoken=new', alt: 'Logo' }, url: 'https://other.test/' });
    expect(classifyFormNavigationOutcome(current, outcome)).toMatchObject({ reason: 'unchanged' });
    expect(classifyFormNavigationOutcome(current, { ...outcome, blocks: [{ ...image('/assets/a.png?_token=new#frag', 'Cable'), href: '/p/b?authenticity_token=new' } as Block] })).toEqual({ kind: 'enter' });
  });

  it('handles table cells and lists with sparse nested structure', () => {
    const current = model([
      { kind: 'table', rows: [{ header: true, cells: undefined as unknown as never[], cellStyles: [{ align: undefined, rowHeader: false }] }] } as Block,
      { kind: 'list', ordered: false, markers: true, start: 1, items: [{ runs: undefined as unknown as never[], children: [{ kind: 'list', ordered: true, markers: true, start: 1, items: [{ runs: [{ text: 'Nested', style: {} as never }], children: [] }] } as never] }] } as Block,
      definitions([['Term', ['Detail']]]),
    ]);
    const outcome = model([
      { kind: 'table', rows: [{ header: true, cells: undefined as unknown as never[], cellStyles: [{ align: undefined, rowHeader: false }] }] } as Block,
      { kind: 'list', ordered: false, markers: true, start: 1, items: [{ runs: undefined as unknown as never[], children: [{ kind: 'list', ordered: true, markers: true, start: 1, items: [{ runs: [{ text: 'Nested', style: {} as never }], children: [] }] } as never] }] } as Block,
      { kind: 'definitions', entries: [{ term: undefined as unknown as never[], details: undefined as unknown as never[][] }] } as Block,
    ], { url: 'https://other.test/' });
    expect(classifyFormNavigationOutcome(current, outcome)).toEqual({ kind: 'enter' });
    expect(formOutcomeFingerprint(current)).toContain('Nested');
  });

  it('treats placeholder-only punctuation and stand-by pages as no content', () => {
    for (const copy of ['…', '. . .', 'Please stand by', 'Please wait', 'JavaScript and cookies are required', 'Enable JavaScript', 'This page is loading']) {
      expect(classifyFormNavigationOutcome(model(), model([text(copy)], { title: 'Wait' })), copy).toMatchObject({ reason: 'no-content' });
    }
    expect(classifyFormNavigationOutcome(model(), model([text('“”')], { title: 'Wait' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([text('This site needs JavaScript for search.')], { title: 'Wait' }))).toMatchObject({ reason: 'no-content' });
  });

  it('handles form controls with missing runtime/fieldset details and visible false as hidden', () => {
    const hiddenLooking = { ...control({ value: 'secret' }), visible: false };
    const current = model([text('Real content'), form({ controls: [hiddenLooking], fieldsets: undefined as unknown as never[] })]);
    const outcome = model([text('Real content'), form({ controls: [{ ...hiddenLooking, value: 'other' }], fieldsets: undefined as unknown as never[] })], { url: 'https://other.test/' });
    expect(classifyFormNavigationOutcome(current, outcome)).toMatchObject({ reason: 'unchanged' });
    const weirdFieldset = { ...control(), fieldset: 'missing' };
    const first = model([text('Real content'), form({ controls: [weirdFieldset], fieldsets: undefined as unknown as never[] })]);
    const second = model([text('Real content'), form({ controls: [{ ...weirdFieldset, fieldset: 'other' }], fieldsets: undefined as unknown as never[] })], { url: 'https://other.test/' });
    expect(classifyFormNavigationOutcome(first, second)).toMatchObject({ reason: 'unchanged' });
  });

  it('handles invalid URL strings and token filtering on missing query values', () => {
    const current = model([links('http://[bad', 'Cable'), form({ action: 'http://[bad', controls: [control({ formAction: 'http://[bad' })] })], { fonts: [{ family: 'F', alias: 'a', src: 'http://[bad', weight: '400', style: 'normal' }], logo: { src: 'http://[bad', alt: 'Logo' } });
    const outcome = model([links('http://[bad', 'Cable'), form({ action: 'http://[bad', controls: [control({ formAction: 'http://[bad' })] })], { fonts: [{ family: 'F', alias: 'b', src: 'http://[bad', weight: '400', style: 'normal' }], logo: { src: 'http://[bad', alt: 'Logo' }, url: 'https://other.test/' });
    expect(classifyFormNavigationOutcome(current, outcome)).toMatchObject({ reason: 'unchanged' });
    expect(formOutcomeFingerprint(model(undefined, { fonts: 'fontish' as unknown as FormOutcomePageModel['fonts'], logo: false as unknown as FormOutcomePageModel['logo'] }))).toContain('fontish');
  });
});

describe('remaining deterministic fingerprint branches', () => {
  it('normalizes list items with missing children and text', () => {
    const current = model([{ kind: 'list', ordered: false, markers: true, start: 1, items: [{ runs: [{ text: 'Cable', style: {} as never }], children: undefined as unknown as never[] }] } as Block, text('Real content')]);
    const outcome = model([{ kind: 'list', ordered: false, markers: true, start: 1, items: [{ runs: undefined as unknown as never[], children: undefined as unknown as never[] }] } as Block, text('Real content')], { url: 'https://other.test/' });
    expect(classifyFormNavigationOutcome(current, outcome)).toEqual({ kind: 'enter' });
    expect(formOutcomeFingerprint(current)).toContain('Cable');
  });

  it('invokes the just-a-moment suffix predicate for accepted and rejected suffixes', () => {
    expect(classifyFormNavigationOutcome(model(), model([text('Just a moment please')], { title: 'Wait' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([text('Just a moment Cable')], { title: 'Wait' }))).toEqual({ kind: 'enter' });
    expect(classifyFormNavigationOutcome(model(), model([text('One moment please')], { title: 'Wait' }))).toMatchObject({ reason: 'no-content' });
    expect(classifyFormNavigationOutcome(model(), model([text('One moment Cable')], { title: 'Wait' }))).toEqual({ kind: 'enter' });
  });

  it('canonicalizes functions, symbols and undefined nested in visual extensions', () => {
    const withWeird = model(undefined, { palette: { background: '#fff', fn: () => 'secret', sym: Symbol('secret'), nested: { skip: undefined, keep: 'yes' }, arr: [undefined, () => 'x', Symbol('x'), NaN] } as unknown as FormOutcomePageModel['palette'] });
    const withoutWeird = model(undefined, { palette: { background: '#fff', nested: { keep: 'yes' }, arr: [null] } as unknown as FormOutcomePageModel['palette'] });
    expect(formOutcomeFingerprint(withWeird)).toBe(formOutcomeFingerprint(withoutWeird));
    expect(formOutcomeFingerprint(model(undefined, { palette: [Symbol('x')] as unknown as FormOutcomePageModel['palette'] }))).toBe(formOutcomeFingerprint(model(undefined, { palette: [] as unknown as FormOutcomePageModel['palette'] })));
  });

  it('handles blocks with sparse item arrays in readable-content checks', () => {
    const sparse = model([
      { kind: 'links', items: [{ href: '', label: '', description: 'Words' }] } as Block,
      { kind: 'definitions', entries: [{ term: [{ text: 'Loading…', style: {} as never }], details: undefined as unknown as never[][] }] } as Block,
      { kind: 'table', rows: [{ header: true, cells: undefined as unknown as never[][] }] } as Block,
    ], { title: 'Sparse' });
    expect(classifyFormNavigationOutcome(model(), sparse)).toEqual({ kind: 'enter' });
    const placeholderOnlyLinks = model([{ kind: 'links', items: [{ href: '', label: '', description: 'Loading…' }] } as Block], { title: 'Sparse' });
    expect(classifyFormNavigationOutcome(model(), placeholderOnlyLinks)).toMatchObject({ reason: 'no-content' });
  });
});

describe('bounded outcome problem and load-error copy', () => {
  it('names full short problems exactly and trims only display-length detail', () => {
    const short = classifyFormNavigationOutcome(model(), model(undefined, { problemStatus: 500, problem: 'Database on fire' }));
    expect(short).toMatchObject({ message: 'The site answered with HTTP 500: Database on fire. Your entries are still on the form.' });
    const long = classifyFormNavigationOutcome(model(), model(undefined, { problemStatus: 500, problem: `Failure ${'x'.repeat(150)}` })) as { message: string };
    expect(long.message).toContain('HTTP 500: Failure x');
    expect(long.message).toContain('…. Your entries are still on the form.');
    expect(long.message.length).toBeLessThan(150);
  });

  it('trims long load errors without losing the fact that entries remain', () => {
    const long = formNavigationFailureMessage(new Error(`The site responded with ${'x'.repeat(150)}`));
    expect(long).toContain('…');
    expect(long).toContain('entries are still on the form');
    expect(long.length).toBeLessThan(150);
  });
});
