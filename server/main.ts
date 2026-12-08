/**
 * Runs Log Inn: `node dist/server.js`, or `npm start`. The site and its proxy come from one
 * address, which is what lets the browser read other sites' content without CORS problems.
 *
 *   PORT                  port to listen on (default 4173)
 *   HOST                  address to listen on (default 127.0.0.1, this computer only)
 *   VRB_TLS_CERT/_KEY     PEM files, to serve HTTPS: a headset needs it over a network
 *
 * Signing in with Google, which once set up is needed to use the app. All three, or none:
 *   VRB_GOOGLE_CLIENT_ID, VRB_GOOGLE_CLIENT_SECRET
 *   VRB_PUBLIC_URL        where people reach the app, such as https://inn.example.com
 *   VRB_ALLOWED_EMAILS    optional: addresses or @domains that may sign in, comma separated
 *   VRB_DATABASE          the accounts file (default log-inn.db, in the working directory)
 *
 *   VRB_TRUST_PROXY=1     behind a reverse proxy: take the caller's address from X-Forwarded-For
 *   VRB_PROXY_RATE, VRB_PROXY_BURST, VRB_PROXY_MB_PER_MIN   the proxy's limits, per person
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { apiOptionsFromEnv, createApi } from './api';
import { createAppHandler } from './app';

const root = join(dirname(fileURLToPath(import.meta.url)), 'public');
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';
const { VRB_TLS_CERT: cert, VRB_TLS_KEY: key } = process.env;

let api;
try {
  api = createApi(apiOptionsFromEnv(process.env));
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
const handler = createAppHandler(root, api);
const server = cert && key ? https.createServer({ cert: readFileSync(cert), key: readFileSync(key) }, handler) : http.createServer(handler);

server.on('error', (err: NodeJS.ErrnoException) => {
  console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT to use another.` : err.message);
  process.exit(1);
});
server.listen(port, host, () => {
  const shown = host === '0.0.0.0' ? 'localhost' : host;
  console.log(`Log Inn is running at ${cert && key ? 'https' : 'http'}://${shown}:${port}`);
  console.log(api.authRequired ? 'Signing in with Google is required.' : 'Sign-in is not set up: anyone who can reach this address can use it.');
});
