/**
 * Whether a logo would actually read on a door. Plenty of logos load perfectly and still show
 * nothing: white artwork made for a dark header, or a shape that has lost its details.
 */
import { contrast, readableOn, toHex } from './color';
import type { LogoRef } from './model';

const SAMPLE_PX = 64;
const VISIBLE_ALPHA = 32;
const MIN_COVERAGE = 0.005;
const SOLID_COVERAGE = 0.98;
const SOLID_SPREAD = 12;
const MIN_LOGO_CONTRAST = 2.5;
const CHECK_TIMEOUT_MS = 4000;
const CACHED_LOGO_PX = 384;
const MAX_CACHED_LOGO_CHARS = 150_000;

export interface LogoAssessment {
  /** Share of the image with anything visible in it. */
  coverage: number;
  /** The average colour of what's visible. */
  ink: string;
  /** Nothing to see, or a featureless block. */
  blank: boolean;
}

/** Judges an image from its RGBA bytes. */
export function assessLogo(pixels: ArrayLike<number>): LogoAssessment {
  const total = pixels.length / 4;
  let visible = 0;
  const sum = [0, 0, 0];
  const low = [255, 255, 255];
  const high = [0, 0, 0];
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < VISIBLE_ALPHA) continue;
    visible++;
    for (let c = 0; c < 3; c++) {
      const value = pixels[i + c];
      sum[c] += value;
      low[c] = Math.min(low[c], value);
      high[c] = Math.max(high[c], value);
    }
  }
  const coverage = total ? visible / total : 0;
  const ink = visible ? toHex({ r: sum[0] / visible, g: sum[1] / visible, b: sum[2] / visible, a: 1 }) : '#000000';
  const spread = Math.max(high[0] - low[0], high[1] - low[1], high[2] - low[2]);
  return { coverage, ink, blank: coverage < MIN_COVERAGE || (coverage >= SOLID_COVERAGE && spread <= SOLID_SPREAD) };
}

/** The panel to show a logo on: the site's own colour if it reads, otherwise black or white. */
export function plaqueFor(assessment: LogoAssessment, preferred: string): string {
  // A fully painted image brings its own background.
  if (assessment.coverage >= SOLID_COVERAGE) return preferred;
  return contrast(assessment.ink, preferred) >= MIN_LOGO_CONTRAST ? preferred : readableOn(assessment.ink);
}

function loaded(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const image = new Image();
    const timer = setTimeout(() => resolve(null), CHECK_TIMEOUT_MS);
    const finish = (value: HTMLImageElement | null) => {
      clearTimeout(timer);
      resolve(value);
    };
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = src;
  });
}

function sample(image: HTMLImageElement): LogoAssessment | null {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SAMPLE_PX;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(image, 0, 0, SAMPLE_PX, SAMPLE_PX);
    return assessLogo(ctx.getImageData(0, 0, SAMPLE_PX, SAMPLE_PX).data);
  } catch {
    return null;
  }
}

/** The first candidate that reads, with a backdrop it reads on. */
export async function chooseUsableLogo(logo: LogoRef | undefined, preferred: string): Promise<LogoRef | undefined> {
  if (!logo) return undefined;
  for (const [index, src] of [logo.src, ...(logo.fallbacks ?? [])].entries()) {
    const image = await loaded(src);
    if (!image) continue;
    const assessment = sample(image);
    // If it can't be inspected, it's still better than nothing.
    if (!assessment) return { src, alt: logo.alt, background: logo.background ?? preferred };
    if (assessment.blank) continue;
    return { src, alt: index === 0 ? logo.alt : '', background: plaqueFor(assessment, logo.background ?? preferred) };
  }
  return undefined;
}

/** A logo in a form small enough to keep. Null if it can't be made so. */
export async function logoForCache(src: string): Promise<string | null> {
  if (src.startsWith('data:') && src.length <= MAX_CACHED_LOGO_CHARS) return src;
  const image = await loaded(src);
  if (!image) return null;
  const width = image.naturalWidth || 300;
  const height = image.naturalHeight || 150;
  const scale = CACHED_LOGO_PX / Math.max(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  try {
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/png');
    return url.length <= MAX_CACHED_LOGO_CHARS ? url : null;
  } catch {
    return null;
  }
}
