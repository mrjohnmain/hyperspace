/** The MySQL and SMTP settings: read from the secrets file or the environment, checked, and never repeated. */
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { apiOptionsFromEnv, createApi } from '../../server/api';
import { loadSecrets, parseSecrets } from '../../server/secrets';

const PASSWORD = 'TOPSECRET-pw';
const google = { google: { clientId: 'id', clientSecret: 'shh' }, publicUrl: 'https://inn.test' };
const mysql = { host: 'db.test', port: 3307, user: 'inn', password: PASSWORD, database: 'loginn', ssl: true };
const smtp = { host: 'smtp.test', port: 465, secure: true, user: 'mailer', password: PASSWORD, from: 'HyperSpace <inn@inn.test>' };

/** Runs `fn`, returning its error's message, which must not give the password away. */
function refusal(fn: () => unknown): string {
  try {
    fn();
  } catch (err) {
    const message = (err as Error).message;
    expect(message).not.toContain(PASSWORD);
    return message;
  }
  throw new Error('expected a refusal');
}

describe('MySQL and SMTP in the secrets file', () => {
  it('become environment settings, and then the server\'s options', () => {
    const env = parseSecrets({ ...google, mysql, smtp }, 'f.json');
    expect(env).toMatchObject({
      VRB_MYSQL_HOST: 'db.test',
      VRB_MYSQL_PORT: '3307',
      VRB_MYSQL_USER: 'inn',
      VRB_MYSQL_PASSWORD: PASSWORD,
      VRB_MYSQL_DATABASE: 'loginn',
      VRB_MYSQL_SSL: '1',
      VRB_SMTP_HOST: 'smtp.test',
      VRB_SMTP_PORT: '465',
      VRB_SMTP_SECURE: '1',
      VRB_SMTP_USER: 'mailer',
      VRB_SMTP_PASSWORD: PASSWORD,
      VRB_SMTP_FROM: 'HyperSpace <inn@inn.test>',
    });
    const options = apiOptionsFromEnv(env);
    expect(options.auth?.mysql).toEqual(mysql);
    expect(options.mail?.smtp).toEqual(smtp);
  });

  it('leaves MySQL and SMTP off when they\'re not given, keeping SQLite and the log', () => {
    const options = apiOptionsFromEnv(parseSecrets(google, 'f.json'));
    expect(options.auth?.mysql).toBeUndefined();
    expect(options.auth?.database).toBe('hyperspace.db');
    expect(options.mail).toBeUndefined();
  });

  it('takes just what\'s needed, with the rest defaulted', () => {
    const options = apiOptionsFromEnv(parseSecrets({ ...google, mysql: { host: 'h', user: 'u', database: 'd', sslCa: 'ca.pem' }, smtp: { host: 's', from: 'a@b.test' } }, 'f.json'));
    expect(options.auth?.mysql).toEqual({ host: 'h', user: 'u', database: 'd', sslCa: 'ca.pem' });
    expect(options.mail?.smtp).toEqual({ host: 's', from: 'a@b.test' });
  });

  it.each([
    [{ mysql: 'mysql://u:TOPSECRET-pw@h/d' }, /mysql should be an object/],
    [{ mysql: { ...mysql, host: undefined } }, /mysql\.host is needed/],
    [{ mysql: { ...mysql, database: '' } }, /mysql\.database should be a non-empty string/],
    [{ mysql: { ...mysql, port: '3306' } }, /mysql\.port should be a port number/],
    [{ mysql: { ...mysql, port: 70000 } }, /mysql\.port should be a port number/],
    [{ mysql: { ...mysql, ssl: 'yes' } }, /mysql\.ssl should be true or false/],
    [{ mysql: { ...mysql, password: 1234 } }, /mysql\.password should be a string/],
    [{ mysql: { ...mysql, passwd: PASSWORD } }, /unknown setting "mysql\.passwd"/],
    [{ smtp: { ...smtp, from: undefined } }, /smtp\.from is needed/],
    [{ smtp: { ...smtp, user: undefined } }, /smtp\.password needs smtp\.user/],
    [{ smtp: { ...smtp, secure: 1 } }, /smtp\.secure should be true or false/],
    [{ smtp: { ...smtp, pass: PASSWORD } }, /unknown setting "smtp\.pass"/],
  ])('refuses %j, without repeating the password', (bad, problem) => {
    expect(refusal(() => parseSecrets({ ...google, ...bad }, 'f.json'))).toMatch(problem);
  });

  it('refuses MySQL without sign-in, since it only holds accounts', () => {
    expect(refusal(() => apiOptionsFromEnv(parseSecrets({ mysql }, 'f.json')))).toMatch(/need sign-in with Google/);
  });

  it('checks the same settings given as environment variables', () => {
    const base = { VRB_GOOGLE_CLIENT_ID: 'id', VRB_GOOGLE_CLIENT_SECRET: 's', VRB_PUBLIC_URL: 'https://inn.test' };
    expect(refusal(() => apiOptionsFromEnv({ ...base, VRB_MYSQL_HOST: 'h', VRB_MYSQL_PASSWORD: PASSWORD }))).toMatch(/MySQL needs VRB_MYSQL_USER and VRB_MYSQL_DATABASE/);
    expect(refusal(() => apiOptionsFromEnv({ ...base, VRB_MYSQL_HOST: 'h', VRB_MYSQL_USER: 'u', VRB_MYSQL_DATABASE: 'd', VRB_MYSQL_PORT: 'x' }))).toMatch(/VRB_MYSQL_PORT/);
    expect(refusal(() => apiOptionsFromEnv({ ...base, VRB_MYSQL_HOST: 'h', VRB_MYSQL_USER: 'u', VRB_MYSQL_DATABASE: 'd', VRB_MYSQL_SSL: 'maybe' }))).toMatch(/VRB_MYSQL_SSL/);
    expect(refusal(() => apiOptionsFromEnv({ VRB_SMTP_HOST: 'h', VRB_SMTP_PASSWORD: PASSWORD }))).toMatch(/needs VRB_SMTP_FROM/);
    expect(refusal(() => apiOptionsFromEnv({ VRB_SMTP_HOST: 'h', VRB_SMTP_FROM: 'a@b.c', VRB_SMTP_PASSWORD: PASSWORD }))).toMatch(/VRB_SMTP_PASSWORD needs VRB_SMTP_USER/);
    expect(apiOptionsFromEnv({ ...base, VRB_MYSQL_HOST: 'h', VRB_MYSQL_USER: 'u', VRB_MYSQL_DATABASE: 'd', VRB_MYSQL_SSL: 'true' }).auth?.mysql).toEqual({ host: 'h', user: 'u', database: 'd', ssl: true });
  });

  describe('in a file', () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'hyperspace-secrets-'));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    it('gives way to the environment, and never quotes a broken file\'s password', () => {
      const path = join(dir, 'hyperspace.secrets.json');
      writeFileSync(path, JSON.stringify({ ...google, mysql, smtp }));
      chmodSync(path, 0o600);
      expect(loadSecrets({ VRB_MYSQL_PASSWORD: 'from-env' }, dir).env.VRB_MYSQL_PASSWORD).toBe('from-env');
      writeFileSync(path, `{ "mysql": { "password": "${PASSWORD}", } }`);
      expect(refusal(() => loadSecrets({}, dir))).toMatch(/isn't valid JSON/);
    });
  });

  it('says plainly when MySQL can\'t be reached, without the password', async () => {
    const api = createApi({
      auth: { clientId: 'c', clientSecret: 's', publicUrl: 'https://inn.test', database: ':memory:', mysql: { host: '127.0.0.1', port: 1, user: 'u', password: PASSWORD, database: 'd' } },
    });
    const error = await api.ready.then(
      () => null,
      (err: Error) => err,
    );
    expect(error?.message).toMatch(/Couldn't open the MySQL accounts database at 127\.0\.0\.1:1/);
    expect(error?.message).not.toContain(PASSWORD);
    await api.close();
  });
});
