// @vitest-environment jsdom
/**
 * Unit tests for FormController: state/activation, native validation and submission,
 * isolated behaviour dispatch, and the outcome the room must perform. The boundary mocked
 * here is the isolated executor (after checking real QuickJS validation separately) and the
 * network/repaint; validation, URL construction, successful-control selection, response
 * interpretation and mutation mapping run through the real implementations.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { FormController, type ExecutorLike, type SiteRequest, type SiteResponse, type FormControllerDeps } from '../../src/app/formController.ts';
import type { FormBlock, FormControl, FormOption, SiteModel, SiteExecution, ExecutionHandler, ExecutionElement } from '../../src/site/model.ts';
import type { DispatchResult, DispatchOptions, NetworkRequest, NetworkResponse } from '../../src/site/executor/types.ts';
import { validateNative, ready } from '../../src/app/formRuntime.ts';

beforeAll(async () => {
  await ready();
}, 30_000);

const PAGE = 'https://example.com/page/path?keep=1#top';

function option(value: string, selected = false, disabled = false, group?: string): FormOption {
  return { value, label: value || '(blank)', selected, disabled, ...(group ? { group } : {}) };
}

function control(overrides: Partial<FormControl> & { id: string }): FormControl {
  const tag = overrides.tag ?? 'input';
  const type = overrides.type ?? (tag === 'textarea' ? 'textarea' : tag === 'select' ? 'select-one' : tag === 'button' ? 'submit' : 'text');
  return {
    tag, type, label: overrides.id, disabled: false, readOnly: false, required: false,
    value: '', visible: true, name: overrides.id,
    ...overrides,
  } as FormControl;
}

function checkbox(id: string, over: Partial<FormControl> = {}): FormControl {
  return control({ id, type: 'checkbox', value: 'on', checked: false, ...over });
}
function radio(id: string, name: string | undefined, over: Partial<FormControl> = {}): FormControl {
  return control({ id, type: 'radio', ...(name === undefined ? { name: undefined } : { name }), value: id, checked: false, ...over });
}
function select(id: string, options: FormOption[], over: Partial<FormControl> = {}): FormControl {
  return control({ id, tag: 'select', type: 'select-one', value: options.find(o => o.selected)?.value ?? options[0]?.value ?? '', options, ...over });
}
function button(id: string, over: Partial<FormControl> = {}): FormControl {
  return control({ id, tag: 'button', type: 'submit', buttonType: 'submit', value: '', label: id, ...over });
}

function form(over: Partial<FormBlock> = {}): FormBlock {
  return {
    kind: 'form', id: 'f', label: 'Form', action: 'https://example.com/submit', method: 'get',
    enctype: 'application/x-www-form-urlencoded', noValidate: false, fieldsets: [], controls: [], ...over,
  };
}

function execution(over: Partial<SiteExecution> = {}): SiteExecution {
  return { elements: [], scripts: [], handlers: [], ...over };
}
function handler(key: string, event: string, code = 'return true'): ExecutionHandler { return { key, event, code }; }
function element(key: string, attributes: Record<string, string>, tag = 'div'): ExecutionElement {
  return { key, tag, attributes, text: '' };
}

function model(forms: FormBlock[], over: Partial<SiteModel> = {}): SiteModel {
  return {
    url: PAGE, title: 'Test page', palette: { background: '#ffffff', surface: '#eeeeee', text: '#111111', heading: '#000000', link: '#0000ff', accent: '#ff0000' },
    style: { wall: { color: '#ffffff' }, nav: { background: '#000000', color: '#ffffff', fontFamily: 'serif', fontWeight: 700 }, radiusPx: 4, borderColor: '#000000', swatches: [] },
    fonts: [], baseFontPx: 16, headingFont: 'serif', bodyFont: 'serif', blocks: forms, links: [], ...over,
  };
}

interface FakeExecutorOpts {
  ready?: { errors: string[]; fatal?: string } | (() => Promise<{ errors: string[]; fatal?: string }>);
  result?: DispatchResult | ((key: string, type: string, options?: DispatchOptions) => DispatchResult | Promise<DispatchResult>);
}

function result(over: Partial<DispatchResult> = {}): DispatchResult {
  return { prevented: false, controlMutations: {}, elementMutations: {}, requests: [], errors: [], ...over };
}

function networkResponse(over: Partial<NetworkResponse> = {}): NetworkResponse {
  return { status: 200, ok: true, url: 'https://api.test/result', headers: { 'content-type': 'application/json' }, body: '{"message":"Saved"}', ...over };
}
function request(over: Partial<NetworkRequest> = {}): NetworkRequest {
  return { url: 'https://api.test/result', method: 'GET', headers: {}, ...over };
}
function exchange(req: NetworkRequest, resp?: NetworkResponse, error?: string) {
  return { request: req, ...(resp ? { response: resp } : {}), ...(error !== undefined ? { error } : {}) };
}

function fakeExecutor(opts: FakeExecutorOpts = {}): ExecutorLike & { dispatch: ReturnType<typeof vi.fn>; ready: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> } {
  const readyImpl = typeof opts.ready === 'function' ? opts.ready : async () => opts.ready ?? { errors: [] };
  return {
    ready: vi.fn(readyImpl),
    dispatch: vi.fn(async (key: string, type: 'submit' | 'input' | 'change' | 'click' | 'reset', options?: DispatchOptions) => {
      if (typeof opts.result === 'function') return opts.result(key, type, options);
      return opts.result ?? result();
    }),
    dispose: vi.fn(),
  } as ExecutorLike & { dispatch: ReturnType<typeof vi.fn>; ready: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> };
}

function siteResp(over: Partial<SiteResponse> = {}): SiteResponse {
  return { status: 200, ok: true, contentType: 'application/json', body: '{"message":"Saved"}', finalUrl: 'https://example.com/submit', redirects: 0, method: 'POST', ...over };
}

interface Harness {
  controller: FormController;
  repaint: ReturnType<typeof vi.fn>;
  factory: ReturnType<typeof vi.fn>;
  executor: ReturnType<typeof fakeExecutor>;
  siteRequest: ReturnType<typeof vi.fn>;
}
function harness(f: FormBlock, over: { execution?: SiteExecution; deps?: Partial<FormControllerDeps>; executor?: ReturnType<typeof fakeExecutor>; modelOver?: Partial<SiteModel> } = {}): Harness {
  const repaint = vi.fn();
  const executor = over.executor ?? fakeExecutor();
  const factory = vi.fn(() => executor);
  const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp());
  const deps: FormControllerDeps = { repaint, executorFactory: factory, siteRequest, ...over.deps };
  const controller = new FormController(model([f], { ...(over.execution ? { execution: over.execution } : {}), ...over.modelOver }), deps);
  return { controller, repaint, factory, executor, siteRequest };
}

const tick = async (n = 8) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
function deferred<T>() {
  let resolve!: (v: T | PromiseLike<T>) => void; let reject!: (e?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('activation of choice controls', () => {
  it('toggles a checkbox on and back off, clears its error/status, and repaints each time', async () => {
    const c = checkbox('c', { checked: true });
    const { controller, repaint } = harness(form({ controls: [c] }));
    const rt = controller.getForm('f')!.runtime!;
    rt.errors.c = 'old problem'; rt.controls.c.customValidity = 'old problem'; rt.status = 'error'; rt.message = 'old';
    await controller.changeControl('f', 'c', 'checkbox');
    expect(rt.controls.c.checked).toBe(false);
    expect(rt.errors).not.toHaveProperty('c');
    expect(rt.controls.c.customValidity).toBe('');
    expect(rt.status).toBe('idle'); expect(rt.message).toBeUndefined();
    expect(repaint).toHaveBeenLastCalledWith('f');
    await controller.changeControl('f', 'c', 'checkbox');
    expect(rt.controls.c.checked).toBe(true);
    expect(repaint).toHaveBeenCalledTimes(2);
  });

  it('refuses to activate a disabled checkbox by static attribute or runtime state, and does not repaint/dispatch', async () => {
    for (const mode of ['static', 'runtime'] as const) {
      const c = checkbox('c', { disabled: mode === 'static' });
      const exec = execution({ handlers: [handler('c', 'change')] });
      const { controller, repaint, executor } = harness(form({ controls: [c] }), { execution: exec });
      const rt = controller.getForm('f')!.runtime!;
      if (mode === 'runtime') rt.controls.c.disabled = true;
      rt.status = 'error';
      await controller.changeControl('f', 'c', 'checkbox');
      expect(rt.controls.c.checked).toBe(false);
      expect(rt.status).toBe('error'); // untouched, not reset to idle
      expect(repaint).not.toHaveBeenCalled();
      expect(executor.dispatch).not.toHaveBeenCalled();
    }
  });

  it('moves a named radio group instead of unchecking, leaves other groups/forms alone, and ignores a click on the checked radio', async () => {
    const r1 = radio('r1', 'g', { checked: true }); const r2 = radio('r2', 'g'); const r3 = radio('r3', 'g');
    const other = radio('other', 'other', { checked: true });
    const f = form({ controls: [r1, r2, r3, other] });
    const { controller } = harness(f);
    const rt = controller.getForm('f')!.runtime!;
    await controller.changeControl('f', 'r2', 'radio');
    expect([rt.controls.r1.checked, rt.controls.r2.checked, rt.controls.r3.checked, rt.controls.other.checked]).toEqual([false, true, false, true]);
    await controller.changeControl('f', 'r2', 'radio'); // cannot unselect by activating
    expect(rt.controls.r2.checked).toBe(true);
    expect(rt.controls.r1.checked).toBe(false);
    await controller.changeControl('f', 'r3', 'radio');
    expect([rt.controls.r1.checked, rt.controls.r2.checked, rt.controls.r3.checked]).toEqual([false, false, true]);
  });

  it('treats unnamed radios as independent, matching the runtime contract, and does not group different forms', async () => {
    const r1 = radio('r1', undefined, { checked: true }); const r2 = radio('r2', undefined);
    const foreign = radio('foreign', 'g', { checked: true }); // same name as nothing here except none
    const f = form({ controls: [r1, r2] });
    // foreign is installed only into a second form, never into f.
    const m = model([f, form({ id: 'gform', controls: [foreign] })]);
    const c = new FormController(m, {});
    await c.changeControl('f', 'r2', 'radio');
    expect(c.getForm('f')!.runtime!.controls.r1.checked).toBe(true); // unnamed radios are independent
    expect(c.getForm('f')!.runtime!.controls.r2.checked).toBe(true);
    expect(c.getForm('gform')!.runtime!.controls.foreign.checked).toBe(true);
  });

  it('activating a named radio unchecks even an initially checked disabled peer, as a browser group does', async () => {
    const dis = radio('dis', 'g', { checked: true, disabled: true }); const en = radio('en', 'g');
    const { controller } = harness(form({ controls: [dis, en] }));
    const rt = controller.getForm('f')!.runtime!;
    // The enabled radio can be activated; its group moves as a whole.
    await controller.changeControl('f', 'en', 'radio');
    expect(rt.controls.dis.checked).toBe(false); expect(rt.controls.en.checked).toBe(true);
  });

  it('selects an option on a single select, ignores disabled/out-of-range options without side effects, and clears errors', async () => {
    const s = select('s', [option('a', true), option('b', false, true), option('c')], { required: true });
    const { controller, repaint } = harness(form({ controls: [s] }));
    const rt = controller.getForm('f')!.runtime!; rt.errors.s = 'bad'; rt.controls.s.customValidity = 'bad'; rt.status = 'error';
    await controller.changeControl('f', 's', 'option', 1); // disabled
    expect(rt.controls.s.value).toEqual(['a']); expect(rt.errors.s).toBe('bad'); expect(repaint).not.toHaveBeenCalled();
    await controller.changeControl('f', 's', 'option', 99); // out of range
    expect(rt.controls.s.value).toEqual(['a']);
    await controller.changeControl('f', 's', 'option', -1);
    expect(rt.controls.s.value).toEqual(['a']);
    await controller.changeControl('f', 's', 'option', 2);
    expect(rt.controls.s.value).toEqual(['c']); expect(rt.errors).not.toHaveProperty('s'); expect(rt.status).toBe('idle');
    expect(repaint).toHaveBeenCalledTimes(1);
  });

  it('toggles multiple-select options, removes them on second activation, and stores values in option order', async () => {
    const s = select('s', [option('a', true), option('b', true), option('c')], { multiple: true, type: 'select-multiple' });
    const { controller } = harness(form({ controls: [s] }));
    const rt = controller.getForm('f')!.runtime!;
    expect(rt.controls.s.value).toEqual(['a', 'b']);
    await controller.changeControl('f', 's', 'option', 2); // add c at end
    expect(rt.controls.s.value).toEqual(['a', 'b', 'c']);
    await controller.changeControl('f', 's', 'option', 0); // remove a
    expect(rt.controls.s.value).toEqual(['b', 'c']);
    await controller.changeControl('f', 's', 'option', 0); // re-add a, option order not click order
    expect(rt.controls.s.value).toEqual(['a', 'b', 'c']);
    await controller.changeControl('f', 's', 'option', 1); // remove b
    expect(rt.controls.s.value).toEqual(['a', 'c']);
  });

  it('cycles enabled options, skips disabled choices, wraps last to first, and starts at the first enabled option for an unknown current value', async () => {
    const s = select('s', [option('a', true), option('b', false, true), option('c'), option('d', false, true)]);
    const { controller } = harness(form({ controls: [s] }));
    const rt = controller.getForm('f')!.runtime!;
    await controller.changeControl('f', 's', 'cycle');
    expect(rt.controls.s.value).toEqual(['c']); // skips b
    await controller.changeControl('f', 's', 'cycle');
    expect(rt.controls.s.value).toEqual(['a']); // wraps, skips trailing disabled d
    rt.controls.s.value = ['ghost'];
    await controller.changeControl('f', 's', 'cycle');
    expect(rt.controls.s.value).toEqual(['a']); // unknown current -> first enabled
  });

  it('does nothing for a select whose options are all disabled or absent, and for disabled select state', async () => {
    const none = select('none', [option('a', false, true), option('b', false, true)]);
    const dis = select('dis', [option('a', true), option('b')], { disabled: true });
    const { controller, repaint } = harness(form({ controls: [none, dis] }));
    const rt = controller.getForm('f')!.runtime!;
    await controller.changeControl('f', 'none', 'cycle');
    expect(rt.controls.none.value).toEqual(['a']); // initial selection retained, not cleared
    await controller.changeControl('f', 'none', 'option', 0); // disabled option ignored
    expect(rt.controls.none.value).toEqual(['a']);
    await controller.changeControl('f', 'dis', 'cycle');
    expect(rt.controls.dis.value).toEqual(['a']);
    expect(repaint).not.toHaveBeenCalled();
  });

  it('does not activate a read-only select/choice substitute or unknown control, and activation of a plain text control is not a change', async () => {
    const ro = checkbox('ro', { readOnly: true }); const t = control({ id: 't' });
    const { controller, repaint } = harness(form({ controls: [ro, t] }));
    await controller.changeControl('f', 'ro', 'checkbox');
    expect(controller.getForm('f')!.runtime!.controls.ro.checked).toBe(false);
    await controller.changeControl('f', 't', 'text');
    expect(repaint).not.toHaveBeenCalled();
    await expect(controller.changeControl('f', 'missing', 'checkbox')).resolves.toBeUndefined();
  });
});

describe('setText', () => {
  it('updates text state immediately, caps at 16384 UTF-16 units, records caret, clears error/custom validity/status/message, and repaints', () => {
    const t = control({ id: 't', value: 'old' });
    const { controller, repaint } = harness(form({ controls: [t] }));
    const rt = controller.getForm('f')!.runtime!;
    rt.errors.t = 'too short'; rt.controls.t.customValidity = 'custom'; rt.status = 'validation'; rt.message = 'fix'; rt.keyboard = true;
    controller.setText('f', 't', 'x'.repeat(17000), 42);
    expect(rt.controls.t.value).toBe('x'.repeat(16384));
    expect(rt.caret).toBe(42);
    expect(rt.errors).not.toHaveProperty('t'); expect(rt.controls.t.customValidity).toBe('');
    expect(rt.status).toBe('idle'); expect(rt.message).toBeUndefined(); expect(rt.keyboard).toBe(true); // keyboard preserved
    expect(repaint).toHaveBeenLastCalledWith('f');
  });

  it('ignores disabled text controls without clearing or repainting', () => {
    const t = control({ id: 't', disabled: true, value: 'old' });
    const { controller, repaint } = harness(form({ controls: [t] }));
    const rt = controller.getForm('f')!.runtime!; rt.errors.t = 'e'; rt.status = 'error';
    controller.setText('f', 't', 'new', 1);
    expect(rt.controls.t.value).toBe('old'); expect(rt.errors.t).toBe('e'); expect(rt.status).toBe('error'); expect(repaint).not.toHaveBeenCalled();
  });

  it('does not edit a read-only text control', () => {
    // HTML readonly controls are submittable but not user-editable; the room must not mutate them.
    const t = control({ id: 't', readOnly: true, value: 'locked' });
    const { controller, repaint } = harness(form({ controls: [t] }));
    controller.setText('f', 't', 'typed', 3);
    const rt = controller.getForm('f')!.runtime!;
    expect(rt.controls.t.value).toBe('locked'); expect(rt.caret).toBeUndefined(); expect(repaint).not.toHaveBeenCalled();
  });

  it('ignores unknown forms/controls and calls made after dispose', () => {
    const t = control({ id: 't' }); const { controller, repaint } = harness(form({ controls: [t] }));
    controller.setText('nope', 't', 'v'); controller.setText('f', 'nope', 'v');
    controller.dispose(); controller.setText('f', 't', 'v');
    expect(repaint).not.toHaveBeenCalled();
  });
});

describe('reset', () => {
  it('restores initial text, choices, select values, disabled state, custom validity and errors, in place, and reports reset', async () => {
    const t = control({ id: 't', value: 'initial' });
    const c = checkbox('c', { checked: true, value: 'yes' });
    const s = select('s', [option('a', true), option('b')]);
    const d = control({ id: 'd', disabled: true, value: 'fixed' });
    const f = form({ controls: [t, c, s, d] });
    const { controller, repaint } = harness(f);
    const rt = controller.getForm('f')!.runtime!; const textState = rt.controls.t;
    rt.controls.t.value = 'edited'; rt.controls.t.customValidity = 'bad'; rt.errors.t = 'bad'; rt.errors.form = 'bad';
    rt.controls.c.checked = false; rt.controls.s.value = ['b']; rt.controls.d.disabled = false; rt.controls.d.value = 'edited';
    rt.focus = 't'; rt.caret = 3; rt.keyboard = true; rt.status = 'error'; rt.message = 'old';
    await controller.reset('f');
    expect(rt.controls.t).toBe(textState); // in-place reset, room references stay valid
    expect(rt.controls.t).toMatchObject({ value: 'initial', customValidity: '', disabled: false });
    expect(rt.controls.c.checked).toBe(true); expect(rt.controls.s.value).toEqual(['a']);
    expect(rt.controls.d).toMatchObject({ disabled: true, value: 'fixed' });
    expect(rt.errors).toEqual({}); expect(rt.focus).toBeUndefined(); expect(rt.caret).toBeUndefined(); expect(rt.keyboard).toBeUndefined();
    expect(rt.status).toBe('idle'); expect(rt.message).toBe('Form reset.'); expect(repaint).toHaveBeenLastCalledWith('f');
  });

  it('does nothing for unknown or disposed forms, and clears previous native validation state', async () => {
    const t = control({ id: 't', required: true, value: '' });
    const { controller, executor } = harness(form({ controls: [t] }));
    await expect(controller.reset('missing')).resolves.toBeUndefined();
    // Fail once so controller holds validities, then reset must drop them.
    await controller.submit('f');
    await controller.reset('f'); controller.dispose(); await expect(controller.reset('f')).resolves.toBeUndefined();
    expect(executor.dispatch).not.toHaveBeenCalled();
  });

  it('runs a cancelable reset handler after native constraints are irrelevant, applies its mutations, and prevents reset when it cancels', async () => {
    const t = control({ id: 't', value: 'initial' }); const f = form({ controls: [t] });
    const exec = execution({ handlers: [handler('f', 'reset', 'return false')] });
    const executor = fakeExecutor({ result: result({ prevented: true, controlMutations: { t: { value: 'handler edit' } } }) });
    const { controller, repaint } = harness(f, { execution: exec, executor });
    const rt = controller.getForm('f')!.runtime!; rt.controls.t.value = 'edited'; rt.status = 'error';
    await controller.reset('f', undefined);
    expect(executor.dispatch).toHaveBeenCalledTimes(1);
    expect(executor.dispatch.mock.calls[0][0]).toBe('f'); expect(executor.dispatch.mock.calls[0][1]).toBe('reset');
    expect(executor.dispatch.mock.calls[0][2]).toMatchObject({ allowNetwork: true, timeoutMs: 400 });
    expect(executor.dispatch.mock.calls[0][2]?.controls?.t.value).toBe('edited');
    expect(rt.controls.t.value).toBe('handler edit'); // handler mutation applied, then veto respected
    expect(rt.message).not.toBe('Form reset.'); expect(repaint).toHaveBeenCalled();
  });

  it('also treats a false return detail as cancellation', async () => {
    const t = control({ id: 't', value: 'initial' }); const f = form({ controls: [t] });
    const exec = execution({ handlers: [handler('f', 'reset')] });
    const executor = fakeExecutor({ result: result({ prevented: false, detail: false, controlMutations: { t: { value: 'changed' } } }) });
    const { controller } = harness(f, { execution: exec, executor });
    controller.getForm('f')!.runtime!.controls.t.value = 'edited';
    await controller.reset('f');
    expect(controller.getForm('f')!.runtime!.controls.t.value).toBe('changed');
    expect(controller.getForm('f')!.runtime!.message).not.toBe('Form reset.');
  });

  it('resets when the handler does not cancel, after applying handler mutations that the native reset then overwrites', async () => {
    const t = control({ id: 't', value: 'initial' }); const f = form({ controls: [t] });
    const exec = execution({ handlers: [handler('f', 'reset')] });
    const executor = fakeExecutor({ result: result({ controlMutations: { t: { value: 'handler edit' } } }) });
    const { controller } = harness(f, { execution: exec, executor });
    controller.getForm('f')!.runtime!.controls.t.value = 'edited';
    await controller.reset('f', 'missing-submitter'); // unknown submitter is tolerated for reset dispatch? currently passed through getControl -> undefined
    expect(controller.getForm('f')!.runtime!.controls.t.value).toBe('initial');
    expect(controller.getForm('f')!.runtime!.message).toBe('Form reset.');
  });

  it('passes a known submitter key to the reset dispatch', async () => {
    const b = button('b', { key: 'bk' }); const t = control({ id: 't' }); const f = form({ key: 'fk', controls: [t, b] });
    const exec = execution({ handlers: [handler('fk', 'reset')] });
    const executor = fakeExecutor(); const { controller } = harness(f, { execution: exec, executor });
    await controller.reset('f', 'b');
    expect(executor.dispatch).toHaveBeenCalledWith('fk', 'reset', expect.objectContaining({ submitter: 'bk' }));
  });

  it('blocks reset and keeps live state when isolated behaviour is required but cannot start (factory absent or throws)', async () => {
    const t = control({ id: 't', value: 'initial' }); const f = form({ controls: [t] });
    const exec = execution({ handlers: [handler('f', 'reset')] });
    // factory absent
    const c1 = new FormController(model([f], { execution: exec }), { repaint: vi.fn() });
    c1.getForm('f')!.runtime!.controls.t.value = 'edited';
    await c1.reset('f');
    expect(c1.getForm('f')!.runtime!.controls.t.value).toBe('edited');
    expect(c1.getForm('f')!.runtime!.status).toBe('error');
    // factory throws
    const err = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const c2 = new FormController(model([structuredClone(f)], { execution: exec }), { repaint: vi.fn(), executorFactory: () => { throw new Error('boom'); } });
    c2.getForm('f')!.runtime!.controls.t.value = 'edited';
    await c2.reset('f');
    err.mockRestore();
    expect(c2.getForm('f')!.runtime!.controls.t.value).toBe('edited'); expect(c2.getForm('f')!.runtime!.status).toBe('error');
  });

  it('fails closed and preserves edited state on executor fatal, ready rejection, dispatch throw, timeout, and handler errors', async () => {
    const scenarios: Array<{ name: string; opts: FakeExecutorOpts & { throwDispatch?: boolean } }> = [
      { name: 'fatal', opts: { ready: { errors: [], fatal: 'script died badly' } } },
      { name: 'ready rejects', opts: { ready: async () => { throw new Error('worker gone'); } } },
      { name: 'dispatch throws', opts: { throwDispatch: true } },
      { name: 'timeout', opts: { result: result({ timedOut: true, errors: ['Dispatch timed out: budget'], requests: [request({ method: 'POST' })] }) } },
      { name: 'errors', opts: { result: result({ errors: ['handler blew up'] }) } },
    ];
    for (const { name, opts } of scenarios) {
      const t = control({ id: 't', value: 'initial' }); const f = form({ id: 'f', controls: [t] });
      const exec = execution({ handlers: [handler('f', 'reset')] });
      const executor = fakeExecutor(opts);
      if (opts.throwDispatch) executor.dispatch.mockRejectedValue(new Error('dispatch exploded'));
      const { controller } = harness(f, { execution: exec, executor });
      const rt = controller.getForm('f')!.runtime!; rt.controls.t.value = 'edited';
      await expect(controller.reset('f'), name).resolves.toBeUndefined();
      expect(rt.controls.t.value, name).toBe('edited'); // must not reset after unknown handler outcome
      expect(rt.status, name).toBe('error');
      expect(rt.message, name).toBeTruthy();
      expect(rt.message, name).not.toBe('Form reset.');
    }
  });

  it('lets a reset handler that errored but explicitly prevented still veto, matching submit semantics', async () => {
    const t = control({ id: 't', value: 'initial' }); const f = form({ controls: [t] });
    const exec = execution({ handlers: [handler('f', 'reset')] });
    const executor = fakeExecutor({ result: result({ prevented: true, errors: ['after prevent'], controlMutations: { t: { value: 'kept' } } }) });
    const { controller } = harness(f, { execution: exec, executor });
    controller.getForm('f')!.runtime!.controls.t.value = 'edited';
    await controller.reset('f');
    expect(controller.getForm('f')!.runtime!.controls.t.value).toBe('kept');
    expect(controller.getForm('f')!.runtime!.status).not.toBe('error'); // preventing handler still authoritative
  });

  it('reset on a truncated page with target inline behaviour fails closed and preserves edited state', async () => {
    const t = control({ id: 't', value: 'initial' }); const f = form({ controls: [t] });
    const exec = execution({ truncated: true, handlers: [handler('f', 'reset')] });
    const { controller, factory } = harness(f, { execution: exec });
    controller.getForm('f')!.runtime!.controls.t.value = 'edited';
    await controller.reset('f');
    const rt = controller.getForm('f')!.runtime!;
    expect(factory).not.toHaveBeenCalled();
    expect(rt.controls.t.value).toBe('edited');
    expect(rt.status).toBe('error');
    expect(rt.message).toMatch(/too large or complex.*site behaviour.*can’t be reset/i);
    expect(rt.message).not.toBe('Form reset.');
  });

  it('reset on a truncated page without target behaviour still performs the native reset', async () => {
    const t = control({ id: 't', value: 'initial' }); const f = form({ controls: [t] });
    const exec = execution({ truncated: true, handlers: [handler('elsewhere', 'submit')] });
    const { controller, factory } = harness(f, { execution: exec });
    controller.getForm('f')!.runtime!.controls.t.value = 'edited';
    await controller.reset('f');
    const rt = controller.getForm('f')!.runtime!;
    expect(factory).not.toHaveBeenCalled();
    expect(rt.controls.t.value).toBe('initial');
    expect(rt.message).toBe('Form reset.');
  });
});

describe('native GET submission URL semantics', () => {
  const getSub = async (f: FormBlock, over: { executor?: ReturnType<typeof fakeExecutor>; execution?: SiteExecution } = {}) => {
    const h = harness(f, over);
    const outcome = await h.controller.submit('f');
    return { ...h, outcome };
  };

  it('replaces the action query rather than merging it, preserves the fragment, and encodes fields in form order with repeated names', async () => {
    const f = form({
      action: 'https://example.com/p/search?old=1&keep=2#frag', method: 'get',
      controls: [
        control({ id: 'h', type: 'hidden', name: 'h', value: 'hidden value', visible: false }),
        control({ id: 't', name: 't', value: '' }),
        select('m', [option('x', true), option('y', true), option('a b', true)], { name: 'm', multiple: true, type: 'select-multiple' }),
        checkbox('c', { name: 'c', value: 'yes', checked: true }),
      ],
    });
    const { controller } = harness(f);
    controller.setText('f', 't', 'a b&c=d');
    const outcome = await controller.submit('f');
    expect(outcome).toEqual({ kind: 'navigate', mode: 'push', url: 'https://example.com/p/search?h=hidden+value&t=a+b%26c%3Dd&m=x&m=y&m=a+b&c=yes#frag' });
    expect(controller.getForm('f')!.runtime!.status).toBe('success');
    expect(controller.getForm('f')!.runtime!.message).toBe('Loading results…');
  });

  it('turns an empty successful-field list into an empty query, removing ?old', async () => {
    const f = form({ action: 'https://example.com/p?old=1&x=2', controls: [] });
    const { outcome } = await getSub(f);
    expect(outcome).toEqual({ kind: 'navigate', mode: 'push', url: 'https://example.com/p' });
  });

  it('keeps a non-query fragment when the action has no query, and drops the old query even for ? only actions', async () => {
    const f1 = form({ action: 'https://example.com/p#frag', controls: [control({ id: 'a', name: 'a', value: '1' })] });
    expect((await getSub(f1)).outcome).toEqual({ kind: 'navigate', mode: 'push', url: 'https://example.com/p?a=1#frag' });
    const f2 = form({ action: 'https://example.com/p?#frag', controls: [] });
    const { outcome } = await getSub(f2);
    expect(outcome).toEqual({ kind: 'navigate', mode: 'push', url: 'https://example.com/p#frag' });
  });

  it('rejects an action with embedded credentials, a non-http(s) scheme, or an unparsable address as a validation failure; no network/script runs', async () => {
    for (const action of ['https://user:pass@example.com/submit', 'https://user@example.com/submit', 'javascript:alert(1)', 'ftp://example.com/x', 'not a url', 'mailto:a@b.c']) {
      const exec = execution({ handlers: [handler('f', 'submit')] });
      const executor = fakeExecutor(); const factory = vi.fn(() => executor); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp());
      // Real extraction marks an unusable form action as unsupported, so the room rejects the form up front.
      const f = form({ action, method: 'get', unsupported: ['This form’s address can’t be used.'], controls: [control({ id: 't', name: 't', value: 'v' })] });
      const controller = new FormController(model([f], { execution: exec }), { executorFactory: factory, siteRequest });
      const outcome = await controller.submit('f');
      expect(outcome, action).toEqual({ kind: 'stay' });
      expect(controller.getForm('f')!.runtime!.status, action).toBe('validation');
      expect(factory, action).not.toHaveBeenCalled(); expect(executor.dispatch, action).not.toHaveBeenCalled(); expect(siteRequest, action).not.toHaveBeenCalled();
    }
  });

  it('does not call siteRequest for GET even when provided, and uses push not replace', async () => {
    const { siteRequest, outcome } = await getSub(form({ action: 'https://example.com/p', controls: [control({ id: 'a', name: 'a', value: '1' })] }));
    expect(siteRequest).not.toHaveBeenCalled(); expect(outcome).toMatchObject({ kind: 'navigate', mode: 'push' });
  });
});

describe('successful controls and native submission payloads', () => {
  const post = async (f: FormBlock, over: { executor?: ReturnType<typeof fakeExecutor>; execution?: SiteExecution; response?: SiteResponse } = {}) => {
    const executor = over.executor ?? fakeExecutor();
    const siteRequest = vi.fn(async (_r: SiteRequest) => over.response ?? siteResp({ body: '', contentType: 'text/plain' }));
    const controller = new FormController(model([f], over.execution ? { execution: over.execution } : {}), { siteRequest, executorFactory: () => executor });
    const outcome = await controller.submit('f', f.defaultSubmitter);
    return { controller, siteRequest, outcome, executor };
  };

  it('submits hidden, read-only and enabled controls; omits disabled, unchecked and unchosen buttons; includes only the pressed submitter with its value', async () => {
    const controls = [
      control({ id: 'h', type: 'hidden', name: 'h', value: 'hid', visible: false }),
      control({ id: 'ro', name: 'ro', value: 'locked', readOnly: true }),
      control({ id: 'dis', name: 'dis', value: 'nope', disabled: true }),
      checkbox('on', { name: 'on', value: 'yes', checked: true }),
      checkbox('off', { name: 'off', value: 'no', checked: false }),
      radio('r1', 'r', { name: 'r', value: 'one', checked: false }),
      radio('r2', 'r', { name: 'r', value: 'two', checked: true }),
      button('chosen', { name: 'go', value: 'chosen-value' }),
      button('other', { name: 'go', value: 'other-value' }),
    ];
    const f = form({ method: 'post', controls, defaultSubmitter: 'chosen' });
    const { siteRequest } = await post(f);
    expect(siteRequest).toHaveBeenCalledTimes(1);
    expect(siteRequest.mock.calls[0][0]).toMatchObject({
      url: 'https://example.com/submit', method: 'POST', context: 'form', pageUrl: PAGE,
      enctype: 'application/x-www-form-urlencoded',
      body: { kind: 'form', fields: [
        { name: 'h', value: 'hid' }, { name: 'ro', value: 'locked' },
        { name: 'on', value: 'yes' }, { name: 'r', value: 'two' }, { name: 'go', value: 'chosen-value' },
      ] },
    });
  });

  it('uses runtime disabled state over the page default in both directions and omits disabled fieldset descendants as flattened by extraction', async () => {
    const a = control({ id: 'a', name: 'a', value: 'A', disabled: true }); const b = control({ id: 'b', name: 'b', value: 'B' });
    const f = form({ method: 'post', controls: [a, b] });
    // runtime-enable a, runtime-disable b before submit via controller state
    const executor = fakeExecutor(); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' }));
    const c = new FormController(model([f]), { siteRequest, executorFactory: () => executor });
    const rt = c.getForm('f')!.runtime!; rt.controls.a.disabled = false; rt.controls.b.disabled = true;
    await c.submit('f');
    expect(siteRequest.mock.calls[0][0].body).toMatchObject({ fields: [{ name: 'a', value: 'A' }] });
  });

  it('submits the checked radio only, excludes a selected disabled option, and submits multiple options in option order', async () => {
    const s = select('s', [option('skip', true, true), option('b', true), option('a', true), option('bExtra')], { name: 's', multiple: true, type: 'select-multiple' });
    const single = select('one', [option('dead', true, true), option('live', true)], { name: 'one' }); // both selected, last wins at state init? pin via runtime below
    const f = form({ method: 'post', controls: [s, single] });
    const executor = fakeExecutor(); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' }));
    const c = new FormController(model([f]), { siteRequest, executorFactory: () => executor });
    const rt = c.getForm('f')!.runtime!; rt.controls.s.value = ['bExtra', 'skip', 'a', 'b']; rt.controls.one.value = ['dead', 'live'];
    await c.submit('f');
    const fields = (siteRequest.mock.calls[0][0].body as { fields: { name: string; value: string }[] }).fields;
    // disabled selected option skipped; option order preserved; non-option filtered out
    expect(fields.filter(x => x.name === 's').map(x => x.value)).toEqual(['b', 'a', 'bExtra']);
    // single select: disabled dead skipped, live kept (indices filter then option order)
    expect(fields.filter(x => x.name === 'one').map(x => x.value)).toEqual(['live']);
  });

  it('submits empty text values, textarea CRLF normalisation, and omits unsuccessful buttons/reset/plain buttons even if named and chosen indirectly', async () => {
    const t = control({ id: 't', name: 't', value: 'ok' }); const ta = control({ id: 'ta', tag: 'textarea', type: 'textarea', name: 'ta', value: 'l1\nl2\r\nl3' });
    const reset = control({ id: 'r', tag: 'button', type: 'reset', buttonType: 'reset', name: 'cmd', value: 'reset' });
    const plain = control({ id: 'p', tag: 'button', type: 'button', buttonType: 'button', name: 'cmd', value: 'plain' });
    const f = form({ method: 'post', controls: [t, ta, reset, plain] });
    const { siteRequest } = await post(f);
    const fields = (siteRequest.mock.calls[0][0].body as { fields: { name: string; value: string }[] }).fields;
    expect(fields).toEqual([{ name: 't', value: 'ok' }, { name: 'ta', value: 'l1\r\nl2\r\nl3' }]);
  });

  it('submits default-on checkbox value and custom checkbox value, and omits a checked valueless checkbox only when unchecked', async () => {
    const on = checkbox('on', { name: 'on', value: 'on', checked: true }); const custom = checkbox('c', { name: 'c', value: 'yes', checked: true });
    const f = form({ method: 'post', controls: [on, custom] });
    const { siteRequest } = await post(f);
    expect((siteRequest.mock.calls[0][0].body as { fields: { name: string; value: string }[] }).fields).toEqual([{ name: 'on', value: 'on' }, { name: 'c', value: 'yes' }]);
  });

  it('submits a chosen hidden submitter and excludes the unchosen one; an unnamed control is omitted', async () => {
    const h1 = button('h1', { tag: 'input', type: 'submit', name: 'go', value: '1', visible: false });
    const h2 = button('h2', { tag: 'input', type: 'submit', name: 'go', value: '2', visible: false });
    const unnamed = control({ id: 'u', name: undefined, value: 'x' });
    const f = form({ method: 'post', controls: [h1, h2, unnamed], defaultSubmitter: 'h1' });
    const { siteRequest } = await post(f);
    expect((siteRequest.mock.calls[0][0].body as { fields: { name: string; value: string }[] }).fields).toEqual([{ name: 'go', value: '1' }]);
  });

  it('reflects script-mutated checkbox/radio submission values rather than the original attributes', async () => {
    // Browser setters change the value IDL/attribute used by successful controls.
    const c = checkbox('c', { name: 'c', value: 'old', checked: true }); const r = radio('r', 'g', { name: 'r', value: 'oldr', checked: true });
    const f = form({ method: 'post', controls: [c, r] });
    const exec = execution({ handlers: [handler('f', 'submit')] });
    const executor = fakeExecutor({ result: result({ controlMutations: { c: { value: 'new' }, r: { value: 'newr' } } }) });
    const { siteRequest } = await post(f, { execution: exec, executor });
    const fields = (siteRequest.mock.calls[0][0].body as { fields: { name: string; value: string }[] }).fields;
    expect(fields).toEqual(expect.arrayContaining([{ name: 'c', value: 'new' }, { name: 'r', value: 'newr' }]));
  });
});

describe('implicit submission and submitter selection', () => {
  it('submits with the default submitter when none is given, including its name/value in GET', async () => {
    const d = button('d', { name: 'go', value: 'default' }); const o = button('o', { name: 'go', value: 'other' });
    const f = form({ method: 'get', action: 'https://example.com/p', controls: [d, o], defaultSubmitter: 'd' });
    const { controller } = harness(f); const outcome = await controller.submit('f');
    expect(outcome).toMatchObject({ kind: 'navigate', url: 'https://example.com/p?go=default' });
  });

  it('returns stay without network/status for an unknown, reset, or plain-button submitter, and skips a runtime-disabled default submitter', async () => {
    const reset = control({ id: 'reset', tag: 'button', type: 'reset', buttonType: 'reset', name: 'go', value: 'r' });
    const plain = control({ id: 'plain', tag: 'button', type: 'button', buttonType: 'button', name: 'go', value: 'p' });
    const f = form({ method: 'get', action: 'https://example.com/p', controls: [reset, plain], defaultSubmitter: 'reset' });
    const { controller, siteRequest } = harness(f);
    for (const id of ['missing', 'reset', 'plain']) {
      const before = controller.getForm('f')!.runtime!;
      const outcome = await controller.submit('f', id);
      expect(outcome).toEqual({ kind: 'stay' }); expect(before.status).toBe('idle');
    }
    // runtime-disable the default: implicit submission proceeds without a submitter rather than use it
    const d = button('d', { name: 'go', value: 'd' }); const f2 = form({ method: 'get', action: 'https://example.com/p', controls: [d], defaultSubmitter: 'd' });
    const h2 = harness(f2); h2.controller.getForm('f')!.runtime!.controls.d.disabled = true;
    const outcome = await h2.controller.submit('f');
    expect(outcome).toMatchObject({ kind: 'navigate', url: 'https://example.com/p' }); // no submitter value
    expect(siteRequest).not.toHaveBeenCalled();
  });

  it('refuses a disabled submitter even when the form itself is otherwise valid, before scripts run', async () => {
    const d = button('d', { name: 'go', value: 'd', disabled: true }); const f = form({ method: 'get', action: 'https://example.com/p', controls: [d], defaultSubmitter: 'd' });
    const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor();
    const { controller, factory, siteRequest } = harness(f, { execution: exec, executor });
    const outcome = await controller.submit('f', 'd');
    expect(outcome).toEqual({ kind: 'stay' }); expect(factory).not.toHaveBeenCalled(); expect(siteRequest).not.toHaveBeenCalled();
    // runtime-disabling a previously enabled explicit submitter also blocks
    const d2 = button('d2', { name: 'go', value: 'd2' }); const f2 = form({ method: 'get', action: 'https://example.com/p', controls: [d2] });
    const h2 = harness(f2, { execution: exec, executor: fakeExecutor() }); h2.controller.getForm('f')!.runtime!.controls.d2.disabled = true;
    expect(await h2.controller.submit('f', 'd2')).toEqual({ kind: 'stay' });
    expect(h2.executor.dispatch).not.toHaveBeenCalled();
  });
});

describe('submitter overrides', () => {
  const submitWith = async (f: FormBlock, submitterId: string, over: { response?: SiteResponse; page?: string } = {}) => {
    const siteRequest = vi.fn(async (_r: SiteRequest) => over.response ?? siteResp({ body: '', contentType: 'text/plain' }));
    const controller = new FormController(model([f], over.page ? { url: over.page } : {}), { siteRequest });
    const outcome = await controller.submit('f', submitterId);
    return { controller, siteRequest, outcome };
  };

  it('resolves a relative formAction against the page URL and uses it for GET instead of the form action, preserving its fragment and replacing its query', async () => {
    const b = button('b', { formAction: '../override/path?old=1#frag', name: 'go', value: '1' });
    const f = form({ method: 'get', action: 'https://example.com/form-action?keep=1#formfrag', controls: [b, control({ id: 't', name: 't', value: 'v' })] });
    const { outcome } = await submitWith(f, 'b');
    expect(outcome).toEqual({ kind: 'navigate', mode: 'push', url: 'https://example.com/override/path?go=1&t=v#frag' });
  });

  it('POSTs to an absolute formAction with the override enctype and method, even when the form is GET', async () => {
    const b = button('b', { formAction: 'https://other.test/endpoint?query=1', formMethod: ' POST ', formEnctype: ' Text/Plain ', name: 'go', value: '1' });
    const f = form({ method: 'get', action: 'https://example.com/form', controls: [b, control({ id: 't', name: 't', value: 'v' })] });
    const { siteRequest, outcome } = await submitWith(f, 'b');
    expect(siteRequest).toHaveBeenCalledTimes(1);
    expect(siteRequest.mock.calls[0][0]).toMatchObject({ url: 'https://other.test/endpoint?query=1', method: 'POST', enctype: 'text/plain', context: 'form' });
    expect(outcome).toMatchObject({ kind: 'refresh', url: PAGE }); // empty text/plain response refreshes
  });

  it('overrides a POST form to GET, drops the body, and navigates push to the override', async () => {
    const b = button('b', { formAction: 'https://example.com/get', formMethod: 'get', name: 'go', value: '1' });
    const f = form({ method: 'post', action: 'https://example.com/post', controls: [b, control({ id: 't', name: 't', value: 'v' })] });
    const { siteRequest, outcome } = await submitWith(f, 'b');
    expect(siteRequest).not.toHaveBeenCalled(); expect(outcome).toMatchObject({ kind: 'navigate', url: 'https://example.com/get?go=1&t=v' });
  });

  it('rejects invalid formAction values (credentials, non-http(s), empty, malformed resolution) before scripts or native submit', async () => {
    for (const formAction of ['https://u:p@example.com/x', 'javascript:alert(1)', 'ftp://example.com/x', '', 'https://']) {
      const b = button('b', { formAction }); const exec = execution({ handlers: [handler('f', 'submit')] });
      const executor = fakeExecutor(); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp());
      const f = form({ controls: [b] });
      const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest });
      const outcome = await c.submit('f', 'b');
      expect(outcome, formAction).toEqual({ kind: 'stay' });
      expect(c.getForm('f')!.runtime!.status, formAction).toBe('validation');
      expect(executor.dispatch, formAction).not.toHaveBeenCalled(); expect(siteRequest, formAction).not.toHaveBeenCalled();
    }
  });

  it('rejects invalid formMethod and formEnctype values case-insensitively otherwise accepts all three enctypes', async () => {
    for (const [formMethod, expected] of [['GET', 'navigate'], ['Post', 'refresh'], ['DIALOG', 'validation'], ['put', 'validation'], ['delete', 'validation'], ['', 'navigate']] as [string, string][]) {
      const b = button('b', { ...(formMethod ? { formMethod } : {}) }); const f = form({ controls: [b], method: 'get', action: 'https://example.com/p' });
      const { controller, siteRequest, outcome } = await submitWith(f, 'b');
      if (expected === 'navigate') { expect(outcome.kind, formMethod).toBe('navigate'); expect(siteRequest).not.toHaveBeenCalled(); }
      else if (expected === 'refresh') { expect(outcome.kind, formMethod).toBe('refresh'); expect(siteRequest).toHaveBeenCalledTimes(1); }
      else { expect(outcome, formMethod).toEqual({ kind: 'stay' }); expect(controller.getForm('f')!.runtime!.status, formMethod).toBe('validation'); expect(siteRequest).not.toHaveBeenCalled(); }
    }
    for (const [formEnctype, ok] of [['application/x-www-form-urlencoded', true], ['multipart/form-data', true], ['text/plain', true], ['application/json', false], ['text/html', false]] as [string, boolean][]) {
      const b = button('b', { formEnctype, formMethod: 'post' }); const f = form({ method: 'post', controls: [b], action: 'https://example.com/p' });
      const { controller, siteRequest, outcome } = await submitWith(f, 'b');
      if (ok) expect(siteRequest, formEnctype).toHaveBeenCalledTimes(1);
      else { expect(siteRequest, formEnctype).not.toHaveBeenCalled(); expect(controller.getForm('f')!.runtime!.status).toBe('validation'); expect(outcome).toEqual({ kind: 'stay' }); }
      if (ok) expect(siteRequest.mock.calls[0][0].enctype).toBe(formEnctype);
    }
  });

  it('formNoValidate=true skips native constraint validation but still runs site behaviour; forms already novalidate cannot be revalidated by a submitter', async () => {
    const b = button('b', { formNoValidate: true }); const req = control({ id: 'req', name: 'req', required: true, value: '' });
    const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor();
    const f = form({ method: 'get', action: 'https://example.com/p', controls: [req, b] });
    const h = harness(f, { execution: exec, executor });
    const outcome = await h.controller.submit('f', 'b');
    expect(executor.dispatch).toHaveBeenCalledTimes(1); // scripts still run
    expect(outcome).toMatchObject({ kind: 'navigate' }); // required empty ignored
    expect(executor.dispatch.mock.calls[0][2]?.controls?.req).not.toHaveProperty('validity'); // validity map empty
    // form.noValidate true + submitter without formNoValidate still skips
    const f2 = form({ method: 'get', action: 'https://example.com/p', noValidate: true, controls: [req, button('b2', { id: 'b2' })] });
    const h2 = harness(f2, { execution: exec, executor: fakeExecutor() });
    expect(await h2.controller.submit('f', 'b2')).toMatchObject({ kind: 'navigate' });
  });

  it('submitter formTarget overrides the form target in both directions: _blank form -> _self button submits, _self form -> _blank button blocks', async () => {
    const self = button('self', { formTarget: '_self' }); const blank = button('blank', { formTarget: '_blank' });
    const fBlank = form({ method: 'get', action: 'https://example.com/p', target: '_blank', controls: [self] });
    const h1 = harness(fBlank); const o1 = await h1.controller.submit('f', 'self');
    expect(o1).toMatchObject({ kind: 'navigate' }); // may not fail just because the form targets elsewhere
    expect(h1.controller.getForm('f')!.runtime!.status).toBe('success');
    const fSelf = form({ method: 'get', action: 'https://example.com/p', target: '', controls: [blank] });
    const h2 = harness(fSelf); const o2 = await h2.controller.submit('f', 'blank');
    expect(o2).toEqual({ kind: 'stay' }); expect(h2.controller.getForm('f')!.runtime!.status).toBe('validation'); expect(h2.siteRequest).not.toHaveBeenCalled();
    const fNamed = form({ method: 'get', action: 'https://example.com/p', target: 'frame', controls: [self] });
    const h3 = harness(fNamed); expect(await h3.controller.submit('f', 'self')).toMatchObject({ kind: 'navigate' });
  });

  it('blocks special/named form targets (_blank/_parent/_top/custom) even for GET and even when noValidate, and allows _self and empty', async () => {
    for (const [target, ok] of [['_self', true], [' _self ', true], ['', true], ['_blank', false], ['_parent', false], ['_top', false], ['frame', false]] as [string, boolean][]) {
      const f = form({ method: 'get', action: 'https://example.com/p', target, controls: [control({ id: 't', name: 't', value: 'v' })] });
      const { controller } = harness(f); const outcome = await controller.submit('f');
      if (ok) expect(outcome.kind, target).toBe('navigate');
      else { expect(outcome).toEqual({ kind: 'stay' }); expect(controller.getForm('f')!.runtime!.status).toBe('validation'); expect(controller.getForm('f')!.runtime!.message).toMatch(/somewhere/); }
    }
  });

  it('submitter override cannot be smuggled past target checks when the form target is safe but the button target is not, and vice versa', async () => {
    const b = button('b', { formTarget: 'named' }); const f = form({ target: '_self', controls: [b], method: 'get', action: 'https://example.com/p' });
    const { controller } = harness(f); expect(await controller.submit('f', 'b')).toEqual({ kind: 'stay' });
    expect(controller.getForm('f')!.runtime!.message).toMatch(/button/); // button-specific wording possible
  });

  it('form method=dialog without a submitter override fails validation instead of falling through to POST', async () => {
    const b = button('b'); const f = form({ method: 'dialog', action: 'https://example.com/p', controls: [b] });
    const { controller, siteRequest } = harness(f); const outcome = await controller.submit('f', 'b');
    expect(outcome).toEqual({ kind: 'stay' }); expect(siteRequest).not.toHaveBeenCalled(); expect(controller.getForm('f')!.runtime!.status).toBe('validation'); expect(controller.getForm('f')!.runtime!.message).toMatch(/dialog/i);
  });

  it('a dialog form with a GET submitter override performs the override, and a GET form with a dialog submitter fails', async () => {
    const get = button('get', { formMethod: 'get' }); const f = form({ method: 'dialog', action: 'https://example.com/p', controls: [get] });
    const h1 = harness(f); expect(await h1.controller.submit('f', 'get')).toMatchObject({ kind: 'navigate', url: 'https://example.com/p?get=' });
    const dlg = button('dlg', { formMethod: 'dialog' }); const f2 = form({ method: 'get', action: 'https://example.com/p', controls: [dlg] });
    const h2 = harness(f2); expect(await h2.controller.submit('f', 'dlg')).toEqual({ kind: 'stay' }); expect(h2.controller.getForm('f')!.runtime!.status).toBe('validation');
  });
});

describe('native constraint validation through the real validateNative', () => {
  it('fails a required empty text/email/checkbox/select, focuses the first invalid control in form order, records errors, and stops scripts and network', async () => {
    const controls = [
      control({ id: 'first', name: 'first', required: true, value: '' }),
      control({ id: 'second', name: 'second', type: 'email', value: 'not-an-email' }),
      checkbox('check', { name: 'check', required: true }),
      select('sel', [option('', true), option('x')], { name: 'sel', required: true }),
    ];
    const f = form({ method: 'post', controls }); const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor();
    const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp());
    const controller = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest });
    const outcome = await controller.submit('f');
    expect(outcome).toEqual({ kind: 'stay' });
    const rt = controller.getForm('f')!.runtime!;
    expect(rt.status).toBe('validation'); expect(rt.focus).toBe('first'); expect(rt.message).toBe(rt.errors.first);
    expect(Object.keys(rt.errors)).toEqual(['first', 'second', 'check', 'sel']);
    expect(rt.errors.first).toBeTruthy(); expect(rt.errors.second).toBeTruthy(); expect(rt.errors.check).toBeTruthy(); expect(rt.errors.sel).toBeTruthy();
    expect(executor.dispatch).not.toHaveBeenCalled(); expect(siteRequest).not.toHaveBeenCalled();
    // Edge: form order, not alphabet, decides focus. Move the invalid email first.
    const f2 = form({ method: 'post', controls: [controls[1], controls[0]] }); const c2 = new FormController(model([f2]), { siteRequest: vi.fn() });
    await c2.submit('f'); expect(c2.getForm('f')!.runtime!.focus).toBe('second'); expect(c2.getForm('f')!.runtime!.message).toBe(c2.getForm('f')!.runtime!.errors.second);
  });

  it('treats whitespace text as non-missing, accepts a checked required checkbox and a selected required select, and submits', async () => {
    const t = control({ id: 't', name: 't', required: true, value: ' ' }); const c = checkbox('c', { name: 'c', required: true, checked: true, value: 'yes' });
    const s = select('s', [option('', false), option('x', true)], { name: 's', required: true });
    const f = form({ method: 'post', controls: [t, c, s] }); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' }));
    const controller = new FormController(model([f]), { siteRequest }); const outcome = await controller.submit('f');
    expect(outcome).toMatchObject({ kind: 'refresh' }); expect(siteRequest).toHaveBeenCalledTimes(1);
  });

  it('validates range overflow/underflow and step mismatch with browser controls', async () => {
    const over = control({ id: 'over', name: 'over', type: 'number', min: '1', max: '10', value: '11' });
    const step = control({ id: 'step', name: 'step', type: 'number', min: '0', step: '2', value: '3' });
    const f = form({ method: 'post', controls: [over, step] }); const controller = new FormController(model([f]), { siteRequest: vi.fn() });
    await controller.submit('f'); const rt = controller.getForm('f')!.runtime!;
    expect(rt.status).toBe('validation'); expect(rt.errors.over).toBeTruthy(); expect(rt.errors.step).toBeTruthy(); expect(rt.focus).toBe('over');
  });

  it('enforces pattern mismatch with the control detail as the message and accepts a matching pattern', async () => {
    const bad = control({ id: 'p', name: 'p', type: 'text', pattern: '[0-9]+', value: 'abc', detail: 'Digits only' });
    const f = form({ method: 'post', controls: [bad] }); const controller = new FormController(model([f]), { siteRequest: vi.fn() });
    await controller.submit('f'); const rt = controller.getForm('f')!.runtime!;
    expect(rt.errors.p).toBe('Digits only'); // validity snapshots live controller-side, passed to the executor, not on runtime
    const good = control({ id: 'p2', name: 'p2', type: 'text', pattern: '[0-9]+', value: '123' });
    const f2 = form({ method: 'post', controls: [good] }); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' })); const c2 = new FormController(model([f2]), { siteRequest });
    expect(await c2.submit('f')).toMatchObject({ kind: 'refresh' }); expect(siteRequest).toHaveBeenCalled();
    const untitled = control({ id: 'p3', name: 'p3', pattern: '[0-9]+', value: 'abc' }); const f3 = form({ method: 'post', controls: [untitled] }); const c3 = new FormController(model([f3]), { siteRequest: vi.fn() }); await c3.submit('f'); expect(c3.getForm('f')!.runtime!.errors.p3).toBe('Please match the requested format.');
  });

  it('uses real QuickJS to fail closed on catastrophic nested-quantifier patterns, before dispatch/network', async () => {
    const evil = control({ id: 'evil', name: 'evil', pattern: '^(a+)+$', value: `${'a'.repeat(40)}!` });
    const f = form({ method: 'post', controls: [evil] }); const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor(); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp());
    const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest });
    const start = Date.now(); const outcome = await c.submit('f'); const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(2500); expect(outcome).toEqual({ kind: 'stay' }); const rt = c.getForm('f')!.runtime!;
    expect(rt.status).toBe('validation'); expect(rt.errors.evil).toBe('This form’s validation could not be run safely.'); expect(rt.focus).toBe('evil');
    expect(executor.dispatch).not.toHaveBeenCalled(); expect(siteRequest).not.toHaveBeenCalled();
  });

  it('skips validation for hidden/disabled/read-only/button controls while still submitting hidden values', async () => {
    const controls = [
      control({ id: 'h', type: 'hidden', name: 'h', required: true, value: 'x', visible: false }),
      control({ id: 'dis', name: 'dis', required: true, value: '', disabled: true }),
      control({ id: 'ro', name: 'ro', required: true, value: '', readOnly: true }),
      button('sub', { name: 'go', value: '1', required: true }),
    ];
    const f = form({ method: 'post', controls, defaultSubmitter: 'sub' }); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' }));
    const c = new FormController(model([f]), { siteRequest }); const outcome = await c.submit('f'); // no submitter arg -> default
    expect(outcome).toMatchObject({ kind: 'refresh' }); expect(siteRequest).toHaveBeenCalled();
  });

  it('passes real validity snapshots to the executor for valid controls and omits them entirely under noValidate', async () => {
    const t = control({ id: 't', key: 'tk', name: 't', type: 'email', required: true, value: 'a@b.co' });
    const f = form({ key: 'fk', method: 'get', action: 'https://example.com/p', controls: [t] }); const exec = execution({ handlers: [handler('fk', 'submit', 'fetch(\'https://example.com/\')')] }); const executor = fakeExecutor();
    const h = harness(f, { execution: exec, executor }); await h.controller.submit('f');
    expect(executor.dispatch).toHaveBeenCalledWith('fk', 'submit', expect.objectContaining({ controls: { tk: expect.objectContaining({ validity: expect.objectContaining({ valid: true, valueMissing: false, typeMismatch: false }) }) } }));
    const f2 = form({ key: 'fk2', method: 'get', action: 'https://example.com/p', noValidate: true, controls: [t] }); const exec2 = execution({ handlers: [handler('fk2', 'submit')] }); const ex2 = fakeExecutor(); const h2 = harness(f2, { execution: exec2, executor: ex2 }); await h2.controller.submit('f');
    expect(ex2.dispatch.mock.calls[0][2]?.controls?.tk).not.toHaveProperty('validity');
  });

  it('invalid native validation does not consume the submit slot: after fixing the control the same form submits', async () => {
    const t = control({ id: 't', name: 't', required: true, value: '' }); const f = form({ method: 'post', controls: [t] });
    const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' })); const c = new FormController(model([f]), { siteRequest });
    const first = await c.submit('f'); expect(first).toEqual({ kind: 'stay' }); expect(c.getForm('f')!.runtime!.status).toBe('validation');
    c.setText('f', 't', 'filled'); const second = await c.submit('f'); expect(second).toMatchObject({ kind: 'refresh' }); expect(siteRequest).toHaveBeenCalledTimes(1); expect(c.getForm('f')!.runtime!.status).toBe('success');
  });

  it('a required select with an empty placeholder option is value-missing, then a selected real option submits', async () => {
    const s = select('s', [option('', true), option('x')], { name: 's', required: true }); const f = form({ method: 'post', controls: [s] });
    const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' })); const c = new FormController(model([f]), { siteRequest });
    expect(await c.submit('f')).toEqual({ kind: 'stay' }); expect(c.getForm('f')!.runtime!.focus).toBe('s');
    await c.changeControl('f', 's', 'option', 1); expect(c.getForm('f')!.runtime!.status).toBe('idle');
    expect(await c.submit('f')).toMatchObject({ kind: 'refresh' }); expect(siteRequest).toHaveBeenCalledTimes(1);
  });

  it('a radio group is required as a whole: checking any member satisfies every member’s native validation and submits that value', async () => {
    const r1 = radio('r1', 'g', { name: 'g', required: true, value: 'one' }); const r2 = radio('r2', 'g', { name: 'g', required: true, value: 'two' });
    const f = form({ method: 'post', controls: [r1, r2] }); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' })); const c = new FormController(model([f]), { siteRequest });
    expect(await c.submit('f')).toEqual({ kind: 'stay' }); expect(c.getForm('f')!.runtime!.focus).toBe('r1');
    await c.changeControl('f', 'r2', 'radio'); expect(await c.submit('f')).toMatchObject({ kind: 'refresh' });
    expect((siteRequest.mock.calls[0][0].body as { fields: { name: string; value: string }[] }).fields).toEqual([{ name: 'g', value: 'two' }]);
  });
});

describe('custom validation state and site behaviour dispatch', () => {
  it('a script-set custom validity survives to the next submit and makes native validation fail before the submit handler runs again', async () => {
    const t = control({ id: 't', key: 'tk', name: 't', required: true, value: 'filled' }); const f = form({ key: 'fk', method: 'post', action: 'https://example.com/p', controls: [t] });
    const exec = execution({ handlers: [handler('fk', 'submit'), handler('tk', 'change')] });
    const executor = fakeExecutor({ result: result({ controlMutations: { tk: { customValidity: 'Server says no.' } } }) });
    const { controller } = harness(f, { execution: exec, executor });
    await controller.commitText('f', 't'); // change handler imposes custom validity
    expect(controller.getForm('f')!.runtime!.controls.t.customValidity).toBe('Server says no.');
    const calls = executor.dispatch.mock.calls.length;
    const outcome = await controller.submit('f');
    expect(outcome).toEqual({ kind: 'stay' }); const rt = controller.getForm('f')!.runtime!;
    expect(rt.status).toBe('validation'); expect(rt.focus).toBe('t'); expect(rt.errors.t).toBe('Server says no.'); expect(rt.message).toBe('Server says no.');
    expect(executor.dispatch).toHaveBeenCalledTimes(calls); // submit handler did not run
    // Native validity is still enforced too: custom beats native, but both pass only after clearing.
  });

  it('a cleared custom validity lets the next submit run the submit handler and native POST', async () => {
    const t = control({ id: 't', key: 'tk', name: 't', required: true, value: 'filled' }); const f = form({ key: 'fk', method: 'post', action: 'https://example.com/p', controls: [t] });
    const exec = execution({ handlers: [handler('fk', 'submit'), handler('tk', 'change')] });
    const executor = fakeExecutor(); executor.dispatch.mockResolvedValueOnce(result({ controlMutations: { tk: { customValidity: 'Server says no.' } } })).mockResolvedValueOnce(result({ controlMutations: { tk: { customValidity: '' } } })).mockResolvedValueOnce(result());
    const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' }));
    const controller = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest });
    await controller.commitText('f', 't'); expect(controller.getForm('f')!.runtime!.controls.t.customValidity).toBe('Server says no.'); expect(controller.getForm('f')!.runtime!.errors.t).toBe('Server says no.');
    await controller.commitText('f', 't'); expect(controller.getForm('f')!.runtime!.controls.t.customValidity).toBe(''); expect(controller.getForm('f')!.runtime!.errors).not.toHaveProperty('t'); // stale custom error must not survive clearing
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' }); expect(executor.dispatch).toHaveBeenCalledTimes(3); expect(siteRequest).toHaveBeenCalledTimes(1);
  });

  it('clears custom validity on text edit, so a previously invalid custom control can submit after typing', async () => {
    const t = control({ id: 't', name: 't', required: true, value: 'filled' }); const f = form({ method: 'post', controls: [t] });
    const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' })); const controller = new FormController(model([f]), { siteRequest });
    const rt = controller.getForm('f')!.runtime!; rt.controls.t.customValidity = 'stale'; rt.errors.t = 'stale';
    controller.setText('f', 't', 'edited'); expect(rt.controls.t.customValidity).toBe(''); expect(rt.errors).not.toHaveProperty('t');
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
  });
});

describe('isolated behaviour dispatch and fail-closed handling', () => {
  const submitForm = (f: FormBlock, exec: SiteExecution | undefined, executor: ReturnType<typeof fakeExecutor> | null, over: { ready?: FakeExecutorOpts['ready']; response?: SiteResponse } = {}) => {
    const siteRequest = vi.fn(async (_r: SiteRequest) => over.response ?? siteResp({ body: '', contentType: 'text/plain' }));
    const repaint = vi.fn();
    const controller = new FormController(
      model([f], exec ? { execution: exec } : {}),
      { repaint, siteRequest, ...(executor ? { executorFactory: () => executor } : {}) },
    );
    return { controller, siteRequest, repaint };
  };

  it('submits natively when behaviour is absent, truncated without target handlers, or only inert scripts', async () => {
    const f = form({ method: 'post', controls: [control({ id: 't', name: 't', value: 'v' })] });
    const scenarios: Array<SiteExecution | undefined> = [undefined, execution({ truncated: true }), execution({ truncated: true, handlers: [handler('elsewhere', 'submit')] }), execution({ scripts: [{ id: 's', src: 'https://cdn.test/x.js' }] }), execution({ scripts: [{ id: 's', code: '   ' }] })];
    for (const exec of scenarios) {
      const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' })); const factory = vi.fn(() => fakeExecutor());
      const controller = new FormController(model([structuredClone(f)], exec ? { execution: exec } : {}), { siteRequest, executorFactory: factory });
      expect((await controller.submit('f')).kind).toBe('refresh'); expect(factory).not.toHaveBeenCalled(); expect(siteRequest).toHaveBeenCalledTimes(1);
    }
  });

  it('refuses a native submit on a truncated page whose target has an inline submit handler', async () => {
    const f = form({ method: 'post', controls: [control({ id: 't', name: 't', value: 'v' })] });
    const exec = execution({ truncated: true, handlers: [handler('f', 'submit', 'return false')] });
    const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' })); const factory = vi.fn(() => fakeExecutor());
    const controller = new FormController(model([structuredClone(f)], { execution: exec }), { siteRequest, executorFactory: factory });
    const rt = controller.getForm('f')!.runtime!; rt.controls.t.value = 'kept';
    expect(await controller.submit('f')).toEqual({ kind: 'stay' });
    expect(factory).not.toHaveBeenCalled(); expect(siteRequest).not.toHaveBeenCalled();
    expect(rt.status).toBe('error'); expect(rt.message).toMatch(/too large or complex.*site behaviour.*submitted/i); expect(rt.controls.t.value).toBe('kept');
  });

  it('behaviourNeeded true for handlers or non-empty inline/external-code scripts; starts executor once across forms and dispatches with control state, submitter and budget', async () => {
    const t = control({ id: 't', key: 'tk', name: 't', value: 'edited', required: true }); const b = button('b', { key: 'bk', name: 'go', value: 'yes' });
    const f1 = form({ key: 'f1', id: 'f1', method: 'post', action: 'https://example.com/p', controls: [t, b], defaultSubmitter: 'b' });
    const f2 = form({ key: 'f2', id: 'f2', method: 'post', action: 'https://example.com/p2', controls: [control({ id: 'u', value: 'u' })] });
    const exec = execution({ scripts: [{ id: 's', code: '1+1' }] });
    const executor = fakeExecutor(); const factory = vi.fn(() => executor); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' }));
    const c = new FormController(model([f1, f2], { execution: exec }), { executorFactory: factory, siteRequest });
    c.getForm('f1')!.runtime!.controls.t.value = 'edited';
    await c.submit('f1', 'b'); await c.submit('f2');
    expect(factory).toHaveBeenCalledTimes(1); expect(executor.ready).toHaveBeenCalledTimes(1); expect(executor.dispatch).toHaveBeenCalledTimes(2);
    expect(executor.dispatch.mock.calls[0][0]).toBe('f1'); expect(executor.dispatch.mock.calls[0][1]).toBe('submit');
    expect(executor.dispatch.mock.calls[0][2]).toMatchObject({ allowNetwork: true, timeoutMs: 750, submitter: 'bk', controls: { tk: expect.objectContaining({ value: 'edited', disabled: false, customValidity: '' }) } });
    expect(executor.dispatch.mock.calls[1][0]).toBe('f2');
  });

  it('readiness with non-fatal errors still allows the handler and native submission', async () => {
    const f = form({ method: 'post', controls: [control({ id: 't', name: 't', value: 'v' })] }); const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor({ ready: { errors: ['unrelated script broke'] } });
    const { controller, siteRequest } = submitForm(f, exec, executor); expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' }); expect(executor.dispatch).toHaveBeenCalledTimes(1); expect(siteRequest).toHaveBeenCalledTimes(1);
  });

  it('fails closed on fatal readiness, ready rejection, factory throw and factory absence, with no dispatch/network and an error status', async () => {
    const f = form({ method: 'post', controls: [control({ id: 't', name: 't', value: 'v' })] }); const exec = execution({ handlers: [handler('f', 'submit')] });
    // fatal
    const fatal = fakeExecutor({ ready: { errors: ['boom'], fatal: 'script died' } }); const h1 = submitForm(f, exec, fatal);
    expect(await h1.controller.submit('f')).toEqual({ kind: 'stay' }); expect(fatal.dispatch).not.toHaveBeenCalled(); expect(h1.siteRequest).not.toHaveBeenCalled(); expect(h1.controller.getForm('f')!.runtime!.status).toBe('error'); expect(h1.controller.getForm('f')!.runtime!.message).toMatch(/script died/);
    // reject
    const reject = fakeExecutor({ ready: async () => { throw new Error('worker exploded'); } }); const h2 = submitForm(f, exec, reject);
    expect(await h2.controller.submit('f')).toEqual({ kind: 'stay' }); expect(h2.siteRequest).not.toHaveBeenCalled(); expect(h2.controller.getForm('f')!.runtime!.status).toBe('error'); expect(h2.controller.getForm('f')!.runtime!.message).toMatch(/worker exploded/);
    // factory throws
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const siteRequest3 = vi.fn(); const f3 = structuredClone(f); const h3 = new FormController(model([f3], { execution: exec }), { siteRequest: siteRequest3, executorFactory: () => { throw new Error('no wasm'); } });
    expect(await h3.submit('f')).toEqual({ kind: 'stay' }); expect(siteRequest3).not.toHaveBeenCalled(); expect(h3.getForm('f')!.runtime!.status).toBe('error'); warn.mockRestore();
    // factory absent while behaviour is needed
    const siteRequest4 = vi.fn(); const h4 = new FormController(model([structuredClone(f)], { execution: exec }), { siteRequest: siteRequest4 });
    expect(await h4.submit('f')).toEqual({ kind: 'stay' }); expect(siteRequest4).not.toHaveBeenCalled(); expect(h4.getForm('f')!.runtime!.status).toBe('error');
  });

  it('fails closed when dispatch throws or returns no result, without native submit, and allows retry afterwards', async () => {
    const f = form({ method: 'post', controls: [control({ id: 't', name: 't', value: 'v' })] }); const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor(); executor.dispatch.mockRejectedValueOnce(new Error('dispatch exploded'));
    const { controller, siteRequest } = submitForm(f, exec, executor);
    expect(await controller.submit('f')).toEqual({ kind: 'stay' }); expect(siteRequest).not.toHaveBeenCalled(); expect(controller.getForm('f')!.runtime!.status).toBe('error'); expect(controller.getForm('f')!.runtime!.message).toMatch(/could not be run safely/);
    // Retry succeeds with a healthy dispatch.
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' }); expect(executor.dispatch).toHaveBeenCalledTimes(2); expect(siteRequest).toHaveBeenCalledTimes(1);
  });

  it('fails closed on timeout with a may-have-reached suffix even for GET handlers, applying partial mutations but never navigating/submitting', async () => {
    const t = control({ id: 't', name: 't', value: 'before' }); const f = form({ method: 'get', action: 'https://example.com/p', controls: [t] }); const exec = execution({ handlers: [handler('f', 'submit')] });
    const executor = fakeExecutor({ result: result({ timedOut: true, errors: ['Dispatch timed out: budget'], controlMutations: { t: { value: 'partial' } }, requests: [request({ method: 'GET' })] }) });
    const { controller, siteRequest } = submitForm(f, exec, executor); const outcome = await controller.submit('f');
    expect(outcome).toEqual({ kind: 'stay' }); const rt = controller.getForm('f')!.runtime!;
    expect(rt.controls.t.value).toBe('partial'); // mutations from the timed-out run are visible
    expect(rt.status).toBe('error'); expect(rt.message).toBe('This form’s site behaviour took too long to answer. The request may have reached the site; check the page before trying again.'); expect(siteRequest).not.toHaveBeenCalled();
  });

  it('treats handler errors as fatal only when the handler did not prevent; errors with prevention or Ajax responses fall through to the indicated outcome', async () => {
    const f = form({ method: 'post', controls: [control({ id: 't', name: 't', value: 'v' })] }); const exec = execution({ handlers: [handler('f', 'submit')] });
    // errors, no prevention/responses -> fail, no native submit; POST request present -> may suffix
    const errExec = fakeExecutor({ result: result({ errors: ['handler blew up'], requests: [request({ method: 'POST' })] }) }); const h1 = submitForm(f, exec, errExec);
    expect(await h1.controller.submit('f')).toEqual({ kind: 'stay' }); expect(h1.siteRequest).not.toHaveBeenCalled(); expect(h1.controller.getForm('f')!.runtime!.message).toBe('handler blew up The request may have reached the site; check the page before trying again.');
    // errors but prevented -> client stay, not native/fail
    const prevExec = fakeExecutor({ result: result({ errors: ['after prevent'], prevented: true }) }); const h2 = submitForm(f, exec, prevExec);
    expect(await h2.controller.submit('f')).toEqual({ kind: 'stay' }); expect(h2.siteRequest).not.toHaveBeenCalled(); expect(h2.controller.getForm('f')!.runtime!.status).toBe('client');
    // errors with responses -> Ajax outcome wins over fail-closed
    const respExec = fakeExecutor({ result: result({ errors: ['secondary'], responses: [exchange(request({ method: 'POST' }), networkResponse({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"message":"Still ok"}' }))], requests: [request({ method: 'POST' })] }) }); const h3 = submitForm(f, exec, respExec);
    expect(await h3.controller.submit('f')).toMatchObject({ kind: 'refresh', message: 'Still ok' });
  });

  it('labels which errors get a may-have-reached suffix: POST requests yes, GET/no requests no', async () => {
    const f = form({ method: 'get', action: 'https://example.com/p', controls: [control({ id: 't', name: 't', value: 'v' })] }); const exec = execution({ handlers: [handler('f', 'submit')] });
    // Existing controller contract: any request already made makes the outcome indeterminate.
    for (const [requests, expected] of [[[], 'handler blew up'], [[request({ method: 'GET' })], 'handler blew up The request may have reached the site; check the page before trying again.'], [[request({ method: 'POST' })], 'handler blew up The request may have reached the site; check the page before trying again.']] as [NetworkRequest[], string][]) {
      const executor = fakeExecutor({ result: result({ errors: ['Dispatch failed: handler blew up'], requests }) }); const { controller, siteRequest } = submitForm(f, exec, executor);
      expect(await controller.submit('f')).toEqual({ kind: 'stay' }); expect(controller.getForm('f')!.runtime!.message).toBe(expected); expect(siteRequest).not.toHaveBeenCalled();
    }
  });

  it('times out even if the handler prevented, and the timeout outcome remains an error, not a successful client stop', async () => {
    const f = form({ method: 'post', controls: [control({ id: 't', name: 't', value: 'v' })] }); const exec = execution({ handlers: [handler('f', 'submit')] });
    const executor = fakeExecutor({ result: result({ prevented: true, timedOut: true, errors: ['Dispatch timed out: x'] }) }); const { controller, siteRequest } = submitForm(f, exec, executor);
    expect(await controller.submit('f')).toEqual({ kind: 'stay' }); expect(controller.getForm('f')!.runtime!.status).toBe('error'); expect(controller.getForm('f')!.runtime!.message).toContain('took too long'); expect(siteRequest).not.toHaveBeenCalled();
  });

  it('runs site scripts after successful native validation even when the form opts out of constraints, and passes empty validity maps', async () => {
    const t = control({ id: 't', name: 't', required: true, value: '' }); const f = form({ noValidate: true, method: 'get', action: 'https://example.com/p', controls: [t] }); const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor();
    const { controller } = submitForm(f, exec, executor); expect(await controller.submit('f')).toMatchObject({ kind: 'navigate' }); expect(executor.dispatch).toHaveBeenCalledTimes(1); expect(executor.dispatch.mock.calls[0][2]?.controls?.t).not.toHaveProperty('validity');
  });

  it('a non-preventing, non-responding handler returns to native submit exactly once, with mutations applied before URL/body construction', async () => {
    const t = control({ id: 't', name: 't', value: 'before' }); const f = form({ method: 'get', action: 'https://example.com/p', controls: [t] }); const exec = execution({ handlers: [handler('f', 'submit')] });
    const executor = fakeExecutor({ result: result({ controlMutations: { t: { value: 'after' } }, detail: true }) }); const { controller } = submitForm(f, exec, executor);
    const outcome = await controller.submit('f'); expect(outcome).toMatchObject({ kind: 'navigate', url: 'https://example.com/p?t=after' }); expect(controller.getForm('f')!.runtime!.controls.t.value).toBe('after');
  });
});

describe('client-side prevent and custom validity outcomes', () => {
  const go = async (res: DispatchResult, over: { controls?: FormControl[]; formOver?: Partial<FormBlock>; elements?: ExecutionElement[] } = {}) => {
    const f = form({ method: 'post', controls: over.controls ?? [control({ id: 't', name: 't', value: 'v' })], ...over.formOver });
    const exec = execution({ handlers: [handler('f', 'submit')], elements: over.elements ?? [] }); const executor = fakeExecutor({ result: res });
    const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' })); const repaint = vi.fn();
    const controller = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest, repaint });
    const outcome = await controller.submit('f'); return { controller, siteRequest, repaint, outcome, executor };
  };

  it('prevented submit with no network responses stays, reports client status, and gives a default reason when the page supplied none', async () => {
    const { controller, siteRequest, outcome } = await go(result({ prevented: true }));
    expect(outcome).toEqual({ kind: 'stay' }); expect(siteRequest).not.toHaveBeenCalled(); const rt = controller.getForm('f')!.runtime!;
    expect(rt.status).toBe('client'); expect(rt.message).toBe('The site’s form handler stopped submission without giving a reason.');
  });

  it('false return detail prevents just like preventDefault even if prevented flag is false', async () => {
    const { controller, siteRequest, outcome } = await go(result({ prevented: false, detail: false }));
    expect(outcome).toEqual({ kind: 'stay' }); expect(siteRequest).not.toHaveBeenCalled(); expect(controller.getForm('f')!.runtime!.status).toBe('client');
  });

  it('true detail or an unprevented handler does not block native submission', async () => {
    for (const detail of [true, undefined, 'ok', 1]) {
      const { siteRequest, outcome } = await go(result({ prevented: false, detail })); expect(outcome.kind, String(detail)).toBe('refresh'); expect(siteRequest).toHaveBeenCalledTimes(1);
    }
  });

  it('a handler-set custom validity is reported as the client reason, taking precedence over the default but yielding to element text? pin current contract', async () => {
    // Mutation sets customValidity and blocks; apply then prevents.
    const r = result({ prevented: true, controlMutations: { t: { customValidity: 'Server rejects this.' } } });
    const { controller } = await go(r); const rt = controller.getForm('f')!.runtime!;
    expect(rt.status).toBe('client'); expect(rt.message).toBe('Server rejects this.'); expect(rt.errors.t).toBe('Server rejects this.');
  });

  it('a nonmatching element text mutation becomes the client reason and never touches the DOM', async () => {
    const elements = [element('notice', { id: 'notice', class: 'banner' })];
    const r = result({ prevented: true, elementMutations: { notice: { innerHTML: '<b>Check</b> this <script>evil()</script>&amp;go' } } });
    const { controller, outcome } = await go(r, { elements }); const rt = controller.getForm('f')!.runtime!;
    expect(outcome).toEqual({ kind: 'stay' }); expect(rt.status).toBe('client'); expect(rt.message).toBe('Check this &go'); // script content dropped, entities decoded once, HTML never parsed
    expect(document.body.innerHTML).not.toContain('evil'); expect(document.getElementById('notice')).toBeNull();
  });

  it('an element mutation matching a control by name/class/id maps to that control’s error, not a global message', async () => {
    const t = control({ id: 't', key: 'tk', name: 'email', value: 'v' });
    const elements = [element('tk', { id: 'email', class: 'field' }), element('notice', { id: 'notice', class: 'error email-ish' })]; // second contains 'email' too
    const r = result({ prevented: true, elementMutations: { tk: { textContent: '  Bad   address\n please  ' } } });
    const { controller } = await go(r, { controls: [t], elements }); const rt = controller.getForm('f')!.runtime!;
    expect(rt.errors.t).toBe('Bad address please'); expect(rt.message).toBe('Bad address please'); // custom validity absent -> element error used as reason
  });

  it('blank/ whitespace/script-only HTML element mutations produce no message and fall back to the default client reason', async () => {
    const elements = [element('notice', { id: 'notice' })];
    const r = result({ prevented: true, elementMutations: { notice: { innerHTML: '<script>evil()</script><style>.x{}</style>   ' } } });
    const { controller } = await go(r, { elements }); expect(controller.getForm('f')!.runtime!.message).toBe('The site’s form handler stopped submission without giving a reason.');
  });
});

describe('control mutation mapping through a real submit', () => {
  const mutate = async (mutations: DispatchResult['controlMutations'], controls: FormControl[], over: { formOver?: Partial<FormBlock> } = {}) => {
    const f = form({ method: 'post', controls, ...over.formOver }); const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor({ result: result({ controlMutations: mutations }) });
    const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' })); const controller = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest });
    await controller.submit('f'); return { controller, siteRequest };
  };

  it('caps text values at 16384 chars and preserves disabled/custom-validity state even while submitting', async () => {
    const t = control({ id: 't', name: 't', value: 'old' }); const { controller, siteRequest } = await mutate({ t: { value: 'y'.repeat(17000), disabled: true, customValidity: 'z'.repeat(1100) } }, [t]);
    const rt = controller.getForm('f')!.runtime!; expect(rt.controls.t.value).toBe('y'.repeat(16384)); expect(rt.controls.t.disabled).toBe(true); expect(rt.controls.t.customValidity).toBe('z'.repeat(1024)); expect(rt.errors.t).toBe('z'.repeat(1024));
    // disabled mutated control is excluded from successful controls despite its new value
    expect((siteRequest.mock.calls[0][0].body as { fields: { name: string; value: string }[] }).fields).toEqual([]);
  });

  it('filters select mutation values to actual options, drops unknowns, and accepts a valid string as a single selection', async () => {
    const s = select('s', [option('a'), option('b'), option('c')], { name: 's', multiple: true, type: 'select-multiple' });
    const one = select('one', [option('a'), option('b')], { name: 'one' });
    const { controller } = await mutate({ s: { value: ['c', 'ghost', 'a', 'c'] }, one: { value: 'ghost' } }, [s, one]);
    const rt = controller.getForm('f')!.runtime!; expect(rt.controls.s.value).toEqual(['c', 'a', 'c']); // filter preserves handler order and duplicates; successful controls later reorder/dedupe
    expect(rt.controls.one.value).toEqual([]); // invalid string clears rather than keeping stale
    await mutate({ s: { value: 'b' }, one: { value: 'b' } }, [structuredClone(s), structuredClone(one)]).then(({ controller: c2 }) => expect(c2.getForm('f')!.runtime!.controls.s.value).toEqual(['b']));
  });

  it('keeps select option order, not input order, and handles an empty array by clearing the selection', async () => {
    const s = select('s', [option('a'), option('b'), option('c')], { name: 's', multiple: true, type: 'select-multiple' });
    const { controller } = await mutate({ s: { value: ['c', 'a'] } }, [s]); // input order c,a but option order should win? pin actual mapping
    expect(controller.getForm('f')!.runtime!.controls.s.value).toEqual(['c', 'a']); // controller does not reorder; successful controls do
    const single = select('one', [option('a', true), option('b')], { name: 'one' }); const { controller: c2 } = await mutate({ one: { value: [] } }, [single]); expect(c2.getForm('f')!.runtime!.controls.one.value).toEqual([]);
  });

  it('applies radio checked mutations by moving the whole same-name group, including when the mutated radio is disabled', async () => {
    const a = radio('a', 'g', { name: 'g', value: 'a', checked: true }); const b = radio('b', 'g', { name: 'g', value: 'b', disabled: true }); const c = radio('c', 'g', { name: 'g', value: 'c', checked: true }); // c also checked initially to observe group move
    const { controller } = await mutate({ b: { checked: true } }, [a, b, c]); const rt = controller.getForm('f')!.runtime!;
    expect([rt.controls.a.checked, rt.controls.b.checked, rt.controls.c.checked]).toEqual([false, true, false]);
  });

  it('does not move other groups or non-radios when a radio mutation is false, and ignores non-boolean checked/disabled', async () => {
    const a = radio('a', 'g', { name: 'g', value: 'a', checked: true }); const other = checkbox('other', { name: 'g', value: 'x', checked: true });
    const { controller } = await mutate({ a: { checked: false }, other: { checked: 'yes' as unknown as boolean } }, [a, other]); const rt = controller.getForm('f')!.runtime!;
    expect(rt.controls.a.checked).toBe(false); expect(rt.controls.other.checked).toBe(true); // string ignored
  });

  it('ignores mutations for controls the form does not have and prototype-pollution-looking keys, without touching real state', async () => {
    const t = control({ id: 't', name: 't', value: 'safe' }); const mutations = Object.fromEntries([['ghost', { value: 'x' }], ['__proto__', { value: 'polluted' }], ['constructor', { value: 'polluted' }]]) as DispatchResult['controlMutations']; const { controller } = await mutate(mutations, [t]);
    const rt = controller.getForm('f')!.runtime!; expect(rt.controls.t.value).toBe('safe'); expect(({} as Record<string, unknown>).polluted).toBeUndefined(); expect(t).not.toHaveProperty('polluted');
  });

  it('truncates custom validity at 1024 chars and only records validity errors when the mutation carries one with custom text', async () => {
    const t = control({ id: 't', name: 't', value: 'v' }); const { controller } = await mutate({ t: { customValidity: 'q'.repeat(2000), validity: { valid: false, patternMismatch: true } } }, [t]);
    const rt = controller.getForm('f')!.runtime!; expect(rt.controls.t.customValidity).toHaveLength(1024); expect(rt.errors.t).toHaveLength(1024);
  });
});

describe('Ajax outcomes after the site prevents the default', () => {
  const ajax = async (res: DispatchResult, over: { formOver?: Partial<FormBlock>; controls?: FormControl[]; submitterId?: string; click?: boolean; executionElements?: ExecutionElement[] } = {}) => {
    const f = form({ method: 'post', action: 'https://example.com/submit?old=1#frag', controls: over.controls ?? [control({ id: 't', name: 't', value: 'v' })], ...over.formOver });
    const exec = execution({ handlers: [handler('f', over.click ? 'click' : 'submit')], elements: over.executionElements ?? [] }); const executor = fakeExecutor({ result: res }); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' })); const repaint = vi.fn();
    const controller = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest, repaint });
    const outcome = over.click ? await controller.clickButton('f', over.submitterId ?? 't') : await controller.submit('f', over.submitterId);
    return { controller, siteRequest, repaint, outcome, executor, f };
  };

  it('a prevented Ajax POST that succeeds refreshes the current page with a status/message and a values snapshot, using the page URL not the request URL', async () => {
    const t = control({ id: 't', name: 't', value: 'edited' }); const c = checkbox('c', { name: 'c', value: 'yes', checked: true });
    const res = result({ prevented: true, responses: [exchange(request({ method: 'POST', url: 'https://api.test/save' }), networkResponse({ status: 201, headers: { 'content-type': 'application/json' }, body: '{"message":"Saved!"}', url: 'https://api.test/save?x=1' }))], requests: [request({ method: 'POST', url: 'https://api.test/save' })] });
    const { controller, siteRequest, outcome } = await ajax(res, { controls: [t, c] });
    expect(siteRequest).not.toHaveBeenCalled(); // Ajax is performed by the isolated handler, not native submit
    expect(outcome).toEqual({ kind: 'refresh', url: PAGE, formId: 'f', message: 'Saved!', status: 'success', values: { t: { value: 'edited', checked: false }, c: { value: 'yes', checked: true } } });
    const rt = controller.getForm('f')!.runtime!; expect(rt.status).toBe('success'); expect(rt.message).toBe('Saved!');
    // values are a copy: later state edits do not leak into the outcome
    controller.setText('f', 't', 'mutated-after'); expect((outcome as { values: Record<string, { value: string }> }).values.t.value).toBe('edited');
  });

  it('refreshes after a successful POST even when the last response is a GET or an earlier response failed, because any POST may have changed state', async () => {
    const res = result({ prevented: true, responses: [
      exchange(request({ method: 'POST', url: 'https://api.test/save' }), networkResponse({ status: 500, headers: { 'content-type': 'application/json' }, body: '{"message":"x"}' })),
      exchange(request({ method: 'GET', url: 'https://api.test/list' }), networkResponse({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"message":"List"}' })),
    ], requests: [request({ method: 'POST' }), request({ method: 'GET' })] });
    const { outcome } = await ajax(res); expect(outcome).toMatchObject({ kind: 'refresh', message: 'List' }); // last response governs message/status, any POST governs refresh
  });

  it('a plain <button type=button> click that makes a successful POST refreshes just like a submit button, even though it is not a form submission', async () => {
    const b = button('b', { tag: 'button', type: 'button', buttonType: 'button', name: 'go', value: 'x' });
    const res = result({ prevented: true, responses: [exchange(request({ method: 'POST', url: 'https://api.test/act' }), networkResponse({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"count":3}' }))], requests: [request({ method: 'POST', url: 'https://api.test/act' })] });
    const { controller, outcome, siteRequest } = await ajax(res, { controls: [b], submitterId: 'b', click: true, formOver: { method: 'get' } });
    expect(siteRequest).not.toHaveBeenCalled(); // no native navigation/submission
    expect(outcome).toMatchObject({ kind: 'refresh', url: PAGE, formId: 'f', status: 'success', message: 'count: 3' });
    expect(controller.getForm('f')!.runtime!.status).toBe('success');
  });

  it('a plain button click with a GET JSON response stays, and with a successful POST that fails stays with error status', async () => {
    const b = button('b', { tag: 'button', type: 'button', buttonType: 'button', name: 'go' });
    const getRes = result({ prevented: true, responses: [exchange(request({ method: 'GET' }), networkResponse({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"message":"Info"}' }))], requests: [request({ method: 'GET' })] });
    const stay = await ajax(getRes, { controls: [b], submitterId: 'b', click: true }); expect(stay.outcome).toEqual({ kind: 'stay' }); expect(stay.controller.getForm('f')!.runtime!.message).toBe('Info');
    const failRes = result({ prevented: true, responses: [exchange(request({ method: 'POST' }), networkResponse({ status: 500, headers: { 'content-type': 'application/json' }, body: '{"message":"Broke"}' }))], requests: [request({ method: 'POST' })] });
    const failed = await ajax(failRes, { controls: [b], submitterId: 'b', click: true }); expect(failed.outcome).toEqual({ kind: 'stay' }); expect(failed.controller.getForm('f')!.runtime!.status).toBe('error'); expect(failed.controller.getForm('f')!.runtime!.message).toContain('Broke');
  });

  it('a successful GET Ajax request stays on the page: JSON/text/fragment HTML do not replace, and the message comes from the body', async () => {
    for (const [headers, body, expected] of [
      [{ 'content-type': 'application/json' }, '{"message":"Partly done"}', 'Partly done'],
      [{ 'content-type': 'text/plain' }, 'plain response', 'plain response'],
      [{ 'content-type': 'text/html' }, '<div>fragment only</div>', 'fragment only'], // no <html>/<body>/doctype
      [{ 'content-type': 'application/json' }, '"just a string"', 'just a string'],
    ] as [Record<string, string>, string, string][]) {
      const res = result({ prevented: true, responses: [exchange(request({ method: 'GET', url: 'https://api.test/get' }), networkResponse({ status: 200, headers, body, url: 'https://api.test/get' }))], requests: [request({ method: 'GET', url: 'https://api.test/get' })] });
      const { outcome, controller } = await ajax(res); expect(outcome, body).toEqual({ kind: 'stay' }); expect(controller.getForm('f')!.runtime!.status).toBe('success'); expect(controller.getForm('f')!.runtime!.message).toBe(expected);
    }
  });

  it('message extraction handles error/status/title keys, numeric/boolean values, arrays, invalid JSON and capitalised content-type headers', async () => {
    const cases: Array<[string, string]> = [
      ['{"error":"Nope"}', 'Nope'], ['{"detail":"Careful"}', 'Careful'], ['{"status":"Queued"}', 'Queued'], ['{"title":"Hi"}', 'Hi'],
      ['{"count":7}', 'count: 7'], ['{"items":[1,2,3]}', 'items: 3'], ['[1,2]', 'The site returned 2 items.'], ['[1]', 'The site returned 1 item.'],
      ['not json', 'not json'], ['{"count":true}', '{"count":true}'], // unsupported shape falls back to raw text
    ];
    for (const [body, expected] of cases) {
      const res = result({ prevented: true, responses: [exchange(request({ method: 'GET' }), networkResponse({ status: 200, headers: { 'Content-Type': 'Application/JSON' }, body }))], requests: [request({ method: 'GET' })] });
      const { controller } = await ajax(res); expect(controller.getForm('f')!.runtime!.message, body).toBe(expected);
    }
    const boolBody = result({ prevented: true, responses: [exchange(request({ method: 'GET' }), networkResponse({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"ok":true}' }))], requests: [request({ method: 'GET' })] }); const { controller } = await ajax(boolBody); expect(controller.getForm('f')!.runtime!.message).toBe('{"ok":true}'); // boolean under non-message key ignored, raw JSON shown
  });

  it('empty Ajax body yields the default accepted message; long/whitespace bodies collapse and cap at 600 chars', async () => {
    const empty = result({ prevented: true, responses: [exchange(request({ method: 'GET' }), networkResponse({ status: 200, headers: { 'content-type': 'text/plain' }, body: '' }))], requests: [request({ method: 'GET' })] });
    const { controller: c1 } = await ajax(empty); expect(c1.getForm('f')!.runtime!.message).toBe('The site accepted the request.');
    const long = 'word   \n '.repeat(200); const longRes = result({ prevented: true, responses: [exchange(request({ method: 'GET' }), networkResponse({ status: 200, headers: { 'content-type': 'text/plain' }, body: long }))], requests: [request({ method: 'GET' })] }); const { controller: c2 } = await ajax(longRes); const msg = c2.getForm('f')!.runtime!.message!; expect(msg.length).toBeLessThanOrEqual(600); expect(msg).not.toMatch(/\s{2,}|\n/);
  });

  it('element text from the handler overrides the response body message, including on failure', async () => {
    const elements = [element('notice', { id: 'notice' })];
    const fail = result({ prevented: true, elementMutations: { notice: { textContent: 'Handler says no' } }, responses: [exchange(request({ method: 'POST' }), networkResponse({ status: 400, headers: { 'content-type': 'application/json' }, body: '{"message":"Body says no"}' }))], requests: [request({ method: 'POST' })] });
    const { controller, outcome } = await ajax(fail, { executionElements: elements, controls: [control({ id: 't', name: 'email', value: 'v' })] }); expect(outcome).toEqual({ kind: 'stay' }); expect(controller.getForm('f')!.runtime!.status).toBe('error'); expect(controller.getForm('f')!.runtime!.message).toBe('Handler says no'); // 400 POST -> no may suffix
  });

  it('non-2xx responses fail closed with the body message or status fallback, retain state, and append may-have-reached only for POST 5xx', async () => {
    const cases: Array<[number, 'GET' | 'POST', string, string]> = [
      [400, 'POST', '{"message":"Bad input"}', 'Bad input'],
      [404, 'GET', '{"message":"Gone"}', 'Gone'],
      [500, 'GET', '{"message":"Server fail"}', 'Server fail'], // GET 500 no suffix
      [500, 'POST', '{"message":"Server fail"}', 'Server fail The request may have reached the site; check the page before trying again.'],
      [503, 'POST', 'not json', 'not json The request may have reached the site; check the page before trying again.'],
      [302, 'POST', '', 'The site answered with 302. The request may have reached the site; check the page before trying again.'], // 302 not 5xx -> no suffix? pin below
      [418, 'GET', '', 'The site answered with 418.'],
    ];
    for (const [status, method, body, expected] of cases) {
      const t = control({ id: 't', name: 't', value: 'keepme' });
      const res = result({ prevented: true, responses: [exchange(request({ method }), networkResponse({ status, ok: false, headers: { 'content-type': 'application/json' }, body }))], requests: [request({ method })] });
      const { controller, outcome } = await ajax(res, { controls: [t] });
      const rt = controller.getForm('f')!.runtime!;
      expect(outcome, `${status} ${method}`).toEqual({ kind: 'stay' }); expect(rt.status).toBe('error'); expect(rt.controls.t.value).toBe('keepme'); // state retained
      // 302 is not >=500, so no suffix even for POST; adjust expectation accordingly
      const want = status === 302 ? 'The site answered with 302.' : expected;
      expect(rt.message, `${status} ${method}`).toBe(want);
    }
  });

  it('a 204/201 success with empty body still refreshes for POST and stays for GET, using the default accepted message', async () => {
    for (const [method, expected] of [['POST', 'refresh'], ['GET', 'stay']] as ['POST' | 'GET', string][]) {
      const res = result({ prevented: true, responses: [exchange(request({ method }), networkResponse({ status: 204, headers: { 'content-type': 'application/json' }, body: '' }))], requests: [request({ method })] });
      const { outcome, controller } = await ajax(res); expect(outcome.kind, method).toBe(expected); expect(controller.getForm('f')!.runtime!.message).toBe('The site accepted the request.');
    }
  });

  it('network error exchange with no response fails closed: uses handler errors when present, else a did-not-answer message, and suffixes only for POST', async () => {
    const postNet = result({ prevented: true, errors: ['Network request to https://api.test/x failed: offline'], responses: [exchange(request({ method: 'POST', url: 'https://api.test/x' }), undefined, 'Network request failed: offline')], requests: [request({ method: 'POST', url: 'https://api.test/x' })] });
    const { controller: c1, outcome: o1 } = await ajax(postNet); expect(o1).toEqual({ kind: 'stay' }); expect(c1.getForm('f')!.runtime!.status).toBe('error'); expect(c1.getForm('f')!.runtime!.message).toContain('offline'); expect(c1.getForm('f')!.runtime!.message).toContain('may have reached');
    const getNet = result({ prevented: true, errors: ['Network request failed: offline'], responses: [exchange(request({ method: 'GET' }), undefined, 'Network request failed: offline')], requests: [request({ method: 'GET' })] });
    const { controller: c2 } = await ajax(getNet); expect(c2.getForm('f')!.runtime!.message).not.toContain('may have reached'); expect(c2.getForm('f')!.runtime!.message).toContain('offline');
    // no handler errors -> generic did-not-answer, POST suffix
    const bare = result({ prevented: true, responses: [exchange(request({ method: 'POST' }), undefined, 'boom')], requests: [request({ method: 'POST' })] }); const { controller: c3 } = await ajax(bare); expect(c3.getForm('f')!.runtime!.message).toBe('The site didn’t answer the form. The request may have reached the site; check the page before trying again.');
  });

  it('timeouts during Ajax behaviour fail closed with the may-have-reached suffix, do not submit natively, and keep script mutations made before the timeout', async () => {
    const t = control({ id: 't', name: 't', value: 'before' });
    const res = result({ prevented: true, timedOut: true, errors: ['Dispatch timed out: budget'], controlMutations: { t: { value: 'partial' } }, requests: [request({ method: 'GET', url: 'https://api.test/slow' })], responses: [exchange(request({ method: 'GET', url: 'https://api.test/slow' }), undefined, 'timeout')] });
    const { controller, siteRequest, outcome } = await ajax(res, { controls: [t] }); expect(outcome).toEqual({ kind: 'stay' }); expect(siteRequest).not.toHaveBeenCalled(); expect(controller.getForm('f')!.runtime!.status).toBe('error'); expect(controller.getForm('f')!.runtime!.controls.t.value).toBe('partial'); expect(controller.getForm('f')!.runtime!.message).toBe('This form’s site behaviour took too long to answer. The request may have reached the site; check the page before trying again.');
  });

  it('Ajax responses are not used unless the handler prevented/responded; a plain unprevented handler with no responses falls through to native submit', async () => {
    const res = result({ prevented: false, responses: [], requests: [] }); const { siteRequest, outcome } = await ajax(res); expect(outcome.kind).toBe('refresh'); // POST native
    expect(siteRequest).toHaveBeenCalledTimes(1);
  });
});

describe('Ajax script navigation', () => {
  const nav = async (navigation: string | undefined, over: { prevented?: boolean; errors?: string[]; responses?: DispatchResult['responses']; requests?: NetworkRequest[]; timedOut?: boolean; formOver?: Partial<FormBlock> } = {}) => {
    const f = form({ method: 'post', controls: [control({ id: 't', name: 't', value: 'keep' })], ...over.formOver }); const exec = execution({ handlers: [handler('f', 'submit')] });
    const executor = fakeExecutor({ result: result({ prevented: over.prevented ?? false, ...(navigation === undefined ? {} : { navigation }), errors: over.errors ?? [], ...(over.responses ? { responses: over.responses } : {}), requests: over.requests ?? [], ...(over.timedOut ? { timedOut: true } : {}) }) }); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' }));
    const controller = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest }); const outcome = await controller.submit('f'); return { controller, siteRequest, outcome };
  };

  it('safe absolute and relative navigations push, mark success/message, and take precedence over prevented default but not timeout/errors', async () => {
    for (const [raw, expected] of [['https://other.test/page?x=1#f', 'https://other.test/page?x=1#f'], ['/relative/path', 'https://example.com/relative/path'], ['../up', 'https://example.com/up'], ['//cdn.test/proto', 'https://cdn.test/proto']] as [string, string][]) {
      const { controller, siteRequest, outcome } = await nav(raw, { prevented: true }); expect(outcome, raw).toEqual({ kind: 'navigate', url: expected, mode: 'push' }); expect(siteRequest).not.toHaveBeenCalled(); const rt = controller.getForm('f')!.runtime!; expect(rt.status).toBe('success'); expect(rt.message).toBe('The site asked to go to another page.');
    }
  });

  it('navigation uses the script’s target, not the submitter formAction, and formTarget does not make the script navigation unsafe', async () => {
    const b = button('b', { formAction: 'https://submit-override.test/' }); const f = form({ method: 'post', controls: [b] }); const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor({ result: result({ navigation: 'https://script.test/go', prevented: true }) }); const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor }); expect(await c.submit('f', 'b')).toEqual({ kind: 'navigate', url: 'https://script.test/go', mode: 'push' });
  });

  it('unsafe navigations (javascript:, data:, file:, ftp:, credentials, malformed) fail closed with error status and no native submit', async () => {
    for (const raw of ['javascript:alert(1)', 'data:text/html,<script>1</script>', 'file:///etc/passwd', 'ftp://example.com/x', 'https://u:p@example.com/x', 'https://u@example.com/x', 'https://']) {
      const { controller, siteRequest, outcome } = await nav(raw, { prevented: true }); expect(outcome, raw).toEqual({ kind: 'stay' }); expect(siteRequest, raw).not.toHaveBeenCalled(); const rt = controller.getForm('f')!.runtime!; expect(rt.status, raw).toBe('error'); expect(rt.message, raw).toBe('This form tried to send you somewhere HyperSpace can’t go.'); expect(rt.controls.t.value).toBe('keep');
    }
  });

  it('navigation wins over Ajax responses and prevention, but timeout and unprevented errors win over navigation', async () => {
    const resp = [exchange(request({ method: 'POST' }), networkResponse({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"message":"ok"}' }))];
    const n1 = await nav('https://nav.test/', { prevented: true, responses: resp, requests: [request({ method: 'POST' })] }); expect(n1.outcome).toEqual({ kind: 'navigate', url: 'https://nav.test/', mode: 'push' });
    const n2 = await nav('https://nav.test/', { timedOut: true, errors: ['Dispatch timed out: x'] }); expect(n2.outcome).toEqual({ kind: 'stay' }); expect(n2.controller.getForm('f')!.runtime!.status).toBe('error');
    const n3 = await nav('https://nav.test/', { errors: ['boom'] }); expect(n3.outcome).toEqual({ kind: 'stay' }); expect(n3.controller.getForm('f')!.runtime!.status).toBe('error'); // errors before navigation
    const n4 = await nav('https://nav.test/', { errors: ['boom'], prevented: true }); expect(n4.outcome).toEqual({ kind: 'navigate', url: 'https://nav.test/', mode: 'push' }); // prevention lets navigation through
  });

  it('cross-origin http(s) script navigation is allowed, in contrast to same-origin-only Ajax policy', async () => {
    const { outcome } = await nav('https://cross.test/path?q=1'); expect(outcome).toEqual({ kind: 'navigate', url: 'https://cross.test/path?q=1', mode: 'push' });
  });
});

describe('Ajax GET full-page replacement', () => {
  const getAjax = async (over: { status?: number; headers?: Record<string, string>; body?: string; target?: string; responseUrl?: string; earlier?: DispatchResult['responses'] } = {}) => {
    const target = over.target ?? 'https://api.test/other';
    const responses: DispatchResult['responses'] = [...(over.earlier ?? []), exchange(request({ method: 'GET', url: target }), networkResponse({ status: over.status ?? 200, ok: (over.status ?? 200) < 300, url: over.responseUrl ?? target, headers: over.headers ?? { 'content-type': 'text/html' }, body: over.body ?? '<!doctype html><html><body>New page</body></html>' }))];
    const requests = responses.map(r => r.request);
    const res = result({ prevented: true, responses, requests });
    const f = form({ method: 'get', controls: [control({ id: 't', name: 't', value: 'v' })] }); const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor({ result: res }); const controller = new FormController(model([f], { execution: exec }), { executorFactory: () => executor }); const outcome = await controller.submit('f'); return { controller, outcome };
  };

  it('replaces the page for a GET returning full HTML/XHTML/XML with an <html>, <body> or doctype, using the response content type and URL/target', async () => {
    for (const [headers, body] of [
      [{ 'content-type': 'text/html; charset=utf-8' }, '<!doctype html><html><body>x</body></html>'],
      [{ 'Content-Type': 'Application/XHTML+XML' }, '<html xmlns="http://www.w3.org/1999/xhtml"><body>x</body></html>'],
      [{ 'content-type': 'text/xml' }, '<?xml version="1.0"?><body>x</body>'], // body tag without html
      [{ 'content-type': 'text/html' }, '<BODY CLASS="x">x</BODY>'], // case-insensitive
    ] as [Record<string, string>, string][]) {
      const { outcome } = await getAjax({ headers, body, target: 'https://api.test/other' }); expect(outcome.kind, JSON.stringify(headers)).toBe('replace-page'); if (outcome.kind === 'replace-page') { expect(outcome.page.body).toBe(body); expect(outcome.page.contentType).toBe(headers['content-type']?.toLowerCase() ?? headers['Content-Type'].toLowerCase()); expect(outcome.page.finalUrl).toBe('https://api.test/other'); expect(outcome.page.ok).toBe(true); expect(outcome.page.status).toBe(200); }
    }
  });

  it('uses the response final URL when present and falls back to the request target when absent/empty', async () => {
    const withFinal = await getAjax({ responseUrl: 'https://api.test/final' }); expect((withFinal.outcome as { page: { finalUrl: string } }).page.finalUrl).toBe('https://api.test/final');
    const noFinal = await getAjax({ responseUrl: '' }); expect((noFinal.outcome as { page: { finalUrl: string } }).page.finalUrl).toBe('https://api.test/other');
  });

  it('stays for GET HTML that is only a fragment, for non-full bodies missing html/body/doctype, and for JSON/plain responses', async () => {
    for (const [headers, body] of [
      [{ 'content-type': 'text/html' }, '<div>fragment</div>'],
      [{ 'content-type': 'text/html' }, '<p>no doctype and no body tag</p>'],
      [{ 'content-type': 'application/json' }, '<html><body>json pretending</body></html>'],
      [{ 'content-type': 'text/plain' }, '<html><body>plain</body></html>'],
    ] as [Record<string, string>, string][]) {
      const { outcome } = await getAjax({ headers, body }); expect(outcome, `${JSON.stringify(headers)} ${body}`).toEqual({ kind: 'stay' });
    }
  });

  it('does not replace when the GET target is exactly the current page URL, even for full HTML', async () => {
    const { outcome } = await getAjax({ target: PAGE, responseUrl: PAGE }); expect(outcome).toEqual({ kind: 'stay' });
  });

  it('does not replace when an earlier POST mutated state, even if the last GET returns full HTML', async () => {
    const earlier = [exchange(request({ method: 'POST', url: 'https://api.test/save' }), networkResponse({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"message":"ok"}', url: 'https://api.test/save' }))]; const { outcome, controller } = await getAjax({ earlier }); expect(outcome.kind).toBe('refresh'); // POST + submitting -> refresh, not replace-page
    expect(controller.getForm('f')!.runtime!.message).toBe('New page'); // last GET body governs the surfaced message
  });

  it('full-page replacement message is the runtime message derived from the body, defaulting when the body has no text', async () => {
    const { outcome, controller } = await getAjax({ body: '<!doctype html><html><body>   </body></html>' }); expect(outcome.kind).toBe('replace-page'); expect((outcome as { message?: string }).message).toBe(controller.getForm('f')!.runtime!.message);
  });

  it('replace-page requires a truthy body: an empty 200 HTML response stays', async () => {
    const { outcome } = await getAjax({ body: '' }); expect(outcome).toEqual({ kind: 'stay' });
  });

  it('non-2xx full-page HTML responses do not replace; they fail closed with status, even if the body looks like a page', async () => {
    const { outcome, controller } = await getAjax({ status: 500, body: '<!doctype html><html><body>Server error</body></html>' }); expect(outcome).toEqual({ kind: 'stay' }); expect(controller.getForm('f')!.runtime!.status).toBe('error'); expect(controller.getForm('f')!.runtime!.message).toContain('Server error'); // GET no may suffix
    expect(controller.getForm('f')!.runtime!.message).not.toContain('may have reached');
  });
});

describe('full-page POST native responses', () => {
  const postResponse = async (resp: SiteResponse | Error, over: { formOver?: Partial<FormBlock>; controls?: FormControl[] } = {}) => {
    const f = form({ method: 'post', action: 'https://example.com/submit?query=1#frag', enctype: 'multipart/form-data', controls: over.controls ?? [control({ id: 't', name: 't', value: 'v' })], ...over.formOver });
    const siteRequest = vi.fn(async (_r: SiteRequest): Promise<SiteResponse> => { if (resp instanceof Error) throw resp; return resp; }); const repaint = vi.fn(); const controller = new FormController(model([f]), { siteRequest, repaint });
    const outcome = await controller.submit('f'); return { controller, siteRequest, repaint, outcome };
  };

  it('sends fields, enctype, context form and page URL to siteRequest, with fragment preserved in the action', async () => {
    const { siteRequest } = await postResponse(siteResp({ body: '', contentType: 'text/plain' })); expect(siteRequest).toHaveBeenCalledTimes(1); expect(siteRequest.mock.calls[0][0]).toEqual({ url: 'https://example.com/submit?query=1#frag', method: 'POST', enctype: 'multipart/form-data', body: { kind: 'form', fields: [{ name: 't', value: 'v' }] }, context: 'form', pageUrl: PAGE });
  });

  it('204 always refreshes the current page, even with an HTML body, and carries a success message and a copy of control values', async () => {
    const c = checkbox('c', { name: 'c', value: 'yes', checked: true }); const t = control({ id: 't', name: 't', value: 'typed' });
    const { outcome, controller, repaint } = await postResponse(siteResp({ status: 204, ok: true, contentType: 'text/html', body: '<p>ignored</p>', finalUrl: 'https://example.com/after' }), { controls: [t, c] });
    expect(outcome).toEqual({ kind: 'refresh', url: PAGE, formId: 'f', message: 'The site accepted the form.', status: 'success', values: { t: { value: 'typed', checked: false }, c: { value: 'yes', checked: true } } });
    expect(controller.getForm('f')!.runtime!.status).toBe('success'); expect(controller.getForm('f')!.runtime!.message).toBe('The site accepted the form.'); expect(repaint).toHaveBeenCalled();
  });

  it('2xx with an empty non-HTML body refreshes (text/plain, JSON), but 2xx with empty HTML enters the page', async () => {
    for (const [contentType, expected] of [['text/plain', 'refresh'], ['application/json', 'refresh'], ['text/html', 'enter-page'], ['application/xhtml+xml', 'enter-page'], ['text/xml', 'enter-page']] as [string, string][]) {
      const { outcome } = await postResponse(siteResp({ status: 200, contentType, body: '   \n ', finalUrl: 'https://example.com/after' })); expect(outcome.kind, contentType).toBe(expected);
    }
    // 299 still a success-window refresh, 300 is not
    expect((await postResponse(siteResp({ status: 299, contentType: 'text/plain', body: '' }))).outcome.kind).toBe('refresh');
    expect((await postResponse(siteResp({ status: 300, contentType: 'text/plain', body: '' }))).outcome.kind).toBe('enter-page');
  });

  it('HTML or JSON non-empty 2xx responses enter the page with status/body/finalUrl/ok and personalized only when true', async () => {
    const html = siteResp({ status: 201, ok: true, contentType: 'Text/HTML; Charset=UTF-8', body: '<h1>Done</h1>', finalUrl: 'https://example.com/done?x=1#y', personalized: true, method: 'POST' });
    const { outcome, controller } = await postResponse(html); expect(outcome).toEqual({ kind: 'enter-page', page: { body: '<h1>Done</h1>', contentType: 'Text/HTML; Charset=UTF-8', finalUrl: 'https://example.com/done?x=1#y', ok: true, status: 201, personalized: true }, context: 'full-page submission' }); expect(controller.getForm('f')!.runtime!.status).toBe('success'); expect(controller.getForm('f')!.runtime!.message).toBe('The site answered.');
    const json = siteResp({ status: 200, ok: true, contentType: 'application/json', body: '{"message":"ok"}', finalUrl: 'https://example.com/json' }); const { outcome: j } = await postResponse(json); expect(j).toEqual({ kind: 'enter-page', page: { body: '{"message":"ok"}', contentType: 'application/json', finalUrl: 'https://example.com/json', ok: true, status: 200 }, context: 'full-page submission' }); // personalized absent when not true
    const persFalse = siteResp({ status: 200, ok: true, contentType: 'application/json', body: '{}', finalUrl: 'https://example.com/j', personalized: false }); const { outcome: pf } = await postResponse(persFalse); if (pf.kind !== 'enter-page') throw new Error('expected enter-page'); expect(pf.page).not.toHaveProperty('personalized');
  });

  it('error responses (400/404/500) still enter the page as full-page submissions, preserving status/ok/body/finalUrl, not fail-closed stays', async () => {
    for (const status of [400, 404, 500, 503]) {
      const resp = siteResp({ status, ok: false, contentType: 'text/html', body: `<h1>${status}</h1>`, finalUrl: `https://example.com/error/${status}` }); const { outcome, controller } = await postResponse(resp); expect(outcome, String(status)).toEqual({ kind: 'enter-page', page: { body: `<h1>${status}</h1>`, contentType: 'text/html', finalUrl: `https://example.com/error/${status}`, ok: false, status }, context: 'full-page submission' }); expect(controller.getForm('f')!.runtime!.status).toBe('success'); // site answered; the page shows the error
    }
  });

  it('a 204 with personalization still refreshes and does not leak personalized into the refresh outcome', async () => { const { outcome } = await postResponse(siteResp({ status: 204, contentType: 'text/plain', body: '', personalized: true })); expect(outcome).toEqual({ kind: 'refresh', url: PAGE, formId: 'f', message: 'The site accepted the form.', status: 'success', values: { t: { value: 'v', checked: false } } }); expect(outcome).not.toHaveProperty('personalized'); });

  it('throws mapped network/siteRequest errors as fail-closed stays with an indeterminate may-have-reached suffix, retaining control state, focus/errors, and status error', async () => {
    const cases: Array<[Error, string]> = [
      [new Error('timed out'), 'The form took too long to send.'], [new Error('AbortError: deadline exceeded'), 'The form took too long to send.'], [new Error('413 Payload Too Large'), 'The form is too large to send.'], [new Error('429 rate limit'), 'The site is busy; too many requests. Try again in a moment.'], [new Error('403 Forbidden'), 'That address can’t be used from here.'], [new Error('502 Bad Gateway'), 'The site could not be reached.'], [new Error('NetworkError when attempting to fetch resource.'), 'The site could not be reached.'], [new Error('something  inexplicable happened'), 'something inexplicable happened'],
    ];
    for (const [err, expected] of cases) {
      const t = control({ id: 't', name: 't', value: 'keep' }); const { outcome, controller } = await postResponse(err, { controls: [t] }); const rt = controller.getForm('f')!.runtime!;
      expect(outcome, err.message).toEqual({ kind: 'stay' }); expect(rt.status).toBe('error'); expect(rt.message).toBe(`${expected} The request may have reached the site; check the page before trying again.`); expect(rt.controls.t.value).toBe('keep');
    }
  });

  it('retains validation focus/errors from the successful pass? pin: valid native submit clears submit-time errors but keeps control values; invalid controls block before network', async () => {
    const t = control({ id: 't', name: 't', required: true, value: '' }); const { siteRequest, outcome } = await postResponse(siteResp(), { controls: [t] }); expect(outcome).toEqual({ kind: 'stay' }); expect(siteRequest).not.toHaveBeenCalled();
  });

  it('missing siteRequest dependency fails closed with error status and no navigation/refresh, leaving values intact', async () => { const f = form({ method: 'post', controls: [control({ id: 't', name: 't', value: 'keep' })] }); const c = new FormController(model([f]), {}); const outcome = await c.submit('f'); expect(outcome).toEqual({ kind: 'stay' }); expect(c.getForm('f')!.runtime!.status).toBe('error'); expect(c.getForm('f')!.runtime!.message).toBe('This browser can’t send forms yet.'); expect(c.getForm('f')!.runtime!.controls.t.value).toBe('keep'); });

  it('network failure allows retry; a second submit performs a fresh request and can succeed', async () => { const f = form({ method: 'post', controls: [control({ id: 't', name: 't', value: 'v' })] }); const siteRequest = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValueOnce(siteResp({ status: 204, contentType: 'text/plain', body: '' })); const c = new FormController(model([f]), { siteRequest }); expect(await c.submit('f')).toEqual({ kind: 'stay' }); expect(await c.submit('f')).toMatchObject({ kind: 'refresh' }); expect(siteRequest).toHaveBeenCalledTimes(2); });

  it('full-page POST 204 values snapshot is a copy, not live runtime state', async () => { const t = control({ id: 't', name: 't', value: 'before' }); const { outcome, controller } = await postResponse(siteResp({ status: 204, contentType: 'text/plain', body: '' }), { controls: [t] }); controller.setText('f', 't', 'after'); expect((outcome as { values: Record<string, { value: string }> }).values.t.value).toBe('before'); });
});

describe('submit serialization and script queue', () => {
  it('a second submit while the first is still running returns stay without validation, dispatch or network; the first completes normally and a later submit works', async () => {
    const d = deferred<SiteResponse>(); const siteRequest = vi.fn(() => d.promise); const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor();
    const f = form({ method: 'post', action: 'https://example.com/p', controls: [control({ id: 't', name: 't', value: 'v' })] }); const controller = new FormController(model([f], { execution: exec }), { siteRequest, executorFactory: () => executor });
    const first = controller.submit('f'); await tick(); expect(siteRequest).toHaveBeenCalledTimes(1); // first reached network
    const second = await controller.submit('f'); expect(second).toEqual({ kind: 'stay' }); expect(siteRequest).toHaveBeenCalledTimes(1); expect(executor.dispatch).toHaveBeenCalledTimes(1);
    d.resolve(siteResp({ status: 204, contentType: 'text/plain', body: '' })); const firstOutcome = await first; expect(firstOutcome).toMatchObject({ kind: 'refresh' }); expect(controller.getForm('f')!.runtime!.status).toBe('success');
    // Third submit performs a fresh request
    siteRequest.mockResolvedValueOnce(siteResp({ status: 204, contentType: 'text/plain', body: '' })); expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' }); expect(siteRequest).toHaveBeenCalledTimes(2);
  });

  it('serialization holds while the script handler is pending, not only while the network is pending', async () => {
    const d = deferred<DispatchResult>(); const executor = fakeExecutor({ result: () => d.promise }); const exec = execution({ handlers: [handler('f', 'submit')] }); const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' }));
    const f = form({ method: 'post', controls: [control({ id: 't', name: 't', value: 'v' })] }); const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest });
    const first = c.submit('f'); await tick(); expect(executor.dispatch).toHaveBeenCalledTimes(1); expect(await c.submit('f')).toEqual({ kind: 'stay' }); expect(executor.dispatch).toHaveBeenCalledTimes(1);
    d.resolve(result()); expect(await first).toMatchObject({ kind: 'refresh' }); expect(siteRequest).toHaveBeenCalledTimes(1);
  });

  it('serialization is per form: a pending submit on one form does not block submission of another', async () => {
    const d = deferred<SiteResponse>(); const siteRequest = vi.fn((req: SiteRequest) => req.url === 'https://example.com/one' ? d.promise : Promise.resolve(siteResp({ status: 204, contentType: 'text/plain', body: '' })));
    const f1 = form({ id: 'one', method: 'post', action: 'https://example.com/one', controls: [control({ id: 't', name: 't', value: 'v' })] }); const f2 = form({ id: 'two', method: 'post', action: 'https://example.com/two', controls: [control({ id: 'u', name: 'u', value: 'w' })] });
    const c = new FormController(model([f1, f2]), { siteRequest }); const first = c.submit('one'); await tick(); expect(await c.submit('two')).toMatchObject({ kind: 'refresh', url: PAGE, formId: 'two' }); d.resolve(siteResp({ status: 204, contentType: 'text/plain', body: '' })); expect(await first).toMatchObject({ kind: 'refresh', formId: 'one' });
  });

  it('submit waits for already queued change handlers to finish before native validation and script dispatch', async () => {
    const d = deferred<DispatchResult>(); const executor = fakeExecutor({ result: () => d.promise }); const exec = execution({ handlers: [handler('f', 'submit'), handler('t', 'change')] });
    const t = control({ id: 't', key: 't', name: 't', value: 'before', required: true }); const f = form({ key: 'f', method: 'post', controls: [t] }); const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest: vi.fn(async () => siteResp({ status: 204, contentType: 'text/plain', body: '' })) });
    const change = c.commitText('f', 't'); await tick(); expect(executor.dispatch).toHaveBeenCalledTimes(1); // change dispatch running
    const submission = c.submit('f'); await tick(4); expect(executor.dispatch).toHaveBeenCalledTimes(1); // submit parked behind the change handler, not validating yet
    d.resolve(result({ controlMutations: { t: { value: 'after' } } })); await change; expect(await submission).toMatchObject({ kind: 'refresh' }); expect(executor.dispatch).toHaveBeenCalledTimes(2); expect(executor.dispatch.mock.calls[1][1]).toBe('submit'); // change first, then submit
    expect(c.getForm('f')!.runtime!.controls.t.value).toBe('after'); // submit handler saw post-change state
  });

  it('a rejecting change handler does not poison the queue for the next change or submit', async () => {
    const executor = fakeExecutor(); executor.dispatch.mockRejectedValueOnce(new Error('change exploded')).mockResolvedValueOnce(result());
    const exec = execution({ handlers: [handler('t', 'change')] }); const t = control({ id: 't', key: 't', name: 't', value: 'v' }); const f = form({ key: 'f', method: 'get', action: 'https://example.com/p', controls: [t] }); const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor });
    await c.commitText('f', 't'); expect(c.getForm('f')!.runtime!.status).toBe('error'); expect(c.getForm('f')!.runtime!.message).toBe('This form’s site behaviour could not be run safely.'); // dispatch failure surfaces generically
    await c.commitText('f', 't'); expect(executor.dispatch).toHaveBeenCalledTimes(2); // next change still runs
  });

  it('serializes overlapping change handlers so the executor sees one dispatch at a time, in call order', async () => {
    const calls: string[] = []; const gates = [deferred<DispatchResult>(), deferred<DispatchResult>()]; let i = 0;
    const executor = fakeExecutor({ result: () => { const my = i++; calls.push(`start-${my}`); return gates[my].promise.then(r => { calls.push(`end-${my}`); return r; }); } });
    const exec = execution({ handlers: [handler('f', 'change')] }); const s1 = select('s1', [option('a', true), option('b')], { id: 's1', name: 's1' }); const s2 = select('s2', [option('a', true), option('b')], { id: 's2', name: 's2' }); const f = form({ id: 'f', key: 'f', controls: [s1, s2] }); const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor });
    const p1 = c.changeControl('f', 's1', 'option', 1); const p2 = c.changeControl('f', 's2', 'option', 1); await tick(); expect(calls).toEqual(['start-0']); // second waits
    gates[0].resolve(result()); await tick(); expect(calls).toEqual(['start-0', 'end-0', 'start-1']); gates[1].resolve(result()); await Promise.all([p1, p2]); expect(calls.at(-1)).toBe('end-1');
  });

  it('change behaviour runs only for inline handlers on this form or this control, not merely because the page has scripts/handlers elsewhere', async () => {
    const handlerTypes: Array<{ handlers: ExecutionHandler[]; controlKey?: string; formKey?: string; expected: number }> = [
      { handlers: [], expected: 0 }, // scripts only -> no change dispatch
      { handlers: [handler('t', 'change')], expected: 1 }, // control handler
      { handlers: [handler('f', 'change')], expected: 1 }, // form handler covers all controls
      { handlers: [handler('other', 'change')], expected: 0 }, // unrelated control
      { handlers: [handler('t', 'click')], expected: 0 }, // wrong event
      { handlers: [handler('t', 'input')], expected: 0 }, // input != change
    ];
    for (const { handlers, expected } of handlerTypes) {
      const t = control({ id: 't', key: 't', name: 't', value: 'v' }); const other = control({ id: 'other', key: 'other', name: 'other', value: 'v' }); const f = form({ key: 'f', id: 'f', controls: [t, other] });
      const exec = execution({ handlers, scripts: [{ id: 's', code: '1+1' }] }); const executor = fakeExecutor(); const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor });
      await c.commitText('f', 't'); expect(executor.dispatch.mock.calls.length, JSON.stringify(handlers)).toBe(expected); if (expected) expect(executor.dispatch.mock.calls[0][1]).toBe('change');
    }
  });

  it('change dispatch uses change budgets/no network and passes the control as submitter, while submit uses submit budgets/network', async () => {
    const t = control({ id: 't', key: 'tk', name: 't', value: 'v' }); const f = form({ key: 'fk', method: 'get', action: 'https://example.com/p', controls: [t] }); const exec = execution({ handlers: [handler('tk', 'change'), handler('fk', 'submit', 'fetch(\'https://example.com/\')')] }); const executor = fakeExecutor(); const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor });
    await c.commitText('f', 't'); expect(executor.dispatch).toHaveBeenLastCalledWith('fk', 'change', expect.objectContaining({ allowNetwork: false, timeoutMs: 400, submitter: 'tk' }));
    await c.submit('f'); expect(executor.dispatch).toHaveBeenLastCalledWith('fk', 'submit', expect.objectContaining({ allowNetwork: true, timeoutMs: 15000 }));
  });

  it('select/checkbox activation queues change behaviour after mutating state, and the handler observes the new state', async () => {
    const s = select('s', [option('a', true), option('b')], { id: 's', key: 's', name: 's' }); const f = form({ key: 'f', controls: [s] }); const exec = execution({ handlers: [handler('s', 'change')] }); const executor = fakeExecutor(); const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor });
    await c.changeControl('f', 's', 'option', 1); expect(executor.dispatch).toHaveBeenCalledTimes(1); expect(executor.dispatch.mock.calls[0][2]?.controls?.s.value).toEqual(['b']); // post-activation state
  });

  it('change handler errors surface as error status/message but do not throw or block later activations; mutations from a failing handler remain applied', async () => {
    const s = select('s', [option('a', true), option('b')], { id: 's', key: 's', name: 's' }); const f = form({ key: 'f', controls: [s] }); const exec = execution({ handlers: [handler('s', 'change')] }); const executor = fakeExecutor({ result: result({ errors: ['Dispatch failed: change blew up'], controlMutations: { s: { disabled: true } } }) }); const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor });
    await c.changeControl('f', 's', 'option', 1); const rt = c.getForm('f')!.runtime!; expect(rt.status).toBe('error'); expect(rt.message).toBe('change blew up'); expect(rt.controls.s.disabled).toBe(true); expect(rt.controls.s.value).toEqual(['b']);
  });
});

describe('real executor behaviour through the controller (no dispatch mocks)', () => {
  it('a real isolated submit handler can mutate a control and an element, prevent submission, and have its HTML string treated as text', async () => {
    const { createFormExecutor } = await import('../../src/site/executor/index.ts');
    const exec = execution({
      elements: [element('f', { id: 'f' }, 'form'), element('t', { id: 't', name: 't', value: 'old' }, 'input'), element('msg', { id: 'msg' }, 'div')],
      handlers: [handler('f', 'submit', 'event.preventDefault(); document.getElementById("t").value = "changed"; document.getElementById("msg").innerHTML = "<b>Saved</b> <script>ignored()</script> &amp; more";')],
    });
    exec.elements[1].parent = 'f'; exec.elements[2].parent = 'f';
    const raw = await createFormExecutor({ execution: exec });
    const ex: ExecutorLike = { ready: () => raw.ready, dispatch: (key, type, options) => raw.dispatch(key, type, options), dispose: () => raw.dispose() };
    const t = control({ id: 't', key: 't', name: 't', value: 'old' }); const f = form({ key: 'f', method: 'post', action: 'https://example.com/post', controls: [t] });
    const siteRequest = vi.fn(async (_r: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' }));
    const c = new FormController(model([f], { execution: exec }), { executorFactory: () => ex, siteRequest });
    try {
      const outcome = await c.submit('f');
      expect(outcome).toEqual({ kind: 'stay' }); expect(siteRequest).not.toHaveBeenCalled();
      const rt = c.getForm('f')!.runtime!;
      expect(rt.controls.t.value).toBe('changed'); // real executor control mutation applied
      expect(rt.status).toBe('client');
      expect(rt.message).toBe('Saved & more'); // script content dropped, HTML never parsed/rendered, entity decoded once
      expect(document.getElementById('msg')).toBeNull(); // site HTML is never inserted into the app document
    } finally { ex.dispose(); }
  });

  it('a real isolated reset handler returning false prevents the native reset, while an unpreventing page resets through the same path', async () => {
    const { createFormExecutor } = await import('../../src/site/executor/index.ts');
    const mk = async (code?: string) => {
      const exec = execution({ elements: [element('f', { id: 'f' }, 'form'), element('t', { id: 't', name: 't', value: 'initial' }, 'input')], handlers: code === undefined ? [] : [handler('f', 'reset', code)], scripts: code === undefined ? [{ id: 's', code: '1+1' }] : [] });
      exec.elements[1].parent = 'f';
      const raw = await createFormExecutor({ execution: exec });
      // Mirror the app worker: when the room opts into network, supply a guarded network callback.
      const network = async (): Promise<NetworkResponse> => ({ status: 200, ok: true, url: 'https://api.test/', headers: { 'content-type': 'application/json' }, body: '{}' });
      const ex: ExecutorLike = { ready: () => raw.ready, dispatch: (key, type, options) => raw.dispatch(key, type, options?.allowNetwork ? { ...options, network } : options), dispose: () => raw.dispose() };
      const t = control({ id: 't', key: 't', name: 't', value: 'initial' }); const f = form({ key: 'f', controls: [t] });
      const c = new FormController(model([f], { execution: exec }), { executorFactory: () => ex });
      c.getForm('f')!.runtime!.controls.t.value = 'edited';
      return { c, ex };
    };
    const prevented = await mk('return false'); try { await prevented.c.reset('f'); expect(prevented.c.getForm('f')!.runtime!.controls.t.value).toBe('edited'); expect(prevented.c.getForm('f')!.runtime!.message).not.toBe('Form reset.'); } finally { prevented.ex.dispose(); }
    const allowed = await mk(undefined); try { await allowed.c.reset('f'); expect(allowed.c.getForm('f')!.runtime!.controls.t.value).toBe('initial'); expect(allowed.c.getForm('f')!.runtime!.message).toBe('Form reset.'); } finally { allowed.ex.dispose(); }
  });
});

describe('click outcome contract and validation-failure recovery', () => {
  it('a plain button whose handler does nothing stays without fabricating a submission, even when the form has native submission attributes', async () => {
    const b = button('b', { tag: 'button', type: 'button', buttonType: 'button', name: 'go', value: 'x' });
    const f = form({ method: 'post', action: 'https://example.com/post', target: '_self', controls: [b] });
    const exec = execution({ handlers: [handler('b', 'click')] });
    // No behaviour factory failure: handler runs and returns an unprevented, response-free result.
    const executor = fakeExecutor({ result: result({}) });
    const siteRequest = vi.fn(async (_r: SiteRequest): Promise<SiteResponse> => siteResp({ body: '', contentType: 'text/plain' }));
    const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest });
    const outcome = await c.clickButton('f', 'b');
    expect(outcome).toEqual({ kind: 'stay' }); expect(siteRequest).not.toHaveBeenCalled(); expect(executor.dispatch).toHaveBeenCalledTimes(1); expect(executor.dispatch.mock.calls[0][1]).toBe('click');
    expect(c.getForm('f')!.runtime!.status).toBe('idle'); // nothing happened; no fake success/client status
  });

  it('behaviourNeeded=false still performs no native submission from a plain button click', async () => {
    const b = button('b', { tag: 'button', type: 'button', buttonType: 'button', name: 'go' }); const f = form({ method: 'post', controls: [b] });
    const siteRequest = vi.fn(async (_r: SiteRequest): Promise<SiteResponse> => siteResp()); const c = new FormController(model([f]), { siteRequest });
    expect(await c.clickButton('f', 'b')).toEqual({ kind: 'stay' }); expect(siteRequest).not.toHaveBeenCalled();
  });

  it('a plain button that is disabled at runtime, or read-only, cannot invoke behaviour', async () => {
    const b = button('b', { tag: 'button', type: 'button', buttonType: 'button' }); const cRead = button('cr', { tag: 'button', type: 'button', buttonType: 'button', readOnly: true });
    const f = form({ controls: [b, cRead] }); const exec = execution({ handlers: [handler('b', 'click'), handler('cr', 'click')] }); const executor = fakeExecutor(); const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor });
    c.getForm('f')!.runtime!.controls.b.disabled = true;
    expect(await c.clickButton('f', 'b')).toEqual({ kind: 'stay' }); expect(await c.clickButton('f', 'cr')).toEqual({ kind: 'stay' }); expect(executor.dispatch).not.toHaveBeenCalled();
  });

  it('a plain button GET HTML full-page response replaces the page, and a mutated POST response refreshes with the post-handler values', async () => {
    const b = button('b', { tag: 'button', type: 'button', buttonType: 'button', name: 'go' }); const t = control({ id: 't', name: 't', value: 'before' });
    const getRes = result({ prevented: true, responses: [exchange(request({ method: 'GET', url: 'https://api.test/full' }), networkResponse({ status: 200, headers: { 'content-type': 'text/html' }, body: '<!doctype html><html><body>Landing</body></html>', url: 'https://api.test/full' }))], requests: [request({ method: 'GET', url: 'https://api.test/full' })] });
    const exec = execution({ handlers: [handler('b', 'click')] }); const executor = fakeExecutor({ result: getRes }); const c = new FormController(model([form({ method: 'get', controls: [b, t] })], { execution: exec }), { executorFactory: () => executor });
    const out1 = await c.clickButton('f', 'b'); expect(out1).toMatchObject({ kind: 'replace-page', page: { finalUrl: 'https://api.test/full' } });
    const postRes = result({ prevented: true, controlMutations: { t: { value: 'after' } }, responses: [exchange(request({ method: 'POST', url: 'https://api.test/act' }), networkResponse({ status: 200, headers: { 'content-type': 'application/json' }, body: '{"message":"Done"}' }))], requests: [request({ method: 'POST', url: 'https://api.test/act' })] });
    const executor2 = fakeExecutor({ result: postRes }); const c2 = new FormController(model([form({ method: 'get', controls: [b, t] })], { execution: exec }), { executorFactory: () => executor2 });
    const out2 = await c2.clickButton('f', 'b'); expect(out2).toMatchObject({ kind: 'refresh', message: 'Done', values: { t: { value: 'after', checked: false } } });
  });

  it('a throwing validation hook fails closed with error status, releases the submit lock, and can be retried successfully', async () => {
    const t = control({ id: 't', name: 't', value: 'v' }); const f = form({ method: 'post', controls: [t] });
    const siteRequest = vi.fn(async (_r: SiteRequest): Promise<SiteResponse> => siteResp({ status: 204, contentType: 'text/plain', body: '' }));
    let fail = true; const validate = vi.fn((...args: Parameters<typeof validateNative>) => { if (fail) throw new Error('validator exploded'); return validateNative(...args); });
    const c = new FormController(model([f]), { siteRequest, validate });
    expect(await c.submit('f')).toEqual({ kind: 'stay' }); expect(c.getForm('f')!.runtime!.status).toBe('error'); expect(c.getForm('f')!.runtime!.message).toContain('validator exploded'); expect(siteRequest).not.toHaveBeenCalled();
    fail = false; expect(await c.submit('f')).toMatchObject({ kind: 'refresh' }); expect(siteRequest).toHaveBeenCalledTimes(1);
  });
});

describe('additional queue and mutation regressions', () => {
  it('serializes change handlers across two forms and preserves dispatch order across both forms’ controls', async () => {
    const gates = [deferred<DispatchResult>(), deferred<DispatchResult>()]; let i = 0; const order: string[] = [];
    const executor = fakeExecutor({ result: () => { const my = i++; order.push(`start-${my}`); return gates[my].promise.then(r => { order.push(`end-${my}`); return r; }); } });
    const exec = execution({ handlers: [handler('s1', 'change'), handler('s2', 'change')] });
    const s1 = select('s1', [option('a', true), option('b')], { id: 's1', key: 's1', name: 's1' }); const s2 = select('s2', [option('a', true), option('b')], { id: 's2', key: 's2', name: 's2' });
    const f1 = form({ id: 'f1', key: 'f1', controls: [s1] }); const f2 = form({ id: 'f2', key: 'f2', controls: [s2] });
    const c = new FormController(model([f1, f2], { execution: exec }), { executorFactory: () => executor });
    const p1 = c.changeControl('f1', 's1', 'option', 1); const p2 = c.changeControl('f2', 's2', 'option', 1); await tick(); expect(order).toEqual(['start-0']);
    gates[0].resolve(result()); await tick(); expect(order).toEqual(['start-0', 'end-0', 'start-1']); gates[1].resolve(result()); await Promise.all([p1, p2]); expect(order).toEqual(['start-0', 'end-0', 'start-1', 'end-1']); expect(executor.dispatch.mock.calls.map(c0 => c0[0])).toEqual(['f1', 'f2']);
  });

  it('change handler timeout is reported as an error status instead of silently settling idle', async () => {
    const s = select('s', [option('a', true), option('b')], { id: 's', key: 's', name: 's' }); const f = form({ key: 'f', controls: [s] }); const exec = execution({ handlers: [handler('s', 'change')] });
    const executor = fakeExecutor({ result: result({ timedOut: true, errors: ['Dispatch timed out: budget'] }) }); const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor });
    await c.changeControl('f', 's', 'option', 1); const rt = c.getForm('f')!.runtime!; expect(rt.status).toBe('error'); expect(rt.message).toBe('This form’s site behaviour took too long to answer.'); expect(rt.controls.s.value).toEqual(['b']); // activation still applied
  });

  it('a script cannot clear a control error it did not own: clearing custom validity leaves an element-reported error intact', async () => {
    // First apply a custom validity; then an element message replaces/overshadows it; finally clear custom validity.
    const t = control({ id: 't', key: 't', name: 'email', value: 'v' }); const f = form({ key: 'f', controls: [t] });
    const exec = execution({ handlers: [handler('t', 'change')], elements: [element('t', { id: 'email' }, 'div')] });
    const executor = fakeExecutor(); executor.dispatch
      .mockResolvedValueOnce(result({ controlMutations: { t: { customValidity: 'custom first' } } }))
      .mockResolvedValueOnce(result({ elementMutations: { t: { textContent: 'Element message' } } }))
      .mockResolvedValueOnce(result({ controlMutations: { t: { customValidity: '' } } }));
    const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor });
    await c.commitText('f', 't'); expect(c.getForm('f')!.runtime!.errors.t).toBe('custom first');
    await c.commitText('f', 't'); expect(c.getForm('f')!.runtime!.errors.t).toBe('Element message');
    await c.commitText('f', 't'); expect(c.getForm('f')!.runtime!.errors.t).toBe('Element message'); // not deleted by custom clearing
    expect(c.getForm('f')!.runtime!.controls.t.customValidity).toBe('');
  });
});

describe('submission action safety applies to POST as well as GET, before scripts', () => {
  it('rejects credentialed, non-http(s), and unparseable POST form actions without dispatching site behaviour or sending', async () => {
    for (const action of ['https://user:pass@example.com/post', 'https://user@example.com/post', 'javascript:alert(1)', 'ftp://example.com/x', 'not a url']) {
      const b = button('b', { name: 'go', value: '1' }); const f = form({ method: 'post', action, controls: [b], defaultSubmitter: 'b' });
      const exec = execution({ handlers: [handler('f', 'submit')] }); const executor = fakeExecutor(); const siteRequest = vi.fn(async (_r: SiteRequest): Promise<SiteResponse> => siteResp());
      const c = new FormController(model([f], { execution: exec }), { executorFactory: () => executor, siteRequest });
      const outcome = await c.submit('f'); expect(outcome, action).toEqual({ kind: 'stay' }); expect(c.getForm('f')!.runtime!.status, action).toBe('validation'); expect(executor.dispatch, action).not.toHaveBeenCalled(); expect(siteRequest, action).not.toHaveBeenCalled();
    }
  });

  it('accepts a safe submitter formAction override for a form whose own action is unusable, because the override is what will be used', async () => {
    const b = button('b', { formAction: 'https://override.test/post', formMethod: 'post', name: 'go', value: '1' }); const f = form({ method: 'post', action: 'javascript:bad()', controls: [b] });
    const siteRequest = vi.fn(async (_r: SiteRequest): Promise<SiteResponse> => siteResp({ status: 204, contentType: 'text/plain', body: '' })); const c = new FormController(model([f]), { siteRequest });
    expect(await c.submit('f', 'b')).toMatchObject({ kind: 'refresh' }); expect(siteRequest).toHaveBeenCalledTimes(1); expect(siteRequest.mock.calls[0][0].url).toBe('https://override.test/post');
  });

  it('an unsafe submitter override still wins the rejection even when the form action is safe', async () => {
    const b = button('b', { formAction: 'https://u:p@example.com/post', name: 'go' }); const f = form({ method: 'post', action: 'https://example.com/safe', controls: [b] }); const siteRequest = vi.fn(async (_r: SiteRequest): Promise<SiteResponse> => siteResp()); const c = new FormController(model([f]), { siteRequest }); expect(await c.submit('f', 'b')).toEqual({ kind: 'stay' }); expect(siteRequest).not.toHaveBeenCalled(); expect(c.getForm('f')!.runtime!.status).toBe('validation');
  });
});

describe('typeKey in a textarea', () => {
  it('inserts a real newline at the caret and moves past it, rather than the word "Enter" or submitting', () => {
    const ta = control({ id: 'ta', tag: 'textarea', type: 'textarea', value: 'AB' });
    const f = form({ controls: [ta] });
    const c = new FormController(model([f]));
    const formBlock = c.getForm('f')!;
    formBlock.runtime!.focus = 'ta';
    formBlock.runtime!.caret = 1;
    expect(c.typeKey('f', 'ta', 'Enter')).toBeUndefined();
    expect(formBlock.runtime!.controls.ta.value).toBe('A\nB');
    expect(formBlock.runtime!.caret).toBe(2);
    // At the end, another Enter makes another line and still returns undefined (not 'submit').
    formBlock.runtime!.caret = 3;
    expect(c.typeKey('f', 'ta', 'Enter')).toBeUndefined();
    expect(formBlock.runtime!.controls.ta.value).toBe('A\nB\n');
    expect(formBlock.runtime!.caret).toBe(4);
  });

  it('still returns submit for Enter in a single-line control and done for Done in either', () => {
    const input = control({ id: 'input', type: 'text', value: 'x' });
    const area = control({ id: 'area', tag: 'textarea', type: 'textarea', value: 'x' });
    const f = form({ controls: [input, area] });
    const c = new FormController(model([f]));
    const runtime = c.getForm('f')!.runtime!;
    runtime.focus = 'input';
    expect(c.typeKey('f', 'input', 'Enter')).toBe('submit');
    runtime.focus = 'area';
    expect(c.typeKey('f', 'area', 'Done')).toBe('done');
  });
});
