import { describe, expect, it, vi } from 'vitest';
import { createFormExecutor } from '../../src/site/executor/index.ts';
import type { NetworkRequest, NetworkResponse } from '../../src/site/executor/types.ts';
import type { ExecutionElement, SiteExecution } from '../../src/site/model.ts';

const el = (key: string, tag: string, attributes: Record<string, string> = {}, parent?: string, text = ''): ExecutionElement => ({ key, tag, attributes, text, ...(parent ? { parent } : {}) });
const exec = (partial: Partial<SiteExecution>): SiteExecution => ({ elements: [], scripts: [], handlers: [], ...partial });

const response = (partial: Partial<NetworkResponse> = {}): NetworkResponse => ({ status: 200, ok: true, url: 'https://api.example/final', headers: { 'content-type': 'application/json', 'X-Reply': 'yes' }, body: '{}', ...partial });

describe('network capability boundary', () => {
  it('no network during validation when allowNetwork is false; fetch rejects and script can catch', async () => {
    const cb = vi.fn(async (_req: NetworkRequest) => response());
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", async function (e) { e.preventDefault(); try { await fetch("https://api.example/check"); document.getElementById("msg").textContent = "fetched"; } catch (err) { document.getElementById("msg").textContent = "blocked:" + err.message; } });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: false, network: cb });
    expect(cb).not.toHaveBeenCalled();
    expect(res.requests).toEqual([]);
    expect(res.elementMutations.m1?.textContent).toMatch(/^blocked:/);
    expect(res.errors.join(' ')).toMatch(/blocked|unavailable|network/i);
    ex.dispose();
  });

  it('allowNetwork true but no callback is still blocked', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", async function (e) { e.preventDefault(); try { await fetch("https://api.example/"); } catch (err) { document.getElementById("msg").textContent = err.message; } });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true });
    expect(res.elementMutations.m1?.textContent).toMatch(/unavailable/);
    expect(res.errors.join(' ')).toMatch(/blocked|unavailable|network/i);
    expect(res.requests).toEqual([]);
    ex.dispose();
  });

  it('non-http(s) fetch is rejected before the host callback and reported', async () => {
    const cb = vi.fn(async (_req: NetworkRequest) => response());
    for (const url of ['javascript:alert(1)', 'file:///etc/passwd', 'data:text/html,<b>x</b>', 'ftp://example.com/x', '//example.com/path', '/relative/path']) {
      const ex = await createFormExecutor({ execution: exec({
        elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
        handlers: [{ key: 'f1', event: 'submit', code: `fetch(${JSON.stringify(url)}).then(function () { document.getElementById('msg').textContent = 'ok'; }, function (err) { document.getElementById('msg').textContent = 'rejected'; }); return false;` }],
      }) });
      expect((await ex.ready).fatal).toBeUndefined();
      const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
      expect(cb, `callback must not run for ${url}`).not.toHaveBeenCalled();
      expect(res.requests, url).toEqual([]);
      expect(res.elementMutations.m1?.textContent, url).toBe('rejected');
      expect(res.errors.join(' '), url).toMatch(/http|URL|reject|failed|network/i);
      ex.dispose();
      cb.mockClear();
    }
  });

  it('fetch normalizes URL, preserves method/headers/body, resolves response facade and records request', async () => {
    const cb = vi.fn(async (req: NetworkRequest) => response({ url: req.url, body: JSON.stringify({ echo: req.body, h: req.headers['Content-Type'] }) }));
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", async function (e) { e.preventDefault(); var r = await fetch("https://example.com/path?q=1", { method: "post", headers: { "Content-Type": "application/json", "X-Thing": "v" }, body: JSON.stringify({ a: 1 }) }); var text = await r.text(); document.getElementById("msg").textContent = [r.ok, r.status, r.url, r.headers.get("content-type"), r.headers.get("X-Reply"), text].join("|"); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    expect(cb).toHaveBeenCalledTimes(1);
    const sent = cb.mock.calls[0][0] as NetworkRequest;
    expect(sent.method).toBe('POST');
    expect(sent.headers['Content-Type']).toBe('application/json');
    expect(sent.headers['X-Thing']).toBe('v');
    expect(sent.body).toBe('{"a":1}');
    expect(res.requests).toEqual([sent]);
    expect(res.elementMutations.m1?.textContent).toBe('true|200|https://example.com/path?q=1|application/json|yes|{"echo":"{\\"a\\":1}","h":"application/json"}');
    ex.dispose();
  });

  it('request body cap rejects before host callback; response body cap rejects fetch', async () => {
    const cb = vi.fn(async (_req: NetworkRequest) => response({ body: 'x'.repeat(500) }));
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", async function (e) { e.preventDefault(); try { await fetch("https://api.example/big", { method: "POST", body: "x".repeat(200) }); document.getElementById("msg").textContent = "req-ok"; } catch (err) { document.getElementById("msg").textContent = "req:" + err.message; } try { var r = await fetch("https://api.example/resp"); var t = await r.text(); document.getElementById("msg").textContent += ";resp:" + t.length; } catch (err2) { document.getElementById("msg").textContent += ";resp:" + err2.message; } });' }],
    }), limits: { maxRequestBodyChars: 100, maxResponseChars: 100 } });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0][0].url).toBe('https://api.example/resp');
    expect(res.requests).toHaveLength(1);
    expect(res.elementMutations.m1?.textContent).toMatch(/req:Request body too large;resp:Network response body exceeds 100 characters/);
    expect(res.errors.join(' ')).toMatch(/body/);
    ex.dispose();
  });

  it('request cap rejects later fetches before host callback and notes it', async () => {
    const cb = vi.fn(async (req: NetworkRequest) => response({ url: req.url, body: 'ok' }));
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", async function (e) { e.preventDefault(); var results = []; for (var i = 0; i < 5; i++) { try { var r = await fetch("https://api.example/" + i); results.push("ok" + i); } catch (err) { results.push("fail" + i); } } document.getElementById("msg").textContent = results.join(","); });' }],
    }), limits: { maxRequests: 2 } });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    expect(cb).toHaveBeenCalledTimes(2);
    expect(res.requests.map((r) => r.url)).toEqual(['https://api.example/0', 'https://api.example/1']);
    expect(res.elementMutations.m1?.textContent).toBe('ok0,ok1,fail2,fail3,fail4');
    expect(res.errors.join(' ')).toMatch(/limit/);
    ex.dispose();
  });

  it('callback that rejects makes fetch reject and is reported; script catch does not hide it', async () => {
    const cb = vi.fn(async (_req: NetworkRequest) => { throw new Error('upstream down'); });
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", async function (e) { e.preventDefault(); try { await fetch("https://api.example/fail"); } catch (err) { document.getElementById("msg").textContent = err.message; } });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    expect(res.elementMutations.m1?.textContent).toMatch(/upstream down|Network request failed/);
    expect(res.errors.join(' ')).toMatch(/upstream down|Network request failed/);
    ex.dispose();
  });

  it('an unhandled async fetch rejection is reported, not thrown out of dispatch', async () => {
    const cb = vi.fn(async (_req: NetworkRequest) => { throw new Error('boom'); });
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form')],
      handlers: [{ key: 'f1', event: 'submit', code: 'fetch("https://api.example/fail"); return false;' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    expect(res.prevented).toBe(true);
    expect(res.errors.join(' ')).toMatch(/boom|Network request failed/);
    ex.dispose();
  });

  it('a network callback that never settles is bounded by the dispatch budget', async () => {
    const cb = vi.fn((_req: NetworkRequest) => new Promise<NetworkResponse>(() => {  }));
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", async function (e) { e.preventDefault(); await fetch("https://api.example/hang"); document.getElementById("msg").textContent = "late"; });' }],
    }), limits: { eventMs: 150, interruptMs: 150 } });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    expect(res.timedOut).toBe(true);
    expect(res.requests).toHaveLength(1);
    expect(res.elementMutations.m1).toBeUndefined();
    const next = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    expect(next.errors.join(' ')).toMatch(/tim|interrupt|unavailable/i);
    ex.dispose();
  }, 5000);

  it('XMLHttpRequest open/send/onload/onreadystatechange/status/responseText and headers', async () => {
    const cb = vi.fn(async (req: NetworkRequest) => response({ url: req.url, headers: { 'Content-Type': 'text/plain', 'X-Num': '42' }, body: 'payload', status: 201, ok: true }));
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); var x = new XMLHttpRequest(); var states = []; x.onreadystatechange = function () { states.push(x.readyState); }; x.open("POST", "https://api.example/xhr"); x.setRequestHeader("Content-Type", "text/plain"); x.onload = function () { document.getElementById("msg").textContent = [x.status, x.responseText, x.getResponseHeader("Content-Type"), x.getResponseHeader("X-Num"), states.join("-"), x.responseURL].join("|"); }; x.send("body"); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0][0].method).toBe('POST');
    expect(cb.mock.calls[0][0].headers['content-type']).toBe('text/plain');
    expect(cb.mock.calls[0][0].body).toBe('body');
    expect(res.elementMutations.m1?.textContent).toBe('201|payload|text/plain|42|1-2-3-4|https://api.example/xhr');
    ex.dispose();
  });

  it('XMLHttpRequest failure triggers onerror, not onload, and is reported', async () => {
    const cb = vi.fn(async (_req: NetworkRequest) => { throw new Error('xhr down'); });
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); var x = new XMLHttpRequest(); x.open("GET", "https://api.example/xhr"); x.onload = function () { document.getElementById("msg").textContent = "load"; }; x.onerror = function () { document.getElementById("msg").textContent = "error:" + x.status; }; x.send(); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    expect(res.elementMutations.m1?.textContent).toBe('error:0');
    expect(res.errors.join(' ')).toMatch(/xhr down|Network request failed/);
    ex.dispose();
  });

  it('XHR is blocked when network is not allowed and fails through onerror', async () => {
    const cb = vi.fn(async (_req: NetworkRequest) => response());
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); var x = new XMLHttpRequest(); x.open("GET", "https://api.example/xhr"); x.onerror = function () { document.getElementById("msg").textContent = "error"; }; x.send(); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { network: cb }); 
    expect(cb).not.toHaveBeenCalled();
    expect(res.elementMutations.m1?.textContent).toBe('error');
    expect(res.errors.join(' ')).toMatch(/blocked|unavailable|network/i);
    expect(res.requests).toEqual([]);
    ex.dispose();
  });

  it('fetch during registration is blocked and noted, never reaches a later dispatch callback', async () => {
    const cb = vi.fn(async (_req: NetworkRequest) => response());
    const ex = await createFormExecutor({ execution: exec({
      scripts: [{ id: 's1', code: 'fetch("https://api.example/during-script").catch(function () {});' }],
    }) });
    const ready = await ex.ready;
    expect(ready.fatal).toBeUndefined();
    expect(ready.errors.join(' ')).toMatch(/blocked|unavailable|network/i);
    const res = await ex.dispatch('missing', 'click', { allowNetwork: true, network: cb });
    expect(cb).not.toHaveBeenCalled();
    expect(res.errors.join(' ')).toMatch(/Element not found/);
    ex.dispose();
  });

  it('allowScript can deny an external script before fetchScript is called', async () => {
    const fetchScript = vi.fn(async (_src: string) => 'window.ran = true');
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 'ext', src: 'https://cdn.example/blocked.js' }],
      handlers: [{ key: 'f1', event: 'submit', code: 'document.getElementById("msg").textContent = String(!!window.ran)' }],
    }), fetchScript, allowScript: ({ src }) => !src?.includes('blocked') });
    expect((await ex.ready).fatal).toBeUndefined();
    expect(fetchScript).toHaveBeenCalledTimes(1);
    const res = await ex.dispatch('f1', 'submit');
    expect(res.elementMutations.m1?.textContent).toBe('false');
    ex.dispose();
  });

  it('eligible external scripts are fetched, capped and executed in order', async () => {
    const fetchScript = vi.fn(async (src: string) => src.endsWith('one.js') ? 'window.order = ["one"];' : 'window.order.push("two");');
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 'one', src: 'https://cdn.example/one.js' }, { id: 'two', src: 'https://cdn.example/two.js' }],
      handlers: [{ key: 'f1', event: 'submit', code: 'document.getElementById("msg").textContent = window.order.join(",")' }],
    }), fetchScript });
    expect((await ex.ready).fatal).toBeUndefined();
    expect(fetchScript.mock.calls.map((c) => c[0])).toEqual(['https://cdn.example/one.js', 'https://cdn.example/two.js']);
    const res = await ex.dispatch('f1', 'submit');
    expect(res.elementMutations.m1?.textContent).toBe('one,two');
    ex.dispose();
  });

  it('fetch can consume JSON and text bodies', async () => {
    const cb = vi.fn(async (req: NetworkRequest) => response({ url: req.url, body: JSON.stringify({ ok: true, n: 7 }) }));
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", async function (e) { e.preventDefault(); var r = await fetch("https://api.example/json"); var j = await r.json(); var r2 = await fetch("https://api.example/text"); var t = await r2.text(); document.getElementById("msg").textContent = j.ok + ":" + j.n + ":" + t.length; });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    expect(res.elementMutations.m1?.textContent).toBe('true:7:17');
    ex.dispose();
  });

  it('FormData fetch body is encoded as a string and event handler can inspect it indirectly', async () => {
    const cb = vi.fn(async (req: NetworkRequest) => response({ url: req.url, body: req.body ?? '' }));
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('c1', 'input', { name: 'q', value: 'hi' }, 'f1'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", async function (e) { e.preventDefault(); var fd = new FormData(this); var r = await fetch("https://api.example/upload", { method: "POST", body: fd }); var t = await r.text(); document.getElementById("msg").textContent = t; });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    expect(cb).toHaveBeenCalledTimes(1);
    expect(res.elementMutations.m1?.textContent).toBe('q=hi');
    ex.dispose();
  });

  it('allowScript receives actual UTF-8 byte length for inline and external scripts', async () => {
    const seen: Array<{ src?: string; inline: boolean; bytes: number }> = [];
    const inlineCode = 'window.i = "✓";';
    const externalCode = 'window.e = "✓";';
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form')],
      scripts: [{ id: 'inline', code: inlineCode }, { id: 'external', src: 'https://cdn.example/x.js' }],
    }), fetchScript: async () => externalCode, allowScript: (s) => { seen.push(s); return true; } });
    expect((await ex.ready).fatal).toBeUndefined();
    expect(seen).toEqual([
      { inline: true, bytes: new TextEncoder().encode(inlineCode).length },
      { src: 'https://cdn.example/x.js', inline: false, bytes: new TextEncoder().encode(externalCode).length },
    ]);
    ex.dispose();
  });
});

describe('formExecutor.worker network boundary', () => {
  it('refuses initial cross-origin Ajax before any app fetch or API request', async () => {
    const messages: Array<{ kind: string; result?: { elementMutations?: Record<string, { textContent?: string }>; requests?: unknown[] } }> = [];
    let listener: ((event: MessageEvent) => void) | undefined;
    vi.stubGlobal('self', {
      addEventListener: (_type: string, fn: (event: MessageEvent) => void) => { listener = fn; },
      postMessage: (message: typeof messages[number]) => messages.push(message),
    });
    const fetchStub = vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchStub);
    try {
      await import('../../src/app/formExecutor.worker.ts');
      expect(listener).toBeTypeOf('function');
      listener!({ data: {
        kind: 'init',
        pageUrl: 'http://page.test/form?token=page-query-secret',
        jarToken: 'jar-token',
        execution: exec({
          elements: [el('f1', 'form', { id: 'f1' }), el('m1', 'div', { id: 'msg' }, 'f1')],
          scripts: [{ id: 's1', code: 'document.getElementById("f1").addEventListener("submit", async function (e) { e.preventDefault(); try { await fetch("https://other.test/api", { headers: { "X-CSRF-Token": "csrf-secret" } }); document.getElementById("msg").textContent = "unexpected success"; } catch (err) { document.getElementById("msg").textContent = "blocked:" + err.message; } });' }],
        }),
      } } as MessageEvent);
      for (let i = 0; i < 100 && !messages.some((m) => m.kind === 'ready'); i++) await new Promise((r) => setTimeout(r, 10));
      expect(messages.some((m) => m.kind === 'ready')).toBe(true);
      listener!({ data: { kind: 'dispatch', id: 1, key: 'f1', eventType: 'submit', options: { allowNetwork: true } } } as MessageEvent);
      for (let i = 0; i < 100 && !messages.some((m) => m.kind === 'result'); i++) await new Promise((r) => setTimeout(r, 10));
      const result = messages.find((m) => m.kind === 'result')?.result;
      expect(fetchStub).not.toHaveBeenCalled();
      expect(result?.elementMutations?.m1?.textContent).toMatch(/^blocked:.*Cross-origin Ajax is not supported/i);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
