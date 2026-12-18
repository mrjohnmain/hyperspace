import { newQuickJSWASMModule } from 'quickjs-emscripten';
import RELEASE_SYNC from '@jitl/quickjs-wasmfile-release-sync';
import type { QuickJSWASMModule, QuickJSRuntime, QuickJSContext, QuickJSHandle } from 'quickjs-emscripten';
import { nowMs } from './formState.ts';
import type { PatternJob, PatternValidationResult } from './formValidation.ts';

const DEFAULT_PATTERN_DEADLINE_MS = 60;
const MAX_PATTERN_DEADLINE_MS = 1000;
const BATCH_PATTERN_DEADLINE_MS = 150;
const PATTERN_MEMORY_BYTES = 8 * 1024 * 1024;
const PATTERN_STACK_BYTES = 256 * 1024;

let quickJS: QuickJSWASMModule | undefined;
let readyPromise: Promise<void> | undefined;

export function ready(): Promise<void> {
  if (quickJS) return Promise.resolve();
  if (!readyPromise) {
    const pending = newQuickJSWASMModule(RELEASE_SYNC).then((module) => {
      quickJS = module;
      if (readyPromise === pending) readyPromise = undefined;
      return undefined;
    }, (error: unknown) => {
      if (readyPromise === pending) readyPromise = undefined;
      throw error;
    });
    readyPromise = pending;
  }
  return readyPromise;
}

function patternDeadline(deadlineMs?: number): number {
  if (deadlineMs === undefined || !Number.isFinite(deadlineMs)) return DEFAULT_PATTERN_DEADLINE_MS;
  return Math.min(MAX_PATTERN_DEADLINE_MS, Math.max(0, deadlineMs));
}

export function validatePattern(
  pattern: string,
  value: string,
  deadlineMs?: number,
): PatternValidationResult {
  return evaluatePattern(pattern, value, patternDeadline(deadlineMs));
}

function isRegexQuantifier(char: string | undefined): boolean {
  return char === '*' || char === '+' || char === '?' || char === '{';
}

function patternHasNestedQuantifier(pattern: string): boolean {
  const groups: Array<{ hasQuantifier: boolean }> = [];
  let inClass = false;
  for (let index = 0; index < pattern.length; index++) {
    const char = pattern[index];
    if (char === '\\') {
      index++;
      continue;
    }
    if (inClass) {
      if (char === ']') inClass = false;
      continue;
    }
    if (char === '[') {
      inClass = true;
      continue;
    }
    if (char === '(') {
      groups.push({ hasQuantifier: false });
      if (pattern[index + 1] === '?') {
        let next = index + 2;
        if (pattern[next] === '<') {
          if (pattern[next + 1] === '=' || pattern[next + 1] === '!') next += 2;
          else {
            const close = pattern.indexOf('>', next + 1);
            next = close < 0 ? pattern.length : close + 1;
          }
        } else if (pattern[next] === ':' || pattern[next] === '=' || pattern[next] === '!') {
          next += 1;
        }
        index = next - 1;
      }
      continue;
    }
    if (char === ')') {
      const group = groups.pop();
      if (group?.hasQuantifier && isRegexQuantifier(pattern[index + 1])) return true;
      continue;
    }
    if (isRegexQuantifier(char) && groups.length) {
      for (const group of groups) group.hasQuantifier = true;
    }
  }
  return false;
}

function evaluatePattern(pattern: string, value: string, budgetMs: number): PatternValidationResult {
  if (!quickJS) return { status: 'unsafe', valid: false };
  if (typeof pattern !== 'string' || typeof value !== 'string') return { status: 'unsafe', valid: false };
  const risky = patternHasNestedQuantifier(pattern);
  let runtime: QuickJSRuntime | undefined;
  let context: QuickJSContext | undefined;
  let patternHandle: QuickJSHandle | undefined;
  let valueHandle: QuickJSHandle | undefined;
  const started = nowMs();
  const deadline = started + Math.max(0, budgetMs);
  try {
    runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(PATTERN_MEMORY_BYTES);
    runtime.setMaxStackSize(PATTERN_STACK_BYTES);
    runtime.setInterruptHandler(() => nowMs() >= deadline);
    context = runtime.newContext();
    patternHandle = context.newString(`^(?:${pattern})$`);
    valueHandle = context.newString(value);
    context.setProp(context.global, '__hyperspacePattern', patternHandle);
    context.setProp(context.global, '__hyperspaceValue', valueHandle);
    patternHandle.dispose();
    patternHandle = undefined;
    valueHandle.dispose();
    valueHandle = undefined;
    if (nowMs() >= deadline && budgetMs <= 0) return { status: 'unsafe', valid: false };
    const result = context.evalCode(
      `(function () {
        try {
          var re = new RegExp(__hyperspacePattern, 'v');
          if (${risky ? 'true' : 'false'}) return 2;
          return re.test(__hyperspaceValue) ? 1 : 0;
        } catch (e) {
          if (e && e.name === 'SyntaxError') return -1;
          throw e;
        }
      })()`,
      'hyperspace-pattern.js',
      { type: 'global' },
    );
    if (result.error) {
      result.error.dispose();
      return { status: 'unsafe', valid: false };
    }
    let code: unknown;
    try {
      code = context.dump(result.value) as unknown;
    } finally {
      result.value.dispose();
    }
    if (budgetMs >= 0 && nowMs() > deadline) return { status: 'unsafe', valid: false };
    if (code === -1) return { status: 'invalid-pattern', valid: true };
    if (code === 2) return { status: 'unsafe', valid: false };
    if (code === 0) return { status: 'ok', valid: false };
    if (code === 1) return { status: 'ok', valid: true };
    return { status: 'unsafe', valid: false };
  } catch {
    return { status: 'unsafe', valid: false };
  } finally {
    if (patternHandle) {
      try { patternHandle.dispose(); } catch { }
    }
    if (valueHandle) {
      try { valueHandle.dispose(); } catch { }
    }
    if (context) {
      try { if (context.alive) context.dispose(); } catch { }
    }
    if (runtime) {
      try { if (runtime.alive) runtime.dispose(); } catch { }
    }
  }
}

export function evaluatePatternBatch(jobs: readonly PatternJob[]): Map<string, PatternValidationResult> {
  const results = new Map<string, PatternValidationResult>();
  if (!jobs.length) return results;
  const started = nowMs();
  const batchDeadline = started + BATCH_PATTERN_DEADLINE_MS;
  for (const job of jobs) {
    const remaining = batchDeadline - nowMs();
    if (remaining <= 0) {
      results.set(job.key, { status: 'unsafe', valid: false });
      continue;
    }
    const budget = Math.min(DEFAULT_PATTERN_DEADLINE_MS, remaining);
    results.set(job.key, evaluatePattern(job.pattern, job.value, budget));
  }
  return results;
}
