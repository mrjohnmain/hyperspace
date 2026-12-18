import { describe, expect, it, vi } from 'vitest';
import { createFormExecutor } from '../../src/site/executor/index.ts';
import type { ExecutionElement, SiteExecution } from '../../src/site/model.ts';
import type { NetworkRequest, NetworkResponse } from '../../src/site/executor/types.ts';

const el = (key: string, tag: string, attributes: Record<string, string> = {}, parent?: string, text = ''): ExecutionElement => ({ key, tag, attributes, text, ...(parent ? { parent } : {}) });
const exec = (partial: Partial<SiteExecution>): SiteExecution => ({ elements: [], scripts: [], handlers: [], ...partial });

describe('resource limits and reliability', () => {
  it('infinite registration script is interrupted and makes the context unavailable', async () => {
    const ex = await createFormExecutor({ execution: exec({ scripts: [{ id: 'loop', code: 'while (true) { }' }] }), limits: { registrationMs: 150, interruptMs: 150 } });
    const ready = await ex.ready;
    expect(ready.fatal).toMatch(/tim|interrupt/i);
    expect(ready.errors.join(' ')).toMatch(/tim|interrupt/i);
    const res = await ex.dispatch('nope', 'click');
    expect(res.errors.join(' ')).toMatch(/tim|interrupt|unavailable/i);
    
    expect(res.prevented).toBe(false);
    ex.dispose();
    
    ex.dispose();
    const after = await ex.dispatch('nope', 'click');
    expect(after.errors.join(' ')).toMatch(/disposed|unavailable|tim/i);
  }, 5000);

  it('infinite dispatch handler times out, returns structured result, and kills context', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form')],
      handlers: [{ key: 'f1', event: 'submit', code: 'while (true) { }' }],
    }), limits: { eventMs: 150, interruptMs: 150 } });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit');
    expect(res.timedOut).toBe(true);
    expect(res.errors.join(' ')).toMatch(/tim|interrupt/i);
    expect(res.prevented).toBe(false);
    const next = await ex.dispatch('f1', 'submit');
    expect(next.errors.join(' ')).toMatch(/tim|interrupt|unavailable/i);
    expect(next.prevented).toBe(false);
    ex.dispose();
  }, 5000);

  it('memory bomb during registration is contained and reported', async () => {
    const ex = await createFormExecutor({ execution: exec({ scripts: [{ id: 'bomb', code: 'var a = []; while (true) { a.push(new Array(20000).fill("x")); }' }] }), limits: { memoryBytes: 6 * 1024 * 1024, registrationMs: 2000, interruptMs: 2000 } });
    const ready = await ex.ready;
    expect(ready.fatal).toBeTruthy();
    expect(ready.errors.join(' ')).toMatch(/memory|allocation|resource|interrupt|tim/i);
    ex.dispose();
  }, 5000);

  it('memory bomb during dispatch is contained and context is not reused unsafely', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form')], handlers: [{ key: 'f1', event: 'submit', code: 'var a = []; while (true) { a.push(new Array(20000).fill("x")); }' }],
    }), limits: { memoryBytes: 6 * 1024 * 1024, eventMs: 2000, interruptMs: 2000 } });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit');
    expect(res.errors.join(' ')).toMatch(/memory|allocation|resource|interrupt|tim/i);
    
    const next = await ex.dispatch('f1', 'submit');
    expect(next.errors.length).toBeGreaterThan(0);
    ex.dispose();
  }, 5000);

  it('deep recursion is contained, not a host stack overflow', async () => {
    const ex = await createFormExecutor({ execution: exec({ scripts: [{ id: 'rec', code: 'function f() { return f() + 1; } f();' }] }), limits: { stackBytes: 128 * 1024, registrationMs: 2000, interruptMs: 2000 } });
    const ready = await ex.ready;
    expect(ready.fatal).toBeTruthy();
    expect(ready.errors.join(' ')).toMatch(/stack|overflow|resource|recursion/i);
    ex.dispose();
  }, 5000);

  it('cumulative event limit is enforced across dispatches', async () => {
    const ex = await createFormExecutor({ execution: exec({ elements: [el('f1', 'form')] }), limits: { maxEvents: 2 } });
    expect((await ex.ready).fatal).toBeUndefined();
    expect((await ex.dispatch('f1', 'submit')).errors).toEqual([]);
    expect((await ex.dispatch('f1', 'submit')).errors).toEqual([]);
    const third = await ex.dispatch('f1', 'submit');
    expect(third.errors.join(' ')).toMatch(/event limit of 2 exceeded/i);
    ex.dispose();
  });

  it('output cap is enforced on collected dispatch output', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      handlers: [{ key: 'f1', event: 'submit', code: 'document.getElementById("msg").textContent = "x".repeat(5000)' }],
    }), limits: { maxOutputChars: 220 } });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit');
    expect(JSON.stringify(res).length).toBeLessThanOrEqual(220);
    expect(res.elementMutations.m1?.textContent).toMatch(/^x+$/);
    expect(res.elementMutations.m1?.textContent?.length).toBeLessThan(5000);
    ex.dispose();
  });

  it('script byte budget skips later scripts but not earlier successful ones', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [
        { id: 'first', code: 'window.firstRan = true' },
        { id: 'second', code: 'window.secondRan = true' },
      ],
      handlers: [{ key: 'f1', event: 'submit', code: 'document.getElementById("msg").textContent = String(!!window.firstRan) + "," + String(!!window.secondRan)' }],
    }), limits: { maxScriptBytes: 24 } });
    const ready = await ex.ready;
    expect(ready.fatal).toBeUndefined();
    expect(ready.errors.join(' ')).toMatch(/byte budget/);
    const res = await ex.dispatch('f1', 'submit');
    expect(res.elementMutations.m1?.textContent).toBe('true,false');
    ex.dispose();
  });

  it('external classic scripts are fetched in order through fetchScript', async () => {
    const fetched: string[] = [];
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [
        { id: 'ext1', src: 'https://cdn.example/one.js' },
        { id: 'inline', code: 'window.order.push("inline")' },
        { id: 'ext2', src: 'https://cdn.example/two.js' },
        { id: 'tail', code: 'document.getElementById("msg").textContent = window.order.join(",")' },
      ],
    }), fetchScript: async (src) => { fetched.push(src); return src.endsWith('one.js') ? 'window.order = ["one"]' : 'window.order.push("two")'; } });
    const ready = await ex.ready;
    expect(ready.fatal).toBeUndefined();
    expect(fetched).toEqual(['https://cdn.example/one.js', 'https://cdn.example/two.js']);
    expect((await ex.dispatch('f1', 'submit')).errors).toEqual([]);
    ex.dispose();
  });

  it('dispatches are serialised and context state persists in order', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'window.calls = 0; document.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); window.calls++; document.getElementById("msg").textContent = String(window.calls); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const [a, b, c] = await Promise.all([ex.dispatch('f1', 'submit'), ex.dispatch('f1', 'submit'), ex.dispatch('f1', 'submit')]);
    expect([a.elementMutations.m1?.textContent, b.elementMutations.m1?.textContent, c.elementMutations.m1?.textContent]).toEqual(['1', '2', '3']);
    ex.dispose();
  });

  it('dispose during a pending network dispatch returns a structured result and kills later dispatches', async () => {
    let release!: (value: NetworkResponse) => void;
    const cb = vi.fn((_req: NetworkRequest) => new Promise<NetworkResponse>((resolve) => { release = resolve; }));
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", async function (e) { e.preventDefault(); await fetch("https://api.example/hang"); });' }],
    }), limits: { eventMs: 5000, interruptMs: 5000 } });
    expect((await ex.ready).fatal).toBeUndefined();
    const pending = ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    await vi.waitFor(() => { expect(cb).toHaveBeenCalledTimes(1); });
    ex.dispose();
    const res = await pending;
    expect(res.requests).toHaveLength(1);
    expect(res.errors.join(' ')).toMatch(/disposed|unavailable/i);
    expect(res.prevented).toBe(false);
    const after = await ex.dispatch('f1', 'submit', { allowNetwork: true, network: cb });
    expect(after.errors.join(' ')).toMatch(/disposed|unavailable/i);
    release({ status: 200, ok: true, url: 'https://api.example/hang', headers: {}, body: 'late' });
  });

  it('dispose before ready settles leaves dispatches structured, not throwing', async () => {
    const ex = await createFormExecutor({ execution: exec({ scripts: [{ id: 's1', code: 'window.x = 1' }] }) });
    ex.dispose();
    const ready = await ex.ready;
    expect(ready.fatal).toBeTruthy();
    const res = await ex.dispatch('f1', 'click');
    expect(res.errors.join(' ')).toMatch(/disposed|unavailable/i);
    ex.dispose();
  });

  it('truncated execution snapshots fail closed: no scripts or inline handlers run', async () => {
    const ex = await createFormExecutor({ execution: exec({
      truncated: true,
      elements: [el('f1', 'form')],
      scripts: [{ id: 's1', code: 'window.ran = true' }],
      handlers: [{ key: 'f1', event: 'submit', code: 'return false' }],
    }) });
    const ready = await ex.ready;
    expect(ready.fatal).toBeUndefined();
    expect(ready.errors.join(' ')).toMatch(/truncated/i);
    const res = await ex.dispatch('f1', 'submit');
    expect(res.prevented).toBe(false);
    expect(res.detail).toBeUndefined();
    ex.dispose();
  });

  it('options.scripts are executed in order after execution.scripts', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'window.order = ["a"]' }],
      handlers: [{ key: 'f1', event: 'submit', code: 'document.getElementById("msg").textContent = window.order.join(","); return false' }],
    }), scripts: ['window.order.push("b")', 'window.order.push("c")'] });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit');
    expect(res.elementMutations.m1?.textContent).toBe('a,b,c');
    expect(res.prevented).toBe(true);
    ex.dispose();
  });
});
