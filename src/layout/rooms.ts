/**
 * Plans the inside of a site's building. Content is split into a chain of rooms, which
 * also bounds how many textures exist at once: only the room you're in is painted.
 *
 * Coordinates: a room is centred on the origin, you enter at +z and face -z. Reading order
 * runs clockwise: down the left wall (x < 0) then back along the right wall.
 */
import type { LinkGridBlock, LinkTarget, PagerKind, Palette, ParagraphBlock, SiteModel } from '../site/model';
import { analyseLink } from '../site/intelligence';
import type { CabinDiagnostic } from './pagePlan';
import { PAGER_LABEL, PAGER_ORDER } from '../site/pager';
import { planCabinPage } from './pagePlan';
import { pickFeature } from './feature';
import { formPodiumPage, isScrapPage, isThinPage, paginate, pictureOf, plaqueOf, scalePage, signPage, type PosterPage } from './poster';
import type { Measure } from './text';

export const ROOM_WIDTH = 11;
/** The least a room is high; it grows for a tall board. */
export const ROOM_HEIGHT = 4.4;
/** Kept clear above the tallest thing on the walls, for the band around the top of them. */
const HEADROOM = 0.9;
export const MIN_ROOM_LENGTH = 10;
export const DOOR_WIDTH = 1.2;
export const DOOR_HEIGHT = 2.3;
export const MAX_POSTERS_PER_ROOM = 6;
/** Nor more than this much wall of them, so that a room of wide boards isn't a corridor. */
const MAX_ROOM_ITEMS_M = 18;
/** What splitting a section between walls costs, in metres of extra walk, so it's done only to save more than that. */
const SECTION_SPLIT_COST = 2.5;
export const MAX_DOORS_PER_ROOM = 8;

const WALL_GAP = 0.6;
const WALL_END_MARGIN = 1.4;
const EYE_LEVEL = 1.7;
const FLOOR_CLEARANCE = 0.3;
const WALL_OFFSET = 0.02;

/** The far wall, which is what you face on entering. */
const FEATURE_MAX_H = 3.2;
const FEATURE_CENTRE_Y = 2.05;
const FEATURE_SIDE_MARGIN = 0.5;
const FEATURE_GAP = 0.4;
const FEATURE_TEXT_W = 2.5;
const FEATURE_TEXT_ONLY_W = 4;
const ENTRANCE_SPACING = 2.4;
/** A form on a podium may be taller than a name board, but not through the ceiling. */
const PODIUM_FORM_MAX_H = 1.62;
/** The podium's face: the sign, at a size that suits a lectern. */
const PODIUM_FACE_W = 1.76;
const PODIUM_FACE_Y = 1.2;
export const ROOM_PODIUM_HALF = 0.45;

export type DoorKind = 'exit' | 'home' | 'link' | 'next' | 'prev';

export interface Placement {
  x: number;
  y: number;
  z: number;
  rotationY: number;
}

export interface PlacedDoor extends Placement {
  kind: DoorKind;
  /** A paging door, which keeps its name ("Previous") and shows the page beyond as its detail. */
  pager?: PagerKind;
  label: string;
  detail?: string;
  href?: string;
  imageSrc?: string;
  targetRoom?: number;
}

export interface PlacedPoster extends Placement {
  page: PosterPage;
}

export interface RoomPlan {
  index: number;
  width: number;
  length: number;
  height: number;
  posters: PlacedPoster[];
  doors: PlacedDoor[];
  sign: PlacedPoster;
}

/** What hangs on a room's far wall: the page's main picture with its plaque, or else its opening words. */
export interface FeaturePages {
  text?: PosterPage;
  picture?: PosterPage;
  /** The picture's words, beside it at reading height, as a gallery's label is. */
  plaque?: PosterPage;
}

/** A plaque's middle is at about the height people read at, and it sits close by its picture. */
const PLAQUE_CENTRE_Y = 1.45;
const PLAQUE_GAP = 0.25;
const PLAQUE_FLOOR_CLEARANCE = 0.4;

export interface BuildingPlan {
  title: string;
  palette: Palette;
  rooms: RoomPlan[];
  /** What the cabin prioritised or left out, for development inspection and real diagnosis. */
  intelligence?: unknown;
}

type WallItem = { kind: 'poster'; page: PosterPage; width: number } | { kind: 'door'; link: LinkTarget; width: number };

/** Whether a section begins at this page, where the walls and rooms can part without splitting one. */
const opens = (pages: PosterPage[], i: number) => i === 0 || i === pages.length || !!pages[i].opensSection;

/** Sizes and hangs the feature on the far wall, within the span from `left` to `right`. */
export function hangFeature(feature: FeaturePages, left: number, right: number, z: number): PlacedPoster[] {
  const span = right - left;
  const withHeight = (page: PosterPage, width: number, maxWidth = width) => {
    const factor = Math.min(width, maxWidth) / page.widthM;
    return scalePage(page, Math.min(factor, FEATURE_MAX_H / page.heightM));
  };
  const { text, picture, plaque } = feature;
  const hungText = text && withHeight(text, picture ? FEATURE_TEXT_W : FEATURE_TEXT_ONLY_W, span);
  const plaqueRoom = picture && plaque ? plaque.widthM + PLAQUE_GAP : 0;
  const pictureSpace = span - (hungText ? hungText.widthM + FEATURE_GAP : 0) - plaqueRoom;
  const hungPicture = picture && withHeight(picture, pictureSpace);
  const hungPlaque = hungPicture ? plaque : undefined;
  const pages = [hungText, hungPicture, hungPlaque].filter((page): page is PosterPage => !!page);
  const gapAfter = (page: PosterPage) => (page === hungPicture && hungPlaque ? PLAQUE_GAP : FEATURE_GAP);
  const total = pages.reduce((sum, page, i) => sum + page.widthM + (i < pages.length - 1 ? gapAfter(page) : 0), 0);
  let x = left + (span - total) / 2;
  return pages.map((page) => {
    const y = page === hungPlaque ? Math.max(PLAQUE_CENTRE_Y, page.heightM / 2 + PLAQUE_FLOOR_CLEARANCE) : FEATURE_CENTRE_Y;
    const placed = { page, x: x + page.widthM / 2, y, z, rotationY: 0 };
    x += page.widthM + gapAfter(page);
    return placed;
  });
}

const runOf = (list: WallItem[]) => list.reduce((sum, it) => sum + it.width + WALL_GAP, 0) - (list.length ? WALL_GAP : 0);

/** Splits wall items so each side's run is as near to equal as order allows. */
export function splitWalls(items: WallItem[]): { left: WallItem[]; right: WallItem[]; run: number } {
  const { left, right, run } = arrangeWalls(items.flatMap((item) => (item.kind === 'poster' ? [item.page] : [])), [], null);
  return { left, right, run };
}

export interface WallArrangement {
  left: WallItem[];
  far: PosterPage[];
  right: WallItem[];
  /** The longer side wall's run of things. */
  run: number;
}

/**
 * Hangs a room's pages in reading order round three walls: down the left from the entrance,
 * across the far wall if it's free (`farSpan` wide), and back up the right. Each section stays on
 * one wall unless parting it makes for a much shorter room. The menu's doors stand together, by the
 * entrance, half to each side, as a menu is the first thing on a page.
 */
export function arrangeWalls(pages: PosterPage[], links: LinkTarget[], farSpan: number | null): WallArrangement {
  const posters: WallItem[] = pages.map((page) => ({ kind: 'poster', page, width: page.widthM }));
  const doors: WallItem[] = links.map((link) => ({ kind: 'door', link, width: DOOR_WIDTH }));
  const leftDoors = doors.slice(0, Math.ceil(doors.length / 2));
  const rightDoors = doors.slice(leftDoors.length);
  const n = posters.length;
  let best: WallArrangement & { cost: number } = { left: [], far: [], right: [], run: Infinity, cost: Infinity };
  for (let a = 0; a <= n; a++) {
    for (let b = a; b <= n; b++) {
      if (b > a && farSpan === null) break;
      const far = posters.slice(a, b);
      if (far.length && runOf(far) > farSpan!) break;
      const left = [...leftDoors, ...posters.slice(0, a)];
      const right = [...posters.slice(b), ...rightDoors];
      const run = Math.max(runOf(left), runOf(right));
      const splits = (opens(pages, a) ? 0 : 1) + (b !== a && !opens(pages, b) ? 1 : 0);
      // A little in favour of a full far wall, which is otherwise bare.
      const cost = run + splits * SECTION_SPLIT_COST - runOf(far) * 0.01;
      if (cost < best.cost - 1e-9) best = { left, far: far.map((item) => (item as { page: PosterPage }).page), right, run, cost };
    }
  }
  const { cost: _cost, ...arrangement } = best;
  return { ...arrangement, run: n || doors.length ? arrangement.run : 0 };
}

/**
 * Shares pages among rooms a section at a time, so that a section isn't parted between rooms unless
 * it's too long for one. Returns where each room's pages start.
 */
export function roomStarts(pages: PosterPage[]): number[] {
  const starts = [0];
  let count = 0;
  let width = 0;
  let i = 0;
  while (i < pages.length) {
    let end = i + 1;
    while (end < pages.length && !opens(pages, end)) end++;
    const unit = pages.slice(i, end);
    const unitWidth = unit.reduce((sum, page) => sum + page.widthM + WALL_GAP, 0);
    const fits = count + unit.length <= MAX_POSTERS_PER_ROOM && width + unitWidth <= MAX_ROOM_ITEMS_M;
    if (!fits && count > 0) {
      starts.push(i);
      count = 0;
      width = 0;
    }
    // A section too long for any room fills rooms of its own, one after another.
    for (const page of unit) {
      if (count > 0 && (count + 1 > MAX_POSTERS_PER_ROOM || width + page.widthM + WALL_GAP > MAX_ROOM_ITEMS_M)) {
        starts.push(i);
        count = 0;
        width = 0;
      }
      count++;
      width += page.widthM + WALL_GAP;
      i++;
    }
  }
  return starts;
}

function posterY(heightM: number): number {
  return Math.max(EYE_LEVEL, heightM / 2 + FLOOR_CLEARANCE);
}

function planRoom(
  index: number,
  roomCount: number,
  pages: PosterPage[],
  links: LinkTarget[],
  sign: PosterPage,
  nextLabel: string | undefined,
  prevLabel: string | undefined,
  hasBack: boolean,
  feature: FeaturePages = {},
  /** Previous and next, either side of what's on the far wall. */
  flank: { prev?: LinkTarget; next?: LinkTarget } = {},
): RoomPlan {
  const hasFeature = !!(feature.text || feature.picture);
  const hasNext = index < roomCount - 1;
  const halfW = ROOM_WIDTH / 2;
  // With nothing of the page's own to show there, the far wall is for the middle of the reading, beside the way on.
  const farLeft = -halfW + FEATURE_SIDE_MARGIN;
  const farRight = hasNext ? halfW - FEATURE_SIDE_MARGIN - DOOR_WIDTH - FEATURE_GAP : halfW - FEATURE_SIDE_MARGIN;
  const { left, far, right, run } = arrangeWalls(pages, links, hasFeature ? null : farRight - farLeft);
  const length = Math.max(MIN_ROOM_LENGTH, run + WALL_END_MARGIN * 2);
  const halfL = length / 2;
  const posters: PlacedPoster[] = [];
  const doors: PlacedDoor[] = [];

  const placeRun = (list: WallItem[], x: number, rotationY: number, startZ: number, direction: 1 | -1) => {
    let z = startZ;
    for (const item of list) {
      const center = z + (direction * item.width) / 2;
      if (item.kind === 'poster') {
        posters.push({ page: item.page, x, y: posterY(item.page.heightM), z: center, rotationY });
      } else {
        doors.push({
          kind: 'link',
          label: item.link.label,
          ...(item.link.detail ? { detail: item.link.detail } : {}),
          href: item.link.href,
          imageSrc: item.link.imageSrc,
          ...(item.link.pager ? { pager: item.link.pager } : {}),
          x,
          y: DOOR_HEIGHT / 2,
          z: center,
          rotationY,
        });
      }
      z += direction * (item.width + WALL_GAP);
    }
  };
  const leftX = -halfW + WALL_OFFSET;
  const rightX = halfW - WALL_OFFSET;
  // Left wall from the entrance to the far end, right wall from the far end back.
  placeRun(left, leftX, Math.PI / 2, halfL - WALL_END_MARGIN, -1);
  const beforeRight = posters.length;
  placeRun(right, rightX, -Math.PI / 2, -halfL + WALL_END_MARGIN, 1);
  const rightCount = posters.length - beforeRight;

  const entryZ = halfL - WALL_OFFSET;
  const farZ = -halfL + WALL_OFFSET;
  // The wall you came in by: back a room, back a page, and always the way out to the landscape.
  const entrance: Pick<PlacedDoor, 'kind' | 'label' | 'targetRoom'>[] = [
    ...(index > 0 ? [{ kind: 'prev' as const, label: prevLabel ?? '←', targetRoom: index - 1 }] : []),
    ...(hasBack ? [{ kind: 'exit' as const, label: '' }] : []),
    { kind: 'home', label: '' },
  ];
  let sideDoorIndex = 0;
  const sideDoors = entrance.length - 1;
  entrance.forEach((door) => {
    const x = door.kind === 'home'
      ? 0
      : sideDoors === 1
        ? -ENTRANCE_SPACING
        : sideDoorIndex++ === 0
          ? -ENTRANCE_SPACING
          : ENTRANCE_SPACING;
    doors.push({ ...door, x, y: DOOR_HEIGHT / 2, z: entryZ, rotationY: Math.PI });
  });

  const nextX = hasFeature || far.length ? halfW - FEATURE_SIDE_MARGIN - DOOR_WIDTH / 2 : 0;
  if (hasNext) doors.push({ kind: 'next', label: nextLabel ?? '→', targetRoom: index + 1, x: nextX, y: DOOR_HEIGHT / 2, z: farZ, rotationY: 0 });
  let featureStart = -halfW + FEATURE_SIDE_MARGIN;
  let featureEnd = hasNext ? nextX - DOOR_WIDTH / 2 - FEATURE_GAP : halfW - FEATURE_SIDE_MARGIN;
  // Stepping back on the left of the page's picture, and on on the right, as in a book.
  const flankDoor = (link: LinkTarget, x: number) =>
    doors.push({ kind: 'link', label: link.label, href: link.href, ...(link.pager ? { pager: link.pager } : {}), x, y: DOOR_HEIGHT / 2, z: farZ, rotationY: 0 });
  if (flank.prev) {
    flankDoor(flank.prev, featureStart + DOOR_WIDTH / 2);
    featureStart += DOOR_WIDTH + FEATURE_GAP;
  }
  if (flank.next) {
    flankDoor(flank.next, featureEnd - DOOR_WIDTH / 2);
    featureEnd -= DOOR_WIDTH + FEATURE_GAP;
  }
  // First in reading order, as it's what the page opens with.
  posters.unshift(...hangFeature(feature, featureStart, featureEnd, farZ + WALL_OFFSET));
  if (far.length) {
    // Centred in its span, in order, at the same height as the side walls'.
    let x = farLeft + (farRight - farLeft - runOf(far.map((page) => ({ kind: 'poster', page, width: page.widthM }) as WallItem))) / 2;
    const across = far.map((page) => {
      const placed = { page, x: x + page.widthM / 2, y: posterY(page.heightM), z: farZ + WALL_OFFSET, rotationY: 0 };
      x += page.widthM + WALL_GAP;
      return placed;
    });
    // After the left wall's, before the right wall's.
    posters.splice(posters.length - rightCount, 0, ...across);
  }

  const tallest = Math.max(0, ...posters.map((poster) => poster.y + poster.page.heightM / 2));
  return {
    index,
    width: ROOM_WIDTH,
    length,
    height: Math.max(ROOM_HEIGHT, tallest + HEADROOM),
    posters,
    doors,
    // On the podium in the middle of the room, facing you as you come in. Form podiums keep a readable face height.
    sign: { page: scalePage(sign, sign.forms?.length ? podiumScale(sign) : PODIUM_FACE_W / sign.widthM), x: 0, y: PODIUM_FACE_Y, z: 0, rotationY: 0 },
  };
}

/** Fewer than this many left-over menu entries make a line of links rather than a board, as in a page's own lists. */
const MIN_OVERFLOW_BOARD = 3;

/** The main menu's entries beyond what doors can hold: a board of hatches, or for one or two, a line of links. */
function directoryBlock(links: LinkTarget[], palette: Palette, model: SiteModel): LinkGridBlock | ParagraphBlock {
  if (links.length >= MIN_OVERFLOW_BOARD) {
    return { kind: 'links', items: links.map((link) => ({ href: link.href, label: link.label, ...(link.detail ? { detail: link.detail } : {}), ...(link.group ? { group: link.group, description: link.group } : {}) })) };
  }
  const style = { color: palette.link, fontFamily: model.bodyFont, fontSizePx: model.baseFontPx, fontWeight: 400, italic: false };
  const runs = links.flatMap((link, i) => [...(i ? [{ text: ' · ', style }] : []), { text: link.label, style, href: link.href }]);
  return { kind: 'paragraph', runs, align: 'left' };
}

/**
 * What a room is about: its first heading or, when it opens partway through a section and has
 * none of its own, the heading of the section it continues.
 */
function headingAt(pages: PosterPage[], starts: number[], room: number): string | undefined {
  const start = starts[room] ?? pages.length;
  const end = starts[room + 1] ?? pages.length;
  const own = pages.slice(start, end).find((p) => p.firstHeading);
  if (own) return own.firstHeading;
  for (let i = Math.min(start, pages.length) - 1; i >= 0; i--) {
    if (pages[i].firstHeading) return pages[i].firstHeading;
  }
  return undefined;
}

/** Boards of hatches are drawn at the size of a door's panel; hung larger, they read across the room. */
const BOARD_ENLARGEMENT = 1.4;
const MAX_ENLARGED_BOARD_W = 3.6;
const MAX_ENLARGED_BOARD_H = 2.6;

/** A board of hatches as large as reads well from across the room, within what a wall holds. */
export function enlargeBoard(page: PosterPage): PosterPage {
  if (!page.hatches?.length) return page;
  const factor = Math.min(BOARD_ENLARGEMENT, MAX_ENLARGED_BOARD_W / page.widthM, MAX_ENLARGED_BOARD_H / page.heightM);
  return factor > 1 ? scalePage(page, factor) : page;
}

export interface PlanOptions {
  /** Whether there is a previous page to go back to, rather than only the landscape. */
  hasBack?: boolean;
}

/** How a podium page will be scaled onto the face, before the room presents it. */
function podiumScale(page: PosterPage): number {
  return Math.min(PODIUM_FACE_W / page.widthM, PODIUM_FORM_MAX_H / page.heightM);
}
/** A task POST keeps the existing podium rule; a detail-rich GET search reads better as a wall panel than a shrunken lectern. */
const MIN_SEARCH_PODIUM_SCALE = 0.95;

/**
 * Plans the entrance around what the page is for, then splits the remaining cabin into rooms.
 * Main navigation doors keep first-room priority; overflow becomes an entrance-adjacent board rather
 * than being appended at the far end. Primary form podiums preserve the original single-POST product
 * behaviour, while a useful site search can relieve a page without one. Room dimensions are unchanged.
 */
export function planBuilding(model: SiteModel, measure: Measure, options: PlanOptions = {}): BuildingPlan {
  const { palette, baseFontPx } = model;
  const hasBack = options.hasBack ?? true;
  const cabin = planCabinPage(model);
  // Valid paging doors flank the far wall independently of content door policy.
  const anonymous = !model.personalized;
  const pager = PAGER_ORDER.flatMap((kind) => {
    const found = model.links.filter((l) => l.role === 'pager' && l.pager === kind && analyseLink(l, anonymous).validity !== 'low-value').slice(0, 1);
    return found.map((link) => ({ ...link, label: PAGER_LABEL[link.pager as PagerKind] }));
  });
  const flank = { prev: pager.find((l) => l.pager === 'prev'), next: pager.find((l) => l.pager === 'next') };
  const doorLinks = cabin.doorLinks;
  // A room can feature one supported task form: the existing single POST shop/contact action, or a
  // preferred site search when there is no such POST. Tall/unsupported forms remain on walls.
  const primaryForm = cabin.primary;
  const candidateForm = primaryForm ? formPodiumPage(model, primaryForm, measure) : null;
  const candidateScale = candidateForm ? podiumScale(candidateForm) : 0;
  // Search/filter pages can carry every choice for the results page. Keep the query task on the wall
  // when a full form would have to be shrunk to be unusably small, while a focused search still gets the podium.
  const searchPodiumTooSmall = !!(candidateForm && cabin.primarySearch && primaryForm?.method !== 'post' && candidateScale < MIN_SEARCH_PODIUM_SCALE);
  const podiumForm = candidateForm && !searchPodiumTooSmall ? candidateForm : null;
  const wallBlocks = primaryForm && podiumForm ? cabin.blocks.filter((block) => block !== primaryForm) : cabin.blocks;
  const directory = cabin.overflow.length ? directoryBlock(cabin.overflow, palette, model) : null;
  const feature = pickFeature(wallBlocks);
  const withDirectory = (blocks: typeof feature.rest) => {
    if (!directory) return blocks;
    // A hoisted search still comes first; the larger menu board follows it on the opening wall.
    const searchPodium = !!podiumForm && cabin.primary === cabin.search;
    const searchLeads = !!cabin.search && blocks[0] === cabin.search && !searchPodium;
    return searchLeads ? [blocks[0], directory, ...blocks.slice(1)] : [directory, ...blocks];
  };
  const flowRest = withDirectory(feature.rest);
  const flow = paginate(flowRest, palette, baseFontPx, measure);
  // A last scrap of text belongs with the opening, not on a poster of its own.
  const scrapOnly = feature.blocks.length > 0 && flow.length === 1 && isThinPage(flow[0]);
  const [textPage, ...moreText] = feature.blocks.length ? paginate(scrapOnly ? [...feature.blocks, ...flowRest] : feature.blocks, palette, baseFontPx, measure) : [];
  // A very long opening carries on as ordinary posters.
  // With a picture to show, a scrap of words with nothing to join is better left off, as on any page with more to it.
  const scrapsBesideAPicture = !!feature.image && flow.length > 0 && flow.every(isScrapPage);
  const pages = [...moreText, ...(scrapOnly || scrapsBesideAPicture ? [] : flow)].map(enlargeBoard);
  // planCabinPage can recommend a podium before form layout has measured one. Replace that prospective decision with the actual page/face outcome,
  // keeping development-panel ids contiguous after later planning additions.
  const diagnostics: CabinDiagnostic[] = cabin.diagnostics.filter((diagnostic) => diagnostic.kind !== 'podium').map((diagnostic, index) => ({ ...diagnostic, id: `d${index + 1}` }));
  const addDiagnostic = (kind: CabinDiagnostic['kind'], subject: string, action: string, reason: string) => {
    diagnostics.push({ id: `d${diagnostics.length + 1}`, kind, subject, action, reason });
  };
  if (primaryForm && candidateForm && podiumForm) {
    addDiagnostic('podium', primaryForm.label || 'Form', 'podium', `${cabin.primarySearch ? 'The preferred search' : 'The primary form'} fits one podium page: unscaled ${candidateForm.widthM.toFixed(2)} × ${candidateForm.heightM.toFixed(2)} m, face scale ${Math.round(candidateScale * 100)}%. It will stand on every room’s podium, removed from the wall flow.`);
  } else if (primaryForm && candidateForm && searchPodiumTooSmall) {
    addDiagnostic('podium', primaryForm.label || 'Form', 'wall', `The preferred search form would render at ${Math.round(candidateScale * 100)}% on the podium (unscaled ${candidateForm.widthM.toFixed(2)} × ${candidateForm.heightM.toFixed(2)} m), below the ${Math.round(MIN_SEARCH_PODIUM_SCALE * 100)}% readable minimum we allow for a GET search podium. It remains a hoisted entrance wall panel with the same HUD keyboard, with its full fields and context visible.`);
  } else if (primaryForm && !candidateForm) {
    addDiagnostic('podium', primaryForm.label || 'Form', 'wall', 'The primary form did not fit one podium page at layout size, so it remains a labelled panel in the reading order rather than being clipped.');
  } else if (!primaryForm) {
    const wanted = cabin.diagnostics.find((diagnostic) => diagnostic.kind === 'podium');
    if (wanted) addDiagnostic('podium', wanted.subject, 'wall', wanted.reason);
  }
  if (directory) addDiagnostic('navigation', 'Navigation overflow', 'entrance board', `${cabin.overflow.length} eligible links beyond the door limit are placed on an entrance-adjacent board at the start of the first wall run, not after the page’s other content.`);
  const starts = roomStarts(pages);
  const roomCount = starts.length;
  const plaque = feature.image ? plaqueOf(feature.image, palette, baseFontPx, measure, { heading: model.headingFont, body: model.bodyFont }) : null;
  const sign = podiumForm ?? signPage(model, measure);
  const pagesInRoom = (i: number) => pages.slice(starts[i], starts[i + 1] ?? pages.length);
  const rooms: RoomPlan[] = [];
  for (let i = 0; i < roomCount; i++) {
    const heading = (index: number) => headingAt(pages, starts, index) ?? textPage?.firstHeading;
    const roomFeature: FeaturePages =
      i === 0
        ? {
            ...(textPage ? { text: textPage } : {}),
            ...(feature.image ? { picture: pictureOf(feature.image, palette.surface) } : {}),
            ...(plaque ? { plaque } : {}),
          }
        : {};
    rooms.push(planRoom(i, roomCount, pagesInRoom(i), i === 0 ? doorLinks : [], sign, heading(i + 1), heading(i - 1), hasBack, roomFeature, i === 0 ? flank : {}));
  }
  return { title: model.title, palette, rooms, intelligence: { diagnostics } };
}
