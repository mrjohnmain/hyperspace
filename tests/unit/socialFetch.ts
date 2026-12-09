/** A stand-in for fetch that answers from a table of routes, for the social tests. */
import { vi } from 'vitest';

export type Reply = { status?: number; body?: unknown } | 'network-error';

export interface Call {
  method: string;
  url: string;
  body: unknown;
  headers: Record<string, string>;
}

/**
 * Routes are "METHOD /path"; a list answers in turn, its last answer repeating. Anything else is a
 * 404. `pending` holds a route's answer back until `release` is called.
 */
export function mockFetch(routes: Record<string, Reply | Reply[]>) {
  const calls: Call[] = [];
  const held = new Map<string, () => void>();
  const holding = new Set<string>();
  const fn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const url = String(input);
    calls.push({ method, url, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined, headers: (init.headers ?? {}) as Record<string, string> });
    const key = `${method} ${url}`;
    if (holding.has(key)) await new Promise<void>((resolve) => held.set(key, resolve));
    const entry = routes[key];
    const reply: Reply | undefined = Array.isArray(entry) ? (entry.length > 1 ? entry.shift() : entry[0]) : entry;
    if (reply === 'network-error') throw new TypeError('Failed to fetch');
    if (!reply) return new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    const status = reply.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(reply.body ?? {}), { status, headers: { 'Content-Type': 'application/json' } });
  });
  return {
    fetch: fn as unknown as typeof fetch,
    calls,
    /** Holds back the answers to a route until released. */
    hold(key: string) {
      holding.add(key);
    },
    release(key: string) {
      holding.delete(key);
      held.get(key)?.();
      held.delete(key);
    },
  };
}

/** A Storage stand-in. */
export function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

/** Lets promises and their follow-ons settle. */
export async function settle(times = 10): Promise<void> {
  for (let i = 0; i < times; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}
