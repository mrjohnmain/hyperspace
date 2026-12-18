import { isIP } from 'node:net';

export const DEFAULT_COOKIE_JAR_LIMITS = {
  maxJars: 1000,
  maxCookiesPerHost: 50,
  maxCookiesPerJar: 200,
  maxNameBytes: 256,
  maxValueBytes: 4096,
  maxPairBytes: 4096,
  maxPathBytes: 1024,
  maxSetCookieBytes: 8192,
  maxSetCookieHeaders: 100,
  maxJarBytes: 65536,
  maxCookieHeaderBytes: 16384,
  jarTtlMs: 2 * 60 * 60 * 1000,
  maxJarLifetimeMs: 24 * 60 * 60 * 1000,
  maxCookieAgeMs: 400 * 24 * 60 * 60 * 1000,
} as const;

export const MAX_JAR_KEY_BYTES = 256;

export interface CookieJarOptions {
  maxJars?: number;
  maxCookiesPerHost?: number;
  maxCookiesPerJar?: number;
  maxNameBytes?: number;
  maxValueBytes?: number;
  maxPairBytes?: number;
  maxPathBytes?: number;
  maxSetCookieBytes?: number;
  maxSetCookieHeaders?: number;
  maxJarBytes?: number;
  maxCookieHeaderBytes?: number;
  jarTtlMs?: number;
  maxJarLifetimeMs?: number;
  maxCookieAgeMs?: number;
  now?: () => number;
}

export interface CookieJarLimits {
  maxJars: number;
  maxCookiesPerHost: number;
  maxCookiesPerJar: number;
  maxNameBytes: number;
  maxValueBytes: number;
  maxPairBytes: number;
  maxPathBytes: number;
  maxSetCookieBytes: number;
  maxSetCookieHeaders: number;
  maxJarBytes: number;
  maxCookieHeaderBytes: number;
  jarTtlMs: number;
  maxJarLifetimeMs: number;
  maxCookieAgeMs: number;
}

export type SameSite = 'Strict' | 'Lax' | 'None';

export interface StoredCookie {
  readonly host: string;
  readonly name: string;
  readonly value: string;
  readonly path: string;
  readonly secure: boolean;
  readonly httpOnly: boolean;
  readonly sameSite: SameSite | null;
  readonly expiresAt: number | null;
  readonly createdAt: number;
  readonly lastAccessedAt: number;
  readonly sizeBytes: number;
  readonly hostOnly: true;
}

export interface SetCookieResult {
  readonly outcome: 'stored' | 'replaced' | 'deleted' | 'ignored';
  readonly name?: string;
  readonly reason?: string;
  readonly cookie?: StoredCookie;
}

export interface CookieSendOptions {
  origin?: string | URL;
  initiator?: string | URL;
  siteForCookies?: string | URL;
  sameOrigin?: boolean;
  maxCookieHeaderBytes?: number;
}

export interface JarSweepResult {
  readonly jarsRemoved: number;
  readonly cookiesRemoved: number;
}

export class CookieJarError extends Error {
  constructor(
    public readonly code: 'invalid-jar-key' | 'invalid-url' | 'invalid-options' | 'invalid-origin',
    message: string,
  ) {
    super(message);
    this.name = 'CookieJarError';
  }
}

interface JarState {
  cookies: Map<string, StoredCookie>;
  createdAt: number;
  lastAccess: number;
}

const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const CONTROL_OR_NON_ASCII = /[^\x20-\x7E]/;

function utf8Length(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

function isCookieOctet(code: number): boolean {
  return code === 0x21 || (code >= 0x23 && code <= 0x2b) || (code >= 0x2d && code <= 0x3a) || (code >= 0x3c && code <= 0x5b) || (code >= 0x5d && code <= 0x7e);
}

function validCookieValue(value: string): boolean {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    for (let i = 1; i < value.length - 1; i++) if (!isCookieOctet(value.charCodeAt(i))) return false;
    return true;
  }
  for (let i = 0; i < value.length; i++) if (!isCookieOctet(value.charCodeAt(i))) return false;
  return true;
}

function trimSpaces(value: string): string {
  return value.replace(/^ +| +$/g, '');
}

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

function parseHttpUrl(raw: string | URL): URL {
  let url: URL;
  try {
    url = raw instanceof URL ? new URL(raw.href) : new URL(raw);
  } catch {
    throw new CookieJarError('invalid-url', 'Cookie URL must be an absolute URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new CookieJarError('invalid-url', 'Cookies are only available for http and https URLs');
  }
  if (url.username || url.password) {
    throw new CookieJarError('invalid-url', 'Cookie URLs must not contain credentials');
  }
  if (!url.hostname) throw new CookieJarError('invalid-url', 'Cookie URL must have a host');
  return url;
}

function canonicalHost(url: URL): string {
  return stripBrackets(url.hostname.toLowerCase());
}

function normalizeDomain(raw: string): string | null {
  let domain = trimSpaces(raw).toLowerCase();
  if (domain.startsWith('.')) domain = domain.slice(1);
  domain = stripBrackets(domain);
  if (!domain || domain.length > 253 || domain.startsWith('.') || /\s/.test(domain)) return null;
  if (domain.includes(':')) {
    if (isIP(domain) !== 6) return null;
    try { return stripBrackets(new URL(`http://[${domain}]/`).hostname.toLowerCase()); } catch { return null; }
  }
  const trailing = domain.endsWith('.');
  const body = trailing ? domain.slice(0, -1) : domain;
  const labels = body.split('.');
  if (labels.some((label) => !label || label.length > 63 || !/^[a-z0-9-]+$/.test(label) || label.startsWith('-') || label.endsWith('-'))) return null;
  return trailing ? `${body}.` : body;
}

function originOf(raw: string | URL): string {
  const url = parseHttpUrl(raw);
  return url.origin;
}

function defaultPath(pathname: string): string {
  if (!pathname.startsWith('/') || pathname === '/') return '/';
  const lastSlash = pathname.lastIndexOf('/');
  if (lastSlash <= 0) return '/';
  return pathname.slice(0, lastSlash);
}

function pathMatches(cookiePath: string, requestPath: string): boolean {
  if (cookiePath === requestPath) return true;
  if (!requestPath.startsWith(cookiePath)) return false;
  if (cookiePath.endsWith('/')) return true;
  return requestPath.charAt(cookiePath.length) === '/';
}

function cookieKey(host: string, path: string, name: string): string {
  return `${host}\n${path}\n${name}`;
}

function cookieSize(cookie: Pick<StoredCookie, 'name' | 'value' | 'path'>): number {
  return utf8Length(cookie.name) + utf8Length(cookie.value) + utf8Length(cookie.path);
}

function cloneCookie(cookie: StoredCookie): StoredCookie {
  return { ...cookie };
}

function validateLimits(options: CookieJarOptions): CookieJarLimits {
  const out = { ...DEFAULT_COOKIE_JAR_LIMITS } as { -readonly [K in keyof typeof DEFAULT_COOKIE_JAR_LIMITS]: number };
  const keys = Object.keys(DEFAULT_COOKIE_JAR_LIMITS) as (keyof typeof DEFAULT_COOKIE_JAR_LIMITS)[];
  for (const key of keys) {
    const value = options[key];
    if (value === undefined) continue;
    const integerOkay = key === 'jarTtlMs' || key === 'maxJarLifetimeMs' || key === 'maxCookieAgeMs';
    if (typeof value !== 'number' || Number.isNaN(value) || value < 0 || (!integerOkay && !Number.isSafeInteger(value)) || (integerOkay && value !== Infinity && !Number.isSafeInteger(value))) {
      throw new CookieJarError('invalid-options', `${key} must be a non-negative safe integer${integerOkay ? ' or Infinity' : ''}`);
    }
    out[key] = value;
  }
  if (typeof options.now !== 'undefined' && typeof options.now !== 'function') {
    throw new CookieJarError('invalid-options', 'now must be a function');
  }
  return out;
}

export function validateJarKey(jarKey: string): string {
  if (typeof jarKey !== 'string' || jarKey.length === 0) {
    throw new CookieJarError('invalid-jar-key', 'Jar key must be a non-empty string');
  }
  if (utf8Length(jarKey) > MAX_JAR_KEY_BYTES) {
    throw new CookieJarError('invalid-jar-key', `Jar key must be at most ${MAX_JAR_KEY_BYTES} bytes`);
  }
  if (/[\x00-\x1F\x7F]/.test(jarKey)) {
    throw new CookieJarError('invalid-jar-key', 'Jar key must not contain control characters');
  }
  return jarKey;
}

interface ParsedSetCookie {
  name: string;
  value: string;
  path: string;
  secure: boolean;
  httpOnly: boolean;
  sameSite: SameSite | null;
  expiresAt: number | null;
  deletion: boolean;
}

function parseSetCookie(header: string, url: URL, now: number, limits: CookieJarLimits): ParsedSetCookie | { ignored: string } {
  if (typeof header !== 'string' || header.length === 0) return { ignored: 'empty Set-Cookie header' };
  if (CONTROL_OR_NON_ASCII.test(header)) return { ignored: 'Set-Cookie contains control or non-ASCII characters' };
  if (utf8Length(header) > limits.maxSetCookieBytes) return { ignored: 'Set-Cookie header exceeds size cap' };

  const parts = header.split(';');
  const pair = parts[0];
  const equals = pair.indexOf('=');
  if (equals < 0) return { ignored: 'Set-Cookie pair is missing =' };
  const name = trimSpaces(pair.slice(0, equals));
  const value = trimSpaces(pair.slice(equals + 1));
  if (!name || !TOKEN.test(name)) return { ignored: 'invalid cookie name' };
  if (utf8Length(name) > limits.maxNameBytes) return { ignored: 'cookie name exceeds size cap' };
  if (utf8Length(value) > limits.maxValueBytes) return { ignored: 'cookie value exceeds size cap' };
  if (utf8Length(name) + utf8Length(value) > limits.maxPairBytes) return { ignored: 'cookie name/value pair exceeds size cap' };
  if (!validCookieValue(value)) return { ignored: 'invalid cookie value' };

  let path: string | null = null;
  let domain: string | null = null;
  let secure = false;
  let httpOnly = false;
  let sameSite: SameSite | null = null;
  let expiresRaw: string | null = null;
  let maxAgeRaw: string | null = null;

  for (const rawPart of parts.slice(1)) {
    if (trimSpaces(rawPart) === '') continue;
    const attrEq = rawPart.indexOf('=');
    const attrName = trimSpaces(attrEq < 0 ? rawPart : rawPart.slice(0, attrEq)).toLowerCase();
    const attrValue = attrEq < 0 ? null : trimSpaces(rawPart.slice(attrEq + 1));
    if (!attrName) return { ignored: 'malformed cookie attribute' };
    switch (attrName) {
      case 'path': {
        if (attrValue === null) return { ignored: 'Path attribute is missing a value' };
        path = attrValue;
        break;
      }
      case 'domain': {
        if (attrValue === null) return { ignored: 'Domain attribute is missing a value' };
        domain = attrValue;
        break;
      }
      case 'secure': {
        if (attrValue !== null) return { ignored: 'Secure attribute must not have a value' };
        secure = true;
        break;
      }
      case 'httponly': {
        if (attrValue !== null) return { ignored: 'HttpOnly attribute must not have a value' };
        httpOnly = true;
        break;
      }
      case 'samesite': {
        if (attrValue === null) return { ignored: 'SameSite attribute is missing a value' };
        const lowered = attrValue.toLowerCase();
        if (lowered === 'strict') sameSite = 'Strict';
        else if (lowered === 'lax') sameSite = 'Lax';
        else if (lowered === 'none') sameSite = 'None';
        else sameSite = null;
        break;
      }
      case 'expires': {
        if (attrValue === null) return { ignored: 'Expires attribute is missing a value' };
        expiresRaw = attrValue;
        break;
      }
      case 'max-age': {
        if (attrValue === null) return { ignored: 'Max-Age attribute is missing a value' };
        maxAgeRaw = attrValue;
        break;
      }
      default:
        // Unknown attributes do not affect scope. They are still control-checked with the whole header.
        break;
    }
  }

  if (domain !== null) {
    const normalizedDomain = normalizeDomain(domain);
    if (normalizedDomain === null || normalizedDomain !== canonicalHost(url)) {
      return { ignored: 'Domain does not exactly match request host; Domain cookies are not accepted' };
    }
  }

  const requestPath = url.pathname || '/';
  const effectivePath = path !== null && path.startsWith('/') ? path : defaultPath(requestPath);
  if (utf8Length(effectivePath) > limits.maxPathBytes) return { ignored: 'cookie Path exceeds size cap' };
  if (CONTROL_OR_NON_ASCII.test(effectivePath)) return { ignored: 'invalid cookie Path' };

  const isHttps = url.protocol === 'https:';
  if (secure && !isHttps) return { ignored: 'Secure cookies may only be set over HTTPS' };
  if (sameSite === 'None' && !secure) return { ignored: 'SameSite=None requires Secure' };

  if (name.startsWith('__Secure-')) {
    if (!secure || !isHttps) return { ignored: '__Secure- cookies require Secure over HTTPS' };
  }
  if (name.startsWith('__Host-')) {
    if (!secure || !isHttps || effectivePath !== '/' || domain !== null) {
      return { ignored: '__Host- cookies require Secure over HTTPS, Path=/, and no Domain' };
    }
  }

  let maxAge: number | null = null;
  if (maxAgeRaw !== null && /^-?\d+$/.test(maxAgeRaw)) {
    const parsed = Number(maxAgeRaw);
    if (Number.isFinite(parsed)) maxAge = parsed;
    else maxAge = maxAgeRaw.startsWith('-') ? -Infinity : Infinity;
  }

  let expiresAt: number | null = null;
  let deletion = false;
  if (maxAge !== null) {
    if (maxAge <= 0) {
      deletion = true;
      expiresAt = now;
    } else {
      const delta = Math.min(Number.isFinite(maxAge) ? maxAge * 1000 : limits.maxCookieAgeMs, limits.maxCookieAgeMs);
      expiresAt = now + delta;
    }
  } else if (expiresRaw !== null) {
    const parsed = Date.parse(expiresRaw);
    if (!Number.isNaN(parsed)) {
      if (parsed <= now) {
        deletion = true;
        expiresAt = now;
      } else {
        expiresAt = now + Math.min(parsed - now, limits.maxCookieAgeMs);
      }
    }
  }

  return { name, value, path: effectivePath, secure, httpOnly, sameSite, expiresAt, deletion };
}

export class JarStore {
  private readonly jars = new Map<string, JarState>();
  private readonly limits: CookieJarLimits;
  private readonly nowFn?: () => number;

  constructor(options: CookieJarOptions = {}) {
    this.limits = validateLimits(options);
    this.nowFn = options.now;
  }

  private now(): number {
    const value = this.nowFn ? this.nowFn() : Date.now();
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new CookieJarError('invalid-options', 'now() must return a finite number');
    return value;
  }

  sweep(now: number = this.now()): JarSweepResult {
    if (!Number.isFinite(now)) throw new CookieJarError('invalid-options', 'sweep time must be finite');
    let jarsRemoved = 0;
    let cookiesRemoved = 0;
    for (const [key, jar] of [...this.jars]) {
      const idleExpired = now - jar.lastAccess >= this.limits.jarTtlMs;
      const absoluteExpired = now - jar.createdAt >= this.limits.maxJarLifetimeMs;
      if (idleExpired || absoluteExpired) {
        cookiesRemoved += jar.cookies.size;
        this.jars.delete(key);
        jarsRemoved++;
        continue;
      }
      for (const [cookieKey, cookie] of [...jar.cookies]) {
        if (cookie.expiresAt !== null && cookie.expiresAt <= now) {
          jar.cookies.delete(cookieKey);
          cookiesRemoved++;
        }
      }
    }
    return { jarsRemoved, cookiesRemoved };
  }

  clear(jarKey?: string): void {
    if (jarKey === undefined) {
      this.jars.clear();
      return;
    }
    validateJarKey(jarKey);
    this.jars.delete(jarKey);
  }

  jarCount(): number {
    this.sweep();
    return this.jars.size;
  }

  cookieCount(jarKey?: string): number {
    this.sweep();
    if (jarKey === undefined) {
      let total = 0;
      for (const jar of this.jars.values()) total += jar.cookies.size;
      return total;
    }
    validateJarKey(jarKey);
    return this.jars.get(jarKey)?.cookies.size ?? 0;
  }

  private createJar(key: string, now: number): JarState | null {
    if (this.limits.maxJars <= 0) return null;
    if (this.jars.size >= this.limits.maxJars) {
      let evictKey: string | null = null;
      let evictAccess = Infinity;
      let evictCreated = Infinity;
      for (const [candidateKey, candidate] of this.jars) {
        if (candidate.lastAccess < evictAccess || (candidate.lastAccess === evictAccess && candidate.createdAt < evictCreated)) {
          evictKey = candidateKey;
          evictAccess = candidate.lastAccess;
          evictCreated = candidate.createdAt;
        }
      }
      if (evictKey === null) return null;
      this.jars.delete(evictKey);
    }
    const jar: JarState = { cookies: new Map(), createdAt: now, lastAccess: now };
    this.jars.set(key, jar);
    return jar;
  }

  setCookie(jarKey: string, header: string, requestUrl: string | URL): SetCookieResult {
    return this.setCookies(jarKey, [header], requestUrl)[0] ?? { outcome: 'ignored', reason: 'no Set-Cookie header' };
  }

  setCookies(jarKey: string, headers: string | readonly string[] | null | undefined, requestUrl: string | URL): SetCookieResult[] {
    validateJarKey(jarKey);
    const url = parseHttpUrl(requestUrl);
    const now = this.now();
    this.sweep(now);
    if (headers === null || headers === undefined) return [];
    const rawList = typeof headers === 'string' ? [headers] : [...headers];
    const limit = this.limits.maxSetCookieHeaders;
    const results = new Array<SetCookieResult>(rawList.length);
    for (let i = limit; i < rawList.length; i++) results[i] = { outcome: 'ignored', reason: 'response exceeds Set-Cookie count cap' };
    const list = rawList.slice(0, limit);
    let jar = this.jars.get(jarKey);
    if (jar) jar.lastAccess = now;
    for (let headerIndex = 0; headerIndex < list.length; headerIndex++) {
      const header = list[headerIndex];
      const parsed = parseSetCookie(header, url, now, this.limits);
      if ('ignored' in parsed) {
        results[headerIndex] = { outcome: 'ignored', reason: parsed.ignored, ...(typeof header === 'string' ? nameFromHeader(header) : {}) };
        continue;
      }
      const host = canonicalHost(url);
      const key = cookieKey(host, parsed.path, parsed.name);
      if (parsed.deletion) {
        if (!jar) {
          results[headerIndex] = { outcome: 'ignored', name: parsed.name, reason: 'deletion for cookie that is not present' };
          continue;
        }
        const existing = jar.cookies.get(key);
        if (!existing) {
          results[headerIndex] = { outcome: 'ignored', name: parsed.name, reason: 'deletion for cookie that is not present' };
          continue;
        }
        if (existing.secure && url.protocol !== 'https:') {
          results[headerIndex] = { outcome: 'ignored', name: parsed.name, reason: 'insecure response may not delete a Secure cookie' };
          continue;
        }
        jar.cookies.delete(key);
        jar.lastAccess = now;
        results[headerIndex] = { outcome: 'deleted', name: parsed.name, cookie: cloneCookie(existing) };
        continue;
      }

      const size = cookieSize({ name: parsed.name, value: parsed.value, path: parsed.path });
      if (this.limits.maxJarBytes < size || this.limits.maxCookiesPerHost <= 0 || this.limits.maxCookiesPerJar <= 0) {
        results[headerIndex] = { outcome: 'ignored', name: parsed.name, reason: 'cookie exceeds jar cap' };
        continue;
      }

      if (!jar) {
        jar = this.createJar(jarKey, now) ?? undefined;
        if (!jar) {
          results[headerIndex] = { outcome: 'ignored', name: parsed.name, reason: 'jar store is full' };
          continue;
        }
      }

      const existing = jar.cookies.get(key);
      if (existing?.secure && !parsed.secure) {
        results[headerIndex] = { outcome: 'ignored', name: parsed.name, reason: 'non-Secure cookie may not replace a Secure cookie' };
        continue;
      }
      if (existing?.secure && url.protocol !== 'https:') {
        results[headerIndex] = { outcome: 'ignored', name: parsed.name, reason: 'insecure response may not replace a Secure cookie' };
        continue;
      }

      const createdAt = existing?.createdAt ?? now;
      const cookie: StoredCookie = {
        host,
        name: parsed.name,
        value: parsed.value,
        path: parsed.path,
        secure: parsed.secure,
        httpOnly: parsed.httpOnly,
        sameSite: parsed.sameSite,
        expiresAt: parsed.expiresAt,
        createdAt,
        lastAccessedAt: now,
        sizeBytes: size,
        hostOnly: true,
      };
      const snapshot = new Map(jar.cookies);
      jar.cookies.set(key, cookie);
      jar.lastAccess = now;

      const eviction = evictForCaps(jar, host, key, this.limits);
      if (!eviction.ok) {
        jar.cookies = snapshot;
        results[headerIndex] = { outcome: 'ignored', name: parsed.name, reason: eviction.reason };
        continue;
      }
      results[headerIndex] = { outcome: existing ? 'replaced' : 'stored', name: parsed.name, cookie: cloneCookie(cookie) };
    }
    return results;
  }

  getCookieHeader(jarKey: string, url: string | URL, options: string | URL | CookieSendOptions = {}): string {
    return this.selectCookies(jarKey, url, options, true).map((cookie) => `${cookie.name}=${cookie.value}`).join('; ');
  }

  getCookies(jarKey: string, url?: string | URL, options: string | URL | CookieSendOptions = {}): StoredCookie[] {
    validateJarKey(jarKey);
    const now = this.now();
    this.sweep(now);
    const jar = this.jars.get(jarKey);
    if (!jar) return [];
    jar.lastAccess = now;
    if (url === undefined) {
      return [...jar.cookies.values()].map(cloneCookie).sort(cookieSort);
    }
    const selected = this.selectCookies(jarKey, url, options, false);
    return selected.map(cloneCookie);
  }

  private selectCookies(jarKey: string, url: string | URL, rawOptions: string | URL | CookieSendOptions, touch: boolean): StoredCookie[] {
    validateJarKey(jarKey);
    const target = parseHttpUrl(url);
    const options = typeof rawOptions === 'string' || rawOptions instanceof URL ? { origin: rawOptions } : rawOptions;
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw new CookieJarError('invalid-options', 'Cookie send options must be an object, URL, or string');
    const now = this.now();
    this.sweep(now);
    const jar = this.jars.get(jarKey);
    if (touch && jar) jar.lastAccess = now;
    if (!jar) return [];

    const sameOrigin = resolveSameOrigin(target, options);
    if (!sameOrigin) return [];

    const host = canonicalHost(target);
    const requestPath = target.pathname || '/';
    const https = target.protocol === 'https:';
    const matching = [...jar.cookies.values()].filter((cookie) => {
      if (cookie.host !== host) return false;
      if (cookie.secure && !https) return false;
      if (!pathMatches(cookie.path, requestPath)) return false;
      if (cookie.expiresAt !== null && cookie.expiresAt <= now) return false;
      return true;
    }).sort(cookieSort);

    const cap = options.maxCookieHeaderBytes ?? this.limits.maxCookieHeaderBytes;
    if (!Number.isSafeInteger(cap) || cap < 0) throw new CookieJarError('invalid-options', 'maxCookieHeaderBytes must be a non-negative safe integer');
    const selected: StoredCookie[] = [];
    let bytes = 0;
    for (const cookie of matching) {
      const segment = `${cookie.name}=${cookie.value}`;
      const segmentBytes = utf8Length(segment) + (selected.length ? 2 : 0);
      if (bytes + segmentBytes > cap) continue;
      bytes += segmentBytes;
      selected.push(cookie);
    }
    if (touch && selected.length) {
      const touchedAt = now;
      for (const cookie of selected) {
        const key = cookieKey(cookie.host, cookie.path, cookie.name);
        const current = jar.cookies.get(key);
        if (current) jar.cookies.set(key, { ...current, lastAccessedAt: touchedAt });
      }
    }
    return selected;
  }
}

function nameFromHeader(header: string): { name?: string } {
  if (typeof header !== 'string') return {};
  const eq = header.indexOf('=');
  if (eq < 0) return {};
  const name = trimSpaces(header.slice(0, eq));
  return TOKEN.test(name) && utf8Length(name) <= 256 ? { name } : {};
}

function cookieSort(a: StoredCookie, b: StoredCookie): number {
  if (a.path.length !== b.path.length) return b.path.length - a.path.length;
  if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
  if (a.name < b.name) return -1;
  if (a.name > b.name) return 1;
  return 0;
}

function resolveSameOrigin(target: URL, options: CookieSendOptions): boolean {
  const origins = [options.origin, options.initiator, options.siteForCookies].filter((value): value is string | URL => value !== undefined).map(originOf);
  const unique = new Set(origins);
  if (unique.size > 1) throw new CookieJarError('invalid-origin', 'Conflicting cookie-send origins');
  if (options.sameOrigin !== undefined && typeof options.sameOrigin !== 'boolean') throw new CookieJarError('invalid-options', 'sameOrigin must be a boolean');
  const fromOrigin = unique.size === 0 ? true : target.origin === origins[0];
  if (options.sameOrigin === undefined) return fromOrigin;
  if (unique.size > 0 && options.sameOrigin !== fromOrigin) {
    // Prefer explicit fail-closed behavior over silently combining contradictory signals.
    return false;
  }
  return options.sameOrigin;
}

function lruCookie(cookies: Iterable<StoredCookie>): StoredCookie | null {
  let best: StoredCookie | null = null;
  for (const cookie of cookies) {
    if (!best || cookie.lastAccessedAt < best.lastAccessedAt || (cookie.lastAccessedAt === best.lastAccessedAt && (cookie.createdAt < best.createdAt || (cookie.createdAt === best.createdAt && cookieKey(cookie.host, cookie.path, cookie.name) < cookieKey(best.host, best.path, best.name))))) {
      best = cookie;
    }
  }
  return best;
}

function jarBytes(jar: JarState): number {
  let total = 0;
  for (const cookie of jar.cookies.values()) total += cookie.sizeBytes;
  return total;
}

function evictForCaps(jar: JarState, host: string, newKey: string, limits: CookieJarLimits): { ok: true } | { ok: false; reason: string } {
  // Per-host count cap: evict least-recently-used cookies from this host, preferring not to evict the just-added cookie until nothing else remains.
  for (;;) {
    const hostCookies = [...jar.cookies.values()].filter((cookie) => cookie.host === host);
    if (hostCookies.length <= limits.maxCookiesPerHost) break;
    const candidates = hostCookies.filter((cookie) => cookieKey(cookie.host, cookie.path, cookie.name) !== newKey);
    const victim = lruCookie(candidates.length ? candidates : hostCookies);
    if (!victim) return { ok: false, reason: 'cookie exceeds per-host cap' };
    jar.cookies.delete(cookieKey(victim.host, victim.path, victim.name));
  }

  for (;;) {
    if (jar.cookies.size <= limits.maxCookiesPerJar) break;
    const candidates = [...jar.cookies.values()].filter((cookie) => cookieKey(cookie.host, cookie.path, cookie.name) !== newKey);
    const victim = lruCookie(candidates.length ? candidates : jar.cookies.values());
    if (!victim) return { ok: false, reason: 'cookie exceeds jar count cap' };
    jar.cookies.delete(cookieKey(victim.host, victim.path, victim.name));
  }

  for (;;) {
    if (jarBytes(jar) <= limits.maxJarBytes) break;
    const candidates = [...jar.cookies.values()].filter((cookie) => cookieKey(cookie.host, cookie.path, cookie.name) !== newKey);
    const victim = lruCookie(candidates.length ? candidates : jar.cookies.values());
    if (!victim) return { ok: false, reason: 'cookie exceeds jar byte cap' };
    jar.cookies.delete(cookieKey(victim.host, victim.path, victim.name));
  }

  return { ok: true };
}
