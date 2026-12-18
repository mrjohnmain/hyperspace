







import type { SiteExecution } from '../model';


export interface ControlInputState {
  
  value?: string | string[];
  checked?: boolean;
  disabled?: boolean;
  
  customValidity?: string;
  
  validity?: {
    valid: boolean;
    valueMissing?: boolean;
    typeMismatch?: boolean;
    patternMismatch?: boolean;
    tooLong?: boolean;
    tooShort?: boolean;
    rangeUnderflow?: boolean;
    rangeOverflow?: boolean;
    stepMismatch?: boolean;
    badInput?: boolean;
  };
}


export interface NetworkRequest {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
}


export interface NetworkResponse {
  status: number;
  ok: boolean;
  url: string;
  headers: Record<string, string>;
  body: string;
}


export interface ExecutorLimits {
  
  memoryBytes: number;
  
  stackBytes: number;
  
  interruptMs: number;
  
  registrationMs: number;
  
  eventMs: number;
  
  maxOutputChars: number;
  
  maxEvents: number;
  
  maxRequests: number;
  
  maxRequestBodyChars: number;
  
  maxResponseChars: number;
  
  maxScriptBytes: number;
}


export interface ExecutorOptions {
  
  execution: SiteExecution;
  



  scripts?: string[];
  
  fetchScript?: (src: string) => Promise<string>;
  


  allowScript?: (script: { src?: string; inline: boolean; bytes: number }) => boolean;
  /** Page URL for resolving fetch/XHR addresses written relative to it. */
  baseUrl?: string;
  
  limits?: Partial<ExecutorLimits>;
}


export interface DispatchOptions {
  /** This dispatch's wall-clock budget, including network waits, in milliseconds. */
  timeoutMs?: number;
  
  controls?: Record<string, ControlInputState>;
  
  submitter?: string;
  
  network?: (req: NetworkRequest) => Promise<NetworkResponse>;
  
  allowNetwork?: boolean;
}


export interface ElementMutation {
  textContent?: string;
  innerHTML?: string;
  className?: string;
  hidden?: boolean;
  style?: Record<string, string>;
}


export interface ControlMutation extends ControlInputState {
  value?: string | string[];
}


export interface NetworkExchange {
  request: NetworkRequest;
  /** Present when the guarded request produced a response, even one with an error status. */
  response?: NetworkResponse;
  /** Present when no response reached the handler. */
  error?: string;
}

export interface DispatchResult {
  
  prevented: boolean;
  
  detail?: unknown;
  
  controlMutations: Record<string, ControlMutation>;
  
  elementMutations: Record<string, ElementMutation>;
  
  navigation?: string;
  
  requests: NetworkRequest[];
  
  /** The guarded requests and what reached the handler. */
  responses?: NetworkExchange[];
  
  errors: string[];
  
  timedOut?: boolean;
}


export interface ReadyResult {
  errors: string[];
  
  fatal?: string;
}


export interface FormExecutor {
  
  ready: Promise<ReadyResult>;
  
  dispatch(key: string, type: 'submit' | 'input' | 'change' | 'click' | 'reset', options?: DispatchOptions): Promise<DispatchResult>;
  
  dispose(): void;
}
