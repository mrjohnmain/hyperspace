/**
 * Same-origin fetch proxy for site content.
 *
 * Browsers will not let the app read other sites' HTML/CSS or upload their images to
 * WebGL, so all site content flows through here. Because this makes a server issue
 * requests on behalf of a client, it is hardened against SSRF:
 *  - only http(s), only standard ports
 *  - every address is checked at connect time (in `lookup`), which also defeats DNS rebinding
 *  - redirects are followed manually and re-validated at each hop
 *  - bytes and time are capped; cookies are never forwarded
 *  - cross-site callers are rejected, so other web pages can't use it via the user's browser
 */
import { BlockList, isIP } from 'node:net';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline, type Readable } from 'node:stream';
import { JarStore } from './cookieJar.js';
import { siteFetch } from './siteFetch.js';
import { jarKey, jarToken } from './siteJar.js';
import { JarRequestLocks } from './siteLocks.js';

export interface ProxyOptions {
  /** Permit loopback/private targets and any port. For tests and local fixture sites only. */
  allowPrivate?: boolean;
  maxBytes?: number;
  /** Longest to wait with nothing arriving. */
  timeoutMs?: number;
  /** Longest a whole fetch may take, redirects and all, however steadily it trickles in. */
  deadlineMs?: number;
  maxRedirects?: number;
  /** Server-side site cookie jar. Omit for the original cookie-free proxy behaviour. */
  jar?: JarStore;
  /** Shared per-jar/origin serialisation, so the form endpoint orders behind page loads too. */
  locks?: JarRequestLocks;
}

export interface FetchResult {
  status: number;
  contentType: string;
  body: Buffer;
  finalUrl: string;
}

export class ProxyError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const USER_AGENT = 'Mozilla/5.0 (compatible; HyperSpace/0.1; +webxr)';
const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443']);
const DEFAULTS = { maxBytes: 25 * 1024 * 1024, timeoutMs: 15_000, deadlineMs: 60_000, maxRedirects: 5 };

/** Shared cache for public, non-cookie site assets. Personalized jar responses never enter it. */
const ASSET_CACHE_TTL_MS = 60 * 60 * 1000;
const ASSET_CACHE_MAX_ENTRIES = 512;
const ASSET_CACHE_MAX_BYTES = 96 * 1024 * 1024;
const assetCache = new Map<string, { result: FetchResult; expires: number; bytes: number }>();
let assetCacheBytes = 0;
function cachedAsset(key: string): FetchResult | null {
  const entry = assetCache.get(key);
  if (!entry) return null;
  if (entry.expires <= Date.now()) { assetCache.delete(key); assetCacheBytes -= entry.bytes; return null; }
  assetCache.delete(key); assetCache.set(key, entry); // LRU
  return entry.result;
}
function rememberAsset(key: string, result: FetchResult): void {
  if (result.status !== 200 || !/^(image\/|font\/|text\/css|text\/javascript|application\/javascript|application\/x-javascript)/i.test(result.contentType) || result.body.length > 8 * 1024 * 1024) return;
  const previous = assetCache.get(key);
  if (previous) assetCacheBytes -= previous.bytes;
  const entry = { result, expires: Date.now() + ASSET_CACHE_TTL_MS, bytes: result.body.length };
  assetCache.delete(key); assetCache.set(key, entry); assetCacheBytes += entry.bytes;
  while (assetCache.size > ASSET_CACHE_MAX_ENTRIES || assetCacheBytes > ASSET_CACHE_MAX_BYTES) {
    const oldest = assetCache.keys().next().value as string | undefined;
    if (!oldest) break;
    const removed = assetCache.get(oldest)!; assetCache.delete(oldest); assetCacheBytes -= removed.bytes;
  }
}


const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, bits, 'ipv4');
}
for (const [net, bits] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(net, bits, 'ipv6');
}

/** True when an IP literal must not be reached. IPv4-mapped IPv6 is judged by its IPv4 rules. */
export function isBlockedAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 0) return true;
  return blocked.check(ip, family === 6 ? 'ipv6' : 'ipv4');
}

/** Parses and policy-checks a target URL, throwing ProxyError when it is not allowed. */
export function validateTarget(raw: string, allowPrivate = false): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ProxyError(400, 'Invalid URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ProxyError(400, 'Only http and https URLs are supported');
  }
  if (url.username || url.password) throw new ProxyError(400, 'URLs with credentials are not supported');
  if (allowPrivate) return url;
  if (!ALLOWED_PORTS.has(url.port)) throw new ProxyError(403, `Port ${url.port} is not allowed`);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isBlockedAddress(host)) throw new ProxyError(403, 'Private addresses are not allowed');
  return url;
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** A dns lookup that refuses to resolve to a blocked address. */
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

function decompressor(res: IncomingMessage) {
  const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase();
  if (encoding === 'gzip' || encoding === 'x-gzip') return zlib.createGunzip();
  if (encoding === 'deflate') return zlib.createInflate();
  if (encoding === 'br') return zlib.createBrotliDecompress();
  return null;
}

/**
 * The body, decompressed. Joined by pipeline rather than pipe, so that a response cut off part
 * way fails the decompressor too, instead of leaving it waiting for an end that never comes.
 */
function decoded(res: IncomingMessage): Readable {
  const unzip = decompressor(res);
  if (!unzip) return res;
  pipeline(res, unzip, () => undefined);
  return unzip;
}

function requestOnce(url: URL, allowPrivate: boolean, maxBytes: number, timeoutMs: number, deadline: number) {
  return new Promise<{ res: IncomingMessage; body: Buffer }>((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(
      url,
      {
        method: 'GET',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,text/css,image/*,font/*,*/*;q=0.8',
          'Accept-Language': 'en',
          'Accept-Encoding': 'identity',
        },
        ...(allowPrivate ? {} : { lookup: guardedLookup as never }),
      },
      (res) => {
        const isRedirect = (res.statusCode ?? 0) >= 300 && (res.statusCode ?? 0) < 400 && res.headers.location;
        if (isRedirect) {
          res.resume();
          return settle(() => resolve({ res, body: Buffer.alloc(0) }));
        }
        const chunks: Buffer[] = [];
        let total = 0;
        const stream = decoded(res);
        stream.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            settle(() => reject(new ProxyError(413, 'Response too large')));
            req.destroy();
            stream.destroy();
            return;
          }
          chunks.push(chunk);
        });
        stream.on('end', () => settle(() => resolve({ res, body: Buffer.concat(chunks) })));
        stream.on('error', (err) => settle(() => reject(timedOut ? new ProxyError(504, 'Upstream timed out') : new ProxyError(502, `Bad response: ${err.message}`))));
        // Closed without ending: the connection went, or was timed out, part way through.
        stream.on('close', () => settle(() => reject(timedOut ? new ProxyError(504, 'Upstream timed out') : new ProxyError(502, 'Bad response: cut off'))));
      },
    );
    let timedOut = false;
    const giveUp = () => {
      timedOut = true;
      req.destroy(new ProxyError(504, 'Upstream timed out'));
    };
    // The socket's timeout only notices silence; the deadline catches a site sending a byte now and then.
    const timer = setTimeout(giveUp, Math.max(0, deadline - Date.now()));
    req.setTimeout(timeoutMs, giveUp);
    req.on('error', (err: NodeJS.ErrnoException) => {
      settle(() => {
        if (err instanceof ProxyError) reject(err);
        else if (err.code === 'EBLOCKED') reject(new ProxyError(403, 'Private addresses are not allowed'));
        else reject(new ProxyError(502, `Could not reach site: ${err.code ?? err.message}`));
      });
    });
    req.end();
  });
}

/** Fetches a URL under the SSRF policy, following and re-validating redirects. */
export async function guardedFetch(rawUrl: string, options: ProxyOptions = {}): Promise<FetchResult> {
  const { maxBytes, timeoutMs, deadlineMs, maxRedirects } = { ...DEFAULTS, ...options };
  const deadline = Date.now() + deadlineMs;
  const allowPrivate = options.allowPrivate ?? false;
  let url = validateTarget(rawUrl, allowPrivate);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (Date.now() >= deadline) throw new ProxyError(504, 'Upstream timed out');
    const { res, body } = await requestOnce(url, allowPrivate, maxBytes, timeoutMs, deadline);
    const status = res.statusCode ?? 502;
    const location = res.headers.location;
    if (status >= 300 && status < 400 && location) {
      let next: string;
      try {
        next = new URL(location, url).href;
      } catch {
        throw new ProxyError(502, 'Bad redirect from site');
      }
      url = validateTarget(next, allowPrivate);
      continue;
    }
    return {
      status,
      contentType: String(res.headers['content-type'] ?? 'application/octet-stream'),
      body,
      finalUrl: url.href,
    };
  }
  throw new ProxyError(508, 'Too many redirects');
}

/** Connect-style middleware serving `GET ?url=<target>`. */
export function createProxyMiddleware(options: ProxyOptions = {}) {
  const locks = options.locks ?? new JarRequestLocks();
  return (req: IncomingMessage, res: ServerResponse, callerKey?: string): void => {
    // Anything thrown here would be an unhandled rejection, which ends the process.
    handle(req, res, options, locks, callerKey).catch(() => {
      if (res.headersSent) res.destroy();
      else fail(res, 400, 'Bad request');
    });
  };
}

function fail(res: ServerResponse, status: number, message: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('X-Proxy-Error', '1');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(message);
}

async function handle(req: IncomingMessage, res: ServerResponse, options: ProxyOptions, locks: JarRequestLocks, callerKey?: string): Promise<void> {
  if (req.method !== 'GET') return fail(res, 405, 'Method not allowed');
  const site = req.headers['sec-fetch-site'];
  if (site === 'cross-site' || site === 'same-site') return fail(res, 403, 'Cross-site use of the proxy is not allowed');

  const target = new URL(req.url ?? '', 'http://proxy.invalid').searchParams.get('url');
  if (!target) return fail(res, 400, 'Missing url parameter');

  const token = options.jar ? jarToken(req) : null;
  const jarred = !!options.jar && token !== null && locks.useJar(req);
  const jarKeyForRequest = jarred ? jarKey(token as string, callerKey ?? `ip:${req.socket.remoteAddress ?? 'unknown'}`) : undefined;

  try {
    const assetKey = new URL(target).href;
    const cached = jarred ? null : cachedAsset(assetKey);
    const result = cached ?? (jarred
      ? await locks.locked(`${jarKeyForRequest}|${new URL(target).origin}`, () => siteFetch(target, {
          ...options,
          jar: options.jar,
          jarKey: jarKeyForRequest,
          origin: new URL(target).origin,
        }))
      : await guardedFetch(target, options));
    if (!jarred && !cached) rememberAsset(assetKey, result);
    const personalized = jarred
      ? (result as Awaited<ReturnType<typeof siteFetch>>).cookieMetadata.usedCookies
        || (result as Awaited<ReturnType<typeof siteFetch>>).cookieMetadata.receivedSetCookie
      : false;
    res.statusCode = result.status;
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', result.body.length);
    res.setHeader('X-Final-URL', encodeURI(result.finalUrl));
    // Proxied content shares our origin, so it must never run if opened directly.
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // A jarred response is per-browser state, even when the site sent no explicit cookies this time.
    res.setHeader('Cache-Control', personalized ? 'private, no-store' : 'public, max-age=3600, stale-while-revalidate=86400');
    if (personalized) res.setHeader('X-HyperSpace-Personalized', '1');
    res.end(result.body);
  } catch (err) {
    if (err instanceof ProxyError) fail(res, err.status, err.message);
    else fail(res, 500, 'Proxy failure');
  }
}
