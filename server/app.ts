/** The whole app as one request handler: the built site, and the server's own routes, the proxy among them. */
import { createReadStream, promises as fs } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { createApi, type Api } from './api';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};
/** On everything: kept out of search engines, unframeable by other sites, and not telling them where people came from. */
const COMMON_HEADERS = { 'X-Robots-Tag': 'noindex, nofollow', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin' };

function reply(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
  res.end(message);
}

/** The file for a request path, or null if there is none or it's outside the site. */
async function findFile(root: string, pathname: string): Promise<{ path: string; size: number } | null> {
  let relative: string;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (relative.includes('\0')) return null;
  const wanted = resolve(join(root, relative));
  if (wanted !== root && !wanted.startsWith(root + sep)) return null;
  try {
    // Links are followed before checking, so that one can't lead out of the site.
    const [real, realRoot] = await Promise.all([fs.realpath(wanted), fs.realpath(root)]);
    if (real !== realRoot && !real.startsWith(realRoot + sep)) return null;
    const stats = await fs.stat(real);
    if (stats.isFile()) return { path: real, size: stats.size };
    if (!stats.isDirectory()) return null;
    const index = join(real, 'index.html');
    return { path: index, size: (await fs.stat(index)).size };
  } catch {
    return null;
  }
}

async function serveStatic(root: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return reply(res, 405, 'Method not allowed');
  }
  const { pathname } = new URL(req.url ?? '/', 'http://local.invalid');
  const file = await findFile(root, pathname);
  if (!file) return reply(res, 404, 'Not found');
  res.writeHead(200, {
    'Content-Type': TYPES[extname(file.path).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': file.size,
    'X-Content-Type-Options': 'nosniff',
    // Built assets have their content's hash in their names, so they never change.
    'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(file.path).on('error', () => res.destroy()).pipe(res);
}

export function createAppHandler(root: string, api: Api = createApi()) {
  const site = resolve(root);
  return (req: IncomingMessage, res: ServerResponse): void => {
    for (const [name, value] of Object.entries(COMMON_HEADERS)) res.setHeader(name, value);
    if (api.handle(req, res)) return;
    serveStatic(site, req, res).catch(() => {
      if (res.headersSent) res.destroy();
      else reply(res, 500, 'Server error');
    });
  };
}
