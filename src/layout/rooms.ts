/**
 * Plans the inside of a site's building. Content is split into a chain of rooms, which
 * also bounds how many textures exist at once: only the room you're in is painted.
 *
 * Coordinates: a room is centred on the origin, you enter at +z and face -z. Reading order
 * runs clockwise: down the left wall (x < 0) then back along the right wall.
 */
import type { InlineRun, LinkTarget, ListBlock, Palette, SiteModel } from '../site/model';
import { pickFeature } from './feature';
import { isThinPage, paginate, pictureOf, scalePage, signPage, type PosterPage } from './poster';
import type { Measure } from './text';

export const ROOM_WIDTH = 11;
export const ROOM_HEIGHT = 4.4;
export const MIN_ROOM_LENGTH = 10;
export const DOOR_WIDTH = 1.2;
export const DOOR_HEIGHT = 2.3;
export const MAX_POSTERS_PER_ROOM = 6;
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

/** What hangs on a room's far wall: the page's main words, its main picture, or both. */
export interface FeaturePages {
  text?: PosterPage;
  picture?: PosterPage;
}

export interface BuildingPlan {
  title: string;
  palette: Palette;
  rooms: RoomPlan[];
}

type WallItem = { kind: 'poster'; page: PosterPage; width: number } | { kind: 'door'; link: LinkTarget; width: number };

/** Sizes and hangs the feature on the far wall, within the span from `left` to `right`. */
export function hangFeature(feature: FeaturePages, left: number, right: number, z: number): PlacedPoster[] {
  const span = right - left;
  const withHeight = (page: PosterPage, width: number, maxWidth = width) => {
    const factor = Math.min(width, maxWidth) / page.widthM;
    return scalePage(page, Math.min(factor, FEATURE_MAX_H / page.heightM));
  };
  const { text, picture } = feature;
  const hungText = text && withHeight(text, picture ? FEATURE_TEXT_W : FEATURE_TEXT_ONLY_W, span);
  const pictureSpace = span - (hungText ? hungText.widthM + FEATURE_GAP : 0);
  const hungPicture = picture && withHeight(picture, pictureSpace);
  const pages = [hungText, hungPicture].filter((page): page is PosterPage => !!page);
  const total = pages.reduce((sum, page) => sum + page.widthM, 0) + FEATURE_GAP * (pages.length - 1);
  let x = left + (span - total) / 2;
  return pages.map((page) => {
    const placed = { page, x: x + page.widthM / 2, y: FEATURE_CENTRE_Y, z, rotationY: 0 };
    x += page.widthM + FEATURE_GAP;
    return placed;
  });
}

/** Spreads doors evenly among the posters, so an exit is always within reach. */
export function interleave(pages: PosterPage[], links: LinkTarget[]): WallItem[] {
  const items: WallItem[] = pages.map((page) => ({ kind: 'poster', page, width: page.widthM }));
  const doors: WallItem[] = links.map((link) => ({ kind: 'door', link, width: DOOR_WIDTH }));
  if (!doors.length) return items;
  const out: WallItem[] = [];
  const stride = (items.length + 1) / (doors.length + 1);
  let nextPoster = 0;
  doors.forEach((door, i) => {
    const postersBefore = Math.round(stride * (i + 1));
    while (nextPoster < postersBefore && nextPoster < items.length) out.push(items[nextPoster++]);
    out.push(door);
  });
  while (nextPoster < items.length) out.push(items[nextPoster++]);
  return out;
}

/** Splits wall items so each side's run is as near to equal as order allows. */
export function splitWalls(items: WallItem[]): { left: WallItem[]; right: WallItem[]; run: number } {
  const runOf = (list: WallItem[]) => list.reduce((sum, it) => sum + it.width + WALL_GAP, 0) - (list.length ? WALL_GAP : 0);
  let best = 0;
  let bestRun = Infinity;
  for (let i = 0; i <= items.length; i++) {
    const run = Math.max(runOf(items.slice(0, i)), runOf(items.slice(i)));
    if (run < bestRun) {
      bestRun = run;
      best = i;
    }
  }
  return { left: items.slice(0, best), right: items.slice(best), run: bestRun === Infinity ? 0 : bestRun };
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
): RoomPlan {
  const { left, right, run } = splitWalls(interleave(pages, links));
  const length = Math.max(MIN_ROOM_LENGTH, run + WALL_END_MARGIN * 2);
  const halfW = ROOM_WIDTH / 2;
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
  placeRun(right, rightX, -Math.PI / 2, -halfL + WALL_END_MARGIN, 1);

  const entryZ = halfL - WALL_OFFSET;
  const farZ = -halfL + WALL_OFFSET;
  // The wall you came in by: back a room, back a page, and always the way out to the landscape.
  const entrance: Pick<PlacedDoor, 'kind' | 'label' | 'targetRoom'>[] = [
    ...(index > 0 ? [{ kind: 'prev' as const, label: prevLabel ?? '←', targetRoom: index - 1 }] : []),
    ...(hasBack ? [{ kind: 'exit' as const, label: '' }] : []),
    { kind: 'home', label: '' },
  ];
  entrance.forEach((door, i) => {
    const x = (i - (entrance.length - 1) / 2) * ENTRANCE_SPACING;
    doors.push({ ...door, x, y: DOOR_HEIGHT / 2, z: entryZ, rotationY: Math.PI });
  });

  const hasFeature = !!(feature.text || feature.picture);
  const hasNext = index < roomCount - 1;
  const nextX = hasFeature ? halfW - FEATURE_SIDE_MARGIN - DOOR_WIDTH / 2 : 0;
  if (hasNext) doors.push({ kind: 'next', label: nextLabel ?? '→', targetRoom: index + 1, x: nextX, y: DOOR_HEIGHT / 2, z: farZ, rotationY: 0 });
  const featureEnd = hasNext ? nextX - DOOR_WIDTH / 2 - FEATURE_GAP : halfW - FEATURE_SIDE_MARGIN;
  // First in reading order, as it's what the page opens with.
  posters.unshift(...hangFeature(feature, -halfW + FEATURE_SIDE_MARGIN, featureEnd, farZ + WALL_OFFSET));

  return {
    index,
    width: ROOM_WIDTH,
    length,
    height: ROOM_HEIGHT,
    posters,
    doors,
    // On the podium in the middle of the room, facing you as you come in.
    sign: { page: scalePage(sign, PODIUM_FACE_W / sign.widthM), x: 0, y: PODIUM_FACE_Y, z: 0, rotationY: 0 },
  };
}

function directoryBlock(links: LinkTarget[], palette: Palette, model: SiteModel): ListBlock {
  const style = { color: palette.link, fontFamily: model.bodyFont, fontSizePx: model.baseFontPx, fontWeight: 400, italic: false };
  return {
    kind: 'list',
    ordered: false,
    markers: false,
    start: 1,
    items: links.map((link) => ({ runs: [{ text: link.label, style, href: link.href } as InlineRun], children: [] })),
  };
}

/**
 * What a room is about: its first heading or, when it opens partway through a section and has
 * none of its own, the heading of the section it continues.
 */
function headingAt(pages: PosterPage[], room: number): string | undefined {
  const start = room * MAX_POSTERS_PER_ROOM;
  const own = pages.slice(start, start + MAX_POSTERS_PER_ROOM).find((p) => p.firstHeading);
  if (own) return own.firstHeading;
  for (let i = Math.min(start, pages.length) - 1; i >= 0; i--) {
    if (pages[i].firstHeading) return pages[i].firstHeading;
  }
  return undefined;
}

export interface PlanOptions {
  /** Whether there is a previous page to go back to, rather than only the landscape. */
  hasBack?: boolean;
}

/**
 * Only the site's main navigation becomes doors, all in the first room, as the first thing
 * you see of a site. Any that don't fit are listed on a poster, still clickable. Every other
 * link is on the poster holding it.
 */
export function planBuilding(model: SiteModel, measure: Measure, options: PlanOptions = {}): BuildingPlan {
  const { palette, baseFontPx } = model;
  const hasBack = options.hasBack ?? true;
  const nav = model.links.filter((l) => l.role === 'nav');
  const doorLinks = nav.slice(0, MAX_DOORS_PER_ROOM);
  const overflow = nav.slice(MAX_DOORS_PER_ROOM);
  const feature = pickFeature(overflow.length ? [...model.blocks, directoryBlock(overflow, palette, model)] : model.blocks);
  const flow = paginate(feature.rest, palette, baseFontPx, measure);
  // A last scrap of text belongs with the opening, not on a poster of its own.
  const scrapOnly = feature.blocks.length > 0 && flow.length === 1 && isThinPage(flow[0]);
  const [textPage, ...moreText] = feature.blocks.length ? paginate(scrapOnly ? [...feature.blocks, ...feature.rest] : feature.blocks, palette, baseFontPx, measure) : [];
  // A very long opening carries on as ordinary posters.
  const pages = [...moreText, ...(scrapOnly ? [] : flow)];

  const roomCount = Math.max(1, Math.ceil(pages.length / MAX_POSTERS_PER_ROOM));
  const sign = signPage(model, measure);
  const pagesInRoom = (i: number) => pages.slice(i * MAX_POSTERS_PER_ROOM, (i + 1) * MAX_POSTERS_PER_ROOM);
  const rooms: RoomPlan[] = [];
  for (let i = 0; i < roomCount; i++) {
    const heading = (index: number) => headingAt(pages, index) ?? textPage?.firstHeading;
    const roomFeature: FeaturePages =
      i === 0
        ? {
            ...(textPage ? { text: textPage } : {}),
            ...(feature.image ? { picture: pictureOf(feature.image, palette.surface) } : {}),
          }
        : {};
    rooms.push(planRoom(i, roomCount, pagesInRoom(i), i === 0 ? doorLinks : [], sign, heading(i + 1), heading(i - 1), hasBack, roomFeature));
  }
  return { title: model.title, palette, rooms };
}
