/** Small helpers for the server's own routes: cookies, JSON, and who's asking. */
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface RequestContext {
  /** Behind a reverse proxy that sets X-Forwarded-For, whose word can be taken for the caller's address. */
  trustProxy: boolean;
}

export function cookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at < 0) continue;
    const name = part.slice(0, at).trim();
    if (!name || name in out) continue;
    try {
      out[name] = decodeURIComponent(part.slice(at + 1).trim());
    } catch {
      // A malformed cookie is someone else's problem; it's just not ours to read.
    }
  }
  return out;
}

export function serializeCookie(
  name: string,
  value: string,
  options: { httpOnly: boolean; secure: boolean; sameSite: 'Lax' | 'Strict'; path: string; maxAgeS: number },
): string {
  return [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${options.path}`,
    `Max-Age=${Math.max(0, Math.floor(options.maxAgeS))}`,
    `SameSite=${options.sameSite}`,
    ...(options.httpOnly ? ['HttpOnly'] : []),
    ...(options.secure ? ['Secure'] : []),
  ].join('; ');
}

/**
 * The caller's address. X-Forwarded-For is only believed behind a trusted proxy, and then only its
 * last entry, which that proxy added: the ones before it are whatever the caller claimed.
 */
export function clientAddress(req: IncomingMessage, context: RequestContext): string {
  if (context.trustProxy) {
    const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (forwarded.length) return forwarded[forwarded.length - 1];
  }
  return req.socket.remoteAddress ?? 'unknown';
}

/**
 * Whether a request comes from our own pages. Browsers say so with Sec-Fetch-Site; older ones are
 * judged by Origin. A request with neither isn't from a browser page at all, and is refused.
 */
export function isSameOrigin(req: IncomingMessage): boolean {
  const site = req.headers['sec-fetch-site'];
  if (site) return site === 'same-origin';
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(text);
}

export function redirect(res: ServerResponse, location: string): void {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

export type JsonBody = { ok: true; value: unknown } | { ok: false; problem: 'too-big' | 'invalid' };

/**
 * Reads a JSON body up to a size. Past it, reading stops at once: the rest isn't wanted, and the
 * connection is closed once the answer has gone, rather than before, so the caller hears why.
 */
export function readJson(req: IncomingMessage, res: ServerResponse, maxBytes: number): Promise<JsonBody> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let done = false;
    const finish = (value: JsonBody) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.pause();
        res.setHeader('Connection', 'close');
        res.on('finish', () => req.destroy());
        finish({ ok: false, problem: 'too-big' });
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        finish({ ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
      } catch {
        finish({ ok: false, problem: 'invalid' });
      }
    });
    req.on('error', () => finish({ ok: false, problem: 'invalid' }));
  });
}
