import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { apiOptionsFromEnv } from '../../server/api';
import { loadSecrets, parseSecrets } from '../../server/secrets';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hyperspace-secrets-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const write = (data: unknown, name = 'hyperspace.secrets.json') => {
  const path = join(dir, name);
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
  chmodSync(path, 0o600);
  return path;
};
const full = { google: { clientId: 'id-123', clientSecret: 'shh' }, publicUrl: 'https://inn.test', allowedEmails: ['a@x.test', '@team.test'], database: 'accounts.db' };

describe('the secrets file', () => {
  it('turns sign-in on from the file alone', () => {
    const path = write(full);
    const { env, path: read, warnings } = loadSecrets({}, dir);
    expect(read).toBe(path);
    expect(warnings).toEqual([]);
    expect(apiOptionsFromEnv(env).auth).toMatchObject({ clientId: 'id-123', clientSecret: 'shh', publicUrl: 'https://inn.test', allowedEmails: ['a@x.test', '@team.test'], database: 'accounts.db' });
  });

  it('is optional: without one, the environment alone decides', () => {
    expect(loadSecrets({ VRB_PUBLIC_URL: 'https://x.test' }, dir)).toEqual({ env: { VRB_PUBLIC_URL: 'https://x.test' }, warnings: [] });
  });

  it('gives way to environment variables, so a deployment can override it', () => {
    write(full);
    const { env } = loadSecrets({ VRB_GOOGLE_CLIENT_SECRET: 'from-env', VRB_PUBLIC_URL: '' }, dir);
    expect(env.VRB_GOOGLE_CLIENT_SECRET).toBe('from-env');
    // An empty variable doesn't blank out the file's setting.
    expect(env.VRB_PUBLIC_URL).toBe('https://inn.test');
  });

  it('can be somewhere else, named by VRB_SECRETS_FILE, which must then exist', () => {
    write(full, 'elsewhere.json');
    expect(loadSecrets({ VRB_SECRETS_FILE: 'elsewhere.json' }, dir).env.VRB_GOOGLE_CLIENT_ID).toBe('id-123');
    expect(() => loadSecrets({ VRB_SECRETS_FILE: 'missing.json' }, dir)).toThrow(/isn't there/);
  });

  it('stops the server when it\'s there but broken, rather than starting it open', () => {
    write('{ "google": { "clientId": ');
    expect(() => loadSecrets({}, dir)).toThrow(/isn't valid JSON/);
  });

  it('says what\'s wrong with a setting', () => {
    expect(() => parseSecrets({ google: { clientId: '' } }, 'f.json')).toThrow('f.json: google.clientId should be a non-empty string');
    expect(() => parseSecrets({ google: { clientID: 'x' } }, 'f.json')).toThrow('unknown setting "google.clientID"');
    expect(() => parseSecrets({ allowedEmails: '@team.test' }, 'f.json')).toThrow(/allowedEmails should be a list/);
    expect(() => parseSecrets({ secret: 'x' }, 'f.json')).toThrow('unknown setting "secret"');
  });

  it('warns when other users on the computer could read it', () => {
    const path = write(full);
    chmodSync(path, 0o644);
    expect(loadSecrets({}, dir).warnings[0]).toMatch(/chmod 600/);
  });

  it('matches the example file\'s shape', async () => {
    const { readFileSync } = await import('node:fs');
    const example = JSON.parse(readFileSync(new URL('../../hyperspace.secrets.example.json', import.meta.url), 'utf8'));
    expect(() => parseSecrets(example, 'example')).not.toThrow();
  });
});
