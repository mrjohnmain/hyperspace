import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import { pipeline, type Readable } from 'node:stream';
import type { IncomingMessage } from 'node:http';
import { ProxyError, validateTarget, isBlockedAddress, type FetchResult, type ProxyOptions } from './proxy';
import { JarStore, CookieJarError, validateJarKey } from './cookieJar';

export interface SiteFetchOptions extends ProxyOptions {
  method?: 'GET' | 'POST';
  body?: Buffer | Uint8Array | ArrayBuffer | string;
  contentType?: string;
  headers?: Record<string, string>;
  /** Referer to send, normally the site page this request comes from. Fragments are stripped. */
  referer?: string;
  /** Origin to send, normally the site page's origin. Null suppresses it. */
  originHeader?: string | null;
  maxRequestBytes?: number;
  maxBodyBytes?: number;
  jar?: JarStore;
  jarKey?: string;
  origin?: string | URL;
  initiator?: string | URL;
  siteForCookies?: string | URL;
  signal?: AbortSignal;
}

export interface SiteFetchCookieMetadata {
  usedCookies: boolean;
  sentCookieHops: number;
  receivedSetCookie: boolean;
  setCookieCount: number;
  storedCookieCount: number;
  deletedCookieCount: number;
  ignoredCookieCount: number;
}

export interface SiteFetchResult extends FetchResult {
  redirects: number;
  method: 'GET' | 'POST';
  cookieMetadata: SiteFetchCookieMetadata;
}

const USER_AGENT = 'Mozilla/5.0 (compatible; HyperSpace/0.1; +webxr)';
const ACCEPT = 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8';
const DEFAULT_MAX_BYTES = 25 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_DEADLINE_MS = 60_000;
const DEFAULT_MAX_REDIRECTS = 5;
const MAX_REDIRECTS_CAP = 100;
const DEFAULT_MAX_REQUEST_BYTES = 1024 * 1024;
const MAX_REQUEST_BYTES_CAP = 64 * 1024 * 1024;
const MAX_CONTENT_TYPE_BYTES = 1024;
const MAX_LOCATION_BYTES = 8192;
const MAX_RESPONSE_HEADER_BYTES = 2048;
const DECODER_LIMIT = 3;

interface NormalizedOptions {
  allowPrivate: boolean;
  maxBytes: number;
  timeoutMs: number;
  deadlineMs: number;
  maxRedirects: number;
  maxRequestBytes: number;
  method: 'GET' | 'POST';
  body?: Buffer;
  contentType?: string;
  headers: Record<string, string>;
  referer?: string;
  originHeader?: string | null;
  jar?: JarStore;
  jarKey?: string;
  origin?: string;
  signal?: AbortSignal;
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

function guardedLookup(hostname: string, options: { all?: boolean }, callback: LookupCallback): void {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '');
    const list = addresses as LookupAddress[];
    if (!list.length || list.some((a) => isBlockedAddress(a.address))) {
      const denied: NodeJS.ErrnoException = new Error(`Blocked address for ${hostname}`);
      denied.code = 'EBLOCKED';
      return callback(denied, '');
    }
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

function fail(message: string, status = 400): never {
  throw new ProxyError(status, message);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function validHeaderValue(value: string, what: string, max = MAX_CONTENT_TYPE_BYTES): string {
  if (typeof value !== 'string') fail(`${what} must be a string`);
  const trimmed = value.replace(/^ +| +$/g, '');
  if (!trimmed) fail(`${what} must not be empty`);
  if (Buffer.byteLength(trimmed, 'latin1') > max) fail(`${what} is too large`);
  for (const char of trimmed) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f || code > 0xff) fail(`${what} contains invalid characters`);
  }
  return trimmed;
}

/**
 * Header policy for site requests. A site's own script may choose ordinary fetch headers, but can
 * never choose browser- or infrastructure-controlled ones: cookies, Host, Origin, Referer, auth and
 * forwarding headers are the proxy's job, not the page's.
 */
export function allowedSiteHeader(rawName: string): boolean {
  const name = rawName.toLowerCase();
  if (name === 'accept' || name === 'x-requested-with' || name === 'csrf-token' || name === 'x-csrf-token' || name === 'x-csrftoken' || name === 'x-xsrf-token' || name === 'x-request-token') return true;
  if (!name.startsWith('x-')) return false;
  return !/^x-(forwarded|real-ip|original|rewrite|http-method-override)/.test(name) && name !== 'x-http-method-override';
}

function extractHeaders(options: SiteFetchOptions): { contentType?: string; headers: Record<string, string> } {
  let fromHeaders: string | undefined;
  const headers: Record<string, string> = {};
  if (options.headers !== undefined) {
    if (!isPlainRecord(options.headers)) fail('headers must be a plain object');
    for (const [rawName, rawValue] of Object.entries(options.headers)) {
      if (rawName !== rawName.trim() || !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(rawName)) fail(`Invalid header name: ${rawName}`);
      if (typeof rawValue !== 'string') fail(`Header ${rawName} must be a string`);
      const value = validHeaderValue(rawValue, `Header ${rawName}`, 4096);
      if (rawName.toLowerCase() === 'content-type') {
        if (fromHeaders !== undefined) fail('Duplicate Content-Type header');
        fromHeaders = value;
      } else {
        if (!allowedSiteHeader(rawName)) fail(`Header ${rawName} is not allowed`);
        const lower = rawName.toLowerCase();
        if (headers[lower] !== undefined) fail(`Duplicate header ${rawName}`);
        headers[lower] = value;
      }
    }
  }
  const fromOption = options.contentType === undefined ? undefined : validHeaderValue(options.contentType, 'Content-Type');
  if (fromHeaders !== undefined && fromOption !== undefined && fromHeaders !== fromOption) fail('Conflicting Content-Type values');
  return { contentType: fromOption ?? fromHeaders, headers };
}

function bodyBytes(body: SiteFetchOptions['body']): Buffer | undefined {
  if (body === undefined) return undefined;
  if (typeof body === 'string') return Buffer.from(body, 'utf8');
  if (Buffer.isBuffer(body)) return Buffer.from(body);
  if (body instanceof ArrayBuffer) return Buffer.from(body.slice(0));
  if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength));
  fail('body must be a Buffer, Uint8Array, ArrayBuffer, or string');
}

function finiteOption(value: number | undefined, fallback: number, name: string, allowZero = false): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || (!allowZero && value === 0) || !Number.isSafeInteger(value)) {
    fail(`${name} must be a ${allowZero ? 'non-negative' : 'positive'} safe integer`);
  }
  return value;
}

function normalizeOptions(options: SiteFetchOptions): NormalizedOptions {
  if (!options || typeof options !== 'object' || Array.isArray(options)) fail('options must be an object');
  const methodRaw = options.method ?? 'GET';
  if (methodRaw !== 'GET' && methodRaw !== 'POST') fail('Only GET and POST methods are supported');
  const maxRequestBytes = (() => {
    const a = options.maxRequestBytes;
    const b = options.maxBodyBytes;
    if (a !== undefined && b !== undefined && a !== b) fail('maxRequestBytes and maxBodyBytes conflict');
    const chosen = finiteOption(a ?? b, DEFAULT_MAX_REQUEST_BYTES, 'maxRequestBytes', true);
    if (chosen > MAX_REQUEST_BYTES_CAP) fail(`maxRequestBytes must not exceed ${MAX_REQUEST_BYTES_CAP}`);
    return chosen;
  })();
  const body = bodyBytes(options.body);
  if (body && methodRaw === 'GET' && body.length > 0) fail('GET requests must not have a body');
  if (body && body.length > maxRequestBytes) throw new ProxyError(413, 'Request body too large');
  const { contentType, headers: permittedHeaders } = extractHeaders(options);
  let referer: string | undefined;
  if (options.referer !== undefined) {
    let r: URL;
    try { r = new URL(options.referer); } catch { fail('Invalid referer URL'); }
    if ((r.protocol !== 'http:' && r.protocol !== 'https:') || r.username || r.password) fail('Invalid referer URL');
    r.hash = '';
    referer = r.href;
  }
  let originHeader: string | null | undefined;
  if (options.originHeader === null) originHeader = null;
  else if (options.originHeader !== undefined) {
    let o: URL;
    try { o = new URL(options.originHeader); } catch { fail('Invalid origin header'); }
    if ((o.protocol !== 'http:' && o.protocol !== 'https:') || o.username || o.password) fail('Invalid origin header');
    originHeader = o.origin;
  }
  const maxBytes = finiteOption(options.maxBytes, DEFAULT_MAX_BYTES, 'maxBytes');
  const timeoutMs = finiteOption(options.timeoutMs, DEFAULT_TIMEOUT_MS, 'timeoutMs');
  const deadlineMs = finiteOption(options.deadlineMs, DEFAULT_DEADLINE_MS, 'deadlineMs');
  const maxRedirects = finiteOption(options.maxRedirects, DEFAULT_MAX_REDIRECTS, 'maxRedirects', true);
  if (maxRedirects > MAX_REDIRECTS_CAP) fail(`maxRedirects must not exceed ${MAX_REDIRECTS_CAP}`);
  if (options.allowPrivate !== undefined && typeof options.allowPrivate !== 'boolean') fail('allowPrivate must be a boolean');
  const allowPrivate = options.allowPrivate ?? false;

  let jar = options.jar;
  let jarKey = options.jarKey;
  if ((jar === undefined) !== (jarKey === undefined)) fail('jar and jarKey must be provided together');
  if (jar !== undefined) {
    if (!(jar instanceof JarStore)) {
      if (typeof (jar as JarStore).getCookieHeader !== 'function' || typeof (jar as JarStore).setCookies !== 'function') fail('jar must be a JarStore');
    }
    try { validateJarKey(jarKey as string); } catch (err) { if (err instanceof CookieJarError) fail(err.message); throw err; }
  }

  const originInputs = [options.origin, options.initiator, options.siteForCookies].filter((v): v is string | URL => v !== undefined);
  let origin: string | undefined;
  if (originInputs.length) {
    const origins = originInputs.map((raw) => {
      let url: URL;
      try { url = raw instanceof URL ? new URL(raw.href) : new URL(raw); } catch { fail('Invalid origin URL'); }
      if (url.protocol !== 'http:' && url.protocol !== 'https:') fail('origin must be an http or https URL');
      if (url.username || url.password) fail('origin must not contain credentials');
      return url.origin;
    });
    if (new Set(origins).size > 1) fail('Conflicting origin options');
    origin = origins[0];
  }

  if (options.signal !== undefined && !(options.signal instanceof AbortSignal)) fail('signal must be an AbortSignal');

  return {
    allowPrivate,
    maxBytes,
    timeoutMs,
    deadlineMs,
    maxRedirects,
    maxRequestBytes,
    method: methodRaw,
    body: methodRaw === 'POST' ? (body ?? Buffer.alloc(0)) : body,
    contentType,
    headers: permittedHeaders,
    referer,
    originHeader,
    jar,
    jarKey,
    origin,
    signal: options.signal,
  };
}

function decompressors(res: IncomingMessage): zlib.Gunzip[] | null {
  const raw = res.headers['content-encoding'];
  if (raw === undefined) return [];
  const values = Array.isArray(raw) ? raw : [raw];
  const tokens: string[] = [];
  for (const value of values) {
    for (const part of String(value).split(',')) {
      const token = part.trim().toLowerCase();
      if (!token) fail('Malformed Content-Encoding', 502);
      if (token === 'identity') continue;
      tokens.push(token);
    }
  }
  if (tokens.length > DECODER_LIMIT) fail('Too many Content-Encoding layers', 502);
  const decoders: zlib.Gunzip[] = [];
  for (const token of tokens) {
    if (token === 'gzip' || token === 'x-gzip') decoders.push(zlib.createGunzip() as zlib.Gunzip);
    else if (token === 'deflate') decoders.push(zlib.createInflate() as unknown as zlib.Gunzip);
    else if (token === 'br') decoders.push(zlib.createBrotliDecompress() as unknown as zlib.Gunzip);
    else fail(`Unsupported Content-Encoding ${token}`, 502);
  }
  return decoders.reverse() as zlib.Gunzip[];
}

interface HopResponse {
  res: IncomingMessage;
  body: Buffer;
}

function siteHopTrusted(url: URL, siteOrigin: string): boolean {
  return url.origin === siteOrigin;
}

function requestHeaders(current: { method: 'GET' | 'POST'; body?: Buffer; contentType?: string }, normalized: NormalizedOptions, trusted: boolean, cookieHeader: string | undefined): Record<string, string | number> {
  const headers: Record<string, string | number> = {
    'user-agent': USER_AGENT,
    accept: ACCEPT,
    'accept-language': 'en',
    'accept-encoding': 'gzip, deflate, br',
  };
  if (trusted) {
    for (const [name, value] of Object.entries(normalized.headers)) headers[name] = value;
  } else if (normalized.headers.accept !== undefined) {
    headers.accept = normalized.headers.accept;
  }
  if (current.contentType && (trusted || current.body !== undefined)) headers['content-type'] = current.contentType;
  if (trusted && normalized.referer) headers.referer = normalized.referer;
  if (trusted && normalized.originHeader && current.method === 'POST') headers.origin = normalized.originHeader;
  const outBody = current.method === 'POST' ? (current.body ?? Buffer.alloc(0)) : undefined;
  if (outBody) headers['content-length'] = outBody.length;
  if (cookieHeader) headers.cookie = cookieHeader;
  return headers;
}

function requestOnce(url: URL, current: { method: 'GET' | 'POST'; body?: Buffer; contentType?: string }, normalized: NormalizedOptions, deadline: number, cookieHeader: string | undefined, headersTrusted: boolean): Promise<HopResponse> {
  return new Promise((resolve, reject) => {
    if (normalized.signal?.aborted) {
      reject(new ProxyError(499, 'Request aborted'));
      return;
    }
    let settled = false;
    let timedOut = false;
    let aborted = false;
    let req: http.ClientRequest;
    let stream: Readable | null = null;
    const timer = setTimeout(giveUp, Math.max(0, deadline - Date.now()));
    const onAbort = () => {
      aborted = true;
      req?.destroy(new ProxyError(499, 'Request aborted'));
      stream?.destroy(new ProxyError(499, 'Request aborted'));
    };
    function settle(fn: () => void): void {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      normalized.signal?.removeEventListener('abort', onAbort);
      fn();
    }
    function giveUp(): void {
      timedOut = true;
      req?.destroy(new ProxyError(504, 'Upstream timed out'));
      stream?.destroy(new ProxyError(504, 'Upstream timed out'));
    }
    const client = url.protocol === 'https:' ? https : http;
    const headers = requestHeaders(current, normalized, headersTrusted, cookieHeader);
    const outBody = current.method === 'POST' ? (current.body ?? Buffer.alloc(0)) : undefined;
    try {
      req = client.request(
        url,
        {
          method: current.method,
          headers,
          maxHeaderSize: 65536,
          agent: false,
          ...(normalized.allowPrivate ? {} : { lookup: guardedLookup as never }),
        },
        (res) => {
          const status = res.statusCode ?? 502;
          const location = res.headers.location;
          const isRedirect = (status === 301 || status === 302 || status === 303 || status === 307 || status === 308) && location !== undefined;
          if (isRedirect) {
            res.destroy();
            return settle(() => resolve({ res, body: Buffer.alloc(0) }));
          }
          let decoders: zlib.Gunzip[] | null;
          try { decoders = decompressors(res); } catch (err) {
            res.destroy();
            return settle(() => reject(err instanceof ProxyError ? err : new ProxyError(502, 'Bad response')));
          }
          const source: Readable = res;
          let decoded: Readable = source;
          if (decoders && decoders.length) {
            const streams: Readable[] = [source, ...(decoders as unknown as Readable[])];
            const pipe = pipeline as unknown as (...args: unknown[]) => void;
            pipe(...streams, () => undefined);
            decoded = decoders[decoders.length - 1] as unknown as Readable;
          } else {
            decoded = source;
          }
          stream = decoded;
          const chunks: Buffer[] = [];
          let total = 0;
          decoded.on('data', (chunk: Buffer | string) => {
            if (settled) return;
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            total += buf.length;
            if (total > normalized.maxBytes) {
              settle(() => reject(new ProxyError(413, 'Response too large')));
              req.destroy();
              res.destroy();
              decoded.destroy();
              return;
            }
            chunks.push(buf);
          });
          decoded.on('end', () => settle(() => resolve({ res, body: Buffer.concat(chunks) })));
          decoded.on('error', (err) => settle(() => reject(classifyStreamError(err, timedOut, aborted))));
          decoded.on('close', () => settle(() => reject(timedOut || aborted ? classifyStreamError(new Error('closed'), timedOut, aborted) : new ProxyError(502, 'Bad response: cut off'))));
          res.on('error', (err) => settle(() => reject(classifyStreamError(err, timedOut, aborted))));
        },
      );
    } catch (err) {
      clearTimeout(timer);
      reject(err instanceof ProxyError ? err : new ProxyError(502, `Could not reach site: ${(err as Error).message}`));
      return;
    }
    normalized.signal?.addEventListener('abort', onAbort, { once: true });
    req.setTimeout(normalized.timeoutMs, giveUp);
    req.on('error', (err: NodeJS.ErrnoException) => {
      settle(() => reject(classifyRequestError(err, timedOut, aborted)));
    });
    if (outBody) req.end(outBody);
    else req.end();
  });
}

function classifyStreamError(err: unknown, timedOut: boolean, aborted: boolean): ProxyError {
  if (aborted) return new ProxyError(499, 'Request aborted');
  if (timedOut) return new ProxyError(504, 'Upstream timed out');
  if (err instanceof ProxyError) return err;
  const message = err instanceof Error ? err.message : String(err);
  return new ProxyError(502, `Bad response: ${message}`);
}

function classifyRequestError(err: NodeJS.ErrnoException | ProxyError, timedOut: boolean, aborted: boolean): ProxyError {
  if (aborted) return new ProxyError(499, 'Request aborted');
  if (timedOut) return new ProxyError(504, 'Upstream timed out');
  if (err instanceof ProxyError) return err;
  if ((err as NodeJS.ErrnoException).code === 'EBLOCKED') return new ProxyError(403, 'Private addresses are not allowed');
  return new ProxyError(502, `Could not reach site: ${(err as NodeJS.ErrnoException).code ?? (err as Error).message}`);
}

function responseContentType(res: IncomingMessage): string {
  const raw = res.headers['content-type'];
  if (raw === undefined) return 'application/octet-stream';
  const value = Array.isArray(raw) ? raw.join(', ') : String(raw);
  if (Buffer.byteLength(value, 'latin1') > MAX_RESPONSE_HEADER_BYTES) fail('Content-Type is too large', 502);
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) fail('Malformed Content-Type', 502);
  }
  return value;
}

function locationHeader(res: IncomingMessage): string | undefined {
  const raw = res.headers.location;
  if (raw === undefined) return undefined;
  const value = Array.isArray(raw) ? (raw.length === 1 ? raw[0] : fail('Multiple Location headers', 502)) : String(raw);
  if (Buffer.byteLength(value, 'latin1') > MAX_LOCATION_BYTES) fail('Location header is too large', 502);
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) fail('Malformed Location header', 502);
  }
  return value;
}

function setCookieLines(res: IncomingMessage): string[] {
  const raw = res.headers['set-cookie'];
  if (raw === undefined) return [];
  return Array.isArray(raw) ? [...raw] : [String(raw)];
}

function newCookieMetadata(): SiteFetchCookieMetadata {
  return { usedCookies: false, sentCookieHops: 0, receivedSetCookie: false, setCookieCount: 0, storedCookieCount: 0, deletedCookieCount: 0, ignoredCookieCount: 0 };
}

function redirectTransition(status: number, method: 'GET' | 'POST', body: Buffer | undefined, contentType: string | undefined): { method: 'GET' | 'POST'; body?: Buffer; contentType?: string } {
  if (status === 303 || ((status === 301 || status === 302) && method === 'POST')) {
    return { method: 'GET', body: undefined, contentType: undefined };
  }
  return { method, body, contentType };
}

export async function siteFetch(rawUrl: string, options: SiteFetchOptions = {}): Promise<SiteFetchResult> {
  const normalized = normalizeOptions(options);
  if (normalized.signal?.aborted) throw new ProxyError(499, 'Request aborted');
  const deadline = Date.now() + normalized.deadlineMs;
  let url;
  try { url = validateTarget(rawUrl, normalized.allowPrivate); } catch (err) { if (err instanceof ProxyError) throw err; fail((err as Error).message); }
  if (url.username || url.password) fail('URLs with credentials are not supported');

  const initialOrigin = normalized.origin ?? url.origin;
  let headersTrusted = siteHopTrusted(url, initialOrigin);
  let current: { method: 'GET' | 'POST'; body?: Buffer; contentType?: string } = {
    method: normalized.method,
    body: normalized.method === 'POST' ? normalized.body : undefined,
    contentType: normalized.contentType,
  };

  const metadata = newCookieMetadata();
  let redirects = 0;
  let finalResponse: IncomingMessage | null = null;
  let finalBody: Buffer | null = null;

  for (;;) {
    if (Date.now() >= deadline) throw new ProxyError(504, 'Upstream timed out');
    if (normalized.signal?.aborted) throw new ProxyError(499, 'Request aborted');

    let cookieHeader: string | undefined;
    if (normalized.jar && normalized.jarKey !== undefined) {
      try {
        const header = normalized.jar.getCookieHeader(normalized.jarKey, url, { origin: initialOrigin });
        if (header) {
          cookieHeader = header;
          metadata.usedCookies = true;
          metadata.sentCookieHops++;
        }
      } catch (err) {
        if (err instanceof CookieJarError) fail(err.message);
        throw err;
      }
    }

    const { res, body } = await requestOnce(url, current, normalized, deadline, cookieHeader, headersTrusted);
    const status = res.statusCode ?? 502;

    const lines = setCookieLines(res);
    if (lines.length) {
      metadata.receivedSetCookie = true;
      metadata.setCookieCount += lines.length;
      if (normalized.jar && normalized.jarKey !== undefined) {
        let results;
        try { results = normalized.jar.setCookies(normalized.jarKey, lines, url); } catch (err) { if (err instanceof CookieJarError) fail(err.message); throw err; }
        for (const result of results) {
          if (result.outcome === 'stored' || result.outcome === 'replaced') metadata.storedCookieCount++;
          else if (result.outcome === 'deleted') metadata.deletedCookieCount++;
          else metadata.ignoredCookieCount++;
        }
      } else {
        metadata.ignoredCookieCount += lines.length;
      }
    }

    const location = locationHeader(res);
    const isRedirect = (status === 301 || status === 302 || status === 303 || status === 307 || status === 308) && location !== undefined;
    if (isRedirect) {
      if (redirects >= normalized.maxRedirects) {
        res.destroy();
        throw new ProxyError(508, 'Too many redirects');
      }
      let next: URL;
      try { next = new URL(location, url); } catch { res.destroy(); throw new ProxyError(502, 'Bad redirect from site'); }
      let validated: URL;
      try { validated = validateTarget(next.href, normalized.allowPrivate); } catch (err) { res.destroy(); throw err; }
      if (validated.username || validated.password) { res.destroy(); throw new ProxyError(400, 'URLs with credentials are not supported'); }
      current = redirectTransition(status, current.method, current.body, current.contentType);
      if (validated.origin !== url.origin) headersTrusted = false;
      redirects++;
      url = validated;
      continue;
    }

    finalResponse = res;
    finalBody = body;
    break;
  }

  if (!finalResponse || finalBody === null) throw new ProxyError(502, 'No response');
  let contentType: string;
  try { contentType = responseContentType(finalResponse); } catch (err) { throw err; }
  return {
    status: finalResponse.statusCode ?? 502,
    contentType,
    body: finalBody,
    finalUrl: url.href,
    redirects,
    method: current.method,
    cookieMetadata: metadata,
  };
}
