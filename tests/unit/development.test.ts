import { describe, expect, it } from 'vitest';
import type { Block, FormBlock, SiteModel } from '../../src/site/model';
import type { BuildingPlan } from '../../src/layout/rooms';
import type { IgnoreRule } from '../../src/site/ignoreRules';
import {
  blockCounts, decisionView, formAttention, ignoreDecision, intelligenceView, originalPageView, roomDecision, type DevelopmentBuilding,
} from '../../src/app/development';

const model = (overrides: Partial<SiteModel> = {}): SiteModel => ({
  url: 'https://shop.example/start', title: 'Shop', palette: { background: '#fff', surface: '#fff', text: '#000', heading: '#000', link: '#00f', accent: '#f00' },
  style: { wall: { color: '#fff' }, nav: { color: '#000', background: '#fff', fontFamily: 'serif', fontWeight: 400 }, radiusPx: 0, swatches: [] },
  fonts: [], baseFontPx: 16, headingFont: 'serif', bodyFont: 'serif', blocks: [], links: [], ...overrides,
});
const building = (overrides: Partial<DevelopmentBuilding> = {}): DevelopmentBuilding => ({ url: 'https://shop.example/start', model: model(), formsModel: model(), ...overrides });
const form = (overrides: Partial<FormBlock> = {}): FormBlock => ({
  kind: 'form', id: 'f', label: 'Add Pico', action: '/add', method: 'post', enctype: 'application/x-www-form-urlencoded', noValidate: false, fieldsets: [], controls: [
    { id: 'qty', tag: 'input', type: 'number', label: 'Quantity', value: '1', disabled: false, readOnly: false, required: true, visible: true },
  ], ...overrides,
});
const plan = (overrides: Partial<BuildingPlan> & { intelligence?: unknown } = {}): BuildingPlan & { intelligence?: unknown } => ({ title: 'Shop', palette: model().palette, rooms: [], ...overrides });
const room = (overrides: any = {}): any => ({ index: 0, width: 4, length: 5, height: 3, posters: [], doors: [], sign: { page: { pxWidth: 100, pxHeight: 100, widthM: 1, heightM: 1, background: '#fff', items: [], hotspots: [] }, x: 0, y: 0, z: 0, rotationY: 0 }, ...overrides });

describe('originalPageView', () => {
  it('returns null outside a cabin and an honest reason for older pages', () => {
    expect(originalPageView(null)).toBeNull();
    expect(originalPageView(undefined)).toBeNull();
    expect(originalPageView(building())).toMatchObject({ available: false, buildingUrl: 'https://shop.example/start', title: 'Shop', reason: expect.stringContaining('source document') });
    expect(originalPageView(building({ model: model({ source: undefined } as Partial<SiteModel>) }))).toMatchObject({ available: false });
  });

  it('rejects malformed source containers and documents without inspecting them', () => {
    for (const source of [42, 'page', true, {}, { srcdoc: 3 }, { srcdoc: null }]) {
      expect(originalPageView(building({ model: model({ source } as unknown as Partial<SiteModel>) }))).toMatchObject({ available: false, reason: expect.any(String) });
    }
  });

  it('carries the actual document and reported response URL, and distinguishes an empty document', () => {
    const view = originalPageView(building({ model: model({ source: { srcdoc: '<h1>Layout</h1>', finalUrl: 'https://shop.example/final' } } as Partial<SiteModel>) }))!;
    expect(view).toMatchObject({ available: true, srcdoc: '<h1>Layout</h1>', finalUrl: 'https://shop.example/final', empty: false });
    const empty = originalPageView(building({ model: model({ source: { srcdoc: '   ', finalUrl: '' } } as Partial<SiteModel>) }))!;
    expect(empty).toMatchObject({ available: true, empty: true, srcdoc: '   ' });
    expect(empty.finalUrl).toBeUndefined();
  });

  it('shows the model URL only when it differs, and falls back for an untitled page', () => {
    const same = originalPageView(building({ model: model({ title: '' }) }))!;
    expect(same.title).toBe('Untitled page');
    expect(same.modelUrl).toBeUndefined();
    const different = originalPageView(building({ url: 'https://shop.example/entry', model: model({ url: 'https://shop.example/final' }) }))!;
    expect(different.modelUrl).toBe('https://shop.example/final');
  });
});

describe('intelligenceView', () => {
  it('distinguishes no diagnostics from diagnostics that are not usable', () => {
    expect(intelligenceView(undefined)).toEqual({ status: 'absent' });
    expect(intelligenceView(null)).toEqual({ status: 'absent' });
    expect(intelligenceView(plan() as BuildingPlan)).toEqual({ status: 'absent' });
    expect(intelligenceView(plan({ intelligence: 3 }) as BuildingPlan)).toEqual({ status: 'invalid', problem: expect.stringContaining('not an object') });
    expect(intelligenceView(plan({ intelligence: {} }) as BuildingPlan)).toEqual({ status: 'invalid', problem: expect.stringContaining('diagnostics') });
    expect(intelligenceView(plan({ intelligence: { diagnostics: 'yes' } }) as BuildingPlan)).toEqual({ status: 'invalid', problem: expect.stringContaining('diagnostics') });
  });

  it('keeps reported decisions verbatim and counts malformed entries instead of inventing them', () => {
    const diagnostics = [
      { id: 'd1', kind: 'podium', subject: 'Add to basket', action: 'placed on podium', reason: 'single usable POST form' },
      null, 'x', { id: 2, kind: 'room', subject: 'x', action: 'y', reason: 'z' },
      { id: 'missing', kind: 'room', subject: 'x', action: 'y' },
      { id: 'd2', kind: 'feature', subject: 'Hero', action: 'far wall', reason: 'largest picture' },
    ];
    expect(intelligenceView(plan({ intelligence: { diagnostics } }) as BuildingPlan)).toEqual({ status: 'present', omitted: 4, diagnostics: [diagnostics[0], diagnostics[5]] });
    expect(intelligenceView(plan({ intelligence: { diagnostics: [] } }) as BuildingPlan)).toEqual({ status: 'present', omitted: 0, diagnostics: [] });
  });
});

describe('blockCounts, ignoreDecision and roomDecision', () => {
  it('counts block kinds in first appearance, tolerates missing blocks, and labels unknown kinds', () => {
    expect(blockCounts(undefined)).toEqual([]);
    expect(blockCounts([])).toEqual([]);
    const blocks = [{ kind: 'heading' }, { kind: 'paragraph' }, { kind: 'heading' }, {}, { kind: '' }] as unknown as Block[];
    expect(blockCounts(blocks)).toEqual([{ kind: 'heading', count: 2 }, { kind: 'paragraph', count: 1 }, { kind: 'unknown', count: 2 }]);
  });

  it('reports only rules that match, with match counts and distinct matched links', () => {
    const links = [
      { href: 'https://shop.example/Talk:a', label: 'a', role: 'nav' as const },
      { href: 'https://shop.example/Talk:b', label: 'b', role: 'inline' as const },
      { href: 'https://other.example/Talk:c', label: 'c', role: 'inline' as const },
    ];
    const m = model({ links });
    expect(ignoreDecision(undefined, m)).toEqual({ inForce: 0, matched: [], matchedLinks: 0 });
    expect(ignoreDecision([], m)).toEqual({ inForce: 0, matched: [], matchedLinks: 0 });
    expect(ignoreDecision([{ fragment: 'Nope', site: null }], m)).toEqual({ inForce: 1, matched: [], matchedLinks: 0 });
    const rules: IgnoreRule[] = [{ fragment: 'Talk:', site: 'shop.example' }, { fragment: 'Talk:a', site: null }];
    const got = ignoreDecision(rules, m);
    expect(got.inForce).toBe(2);
    expect(got.matched).toEqual([{ label: 'Talk: @ shop.example', matches: 2 }, { label: 'Talk:a', matches: 1 }]);
    expect(got.matchedLinks).toBe(2);
  });

  it('swallows a rule whose matching itself throws, as broken stored data can', () => {
    const broken = { fragment: undefined as unknown as string, site: null };
    expect(ignoreDecision([broken], model({ links: [{ href: 'https://shop.example/a', label: 'a', role: 'nav' }] }))).toEqual({ inForce: 1, matched: [], matchedLinks: 0 });
  });

  it('does not let a malformed link or rule break the report', () => {
    const m = model({ url: 'not a url', links: [{ href: 'https://x/', label: 'x', role: 'nav' }] });
    expect(ignoreDecision([{ fragment: 'x', site: null }], m).inForce).toBe(1);
    expect(() => ignoreDecision([{ fragment: 'x', site: null }], { ...m, links: undefined as unknown as SiteModel['links'] })).not.toThrow();
  });

  it('derives room, poster, door and podium facts from the plan, or none without rooms', () => {
    expect(roomDecision(undefined)).toEqual({ count: 0, posters: 0, doors: 0 });
    expect(roomDecision(null)).toEqual({ count: 0, posters: 0, doors: 0 });
    expect(roomDecision(plan())).toEqual({ count: 0, posters: 0, doors: 0 });
    const p = plan({ rooms: [
      room({ posters: [{}, {}], doors: [{}], sign: { page: { forms: [form({ label: 'Add Pico' })] } } }),
      room({ posters: [{}], doors: [{}, {}, {}], sign: { page: {} } }),
    ] }) as BuildingPlan;
    expect(roomDecision(p)).toEqual({ count: 2, posters: 3, doors: 4, podiumForm: 'Add Pico' });
    const unnamed = plan({ rooms: [room({ sign: { page: { forms: [form({ label: '', id: 'f0' })] } } })] }) as BuildingPlan;
    expect(roomDecision(unnamed).podiumForm).toBe('f0');
    const trulyUnnamed = plan({ rooms: [room({ sign: { page: { forms: [form({ label: '', id: '' })] } } })] }) as BuildingPlan;
    expect(roomDecision(trulyUnnamed).podiumForm).toBe('Unnamed form');
    const nonForms = plan({ rooms: [room({ sign: { page: { forms: [{ kind: 'paragraph' }] } } })] }) as BuildingPlan;
    expect(roomDecision(nonForms).podiumForm).toBeUndefined();
    const sparse = { rooms: [{ index: 0 }] } as BuildingPlan;
    expect(roomDecision(sparse)).toEqual({ count: 1, posters: 0, doors: 0 });
  });
});

describe('formAttention and decisionView', () => {
  it('reports focused fields and non-idle outcomes, without taking values', () => {
    const f = form({ runtime: { controls: { qty: { value: '7', checked: false, disabled: false, customValidity: '' } }, focus: 'qty', caret: 1, errors: {}, status: 'client', message: 'ZZ codes are not accepted', keyboard: true } });
    expect(formAttention(model({ blocks: [f] }))).toEqual([{ formId: 'f', formLabel: 'Add Pico', controlId: 'qty', controlLabel: 'Quantity', keyboard: true, status: 'client', message: 'ZZ codes are not accepted' }]);
    const noFocus = form({ runtime: { controls: {}, errors: {}, status: 'success', message: '  Saved.  ' } });
    expect(formAttention(model({ blocks: [noFocus] }))).toEqual([expect.objectContaining({ controlId: '', controlLabel: '', keyboard: false, status: 'success', message: 'Saved.' })]);
    const settled = form({ runtime: { controls: {}, errors: {}, status: 'idle' } });
    expect(formAttention(model({ blocks: [settled] }))).toEqual([]);
    expect(formAttention(model({ blocks: [form({ runtime: undefined })] }))).toEqual([]);
    expect(formAttention(model({ blocks: [{ kind: 'paragraph' } as Block] }))).toEqual([]);
    expect(formAttention(undefined)).toEqual([]);
    const missingControl = form({ runtime: { controls: {}, focus: 'gone', errors: {}, status: 'idle' } });
    expect(formAttention(model({ blocks: [missingControl] }))).toEqual([]);
    const missingControlWithOutcome = form({ runtime: { controls: {}, focus: 'gone', errors: {}, status: 'error', message: 'Refused' } });
    expect(formAttention(model({ blocks: [missingControlWithOutcome] }))).toEqual([expect.objectContaining({ controlId: '', controlLabel: '', status: 'error', message: 'Refused' })]);
    const unlabeled = form({ id: '', label: '', runtime: { controls: {}, focus: 'qty', errors: {}, status: 'idle' } });
    expect(formAttention(model({ blocks: [unlabeled] })).map((f) => f.formLabel)).toEqual(['Form']);
    const onlyId = form({ id: 'only-id', label: '', runtime: { controls: {}, focus: 'qty', errors: {}, status: 'idle' } });
    expect(formAttention(model({ blocks: [onlyId] })).map((f) => f.formLabel)).toEqual(['only-id']);
    const nameControl = form({ controls: [{ id: 'qty', tag: 'input', type: 'text', label: '', name: 'quantity', value: '', disabled: false, readOnly: false, required: false, visible: true }], runtime: { controls: {}, focus: 'qty', errors: {}, status: 'idle' } });
    expect(formAttention(model({ blocks: [nameControl] }))[0].controlLabel).toBe('quantity');
    const idControl = form({ controls: [{ id: 'qty', tag: 'input', type: 'text', label: '', value: '', disabled: false, readOnly: false, required: false, visible: true }], runtime: { controls: {}, focus: 'qty', errors: {}, status: 'idle' } });
    expect(formAttention(model({ blocks: [idControl] }))[0].controlLabel).toBe('qty');
    const statusless = form({ runtime: { controls: {}, focus: 'qty', errors: {} } as unknown as FormBlock['runtime'] });
    expect(formAttention(model({ blocks: [statusless] }))[0]).toMatchObject({ status: 'idle', keyboard: false });
    const missingFormBlocks = formAttention({ ...model(), blocks: undefined } as unknown as SiteModel);
    expect(missingFormBlocks).toEqual([]);
  });

  it('builds derived page, plan, block, link, focus and intelligence facts, or null without a cabin', () => {
    expect(decisionView(null)).toBeNull();
    const m = model({
      title: 'A shop', problem: 'Too large', problemStatus: 413,
      blocks: [{ kind: 'heading' } as Block, form({ runtime: { controls: {}, focus: 'qty', errors: {}, status: 'validation', message: 'Required' } })],
      links: [{ href: 'https://shop.example/Talk:a', label: 'a', role: 'nav' }],
    });
    const planned = model({ blocks: [{ kind: 'heading' } as Block], links: [] });
    const p = plan({
      rooms: [room({ posters: [{}], doors: [{}, {}], sign: { page: { forms: [form({ label: 'Buy now' })] } } })],
      intelligence: { diagnostics: [{ id: 'i1', kind: 'podium', subject: 'Buy now', action: 'podium', reason: 'only POST' }] },
    }) as BuildingPlan;
    const view = decisionView(building({ url: 'https://shop.example/entry?x=1', model: m, formsModel: planned, plan: p }), [{ fragment: 'Talk:', site: null }])!;
    expect(view).toMatchObject({
      buildingUrl: 'https://shop.example/entry?x=1', modelUrl: 'https://shop.example/start', title: 'A shop', problem: 'Too large', problemStatus: 413,
      sourceBlockTotal: 2, plannedBlockTotal: 1, sourceLinks: 1, plannedLinks: 0,
      ignore: { inForce: 1, matchedLinks: 1, matched: [{ label: 'Talk:', matches: 1 }] },
      rooms: { count: 1, posters: 1, doors: 2, podiumForm: 'Buy now' },
      intelligence: { status: 'present', omitted: 0, diagnostics: [expect.objectContaining({ id: 'i1', action: 'podium' })] },
    });
    expect(view.sourceBlocks).toEqual([{ kind: 'heading', count: 1 }, { kind: 'form', count: 1 }]);
    expect(view.plannedBlocks).toEqual([{ kind: 'heading', count: 1 }]);
    expect(view.forms).toEqual([]); // focus is read from the planned page, which has none here
  });

  it('omits problem status, plan and model URL when absent, and reads focus from the planned page', () => {
    const focusForm = form({ runtime: { controls: {}, focus: 'qty', errors: {}, status: 'idle' } });
    const view = decisionView(building({ formsModel: model({ blocks: [focusForm], links: [] }) }))!;
    expect(view.problem).toBeUndefined();
    expect(view.problemStatus).toBeUndefined();
    expect(view.modelUrl).toBeUndefined();
    expect(view.rooms).toEqual({ count: 0, posters: 0, doors: 0 });
    expect(view.intelligence).toEqual({ status: 'absent' });
    expect(view.forms).toEqual([expect.objectContaining({ controlId: 'qty', controlLabel: 'Quantity', keyboard: false })]);
  });

  it('tolerates incomplete page models and empty titles/links, as older fixtures can be', () => {
    const incomplete = { ...model(), title: '', blocks: undefined, links: undefined } as unknown as SiteModel;
    const planned = { ...model(), blocks: undefined, links: undefined } as unknown as SiteModel;
    const view = decisionView(building({ model: incomplete, formsModel: planned }))!;
    expect(view).toMatchObject({ title: 'Untitled page', sourceBlockTotal: 0, plannedBlockTotal: 0, sourceLinks: 0, plannedLinks: 0, sourceBlocks: [], plannedBlocks: [] });
  });
});
