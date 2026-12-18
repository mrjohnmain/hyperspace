/**
 * Opaque browser-held token naming a server-side site cookie jar. The token is not a site credential:
 * it only tells HyperSpace which in-memory jar to use for a request. Jars are still split by the caller
 * (signed-in account, or IP without accounts), so sharing a token does not share a signed-in person's
 * site sessions, and each token gets only what sites set for it.
 */
import type { IncomingMessage } from 'node:http';

export const SITE_JAR_HEADER = 'x-hyperspace-site-jar';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** The token this request names, or null when it names none (ordinary content fetch, no jar). */
export function jarToken(req: IncomingMessage): string | null {
  const raw = req.headers[SITE_JAR_HEADER];
  const value = Array.isArray(raw) ? (raw.length === 1 ? raw[0] : undefined) : raw;
  return value && TOKEN.test(value) ? value : null;
}

/** The jar key for one request, namespaced by caller. */
export function jarKey(token: string, caller: string): string {
  return `${token}|${caller}`;
}
