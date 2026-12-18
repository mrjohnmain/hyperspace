/** The whole app as one request handler: the built site, and the server's own routes, the proxy among them. */
import { createReadStream, promises as fs } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { createApi, type Api } from './api';
import { cspFor, FRAME_ANCESTORS, isAppPage, withTrailingSlash } from './pages';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.map': 'application/json; charset=utf-8',
};
/** On everything: unframeable by other sites, and not telling them where people came from. */
const COMMON_HEADERS = { 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin' };
/** Everything but the plain pages (the landing page, about and contact) is kept out of search engines. */
const NOINDEX = 'noindex, nofollow';

function reply(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
  res.end(message);
}

/** The file for a request path, or null if there is none or it's outside the site. */
async function findFile(root: string, pathname: string): Promise<{ path: string; size: number; /** Its path within the site, such as `app/index.html`. */ name: string } | null> {
  let relative: string;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (relative.includes('\0')) return null;
  // Nothing hidden: no .git, .env or the like, should one ever end up in the site's folder.
  if (relative.split(/[\\/]/).some((part) => part.startsWith('.'))) return null;
  const wanted = resolve(join(root, relative));
  if (wanted !== root && !wanted.startsWith(root + sep)) return null;
  try {
    // Links are followed before checking, so that one can't lead out of the site.
    const [real, realRoot] = await Promise.all([fs.realpath(wanted), fs.realpath(root)]);
    if (real !== realRoot && !real.startsWith(realRoot + sep)) return null;
    const stats = await fs.stat(real);
    const nameOf = (path: string) => path.slice(realRoot.length + 1).split(sep).join('/');
    if (stats.isFile()) return { path: real, size: stats.size, name: nameOf(real) };
    if (!stats.isDirectory()) return null;
    const index = join(real, 'index.html');
    return { path: index, size: (await fs.stat(index)).size, name: nameOf(index) };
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
  // /app and the like go on to /app/, so that the page's relative addresses are read from there.
  const slashed = withTrailingSlash(req.url ?? '/');
  if (slashed) {
    res.writeHead(301, { Location: slashed, 'Cache-Control': 'no-cache' });
    res.end();
    return;
  }
  const file = await findFile(root, pathname);
  if (!file) return reply(res, 404, 'Not found');
  const type = extname(file.path).toLowerCase();
  const page: Record<string, string> = {};
  if (type === '.html') {
    // Each page its own policy: the app's lets it read sites through the proxy; the plain pages' allows only their own files.
    page['Content-Security-Policy'] = `${cspFor(file.name)}; ${FRAME_ANCESTORS}`;
    if (!isAppPage(file.name)) res.removeHeader('X-Robots-Tag');
  }
  res.writeHead(200, {
    'Content-Type': TYPES[type] ?? 'application/octet-stream',
    'Content-Length': file.size,
    'X-Content-Type-Options': 'nosniff',
    // Built assets have their content's hash in their names, so they never change.
    'Cache-Control': pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    ...page,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  // pipeline, not pipe, so that the file is closed when someone stops downloading part way, not left open.
  pipeline(createReadStream(file.path), res, (err) => {
    if (err) res.destroy();
  });
}

export function createAppHandler(root: string, api: Api = createApi()) {
  const site = resolve(root);
  return (req: IncomingMessage, res: ServerResponse): void => {
    for (const [name, value] of Object.entries(COMMON_HEADERS)) res.setHeader(name, value);
    res.setHeader('X-Robots-Tag', NOINDEX);
    if (api.handle(req, res)) return;
    serveStatic(site, req, res).catch(() => {
      if (res.headersSent) res.destroy();
      else reply(res, 500, 'Server error');
    });
  };
}
