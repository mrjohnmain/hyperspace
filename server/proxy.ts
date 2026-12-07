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
import type { Readable } from 'node:stream';

export interface ProxyOptions {
  /** Permit loopback/private targets and any port. For tests and local fixture sites only. */
  allowPrivate?: boolean;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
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

const USER_AGENT = 'Mozilla/5.0 (compatible; LogInn/0.1; +webxr)';
const ALLOWED_PORTS = new Set(['', '80', '443', '8080', '8443']);
const DEFAULTS = { maxBytes: 25 * 1024 * 1024, timeoutMs: 15_000, maxRedirects: 5 };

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

function decoded(res: IncomingMessage): Readable {
  const encoding = String(res.headers['content-encoding'] ?? '').toLowerCase();
  if (encoding === 'gzip' || encoding === 'x-gzip') return res.pipe(zlib.createGunzip());
  if (encoding === 'deflate') return res.pipe(zlib.createInflate());
  if (encoding === 'br') return res.pipe(zlib.createBrotliDecompress());
  return res;
}

function requestOnce(url: URL, allowPrivate: boolean, maxBytes: number, timeoutMs: number) {
  return new Promise<{ res: IncomingMessage; body: Buffer }>((resolve, reject) => {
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
          return resolve({ res, body: Buffer.alloc(0) });
        }
        const chunks: Buffer[] = [];
        let total = 0;
        const stream = decoded(res);
        stream.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            req.destroy();
            stream.destroy();
            reject(new ProxyError(413, 'Response too large'));
            return;
          }
          chunks.push(chunk);
        });
        stream.on('end', () => resolve({ res, body: Buffer.concat(chunks) }));
        stream.on('error', (err) => reject(new ProxyError(502, `Bad response: ${err.message}`)));
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(new ProxyError(504, 'Upstream timed out')));
    req.on('error', (err: NodeJS.ErrnoException) => {
      if (err instanceof ProxyError) reject(err);
      else if (err.code === 'EBLOCKED') reject(new ProxyError(403, 'Private addresses are not allowed'));
      else reject(new ProxyError(502, `Could not reach site: ${err.code ?? err.message}`));
    });
    req.end();
  });
}

/** Fetches a URL under the SSRF policy, following and re-validating redirects. */
export async function guardedFetch(rawUrl: string, options: ProxyOptions = {}): Promise<FetchResult> {
  const { maxBytes, timeoutMs, maxRedirects } = { ...DEFAULTS, ...options };
  const allowPrivate = options.allowPrivate ?? false;
  let url = validateTarget(rawUrl, allowPrivate);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const { res, body } = await requestOnce(url, allowPrivate, maxBytes, timeoutMs);
    const status = res.statusCode ?? 502;
    const location = res.headers.location;
    if (status >= 300 && status < 400 && location) {
      url = validateTarget(new URL(location, url).href, allowPrivate);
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
  return (req: IncomingMessage, res: ServerResponse): void => {
    void handle(req, res, options);
  };
}

function fail(res: ServerResponse, status: number, message: string): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('X-Proxy-Error', '1');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(message);
}

async function handle(req: IncomingMessage, res: ServerResponse, options: ProxyOptions): Promise<void> {
  if (req.method !== 'GET') return fail(res, 405, 'Method not allowed');
  const site = req.headers['sec-fetch-site'];
  if (site === 'cross-site' || site === 'same-site') return fail(res, 403, 'Cross-site use of the proxy is not allowed');

  const target = new URL(req.url ?? '', 'http://proxy.invalid').searchParams.get('url');
  if (!target) return fail(res, 400, 'Missing url parameter');

  try {
    const result = await guardedFetch(target, options);
    res.statusCode = result.status;
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Content-Length', result.body.length);
    res.setHeader('X-Final-URL', encodeURI(result.finalUrl));
    // Proxied content shares our origin, so it must never run if opened directly.
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.end(result.body);
  } catch (err) {
    if (err instanceof ProxyError) fail(res, err.status, err.message);
    else fail(res, 500, 'Proxy failure');
  }
}
