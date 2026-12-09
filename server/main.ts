/**
 * Runs HyperSpace: `node dist/server.js`, or `npm start`. The site and its proxy come from one
 * address, which is what lets the browser read other sites' content without CORS problems.
 *
 *   PORT                  port to listen on (default 4173)
 *   HOST                  address to listen on (default 127.0.0.1, this computer only)
 *   VRB_TLS_CERT/_KEY     PEM files, to serve HTTPS: a headset needs it over a network
 *
 * Signing in with Google, which once set up is needed to use the app. These can go in
 * hyperspace.secrets.json in the working directory (see hyperspace.secrets.example.json; the files keep
 * the app's old name, so existing set-ups carry on), or the file
 * VRB_SECRETS_FILE names; environment variables take precedence over it. All three, or none:
 *   VRB_GOOGLE_CLIENT_ID, VRB_GOOGLE_CLIENT_SECRET
 *   VRB_PUBLIC_URL        where people reach the app, such as https://hyperspace.example.com
 *   VRB_ALLOWED_EMAILS    optional: addresses or @domains that may sign in, comma separated
 *   VRB_DATABASE          the accounts file (default hyperspace.db, in the working directory)
 *   VRB_MYSQL_HOST, _PORT, _USER, _PASSWORD, _DATABASE, _SSL, _SSL_CA   keep accounts in MySQL instead
 *   VRB_SMTP_HOST, _PORT, _SECURE, _USER, _PASSWORD, _FROM     send email by SMTP, not to the log
 *   VRB_CONTACT_EMAIL     where the contact form's messages go (needed once SMTP is set up)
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
import { loadSecrets } from './secrets';
import { createAppHandler } from './app';

const root = join(dirname(fileURLToPath(import.meta.url)), 'public');
const port = Number(process.env.PORT ?? 4173);
const host = process.env.HOST ?? '127.0.0.1';
const { VRB_TLS_CERT: cert, VRB_TLS_KEY: key } = process.env;

let api;
try {
  const secrets = loadSecrets(process.env);
  if (secrets.path) console.log(`Read private settings from ${secrets.path}`);
  secrets.warnings.forEach((warning) => console.warn(`Warning: ${warning}`));
  const options = apiOptionsFromEnv(secrets.env);
  api = createApi(options);
  // The accounts database is opened, and brought up to date, before anyone is let in.
  await api.ready;
  if (options.auth) console.log(options.auth.mysql ? `Accounts are kept in MySQL at ${options.auth.mysql.host}` : `Accounts are kept in ${options.auth.database}`);
  console.log(options.mail?.smtp ? `Email is sent through ${options.mail.smtp.host}` : 'SMTP is not set up: emails are written here instead of sent.');
  if (options.contactEmail) console.log(`Contact form messages go to ${options.contactEmail}`);
  else if (options.mail?.smtp) console.log('The contact form is off: set contactEmail (VRB_CONTACT_EMAIL) to turn it on.');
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
  console.log(`HyperSpace is running at ${cert && key ? 'https' : 'http'}://${shown}:${port}`);
  console.log(api.authRequired ? 'Signing in with Google is required to use the app.' : 'Sign-in is not set up: anyone who can reach this address can use it.');
});
