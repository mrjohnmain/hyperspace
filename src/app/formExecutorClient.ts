/** Creates and talks to the isolated form-behaviour worker. One client per entered building. */
import type { DispatchResult, DispatchOptions } from '../site/executor/types';
import type { SiteExecution } from '../site/model';
import type { WorkerEvent, WorkerRequest } from './formWorkerMessages';

export interface ExecutorReady {
  errors: string[];
  fatal?: string;
}

export class FormExecutorClient {
  private worker: Worker;
  private readyPromise: Promise<ExecutorReady>;
  private nextId = 1;
  private pending = new Map<number, { resolve: (r: DispatchResult) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  private disposed = false;

  constructor(execution: SiteExecution, pageUrl: string, jarToken: string) {
    this.worker = new Worker(new URL('./formExecutor.worker.ts', import.meta.url), { type: 'module' });
    this.readyPromise = new Promise<ExecutorReady>((resolve, reject) => {
      const onMessage = (event: MessageEvent<WorkerEvent>): void => {
        const message = event.data;
        if (message.kind === 'ready') {
          this.worker.removeEventListener('message', onMessage);
          resolve({ errors: message.errors, ...(message.fatal ? { fatal: message.fatal } : {}) });
        } else if (message.kind === 'error' && message.id === undefined) {
          this.worker.removeEventListener('message', onMessage);
          reject(new Error(message.error));
        }
      };
      this.worker.addEventListener('message', onMessage);
      this.worker.addEventListener('error', (event) => reject(new Error(event.message || 'The site’s form behaviour could not be started')), { once: true });
    });
    this.worker.addEventListener('message', (event: MessageEvent<WorkerEvent>) => {
      const message = event.data;
      if (message.kind !== 'result' || message.id === undefined) return;
      const waiter = this.pending.get(message.id);
      if (!waiter) return;
      this.pending.delete(message.id);
      clearTimeout(waiter.timer);
      waiter.resolve(message.result);
    });
    const request: WorkerRequest = { kind: 'init', execution, pageUrl, jarToken };
    this.worker.postMessage(request);
  }

  ready(): Promise<ExecutorReady> {
    return this.readyPromise;
  }

  /** Sends one event. The worker enforces its own budget; this timeout is only a last resort. */
  dispatch(key: string, eventType: 'submit' | 'input' | 'change' | 'click' | 'reset', options?: DispatchOptions): Promise<DispatchResult> {
    if (this.disposed) return Promise.reject(new Error('The site’s form behaviour has been stopped'));
    const id = this.nextId++;
    return new Promise<DispatchResult>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        // A worker that missed its own deadline is not safe to keep using for later events.
        this.dispose();
        reject(new Error('The site’s form behaviour took too long to answer'));
      }, (options?.timeoutMs ?? 1500) + 2500);
      this.pending.set(id, { resolve, reject, timer });
      const request: WorkerRequest = { kind: 'dispatch', id, key, eventType, ...(options ? { options } : {}) };
      this.worker.postMessage(request);
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.worker.terminate();
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(new Error('The site’s form behaviour has been stopped'));
    }
    this.pending.clear();
  }
}

/** Whether a page has any site behaviour that might matter to a form. */
export function hasSiteBehaviour(execution: SiteExecution | undefined): boolean {
  return !!execution && (execution.handlers.length > 0 || execution.scripts.length > 0);
}
