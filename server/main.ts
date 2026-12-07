/**
 * Runs Log Inn: `node dist/server.js`, or `npm start`. The site and its proxy come from one
 * address, which is what lets the browser read other sites' content without CORS problems.
 *
 *   PORT                  port to listen on (default 4173)
 *   HOST                  address to listen on (default 127.0.0.1, this computer only)
 *   VRB_TLS_CERT/_KEY     PEM files, to serve HTTPS: a headset needs it over a network
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAppHandler } from './app';

const root = join(dirname(fileURLToPath(import.meta.url)), 'public');
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';
const { VRB_TLS_CERT: cert, VRB_TLS_KEY: key } = process.env;

const handler = createAppHandler(root, { allowPrivate: process.env.VRB_ALLOW_PRIVATE === '1' });
const server = cert && key ? https.createServer({ cert: readFileSync(cert), key: readFileSync(key) }, handler) : http.createServer(handler);

server.on('error', (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT to use another.` : err.message);
  process.exit(1);
});
server.listen(port, host, () => {
  const shown = host === '0.0.0.0' ? 'localhost' : host;
  console.log(`Log Inn is running at ${cert && key ? 'https' : 'http'}://${shown}:${port}`);
});
