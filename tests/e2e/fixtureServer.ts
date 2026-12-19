/** Serves tests/fixtures as stand-in websites, plus a few misbehaving routes. */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleShop } from './shopFixture.ts';
import { handleHistory } from './historyFixture.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', 'fixtures');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.xml': 'application/rss+xml; charset=utf-8',
};
const port = Number(process.env.FIXTURE_PORT ?? 4610);
let flakyHealthy = false;

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const path = url.pathname;
  if (await handleShop(req, res)) return;
  if (await handleHistory(req, res, url)) return;
  if (path === '/redirect') {
    res.writeHead(302, { Location: '/alpha/gear.html' }).end();
    return;
  }
  if (path === '/binary') {
    res.writeHead(200, { 'Content-Type': 'application/zip' }).end('PK');
    return;
  }
  if (path === '/gateway-error') {
    res.writeHead(504, { 'Content-Type': 'text/html' }).end('<!doctype html><title>504 Gateway Timeout</title><h1>504 Gateway Time-out</h1>');
    return;
  }
  if (path === '/refuses') {
    // As eBay answers anything that isn't a person's own browser.
    res.writeHead(403, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Error Page | Shop</title><h1>Access denied</h1>');
    return;
  }
  if (path === '/soft-error') {
    res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>502 Bad Gateway</title><h1>Bad Gateway</h1>');
    return;
  }
  if (path === '/flaky') {
    // Fails until told otherwise, as a site that comes back would.
    const healthy = new URL(req.url ?? '/', 'http://x').searchParams.has('healthy') || flakyHealthy;
    if (new URL(req.url ?? '/', 'http://x').searchParams.has('recover')) flakyHealthy = true;
    if (healthy) res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Back Again</title><h1>Back again</h1><p>Words.</p>');
    else res.writeHead(504, { 'Content-Type': 'text/html' }).end('<!doctype html><title>504 Gateway Timeout</title><h1>504</h1>');
    return;
  }
  if (path === '/hang') return; // Never responds.
  try {
    const file = join(root, normalize(path).replace(/^(\.\.[/\\])+/, ''));
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Not found</title><h1>404 here</h1>');
  }
}).listen(port, '127.0.0.1', () => console.log(`fixtures on ${port}`));
