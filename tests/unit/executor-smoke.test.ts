import { describe, expect, it } from 'vitest';
import { createFormExecutor } from '../../src/site/executor/index.ts';
import type { SiteExecution, ExecutionElement } from '../../src/site/model.ts';

function el(key: string, tag: string, attributes: Record<string, string> = {}, parent?: string, text = ''): ExecutionElement {
  return { key, tag, attributes, text, ...(parent ? { parent } : {}) };
}
function exec(partial: Partial<SiteExecution> = {}): SiteExecution {
  return { elements: [], scripts: [], handlers: [], ...partial };
}

describe('executor smoke', () => {
  it('runs inline submit handler and collects validity', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('c1', 'input', { name: 'email', required: '' }, 'f1')],
      scripts: [{ id: 's1', code: 'function validate(f) { var c = f.elements.email; c.setCustomValidity(c.value.indexOf("@") < 0 ? "bad email" : ""); return c.checkValidity(); }' }],
      handlers: [{ key: 'f1', event: 'submit', code: 'return validate(this)' }],
    }) });
    const ready = await ex.ready;
    console.log('ready', ready);
    expect(ready.fatal).toBeUndefined();
    const invalid = await ex.dispatch('f1', 'submit', { controls: { c1: { value: 'nope' } } });
    console.log('invalid', JSON.stringify(invalid));
    expect(invalid.prevented).toBe(true);
    expect(invalid.detail).toBe(false);
    expect(invalid.controlMutations.c1?.customValidity).toBe('bad email');
    const valid = await ex.dispatch('f1', 'submit', { controls: { c1: { value: 'a@b.co' } } });
    console.log('valid', JSON.stringify(valid));
    expect(valid.prevented).toBe(false);
    expect(valid.detail).toBe(true);
    ex.dispose();
  });

  it('addEventListener submit preventDefault and async fetch mutation', async () => {
    const requests: Array<{ url: string; method: string; body?: string }> = [];
    const ex = await createFormExecutor({
      execution: exec({
        elements: [el('f1', 'form'), el('c1', 'input', { name: 'q' }, 'f1'), el('m1', 'div', { id: 'msg' }, 'f1')],
        scripts: [{ id: 's1', code: 'document.getElementById("f1")' }],
      })
    });
    
    await ex.ready;
    ex.dispose();
    const ex2 = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form', { id: 'f1' }), el('c1', 'input', { name: 'q' }, 'f1'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'var form = document.getElementById("f1"); form.addEventListener("submit", async function (e) { e.preventDefault(); var resp = await fetch("https://api.example/check", { method: "POST", body: form.elements.q.value }); var data = await resp.json(); document.getElementById("msg").textContent = data.message; });' }]
    }) });
    const ready = await ex2.ready;
    console.log('ready2', ready);
    expect(ready.fatal).toBeUndefined();
    const res = await ex2.dispatch('f1', 'submit', {
      controls: { c1: { value: 'hello' } },
      allowNetwork: true,
      network: async (req) => { requests.push({ url: req.url, method: req.method, body: req.body }); return { status: 200, ok: true, url: 'https://api.example/check', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: 'accepted' }) }; }
    });
    console.log('fetch result', JSON.stringify(res));
    expect(res.prevented).toBe(true);
    expect(res.requests).toHaveLength(1);
    expect(res.requests[0].body).toBe('hello');
    expect(res.elementMutations.m1?.textContent).toBe('accepted');
    ex2.dispose();
  });

  it('XHR basic', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form', { id: 'f1' }), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.getElementById("f1").addEventListener("submit", function (e) { e.preventDefault(); var x = new XMLHttpRequest(); x.open("GET", "https://api.example/data"); x.onload = function () { document.getElementById("msg").textContent = x.status + ":" + x.responseText; }; x.send(); });' }]
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: async () => ({ status: 201, ok: true, url: 'https://api.example/data', headers: { 'x-test': 'yes' }, body: 'payload' }) });
    console.log('xhr', JSON.stringify(res));
    expect(res.elementMutations.m1?.textContent).toBe('201:payload');
    ex.dispose();
  });
});
