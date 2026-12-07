/**
 * Picks what a page opens with, to hang on the wall you face as you walk in. It keeps to a run of
 * the page's blocks in their own order, so that a picture goes up with the words it belongs to.
 */
import type { Block, HeadingBlock, ImageBlock, InlineRun, ParagraphBlock } from '../site/model';

const HEADING_WINDOW = 15;
/** How far from the heading a picture or paragraph can be and still go with it. */
const NEAR = 8;
const MIN_FEATURE_IMAGE_W = 240;
const MIN_FEATURE_IMAGE_H = 120;
/** Banners and skyscrapers are adverts and decoration more often than content. */
const MAX_ASPECT = 4;
const LOGO_WORDS = /\b(logo|icon|avatar|sprite)\b/i;
const LEAD_MIN_CHARS = 60;
/** Stops once it has this much. */
const LEAD_GOOD_CHARS = 280;
/** A poster needs more to it than a title and a sentence, so with less the words stay in the flow. */
const LEAD_ENOUGH_CHARS = 140;
const LEAD_MAX_PARAGRAPHS = 3;
const MAX_LINK_SHARE = 0.6;

export interface Feature {
  /** One poster's worth, in page order. May include a picture, when the words alone are slight. */
  blocks: Block[];
  /** A large picture to hang right beside that poster. */
  image?: ImageBlock;
  /** Everything else, in page order. */
  rest: Block[];
}

const textOf = (runs: InlineRun[]) => runs.map((run) => run.text).join('').replace(/\s+/g, ' ').trim();

function isFeatureImage(block: Block): block is ImageBlock {
  if (block.kind !== 'image' || block.widthPx < MIN_FEATURE_IMAGE_W || block.heightPx < MIN_FEATURE_IMAGE_H) return false;
  const aspect = block.widthPx / block.heightPx;
  return aspect <= MAX_ASPECT && aspect >= 1 / MAX_ASPECT && !LOGO_WORDS.test(block.alt);
}

function isProse(block: Block): block is ParagraphBlock {
  if (block.kind !== 'paragraph') return false;
  const text = textOf(block.runs);
  if (text.length < LEAD_MIN_CHARS) return false;
  const linked = textOf(block.runs.filter((run) => run.href));
  return linked.length / text.length < MAX_LINK_SHARE;
}

const isText = (block: Block | undefined) => block?.kind === 'paragraph' || block?.kind === 'heading';

export function pickFeature(blocks: Block[]): Feature {
  const top = blocks.slice(0, HEADING_WINDOW);
  const isHeading = (b: Block, max: number): b is HeadingBlock => b.kind === 'heading' && b.level <= max && !!textOf(b.runs);
  const heading = top.find((b) => isHeading(b, 1)) ?? top.find((b) => isHeading(b, 2));
  const start = heading ? blocks.indexOf(heading) : top.findIndex((b) => isFeatureImage(b) || isProse(b));
  const nothing: Feature = { blocks: [], rest: blocks };
  if (start < 0) return nothing;

  const near = blocks.slice(start, start + NEAR);
  const image = near.filter(isFeatureImage).sort((a, b) => b.widthPx * b.heightPx - a.widthPx * a.heightPx)[0];
  const imageAt = image ? near.indexOf(image) : -1;

  let chars = 0;
  let paragraphs = 0;
  let leadEnd = -1;
  near.forEach((block, i) => {
    if (!isProse(block) || paragraphs >= LEAD_MAX_PARAGRAPHS || chars >= LEAD_GOOD_CHARS) return;
    chars += textOf(block.runs).length;
    paragraphs++;
    leadEnd = i;
  });

  // Enough words for a poster, with any picture beside it.
  if (chars >= LEAD_ENOUGH_CHARS) {
    const end = Math.max(leadEnd, imageAt);
    const taken = near.slice(0, end + 1);
    return {
      blocks: taken.filter((block) => block !== image),
      ...(image ? { image } : {}),
      rest: [...blocks.slice(0, start), ...blocks.slice(start + end + 1)],
    };
  }
  // A picture and the few words around it, together on one poster.
  if (image) {
    const end = isText(near[imageAt + 1]) ? imageAt + 1 : imageAt;
    return { blocks: near.slice(0, end + 1), rest: [...blocks.slice(0, start), ...blocks.slice(start + end + 1)] };
  }
  return nothing;
}
