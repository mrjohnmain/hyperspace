/** Makes a site's own web fonts available to the canvases that paint its posters and doors. */
import type { RawFontFace } from './css';
import type { FontFaceDef } from './model';
import { hashString } from '../util/random';

const MAX_FACES = 16;
const FONT_TIMEOUT_MS = 5000;

/** Gives each face a per-origin name, so two sites' "Inter" never overwrite each other. */
export function aliasFaces(faces: RawFontFace[], pageUrl: string): FontFaceDef[] {
  let origin = pageUrl;
  try {
    origin = new URL(pageUrl).origin;
  } catch {
    // Keep the raw string; it still makes a stable prefix.
  }
  const prefix = `vb${hashString(origin).toString(36)}`;
  return faces.map((face) => ({ ...face, alias: `${prefix}-${face.family.replace(/[^\w-]/g, '_')}` }));
}

function splitStack(stack: string): string[] {
  return stack
    .split(',')
    .map((name) => name.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
}

/** Replaces site font names in a CSS stack with their aliases, quoting names as needed. */
export function aliasStack(stack: string, faces: FontFaceDef[]): string {
  const byName = new Map(faces.map((f) => [f.family.toLowerCase(), f.alias]));
  const generic = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-[a-z-]+)$/i;
  return splitStack(stack)
    .map((name) => {
      const alias = byName.get(name.toLowerCase());
      if (alias) return `"${alias}"`;
      return generic.test(name) ? name : `"${name}"`;
    })
    .join(', ');
}

function inUnicodeRange(range: string, codePoints: Set<number>): boolean {
  return range.split(',').some((part) => {
    const m = /^\s*U\+([0-9a-f?]+)(?:-([0-9a-f]+))?\s*$/i.exec(part);
    if (!m) return true;
    const lo = parseInt(m[1].replace(/\?/g, '0'), 16);
    const hi = parseInt(m[2] ?? m[1].replace(/\?/g, 'f'), 16);
    for (const cp of codePoints) if (cp >= lo && cp <= hi) return true;
    return false;
  });
}

/**
 * Chooses the faces worth downloading: families the page really uses whose subsets cover
 * its text. Web-font services split families into dozens of unicode-range files.
 */
export function relevantFaces(faces: FontFaceDef[], usedStacks: Iterable<string>, text: string): FontFaceDef[] {
  const used = new Set<string>();
  for (const stack of usedStacks) for (const name of splitStack(stack)) used.add(name.toLowerCase());
  const points = new Set(Array.from(text, (ch) => ch.codePointAt(0) ?? 0));
  return faces
    .filter((f) => used.has(f.alias.toLowerCase()) && (!f.unicodeRange || inUnicodeRange(f.unicodeRange, points)))
    .slice(0, MAX_FACES);
}

export interface FontEnvironment {
  create(family: string, source: string, descriptors: FontFaceDescriptors): FontFace;
  add(face: FontFace): void;
}

export const browserFonts = (): FontEnvironment => ({
  create: (family, source, descriptors) => new FontFace(family, source, descriptors),
  add: (face) => void document.fonts.add(face),
});

const registered = new Set<string>();

/** Loads faces and registers them. Failures are tolerated: the stack's fallbacks then apply. */
export async function loadFaces(faces: FontFaceDef[], env: FontEnvironment, timeoutMs = FONT_TIMEOUT_MS): Promise<number> {
  const results = await Promise.all(
    faces.map(async (def) => {
      const key = `${def.alias}|${def.src}|${def.weight}|${def.style}`;
      if (registered.has(key)) return true;
      try {
        const face = env.create(def.alias, `url("${def.src}")`, {
          weight: def.weight,
          style: def.style,
          ...(def.unicodeRange ? { unicodeRange: def.unicodeRange } : {}),
        });
        await Promise.race([
          face.load(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('font timeout')), timeoutMs)),
        ]);
        env.add(face);
        registered.add(key);
        return true;
      } catch {
        return false;
      }
    }),
  );
  return results.filter(Boolean).length;
}
