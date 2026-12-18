/**
 * Runs site form behaviour away from the app's page, inside a Worker. The site's code reaches only
 * QuickJS and a small DOM facade; this Worker sees it only as data. Network is available only for a
 * dispatch the room explicitly opted into, and is forced through HyperSpace's guarded site-request
 * endpoint, never the app origin's ambient cookies or credentials.
 */
import { proxied } from '../site/proxyUrl';
import { createFormExecutor, type FormExecutor } from '../site/executor';
import type { NetworkRequest, NetworkResponse } from '../site/executor/types';
import type { WorkerRequest, WorkerEvent, WorkerDispatch } from './formWorkerMessages';
import { SITE_JAR_HEADER } from './siteJar';

const SCRIPT_MAX_BYTES = 128 * 1024;
const SCRIPT_TOTAL_MAX_BYTES = 512 * 1024;
let executor: FormExecutor | undefined;
let pageUrl = '';
let pageOrigin = '';
let jarToken = '';
let scriptBytes = 0;
const controllers = new Set<AbortController>();

const post = (event: WorkerEvent): void => {
  (self as unknown as { postMessage(message: WorkerEvent): void }).postMessage(event);
};

/** Fetches an external script as text, through the same SSRF-guarded proxy as page CSS. */
async function fetchScript(src: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    throw new Error('A script address is invalid');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only http(s) scripts can run');
  if (url.origin !== pageOrigin) throw new Error('Only scripts from the page’s own site can run');
  const controller = new AbortController();
  controllers.add(controller);
  try {
    const response = await fetch(proxied(url.href), { signal: controller.signal, credentials: 'same-origin', headers: { [SITE_JAR_HEADER]: jarToken } });
    if (!response.ok) throw new Error(`Script request failed with ${response.status}`);
    const type = (response.headers.get('Content-Type') ?? '').toLowerCase();
    if (type && !/(javascript|ecmascript|text\/plain|application\/octet-stream)/.test(type)) {
      throw new Error(`Script has unsupported type ${type.split(';')[0]}`);
    }
    const length = Number(response.headers.get('Content-Length') ?? 0);
    if (length > SCRIPT_MAX_BYTES) throw new Error('Script is too large');
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > SCRIPT_MAX_BYTES) throw new Error('Script is too large');
    scriptBytes += buffer.byteLength;
    if (scriptBytes > SCRIPT_TOTAL_MAX_BYTES) throw new Error('Scripts are too large altogether');
    return new TextDecoder().decode(buffer);
  } finally {
    controllers.delete(controller);
  }
}

/** Browser-equivalent same-origin Ajax, performed by the app, not by site code. */
async function network(request: NetworkRequest): Promise<NetworkResponse> {
  const url = new URL(request.url); // Executor has already restricted to http(s).
  if (url.origin !== pageOrigin) throw new Error('Cross-origin Ajax is not supported in this Alpha');
  const controller = new AbortController();
  controllers.add(controller);
  try {
    const response = await fetch('/api/site-request', {
      method: 'POST',
      credentials: 'same-origin',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', [SITE_JAR_HEADER]: jarToken },
      body: JSON.stringify({
        url: url.href,
        method: request.method,
        context: 'ajax',
        pageUrl,
        headers: request.headers,
        body: request.method === 'POST'
          ? { kind: 'text', text: request.body ?? '', contentType: request.headers['Content-Type'] ?? request.headers['content-type'] ?? 'text/plain;charset=UTF-8' }
          : undefined,
      }),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(text.trim().slice(0, 500) || `Ajax request failed with ${response.status}`);
    const data = JSON.parse(text) as { status: number; ok: boolean; contentType: string; body: string; finalUrl: string };
    return {
      status: data.status,
      ok: data.ok,
      url: data.finalUrl,
      headers: { 'content-type': data.contentType },
      body: data.body,
    };
  } finally {
    controllers.delete(controller);
  }
}

async function init(execution: WorkerRequest & { kind: 'init' }): Promise<void> {
  pageUrl = execution.pageUrl;
  pageOrigin = new URL(pageUrl).origin;
  jarToken = execution.jarToken;
  scriptBytes = 0;
  executor?.dispose();
  executor = undefined;
  const created = await createFormExecutor({
    execution: execution.execution,
    baseUrl: execution.pageUrl,
    fetchScript,
    allowScript: ({ src, bytes }) => {
      if (bytes > SCRIPT_MAX_BYTES) return false;
      if (!src) return true;
      try {
        return new URL(src).origin === pageOrigin;
      } catch {
        return false;
      }
    },
    limits: { memoryBytes: 48 * 1024 * 1024, stackBytes: 512 * 1024, registrationMs: 1200, eventMs: 1500, maxEvents: 64, maxRequests: 6, maxRequestBodyChars: 256 * 1024, maxResponseChars: 1 * 1024 * 1024, maxScriptBytes: SCRIPT_TOTAL_MAX_BYTES },
  });
  executor = created;
  const ready = await created.ready;
  // A page can have unrelated broken scripts without making its forms unusable. The room decides
  // whether a form actually needs this behaviour; fatal means don't trust any of it.
  post({ kind: 'ready', errors: ready.errors, ...(ready.fatal ? { fatal: ready.fatal } : {}) });
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  if (message.kind === 'init') {
    init(message).catch((error) => post({ kind: 'error', error: error instanceof Error ? error.message : String(error) }));
    return;
  }
  if (message.kind === 'dispatch') {
    void handleDispatch(message);
  }
});

async function handleDispatch(message: WorkerDispatch): Promise<void> {
  if (!executor) {
    post({ kind: 'result', id: message.id, result: { prevented: false, controlMutations: {}, elementMutations: {}, requests: [], errors: ['The site’s form behaviour is not available.'] } });
    return;
  }
  try {
    const result = await executor.dispatch(message.key, message.eventType, {
      ...(message.options ?? {}),
      ...(message.options?.allowNetwork ? { network } : {}),
    });
    post({ kind: 'result', id: message.id, result });
  } catch (error) {
    post({ kind: 'result', id: message.id, result: { prevented: false, controlMutations: {}, elementMutations: {}, requests: [], errors: [error instanceof Error ? error.message : String(error)] } });
  }
}
