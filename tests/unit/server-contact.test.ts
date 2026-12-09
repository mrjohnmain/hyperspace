/** The contact form's route, POST /api/contact, on a real port, with a stand-in for email. */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { apiOptionsFromEnv, createApi, type Api, type ApiOptions } from '../../server/api';
import { contactEmail, type MailMessage } from '../../server/mailer';
import { parseSecrets } from '../../server/secrets';
import { sqliteStore } from '../../server/store-sqlite';

const SAME = { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
const GOOD = { name: 'Ada Lovelace', email: 'Ada@Example.test', message: 'Hello there, I like your cabins.', website: '' };

let api: Api | null = null;
let server: http.Server | null = null;
afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()));
  await api?.close();
  api = server = null;
});

/** Starts the routes, collecting what would be emailed. */
async function start(options: Partial<ApiOptions> = {}, withTransport = true) {
  const sent: (MailMessage & { from: string })[] = [];
  const logged: string[] = [];
  api = createApi({
    contactEmail: 'owner@hyperspace.test',
    mail: withTransport ? { transport: { send: async (message) => void sent.push(message) }, from: 'HyperSpace <hello@hyperspace.test>' } : { log: (line) => logged.push(line) },
    trustProxy: true,
    ...options,
  });
  const handler = api;
  server = http.createServer((req, res) => {
    if (!handler.handle(req, res)) res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (body: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}/api/contact`, { method: 'POST', headers: { ...SAME, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: res.status, body: (await res.json()) as { ok?: boolean; error?: string; field?: string }, headers: res.headers };
  };
  return { base, post, sent, logged };
}

describe('the contact form', () => {
  it('emails the message to the contact address, with replies going to the sender', async () => {
    const { post, sent } = await start();
    const res = await post(GOOD);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: 'owner@hyperspace.test', from: 'HyperSpace <hello@hyperspace.test>', replyTo: 'ada@example.test', subject: 'HyperSpace contact: Ada Lovelace' });
    expect(sent[0].text).toContain('Hello there, I like your cabins.');
    expect(sent[0].text).toContain('Ada Lovelace <ada@example.test>');
  });

  it('escapes what was written in the HTML version', async () => {
    const { post, sent } = await start();
    await post({ ...GOOD, name: 'Eve <b>', message: '<script>alert(1)</script> & more\nsecond line' });
    expect(sent[0].html).not.toContain('<script>');
    expect(sent[0].html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; &amp; more\nsecond line');
    expect(sent[0].html).toContain('Eve &lt;b&gt;');
    expect(sent[0].subject).toBe('HyperSpace contact: Eve <b>');
  });

  it('answers a bot that fills in the hidden field as if it were sent, and sends nothing', async () => {
    const { post, sent } = await start();
    expect(await post({ ...GOOD, website: 'https://spam.test' })).toMatchObject({ status: 200, body: { ok: true } });
    // Even when the rest is nonsense, so that it learns nothing.
    expect(await post({ website: 'x' })).toMatchObject({ status: 200, body: { ok: true } });
    expect(sent).toHaveLength(0);
  });

  it.each([
    ['name', { name: '' }, 'Please give your name'],
    ['name', { name: '   ' }, 'Please give your name'],
    ['name', { name: undefined }, 'Please give your name'],
    ['name', { name: 42 }, 'Please give your name'],
    ['name', { name: 'x'.repeat(101) }, 'at most 100 characters'],
    ['name', { name: 'Ada\u0007' }, 'characters that can'],
    ['email', { email: '' }, 'Please give your email address'],
    ['email', { email: 'not an address' }, 'look like an email address'],
    ['email', { email: 'a@b' }, 'look like an email address'],
    ['email', { email: `${'a'.repeat(250)}@x.test` }, 'at most 254 characters'],
    ['message', { message: 'too short' }, 'at least 10 characters'],
    ['message', { message: '          a         ' }, 'at least 10 characters'],
    ['message', { message: undefined }, 'at least 10 characters'],
    ['message', { message: 'x'.repeat(5001) }, 'at most 5000 characters'],
  ])('refuses a bad %s: %j', async (field, change, error) => {
    const { post, sent } = await start();
    const res = await post({ ...GOOD, ...change });
    expect(res.status).toBe(400);
    expect(res.body.field).toBe(field);
    expect(res.body.error).toContain(error);
    expect(sent).toHaveLength(0);
  });

  it('accepts the longest name, address and message allowed', async () => {
    const { post, sent } = await start();
    const email = `${'a'.repeat(64)}@${'b'.repeat(180)}.test`;
    expect(email.length).toBeLessThanOrEqual(254);
    expect((await post({ name: 'n'.repeat(100), email, message: 'm'.repeat(5000) })).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it.each([
    ['name', { name: 'Eve\r\nBcc: victim@x.test' }],
    ['name', { name: 'Eve\nBcc: victim@x.test' }],
    ['email', { email: 'eve@x.test\r\nBcc: victim@x.test' }],
    ['email', { email: 'eve@x.test\rBcc: victim@x.test' }],
  ])('refuses a line break in the %s, which could add headers', async (field, change) => {
    const { post, sent } = await start();
    const res = await post({ ...GOOD, ...change });
    expect(res.status).toBe(400);
    expect(res.body.field).toBe(field);
    expect(res.body.error).toMatch(/one line/);
    expect(sent).toHaveLength(0);
  });

  it('builds a message whose headers are one line, whatever it\'s given', () => {
    const message = contactEmail({ name: 'Eve\r\nBcc: x@y.test', email: 'eve@x.test', message: 'hi\r\nthere', to: 'o@x.test' });
    expect(message.subject).not.toMatch(/[\r\n]/);
    expect(message.replyTo).not.toMatch(/[\r\n]/);
  });

  it('allows a few messages an hour from one address, then asks them to wait', async () => {
    const { post, sent } = await start();
    const from = { 'x-forwarded-for': '203.0.113.5' };
    for (let i = 0; i < 5; i++) expect((await post(GOOD, from)).status).toBe(200);
    const refused = await post(GOOD, from);
    expect(refused.status).toBe(429);
    expect(refused.body.error).toMatch(/try again in an hour/);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    // Someone else is unaffected.
    expect((await post(GOOD, { 'x-forwarded-for': '203.0.113.6' })).status).toBe(200);
    expect(sent).toHaveLength(6);
  });

  it('caps the messages from everyone together in a day', async () => {
    const { post, sent } = await start({ limits: { contactPerDay: 3 } });
    for (let i = 0; i < 3; i++) expect((await post(GOOD, { 'x-forwarded-for': `203.0.113.${i}` })).status).toBe(200);
    const refused = await post(GOOD, { 'x-forwarded-for': '203.0.113.99' });
    expect(refused.status).toBe(429);
    expect(refused.body.error).toMatch(/busy today/);
    expect(sent).toHaveLength(3);
  });

  it('comes back after the hour', async () => {
    let now = Date.now();
    const { post } = await start({ now: () => now, limits: { contactPerHour: 1 } });
    expect((await post(GOOD)).status).toBe(200);
    expect((await post(GOOD)).status).toBe(429);
    now += 60 * 60 * 1000 + 1;
    expect((await post(GOOD)).status).toBe(200);
  });

  it('says the form isn\'t set up when email would really be sent but has nowhere to go', async () => {
    const { post, sent } = await start({ contactEmail: undefined });
    const res = await post(GOOD);
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('The contact form isn\'t set up on this server.');
    expect(sent).toHaveLength(0);
    // The same with SMTP set up: refused before any connection is tried.
    await api!.close();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    const smtp = await start({ contactEmail: undefined, mail: { smtp: { host: '127.0.0.1', port: 1, from: 'x@y.test' } } });
    expect((await smtp.post(GOOD)).status).toBe(503);
  });

  it('writes the message to the log when SMTP isn\'t set up, with or without a contact address', async () => {
    const { post, logged } = await start({ contactEmail: undefined }, false);
    expect((await post(GOOD)).status).toBe(200);
    expect(logged[0]).toContain('Subject: HyperSpace contact: Ada Lovelace');
    expect(logged[0]).toContain('Reply-To: ada@example.test');
    expect(logged[0]).toContain('Hello there, I like your cabins.');
  });

  it('reports an email that couldn\'t be sent', async () => {
    const { post } = await start({ mail: { transport: { send: async () => Promise.reject(new Error('SMTP down')) } } });
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    try {
      expect((await post(GOOD)).status).toBe(502);
    } finally {
      console.error = original;
    }
    expect(errors).toHaveLength(1);
  });

  it('works for visitors who aren\'t signed in, when sign-in is set up', async () => {
    const store = sqliteStore(':memory:');
    const { post, sent } = await start({ auth: { clientId: 'c', clientSecret: 's', publicUrl: 'https://hyperspace.test', database: ':memory:', store } });
    expect(api!.authRequired).toBe(true);
    expect((await post(GOOD)).status).toBe(200);
    expect(sent).toHaveLength(1);
    await store.close();
  });

  it('refuses other sites, and anything but a JSON POST', async () => {
    const { base, post, sent } = await start();
    expect((await post(GOOD, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await post(GOOD, { 'sec-fetch-site': 'same-site' })).status).toBe(403);
    // Without Sec-Fetch-Site, judged by Origin.
    const noFetchSite = await fetch(`${base}/api/contact`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.test' }, body: JSON.stringify(GOOD) });
    expect(noFetchSite.status).toBe(403);
    expect((await post(GOOD, { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await post('{ not json')).status).toBe(400);
    expect((await post([GOOD])).status).toBe(400);
    const get = await fetch(`${base}/api/contact`);
    expect(get.status).toBe(405);
    expect(get.headers.get('allow')).toBe('POST');
    expect(sent).toHaveLength(0);
  });

  it('refuses a body that\'s too big', async () => {
    const { post, sent } = await start();
    const res = await post({ ...GOOD, message: 'x'.repeat(40 * 1024) });
    expect(res.status).toBe(413);
    expect(sent).toHaveLength(0);
  });
});

describe('the contact address setting', () => {
  it('is read from VRB_CONTACT_EMAIL, and checked', () => {
    expect(apiOptionsFromEnv({ VRB_CONTACT_EMAIL: 'Owner@Hyperspace.test' }).contactEmail).toBe('owner@hyperspace.test');
    expect(apiOptionsFromEnv({}).contactEmail).toBeUndefined();
    expect(() => apiOptionsFromEnv({ VRB_CONTACT_EMAIL: 'nobody' })).toThrow(/VRB_CONTACT_EMAIL should be an email address/);
  });

  it('can be kept in the secrets file as contactEmail', () => {
    expect(parseSecrets({ contactEmail: 'owner@hyperspace.test' }, 'f').VRB_CONTACT_EMAIL).toBe('owner@hyperspace.test');
    expect(() => parseSecrets({ contactEmail: 'nobody' }, 'f')).toThrow(/contactEmail should be an email address/);
    expect(() => parseSecrets({ contactEmail: 5 }, 'f')).toThrow(/contactEmail should be a non-empty string/);
  });
});
