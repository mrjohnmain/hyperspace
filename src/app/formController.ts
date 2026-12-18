/**
 * Per-building form behaviour: state, native validation, isolated site-script handlers, and the
 * submission outcome a room should perform. The controller never navigates, paints or fetches by
 * itself; it reports effects to the app, which owns rooms/history and can decline unsafe ones.
 */
import type { FormBlock, FormControl, SiteModel, ValiditySnapshot } from '../site/model';
import type { FetchedPage } from '../site/loader';
import type { DispatchResult, DispatchOptions } from '../site/executor/types';
import { createFormRuntime, resetFormRuntime, successfulControls } from './formState';
import { validateNative, validationPatternJobs, type NativeFormValidation, type PatternEvaluator } from './formValidation';
import { sortFormInlineHandlers } from '../site/formBehaviour';
import type { FormInlineHandler } from '../site/model';

export interface SiteRequest {
  url: string;
  method: 'GET' | 'POST';
  enctype?: string;
  body?: { kind: 'form'; fields: { name: string; value: string }[] } | { kind: 'text'; text: string; contentType: string };
  context: 'form' | 'ajax';
  pageUrl: string;
  headers?: Record<string, string>;
}

export interface SiteResponse {
  status: number;
  ok: boolean;
  contentType: string;
  body: string;
  finalUrl: string;
  redirects: number;
  method: 'GET' | 'POST';
  personalized?: boolean;
}

export interface ExecutorLike {
  ready(): Promise<{ errors: string[]; fatal?: string }>;
  dispatch(key: string, type: 'submit' | 'input' | 'change' | 'click' | 'reset', options?: DispatchOptions): Promise<DispatchResult>;
  dispose(): void;
}

interface ScriptDispatchResult extends DispatchResult { elementMessage?: string; }

export interface FormControllerDeps {
  /** Repaints rooms showing these forms, after any state/status change. */
  repaint?: (formId: string) => void;
  /** Whether to try isolated site behaviour for this page. Defaults to inline/small cases. */
  executorFactory?: (execution: NonNullable<SiteModel['execution']>) => ExecutorLike;
  siteRequest?: (request: SiteRequest) => Promise<SiteResponse>;
  /** Called after validation succeeds, before site scripts/network. Return false to require another activation. App-owned. */
  confirmAction?: (form: FormBlock, action: string, submitter: FormControl | undefined) => boolean | Promise<boolean>;
  /** Injected for deterministic tests; defaults to real constraint validation. */
  validate?: typeof validateNative;
  patternLoader?: () => Promise<PatternModule>;
  patternLoadTimeoutMs?: number;
}

export interface PatternModule {
  evaluatePatternBatch: PatternEvaluator;
}

export type FormOutcome =
  | { kind: 'stay' }
  | { kind: 'navigate'; url: string; mode: 'push' | 'replace' }
  | { kind: 'enter-page'; page: FetchedPage; message?: string; context: 'full-page submission' | 'Ajax navigation' }
  | { kind: 'refresh'; url: string; formId: string; message?: string; status: 'success' | 'error'; values?: Record<string, { value: string | string[]; checked: boolean }> }
  | { kind: 'replace-page'; page: FetchedPage; message?: string };

interface ValidityRecord { validities: Record<string, ValiditySnapshot>; errors: Record<string, string>; }


const CAP_MESSAGE = 600;
const PATTERN_LOAD_TIMEOUT_MS = 5000;

function withPatternLoadTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Pattern validation could not be loaded in time.')), timeoutMs);
    promise.then((value) => {
      clearTimeout(timer);
      resolve(value);
    }, (error: unknown) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}
const CAP_ELEMENT_MESSAGE = 320;
const CAP_VALUE = 16384;

const collapse = (text: string, max = CAP_MESSAGE): string => text.replace(/\s+/g, ' ').trim().slice(0, max).trimEnd();

/** Plain text from site-script HTML, by removing tags rather than parsing them in our DOM. */
export function textFromHtml(html: string, max = CAP_ELEMENT_MESSAGE): string {
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
  return collapse(stripped, max);
}

function responseMessage(body: string, contentType: string, max = CAP_MESSAGE): string {
  const type = contentType.toLowerCase();
  if (type.includes('json')) {
    try {
      const data: unknown = JSON.parse(body);
      if (typeof data === 'string') return collapse(data, max);
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const obj = data as Record<string, unknown>;
        for (const key of ['message', 'error', 'detail', 'status', 'description', 'result', 'title']) {
          const value = obj[key];
          if (typeof value === 'string' && value.trim()) return collapse(value, max);
          if (typeof value === 'number' || typeof value === 'boolean') return collapse(String(value), max);
        }
        // Common cart shapes: report a count/total rather than dumping the whole object.
        for (const key of ['count', 'cart_count', 'cartCount', 'quantity', 'items']) {
          const value = obj[key];
          if (typeof value === 'number' || typeof value === 'string') return collapse(`${key}: ${value}`, max);
          if (Array.isArray(value)) return collapse(`${key}: ${value.length}`, max);
        }
      }
      if (Array.isArray(data)) return collapse(`The site returned ${data.length} item${data.length === 1 ? '' : 's'}.`, max);
    } catch {
      // Not actually JSON despite its type; fall through to text.
    }
  }
  return collapse(textFromHtml(body, max * 2), max);
}

function fullPageContent(type: string): boolean {
  const t = type.toLowerCase();
  return t.includes('html') || t.includes('xhtml') || t.includes('xml');
}

const TRUNCATED_NOTICE = 'This page is too large or complex for HyperSpace to run its site behaviour. Forms may work as ordinary browser forms, but the site’s scripts and custom validation code don’t run.';

function unavailableBehaviourMessage(action: 'submitted' | 'clicked' | 'reset' | 'changed'): string {
  const head = 'This page is too large or complex for HyperSpace to run this form’s site behaviour. ';
  if (action === 'changed') return `${head}The change is kept here, but its handler can’t run. Your entries are still on the form.`;
  const verb = action === 'submitted' ? 'submitted' : action === 'clicked' ? 'used' : 'reset';
  return `${head}It can’t be ${verb} here. Your entries are still on the form.`;
}

function modelHandlerDetection(form: FormBlock, model: SiteModel): FormInlineHandler[] {
  const found = new Map<string, FormInlineHandler>();
  const add = (handler: FormInlineHandler): void => { found.set(`${handler.event}\u0000${handler.element}\u0000${handler.scope}`, handler); };
  for (const handler of form.inlineHandlers ?? []) add(handler);
  const execution = model.execution;
  if (execution?.truncated) {
    const formKeys = new Set([form.key, form.id].filter((key): key is string => !!key));
    const controls = new Map(form.controls.flatMap((control) => [control.key, control.id].filter((key): key is string => !!key).map((key) => [key, control] as const)));
    const fieldsets = new Map(form.fieldsets.flatMap((fieldset) => [fieldset.key, fieldset.id].filter((key): key is string => !!key).map((key) => [key, fieldset] as const)));
    for (const handler of execution.handlers) {
      if (formKeys.has(handler.key)) { add({ event: handler.event, element: 'form', scope: 'form' }); continue; }
      const control = controls.get(handler.key);
      if (control) { add({ event: handler.event, element: control.tag, scope: 'control' }); continue; }
      if (fieldsets.has(handler.key)) add({ event: handler.event, element: 'fieldset', scope: 'fieldset' });
    }
  }
  return sortFormInlineHandlers(found);
}

function targetBehaviourUnavailable(form: FormBlock, model: SiteModel): boolean {
  return !!model.execution?.truncated && modelHandlerDetection(form, model).length > 0;
}

/** A small, deterministic behaviour policy: inline behaviour is in scope; sprawling external bundles are not. */
export function behaviourNeeded(model: SiteModel): boolean {
  const execution = model.execution;
  if (!execution || execution.truncated) return false;
  if (execution.handlers.length) return true;
  return execution.scripts.some((s) => !!s.code?.trim());
}

/** Whether a specific form has an inline handler for an event. */
function inlineHandler(model: SiteModel, form: FormBlock, control: FormControl | undefined, type: string): boolean {
  const handlers = model.execution?.handlers ?? [];
  const controlKey = control?.key ?? control?.id;
  return handlers.some((h) => h.event === type && (h.key === form.key || h.key === form.id || (controlKey && h.key === controlKey)));
}

export class FormController {
  readonly forms: Map<string, FormBlock>;
  private readonly model: SiteModel;
  private readonly deps: FormControllerDeps;
  private executor: ExecutorLike | null | undefined;
  private executorReady: Promise<{ errors: string[]; fatal?: string }> | undefined;
  private validities = new Map<string, ValidityRecord>();
  private submitting = new Set<string>();
  private scriptQueue: Promise<void> = Promise.resolve();
  private disposed = false;
  private patternEvaluator?: PatternEvaluator;
  private patternLoad?: Promise<PatternEvaluator>;

  constructor(model: SiteModel, deps: FormControllerDeps = {}) {
    this.model = model;
    this.deps = deps;
    this.forms = new Map(model.blocks.filter((b): b is FormBlock => b.kind === 'form').map((b) => [b.id, b]));
    for (const form of this.forms.values()) {
      form.runtime = createFormRuntime(form);
      if (model.execution?.truncated) form.runtime.message = TRUNCATED_NOTICE;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.executor?.dispose();
    this.executor = null;
    this.submitting.clear();
  }

  getForm(id: string): FormBlock | undefined { return this.forms.get(id); }
  getControl(form: FormBlock, id: string): FormControl | undefined { return form.controls.find((c) => c.id === id); }

  /** Room attention for a text control; the app owns the actual hidden DOM field/keyboard. */
  setFocus(formId: string, controlId: string | undefined, caret?: number, keyboard = false): void {
    const form = this.forms.get(formId); if (!form?.runtime) return;
    if (controlId === undefined) { form.runtime.focus = undefined; form.runtime.caret = undefined; form.runtime.keyboard = undefined; }
    else { form.runtime.focus = controlId; form.runtime.caret = caret; form.runtime.keyboard = keyboard || undefined; }
    this.deps.repaint?.(formId);
  }

  /** Discrete changes from a checkbox/radio/select. Text fields call setText, then commit on blur. */
  async changeControl(formId: string, controlId: string, kind: string, optionIndex?: number): Promise<void> {
    if (this.disposed) return;
    const form = this.forms.get(formId); const control = form && this.getControl(form, controlId); const state = form?.runtime?.controls[controlId];
    if (!form?.runtime || !control || !state) return;
    if (state.disabled || control.readOnly) return;
    if (isChoice(control)) {
      if (control.type === 'radio') {
        // A radio cannot be unselected by activating it; its group moves instead.
        if (!state.checked) {
          for (const other of form.controls) {
            if (other.name && other.name === control.name && other.type === 'radio') {
              const os = form.runtime.controls[other.id]; if (os) os.checked = false;
            }
          }
          state.checked = true;
        }
      } else state.checked = !state.checked;
    } else if (control.tag === 'select') {
      const options = control.options ?? [];
      if (kind === 'option' && optionIndex !== undefined) {
        const option = options[optionIndex]; if (!option || option.disabled) return;
        if (control.multiple) {
          const cur = Array.isArray(state.value) ? [...state.value] : [];
          const at = cur.indexOf(option.value);
          if (at >= 0) cur.splice(at, 1); else cur.push(option.value);
          state.value = options.filter((o) => cur.includes(o.value)).map((o) => o.value);
        } else state.value = [option.value];
      } else {
        // Long selects are cycled one choice at a time on the podium.
        const enabled = options.filter((o) => !o.disabled);
        if (!enabled.length) return;
        const cur = Array.isArray(state.value) ? state.value[0] : undefined;
        const at = enabled.findIndex((o) => o.value === cur);
        const next = enabled[(at + 1 + enabled.length) % enabled.length];
        if (control.multiple) state.value = [next.value]; else state.value = [next.value];
      }
    } else return;
    clearControlError(form.runtime, controlId);
    this.clearInteractionStatus(form);
    this.deps.repaint?.(formId);
    await this.scriptChange(form, control, 'change');
  }

  /**
   * A key from the podium's headset typing layer. Desktop fields use the browser's editing instead.
   * Returns 'submit' for Enter in a single-line control and 'done' when the layer is dismissed.
   */
  typeKey(formId: string, controlId: string, key: string): 'submit' | 'done' | undefined {
    if (this.disposed) return undefined;
    const form = this.forms.get(formId); const control = form && this.getControl(form, controlId); const state = form?.runtime?.controls[controlId];
    if (!form?.runtime || !control || !state || form.runtime.focus !== controlId || state.disabled || control.readOnly) return undefined;
    const runtime = form.runtime;
    const layer = runtime.keyboardLayer ?? 'letters';
    if (key === 'Shift') { runtime.keyboardLayer = layer === 'shift' ? 'letters' : 'shift'; this.deps.repaint?.(formId); return undefined; }
    if (key === 'Symbols') { runtime.keyboardLayer = layer === 'symbols' ? 'letters' : 'symbols'; this.deps.repaint?.(formId); return undefined; }
    if (key === 'Done') { runtime.keyboard = undefined; runtime.keyboardLayer = undefined; runtime.focus = undefined; runtime.caret = undefined; this.deps.repaint?.(formId); return 'done'; }
    if (key === 'Enter' && control.tag !== 'textarea') return 'submit';
    const value = typeof state.value === 'string' ? state.value : '';
    let caret = Math.max(0, Math.min(value.length, runtime.caret ?? value.length));
    let next = value;
    if (key === 'Backspace') {
      if (caret === 0) return undefined;
      const before = Array.from(value.slice(0, caret)); before.pop();
      const head = before.join('');
      next = head + value.slice(caret);
      caret = head.length;
    } else if (key === 'Clear') {
      if (!value) return undefined;
      next = ''; caret = 0;
    } else if (key === 'Left') {
      if (caret === 0) return undefined;
      const before = Array.from(value.slice(0, caret)); before.pop(); caret = before.join('').length;
      runtime.caret = caret; this.deps.repaint?.(formId); return undefined;
    } else if (key === 'Right') {
      if (caret === value.length) return undefined;
      const after = Array.from(value.slice(caret)); caret += after[0]?.length ?? 1;
      runtime.caret = caret; this.deps.repaint?.(formId); return undefined;
    } else {
      // Enter in a textarea is a line break, not the word "Enter" and not implicit submission.
      const insert = key === 'Space' ? ' ' : key === 'Enter' && control.tag === 'textarea' ? '\n' : key;
      if (control.maxLength !== undefined && value.length + insert.length > control.maxLength) return undefined;
      next = value.slice(0, caret) + insert + value.slice(caret);
      caret += insert.length;
      if (layer === 'shift') runtime.keyboardLayer = 'letters';
    }
    state.value = next.slice(0, CAP_VALUE);
    runtime.caret = Math.min(caret, state.value.length);
    clearControlError(runtime, controlId);
    this.clearInteractionStatus(form);
    this.deps.repaint?.(formId);
    return undefined;
  }

  /** Text editing updates state immediately and repaints; site handlers run on commit/blur, not per key. */
  setText(formId: string, controlId: string, value: string, caret?: number): void {
    if (this.disposed) return;
    const form = this.forms.get(formId); const control = form && this.getControl(form, controlId); const state = form?.runtime?.controls[controlId];
    if (!form?.runtime || !control || !state) return;
    // Read-only controls are successful but not user-editable.
    if (state.disabled || control.readOnly) return;
    state.value = value.slice(0, CAP_VALUE);
    form.runtime.caret = caret;
    clearControlError(form.runtime, controlId);
    this.clearInteractionStatus(form);
    this.deps.repaint?.(formId);
  }

  /** Text commit (blur/Enter): run change behaviour if the page has any for this control/form. */
  async commitText(formId: string, controlId: string): Promise<void> {
    const form = this.forms.get(formId); const control = form && this.getControl(form, controlId); if (!form || !control) return;
    await this.scriptChange(form, control, 'change');
  }

  /** Reset restores the form's initial state, after a cancelable reset handler when there is one. */
  async reset(formId: string, submitterId?: string): Promise<void> {
    const form = this.forms.get(formId); if (!form?.runtime || this.disposed) return;
    if (this.behaviourUnavailable(form, 'reset')) return;
    // A site reset handler can prevent resetting, like the native event. If its outcome
    // cannot be trusted, do not reset over the handler's possible veto.
    let prevented = false;
    try {
      prevented = await this.scriptReset(form, submitterId);
    } catch (error) {
      if (!this.disposed) this.failSubmit(form, this.BehaviourUnavailable(error), 'error');
      return;
    }
    if (this.disposed) return;
    if (prevented) { this.deps.repaint?.(formId); return; }
    resetFormRuntime(form, form.runtime);
    this.validities.delete(formId);
    form.runtime.status = 'idle'; form.runtime.message = 'Form reset.';
    this.deps.repaint?.(formId);
  }

  /** A plain <button type=button>. Nothing happens natively; only isolated site behaviour can act. */
  async clickButton(formId: string, controlId: string): Promise<FormOutcome> {
    const form = this.forms.get(formId); const control = form && this.getControl(form, controlId);
    if (!form?.runtime || !control || this.disposed) return { kind: 'stay' };
    // A disabled button cannot be clicked. Read-only is meaningful for text entry controls, not buttons,
    // but extracted pages may carry it through; do not let a read-only button act.
    if (control.disabled || form.runtime.controls[control.id]?.disabled || control.readOnly) return { kind: 'stay' };
    if (this.behaviourUnavailable(form, 'clicked')) return { kind: 'stay' };
    const result = await this.runScriptEvent(form, control, 'click', undefined);
    // A plain button has no browser submission of its own. Site behaviour may mutate state, navigate,
    // perform Ajax, or prevent the click; if it does none of those, the page simply stays as the handler left it.
    return result.kind === 'outcome' ? result.outcome : { kind: 'stay' };
  }

  /** Submit a form, either from its button or implicitly from a text control. */
  async submit(formId: string, submitterId?: string): Promise<FormOutcome> {
    if (this.disposed) return { kind: 'stay' };
    const form = this.forms.get(formId); if (!form?.runtime) return { kind: 'stay' };
    if (this.submitting.has(formId)) return { kind: 'stay' };
    const submitter = this.chooseSubmitter(form, submitterId);
    if (submitterId && !submitter) return { kind: 'stay' };
    if (submitter && (submitter.disabled || form.runtime.controls[submitter.id]?.disabled)) return { kind: 'stay' };
    const overrides = submitOverrides(submitter, this.model.url);
    if (overrides.error) return this.failSubmit(form, overrides.error, 'validation');
    // A submitter's formtarget/formmethod override the form's, in both directions. An empty string
    // is a legitimate form target (the current browsing context); anything else HyperSpace cannot
    // reproduce is rejected instead of being dropped.
    const target = overrides.target ?? form.target;
    if (target && !['_self', ''].includes(target.trim())) {
      return this.failSubmit(form, overrides.target !== undefined ? 'This button tries to open its answer somewhere HyperSpace can’t show.' : 'This form tries to open its answer somewhere HyperSpace can’t show.', 'validation');
    }
    const effectiveMethod = (overrides.method ?? form.method).trim().toLowerCase();
    if (effectiveMethod === 'dialog') return this.failSubmit(form, 'This form is for a dialog, which this browser can’t show.', 'validation');
    // Every submission is to an http(s) address HyperSpace can reach without embedded credentials.
    // Extraction normally marks an unusable form action unsupported, but this controller also serves
    // room-local FormBlocks, so do not let a script handler or POST body run against an unsafe action.
    const action = overrides.action ?? form.action;
    if (!submissionUrl(action)) return this.failSubmit(form, 'This form’s address can’t be used.', 'validation');
    if (form.unsupported?.length) return this.failSubmit(form, form.unsupported.join(' '), 'validation');

    this.submitting.add(formId);
    form.runtime.status = 'submitting'; form.runtime.message = undefined; form.runtime.errors = {};
    this.deps.repaint?.(formId);
    try {
      // Let any queued change handlers finish before the submission handler snapshots state.
      await this.scriptQueue.catch(() => undefined);
      if (this.disposed) return { kind: 'stay' };

      const noValidate = overrides.noValidate ?? form.noValidate;
      const native = await this.validationForSubmit(form, noValidate);
      if (native === null) return { kind: 'stay' };
      this.validities.set(formId, { validities: native.validities, errors: native.errors });
      // Unsafe pattern evaluation is just another failed native validation: report the field(s),
      // focus the first one, and do not run site behaviour or send anything.
      if (!native.valid) {
        form.runtime.errors = { ...native.errors };
        const first = form.controls.find((c) => native.errors[c.id]);
        if (first) form.runtime.focus = first.id;
        form.runtime.status = 'validation'; form.runtime.message = first ? native.errors[first.id] : Object.values(native.errors)[0];
        this.deps.repaint?.(formId);
        return { kind: 'stay' };
      }

      if (this.behaviourUnavailable(form, 'submitted')) return { kind: 'stay' };
      const effectiveAction = overrides.action ?? form.action;
      if (this.deps.confirmAction && !(await this.deps.confirmAction(form, effectiveAction, submitter))) {
        if (form.runtime!.status === 'submitting') {
          form.runtime!.status = 'idle';
          form.runtime!.message = undefined;
        }
        this.deps.repaint?.(form.id);
        return { kind: 'stay' };
      }

      // Site scripts come after successful native validation, as submit fires only then, and run
      // whether or not the form opts out of constraints. They may prevent submission or Ajax-handle it.
      const scriptOutcome = await this.runScriptEvent(form, submitter, 'submit', { native });
      if (scriptOutcome.kind !== 'native-submit') return scriptOutcome.outcome;

      return await this.nativeSubmit(form, submitter, overrides);
    } catch (error) {
      return this.failSubmit(form, submitFailureMessage(error), 'error', true);
    } finally {
      this.submitting.delete(formId);
    }
  }

  private async validationForSubmit(form: FormBlock, noValidate: boolean | undefined): Promise<NativeFormValidation | null> {
    const runtime = form.runtime!;
    const documentOption = typeof document === 'undefined' ? undefined : document;
    const options = { noValidate, document: documentOption };
    if (this.deps.validate) return this.deps.validate(form, runtime, options);
    const jobs = validationPatternJobs(form, runtime, options);
    let patternEvaluator: PatternEvaluator | undefined;
    if (jobs.length) {
      try {
        patternEvaluator = await this.loadPatternEvaluator();
      } catch {
        patternEvaluator = undefined;
      }
      if (this.disposed) return null;
    }
    return validateNative(form, runtime, patternEvaluator ? { ...options, patternEvaluator } : options);
  }

  private loadPatternEvaluator(): Promise<PatternEvaluator> {
    if (this.patternEvaluator) return Promise.resolve(this.patternEvaluator);
    if (this.patternLoad) return this.patternLoad;
    const loader = this.deps.patternLoader ?? (async (): Promise<PatternModule> => {
      const module = await import('./formPatterns');
      await module.ready();
      return module;
    });
    const configured = this.deps.patternLoadTimeoutMs;
    const timeoutMs = typeof configured === 'number' && Number.isFinite(configured) ? Math.max(0, configured) : PATTERN_LOAD_TIMEOUT_MS;
    const raw = Promise.resolve().then(() => loader());
    const pending = withPatternLoadTimeout(raw, timeoutMs).then((module): PatternEvaluator => {
      const evaluate = module?.evaluatePatternBatch;
      if (typeof evaluate !== 'function') throw new Error('Pattern validation module did not provide an evaluator.');
      return (jobs) => evaluate.call(module, jobs);
    });
    this.patternLoad = pending;
    pending.then((evaluator) => {
      if (this.patternLoad === pending) {
        this.patternEvaluator = evaluator;
        this.patternLoad = undefined;
      }
    }, () => {
      if (this.patternLoad === pending) this.patternLoad = undefined;
    });
    return pending;
  }

  /** Builds the executor if this page carries behaviour that could matter; shares it across forms/rooms. */
  private ensureExecutor(): ExecutorLike | null {
    if (this.executor !== undefined) return this.executor;
    const execution = this.model.execution;
    const factory = this.deps.executorFactory;
    if (!execution || !factory || !behaviourNeeded(this.model)) { this.executor = null; return null; }
    try {
      this.executor = factory(execution);
      this.executorReady = this.executor.ready();
      // Avoid an unhandled rejection while nobody is submitting yet; submit awaits it itself.
      this.executorReady.catch(() => undefined);
      return this.executor;
    } catch (error) {
      console.warn('Form behaviour could not be started:', error);
      this.executor = null;
      return null;
    }
  }

  private async scriptReset(form: FormBlock, submitterId?: string): Promise<boolean> {
    if (!behaviourNeeded(this.model)) return false;
    const executor = this.ensureExecutor(); if (!executor) return this.customUnavailable(form);
    await this.readyExecutor(executor);
    if (this.disposed) return true;
    const control = submitterId ? this.getControl(form, submitterId) : undefined;
    const result = await this.dispatch(executor, form, control, 'reset', undefined, true, 400);
    if (this.disposed) return true;
    if (!result) return this.customUnavailable(form);
    this.applyMutations(form, result);
    // Reset shares submit's fail-closed rule: a handler that timed out, or errored without
    // preventing/responding, may or may not have vetoed the reset. Keep the live state instead of
    // guessing that a native reset is safe. A handler that did prevent remains authoritative, even
    // if it also reported errors.
    if (result.timedOut) {
      this.failSubmit(form, 'This form’s site behaviour took too long to answer.', 'error', true);
      return true;
    }
    if (result.errors.length && !result.prevented && !result.responses?.length) {
      this.failSubmit(form, cleanExecutorError(result.errors[0]), 'error', hasRequests(result));
      return true;
    }
    return result.prevented || result.detail === false;
  }

  /** Input/change behaviour, queued so fast typing/clicking cannot interleave one worker context. */
  private async scriptChange(form: FormBlock, control: FormControl, type: 'input' | 'change'): Promise<void> {
    if (this.behaviourUnavailable(form, 'changed')) return;
    if (!behaviourNeeded(this.model) || (!inlineHandler(this.model, form, control, type) && !inlineHandler(this.model, form, undefined, type))) return;
    const executor = this.ensureExecutor(); if (!executor) return;
    const run = async () => {
      if (this.disposed) return;
      try {
        await this.readyExecutor(executor);
        const result = await this.dispatch(executor, form, control, type, undefined, false, 400);
        if (this.disposed) return;
        if (!result) {
          form.runtime!.status = 'error'; form.runtime!.message = 'This form’s site behaviour could not be run safely.';
          this.deps.repaint?.(form.id);
          return;
        }
        this.applyMutations(form, result);
        if (result.timedOut) {
          form.runtime!.status = 'error'; form.runtime!.message = 'This form’s site behaviour took too long to answer.';
        } else if (result.errors.length) { form.runtime!.status = 'error'; form.runtime!.message = cleanExecutorError(result.errors[0]); }
        this.deps.repaint?.(form.id);
      } catch (error) {
        if (!this.disposed) { form.runtime!.status = 'error'; form.runtime!.message = cleanExecutorError(error instanceof Error ? error.message : String(error)); this.deps.repaint?.(form.id); }
      }
    };
    this.scriptQueue = this.scriptQueue.then(run, run);
    await this.scriptQueue;
  }

  /**
   * Runs submit/click behaviour, if any. Returns {kind:'native-submit'} when the room should carry on
   * with the browser's own submission, otherwise the outcome to perform.
   */
  private async runScriptEvent(
    form: FormBlock,
    control: FormControl | undefined,
    type: 'submit' | 'click',
    native: { native: Awaited<ReturnType<typeof validateNative>> } | undefined,
  ): Promise<{ kind: 'native-submit' } | { kind: 'outcome'; outcome: FormOutcome }> {
    if (!behaviourNeeded(this.model)) return { kind: 'native-submit' };
    const executor = this.ensureExecutor();
    if (!executor) return { kind: 'outcome', outcome: this.failSubmit(form, 'This form’s site behaviour could not be run safely.', 'error') };
    try {
      await this.readyExecutor(executor);
    } catch (error) {
      return { kind: 'outcome', outcome: this.failSubmit(form, this.BehaviourUnavailable(error), 'error') };
    }
    const result = await this.dispatch(executor, form, control, type, native?.native.validities, true, this.eventTimeout(form, control, type));
    if (!result) return { kind: 'outcome', outcome: this.failSubmit(form, 'This form’s site behaviour could not be run safely.', 'error') };
    this.applyMutations(form, result);
    if (result.timedOut) return { kind: 'outcome', outcome: this.failSubmit(form, 'This form’s site behaviour took too long to answer.', 'error', true) };
    // Script errors are only fatal to submission when the form actually has custom behaviour.
    if (result.errors.length && !result.prevented && !result.responses?.length) {
      return { kind: 'outcome', outcome: this.failSubmit(form, cleanExecutorError(result.errors[0]), 'error', hasRequests(result)) };
    }
    if (result.navigation) {
      const navigation = safeNavigation(result.navigation, this.model.url);
      if (!navigation) return { kind: 'outcome', outcome: this.failSubmit(form, 'This form tried to send you somewhere HyperSpace can’t go.', 'error') };
      form.runtime!.status = 'success'; form.runtime!.message = 'The site asked to go to another page.';
      this.deps.repaint?.(form.id);
      return { kind: 'outcome', outcome: { kind: 'navigate', url: navigation, mode: 'push' } };
    }
    if (result.responses?.length) {
      return { kind: 'outcome', outcome: this.ajaxOutcome(form, result) };
    }
    if (result.prevented || result.detail === false) {
      const custom = Object.values(form.runtime!.errors)[0] ?? result.elementMessage;
      if (custom) {
        form.runtime!.status = 'client'; form.runtime!.message = custom;
      } else {
        form.runtime!.status = 'client'; form.runtime!.message = 'The site’s form handler stopped submission without giving a reason.';
      }
      this.deps.repaint?.(form.id);
      return { kind: 'outcome', outcome: { kind: 'stay' } };
    }
    return { kind: 'native-submit' };
  }

  private BehaviourUnavailable(error: unknown): string {
    return `This form’s site behaviour could not be run safely${error instanceof Error && error.message ? `: ${collapse(error.message, 160)}` : ''}.`;
  }

  /** A submit that could not be executed because custom behaviour is required, as opposed to absent. */
  private customUnavailable(form: FormBlock): boolean {
    // Used only by reset/change: block the reset when behaviour is required but unavailable.
    form.runtime!.status = 'error'; form.runtime!.message = 'This form’s site behaviour could not be run safely.';
    return true;
  }

  private clearInteractionStatus(form: FormBlock): void {
    if (!form.runtime) return;
    form.runtime.status = 'idle';
    form.runtime.message = this.model.execution?.truncated ? TRUNCATED_NOTICE : undefined;
  }

  private behaviourUnavailable(form: FormBlock, action: 'submitted' | 'clicked' | 'reset' | 'changed'): boolean {
    if (!targetBehaviourUnavailable(form, this.model)) return false;
    if (form.runtime) {
      form.runtime.status = 'error';
      form.runtime.message = unavailableBehaviourMessage(action);
      this.deps.repaint?.(form.id);
    }
    return true;
  }

  /**
   * A clock budget for one handler. Synchronous validation should answer at once; only a handler that
   * might reach for the network needs room to wait. This shortens how long a runaway handler ties up
   * its worker, but is not what makes it safe: the executor's memory/interrupt/termination does that.
   * External code is assumed capable of network whatever it contains, because we have not read it here.
   */
  private eventTimeout(_form: FormBlock, _control: FormControl | undefined, type: 'submit' | 'click'): number {
    const execution = this.model.execution;
    if (!execution) return 750;
    if (execution.scripts.some((script) => script.src && !script.code)) return 15_000;
    const handlerText = execution.handlers.filter((h) => h.event === type || h.event === 'submit' || h.event === 'click').map((h) => h.code).join('\n');
    const scriptText = execution.scripts.map((script) => script.code ?? '').join('\n');
    return /\b(fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/.test(`${handlerText}\n${scriptText}`) ? 15_000 : 750;
  }

  private async readyExecutor(executor: ExecutorLike): Promise<void> {
    if (!this.executorReady) this.executorReady = executor.ready();
    const ready = await this.executorReady;
    if (this.disposed) throw new Error('The page has been left');
    if (ready.fatal) throw new Error(ready.fatal);
  }

  private async dispatch(
    executor: ExecutorLike,
    form: FormBlock,
    control: FormControl | undefined,
    type: 'submit' | 'click' | 'reset' | 'input' | 'change',
    validities?: Record<string, ValiditySnapshot>,
    allowNetwork = false,
    timeoutMs = 1500,
  ): Promise<ScriptDispatchResult | null> {
    const key = form.key ?? form.id;
    const controls = runtimeControls(form, validities ?? this.validities.get(form.id)?.validities);
    try {
      return await executor.dispatch(key, type, {
        controls,
        ...(control ? { submitter: control.key ?? control.id } : {}),
        allowNetwork,
        timeoutMs,
      }) as ScriptDispatchResult;
    } catch {
      return null;
    }
  }

  private applyMutations(form: FormBlock, result: ScriptDispatchResult): void {
    const runtime = form.runtime; if (!runtime) return;
    for (const [key, mutation] of Object.entries(result.controlMutations)) {
      const control = form.controls.find((c) => (c.key ?? c.id) === key || c.id === key); if (!control) continue;
      const state = runtime.controls[control.id]; if (!state) continue;
      const value = mutation.value;
      if (control.tag === 'select') {
        const allowed = new Set((control.options ?? []).map((o) => o.value));
        if (Array.isArray(value)) state.value = value.filter((v) => allowed.has(v));
        else if (typeof value === 'string') state.value = allowed.has(value) ? [value] : [];
      } else if (typeof value === 'string') state.value = value.slice(0, CAP_VALUE);
      else if (Array.isArray(value) && !control.tag) state.value = value.slice(0, 16);
      if (typeof mutation.checked === 'boolean') {
        if (control.type === 'radio' && mutation.checked) {
          for (const other of form.controls) if (other.name && other.name === control.name && other.type === 'radio') { const os = runtime.controls[other.id]; if (os) os.checked = false; }
        }
        state.checked = mutation.checked;
      }
      if (typeof mutation.disabled === 'boolean') state.disabled = mutation.disabled;
      if (typeof mutation.customValidity === 'string') {
        const previous = state.customValidity;
        const next = mutation.customValidity.slice(0, 1024);
        state.customValidity = next;
        if (next) runtime.errors[control.id] = next;
        // A handler that clears custom validity releases the error it previously imposed. Do not
        // erase an unrelated element-reporting message that happens to occupy the same slot.
        else if (runtime.errors[control.id] === previous || !runtime.errors[control.id]) delete runtime.errors[control.id];
      }
      if (mutation.validity && !mutation.validity.valid && mutation.customValidity && state.customValidity) {
        runtime.errors[control.id] = state.customValidity;
      }
    }
    // Element text changes from a validation handler are shown as messages, never rendered as HTML.
    const messages: string[] = [];
    const execElements = this.model.execution?.elements ?? [];
    const byKey = new Map(execElements.map((el) => [el.key, el]));
    for (const [key, mutation] of Object.entries(result.elementMutations)) {
      const raw = typeof mutation.textContent === 'string' ? mutation.textContent : typeof mutation.innerHTML === 'string' ? mutation.innerHTML : '';
      const text = textFromHtml(raw); if (!text) continue;
      const el = byKey.get(key);
      const attrs = el?.attributes ?? {};
      const haystack = `${attrs.id ?? ''} ${attrs.class ?? ''} ${attrs.name ?? ''}`.toLowerCase();
      const match = form.controls.find((c) => {
        const name = (c.name ?? '').toLowerCase(); const pid = byKey.get(c.key ?? c.id)?.attributes.id?.toLowerCase() ?? '';
        return (name && haystack.includes(name)) || (pid && haystack.includes(pid));
      });
      if (match) runtime.errors[match.id] = text;
      else messages.push(text);
    }
    if (messages.length) {
      result.elementMessage = collapse(messages.join(' '), CAP_MESSAGE);
      runtime.message = result.elementMessage;
    }
  }

  /** Native or browser-equivalent submission, once scripts have not prevented it. */
  private async nativeSubmit(form: FormBlock, submitter: FormControl | undefined, overrides: Overrides): Promise<FormOutcome> {
    const action = overrides.action ?? form.action;
    const method = (overrides.method ?? form.method).toLowerCase() as 'get' | 'post';
    const enctype = (overrides.enctype ?? form.enctype).toLowerCase();
    // submit() has already rejected unsafe actions; nativeSubmit still re-checks at its boundary.
    // A successful checkbox/radio submits its current value, not the value attribute captured at
    // extraction time. Site scripts can change that value through the control's value IDL, which the
    // runtime keeps separately from the static model; feed it back to successful-control selection without
    // mutating the page model shared with other rooms.
    const submissionForm = submissionValueOverrides(form);
    const successful = successfulControls(submissionForm, form.runtime!, submitter?.id).map(({ name, value }) => ({ name, value }));
    if (method === 'get') {
      const url = submissionGetUrl(action, successful);
      if (!url) return this.failSubmit(form, 'This form’s address can’t be used.', 'validation');
      form.runtime!.status = 'success'; form.runtime!.message = 'Loading results…';
      this.deps.repaint?.(form.id);
      return { kind: 'navigate', url, mode: 'push' };
    }
    if (!this.deps.siteRequest) return this.failSubmit(form, 'This browser can’t send forms yet.', 'error');
    let response: SiteResponse;
    try {
      response = await this.deps.siteRequest({
        url: action,
        method: 'POST',
        enctype,
        body: { kind: 'form', fields: successful },
        context: 'form',
        pageUrl: this.model.url,
      });
    } catch (error) {
      return this.failSubmit(form, submitFailureMessage(error), 'error', true);
    }
    if (response.status === 204 || (response.status >= 200 && response.status < 300 && !response.body.trim() && !fullPageContent(response.contentType))) {
      const message = 'The site accepted the form.';
      form.runtime!.status = 'success'; form.runtime!.message = message;
      this.deps.repaint?.(form.id);
      // No page came back, so the safest way to show the basket/state change is to read the page again.
      return { kind: 'refresh', url: this.model.url, formId: form.id, message, status: 'success', values: valuesSnapshot(form) };
    }
    form.runtime!.status = 'success'; form.runtime!.message = 'The site answered.';
    this.deps.repaint?.(form.id);
    return { kind: 'enter-page', page: { body: response.body, contentType: response.contentType, finalUrl: response.finalUrl, ok: response.ok, status: response.status, ...(response.personalized ? { personalized: true } : {}) }, context: 'full-page submission' };
  }

  /** AJAX handling after the site prevented the browser’s default. */
  private ajaxOutcome(form: FormBlock, result: ScriptDispatchResult): FormOutcome {
    const responses = result.responses ?? [];
    const last = responses[responses.length - 1];
    const message = collapse(result.elementMessage ?? responseMessage(last?.response?.body ?? '', last?.response?.headers['content-type'] ?? last?.response?.headers['Content-Type'] ?? '') ?? '', CAP_MESSAGE);
    const failed = result.errors.length && !last?.response;
    if (failed) return this.failSubmit(form, cleanExecutorError(result.errors[0]), 'error', responses.some((r) => r.request.method === 'POST'));
    if (!last?.response) return this.failSubmit(form, result.errors[0] ? cleanExecutorError(result.errors[0]) : 'The site didn’t answer the form.', 'error', responses.some((r) => r.request.method === 'POST'));
    const status = last.response.status;
    if (!(status >= 200 && status < 300)) {
      const text = message || `The site answered with ${status}.`;
      return this.failSubmit(form, text, 'error', last.request.method === 'POST' && status >= 500);
    }
    // Successful site behaviour: stay, show what it said, but a POST may have changed server state.
    // Refresh the current page so the room does not keep showing stale baskets/counts, whether the
    // handler ran from submission or from a plain button click.
    form.runtime!.status = 'success';
    form.runtime!.message = message || 'The site accepted the request.';
    this.deps.repaint?.(form.id);
    const mutated = responses.some((r) => r.request.method === 'POST');
    const getTarget = last.request.method === 'GET' ? last.request.url : undefined;
    const getType = (last.response.headers['content-type'] ?? last.response.headers['Content-Type'] ?? '').toLowerCase();
    if (!mutated && getTarget && fullPageContent(getType) && last.response.body && getTarget !== this.model.url && /<html[\s>]|<body[\s>]|<!doctype/i.test(last.response.body)) {
      return { kind: 'replace-page', page: { body: last.response.body, contentType: getType || 'text/html', finalUrl: last.response.url || getTarget, ok: true, status }, message: form.runtime!.message };
    }
    if (mutated) {
      return { kind: 'refresh', url: this.model.url, formId: form.id, message: form.runtime!.message, status: 'success', values: valuesSnapshot(form) };
    }
    return { kind: 'stay' };
  }

  private chooseSubmitter(form: FormBlock, submitterId?: string): FormControl | undefined {
    if (submitterId) return form.controls.find((c) => c.id === submitterId && c.buttonType === 'submit' && !c.disabled && !form.runtime?.controls[c.id]?.disabled);
    return form.defaultSubmitter ? form.controls.find((c) => c.id === form.defaultSubmitter && !c.disabled && !form.runtime?.controls[c.id]?.disabled) : undefined;
  }

  private failSubmit(form: FormBlock, message: string, status: 'validation' | 'error', indeterminate = false): FormOutcome {
    if (form.runtime) {
      form.runtime.status = status;
      form.runtime.message = indeterminate ? `${message} The request may have reached the site; check the page before trying again.` : message;
      this.deps.repaint?.(form.id);
    }
    return { kind: 'stay' };
  }

  /** Exact native browser GET semantics: the action’s query is replaced, not merged. */
  // function declaration at bottom for testing
}

interface Overrides { action?: string; method?: string; enctype?: string; noValidate?: boolean; target?: string; error?: string; }

function submissionUrl(action: string): URL | null {
  try {
    const url = new URL(action);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    return url;
  } catch {
    return null;
  }
}

export function submissionGetUrl(action: string, fields: { name: string; value: string }[]): string | null {
  const url = submissionUrl(action);
  if (!url) return null;
  url.search = new URLSearchParams(fields.map(({ name, value }) => [name, value])).toString();
  return url.href;
}

function submitOverrides(submitter: FormControl | undefined, pageUrl: string): Overrides {
  const out: Overrides = {};
  if (!submitter) return out;
  if (submitter.formAction !== undefined) {
    if (!submitter.formAction) return { error: 'This button’s form address can’t be used.' };
    try {
      const url = new URL(submitter.formAction, pageUrl);
      if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return { error: 'This button’s form address can’t be used.' };
      out.action = url.href;
    } catch { return { error: 'This button’s form address can’t be used.' }; }
  }
  if (submitter.formMethod) {
    const m = submitter.formMethod.trim().toLowerCase();
    if (!['get', 'post', 'dialog'].includes(m)) return { error: 'This button’s form method can’t be used.' };
    out.method = m;
  }
  if (submitter.formEnctype) {
    const e = submitter.formEnctype.trim().toLowerCase();
    if (!['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'].includes(e)) return { error: 'This button’s form encoding can’t be used.' };
    out.enctype = e;
  }
  if (submitter.formNoValidate) out.noValidate = true;
  if (submitter.formTarget) out.target = submitter.formTarget;
  return out;
}

function isChoice(control: FormControl): boolean { return control.type === 'checkbox' || control.type === 'radio'; }

function clearControlError(runtime: FormBlock['runtime'], controlId: string): void {
  if (!runtime) return;
  delete runtime.errors[controlId];
  runtime.controls[controlId]!.customValidity = '';
}

function runtimeControls(form: FormBlock, validities?: Record<string, ValiditySnapshot>): Record<string, { value?: string | string[]; checked?: boolean; disabled?: boolean; customValidity?: string; validity?: ValiditySnapshot }> {
  const out: Record<string, { value?: string | string[]; checked?: boolean; disabled?: boolean; customValidity?: string; validity?: ValiditySnapshot }> = {};
  for (const control of form.controls) {
    const state = form.runtime?.controls[control.id]; if (!state) continue;
    const key = control.key ?? control.id;
    out[key] = {
      value: control.tag === 'select' || Array.isArray(state.value) ? (Array.isArray(state.value) ? state.value : [state.value]) : state.value,
      ...(isChoice(control) ? { checked: state.checked } : {}),
      disabled: state.disabled,
      customValidity: state.customValidity,
      ...(validities?.[control.id] ? { validity: validities[control.id] } : state.validity ? { validity: state.validity } : {}),
    };
  }
  return out;
}

function submissionValueOverrides(form: FormBlock): FormBlock {
  const runtime = form.runtime;
  if (!runtime) return form;
  let changed = false;
  const controls = form.controls.map((control) => {
    if (control.tag !== 'input' || (control.type !== 'checkbox' && control.type !== 'radio')) return control;
    const state = runtime.controls[control.id];
    if (typeof state?.value !== 'string' || state.value === control.value) return control;
    changed = true;
    return { ...control, value: state.value };
  });
  return changed ? { ...form, controls } : form;
}

function valuesSnapshot(form: FormBlock): Record<string, { value: string | string[]; checked: boolean }> {
  const out: Record<string, { value: string | string[]; checked: boolean }> = {};
  for (const [id, state] of Object.entries(form.runtime?.controls ?? {})) out[id] = { value: Array.isArray(state.value) ? [...state.value] : state.value, checked: state.checked };
  return out;
}

function safeNavigation(raw: string, pageUrl: string): string | null {
  try {
    const url = new URL(raw, pageUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    return url.href;
  } catch { return null; }
}

function submitFailureMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (/timed out|timeout|abort|deadline|took too long/i.test(raw)) return 'The form took too long to send.';
  if (/too large|413/i.test(raw)) return 'The form is too large to send.';
  if (/429|rate|throttle|too many/i.test(raw)) return 'The site is busy; too many requests. Try again in a moment.';
  if (/403|private|not allowed/i.test(raw)) return 'That address can’t be used from here.';
  if (/502|503|504|reach|failed|network|fetch/i.test(raw)) return 'The site could not be reached.';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 240) || 'The form could not be sent.';
}

function cleanExecutorError(raw: string): string {
  const text = collapse(raw.replace(/^(Dispatch (timed out|exceeded a resource limit|failed)|Network request( to [^:]*)? failed):?\s*/i, ''), 240);
  return text || 'This form’s site behaviour could not be run.';
}

function hasRequests(result: DispatchResult): boolean { return !!result.requests.length || !!result.responses?.length; }
