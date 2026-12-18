// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { FormController, type FormControllerDeps, type PatternModule, type SiteRequest, type SiteResponse } from '../../src/app/formController.ts';
import type { FormBlock, FormControl, SiteModel } from '../../src/site/model.ts';
import type { PatternEvaluator, PatternJob, PatternValidationResult } from '../../src/app/formValidation.ts';
import { ready } from '../../src/app/formPatterns.ts';

const PAGE = 'https://example.com/page';

function control(overrides: Partial<FormControl> & { id: string }): FormControl {
  const tag = overrides.tag ?? 'input';
  const type = overrides.type ?? (tag === 'textarea' ? 'textarea' : tag === 'select' ? 'select-one' : tag === 'button' ? 'submit' : 'text');
  return {
    tag, type, label: overrides.id, disabled: false, readOnly: false, required: false,
    value: '', visible: true, name: overrides.id,
    ...overrides,
  } as FormControl;
}

function form(controls: FormControl[], over: Partial<FormBlock> = {}): FormBlock {
  return {
    kind: 'form', id: 'f', label: 'Form', action: 'https://example.com/submit', method: 'post',
    enctype: 'application/x-www-form-urlencoded', noValidate: false, fieldsets: [], controls, ...over,
  };
}

function model(forms: FormBlock[]): SiteModel {
  return {
    url: PAGE, title: 'Test page', palette: { background: '#fff', surface: '#fff', text: '#111', heading: '#000', link: '#00f', accent: '#f00' },
    style: { wall: { color: '#fff' }, nav: { background: '#000', color: '#fff', fontFamily: 'serif', fontWeight: 400 }, radiusPx: 0, borderColor: '#000', swatches: [] },
    fonts: [], baseFontPx: 16, headingFont: 'serif', bodyFont: 'serif', blocks: forms, links: [],
  };
}

function siteResp(over: Partial<SiteResponse> = {}): SiteResponse {
  return { status: 204, ok: true, contentType: 'text/plain', body: '', finalUrl: 'https://example.com/submit', redirects: 0, method: 'POST', ...over };
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const tick = async (n = 8) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

function okEvaluator(): PatternEvaluator & ReturnType<typeof vi.fn> {
  return vi.fn((jobs: readonly PatternJob[]) => {
    const out = new Map<string, PatternValidationResult>();
    for (const job of jobs) out.set(job.key, { status: 'ok', valid: true });
    return out;
  }) as PatternEvaluator & ReturnType<typeof vi.fn>;
}

function mismatchEvaluator(): PatternEvaluator & ReturnType<typeof vi.fn> {
  return vi.fn((jobs: readonly PatternJob[]) => {
    const out = new Map<string, PatternValidationResult>();
    for (const job of jobs) out.set(job.key, { status: 'ok', valid: false });
    return out;
  }) as PatternEvaluator & ReturnType<typeof vi.fn>;
}

function harness(forms: FormBlock[], deps: Partial<FormControllerDeps> = {}) {
  const siteRequest = vi.fn(async (_request: SiteRequest): Promise<SiteResponse> => siteResp());
  const controller = new FormController(model(forms), { siteRequest, ...deps });
  return { controller, siteRequest };
}

describe('lazy pattern module detection', () => {
  const cases: Array<{ name: string; make: () => { forms: FormBlock[]; submitter?: string } }> = [
    { name: 'disabled default control', make: () => ({ forms: [form([control({ id: 'p', pattern: '[0-9]+', value: 'abc', disabled: true })])] }) },
    { name: 'hidden control', make: () => ({ forms: [form([control({ id: 'p', type: 'hidden', visible: false, pattern: '[0-9]+', value: 'abc' })])] }) },
    { name: 'invisible control', make: () => ({ forms: [form([control({ id: 'p', visible: false, pattern: '[0-9]+', value: 'abc' })])] }) },
    { name: 'read-only control', make: () => ({ forms: [form([control({ id: 'p', readOnly: true, pattern: '[0-9]+', value: 'abc' })])] }) },
    { name: 'button control', make: () => ({ forms: [form([control({ id: 'p', tag: 'button', type: 'submit', buttonType: 'submit', pattern: '[0-9]+', value: 'abc' })])] }) },
    { name: 'textarea control', make: () => ({ forms: [form([control({ id: 'p', tag: 'textarea', type: 'textarea', pattern: '[0-9]+', value: 'abc' })])] }) },
    { name: 'number input', make: () => ({ forms: [form([control({ id: 'p', type: 'number', pattern: '[0-9]+', value: '123' })])] }) },
    { name: 'empty pattern attribute', make: () => ({ forms: [form([control({ id: 'p', pattern: '', value: 'abc' })])] }) },
    { name: 'empty value', make: () => ({ forms: [form([control({ id: 'p', pattern: '[0-9]+', value: '' })])] }) },
    { name: 'form noValidate', make: () => ({ forms: [form([control({ id: 'p', pattern: '[0-9]+', value: 'abc' })], { noValidate: true })] }) },
    { name: 'submitter formNoValidate override', make: () => ({ forms: [form([control({ id: 'p', pattern: '[0-9]+', value: 'abc' }), control({ id: 'sub', tag: 'button', type: 'submit', buttonType: 'submit', formNoValidate: true })])], submitter: 'sub' }) },
  ];

  for (const testCase of cases) {
    it(`does not load the pattern module for ${testCase.name}`, async () => {
      const evaluator = okEvaluator();
      const loader = vi.fn(async (): Promise<PatternModule> => ({ evaluatePatternBatch: evaluator }));
      const { forms, submitter } = testCase.make();
      const { controller, siteRequest } = harness(forms, { patternLoader: loader });
      const outcome = await controller.submit('f', submitter);
      expect(loader).not.toHaveBeenCalled();
      expect(evaluator).not.toHaveBeenCalled();
      expect(outcome).toMatchObject({ kind: 'refresh' });
      expect(siteRequest).toHaveBeenCalledTimes(1);
    });
  }

  it('does not load for a runtime-disabled patterned control, but does once re-enabled', async () => {
    const evaluator = okEvaluator();
    const loader = vi.fn(async (): Promise<PatternModule> => ({ evaluatePatternBatch: evaluator }));
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: 'abc' })]);
    const { controller, siteRequest } = harness([f], { patternLoader: loader });
    f.runtime!.controls.p.disabled = true;
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
    expect(loader).not.toHaveBeenCalled();
    f.runtime!.controls.p.disabled = false;
    f.runtime!.controls.p.value = '123';
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(evaluator).toHaveBeenCalledTimes(1);
    expect(siteRequest).toHaveBeenCalledTimes(2);
  });

  it('loads for enabled text-like input types and uses the live runtime value', async () => {
    const evaluator = okEvaluator();
    const loader = vi.fn(async (): Promise<PatternModule> => ({ evaluatePatternBatch: evaluator }));
    const controls = [
      control({ id: 'text', type: 'text', pattern: '[0-9]+', value: '1' }),
      control({ id: 'search', type: 'search', pattern: '[0-9]+', value: '2' }),
      control({ id: 'email', type: 'email', pattern: '[0-9]+', value: 'a@b.co' }),
      control({ id: 'url', type: 'url', pattern: '[0-9]+', value: 'https://x.test' }),
      control({ id: 'tel', type: 'tel', pattern: '[0-9]+', value: '5' }),
      control({ id: 'password', type: 'password', pattern: '[0-9]+', value: '6' }),
    ];
    const f = form(controls);
    const { controller } = harness([f], { patternLoader: loader });
    f.runtime!.controls.text.value = '7';
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
    expect(loader).toHaveBeenCalledTimes(1);
    const jobs = (evaluator as ReturnType<typeof vi.fn>).mock.calls[0][0] as PatternJob[];
    expect(new Map(jobs.map((job) => [job.pattern, job.value])).get('[0-9]+')).toBeDefined();
    expect(jobs.map((job) => job.value).sort()).toEqual(['2', '5', '6', '7', 'a@b.co', 'https://x.test'].sort());
  });

  it('loads for a mismatching pattern and reports its detail message without submitting', async () => {
    const evaluator = mismatchEvaluator();
    const loader = vi.fn(async (): Promise<PatternModule> => ({ evaluatePatternBatch: evaluator }));
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: 'abc', detail: 'Digits only' })]);
    const { controller, siteRequest } = harness([f], { patternLoader: loader });
    expect(await controller.submit('f')).toEqual({ kind: 'stay' });
    expect(f.runtime!.status).toBe('validation');
    expect(f.runtime!.errors.p).toBe('Digits only');
    expect(loader).toHaveBeenCalledTimes(1);
    expect(siteRequest).not.toHaveBeenCalled();
  });
});

describe('lazy pattern module loading behaviour', () => {
  it('awaits the loader before validation, then submits with the loaded evaluator', async () => {
    const evaluator = okEvaluator();
    const gate = deferred<PatternModule>();
    const loader = vi.fn(() => gate.promise);
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: '123' })]);
    const { controller, siteRequest } = harness([f], { patternLoader: loader });
    let settled = false;
    const pending = controller.submit('f').then((outcome) => { settled = true; return outcome; });
    await tick();
    expect(loader).toHaveBeenCalledTimes(1);
    expect(evaluator).not.toHaveBeenCalled();
    expect(siteRequest).not.toHaveBeenCalled();
    expect(settled).toBe(false);
    expect(f.runtime!.status).toBe('submitting');
    gate.resolve({ evaluatePatternBatch: evaluator });
    expect(await pending).toMatchObject({ kind: 'refresh' });
    expect(settled).toBe(true);
    expect(evaluator).toHaveBeenCalledTimes(1);
    const jobs = (evaluator as ReturnType<typeof vi.fn>).mock.calls[0][0] as PatternJob[];
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ pattern: '[0-9]+', value: '123' });
    expect(siteRequest).toHaveBeenCalledTimes(1);
  });

  it('validates against the control state current when the loader settles, not a stale gate snapshot', async () => {
    const evaluator = okEvaluator();
    const gate = deferred<PatternModule>();
    const loader = vi.fn(() => gate.promise);
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: '123' })]);
    const { controller } = harness([f], { patternLoader: loader });
    const pending = controller.submit('f');
    await tick();
    f.runtime!.controls.p.value = '456';
    gate.resolve({ evaluatePatternBatch: evaluator });
    expect(await pending).toMatchObject({ kind: 'refresh' });
    const jobs = (evaluator as ReturnType<typeof vi.fn>).mock.calls[0][0] as PatternJob[];
    expect(jobs[0].value).toBe('456');
  });

  it('fails closed on loader rejection, still reports ordinary validation, and never runs scripts or network', async () => {
    const scriptForm = form([
      control({ id: 't', required: true, value: '' }),
      control({ id: 'p', pattern: '[0-9]+', value: 'abc' }),
    ]);
    const loader = vi.fn(async (): Promise<PatternModule> => { throw new Error('chunk load failed'); });
    const dispatch = vi.fn(async () => ({ prevented: false, controlMutations: {}, elementMutations: {}, requests: [], errors: [] }));
    const executor = { ready: vi.fn(async () => ({ errors: [] })), dispatch, dispose: vi.fn() };
    const { controller, siteRequest } = harness([scriptForm], {
      patternLoader: loader,
      executorFactory: () => executor as never,
    });
    controller['model'].execution = { elements: [], scripts: [{ code: 'x()' }], handlers: [{ key: 'f', event: 'submit', code: 'return true' }] } as never;
    const outcome = await controller.submit('f');
    expect(outcome).toEqual({ kind: 'stay' });
    expect(loader).toHaveBeenCalledTimes(1);
    const rt = scriptForm.runtime!;
    expect(rt.status).toBe('validation');
    expect(rt.errors.t).toBeTruthy();
    expect(rt.errors.p).toBe('This form’s validation could not be run safely.');
    expect(rt.focus).toBe('t');
    expect(rt.message).toBe(rt.errors.t);
    expect(dispatch).not.toHaveBeenCalled();
    expect(siteRequest).not.toHaveBeenCalled();
    const validities = (controller as unknown as { validities: Map<string, { validities: Record<string, { patternMismatch: boolean; valid: boolean }> }> }).validities.get('f')!.validities;
    expect(validities.p).toMatchObject({ valid: false, patternMismatch: false });
    expect(validities.t).toMatchObject({ valid: false });
    expect((controller as unknown as { validities: Map<string, { validities: Record<string, never>; errors: Record<string, string> }> }).validities.get('f')!.errors.p).toBe('This form’s validation could not be run safely.');
  });

  it('fails closed on an invalid module shape and on an evaluator that throws', async () => {
    const f1 = form([control({ id: 'p', pattern: '[0-9]+', value: 'abc' })]);
    const h1 = harness([f1], { patternLoader: async () => ({} as PatternModule) });
    expect(await h1.controller.submit('f')).toEqual({ kind: 'stay' });
    expect(f1.runtime!.status).toBe('validation');
    expect(f1.runtime!.errors.p).toBe('This form’s validation could not be run safely.');
    h1.siteRequest.mockClear();

    const f2 = form([control({ id: 'p', pattern: '[0-9]+', value: 'abc' })]);
    const throwing: PatternEvaluator = () => { throw new Error('wasm exploded'); };
    const h2 = harness([f2], { patternLoader: async () => ({ evaluatePatternBatch: throwing }) });
    expect(await h2.controller.submit('f')).toEqual({ kind: 'stay' });
    expect(f2.runtime!.status).toBe('validation');
    expect(f2.runtime!.errors.p).toBe('This form’s validation could not be run safely.');
    expect(h2.siteRequest).not.toHaveBeenCalled();
  });

  it('fails closed on loader timeout, releases the form, and retries on the next submit', async () => {
    const never = deferred<PatternModule>();
    const firstLoader = vi.fn(() => never.promise);
    const evaluator = okEvaluator();
    const secondLoader = vi.fn(async (): Promise<PatternModule> => ({ evaluatePatternBatch: evaluator }));
    const loader = vi.fn((): Promise<PatternModule> => firstLoader.mock.calls.length < 1 ? firstLoader() : secondLoader());
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: '123' })]);
    const { controller, siteRequest } = harness([f], { patternLoader: loader, patternLoadTimeoutMs: 20 });
    const started = Date.now();
    expect(await controller.submit('f')).toEqual({ kind: 'stay' });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(f.runtime!.status).toBe('validation');
    expect(f.runtime!.errors.p).toBe('This form’s validation could not be run safely.');
    expect(siteRequest).not.toHaveBeenCalled();
    expect(loader).toHaveBeenCalledTimes(1);

    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
    expect(loader).toHaveBeenCalledTimes(2);
    expect(secondLoader).toHaveBeenCalledTimes(1);
    expect(siteRequest).toHaveBeenCalledTimes(1);

    const lateEvaluator = okEvaluator();
    never.resolve({ evaluatePatternBatch: lateEvaluator });
    await tick();
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
    expect(loader).toHaveBeenCalledTimes(2);
    expect(lateEvaluator).not.toHaveBeenCalled();
    expect(evaluator).toHaveBeenCalledTimes(2);
    expect(siteRequest).toHaveBeenCalledTimes(2);
  });

  it('retries after a transient rejection instead of poisoning later submits', async () => {
    const evaluator = okEvaluator();
    const loader = vi.fn()
      .mockRejectedValueOnce(new Error('temporary chunk failure'))
      .mockResolvedValueOnce({ evaluatePatternBatch: evaluator });
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: '123' })]);
    const { controller, siteRequest } = harness([f], { patternLoader: loader });
    expect(await controller.submit('f')).toEqual({ kind: 'stay' });
    expect(f.runtime!.status).toBe('validation');
    expect(f.runtime!.errors.p).toBe('This form’s validation could not be run safely.');
    expect(siteRequest).not.toHaveBeenCalled();
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
    expect(loader).toHaveBeenCalledTimes(2);
    expect(evaluator).toHaveBeenCalledTimes(1);
    expect(siteRequest).toHaveBeenCalledTimes(1);
    expect(f.runtime!.errors).toEqual({});
  });

  it('shares one in-flight load across concurrent submits of different forms, then reuses the evaluator', async () => {
    const evaluator = okEvaluator();
    const gate = deferred<PatternModule>();
    const loader = vi.fn(() => gate.promise);
    const f1 = form([control({ id: 'p', pattern: '[0-9]+', value: '1' })], { id: 'f1', action: 'https://example.com/one' });
    const f2 = form([control({ id: 'p', pattern: '[0-9]+', value: '2' })], { id: 'f2', action: 'https://example.com/two' });
    const { controller, siteRequest } = harness([f1, f2], { patternLoader: loader });
    const p1 = controller.submit('f1');
    const p2 = controller.submit('f2');
    await tick();
    expect(loader).toHaveBeenCalledTimes(1);
    gate.resolve({ evaluatePatternBatch: evaluator });
    expect(await p1).toMatchObject({ kind: 'refresh' });
    expect(await p2).toMatchObject({ kind: 'refresh' });
    expect(siteRequest).toHaveBeenCalledTimes(2);
    expect(evaluator).toHaveBeenCalledTimes(2);
    expect(await controller.submit('f1')).toMatchObject({ kind: 'refresh' });
    expect(loader).toHaveBeenCalledTimes(1);
    expect(evaluator).toHaveBeenCalledTimes(3);
    expect(siteRequest).toHaveBeenCalledTimes(3);
  });

  it('shares a rejecting in-flight load across concurrent submits and can retry all of them later', async () => {
    const gate = deferred<PatternModule>();
    const loader = vi.fn(() => gate.promise);
    const f1 = form([control({ id: 'p', pattern: '[0-9]+', value: '1' })], { id: 'f1' });
    const f2 = form([control({ id: 'p', pattern: '[0-9]+', value: '2' })], { id: 'f2' });
    const { controller, siteRequest } = harness([f1, f2], { patternLoader: loader });
    const p1 = controller.submit('f1');
    const p2 = controller.submit('f2');
    await tick();
    expect(loader).toHaveBeenCalledTimes(1);
    gate.reject(new Error('offline'));
    expect(await p1).toEqual({ kind: 'stay' });
    expect(await p2).toEqual({ kind: 'stay' });
    expect(f1.runtime!.errors.p).toBe('This form’s validation could not be run safely.');
    expect(f2.runtime!.errors.p).toBe('This form’s validation could not be run safely.');
    expect(siteRequest).not.toHaveBeenCalled();
    const evaluator = okEvaluator();
    loader.mockResolvedValue({ evaluatePatternBatch: evaluator });
    expect(await controller.submit('f1')).toMatchObject({ kind: 'refresh' });
    expect(await controller.submit('f2')).toMatchObject({ kind: 'refresh' });
    expect(loader).toHaveBeenCalledTimes(2);
    expect(evaluator).toHaveBeenCalledTimes(2);
  });

  it('does not start a second load for concurrent submits of the same form; the busy submit is declined', async () => {
    const gate = deferred<PatternModule>();
    const loader = vi.fn(() => gate.promise);
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: '123' })]);
    const { controller } = harness([f], { patternLoader: loader });
    const first = controller.submit('f');
    expect(await controller.submit('f')).toEqual({ kind: 'stay' });
    await tick();
    expect(loader).toHaveBeenCalledTimes(1);
    gate.resolve({ evaluatePatternBatch: okEvaluator() });
    expect(await first).toMatchObject({ kind: 'refresh' });
  });

  it('drops a late load after the controller is disposed and never certifies or submits the form', async () => {
    const evaluator = okEvaluator();
    const gate = deferred<PatternModule>();
    const loader = vi.fn(() => gate.promise);
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: '123' })]);
    const { controller, siteRequest } = harness([f], { patternLoader: loader });
    const pending = controller.submit('f');
    await tick();
    controller.dispose();
    gate.resolve({ evaluatePatternBatch: evaluator });
    expect(await pending).toEqual({ kind: 'stay' });
    expect(evaluator).not.toHaveBeenCalled();
    expect(siteRequest).not.toHaveBeenCalled();
  });

  it('caches a successful evaluator but lets a later fresh controller load its own module', async () => {
    const evaluator = okEvaluator();
    const loader = vi.fn(async (): Promise<PatternModule> => ({ evaluatePatternBatch: evaluator }));
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: '123' })]);
    const { controller } = harness([f], { patternLoader: loader });
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
    expect(loader).toHaveBeenCalledTimes(1);
  });
});

describe('injected validation bypasses all lazy loading', () => {
  it('does not inspect jobs, call the loader, or require an evaluator when a validate dependency is supplied', async () => {
    const validate = vi.fn((..._args: Parameters<NonNullable<FormControllerDeps['validate']>>) => ({ valid: true, errors: {}, validities: {} }));
    const loader = vi.fn(async (): Promise<PatternModule> => { throw new Error('must not load'); });
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: 'abc' })]);
    const { controller, siteRequest } = harness([f], { validate, patternLoader: loader });
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
    expect(validate).toHaveBeenCalledTimes(1);
    expect(validate.mock.calls[0][0]).toBe(f);
    expect(validate.mock.calls[0][1]).toBe(f.runtime);
    expect(validate.mock.calls[0][2]).toMatchObject({ noValidate: false });
    expect(loader).not.toHaveBeenCalled();
    expect(siteRequest).toHaveBeenCalledTimes(1);
  });

  it('preserves an injected validator’s fail result without falling through to the lazy path', async () => {
    const validate = vi.fn(() => ({ valid: false, errors: { p: 'injected says no' }, validities: {} }));
    const loader = vi.fn(async (): Promise<PatternModule> => ({ evaluatePatternBatch: okEvaluator() }));
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: 'abc' })]);
    const { controller, siteRequest } = harness([f], { validate, patternLoader: loader });
    expect(await controller.submit('f')).toEqual({ kind: 'stay' });
    expect(f.runtime!.status).toBe('validation');
    expect(f.runtime!.errors.p).toBe('injected says no');
    expect(f.runtime!.focus).toBe('p');
    expect(loader).not.toHaveBeenCalled();
    expect(siteRequest).not.toHaveBeenCalled();
  });

  it('awaits an async injected validator and treats it as authoritative, with no lazy import', async () => {
    const validate = vi.fn(async () => ({ valid: true, errors: {}, validities: {} })) as unknown as FormControllerDeps['validate'];
    const loader = vi.fn(async (): Promise<PatternModule> => { throw new Error('must not load'); });
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: 'abc' })]);
    const { controller, siteRequest } = harness([f], { validate, patternLoader: loader });
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
    expect(loader).not.toHaveBeenCalled();
    expect(siteRequest).toHaveBeenCalledTimes(1);
  });
});

describe('default lazy path uses the real pattern module end to end', () => {
  it('dynamically imports ready QuickJS and enforces a real pattern before network', async () => {
    await ready();
    const f = form([control({ id: 'p', pattern: '[0-9]+', value: 'abc' })]);
    const { controller, siteRequest } = harness([f]);
    expect(await controller.submit('f')).toEqual({ kind: 'stay' });
    expect(f.runtime!.status).toBe('validation');
    expect(f.runtime!.errors.p).toBe('Please match the requested format.');
    expect(siteRequest).not.toHaveBeenCalled();
    f.runtime!.controls.p.value = '123';
    expect(await controller.submit('f')).toMatchObject({ kind: 'refresh' });
    expect(siteRequest).toHaveBeenCalledTimes(1);
  });

  it('fails closed on a real catastrophic nested-quantifier pattern through the lazy default path', async () => {
    await ready();
    const f = form([control({ id: 'evil', pattern: '^(a+)+$', value: `${'a'.repeat(40)}!` })]);
    const { controller, siteRequest } = harness([f]);
    const start = Date.now();
    expect(await controller.submit('f')).toEqual({ kind: 'stay' });
    expect(Date.now() - start).toBeLessThan(2500);
    expect(f.runtime!.errors.evil).toBe('This form’s validation could not be run safely.');
    expect(siteRequest).not.toHaveBeenCalled();
  }, 4000);
});
