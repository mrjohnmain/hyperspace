/**
 * Serialises credentialed site requests per browser jar and target origin. Without this, two page
 * previews can arrive together before either has a cookie, create separate baskets, and leave one
 * page's form token pointing at the other page's basket. Static assets do not use the jar, so image
 * bursts still load concurrently.
 */
import type { IncomingMessage } from 'node:http';

const STATIC_DESTINATIONS = new Set(['image', 'font', 'media', 'audio', 'video', 'object', 'embed']);

export class JarRequestLocks {
  private readonly locks = new Map<string, Promise<void>>();

  /** Whether this browser-side request should use the jar. Static assets never do. */
  useJar(req: IncomingMessage): boolean {
    return !STATIC_DESTINATIONS.has(String(req.headers['sec-fetch-dest'] ?? '').toLowerCase());
  }

  /** Runs one jarred request after all earlier ones for the same jar/origin, even if they failed. */
  locked<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(key) ?? Promise.resolve();
    const result = previous.then(work, work);
    const settled = result.then(() => undefined, () => undefined);
    this.locks.set(key, settled);
    void settled.then(() => { if (this.locks.get(key) === settled) this.locks.delete(key); });
    return result;
  }
}
