/**
 * The server's private settings, such as the Google sign-in credentials, kept in a JSON file out
 * of version control: hyperspace.secrets.json in the directory the server is started in, or the file
 * VRB_SECRETS_FILE names. Environment variables of the same settings take precedence over it, so a
 * deployment can set them either way. See hyperspace.secrets.example.json for the shape.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

export const SECRETS_FILE = 'hyperspace.secrets.json';

export interface SecretsFile {
  google?: { clientId?: string; clientSecret?: string };
  publicUrl?: string;
  allowedEmails?: string[];
  database?: string;
  /** Keeps the accounts in MySQL instead of the SQLite file. */
  mysql?: { host?: string; port?: number; user?: string; password?: string; database?: string; ssl?: boolean; sslCa?: string };
  /** Sends email by SMTP; without it, emails are written to the log. */
  smtp?: { host?: string; port?: number; secure?: boolean; user?: string; password?: string; from?: string };
  /** Where the contact form's messages are sent. */
  contactEmail?: string;
}

/** Where the file is: named by VRB_SECRETS_FILE, or the default in the working directory. */
export function secretsPath(env: NodeJS.ProcessEnv, cwd = process.cwd()): string {
  return resolve(cwd, env.VRB_SECRETS_FILE || SECRETS_FILE);
}

/** Checks the file's contents, as settings named as their environment variables are. Throws, saying what's wrong. */
export function parseSecrets(data: unknown, path: string): NodeJS.ProcessEnv {
  const fail = (problem: string): never => {
    throw new Error(`${path}: ${problem}`);
  };
  if (typeof data !== 'object' || data === null || Array.isArray(data)) fail('should be a JSON object');
  const secrets = data as Record<string, unknown>;
  const known = new Set(['google', 'publicUrl', 'allowedEmails', 'database', 'mysql', 'smtp', 'contactEmail']);
  for (const key of Object.keys(secrets)) if (!known.has(key)) fail(`unknown setting "${key}"`);
  const text = (value: unknown, name: string) => {
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || !value.trim()) fail(`${name} should be a non-empty string`);
    return (value as string).trim();
  };
  const google = secrets.google;
  if (google !== undefined && (typeof google !== 'object' || google === null || Array.isArray(google))) fail('google should be an object with clientId and clientSecret');
  const g = (google ?? {}) as Record<string, unknown>;
  for (const key of Object.keys(g)) if (key !== 'clientId' && key !== 'clientSecret') fail(`unknown setting "google.${key}"`);
  const allowed = secrets.allowedEmails;
  if (allowed !== undefined && (!Array.isArray(allowed) || allowed.some((entry) => typeof entry !== 'string'))) fail('allowedEmails should be a list of addresses or @domains');
  /** An optional object of known keys. Only ever names a setting in a complaint, never its value. */
  const section = (name: string, keys: string[], required: string[]) => {
    const value = secrets[name];
    if (value === undefined) return undefined;
    if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${name} should be an object with ${required.join(', ')}`);
    const object = value as Record<string, unknown>;
    for (const key of Object.keys(object)) if (!keys.includes(key)) fail(`unknown setting "${name}.${key}"`);
    for (const key of required) if (object[key] === undefined) fail(`${name}.${key} is needed`);
    return object;
  };
  const port = (value: unknown, name: string) => {
    if (value === undefined) return undefined;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 65535) fail(`${name} should be a port number`);
    return String(value);
  };
  const flag = (value: unknown, name: string) => {
    if (value === undefined) return undefined;
    if (typeof value !== 'boolean') fail(`${name} should be true or false`);
    return value ? '1' : '0';
  };
  /** A password may be anything, spaces and all, but must be a string. */
  const password = (value: unknown, name: string) => {
    if (value === undefined) return undefined;
    if (typeof value !== 'string') fail(`${name} should be a string`);
    return value as string;
  };
  const mysql = section('mysql', ['host', 'port', 'user', 'password', 'database', 'ssl', 'sslCa'], ['host', 'user', 'database']);
  const smtp = section('smtp', ['host', 'port', 'secure', 'user', 'password', 'from'], ['host', 'from']);
  if (smtp && smtp.password !== undefined && smtp.user === undefined) fail('smtp.password needs smtp.user as well');
  const env: NodeJS.ProcessEnv = {};
  const set = (name: string, value: string | undefined) => {
    if (value !== undefined) env[name] = value;
  };
  set('VRB_GOOGLE_CLIENT_ID', text(g.clientId, 'google.clientId'));
  set('VRB_GOOGLE_CLIENT_SECRET', text(g.clientSecret, 'google.clientSecret'));
  set('VRB_PUBLIC_URL', text(secrets.publicUrl, 'publicUrl'));
  set('VRB_DATABASE', text(secrets.database, 'database'));
  if (allowed) set('VRB_ALLOWED_EMAILS', (allowed as string[]).join(','));
  const contact = text(secrets.contactEmail, 'contactEmail');
  if (contact !== undefined && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(contact)) fail('contactEmail should be an email address');
  set('VRB_CONTACT_EMAIL', contact);
  if (mysql) {
    set('VRB_MYSQL_HOST', text(mysql.host, 'mysql.host'));
    set('VRB_MYSQL_PORT', port(mysql.port, 'mysql.port'));
    set('VRB_MYSQL_USER', text(mysql.user, 'mysql.user'));
    set('VRB_MYSQL_PASSWORD', password(mysql.password, 'mysql.password'));
    set('VRB_MYSQL_DATABASE', text(mysql.database, 'mysql.database'));
    set('VRB_MYSQL_SSL', flag(mysql.ssl, 'mysql.ssl'));
    set('VRB_MYSQL_SSL_CA', text(mysql.sslCa, 'mysql.sslCa'));
  }
  if (smtp) {
    set('VRB_SMTP_HOST', text(smtp.host, 'smtp.host'));
    set('VRB_SMTP_PORT', port(smtp.port, 'smtp.port'));
    set('VRB_SMTP_SECURE', flag(smtp.secure, 'smtp.secure'));
    set('VRB_SMTP_USER', text(smtp.user, 'smtp.user'));
    set('VRB_SMTP_PASSWORD', password(smtp.password, 'smtp.password'));
    set('VRB_SMTP_FROM', text(smtp.from, 'smtp.from'));
  }
  return env;
}

export interface LoadedSecrets {
  /** The settings the server runs with: the file's, then the environment's on top. */
  env: NodeJS.ProcessEnv;
  /** The file read, if there was one. */
  path?: string;
  /** Things worth saying, such as a file anyone on the machine can read. */
  warnings: string[];
}

/**
 * Reads the secrets file, if there is one, under the environment. No file is fine: everything can
 * come from the environment, or sign-in is simply off. A file that's there but broken stops the
 * server, rather than letting it start open by mistake.
 */
export function loadSecrets(env: NodeJS.ProcessEnv, cwd = process.cwd()): LoadedSecrets {
  const path = secretsPath(env, cwd);
  if (!existsSync(path)) {
    if (env.VRB_SECRETS_FILE) throw new Error(`VRB_SECRETS_FILE names ${path}, which isn't there`);
    return { env, warnings: [] };
  }
  let data: unknown;
  try {
    // Without the byte-order mark some editors start a file with.
    data = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    // Only where, not the parser's message: that can quote the file, secrets and all, into the log.
    const where = err instanceof Error ? /at position \d+(?: \(line \d+ column \d+\))?/.exec(err.message)?.[0] : undefined;
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    throw new Error(`${path} isn't valid JSON${where ? `: the problem is ${where}` : code ? ` (${code})` : ''}`);
  }
  const warnings: string[] = [];
  // Group or world readable: anyone else on the machine could read the client secret.
  if (process.platform !== 'win32' && (statSync(path).mode & 0o077) !== 0) {
    warnings.push(`${path} can be read by other users on this computer; \`chmod 600 ${path}\` keeps it to you`);
  }
  // Defined environment variables win, so that a deployment can override the file.
  const defined = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined && value !== ''));
  return { env: { ...parseSecrets(data, path), ...defined }, path, warnings };
}
