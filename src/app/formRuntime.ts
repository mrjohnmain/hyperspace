import {
  validateNative as validateNativePure,
  type NativeValidationOptions,
  type NativeFormValidation,
} from './formValidation.ts';
import { evaluatePatternBatch } from './formPatterns.ts';

export { createFormRuntime, resetFormRuntime, successfulControls } from './formState.ts';
export { ready, validatePattern } from './formPatterns.ts';
export type {
  NativeFormValidation,
  NativeValidationOptions,
  PatternEvaluator,
  PatternJob,
  PatternValidationResult,
} from './formValidation.ts';

export function validateNative(
  block: Parameters<typeof validateNativePure>[0],
  runtime: Parameters<typeof validateNativePure>[1],
  options?: NativeValidationOptions,
): NativeFormValidation {
  return validateNativePure(block, runtime, { ...options, patternEvaluator: evaluatePatternBatch });
}
