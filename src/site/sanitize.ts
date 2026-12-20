/**
 * Turns untrusted site HTML into a script-free document whose every resource goes through
 * the proxy, ready to be laid out in a sandboxed iframe.
 */
import { flattenCss, parseFontFaces, rewriteCssUrls, type RawFontFace, type TextFetcher } from './css';
import { proxied } from './proxyUrl';
import type { ExecutionElement, ExecutionHandler, ExecutionScript, SiteExecution } from './model';
import { controlKey, fieldsetKey, formKey } from './keys';
import { detectFormInlineBehaviour, encodeFormInlineBehaviour, stripFormBehaviourAnnotations, FORM_BEHAVIOUR_ATTRIBUTE } from './formBehaviour';

export interface IconCandidate {
  src: string;
  sizePx: number;
}

export interface PageMeta {
  title: string;
  description?: string;
  siteName?: string;
  themeColor?: string;
  ogImage?: string;
  icons: IconCandidate[];
}

export interface PreparedDocument {
  srcdoc: string;
  meta: PageMeta;
  baseUrl: string;
  faces: RawFontFace[];
  /** Inert page code, kept as data for the isolated form-behaviour executor. */
  execution: SiteExecution;
}

const MAX_EXECUTION_ELEMENTS = 4000;
const MAX_EXECUTION_TEXT = 1000;
const MAX_EXECUTION_ATTR = 2048;
const MAX_EXECUTION_SCRIPTS = 48;
const MAX_EXECUTION_SCRIPT_CHARS = 131072;
const MAX_EXECUTION_TOTAL_CHARS = 524288;
const MAX_EXECUTION_HANDLERS = 400;
const MAX_EXECUTION_HANDLER_CHARS = 16384;

const inInertContent = (el: Element): boolean => !!el.closest('noscript, template');

/** Captures scripts before they are removed. Never executes or inserts them. */
function captureScripts(doc: Document, baseUrl: string): Pick<SiteExecution, 'scripts' | 'truncated'> {
  let truncated = false;
  const scripts: ExecutionScript[] = [];
  let total = 0;
  doc.querySelectorAll('script').forEach((script, index) => {
    if (inInertContent(script) || scripts.length >= MAX_EXECUTION_SCRIPTS) {
      if (!inInertContent(script)) truncated = true;
      return;
    }
    const type = script.getAttribute('type')?.trim().toLowerCase() || undefined;
    // Data blocks are not code; doing anything with them would change what a page means.
    if (type && !['module', 'text/javascript', 'application/javascript', 'application/ecmascript', 'text/ecmascript'].includes(type)) return;
    const srcAttr = script.getAttribute('src');
    const src = absolute(srcAttr, baseUrl) ?? undefined;
    let code = script.textContent ?? '';
    if (code.length > MAX_EXECUTION_SCRIPT_CHARS || total + code.length > MAX_EXECUTION_TOTAL_CHARS) {
      code = '';
      truncated = true;
    }
    total += code.length;
    if (!src && !code.trim()) return;
    scripts.push({ id: `s${index + 1}`, ...(src ? { src } : {}), ...(code ? { code } : {}), ...(type ? { type } : {}) });
  });
  return { scripts, ...(truncated ? { truncated: true } : {}) };
}

/**
 * The inert interpreter snapshot: elements with keys matching the form model, plus inline handlers
 * removed here after being captured. No handler or script ever reaches the layout document.
 */
function executionSnapshot(doc: Document): { elements: ExecutionElement[]; handlers: ExecutionHandler[]; truncated: boolean } {
  const elements: ExecutionElement[] = [];
  const handlers: ExecutionHandler[] = [];
  let truncated = false;
  const seen = new Set<Element>();
  const keyFor = (el: Element): string => {
    if (el.tagName === 'FORM') return formKey(el);
    if (el.tagName === 'FIELDSET') return fieldsetKey(el);
    if (['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(el.tagName)) return controlKey(el);
    return `x${elements.length + 1}`;
  };
  const walk = (el: Element, parent?: string): void => {
    if (elements.length >= MAX_EXECUTION_ELEMENTS) {
      truncated = true;
      return;
    }
    const key = keyFor(el);
    for (const attr of Array.from(el.attributes)) {
      const event = attr.name.toLowerCase().startsWith('on') ? attr.name.toLowerCase().slice(2) : '';
      if (!event) continue;
      if (handlers.length >= MAX_EXECUTION_HANDLERS || attr.value.length > MAX_EXECUTION_HANDLER_CHARS) {
        truncated = true;
      } else if (!inInertContent(el)) {
        handlers.push({ key, event, code: attr.value });
      }
      el.removeAttribute(attr.name);
    }
    const attributes: Record<string, string> = {};
    for (const attr of Array.from(el.attributes)) {
      const value = attr.value.length > MAX_EXECUTION_ATTR ? attr.value.slice(0, MAX_EXECUTION_ATTR) : attr.value;
      if (value !== attr.value) truncated = true;
      attributes[attr.name] = value;
    }
    const ownText = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim().slice(0, MAX_EXECUTION_TEXT);
    elements.push({ key, tag: el.tagName.toLowerCase(), ...(parent ? { parent } : {}), attributes, text: ownText });
    for (const child of Array.from(el.children)) walk(child, key);
  };
  if (doc.body) walk(doc.body);
  // Handlers on elements outside body cannot run as form behaviour, but still must not reach layout.
  doc.querySelectorAll('*').forEach((el) => {
    if (seen.has(el)) return;
    for (const attr of Array.from(el.attributes)) if (attr.name.toLowerCase().startsWith('on')) el.removeAttribute(attr.name);
  });
  return { elements, handlers, truncated };
}

const REMOVED =
  'script, iframe, frame, frameset, object, embed, applet, base, portal, audio, track, ' +
  'meta[http-equiv="refresh" i], meta[http-equiv="content-security-policy" i]';
const LAZY_ATTRS = ['data-src', 'data-lazy-src', 'data-original', 'data-lazy'];
const LAZY_SRCSET_ATTRS = ['data-srcset', 'data-lazy-srcset'];

/**
 * The hidden page's policy: no scripts, nothing from anywhere but the app's own proxy. The app's
 * address is named outright as well as 'self', because Firefox takes 'self' in a srcdoc frame to
 * mean the frame's own address (about:srcdoc), which matches nothing, and so blocks every image
 * and font. Chrome takes it as the app's address, which is what's meant.
 */
export function iframeCsp(appOrigin?: string): string {
  const own = appOrigin && /^https?:\/\/[^\s;'",]+$/.test(appOrigin) ? `'self' ${appOrigin}` : "'self'";
  return `default-src 'none'; img-src ${own} data:; style-src 'unsafe-inline'; font-src ${own} data:`;
}

/** Where the app is being served from, when it's in a browser. */
function appOrigin(): string | undefined {
  const origin = (globalThis as { location?: { origin?: string } }).location?.origin;
  return origin && origin !== 'null' ? origin : undefined;
}

function absolute(url: string | null | undefined, base: string): string | null {
  // A blank address would resolve to the page itself.
  if (!url?.trim()) return null;
  try {
    return new URL(url.trim(), base).href;
  } catch {
    return null;
  }
}

/**
 * Splits a srcset into its candidates as browsers do: a URL runs to the next whitespace (so a
 * data: URL keeps its commas), and its descriptors run to the next comma outside parentheses.
 */
export function parseSrcset(srcset: string): { url: string; descriptor: string }[] {
  const out: { url: string; descriptor: string }[] = [];
  let i = 0;
  while (i < srcset.length) {
    while (i < srcset.length && /[\s,]/.test(srcset[i])) i++;
    const start = i;
    while (i < srcset.length && !/\s/.test(srcset[i])) i++;
    let url = srcset.slice(start, i);
    let descriptor = '';
    if (url.endsWith(',')) url = url.replace(/,+$/, '');
    else {
      const from = i;
      let depth = 0;
      for (; i < srcset.length && (srcset[i] !== ',' || depth > 0); i++) {
        if (srcset[i] === '(') depth++;
        else if (srcset[i] === ')') depth = Math.max(0, depth - 1);
      }
      descriptor = srcset.slice(from, i).trim();
    }
    if (url) out.push({ url, descriptor });
  }
  return out;
}

function rewriteSrcset(srcset: string, base: string): string {
  return parseSrcset(srcset)
    .map(({ url, descriptor }) => {
      if (url.startsWith('data:')) return [url, descriptor].filter(Boolean).join(' ');
      const abs = absolute(url, base);
      return abs ? [proxied(abs), descriptor].filter(Boolean).join(' ') : '';
    })
    .filter(Boolean)
    .join(', ');
}

/** True for tiny inline placeholders used by lazy-loaders. */
function isPlaceholder(src: string | null): boolean {
  return !src || (src.startsWith('data:') && src.length < 200);
}

export function readMeta(doc: Document, base: string): PageMeta {
  const content = (selector: string) => doc.querySelector(selector)?.getAttribute('content')?.trim() || undefined;
  const icons: IconCandidate[] = [];
  doc.querySelectorAll('link[rel~="icon" i], link[rel="apple-touch-icon" i], link[rel="apple-touch-icon-precomposed" i]').forEach((link) => {
    const abs = absolute(link.getAttribute('href'), base);
    // `href="data:,"` is the conventional way of declaring that there is no icon.
    if (!abs || abs === 'data:,') return;
    const declared = parseInt(link.getAttribute('sizes') ?? '', 10);
    const isTouch = /apple/i.test(link.getAttribute('rel') ?? '');
    icons.push({ src: proxied(abs), sizePx: declared || (/\.svg(\W|$)/i.test(abs) ? 512 : isTouch ? 180 : 32) });
  });
  if (!icons.length) {
    const fallback = absolute('/favicon.ico', base);
    if (fallback) icons.push({ src: proxied(fallback), sizePx: 16 });
  }
  icons.sort((a, b) => b.sizePx - a.sizePx);
  const og = absolute(content('meta[property="og:image"]'), base);
  return {
    // As the browser reads it: the first HTML <title>, never an SVG icon's.
    title: doc.title.replace(/\s+/g, ' ').trim(),
    description: content('meta[name="description"]') ?? content('meta[property="og:description"]'),
    siteName: content('meta[property="og:site_name"]'),
    themeColor: content('meta[name="theme-color"]'),
    ogImage: og ? proxied(og) : undefined,
    icons,
  };
}

/** Prepares `html` from `pageUrl`. `fetchText` fetches a remote stylesheet by its absolute URL. */
export async function prepareDocument(html: string, pageUrl: string, fetchText: TextFetcher): Promise<PreparedDocument> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  stripFormBehaviourAnnotations(doc);
  const baseUrl = absolute(doc.querySelector('base[href]')?.getAttribute('href'), pageUrl) ?? pageUrl;
  const meta = readMeta(doc, baseUrl);
  const captured = captureScripts(doc, baseUrl);

  doc.querySelectorAll(REMOVED).forEach((el) => el.remove());

  // Without scripts these would be the only copy of the content, so unwrap them.
  doc.querySelectorAll('noscript').forEach((el) => {
    const inner = new DOMParser().parseFromString(el.innerHTML || el.textContent || '', 'text/html');
    // A <style> or <link> at its start is parsed into the head, so that's read as well.
    const nodes = [...Array.from(inner.head.childNodes), ...Array.from(inner.body.childNodes)];
    el.replaceWith(...nodes.map((n) => doc.importNode(n, true)));
  });
  doc.querySelectorAll(REMOVED).forEach((el) => el.remove());

  doc.querySelectorAll('[style]').forEach((el) => {
    el.setAttribute('style', rewriteCssUrls(el.getAttribute('style') ?? '', baseUrl, proxied));
  });
  doc.querySelectorAll('a[href]').forEach((a) => {
    const raw = a.getAttribute('href') ?? '';
    if (raw.startsWith('#')) {
      a.setAttribute('href', pageUrl.split('#')[0] + raw);
      return;
    }
    const abs = absolute(raw, baseUrl);
    if (abs) a.setAttribute('href', abs);
    else a.removeAttribute('href');
  });
  doc.querySelectorAll('img').forEach((img) => {
    const lazy = LAZY_ATTRS.map((a) => img.getAttribute(a)).find(Boolean);
    const lazySet = LAZY_SRCSET_ATTRS.map((a) => img.getAttribute(a)).find(Boolean);
    const src = isPlaceholder(img.getAttribute('src')) && lazy ? lazy : img.getAttribute('src');
    const srcset = lazySet ?? img.getAttribute('srcset');
    img.removeAttribute('loading');
    img.removeAttribute('crossorigin');
    if (src?.startsWith('data:')) img.setAttribute('src', src);
    else {
      const abs = absolute(src, baseUrl);
      if (abs) img.setAttribute('src', proxied(abs));
      else img.removeAttribute('src');
    }
    if (srcset) img.setAttribute('srcset', rewriteSrcset(srcset, baseUrl));
  });
  doc.querySelectorAll('source[srcset]').forEach((source) => {
    source.setAttribute('srcset', rewriteSrcset(source.getAttribute('srcset') ?? '', baseUrl));
  });
  // SVG image resources and image-submit controls are assets too; leave local fragment
  // references alone, but resolve and proxy every remote URL just like an <img>.
  doc.querySelectorAll('svg image, svg feImage, svg use, input[type="image"][src]').forEach((element) => {
    const isInput = element.tagName.toLowerCase() === 'input';
    const attribute = isInput ? 'src' : element.hasAttribute('href') ? 'href' : 'xlink:href';
    const raw = element.getAttribute(attribute);
    if (!raw || raw.startsWith('#') || raw.startsWith('data:')) return;
    const abs = absolute(raw, baseUrl);
    if (abs) element.setAttribute(attribute, proxied(abs));
    else element.removeAttribute(attribute);
  });
  doc.querySelectorAll('video').forEach((video) => {
    const poster = absolute(video.getAttribute('poster'), baseUrl);
    if (!poster) return video.remove();
    const img = doc.createElement('img');
    img.setAttribute('src', proxied(poster));
    img.setAttribute('alt', video.getAttribute('aria-label') ?? '');
    video.replaceWith(img);
  });

  const faces: RawFontFace[] = [];
  const styleJobs: Promise<void>[] = [];
  doc.querySelectorAll('style').forEach((style) => {
    styleJobs.push(
      flattenCss(style.textContent ?? '', baseUrl, fetchText, proxied).then((css) => {
        style.textContent = css;
      }),
    );
  });
  doc.querySelectorAll('link').forEach((link) => {
    const isSheet = /(^|\s)stylesheet(\s|$)/i.test(link.getAttribute('rel') ?? '');
    const media = link.getAttribute('media');
    const target = absolute(link.getAttribute('href'), baseUrl);
    if (!isSheet || !target || media === 'print' || /alternate/i.test(link.getAttribute('rel') ?? '')) {
      link.remove();
      return;
    }
    const style = doc.createElement('style');
    if (media) style.setAttribute('media', media);
    link.replaceWith(style);
    styleJobs.push(
      fetchText(target)
        .then((css) => flattenCss(css, target, fetchText, proxied))
        .then((css) => {
          style.textContent = css;
        })
        .catch(() => style.remove()),
    );
  });
  await Promise.all(styleJobs);
  doc.querySelectorAll('style').forEach((style) => faces.push(...parseFontFaces(style.textContent ?? '')));

  // Proxied assets are same-origin paths. A srcdoc iframe otherwise has an about:srcdoc URL,
  // and browsers differ in how relative URLs and CSP 'self' are resolved for its opaque sandbox.
  // An explicit app-origin base makes every rewritten /api/fetch URL resolve to the proxy host.
  const origin = appOrigin();
  if (origin) {
    const base = doc.createElement('base');
    base.setAttribute('href', `${origin}/`);
    doc.head.prepend(base);
  }
  const csp = doc.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute('content', iframeCsp(origin));
  doc.head.prepend(csp);

  const detectedFormBehaviour = detectFormInlineBehaviour(doc);
  const snap = executionSnapshot(doc);
  const execution: SiteExecution = {
    elements: snap.elements,
    scripts: captured.scripts,
    handlers: snap.handlers,
    ...(captured.truncated || snap.truncated ? { truncated: true } : {}),
  };
  if (execution.truncated) {
    for (const [form, handlers] of detectedFormBehaviour) form.setAttribute(FORM_BEHAVIOUR_ATTRIBUTE, encodeFormInlineBehaviour(handlers));
  }
  return { srcdoc: `<!doctype html>${doc.documentElement.outerHTML}`, meta, baseUrl, faces, execution };
}
