/** Messages between the room and its isolated site-behaviour worker. */
import type { ControlInputState, DispatchResult, NetworkRequest, NetworkResponse } from '../site/executor/types';
import type { DispatchOptions } from '../site/executor/types';
import type { SiteExecution } from '../site/model';

export interface WorkerInit {
  kind: 'init';
  execution: SiteExecution;
  pageUrl: string;
  jarToken: string;
}

export interface WorkerDispatch {
  kind: 'dispatch';
  id: number;
  key: string;
  eventType: 'submit' | 'input' | 'change' | 'click' | 'reset';
  options?: DispatchOptions;
}

export type WorkerRequest = WorkerInit | WorkerDispatch;

export type WorkerEvent =
  | { kind: 'ready'; errors: string[]; fatal?: string }
  | { kind: 'result'; id: number; result: DispatchResult }
  | { kind: 'error'; id?: number; error: string };

export type { ControlInputState, DispatchResult, NetworkRequest, NetworkResponse };
