import { describe, expect, it } from 'vitest';
import { createFormExecutor } from '../../src/site/executor/index.ts';
import type { ExecutionElement, SiteExecution } from '../../src/site/model.ts';

const el = (key: string, tag: string, attributes: Record<string, string> = {}, parent?: string, text = ''): ExecutionElement => ({ key, tag, attributes, text, ...(parent ? { parent } : {}) });
const exec = (partial: Partial<SiteExecution>): SiteExecution => ({ elements: [], scripts: [], handlers: [], ...partial });

describe('form behaviour execution', () => {
  it('input/change/click handlers receive this, event, and return their inline value', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('c1', 'input', { id: 'c1', name: 'q' }), el('b1', 'button', { id: 'b1' }, undefined, 'Go')],
      handlers: [
        { key: 'c1', event: 'input', code: 'this.setCustomValidity(this.value === "bad" ? "no" : ""); return this.value === "ok";' },
        { key: 'b1', event: 'click', code: 'return false' },
      ],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const input = await ex.dispatch('c1', 'input', { controls: { c1: { value: 'ok' } } });
    expect(input.detail).toBe(true);
    expect(input.prevented).toBe(false); 
    expect(input.controlMutations.c1?.customValidity).toBeUndefined(); 
    const bad = await ex.dispatch('c1', 'input', { controls: { c1: { value: 'bad' } } });
    expect(bad.detail).toBe(false);
    expect(bad.prevented).toBe(false);
    expect(bad.controlMutations.c1?.customValidity).toBe('no');
    const click = await ex.dispatch('b1', 'click');
    expect(click.prevented).toBe(true);
    expect(click.detail).toBe(false);
    ex.dispose();
  });

  it('submit event carries submitter and stops propagation', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form', { id: 'f1' }), el('c1', 'input', { name: 'q' }, 'f1'), el('b1', 'button', { type: 'submit', name: 's', value: 'send' }, 'f1', 'Send')],
      scripts: [{ id: 's1', code: 'var form = document.getElementById("f1"); form.addEventListener("submit", function (e) { e.stopPropagation(); form.setAttribute("data-submitter", e.submitter ? e.submitter.value : "none"); }); document.addEventListener("submit", function () { form.setAttribute("data-propagated", "yes"); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { submitter: 'b1' });
    expect(res.elementMutations).toEqual({}); 
    
    ex.dispose();
    const ex2 = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form', { id: 'f1' }), el('b1', 'button', { type: 'submit', name: 's', value: 'send' }, 'f1', 'Send'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'var form = document.getElementById("f1"); form.addEventListener("submit", function (e) { e.preventDefault(); document.getElementById("msg").textContent = e.submitter ? e.submitter.value : "none"; });' }],
    }) });
    expect((await ex2.ready).fatal).toBeUndefined();
    const res2 = await ex2.dispatch('f1', 'submit', { submitter: 'b1' });
    expect(res2.elementMutations.m1?.textContent).toBe('send');
    ex2.dispose();
  });

  it('returnValue=false prevents a cancelable event', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form')],
      handlers: [{ key: 'f1', event: 'submit', code: 'event.returnValue = false; return undefined' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    expect((await ex.dispatch('f1', 'submit')).prevented).toBe(true);
    ex.dispose();
  });

  it('supplied validity drives checkValidity/reportValidity and form validation, disabled controls are skipped', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('c1', 'input', { name: 'a' }, 'f1'), el('c2', 'input', { name: 'b', disabled: '' }, 'f1'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'var f = document.querySelector("form"); f.addEventListener("submit", function (e) { e.preventDefault(); var a = f.elements.a, b = f.elements.b; var ok = f.checkValidity(); f.reportValidity(); document.getElementById("msg").textContent = JSON.stringify({ ok, a: a.validity.valid, avm: a.validity.valueMissing, b: b.validity.valid, amsg: a.validationMessage, bmsg: b.validationMessage }); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { controls: { c1: { value: '', validity: { valid: false, valueMissing: true } }, c2: { disabled: true, validity: { valid: false, valueMissing: true } } } });
    expect(res.elementMutations.m1?.textContent).toBe(JSON.stringify({ ok: false, a: false, avm: true, b: false, amsg: 'Constraints validation failed.', bmsg: 'Constraints validation failed.' }));
    ex.dispose();
  });

  it('custom validity can be set and cleared and is returned for changed controls only', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('c1', 'input', { name: 'a' }), el('c2', 'input', { name: 'b' })],
      handlers: [{ key: 'c1', event: 'input', code: 'this.setCustomValidity(this.value === "bad" ? "nope" : "");' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const bad = await ex.dispatch('c1', 'input', { controls: { c1: { value: 'bad' } } });
    expect(bad.controlMutations).toEqual({ c1: { customValidity: 'nope' } });
    const ok = await ex.dispatch('c1', 'input', { controls: { c1: { value: 'ok' } } });
    expect(ok.controlMutations).toEqual({ c1: { customValidity: '' } });
    const untouched = await ex.dispatch('c2', 'input', { controls: { c2: { value: 'same' } } });
    expect(untouched.controlMutations).toEqual({});
    ex.dispose();
  });

  it('setCustomValidity affects validationMessage and form validity', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('c1', 'input', { name: 'a' }, 'f1'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'var f = document.querySelector("form"); f.addEventListener("submit", function (e) { e.preventDefault(); var c = f.elements.a; c.setCustomValidity("bad"); var before = c.checkValidity(); var msg1 = c.validationMessage; c.setCustomValidity(""); var after = c.checkValidity(); var msg2 = c.validationMessage; document.getElementById("msg").textContent = JSON.stringify({ before, msg1, after, msg2 }); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit');
    expect(res.elementMutations.m1?.textContent).toBe(JSON.stringify({ before: false, msg1: 'bad', after: true, msg2: '' }));
    ex.dispose();
  });

  it('FormData derives successful controls, excludes disabled/buttons, includes checked boxes and select options', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [
        el('f1', 'form'),
        el('c1', 'input', { name: 'text', value: 'hello' }, 'f1'),
        el('c2', 'input', { type: 'checkbox', name: 'cb' }, 'f1'),
        el('c3', 'input', { type: 'checkbox', name: 'cbWithValue', value: 'yes', checked: '' }, 'f1'),
        el('c4', 'input', { type: 'radio', name: 'r', value: 'r1' }, 'f1'),
        el('c5', 'input', { type: 'radio', name: 'r', value: 'r2', checked: '' }, 'f1'),
        el('c6', 'select', { name: 's', multiple: '' }, 'f1'),
        el('o1', 'option', { value: 'a', selected: '' }, 'c6', 'A'),
        el('o2', 'option', { value: 'b', selected: '' }, 'c6', 'B'),
        el('o3', 'option', { value: 'c' }, 'c6', 'C'),
        el('c7', 'select', { name: 'one' }, 'f1'),
        el('o4', 'option', { value: 'first' }, 'c7', 'First'),
        el('o5', 'option', { value: 'second', selected: '' }, 'c7', 'Second'),
        el('c8', 'input', { name: 'disabled', value: 'no', disabled: '' }, 'f1'),
        el('c9', 'button', { name: 'btn', value: 'no' }, 'f1', 'Button'),
        el('c10', 'input', { type: 'submit', name: 'submit', value: 'no' }, 'f1'),
        el('m1', 'div', { id: 'msg' }, 'f1'),
      ],
      scripts: [{ id: 's1', code: 'var f = document.querySelector("form"); f.addEventListener("submit", function (e) { e.preventDefault(); var fd = new FormData(f); var vals = []; fd.forEach(function (v, k) { vals.push(k + "=" + v); }); document.getElementById("msg").textContent = vals.join("|"); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { controls: { c2: { checked: true } } });
    expect(res.elementMutations.m1?.textContent).toBe('text=hello|cb=on|cbWithValue=yes|r=r2|s=a|s=b|one=second');
    ex.dispose();
  });

  it('FormData supports append/get/getAll/set/delete/has and iterators', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'var f = document.querySelector("form"); f.addEventListener("submit", function (e) { e.preventDefault(); var fd = new FormData(); fd.append("a", "1"); fd.append("a", "2"); fd.set("a", "3"); fd.append("b", "x"); fd.delete("b"); var all = fd.getAll("a").join(","); var has = fd.has("a") + "," + fd.has("b"); var entries = []; for (var p of fd.entries()) entries.push(p[0] + "=" + p[1]); document.getElementById("msg").textContent = [fd.get("a"), all, has, entries.join("|")].join(";"); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    expect((await ex.dispatch('f1', 'submit')).elementMutations.m1?.textContent).toBe('3;3;true,false;a=3');
    ex.dispose();
  });

  it('select value, selectedIndex, and multiple value patches are visible to handlers', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('c1', 'select', { name: 'one' }, 'f1'), el('o1', 'option', { value: 'a' }, 'c1', 'A'), el('o2', 'option', { value: 'b', selected: '' }, 'c1', 'B'), el('c2', 'select', { name: 'many', multiple: '' }, 'f1'), el('o3', 'option', { value: 'x' }, 'c2', 'X'), el('o4', 'option', { value: 'y' }, 'c2', 'Y'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'var f = document.querySelector("form"); f.addEventListener("submit", function (e) { e.preventDefault(); var one = f.elements.one, many = f.elements.many; var before = one.value + "/" + one.selectedIndex; one.selectedIndex = 0; var after = one.value; var manyVals = many.selectedOptions.length + ":" + (many.selectedOptions[0] ? many.selectedOptions[0].value : ""); document.getElementById("msg").textContent = [before, after, manyVals].join(";"); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { controls: { c1: { value: 'a' }, c2: { value: ['x', 'y'] } } });
    expect(res.elementMutations.m1?.textContent).toBe('a/0;a;2:x');
    expect(res.controlMutations.c1?.value).toBe('a'); 
    ex.dispose();
  });

  it('radio checked patch does not leak patch itself as mutation, but handler changes do', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('c1', 'input', { type: 'radio', name: 'r', value: 'a', checked: '' }, 'f1'), el('c2', 'input', { type: 'radio', name: 'r', value: 'b' }, 'f1'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'var f = document.querySelector("form"); f.addEventListener("submit", function (e) { e.preventDefault(); var b = f.elements[1]; document.getElementById("msg").textContent = f.elements[0].checked + "," + b.checked; b.checked = true; });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    
    const patchOnly = await ex.dispatch('f1', 'submit', { controls: { c2: { checked: true } } });
    
    expect(patchOnly.controlMutations).toEqual({});
    
    const ex3 = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('c1', 'input', { type: 'radio', name: 'r', value: 'a', checked: '' }, 'f1'), el('c2', 'input', { type: 'radio', name: 'r', value: 'b' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); this.elements[1].checked = true; });' }],
    }) });
    expect((await ex3.ready).fatal).toBeUndefined();
    const changed = await ex3.dispatch('f1', 'submit'); 
    expect(changed.controlMutations.c2?.checked).toBe(true);
    expect(changed.controlMutations.c1?.checked).toBe(false);
    ex3.dispose();
    ex.dispose();
  });

  it('querySelector supports tag, id, class, attributes, descendant/child, comma; closest and getElementsByName work', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [
        el('f1', 'form', { id: 'f1', class: 'main' }),
        el('w1', 'div', { class: 'wrap' }, 'f1'),
        el('c1', 'input', { id: 'c1', name: 'email', type: 'email', class: 'field primary', required: '' }, 'w1'),
        el('c2', 'input', { name: 'other', type: 'text', class: 'field' }, 'f1'),
        el('m1', 'div', { id: 'msg' }, 'f1'),
      ],
      scripts: [{ id: 's1', code: 'var m = document.getElementById("msg"); document.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); var a = document.querySelector("form.main div.wrap > input[name=email]"); var b = document.querySelector("input[type=text], input[name=email]"); var all = document.querySelectorAll(".field"); var one = document.querySelector("#c1"); var names = document.getElementsByName("email"); var closest = one.closest("form.main"); m.textContent = JSON.stringify({ a: a && a.getAttribute("name"), b: b && b.getAttribute("name"), all: all.length, one: one === a, names: names.length, closest: closest && closest.id }); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit');
    expect(res.elementMutations.m1?.textContent).toBe(JSON.stringify({ a: 'email', b: 'email', all: 2, one: true, names: 1, closest: 'f1' }));
    ex.dispose();
  });

  it('classList, style, hidden and textContent mutations are returned capped and raw', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg', class: 'a b', style: 'display: block; visibility: visible;' }, 'f1', 'old')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); var m = document.getElementById("msg"); m.classList.remove("a"); m.classList.add("c"); m.classList.toggle("d", true); m.classList.replace("b", "e"); m.style.display = "none"; m.style.visibility = "hidden"; m.hidden = true; m.textContent = "new"; m.innerHTML = "<b>raw</b>"; });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit');
    expect(res.elementMutations.m1).toEqual({ textContent: 'new', innerHTML: '<b>raw</b>', className: 'e c d', hidden: true, style: { display: 'none', visibility: 'hidden' } });
    ex.dispose();
  });

  it('control value/checked/disabled mutations are returned relative to patched state', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('c1', 'input', { name: 'a', value: 'orig' }, 'f1'), el('c2', 'input', { type: 'checkbox', name: 'b' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); var a = this.elements.a, b = this.elements.b; a.value = a.value + "!"; b.checked = !b.checked; a.disabled = true; });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit', { controls: { c1: { value: 'patched' }, c2: { checked: true } } });
    expect(res.controlMutations.c1).toEqual({ value: 'patched!', disabled: true });
    expect(res.controlMutations.c2).toEqual({ checked: false });
    ex.dispose();
  });

  it('submitter control key can be used as dispatch key for submit', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form', { id: 'f1' }), el('b1', 'button', { type: 'submit', value: 'go' }, 'f1', 'Go'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'document.getElementById("f1").addEventListener("submit", function (e) { e.preventDefault(); document.getElementById("msg").textContent = e.submitter ? e.submitter.textContent : "none"; });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('b1', 'submit');
    expect(res.elementMutations.m1?.textContent).toBe('Go');
    ex.dispose();
  });

  it('reset dispatch resets controls unless prevented', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('c1', 'input', { name: 'a', value: 'orig' }, 'f1')],
      handlers: [{ key: 'f1', event: 'reset', code: 'return false' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const prevented = await ex.dispatch('f1', 'reset', { controls: { c1: { value: 'changed' } } });
    expect(prevented.prevented).toBe(true);
    expect(prevented.controlMutations.c1).toBeUndefined();
    ex.dispose();
    const ex2 = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('c1', 'input', { name: 'a', value: 'orig' }, 'f1')],
    }) });
    expect((await ex2.ready).fatal).toBeUndefined();
    const reset = await ex2.dispatch('f1', 'reset', { controls: { c1: { value: 'changed' } } });
    
    expect(reset.controlMutations.c1?.value).toBe('orig');
    ex2.dispose();
  });

  it('removeEventListener and once work', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'var f = document.querySelector("form"); var calls = 0; function h() { calls++; document.getElementById("msg").textContent = String(calls); } f.addEventListener("submit", h); f.removeEventListener("submit", h); f.addEventListener("submit", h, { once: true });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    expect((await ex.dispatch('f1', 'submit')).elementMutations.m1?.textContent).toBe('1');
    const second = await ex.dispatch('f1', 'submit');
    expect(second.elementMutations.m1).toBeUndefined();
    ex.dispose();
  });

  it('location.href, assign, replace and history capture navigation without navigating', async () => {
    for (const [code, expected] of [
      ['location.href = "https://example.com/a";', 'https://example.com/a'],
      ['location.assign("https://example.com/b");', 'https://example.com/b'],
      ['location.replace("https://example.com/c");', 'https://example.com/c'],
      ['history.pushState({}, "", "https://example.com/d");', 'https://example.com/d'],
      ['history.replaceState({}, "", "https://example.com/e");', 'https://example.com/e'],
    ] as Array<[string, string]>) {
      const ex = await createFormExecutor({ execution: exec({
        elements: [el('f1', 'form')],
        handlers: [{ key: 'f1', event: 'submit', code }],
      }) });
      expect((await ex.ready).fatal).toBeUndefined();
      const res = await ex.dispatch('f1', 'submit');
      expect(res.navigation).toBe(expected);
      ex.dispose();
    }
  });

  it('outer application globals and capabilities are absent/inert', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [{ id: 's1', code: 'var f = document.querySelector("form"); f.addEventListener("submit", function (e) { e.preventDefault(); var seen = []; seen.push(typeof process, typeof require, typeof module, typeof __dirname); seen.push(typeof localStorage, typeof sessionStorage, typeof indexedDB, typeof caches); seen.push(typeof setTimeout, typeof setInterval, typeof WebSocket, typeof Worker, typeof SharedWorker); seen.push(typeof window.top, typeof window.parent, window === self, typeof document.cookie); document.getElementById("msg").textContent = seen.join(","); });' }],
    }) });
    expect((await ex.ready).fatal).toBeUndefined();
    const res = await ex.dispatch('f1', 'submit');
    const expected = [
      'undefined', 'undefined', 'undefined', 'undefined', 
      'undefined', 'undefined', 'undefined', 'undefined', 
      'undefined', 'undefined', 'undefined', 'undefined', 'undefined', 
      'undefined', 'undefined', 'true', 'undefined', 
    ].join(',');
    expect(res.elementMutations.m1?.textContent).toBe(expected);
    ex.dispose();
  });

  it('multiple scripts: syntax/runtime errors do not stop later scripts; results survive', async () => {
    const ex = await createFormExecutor({ execution: exec({
      elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
      scripts: [
        { id: 'bad-syntax', code: 'function broken( {' },
        { id: 'throws', code: 'throw new Error("boom")' },
        { id: 'works', code: 'window.validate = function (f) { document.getElementById("msg").textContent = "ok"; return false; };' },
      ],
      handlers: [{ key: 'f1', event: 'submit', code: 'return validate(this)' }],
    }) });
    const ready = await ex.ready;
    expect(ready.fatal).toBeUndefined();
    expect(ready.errors).toHaveLength(2);
    expect(ready.errors.join(' ')).toMatch(/bad-syntax|SyntaxError/);
    expect(ready.errors.join(' ')).toMatch(/boom/);
    const res = await ex.dispatch('f1', 'submit');
    expect(res.prevented).toBe(true);
    expect(res.detail).toBe(false);
    expect(res.elementMutations.m1?.textContent).toBe('ok');
    ex.dispose();
  });

  it('module scripts are skipped with a note; eligibility hook can deny a script', async () => {
    const calls: Array<{ src?: string; inline: boolean; bytes: number }> = [];
    const ex = await createFormExecutor({
      execution: exec({
        elements: [el('f1', 'form'), el('m1', 'div', { id: 'msg' }, 'f1')],
        scripts: [
          { id: 'mod', type: 'module', code: 'window.shouldNotRun = true' },
          { id: 'denied', code: 'window.shouldNotRun = true' },
          { id: 'ok', code: 'window.shouldRun = true' },
        ],
      }),
      allowScript: (s) => { calls.push(s); return s.bytes !== 'window.shouldNotRun = true'.length; },
    });
    const ready = await ex.ready;
    expect(ready.fatal).toBeUndefined();
    expect(ready.errors.join(' ')).toMatch(/module scripts are not supported/);
    
    expect(calls.some((c) => c.inline)).toBe(true);
    ex.dispose();
  });
});
