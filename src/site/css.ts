/** Text-level CSS processing: routing url()s through the proxy, inlining @import, reading @font-face. */

export type UrlMapper = (absoluteUrl: string) => string;
export type TextFetcher = (url: string) => Promise<string>;

/** A raw @font-face after URL rewriting. */
export interface RawFontFace {
  family: string;
  src: string;
  weight: string;
  style: string;
  unicodeRange?: string;
}

export function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function resolve(url: string, base: string): string | null {
  try {
    return new URL(url, base).href;
  } catch {
    return null;
  }
}

const URL_TOKEN = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]*))\s*\)/gi;

/** Rewrites every url(...) to an absolute, mapped URL. data: and fragment refs are left as they are. */
export function rewriteCssUrls(css: string, base: string, map: UrlMapper): string {
  return css.replace(URL_TOKEN, (whole, dq?: string, sq?: string, bare?: string) => {
    const raw = (dq ?? sq ?? bare ?? '').trim();
    if (!raw || raw.startsWith('data:') || raw.startsWith('#')) return whole;
    const abs = resolve(raw, base);
    return abs ? `url("${map(abs)}")` : whole;
  });
}

const IMPORT = /@import\s+(?:url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)|"([^"]*)"|'([^']*)')\s*([^;]*);/gi;

/**
 * Fetches a stylesheet's @imports and splices them in place, rewriting URLs against each
 * sheet's own location. Cycles are harmless: depth is capped and each URL is taken once.
 */
export async function flattenCss(
  css: string,
  base: string,
  fetchText: TextFetcher,
  map: UrlMapper,
  depth = 0,
  seen: Set<string> = new Set(),
): Promise<string> {
  const source = stripComments(css);
  const imports = [...source.matchAll(IMPORT)];
  const replacements = await Promise.all(
    imports.map(async (m) => {
      const target = resolve((m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '').trim(), base);
      if (!target || depth >= 4 || seen.has(target)) return '';
      seen.add(target);
      try {
        const nested = await flattenCss(await fetchText(target), target, fetchText, map, depth + 1, seen);
        const media = (m[6] ?? '').trim();
        return media ? `@media ${media} {\n${nested}\n}` : nested;
      } catch {
        return '';
      }
    }),
  );
  // Split around the imports so only this sheet's own text gets rewritten against `base`.
  let out = '';
  let cursor = 0;
  imports.forEach((m, i) => {
    out += rewriteCssUrls(source.slice(cursor, m.index), base, map) + replacements[i];
    cursor = m.index + m[0].length;
  });
  return out + rewriteCssUrls(source.slice(cursor), base, map);
}

function descriptor(body: string, name: string): string | undefined {
  // `src` values contain ';' inside data: URIs, so skip over quoted strings and url().
  const m = new RegExp(`(?:^|;|\\s)${name}\\s*:\\s*((?:url\\([^)]*\\)|"[^"]*"|'[^']*'|[^;])*)`, 'i').exec(body);
  return m?.[1]?.trim();
}

/** Picks the best `src` entry: woff2 first, then woff, then whatever is listed first. */
function chooseSrc(src: string): string | null {
  const entries = [...src.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)\s*(?:format\(\s*["']?([\w-]+)["']?\s*\))?/gi)].map(
    (m) => ({ url: m[1] ?? m[2] ?? m[3] ?? '', format: (m[4] ?? '').toLowerCase() }),
  );
  if (!entries.length) return null;
  const best =
    entries.find((e) => e.format === 'woff2' || /\.woff2(\W|$)/i.test(decodeSafe(e.url))) ??
    entries.find((e) => e.format === 'woff' || /\.woff(\W|$)/i.test(decodeSafe(e.url))) ??
    entries.find((e) => !/\.eot(\W|$)|\.svg(\W|$)/i.test(decodeSafe(e.url))) ??
    entries[0];
  return best.url;
}

function decodeSafe(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

export function parseFontFaces(css: string): RawFontFace[] {
  const faces: RawFontFace[] = [];
  for (const match of stripComments(css).matchAll(/@font-face\s*\{((?:[^{}"']|"[^"]*"|'[^']*')*)\}/gi)) {
    const body = match[1];
    const family = descriptor(body, 'font-family')?.replace(/^["']|["']$/g, '');
    const srcValue = descriptor(body, 'src');
    const src = srcValue ? chooseSrc(srcValue) : null;
    if (!family || !src) continue;
    faces.push({
      family,
      src,
      weight: descriptor(body, 'font-weight') ?? '400',
      style: descriptor(body, 'font-style') ?? 'normal',
      unicodeRange: descriptor(body, 'unicode-range'),
    });
  }
  return faces;
}
