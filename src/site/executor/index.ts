









import {
  newQuickJSWASMModule,
  DefaultIntrinsics,
  type QuickJSContext,
  type QuickJSRuntime,
  type QuickJSHandle,
  type QuickJSWASMModule,
  type QuickJSDeferredPromise,
} from 'quickjs-emscripten';
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync';
import type { ExecutionElement, ExecutionHandler, ExecutionScript } from '../model';
import { BOOTSTRAP_SOURCE } from './bootstrap';
import type {
  ControlMutation,
  DispatchOptions,
  DispatchResult,
  ElementMutation,
  ExecutorLimits,
  ExecutorOptions,
  FormExecutor,
  NetworkRequest,
  NetworkResponse,
  NetworkExchange,
  ReadyResult,
} from './types';

export type {
  ControlInputState,
  ControlMutation,
  DispatchOptions,
  DispatchResult,
  ElementMutation,
  ExecutorLimits,
  ExecutorOptions,
  FormExecutor,
  NetworkRequest,
  NetworkResponse,
  NetworkExchange,
  ReadyResult,
} from './types';

const DEFAULT_LIMITS: ExecutorLimits = {
  memoryBytes: 64 * 1024 * 1024,
  stackBytes: 512 * 1024,
  interruptMs: 1_000,
  registrationMs: 1_000,
  eventMs: 1_500,
  maxOutputChars: 64 * 1024,
  maxEvents: 64,
  maxRequests: 8,
  maxRequestBodyChars: 32 * 1024,
  maxResponseChars: 64 * 1024,
  maxScriptBytes: 512 * 1024,
};

const MAX_ELEMENTS = 5_000;
const MAX_HANDLERS = 400;
const MAX_HANDLER_CHARS = 16_384;
const MAX_ATTR_VALUE_CHARS = 2_048;
const MAX_TEXT_CHARS = 4_096;
const MAX_SCRIPTS = 64;
const MAX_ERRORS = 40;
const MAX_ERROR_CHARS = 300;
const MAX_NETWORK_HEADERS = 96;
const MAX_NETWORK_HEADER_VALUE = 4_096;
const MAX_URL_CHARS = 2_048;
const MAX_DISPATCH_TIMEOUT_MS = 30_000;
const EXCHANGE_BODY_CHARS = 4096;
const MAX_JOBS_PER_DISPATCH = 10_000;
const MAX_READY_NOTES = 40;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const encoder = new TextEncoder();
const utf8Bytes = (s: string): number => encoder.encode(s).length;

function finitePositive(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

function resolveLimits(partial?: Partial<ExecutorLimits>): ExecutorLimits {
  const p = partial ?? {};
  const interruptMs = finitePositive(p.interruptMs) ? Math.floor(p.interruptMs) : DEFAULT_LIMITS.interruptMs;
  const base: ExecutorLimits = {
    memoryBytes: finitePositive(p.memoryBytes) ? Math.floor(p.memoryBytes) : DEFAULT_LIMITS.memoryBytes,
    stackBytes: finitePositive(p.stackBytes) ? Math.floor(p.stackBytes) : DEFAULT_LIMITS.stackBytes,
    interruptMs,
    registrationMs: finitePositive(p.registrationMs) ? Math.floor(p.registrationMs) : interruptMs,
    eventMs: finitePositive(p.eventMs) ? Math.floor(p.eventMs) : interruptMs,
    maxOutputChars: finitePositive(p.maxOutputChars) ? Math.floor(p.maxOutputChars) : DEFAULT_LIMITS.maxOutputChars,
    maxEvents: finitePositive(p.maxEvents) ? Math.floor(p.maxEvents) : DEFAULT_LIMITS.maxEvents,
    maxRequests: finitePositive(p.maxRequests) ? Math.floor(p.maxRequests) : DEFAULT_LIMITS.maxRequests,
    maxRequestBodyChars: finitePositive(p.maxRequestBodyChars) ? Math.floor(p.maxRequestBodyChars) : DEFAULT_LIMITS.maxRequestBodyChars,
    maxResponseChars: finitePositive(p.maxResponseChars) ? Math.floor(p.maxResponseChars) : DEFAULT_LIMITS.maxResponseChars,
    maxScriptBytes: finitePositive(p.maxScriptBytes) ? Math.floor(p.maxScriptBytes) : DEFAULT_LIMITS.maxScriptBytes,
  };
  
  if (!finitePositive(p.registrationMs) && !finitePositive(p.interruptMs)) base.registrationMs = DEFAULT_LIMITS.registrationMs;
  if (!finitePositive(p.eventMs) && !finitePositive(p.interruptMs)) base.eventMs = DEFAULT_LIMITS.eventMs;
  
  base.memoryBytes = Math.min(base.memoryBytes, 0x7fffffff);
  base.stackBytes = Math.min(base.stackBytes, 0x7fffffff);
  return base;
}


interface DispatchHostState {
  alive: boolean;
  deadline: number;
  requests: NetworkRequest[];
  exchanges: NetworkExchange[];
  errors: string[];
  pending: number;
  deferreds: Set<QuickJSDeferredPromise>;
  activity: Set<() => void>;
  callback?: (req: NetworkRequest) => Promise<NetworkResponse>;
  allowNetwork: boolean;
  timedOut: boolean;
  resourceFailure?: string;
  networkCallbackPresent: boolean;
}

interface ExecutorState {
  options: ExecutorOptions;
  execution: SiteExecutionLike;
  limits: ExecutorLimits;
  runtime?: QuickJSRuntime;
  context?: QuickJSContext;
  control?: QuickJSHandle;
  dead: boolean;
  disposed: boolean;
  fatal?: string;
  fatalTimeout: boolean;
  ready?: ReadyResult;
  readyPromise?: Promise<ReadyResult>;
  eventsStarted: number;
  queue: Promise<unknown>;
  deadline: number;
  currentDispatch?: DispatchHostState;
  pendingDeferreds: Set<QuickJSDeferredPromise>;
  disposeWaiters: Set<() => void>;
}

interface SiteExecutionLike {
  elements: ExecutionElement[];
  scripts: ExecutionScript[];
  handlers: ExecutionHandler[];
  truncated?: boolean;
}

let modulePromise: Promise<QuickJSWASMModule> | undefined;
async function loadModule(): Promise<QuickJSWASMModule> {
  if (!modulePromise) modulePromise = newQuickJSWASMModule(RELEASE_SYNC);
  try {
    return await modulePromise;
  } catch (err) {
    modulePromise = undefined; 
    throw err;
  }
}

function truncate(s: string, max = MAX_ERROR_CHARS): string {
  return s.length > max ? s.slice(0, max) : s;
}

function cleanErrorText(s: string): string {
  return truncate(s.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim(), MAX_ERROR_CHARS);
}

function pushError(errors: string[], msg: string, max = MAX_ERRORS): void {
  const m = cleanErrorText(msg);
  if (!m) return;
  if (errors.length >= max) {
    if (errors[max - 1] !== 'Further errors suppressed.') errors[max - 1] = 'Further errors suppressed.';
    return;
  }
  errors.push(m);
}

function formatUnknownError(err: unknown): string {
  if (err instanceof Error) return cleanErrorText(`${err.name}: ${err.message}`);
  if (typeof err === 'string') return cleanErrorText(err);
  try { return cleanErrorText(String(err)); } catch { return 'Error: <unprintable exception>'; }
}

function dumpError(ctx: QuickJSContext, handle: QuickJSHandle): { text: string; resource: boolean } {
  
  try {
    const t = ctx.typeof(handle);
    if (t === 'string') {
      const text = cleanErrorText(ctx.getString(handle));
      return { text, resource: isResourceMessage(text) };
    }
    let name = '';
    let message = '';
    const nameHandle = ctx.getProp(handle, 'name');
    try { if (ctx.typeof(nameHandle) === 'string') name = ctx.getString(nameHandle); } finally { nameHandle.dispose(); }
    const messageHandle = ctx.getProp(handle, 'message');
    try { if (ctx.typeof(messageHandle) === 'string') message = ctx.getString(messageHandle); } finally { messageHandle.dispose(); }
    const text = cleanErrorText(name && message ? `${name}: ${message}` : message || name || (t === 'undefined' ? 'undefined' : `Uncaught ${t} exception`));
    return { text, resource: isResourceMessage(text) };
  } catch {
    return { text: 'Error: <unreadable exception>', resource: false };
  }
}

function isResourceMessage(s: string): boolean {
  const l = s.toLowerCase();
  return l.includes('interrupted') || l.includes('out of memory') || l.includes('stack overflow') || l.includes('allocation failed') || l.includes('maximum call stack');
}

class ResourceLimitError extends Error {
  constructor(message: string, readonly timedOut: boolean) { super(message); this.name = 'ResourceLimitError'; }
}

function deferredDispose(d: QuickJSDeferredPromise): void {
  try { if (d.alive) d.dispose(); } catch {  }
}

function teardown(state: ExecutorState): void {
  if (state.dead) return;
  state.dead = true;
  state.deadline = Number.POSITIVE_INFINITY;
  const ds = state.currentDispatch;
  if (ds) {
    ds.alive = false;
    for (const d of ds.deferreds) deferredDispose(d);
    ds.deferreds.clear();
    ds.pending = 0;
    notifyActivity(ds);
  }
  for (const d of state.pendingDeferreds) deferredDispose(d);
  state.pendingDeferreds.clear();
  if (state.control) { try { if (state.control.alive) state.control.dispose(); } catch {  } state.control = undefined; }
  if (state.context) { try { if (state.context.alive) state.context.dispose(); } catch {  } state.context = undefined; }
  if (state.runtime) { try { if (state.runtime.alive) state.runtime.dispose(); } catch {  } state.runtime = undefined; }
}

function disposeState(state: ExecutorState): void {
  if (state.disposed) return;
  state.disposed = true;
  
  const waiters = [...state.disposeWaiters];
  state.disposeWaiters.clear();
  for (const w of waiters) { try { w(); } catch {  } }
  teardown(state);
}

function notifyActivity(ds: DispatchHostState): void {
  const listeners = [...ds.activity];
  ds.activity.clear();
  for (const fn of listeners) { try { fn(); } catch {  } }
}

function deadlineArmed(state: ExecutorState, deadline: number): void { state.deadline = deadline; }

async function waitWithLimit<T>(state: ExecutorState, p: Promise<T>, deadline: number, label: string): Promise<T> {
  
  if (state.disposed || state.dead) throw new ResourceLimitError('Executor disposed', false);
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new ResourceLimitError('Execution timed out', true);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watcher: (() => void) | undefined;
  
  void Promise.resolve(p).then(() => undefined, () => undefined);
  try {
    return await Promise.race([
      p,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new ResourceLimitError(`${label} timed out`, true)), Math.max(0, remaining));
        watcher = () => reject(new ResourceLimitError('Executor disposed', false));
        state.disposeWaiters.add(watcher);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (watcher) state.disposeWaiters.delete(watcher);
  }
}


interface SanitizedExecution {
  payload: { elements: ExecutionElement[]; handlers: ExecutionHandler[]; truncated: boolean };
  errors: string[];
}

function sanitizeExecution(exec: SiteExecutionLike | undefined, limits: ExecutorLimits): SanitizedExecution {
  const errors: string[] = [];
  let truncated = Boolean(exec?.truncated);
  if (truncated) pushError(errors, 'Execution snapshot is truncated; scripts and inline handlers were not run.');
  const srcElements = Array.isArray(exec?.elements) ? exec!.elements : [];
  if (!Array.isArray(exec?.elements)) { pushError(errors, 'Execution elements are unavailable; behaviour disabled.'); truncated = true; }
  const elements: ExecutionElement[] = [];
  if (srcElements.length > MAX_ELEMENTS) { truncated = true; pushError(errors, `Execution has ${srcElements.length} elements; behaviour disabled above ${MAX_ELEMENTS}.`); }
  for (const el of srcElements.slice(0, MAX_ELEMENTS)) {
    if (!el || typeof el !== 'object') { truncated = true; continue; }
    const key = typeof el.key === 'string' ? el.key : '';
    const tag = typeof el.tag === 'string' ? el.tag.toLowerCase() : '';
    if (!key || key.length > 128 || DANGEROUS_KEYS.has(key) || !tag || tag.length > 64) { truncated = true; continue; }
    const parent = typeof el.parent === 'string' && el.parent.length <= 128 ? el.parent : undefined;
    const rawAttrs = el.attributes && typeof el.attributes === 'object' ? el.attributes as Record<string, unknown> : {};
    const attrKeys = Object.keys(rawAttrs);
    const attrs: Record<string, string> = {};
    if (attrKeys.length > 128) { truncated = true; pushError(errors, 'An element has too many attributes; behaviour disabled.'); }
    for (const k of attrKeys.slice(0, 128)) {
      const name = k.toLowerCase();
      if (!name || name.length > 128) { truncated = true; continue; }
      const v0 = rawAttrs[k];
      const v = typeof v0 === 'string' ? v0 : String(v0 ?? '');
      if (v.length > MAX_ATTR_VALUE_CHARS) { truncated = true; pushError(errors, 'An attribute exceeded the executor size limit; behaviour disabled.'); attrs[name] = v.slice(0, MAX_ATTR_VALUE_CHARS); }
      else attrs[name] = v;
    }
    const rawText = typeof el.text === 'string' ? el.text : String(el.text ?? '');
    const text = rawText.length > MAX_TEXT_CHARS ? (truncated = true, rawText.slice(0, MAX_TEXT_CHARS)) : rawText;
    if (rawText.length > MAX_TEXT_CHARS) pushError(errors, 'Element text exceeded the executor size limit; behaviour disabled.');
    elements.push({ key, tag, ...(parent ? { parent } : {}), attributes: attrs, text });
  }
  if (elements.length !== srcElements.slice(0, MAX_ELEMENTS).length) truncated = true;

  const rawHandlers = Array.isArray(exec?.handlers) ? exec!.handlers : [];
  const handlers: ExecutionHandler[] = [];
  if (!Array.isArray(exec?.handlers)) { pushError(errors, 'Execution handlers are unavailable; behaviour disabled.'); truncated = true; }
  if (rawHandlers.length > MAX_HANDLERS) { truncated = true; pushError(errors, `Execution has ${rawHandlers.length} inline handlers; behaviour disabled above ${MAX_HANDLERS}.`); }
  for (const h of rawHandlers.slice(0, MAX_HANDLERS)) {
    if (!h || typeof h !== 'object') { truncated = true; continue; }
    const key = typeof h.key === 'string' ? h.key : '';
    if (DANGEROUS_KEYS.has(key)) { truncated = true; continue; }
    const event = typeof h.event === 'string' ? h.event.toLowerCase() : '';
    const code = typeof h.code === 'string' ? h.code : '';
    if (!key || key.length > 128 || !/^[a-z][a-z0-9_-]{0,63}$/.test(event)) { truncated = true; continue; }
    if (code.length > MAX_HANDLER_CHARS) { truncated = true; pushError(errors, 'An inline handler exceeded the executor size limit; behaviour disabled.'); continue; }
    handlers.push({ key, event, code });
  }
  if (handlers.length !== rawHandlers.slice(0, MAX_HANDLERS).length) truncated = true;
  void limits;
  return { payload: { elements, handlers, truncated }, errors };
}



function callControl(state: ExecutorState, name: string, jsonArg?: string): string {
  const ctx = state.context;
  const control = state.control;
  if (!ctx || !control || !ctx.alive || !control.alive) throw new ResourceLimitError('Executor context is unavailable', false);
  const fn = ctx.getProp(control, name);
  let arg: QuickJSHandle | undefined;
  try {
    if (jsonArg !== undefined) arg = ctx.newString(jsonArg);
    const result = arg === undefined ? ctx.callFunction(fn, control) : ctx.callFunction(fn, control, arg);
    if (result.error) {
      const e = dumpError(ctx, result.error);
      result.error.dispose();
      if (e.resource) throw new ResourceLimitError(e.text, e.text.toLowerCase().includes('interrupted'));
      throw new Error(e.text);
    }
    try {
      if (ctx.typeof(result.value) !== 'string') throw new Error(`Executor control ${name} did not return a string`);
      return ctx.getString(result.value);
    } finally { result.value.dispose(); }
  } finally {
    fn.dispose();
    if (arg) arg.dispose();
  }
}

function drainJobs(state: ExecutorState, deadline: number, phase: 'registration' | 'event', errors: string[], dispatch?: DispatchHostState): void {
  const runtime = state.runtime;
  const context = state.context;
  if (!runtime || !context) throw new ResourceLimitError('Executor context is unavailable', false);
  let executed = 0;
  for (;;) {
    if (state.disposed || state.dead || (dispatch && !dispatch.alive)) throw new ResourceLimitError('Executor disposed', false);
    if (Date.now() >= deadline) throw new ResourceLimitError('Execution timed out', true);
    if (!runtime.hasPendingJob()) return;
    if (executed >= MAX_JOBS_PER_DISPATCH) throw new ResourceLimitError('Pending job limit exceeded', false);
    const result = runtime.executePendingJobs();
    
    if ('error' in result && result.error) {
      const e = dumpError(context, result.error);
      result.error.dispose();
      if (e.resource) throw new ResourceLimitError(e.text, e.text.toLowerCase().includes('interrupted'));
      pushError(errors, `${phase === 'registration' ? 'Script' : 'Handler'} async error: ${e.text}`);
      
      executed++;
      continue;
    }
    const n = 'value' in result ? Number(result.value) : 0;
    if (!Number.isFinite(n) || n <= 0) return;
    executed += n;
  }
}

function contextLimitsActive(state: ExecutorState): boolean { return Boolean(state.runtime && state.context && state.control && !state.dead && !state.disposed); }



function sanitizeScriptList(options: ExecutorOptions, execution: SiteExecutionLike, errors: string[]): SiteExecutionLike['scripts'] {
  void errors;
  const list: ExecutionScript[] = [];
  if (Array.isArray(execution.scripts)) {
    for (const s of execution.scripts) if (s && typeof s === 'object') list.push(s);
  }
  if (Array.isArray(options.scripts)) {
    options.scripts.forEach((code, i) => { if (typeof code === 'string') list.push({ id: `extra-${i + 1}`, code }); });
  }
  return list;
}

function scriptTypeAllowed(type: unknown): boolean {
  if (type === undefined || type === null) return true;
  const t = String(type).trim().toLowerCase();
  if (!t) return true;
  return ['text/javascript', 'application/javascript', 'application/ecmascript', 'text/ecmascript', 'javascript', 'ecmascript'].includes(t);
}

function safeAllowScript(hook: ExecutorOptions['allowScript'], script: { src?: string; inline: boolean; bytes: number }, defaultValue: boolean, errors: string[], id: string): boolean {
  if (!hook) return defaultValue;
  try { return Boolean(hook(script)); } catch (err) { pushError(errors, `Script ${id}: allowScript failed (${formatUnknownError(err)})`); return false; }
}

const READY_FATAL_PREFIX = 'Execution failed: ';

async function initialize(state: ExecutorState): Promise<ReadyResult> {
  const errors: string[] = [];
  const deadline = Date.now() + state.limits.registrationMs;
  deadlineArmed(state, deadline);
  try {
    const mod = await loadModule();
    
    if (state.disposed || state.dead) throw new ResourceLimitError('Executor disposed', false);
    const runtime = mod.newRuntime();
    state.runtime = runtime;
    runtime.setMemoryLimit(state.limits.memoryBytes);
    runtime.setMaxStackSize(state.limits.stackBytes);
    runtime.setInterruptHandler(() => Date.now() >= state.deadline);
    const context = runtime.newContext({ intrinsics: { ...DefaultIntrinsics, BigInt: true, Eval: true, Proxy: true } });
    state.context = context;

    const sanitized = sanitizeExecution(state.execution, state.limits);
    for (const note of sanitized.errors) pushError(errors, note);
    const payload = {
      elements: sanitized.payload.elements,
      handlers: sanitized.payload.handlers,
      truncated: sanitized.payload.truncated,
      limits: { maxOutputChars: state.limits.maxOutputChars, maxRequests: state.limits.maxRequests, maxRequestBodyChars: state.limits.maxRequestBodyChars, maxResponseChars: state.limits.maxResponseChars },
      pageUrl: '',
    };
    const bootstrapCode = `(${BOOTSTRAP_SOURCE})(${JSON.stringify(payload)})`;
    const br = context.evalCode(bootstrapCode, 'hyperspace-bootstrap.js', { type: 'global' });
    if (br.error) {
      const e = dumpError(context, br.error);
      br.error.dispose();
      
      throw new ResourceLimitError(`bootstrap failed (${e.text})`, e.resource && e.text.toLowerCase().includes('interrupted'));
    }
    state.control = br.value;

    
    installHostFetch(state);

    
    if (!sanitized.payload.truncated) {
      await runScripts(state, sanitized.errors, errors, deadline);
    } else if (Array.isArray(state.execution.scripts) && state.execution.scripts.length) {
      
    }

    
    drainJobs(state, deadline, 'registration', errors);
    const regJson = callControl(state, 'registrationErrors');
    const reg = safeParseControlResult<{ errors?: unknown }>(regJson, 'registrationErrors');
    if (Array.isArray(reg.errors)) for (const e of reg.errors) { if (typeof e === 'string') pushError(errors, e); }

    if (Date.now() >= deadline) throw new ResourceLimitError('Execution timed out', true);
    const compileJson = callControl(state, 'compileHandlers'); 
    const compiled = safeParseControlResult<{ errors?: unknown }>(compileJson, 'compileHandlers');
    if (Array.isArray(compiled.errors)) for (const e of compiled.errors) { if (typeof e === 'string') pushError(errors, e); }
    if (Date.now() >= deadline) throw new ResourceLimitError('Execution timed out', true);

    state.ready = { errors: errors.slice(0, MAX_READY_NOTES) };
    state.deadline = Number.POSITIVE_INFINITY; 
    return state.ready;
  } catch (err) {
    const rl = err instanceof ResourceLimitError ? err : undefined;
    const text = formatUnknownError(err);
    const timeout = rl?.timedOut === true || /interrupt|timed out/i.test(text);
    const fatal = rl ? (timeout ? `Registration timed out: ${text}` : `Registration exceeded a resource limit: ${text}`) : `${READY_FATAL_PREFIX}${text}`;
    teardown(state);
    state.fatal = cleanErrorText(fatal);
    state.fatalTimeout = timeout;
    const finalErrors = errors.slice(0, MAX_READY_NOTES);
    pushError(finalErrors, fatal);
    state.ready = { errors: finalErrors, fatal: state.fatal };
    return state.ready;
  }
}

function safeParseControlResult<T>(json: string, label: string): T {
  try { return JSON.parse(json) as T; } catch (err) { throw new Error(`Executor control ${label} returned invalid JSON`); }
}

async function runScripts(state: ExecutorState, registrationNotes: string[], errors: string[], deadline: number): Promise<void> {
  const context = state.context!;
  const options = state.options;
  const hook = options.allowScript;
  const execution = state.execution;
  const candidates = sanitizeScriptList(options, execution, errors);
  if (candidates.length > MAX_SCRIPTS) pushError(errors, `Execution has ${candidates.length} scripts; only the first ${MAX_SCRIPTS} were considered.`);
  let bytesUsed = 0;
  const considered = candidates.slice(0, MAX_SCRIPTS);
  for (let idx = 0; idx < considered.length; idx++) {
    if (state.disposed || state.dead) throw new ResourceLimitError('Executor disposed', false);
    if (Date.now() >= deadline) throw new ResourceLimitError('Execution timed out', true);
    const script = considered[idx];
    const id = cleanErrorText(typeof script.id === 'string' && script.id ? script.id : `${idx + 1}`).slice(0, 80);
    const src = typeof script.src === 'string' && script.src.trim() ? script.src : undefined;
    const inline = src === undefined;
    const type = script.type;
    if (!scriptTypeAllowed(type)) {
      if (typeof type === 'string' && type.trim().toLowerCase() === 'module') pushError(errors, `Script ${id}: module scripts are not supported; skipped.`);
      else pushError(errors, `Script ${id}: unsupported type ${cleanErrorText(String(type))}; skipped.`);
      continue;
    }
    const providedCode = typeof script.code === 'string' ? script.code : undefined;
    let code = providedCode;
    let fetchedFromNetwork = false;
    if (!inline) {
      if (typeof options.fetchScript === 'function') {
        let fetched: unknown;
        try {
          fetched = await waitWithLimit(state, Promise.resolve(options.fetchScript(src!)), deadline, `Script ${id} fetch`);
        } catch (err) {
          if (err instanceof ResourceLimitError) throw err;
          pushError(errors, `Script ${id}: fetch failed (${formatUnknownError(err)})`);
          continue;
        }
        if (state.disposed || state.dead) throw new ResourceLimitError('Executor disposed', false);
        if (Date.now() >= deadline) throw new ResourceLimitError('Execution timed out', true);
        if (typeof fetched !== 'string') { pushError(errors, `Script ${id}: fetchScript did not return source text`); continue; }
        code = fetched;
        fetchedFromNetwork = true;
      } else if (providedCode === undefined) {
        pushError(errors, `Script ${id}: external script has no fetchScript; skipped.`);
        continue;
      }
    }
    if (!code || !code.trim()) {
      continue;
    }
    const bytes = utf8Bytes(code);
    const defaultAllowed = inline || fetchedFromNetwork;
    const allowed = safeAllowScript(hook, { ...(src !== undefined ? { src } : {}), inline, bytes }, defaultAllowed, errors, id);
    if (!allowed) {
      continue;
    }
    if (bytesUsed + bytes > state.limits.maxScriptBytes) {
      pushError(errors, `Script ${id}: script byte budget exceeded (${state.limits.maxScriptBytes} bytes); skipped.`);
      continue;
    }
    bytesUsed += bytes;

    if (Date.now() >= deadline) throw new ResourceLimitError('Execution timed out', true);
    const result = context.evalCode(code, `script-${id}.js`, { type: 'global' });
    if (result.error) {
      const e = dumpError(context, result.error);
      result.error.dispose();
      if (e.resource) throw new ResourceLimitError(`Script ${id}: ${e.text}`, e.text.toLowerCase().includes('interrupted'));
      pushError(errors, `Script ${id}: ${e.text}`);
    } else {
      result.value.dispose();
    }
    
    drainJobs(state, deadline, 'registration', errors);
    if (Date.now() >= deadline) throw new ResourceLimitError('Execution timed out', true);
  }
  void registrationNotes;
}


interface ParsedRequest { ok: true; req: NetworkRequest; }
interface RejectedRequest { ok: false; error: string; }

function parseNetworkRequest(raw: unknown, state: ExecutorState, dispatch: DispatchHostState): ParsedRequest | RejectedRequest {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Request was not an object' };
  const r = raw as Record<string, unknown>;
  if (typeof r.url !== 'string') return { ok: false, error: 'Request URL must be a string' };
  if (r.url.length > MAX_URL_CHARS) return { ok: false, error: `Request URL exceeds ${MAX_URL_CHARS} characters` };
  let parsed: URL;
  try {
    // Browsers resolve fetch/XHR URLs against the page. A site script should not have to know our proxy.
    parsed = state.options.baseUrl ? new URL(r.url, state.options.baseUrl) : new URL(r.url);
  } catch { return { ok: false, error: state.options.baseUrl ? 'Request URL could not be resolved' : 'Request URL must be absolute' }; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, error: 'Only http(s) network requests are allowed' };
  if (parsed.href.length > MAX_URL_CHARS) return { ok: false, error: `Request URL exceeds ${MAX_URL_CHARS} characters` };
  const method = typeof r.method === 'string' ? r.method.toUpperCase() : 'GET';
  if (method !== 'GET' && method !== 'POST') return { ok: false, error: 'Only GET and POST requests are allowed' };
  const headers: Record<string, string> = {};
  if (r.headers !== undefined) {
    if (!r.headers || typeof r.headers !== 'object' || Array.isArray(r.headers)) return { ok: false, error: 'Request headers must be an object' };
    const entries = Object.entries(r.headers as Record<string, unknown>);
    if (entries.length > MAX_NETWORK_HEADERS) return { ok: false, error: `Request has more than ${MAX_NETWORK_HEADERS} headers` };
    for (const [k, v] of entries) {
      if (!k || k.length > 256 || /[\r\n]/.test(k)) return { ok: false, error: 'Invalid request header name' };
      if (typeof v !== 'string') return { ok: false, error: `Request header ${k} must be a string` };
      if (v.length > MAX_NETWORK_HEADER_VALUE || /[\r\n]/.test(v)) return { ok: false, error: `Request header ${k} is too large or contains a newline` };
      headers[k] = v;
    }
  }
  let body: string | undefined;
  if (r.body !== undefined) {
    if (typeof r.body !== 'string') return { ok: false, error: 'Request body must be a string' };
    if (r.body.length > state.limits.maxRequestBodyChars) return { ok: false, error: `Request body exceeds ${state.limits.maxRequestBodyChars} characters` };
    body = r.body;
  }
  const req: NetworkRequest = { url: parsed.href, method: method as 'GET' | 'POST', headers, ...(body !== undefined ? { body } : {}) };
  return { ok: true, req };
  void dispatch;
}

function sanitizeNetworkResponse(raw: unknown, req: NetworkRequest, state: ExecutorState): { ok: true; response: NetworkResponse } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Network callback did not return a response object' };
  const r = raw as Record<string, unknown>;
  const statusNum = typeof r.status === 'number' ? r.status : Number(r.status);
  if (!Number.isFinite(statusNum)) return { ok: false, error: 'Network response status must be a number' };
  const status = Math.trunc(statusNum);
  if (status < 0 || status > 599) return { ok: false, error: 'Network response status is out of range' };
  const ok = typeof r.ok === 'boolean' ? r.ok : status >= 200 && status < 300;
  const url = typeof r.url === 'string' && r.url.length <= MAX_URL_CHARS ? r.url : req.url;
  const headers: Record<string, string> = {};
  if (r.headers !== undefined) {
    if (!r.headers || typeof r.headers !== 'object' || Array.isArray(r.headers)) return { ok: false, error: 'Network response headers must be an object' };
    const entries = Object.entries(r.headers as Record<string, unknown>);
    if (entries.length > MAX_NETWORK_HEADERS) return { ok: false, error: `Network response has more than ${MAX_NETWORK_HEADERS} headers` };
    for (const [k, v] of entries) {
      if (!k || k.length > 256 || /[\r\n]/.test(k)) return { ok: false, error: 'Invalid network response header name' };
      if (typeof v !== 'string') return { ok: false, error: `Network response header ${k} must be a string` };
      if (v.length > MAX_NETWORK_HEADER_VALUE || /[\r\n]/.test(v)) return { ok: false, error: `Network response header ${k} is too large or contains a newline` };
      headers[k] = v;
    }
  }
  if (typeof r.body !== 'string') return { ok: false, error: 'Network response body must be a string' };
  if (r.body.length > state.limits.maxResponseChars) return { ok: false, error: `Network response body exceeds ${state.limits.maxResponseChars} characters` };
  return { ok: true, response: { status, ok, url, headers, body: r.body } };
}

function installHostFetch(state: ExecutorState): void {
  const context = state.context;
  const control = state.control;
  if (!context || !control) throw new Error('Cannot install network bridge before bootstrap');
  const fn = context.newFunction('hostFetch', (reqHandle: QuickJSHandle): QuickJSHandle => {
    const ctx = state.context;
    if (!ctx || !ctx.alive || state.dead || state.disposed) {
      
      throw new Error('Executor is not available');
    }
    const deferred = ctx.newPromise();
    
    let rawText: string | undefined;
    try { if (ctx.typeof(reqHandle) === 'string') rawText = ctx.getString(reqHandle); } catch (err) { deferred.resolve(hostTaggedString(ctx, { ok: false, error: 'Request could not be read' })); deferred.handle.dispose?.(); return deferred.handle; }
    const dispatch = state.currentDispatch;
    const settle = (tagged: TaggedNetworkResult): void => {
      if (!state.context || !state.context.alive || state.dead || state.disposed || !dispatch?.alive) { deferredDispose(deferred); return; }
      let h: QuickJSHandle | undefined;
      try { h = ctx.newString(JSON.stringify(tagged)); deferred.resolve(h); }
      catch (err) { try { deferred.resolve(ctx.newString(JSON.stringify({ ok: false, error: 'Network bridge failed' }))); } catch { deferredDispose(deferred); return; } }
      finally { if (h) { try { h.dispose(); } catch {  } } }
      if (dispatch) { dispatch.pending = Math.max(0, dispatch.pending - 1); dispatch.deferreds.delete(deferred); state.pendingDeferreds.delete(deferred); notifyActivity(dispatch); }
    };
    const fail = (error: string): QuickJSHandle => {
      
      settle({ ok: false, error });
      return deferred.handle;
    };
    if (rawText === undefined) return fail('Request could not be read');
    if (!dispatch || !dispatch.alive || !dispatch.allowNetwork || !dispatch.callback) return fail('Network access is not available');
    
    if (dispatch.requests.length >= state.limits.maxRequests) {
      pushError(dispatch.errors, `Network request limit of ${state.limits.maxRequests} exceeded; request skipped.`);
      return fail(`Network request limit of ${state.limits.maxRequests} exceeded`);
    }
    let raw: unknown;
    try { raw = JSON.parse(rawText); } catch { pushError(dispatch.errors, 'Network request could not be decoded; skipped.'); return fail('Network request could not be decoded'); }
    const parsedReq = parseNetworkRequest(raw, state, dispatch);
    if (!parsedReq.ok) { pushError(dispatch.errors, `Network request rejected: ${parsedReq.error}`); return fail(parsedReq.error); }
    const req = parsedReq.req;
    
    dispatch.requests.push(req);
    dispatch.exchanges.push({ request: req });
    dispatch.pending++;
    dispatch.deferreds.add(deferred);
    state.pendingDeferreds.add(deferred);
    void runNetworkCallback(state, dispatch, req, settle).catch((err) => {
      
      if (dispatch.alive) pushError(dispatch.errors, `Network request failed: ${formatUnknownError(err)}`);
      settle({ ok: false, error: 'Network request failed' });
    });
    return deferred.handle;
  });
  try { context.setProp(control, 'hostFetch', fn); }
  finally { fn.dispose(); }
}

interface TaggedNetworkResult { ok: boolean; response?: NetworkResponse; error?: string; }

function hostTaggedString(ctx: QuickJSContext, tagged: TaggedNetworkResult): QuickJSHandle { return ctx.newString(JSON.stringify(tagged)); }

/** Records what reached a site handler, with bodies capped for the room but never for the handler itself. */
function recordExchange(dispatch: DispatchHostState, req: NetworkRequest, response?: NetworkResponse, error?: string): void {
  const exchange = dispatch.exchanges.find((e) => e.request === req) ?? dispatch.exchanges.find((e) => e.request.url === req.url && !e.response && !e.error);
  if (!exchange) return;
  if (response) {
    const body = response.body.length > EXCHANGE_BODY_CHARS ? `${response.body.slice(0, EXCHANGE_BODY_CHARS)}…` : response.body;
    exchange.response = { ...response, body };
  }
  if (error) exchange.error = error;
}

async function runNetworkCallback(state: ExecutorState, dispatch: DispatchHostState, req: NetworkRequest, settle: (tagged: TaggedNetworkResult) => void): Promise<void> {
  const callback = dispatch.callback!;
  let raw: unknown;
  try {
    raw = await callback(req);
  } catch (err) {
    const msg = `Network request to ${truncate(req.url, 120)} failed: ${formatUnknownError(err)}`;
    pushError(dispatch.errors, msg);
    recordExchange(dispatch, req, undefined, cleanErrorText(`Network request failed: ${formatUnknownError(err)}`));
    settle({ ok: false, error: cleanErrorText(`Network request failed: ${formatUnknownError(err)}`) });
    return;
  }
  if (!dispatch.alive || state.dead || state.disposed) return;
  const resp = sanitizeNetworkResponse(raw, req, state);
  if (!resp.ok) {
    const msg = `Network response from ${truncate(req.url, 120)} rejected: ${resp.error}`;
    pushError(dispatch.errors, msg);
    recordExchange(dispatch, req, undefined, resp.error);
    settle({ ok: false, error: resp.error });
    return;
  }
  recordExchange(dispatch, req, resp.response);
  settle({ ok: true, response: resp.response });
}



function stringBudget(limits: ExecutorLimits, cap = 65_536): number { return Math.min(cap, Math.max(1_024, limits.maxOutputChars)); }

function sanitizeControlPatch(raw: unknown, limits: ExecutorLimits, warnings: string[], key: string): Record<string, unknown> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { pushError(warnings, `Control ${key}: patch must be an object; ignored.`); return undefined; }
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const budget = stringBudget(limits);
  if ('value' in src) {
    const v = src.value;
    if (typeof v === 'string') out.value = v.length > budget ? v.slice(0, budget) : v;
    else if (Array.isArray(v)) { const arr: string[] = []; for (const item of v.slice(0, 256)) { if (typeof item === 'string') arr.push(item.length > budget ? item.slice(0, budget) : item); else pushError(warnings, `Control ${key}: option values must be strings; invalid entry ignored.`); } out.value = arr; if (v.length > 256) pushError(warnings, `Control ${key}: option value list truncated to 256 entries.`); }
    else pushError(warnings, `Control ${key}: value must be a string or string array; ignored.`);
  }
  if ('checked' in src) { if (typeof src.checked === 'boolean') out.checked = src.checked; else pushError(warnings, `Control ${key}: checked must be boolean; ignored.`); }
  if ('disabled' in src) { if (typeof src.disabled === 'boolean') out.disabled = src.disabled; else pushError(warnings, `Control ${key}: disabled must be boolean; ignored.`); }
  if ('customValidity' in src) { if (typeof src.customValidity === 'string') out.customValidity = src.customValidity.length > 1_024 ? src.customValidity.slice(0, 1_024) : src.customValidity; else if (src.customValidity === undefined) out.customValidity = ''; else pushError(warnings, `Control ${key}: customValidity must be a string; ignored.`); }
  if ('validity' in src && src.validity !== undefined) {
    const vv = src.validity;
    if (!vv || typeof vv !== 'object' || Array.isArray(vv)) pushError(warnings, `Control ${key}: validity must be an object; ignored.`);
    else {
      const v = vv as Record<string, unknown>;
      if (typeof v.valid !== 'boolean') pushError(warnings, `Control ${key}: validity.valid must be boolean; ignored.`);
      else {
        const o: Record<string, boolean> = { valid: v.valid };
        for (const f of ['valueMissing', 'typeMismatch', 'patternMismatch', 'tooLong', 'tooShort', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput']) { if (typeof v[f] === 'boolean' && v[f]) o[f] = true; }
        out.validity = o;
      }
    }
  } else if ('validity' in src && src.validity === undefined) out.validity = undefined; 
  return out;
}

function sanitizeDispatchControls(raw: unknown, limits: ExecutorLimits, warnings: string[]): Record<string, Record<string, unknown>> | undefined {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { pushError(warnings, 'Dispatch controls must be an object keyed by control key; ignored.'); return undefined; }
  const src = raw as Record<string, unknown>;
  const keys = Object.keys(src);
  const out: Record<string, Record<string, unknown>> = {};
  const max = MAX_ELEMENTS;
  if (keys.length > max) pushError(warnings, `Dispatch controls exceed ${max} entries; extras ignored.`);
  for (const key of keys.slice(0, max)) {
    if (!key || key.length > 128 || DANGEROUS_KEYS.has(key)) { pushError(warnings, 'A dispatch control key is invalid; ignored.'); continue; }
    const patch = sanitizeControlPatch(src[key], limits, warnings, key);
    if (patch) out[key] = patch;
  }
  return out;
}

function JSONSafeDispatchPayload(key: string, type: string, options: DispatchOptions | undefined, limits: ExecutorLimits, warnings: string[]): string {
  const controls = sanitizeDispatchControls(options?.controls, limits, warnings);
  const submitter = typeof options?.submitter === 'string' && options.submitter.length <= 128 ? options.submitter : undefined;
  if (options?.submitter !== undefined && submitter === undefined) pushError(warnings, 'Dispatch submitter must be a control key string; ignored.');
  const callbackPresent = typeof options?.network === 'function';
  const allowNetwork = options?.allowNetwork === true && callbackPresent;
  if (options?.allowNetwork === true && !callbackPresent) pushError(warnings, 'Network access was requested but no network callback was provided; it remains blocked.');
  return JSON.stringify({
    key,
    type,
    ...(controls ? { controls } : {}),
    ...(submitter !== undefined ? { submitter } : {}),
    allowNetwork,
    networkCallbackPresent: callbackPresent,
  });
}



function clonePlain<T>(v: T): T { return JSON.parse(JSON.stringify(v)) as T; }

function capResultStrings(v: unknown, max: number, depth = 0): unknown {
  if (typeof v === 'string') return v.length > max ? v.slice(0, max) : v;
  if (Array.isArray(v)) return v.slice(0, 256).map((x) => capResultStrings(x, max, depth + 1));
  if (v && typeof v === 'object' && depth < 6) { const o: Record<string, unknown> = {}; for (const [k, x] of Object.entries(v as Record<string, unknown>)) o[truncate(k, 128)] = capResultStrings(x, max, depth + 1); return o; }
  return v;
}

function capDispatchResult(result: DispatchResult, cap: number): DispatchResult {
  if (!Number.isFinite(cap) || cap <= 0) cap = DEFAULT_LIMITS.maxOutputChars;
  const measure = (r: DispatchResult): number => { try { return JSON.stringify(r).length; } catch { return Number.POSITIVE_INFINITY; } };
  if (measure(result) <= cap) return result;
  let r = clonePlain(result);
  
  for (const m of [1_024, 256, 64, 16]) { r = capResultStrings(r, m) as DispatchResult; if (measure(r) <= cap) return r; }
  
  const note = 'Output exceeded maxOutputChars; some mutations were omitted.';
  r.detail = undefined; delete r.detail;
  if (measure(r) <= cap) return r;
  
  const dropUntil = (fn: () => boolean): void => { while (measure(r) > cap && fn()) {  } };
  dropUntil(() => { const keys = Object.keys(r.elementMutations).sort(); if (!keys.length) return false; delete r.elementMutations[keys[keys.length - 1]]; return true; });
  if (measure(r) > cap) r.errors = [...r.errors, note];
  if (measure(r) > cap) r.elementMutations = {};
  dropUntil(() => { const keys = Object.keys(r.controlMutations).sort(); if (!keys.length) return false; delete r.controlMutations[keys[keys.length - 1]]; return true; });
  if (measure(r) > cap) r.controlMutations = {};
  dropUntil(() => { const idx = r.requests.findIndex((q) => q.body !== undefined && q.body.length > 64); if (idx < 0) return false; r.requests[idx] = { ...r.requests[idx], body: r.requests[idx].body!.slice(0, 64) }; return true; });
  if (measure(r) > cap) { r.errors = [note]; }
  if (measure(r) > cap) { r.requests = r.requests.map((q) => ({ url: q.url.slice(0, 64), method: q.method, headers: {}, ...(q.body !== undefined ? { body: q.body.slice(0, 32) } : {}) })); }
  if (measure(r) > cap) { r.requests = []; r.errors = [note]; }
  if (measure(r) > cap) { r.elementMutations = {}; r.controlMutations = {}; r.errors = []; }
  if (measure(r) > cap) { 
    return { prevented: r.prevented, controlMutations: {}, elementMutations: {}, requests: [], errors: [] };
  }
  return r;
}

function sanitizeMutationRecord(raw: unknown, limits: ExecutorLimits): Record<string, ElementMutation> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, ElementMutation> = {};
  const budget = stringBudget(limits);
  for (const [key, value] of Object.entries(raw as Record<string, unknown>).slice(0, MAX_ELEMENTS)) {
    if (!key || key.length > 128 || DANGEROUS_KEYS.has(key) || !value || typeof value !== 'object' || Array.isArray(value)) continue;
    const v = value as Record<string, unknown>; const o: ElementMutation = {};
    if (typeof v.textContent === 'string') o.textContent = v.textContent.length > budget ? v.textContent.slice(0, budget) : v.textContent;
    if (typeof v.innerHTML === 'string') o.innerHTML = v.innerHTML.length > budget ? v.innerHTML.slice(0, budget) : v.innerHTML;
    if (typeof v.className === 'string') o.className = v.className.length > budget ? v.className.slice(0, budget) : v.className;
    if (typeof v.hidden === 'boolean') o.hidden = v.hidden;
    if (v.style && typeof v.style === 'object' && !Array.isArray(v.style)) { const s: Record<string, string> = {}; for (const [sk, sv] of Object.entries(v.style as Record<string, unknown>).slice(0, 128)) { if (sk.length <= 128 && typeof sv === 'string') s[sk] = sv.length > 512 ? sv.slice(0, 512) : sv; } if (Object.keys(s).length) o.style = s; }
    if (Object.keys(o).length) out[key] = o;
  }
  return out;
}

function sanitizeControlMutations(raw: unknown, limits: ExecutorLimits): Record<string, ControlMutation> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, ControlMutation> = {};
  const budget = stringBudget(limits);
  for (const [key, value] of Object.entries(raw as Record<string, unknown>).slice(0, MAX_ELEMENTS)) {
    if (!key || key.length > 128 || DANGEROUS_KEYS.has(key) || !value || typeof value !== 'object' || Array.isArray(value)) continue;
    const v = value as Record<string, unknown>; const o: ControlMutation = {};
    if (typeof v.value === 'string') o.value = v.value.length > budget ? v.value.slice(0, budget) : v.value;
    else if (Array.isArray(v.value)) o.value = v.value.slice(0, 256).filter((x): x is string => typeof x === 'string').map((x) => x.length > budget ? x.slice(0, budget) : x);
    if (typeof v.checked === 'boolean') o.checked = v.checked;
    if (typeof v.disabled === 'boolean') o.disabled = v.disabled;
    if (typeof v.customValidity === 'string') o.customValidity = v.customValidity.length > 1_024 ? v.customValidity.slice(0, 1_024) : v.customValidity;
    if (Object.keys(o).length) out[key] = o;
  }
  return out;
}

function emptyResult(requests: NetworkRequest[], errors: string[], timedOut = false): DispatchResult {
  return { prevented: false, controlMutations: {}, elementMutations: {}, requests, errors, ...(timedOut ? { timedOut: true } : {}) };
}



async function runDispatch(state: ExecutorState, key: string, type: 'submit' | 'input' | 'change' | 'click' | 'reset', options?: DispatchOptions): Promise<DispatchResult> {
  const limits = state.limits;
  if (state.disposed || state.dead || !contextLimitsActive(state)) {
    const err = state.fatal ? state.fatal : 'Executor has been disposed.';
    return capDispatchResult(emptyResult([], [cleanErrorText(err)], state.fatalTimeout), limits.maxOutputChars);
  }
  const hostErrors: string[] = [];
  const callback = typeof options?.network === 'function' ? options!.network! : undefined;
  const allowNetwork = options?.allowNetwork === true && callback !== undefined;
  const dispatch: DispatchHostState = {
    alive: true,
    deadline: Date.now() + (typeof options?.timeoutMs === 'number' && Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? Math.min(Math.floor(options.timeoutMs), MAX_DISPATCH_TIMEOUT_MS) : limits.eventMs),
    requests: [],
    exchanges: [],
    errors: hostErrors,
    pending: 0,
    deferreds: new Set(),
    activity: new Set(),
    callback,
    allowNetwork,
    timedOut: false,
    networkCallbackPresent: callback !== undefined,
  };
  state.currentDispatch = dispatch;
  deadlineArmed(state, dispatch.deadline);
  try {
    const payload = JSONSafeDispatchPayload(key, type, options, limits, hostErrors);
    
    callControl(state, 'startDispatch', payload);
    
    await drainDispatch(state, dispatch, hostErrors);
    if (Date.now() >= dispatch.deadline) throw new ResourceLimitError('Execution timed out', true);
    const finishJson = callControl(state, 'finishDispatch');
    const guest = safeParseControlResult<Record<string, unknown>>(finishJson, 'finishDispatch');
    return capDispatchResult(mergeDispatchResult(state, dispatch, guest, limits), limits.maxOutputChars);
  } catch (err) {
    return capDispatchResult(dispatchFailure(state, dispatch, err, limits), limits.maxOutputChars);
  } finally {
    dispatch.alive = false;
    notifyActivity(dispatch);
    for (const d of dispatch.deferreds) deferredDispose(d);
    dispatch.deferreds.clear();
    state.pendingDeferreds.forEach((d) => { if (!dispatch.deferreds.has(d)) {  } });
    state.currentDispatch = undefined;
    if (!state.dead) state.deadline = Number.POSITIVE_INFINITY;
  }
}

function waitForDispatchActivity(state: ExecutorState, dispatch: DispatchHostState): Promise<boolean> {
  const remaining = dispatch.deadline - Date.now();
  if (remaining <= 0) return Promise.resolve(true); 
  return new Promise<boolean>((resolve) => {
    let settled = false;
    const wake = (): void => { if (settled) return; settled = true; clearTimeout(timer); dispatch.activity.delete(wake); resolve(false); };
    const timer = setTimeout(() => { if (settled) return; settled = true; dispatch.activity.delete(wake); resolve(true); }, remaining);
    dispatch.activity.add(wake);
    
    void state;
  });
}

async function drainDispatch(state: ExecutorState, dispatch: DispatchHostState, errors: string[]): Promise<void> {
  for (;;) {
    if (state.disposed || state.dead || !dispatch.alive) throw new ResourceLimitError('Executor disposed', false);
    if (Date.now() >= dispatch.deadline) throw new ResourceLimitError('Execution timed out', true);
    
    drainJobs(state, dispatch.deadline, 'event', errors, dispatch);
    if (dispatch.pending > 0) {
      const timerWon = await waitForDispatchActivity(state, dispatch);
      if (state.disposed || state.dead || !dispatch.alive) throw new ResourceLimitError('Executor disposed', false);
      if (timerWon || Date.now() >= dispatch.deadline) throw new ResourceLimitError('Execution timed out', true);
      continue; 
    }
    
    return;
  }
}

function mergeDispatchResult(state: ExecutorState, dispatch: DispatchHostState, guest: Record<string, unknown>, limits: ExecutorLimits): DispatchResult {
  const errors: string[] = [];
  for (const e of dispatch.errors) pushError(errors, e);
  const ge = Array.isArray(guest.errors) ? guest.errors : [];
  for (const e of ge) if (typeof e === 'string') pushError(errors, e);
  const result: DispatchResult = {
    prevented: guest.prevented === true,
    controlMutations: sanitizeControlMutations(guest.controlMutations, limits),
    elementMutations: sanitizeMutationRecord(guest.elementMutations, limits),
    requests: dispatch.requests.slice(),
    responses: dispatch.exchanges.map((e) => ({ ...e, request: { ...e.request, ...(e.request.body !== undefined ? { body: e.request.body.slice(0, 256) } : {}) } })),
    errors,
  };
  if (guest.detail !== undefined) result.detail = clonePlain(guest.detail);
  if (typeof guest.navigation === 'string' && guest.navigation.length) result.navigation = guest.navigation.length > stringBudget(limits, 2_048) ? guest.navigation.slice(0, stringBudget(limits, 2_048)) : guest.navigation;
  void state;
  return result;
}

function dispatchFailure(state: ExecutorState, dispatch: DispatchHostState, err: unknown, limits: ExecutorLimits): DispatchResult {
  const explicitDispose = state.disposed;
  const rl = err instanceof ResourceLimitError ? err : undefined;
  const raw = formatUnknownError(err);
  const timeout = !explicitDispose && (rl?.timedOut === true || /interrupt|timed out/i.test(raw));
  const resource = rl !== undefined || isResourceMessage(raw);
  const label = timeout ? 'Dispatch timed out' : resource ? 'Dispatch exceeded a resource limit' : 'Dispatch failed';
  const detail = explicitDispose ? 'Executor disposed' : `${label}: ${raw}`;
  const errors: string[] = [];
  for (const e of dispatch.errors) pushError(errors, e);
  pushError(errors, detail);
  
  
  if (resource && !state.dead && !state.disposed) {
    state.fatal = cleanErrorText(timeout ? `Dispatch timed out: ${raw}` : `Dispatch exceeded a resource limit: ${raw}`);
    state.fatalTimeout = timeout;
    teardown(state);
  }
  const result = emptyResult(dispatch.requests.slice(), errors, timeout);
  result.responses = dispatch.exchanges.map((e) => ({ ...e, request: { ...e.request, ...(e.request.body !== undefined ? { body: e.request.body.slice(0, 256) } : {}) } }));
  result.prevented = false;
  void limits;
  return result;
}


export async function createFormExecutor(options: ExecutorOptions): Promise<FormExecutor> {
  
  const state: ExecutorState = {
    options: options ?? ({} as ExecutorOptions),
    execution: ((options && options.execution) ? options.execution : { elements: [], scripts: [], handlers: [], truncated: true }) as SiteExecutionLike,
    limits: resolveLimits(options?.limits),
    dead: false,
    disposed: false,
    fatalTimeout: false,
    eventsStarted: 0,
    queue: Promise.resolve(),
    deadline: Number.POSITIVE_INFINITY,
    pendingDeferreds: new Set(),
    disposeWaiters: new Set(),
  };
  if (!options || !options.execution || !Array.isArray(options.execution.elements) || !Array.isArray(options.execution.scripts) || !Array.isArray(options.execution.handlers)) {
    state.execution = { elements: [], scripts: [], handlers: [], truncated: true };
    state.fatal = 'Executor options.execution must include elements, scripts, and handlers arrays.';
  }

  const readyPromise = (async (): Promise<ReadyResult> => {
    if (state.fatal) return { errors: [state.fatal], fatal: state.fatal };
    try { return await initialize(state); }
    catch (err) { 
      const text = formatUnknownError(err);
      teardown(state);
      state.fatal = cleanErrorText(`${READY_FATAL_PREFIX}${text}`);
      state.fatalTimeout = /interrupt|timed out/i.test(text);
      return { errors: [state.fatal], fatal: state.fatal };
    }
  })();
  
  void readyPromise.catch(() => undefined);
  state.readyPromise = readyPromise;

  const dispatch = (key: string, type: 'submit' | 'input' | 'change' | 'click' | 'reset', dispatchOptions?: DispatchOptions): Promise<DispatchResult> => {
    const run = async (): Promise<DispatchResult> => {
      try {
        const ready = await readyPromise;
        if (state.disposed) return capDispatchResult(emptyResult([], ['Executor has been disposed.'], false), state.limits.maxOutputChars);
        if (ready.fatal || !contextLimitsActive(state)) {
          const err = ready.fatal ?? state.fatal ?? 'Executor context is unavailable.';
          return capDispatchResult(emptyResult([], [cleanErrorText(err)], state.fatalTimeout), state.limits.maxOutputChars);
        }
        if (typeof key !== 'string' || !key || key.length > 128) return capDispatchResult(emptyResult([], ['Dispatch key must be a non-empty element key string of at most 128 characters.'], false), state.limits.maxOutputChars);
        if (!['submit', 'input', 'change', 'click', 'reset'].includes(type)) return capDispatchResult(emptyResult([], [`Unsupported dispatch event type: ${cleanErrorText(String(type))}`], false), state.limits.maxOutputChars);
        if (state.eventsStarted >= state.limits.maxEvents) return capDispatchResult(emptyResult([], [`Dispatch event limit of ${state.limits.maxEvents} exceeded.`], false), state.limits.maxOutputChars);
        state.eventsStarted++;
        return await runDispatch(state, key, type, dispatchOptions);
      } catch (err) { 
        const text = formatUnknownError(err);
        if (!state.dead && !state.disposed) teardown(state);
        return capDispatchResult(emptyResult([], [cleanErrorText(`Dispatch failed: ${text}`)], /interrupt|timed out/i.test(text)), state.limits.maxOutputChars);
      }
    };
    const result = state.queue.then(run, run);
    state.queue = result.then(() => undefined, () => undefined);
    return result;
  };

  return {
    ready: readyPromise,
    dispatch,
    dispose: () => disposeState(state),
  };
}
