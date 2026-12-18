/**
 * A per-browser token naming the server-side cookie jars HyperSpace uses for site forms/baskets.
 * It is not a site credential and is never sent to sites; it only tells our proxy which jar to open.
 * Jars are also split by the caller (account or IP), so two signed-in people sharing a browser cannot
 * use each other's site sessions. Stored with the browser, or in memory when storage is unavailable.
 */
import type { KeyValueStore } from './bookmarkStore';

export const SITE_JAR_HEADER = 'X-HyperSpace-Site-Jar';
const KEY = 'vr-browser.site-jar';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
let memoryToken: string | undefined;

function generate(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The browser's jar token, creating and keeping one when possible. */
export function siteJarToken(storage: KeyValueStore | null | undefined): string {
  if (memoryToken) return memoryToken;
  try {
    const existing = storage?.getItem(KEY);
    if (existing && TOKEN.test(existing)) {
      memoryToken = existing;
      return existing;
    }
  } catch {
    // Storage can throw in private modes; fall through to memory.
  }
  const token = generate();
  memoryToken = token;
  try { storage?.setItem(KEY, token); } catch { /* In-memory for this visit. */ }
  return token;
}

/** Adds the jar token to an app-side site fetch. Resource tags never get it; only content/data fetches do. */
export function withSiteJar<T extends RequestInit | undefined>(init: T, token: string): RequestInit {
  const headers = new Headers(init?.headers);
  headers.set(SITE_JAR_HEADER, token);
  return { ...init, headers };
}
