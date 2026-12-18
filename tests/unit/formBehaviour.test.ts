// @vitest-environment jsdom
import { JSDOM } from 'jsdom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { prepareDocument } from '../../src/site/sanitize.ts';
import { extractSite } from '../../src/site/extract.ts';
import type { FormBlock, SiteModel, SiteExecution } from '../../src/site/model.ts';
import { FormController, type ExecutorLike, type SiteRequest, type SiteResponse } from '../../src/app/formController.ts';
import type { DispatchResult } from '../../src/site/executor/types.ts';
import { ready } from '../../src/app/formRuntime.ts';

const PAGE = 'https://site.test/dir/page.html';
const hugeAttr = `data-gallery="${'g'.repeat(9000)}"`;
const hugeSvg = `<svg aria-hidden="true"><path d="${'M0 0 L1 1 '.repeat(400)}"/></svg>`;

beforeAll(async () => { await ready(); }, 30_000);

async function extracted(html: string) {
  const prepared = await prepareDocument(`<!doctype html><html><head><title>Behaviour</title></head><body>${html}</body></html>`, PAGE, async () => '');
  const dom = new JSDOM(prepared.srcdoc, { url: PAGE });
  const model = extractSite(dom.window.document, PAGE, prepared.meta, []);
  model.execution = prepared.execution;
  const forms = model.blocks.filter((block): block is FormBlock => block.kind === 'form');
  return { prepared, model, forms, dom };
}

function modelWith(model: SiteModel, forms: FormBlock[], execution?: SiteExecution): SiteModel {
  return { ...model, blocks: forms, ...(execution ? { execution } : {}) };
}

function fakeExecutor(prevented = false): ExecutorLike & { dispatch: ReturnType<typeof vi.fn> } {
  const result: DispatchResult = { prevented, controlMutations: {}, elementMutations: {}, errors: [], requests: [] };
  return { ready: vi.fn(async () => ({ errors: [] })), dispatch: vi.fn(async () => result), dispose: vi.fn() };
}

const postResponse = (): SiteResponse => ({ status: 204, ok: true, contentType: 'text/plain', body: '', finalUrl: 'https://site.test/added', redirects: 0, method: 'POST' });
const bodyOf = (req: SiteRequest) => req.body?.kind === 'form' ? Object.fromEntries(req.body.fields.map(({ name, value }) => [name, value])) : undefined;

describe('truncated extraction and serialised form model', () => {
  it('fixture-like Validate over an attr cap keeps only code-free detection, then refuses submit with values and focus preserved', async () => {
    const { prepared, model, forms } = await extracted(`
      ${hugeSvg}<div ${hugeAttr}>large enhanced gallery</div>
      <form id="validate-form" action="/shop/validated" method="post" onsubmit="return validateCode(event, this) // SECRET-HANDLER">
        <label for="code">Order code</label><input id="code" name="code" required minlength="4" maxlength="6" pattern="[A-Z]{2}[0-9]{2}" value="AB12">
        <button type="submit">Check code</button>
      </form>
      <script>function validateCode(event, form) { window.SECRET_VALIDATOR = 'SECRET-HANDLER'; return false; }</script>`);
    expect(prepared.execution.truncated).toBe(true);
    expect(prepared.execution.elements.some((el) => el.attributes['data-gallery']?.length === 2048)).toBe(true);
    expect(forms).toHaveLength(1);
    const form = forms[0]!;
    expect(form.inlineHandlers).toEqual([{ event: 'submit', element: 'form', scope: 'form' }]);
    expect(JSON.stringify(form.inlineHandlers)).not.toMatch(/validateCode|SECRET|AB12|return/);
    expect(JSON.parse(JSON.stringify(form)).inlineHandlers).toEqual(form.inlineHandlers);
    expect(form).toMatchObject({ action: 'https://site.test/shop/validated', method: 'post' });

    const siteRequest = vi.fn(async (_req: SiteRequest): Promise<SiteResponse> => postResponse());
    const factory = vi.fn(() => fakeExecutor(true));
    const confirmAction = vi.fn(() => true);
    const repaint = vi.fn();
    const controller = new FormController(modelWith(model, [form], prepared.execution), { siteRequest, executorFactory: factory, confirmAction, repaint });
    const rt = controller.getForm(form.id)!.runtime!;
    rt.focus = form.controls[0]!.id; rt.caret = 3;
    expect(await controller.submit(form.id)).toEqual({ kind: 'stay' });
    expect(factory).not.toHaveBeenCalled(); expect(siteRequest).not.toHaveBeenCalled(); expect(confirmAction).not.toHaveBeenCalled();
    expect(rt.status).toBe('error');
    expect(rt.message).toMatch(/too large or complex.*site behaviour.*submitted/i);
    expect(rt.message).not.toContain('SECRET');
    expect(rt.controls[form.controls[0]!.id]!.value).toBe('AB12');
    expect(rt.focus).toBe(form.controls[0]!.id); expect(rt.caret).toBe(3);
    expect(repaint).toHaveBeenCalled();
  });

  it('native validation still wins over the capped-behaviour block, then a corrected submit is refused before confirm/network', async () => {
    const { prepared, model, forms } = await extracted(`<div ${hugeAttr}>x</div><form action="/validate" method="post" onsubmit="return false"><input name="code" required value=""><button>Check</button></form>`);
    const form = forms[0]!;
    const siteRequest = vi.fn(async (): Promise<SiteResponse> => postResponse()); const factory = vi.fn(() => fakeExecutor()); const confirmAction = vi.fn(() => true);
    const controller = new FormController(modelWith(model, [form], prepared.execution), { siteRequest, executorFactory: factory, confirmAction });
    expect(await controller.submit(form.id)).toEqual({ kind: 'stay' });
    const rt = controller.getForm(form.id)!.runtime!;
    expect(rt.status).toBe('validation'); expect(rt.message).not.toMatch(/too large|complex/i); expect(rt.focus).toBe(form.controls[0]!.id); expect(rt.errors[form.controls[0]!.id]).toBeTruthy();
    expect(factory).not.toHaveBeenCalled(); expect(siteRequest).not.toHaveBeenCalled(); expect(confirmAction).not.toHaveBeenCalled();
    controller.setText(form.id, form.controls[0]!.id, 'AB12');
    rt.focus = form.controls[0]!.id;
    expect(await controller.submit(form.id)).toEqual({ kind: 'stay' });
    expect(rt.status).toBe('error'); expect(rt.message).toMatch(/too large or complex/i); expect(rt.controls[form.controls[0]!.id]!.value).toBe('AB12'); expect(rt.focus).toBe(form.controls[0]!.id);
    expect(factory).not.toHaveBeenCalled(); expect(siteRequest).not.toHaveBeenCalled(); expect(confirmAction).not.toHaveBeenCalled();
  });

  it('target handler on a control beyond the 4000-element execution cap is still extracted and refused', async () => {
    const filler = '<i></i>'.repeat(4002);
    const { prepared, model, forms } = await extracted(`${filler}<form action="/cart" method="post"><label>Qty <input name="qty" value="2" onchange="window.SECRET_CHANGE = 1"></label><button onclick="window.SECRET_CLICK = 1" type="submit">Add</button></form><form action="/skip" method="post" onsubmit="window.SECRET_SKIP = 1"><input name="x" value="y"><button>Skip</button></form>`);
    expect(prepared.execution.truncated).toBe(true);
    expect(prepared.execution.elements).toHaveLength(4000);
    expect(prepared.execution.handlers).toEqual([]);
    expect(forms).toHaveLength(2);
    const [add, skip] = forms as [FormBlock, FormBlock];
    expect(add.inlineHandlers).toEqual(expect.arrayContaining([
      { event: 'change', element: 'input', scope: 'control' },
      { event: 'click', element: 'button', scope: 'control' },
    ]));
    expect(JSON.stringify([...add.inlineHandlers!, ...skip.inlineHandlers!])).not.toContain('SECRET');
    const siteRequest = vi.fn(async (): Promise<SiteResponse> => postResponse()); const factory = vi.fn(() => fakeExecutor());
    const controller = new FormController(modelWith(model, [add, skip], prepared.execution), { siteRequest, executorFactory: factory });
    const control = add.controls.find((c) => c.name === 'qty')!;
    controller.setText(add.id, control.id, 'edited');
    await controller.commitText(add.id, control.id);
    const rt = controller.getForm(add.id)!.runtime!;
    expect(rt.controls[control.id]!.value).toBe('edited'); expect(rt.status).toBe('error'); expect(rt.message).toMatch(/too large or complex/i);
    expect(await controller.submit(add.id)).toEqual({ kind: 'stay' });
    expect(factory).not.toHaveBeenCalled(); expect(siteRequest).not.toHaveBeenCalled();
    expect(await controller.submit(skip.id)).toEqual({ kind: 'stay' });
    expect(controller.getForm(skip.id)!.runtime!.message).toMatch(/too large or complex/i);
    expect(siteRequest).not.toHaveBeenCalled();
  });

  it('detects form, descendant, label/legend and ancestor inline handlers without retaining values', async () => {
    const { prepared, forms } = await extracted(`<body><div data-secret="token-123" onchange="ancestorSecret()"><form action="/x" method="post" onsubmit="formSecret()"><fieldset onclick="fieldsetSecret()"><legend onclick="legendSecret()">Pick</legend><label onclick="labelSecret()"><input name="qty" value="secret-value" oninput="inputSecret()"></label><span onclick="spanSecret()">more</span></fieldset><button>Go</button></form><div ${hugeAttr}></div></div>`);
    expect(prepared.execution.truncated).toBe(true);
    const form = forms[0]!;
    expect(form.inlineHandlers).toEqual(expect.arrayContaining([
      { event: 'submit', element: 'form', scope: 'form' },
      { event: 'input', element: 'input', scope: 'control' },
      { event: 'click', element: 'fieldset', scope: 'fieldset' },
      { event: 'click', element: 'legend', scope: 'legend' },
      { event: 'click', element: 'label', scope: 'label' },
      { event: 'click', element: 'span', scope: 'descendant' },
      { event: 'change', element: 'div', scope: 'ancestor' },
    ]));
    const serialised = JSON.stringify(form.inlineHandlers);
    expect(serialised).not.toMatch(/secret|token-123|secret-value|\(\)/i);
    expect(JSON.parse(JSON.stringify(form)).inlineHandlers).toEqual(form.inlineHandlers);
  });
});

describe('Ada-like capped pages keep native fallback without handlers', () => {
  const page = `
    <form action="#main" onsubmit="skipNavigation(event)"><input name="skip" value="1"><button>Skip</button></form>
    ${hugeSvg}<div ${hugeAttr}>gallery</div>
    <form id="search" action="/search" method="get" role="search"><label for="q">Search</label><input id="q" name="q" value="pico"><button type="submit">Search</button></form>
    <form id="filter" action="/search" method="get"><label><input type="checkbox" name="inStock" value="1" checked> In stock</label><button type="submit">Filter</button></form>
    <form id="add" action="/added" method="post"><input type="hidden" name="product_id" value="3922"><label for="qty">Qty</label><input id="qty" name="qty" value="1"><button type="submit">Add to cart</button></form>`;

  it('extracts the skip target as blocked but Add/search/filter as ordinary native forms', async () => {
    const { prepared, forms } = await extracted(page);
    expect(prepared.execution.truncated).toBe(true);
    const skip = forms.find((f) => f.action.endsWith('#main'))!;
    const search = forms.find((f) => f.id.includes('search') || f.controls.some((c) => c.name === 'q'))!;
    const filter = forms.find((f) => f.controls.some((c) => c.name === 'inStock'))!;
    const add = forms.find((f) => f.controls.some((c) => c.name === 'product_id'))!;
    expect(skip.inlineHandlers).toEqual([{ event: 'submit', element: 'form', scope: 'form' }]);
    expect(search.inlineHandlers).toBeUndefined(); expect(filter.inlineHandlers).toBeUndefined(); expect(add.inlineHandlers).toBeUndefined();
    expect(JSON.parse(JSON.stringify(forms))).toHaveLength(4);
  });

  it('Add POST proceeds exactly once with the site accepting it, despite page attr truncation', async () => {
    const { prepared, model, forms } = await extracted(page);
    const add = forms.find((f) => f.controls.some((c) => c.name === 'product_id'))!;
    const siteRequest = vi.fn(async (req: SiteRequest): Promise<SiteResponse> => { expect(req).toMatchObject({ url: 'https://site.test/added', method: 'POST', context: 'form', pageUrl: PAGE }); expect(bodyOf(req)).toMatchObject({ product_id: '3922', qty: '1' }); return postResponse(); });
    const factory = vi.fn(() => fakeExecutor()); const confirmAction = vi.fn(() => true);
    const controller = new FormController(modelWith(model, forms, prepared.execution), { siteRequest, executorFactory: factory, confirmAction });
    expect(controller.getForm(add.id)!.runtime!.message).toMatch(/too large or complex/i);
    const outcome = await controller.submit(add.id);
    expect(outcome).toMatchObject({ kind: 'refresh', url: PAGE, formId: add.id, status: 'success' });
    expect(siteRequest).toHaveBeenCalledTimes(1); expect(factory).not.toHaveBeenCalled(); expect(confirmAction).toHaveBeenCalledTimes(1);
    expect(controller.getForm(add.id)!.runtime!.status).toBe('success'); expect(controller.getForm(add.id)!.runtime!.message).toBe('The site accepted the form.');
  });

  it.each([['search', 'q'], ['filter', 'inStock']] as const)('%s GET navigates once with exact successful-control encoding and no network', async (_name, field) => {
    const { prepared, model, forms } = await extracted(page);
    const form = forms.find((f) => f.controls.some((c) => c.name === field))!;
    const siteRequest = vi.fn(async (): Promise<SiteResponse> => postResponse()); const factory = vi.fn(() => fakeExecutor()); const confirmAction = vi.fn(() => true);
    const controller = new FormController(modelWith(model, forms, prepared.execution), { siteRequest, executorFactory: factory, confirmAction });
    const outcome = await controller.submit(form.id);
    const expected = field === 'q' ? 'https://site.test/search?q=pico' : 'https://site.test/search?inStock=1';
    expect(outcome).toEqual({ kind: 'navigate', url: expected, mode: 'push' });
    expect(siteRequest).not.toHaveBeenCalled(); expect(factory).not.toHaveBeenCalled(); expect(confirmAction).toHaveBeenCalledTimes(1);
    const again = await controller.submit(form.id);
    expect(again).toEqual(outcome); expect(siteRequest).not.toHaveBeenCalled(); expect(confirmAction).toHaveBeenCalledTimes(2);
  });

  it('skip form with inline onsubmit on the same capped page is refused with no navigation', async () => {
    const { prepared, model, forms } = await extracted(page);
    const skip = forms.find((f) => f.action.endsWith('#main'))!;
    const siteRequest = vi.fn(async (): Promise<SiteResponse> => postResponse()); const factory = vi.fn(() => fakeExecutor()); const confirmAction = vi.fn(() => true);
    const controller = new FormController(modelWith(model, forms, prepared.execution), { siteRequest, executorFactory: factory, confirmAction });
    const rt = controller.getForm(skip.id)!.runtime!; rt.controls[skip.controls[0]!.id]!.value = 'kept'; rt.focus = skip.controls[0]!.id;
    expect(await controller.submit(skip.id)).toEqual({ kind: 'stay' });
    expect(rt.status).toBe('error'); expect(rt.message).toMatch(/too large or complex.*site behaviour.*submitted/i); expect(rt.controls[skip.controls[0]!.id]!.value).toBe('kept'); expect(rt.focus).toBe(skip.controls[0]!.id);
    expect(siteRequest).not.toHaveBeenCalled(); expect(factory).not.toHaveBeenCalled(); expect(confirmAction).not.toHaveBeenCalled();
  });
});

describe('non-truncated pages keep isolated behaviour', () => {
  it('serialised onsubmit validator runs and can prevent native submission; allowing it submits once', async () => {
    const html = `<form action="/validate" method="post" onsubmit="return validateCode(event, this)"><input name="code" value="AB12" required><button>Check</button></form><script>function validateCode() { return false; }</script>`;
    const { prepared, model, forms } = await extracted(html);
    expect(prepared.execution.truncated).not.toBe(true); expect(forms[0]!.inlineHandlers).toBeUndefined(); expect(prepared.execution.handlers).toHaveLength(1);
    const siteRequest = vi.fn(async (): Promise<SiteResponse> => postResponse());
    const preventedExecutor = fakeExecutor(true); const preventedFactory = vi.fn(() => preventedExecutor);
    const prevented = new FormController(modelWith(model, [structuredClone(forms[0]!)], prepared.execution), { siteRequest, executorFactory: preventedFactory });
    expect(await prevented.submit(forms[0]!.id)).toEqual({ kind: 'stay' });
    expect(preventedExecutor.dispatch).toHaveBeenCalledTimes(1); expect(preventedExecutor.dispatch.mock.calls[0]![1]).toBe('submit'); expect(siteRequest).not.toHaveBeenCalled(); expect(prevented.getForm(forms[0]!.id)!.runtime!.status).toBe('client');
    const allowedExecutor = fakeExecutor(false); const allowedFactory = vi.fn(() => allowedExecutor);
    const allowed = new FormController(modelWith(model, [structuredClone(forms[0]!)], prepared.execution), { siteRequest, executorFactory: allowedFactory });
    expect(await allowed.submit(forms[0]!.id)).toMatchObject({ kind: 'refresh', status: 'success' });
    expect(allowedExecutor.dispatch).toHaveBeenCalledTimes(1); expect(siteRequest).toHaveBeenCalledTimes(1);
  });
});

describe('capped reset, plain-button click and change commits', () => {
  const page = `<div ${hugeAttr}></div>
    <form id="reset" action="/reset" method="post" onreset="window.SECRET_RESET = true"><input name="t" value="initial"><button type="reset">Reset</button></form>
    <form id="click" action="/click" method="post"><button type="button" name="go" value="x" onclick="window.SECRET_CLICK = true">Click</button></form>
    <form id="change" action="/change" method="post"><label><input type="checkbox" name="c" value="yes" onchange="window.SECRET_CHANGE = true"> Choice</label><input name="text" value="start" oninput="window.SECRET_INPUT = true"></form>`;

  it('reset with target behaviour fails closed, preserves live values/errors, and never resets or dispatches', async () => {
    const { prepared, model, forms } = await extracted(page); const form = forms.find((f) => f.id.startsWith('reset') || f.controls.some((c) => c.name === 't'))!;
    const factory = vi.fn(() => fakeExecutor()); const controller = new FormController(modelWith(model, forms, prepared.execution), { executorFactory: factory });
    const rt = controller.getForm(form.id)!.runtime!; rt.controls[form.controls[0]!.id]!.value = 'edited'; rt.errors[form.controls[0]!.id] = 'keep me'; rt.focus = form.controls[0]!.id; rt.status = 'validation';
    await controller.reset(form.id);
    expect(rt.controls[form.controls[0]!.id]!.value).toBe('edited'); expect(rt.errors[form.controls[0]!.id]).toBe('keep me'); expect(rt.focus).toBe(form.controls[0]!.id);
    expect(rt.status).toBe('error'); expect(rt.message).toMatch(/too large or complex.*site behaviour.*reset/i); expect(factory).not.toHaveBeenCalled();
  });

  it('reset without target behaviour on the same truncated page resets natively', async () => {
    const { prepared, model, forms } = await extracted(page.replace(' onreset="window.SECRET_RESET = true"', '')); const form = forms.find((f) => f.controls.some((c) => c.name === 't'))!;
    const factory = vi.fn(() => fakeExecutor()); const controller = new FormController(modelWith(model, forms, prepared.execution), { executorFactory: factory });
    const rt = controller.getForm(form.id)!.runtime!; rt.controls[form.controls[0]!.id]!.value = 'edited'; await controller.reset(form.id);
    expect(rt.controls[form.controls[0]!.id]!.value).toBe('initial'); expect(rt.message).toBe('Form reset.'); expect(rt.status).toBe('idle'); expect(factory).not.toHaveBeenCalled();
  });

  it('plain button with target click fails closed with no handler/outcome; a handler-free button only stays', async () => {
    const capped = await extracted(page); const target = capped.forms.find((f) => f.controls.some((c) => c.name === 'go'))!; const control = target.controls[0]!;
    const factory = vi.fn(() => fakeExecutor()); const siteRequest = vi.fn(async (): Promise<SiteResponse> => postResponse());
    const controller = new FormController(modelWith(capped.model, capped.forms, capped.prepared.execution), { executorFactory: factory, siteRequest });
    controller.getForm(target.id)!.runtime!.controls[control.id]!.value = 'kept';
    expect(await controller.clickButton(target.id, control.id)).toEqual({ kind: 'stay' });
    const rt = controller.getForm(target.id)!.runtime!; expect(rt.status).toBe('error'); expect(rt.message).toMatch(/too large or complex.*site behaviour.*can’t be used/i); expect(rt.controls[control.id]!.value).toBe('kept');
    expect(factory).not.toHaveBeenCalled(); expect(siteRequest).not.toHaveBeenCalled();
    const plain = await extracted(page.replace(' onclick="window.SECRET_CLICK = true"', '')); const plainForm = plain.forms.find((f) => f.controls.some((c) => c.name === 'go'))!; const plainButton = plainForm.controls[0]!;
    const plainFactory = vi.fn(() => fakeExecutor()); const plainRequest = vi.fn(async (): Promise<SiteResponse> => postResponse());
    const plainController = new FormController(modelWith(plain.model, plain.forms, plain.prepared.execution), { executorFactory: plainFactory, siteRequest: plainRequest });
    expect(await plainController.clickButton(plainForm.id, plainButton.id)).toEqual({ kind: 'stay' });
    const prt = plainController.getForm(plainForm.id)!.runtime!; expect(prt.status).toBe('idle'); expect(prt.message).toMatch(/too large or complex.*ordinary browser forms/i); expect(plainFactory).not.toHaveBeenCalled(); expect(plainRequest).not.toHaveBeenCalled();
  });

  it('change and input commits on a target control fail closed after preserving the activated/edited value', async () => {
    const { prepared, model, forms } = await extracted(page); const form = forms.find((f) => f.controls.some((c) => c.name === 'c'))!;
    const checkbox = form.controls.find((c) => c.name === 'c')!; const text = form.controls.find((c) => c.name === 'text')!;
    const factory = vi.fn(() => fakeExecutor()); const controller = new FormController(modelWith(model, forms, prepared.execution), { executorFactory: factory });
    const rt = controller.getForm(form.id)!.runtime!;
    await controller.changeControl(form.id, checkbox.id, 'checkbox');
    expect(rt.controls[checkbox.id]!.checked).toBe(true); expect(rt.status).toBe('error'); expect(rt.message).toMatch(/too large or complex.*site behaviour.*change is kept/i);
    controller.setText(form.id, text.id, 'edited'); expect(rt.message).toMatch(/too large or complex.*ordinary browser forms/i);
    await controller.commitText(form.id, text.id);
    expect(rt.controls[text.id]!.value).toBe('edited'); expect(rt.status).toBe('error'); expect(rt.message).toMatch(/too large or complex/i);
    expect(factory).not.toHaveBeenCalled();
  });

  it('change commits without a target handler on a truncated page keep native state semantics', async () => {
    const { prepared, model, forms } = await extracted(page.replace(' onchange="window.SECRET_CHANGE = true"', '').replace(' oninput="window.SECRET_INPUT = true"', '')); const form = forms.find((f) => f.controls.some((c) => c.name === 'c'))!;
    const checkbox = form.controls.find((c) => c.name === 'c')!; const text = form.controls.find((c) => c.name === 'text')!;
    const factory = vi.fn(() => fakeExecutor()); const controller = new FormController(modelWith(model, forms, prepared.execution), { executorFactory: factory }); const rt = controller.getForm(form.id)!.runtime!;
    await controller.changeControl(form.id, checkbox.id, 'checkbox');
    expect(rt.controls[checkbox.id]!.checked).toBe(true); expect(rt.status).toBe('idle'); expect(rt.message).toMatch(/too large or complex.*ordinary browser forms/i);
    controller.setText(form.id, text.id, 'edited'); await controller.commitText(form.id, text.id);
    expect(rt.controls[text.id]!.value).toBe('edited'); expect(rt.status).toBe('idle'); expect(rt.message).toMatch(/too large or complex.*ordinary browser forms/i); expect(factory).not.toHaveBeenCalled();
  });
});

describe('script-registered-only behaviour on truncated pages', () => {
  it('cannot be detected from attributes: discloses native fallback and submits once without claiming site behaviour ran', async () => {
    const html = `<div ${hugeAttr}></div><form action="/ajax" method="post"><input name="code" value="AB12"><button>Add</button></form><script>document.querySelector('form').addEventListener('submit', function (event) { event.preventDefault(); window.SECRET = 'script ran'; });</script>`;
    const { prepared, model, forms } = await extracted(html); const form = forms[0]!;
    expect(prepared.execution.truncated).toBe(true); expect(prepared.execution.handlers).toEqual([]); expect(prepared.execution.scripts.length).toBeGreaterThan(0); expect(form.inlineHandlers).toBeUndefined();
    const siteRequest = vi.fn(async (): Promise<SiteResponse> => postResponse()); const factory = vi.fn(() => fakeExecutor()); const confirmAction = vi.fn(() => true);
    const controller = new FormController(modelWith(model, forms, prepared.execution), { siteRequest, executorFactory: factory, confirmAction }); const rt = controller.getForm(form.id)!.runtime!;
    expect(rt.status).toBe('idle'); expect(rt.message).toMatch(/too large or complex.*ordinary browser forms/i);
    const outcome = await controller.submit(form.id);
    expect(outcome).toMatchObject({ kind: 'refresh', status: 'success' }); expect(siteRequest).toHaveBeenCalledTimes(1); expect(factory).not.toHaveBeenCalled(); expect(confirmAction).toHaveBeenCalledTimes(1);
    expect(rt.status).toBe('success'); expect(rt.message).toBe('The site accepted the form.'); expect(rt.message).not.toMatch(/validat|approv|site behaviour ran/i);
  });
});

describe('detection survives handler-specific caps and keeps extraction identity', () => {
  it('keeps a submit handler longer than the executor handler cap in detection only', async () => {
    const source = `return validateSecret_${'x'.repeat(17_000)}`;
    const { prepared, model, forms } = await extracted(`<form action="/validate" method="post" onsubmit="${source}"><input name="code" value="AB12"><button>Check</button></form>`);
    const form = forms[0]!;
    expect(prepared.execution.truncated).toBe(true); expect(prepared.execution.handlers).toEqual([]); expect(JSON.stringify(prepared.execution)).not.toContain('validateSecret');
    expect(form.inlineHandlers).toEqual([{ event: 'submit', element: 'form', scope: 'form' }]); expect(JSON.stringify(form)).not.toContain('validateSecret');
    const siteRequest = vi.fn(async (): Promise<SiteResponse> => postResponse()); const factory = vi.fn(() => fakeExecutor());
    const controller = new FormController(modelWith(model, forms, prepared.execution), { siteRequest, executorFactory: factory });
    expect(await controller.submit(form.id)).toEqual({ kind: 'stay' }); expect(siteRequest).not.toHaveBeenCalled(); expect(factory).not.toHaveBeenCalled();
  });

  it('still identifies every form/control after the element cap, and serialises detection deterministically', async () => {
    const { formKey, controlKey } = await import('../../src/site/keys.ts');
    const { dom, forms } = await extracted(`${'<i></i>'.repeat(4002)}<form action="/one"><input name="one"><button>One</button></form><form action="/two" onsubmit="secretTwo()"><input name="two"><button>Two</button></form>`);
    const elements = Array.from(dom.window.document.querySelectorAll('form'));
    expect(forms.map((f) => f.id)).toEqual(elements.map((el) => formKey(el))); expect(forms.map((f) => f.key)).toEqual(forms.map((f) => f.id));
    expect(forms.flatMap((f) => f.controls.map((c) => c.id))).toEqual(Array.from(dom.window.document.querySelectorAll('input, button')).map((el) => controlKey(el)));
    const again = await extracted(`${'<i></i>'.repeat(4002)}<form action="/two" onsubmit="secretTwo()"><input name="two"><button>Two</button></form>`);
    expect(again.forms[0]!.inlineHandlers).toEqual(forms[1]!.inlineHandlers); expect(JSON.stringify(again.forms[0]!.inlineHandlers)).toBe(JSON.stringify(forms[1]!.inlineHandlers));
    dom.window.close(); again.dom.window.close();
  });
});

describe('room status projection', () => {
  it('shows the generic fallback warning while idle and the targeted fail as an error, without changing the validation model', async () => {
    const { effectiveStatus } = await import('../../src/layout/formLayout.ts');
    const html = `<div ${hugeAttr}></div><form action="/validate" method="post" onsubmit="return false"><input name="code" required value="AB12"><button>Check</button></form>`;
    const { prepared, model, forms } = await extracted(html); const form = forms[0]!;
    const controller = new FormController(modelWith(model, forms, prepared.execution), {});
    expect(effectiveStatus(form)).toMatchObject({ tone: 'idle' }); expect(effectiveStatus(form).text).toMatch(/too large or complex.*ordinary browser forms/i);
    await controller.submit(form.id);
    expect(effectiveStatus(form)).toMatchObject({ tone: 'error' }); expect(effectiveStatus(form).text).toMatch(/too large or complex.*submitted/i);
    expect(form.controls[0]).toMatchObject({ name: 'code', required: true }); expect(form.runtime!.errors).toEqual({});
  });
});
