/** Turns a RoomPlan into meshes: a finished room in the site's styling, with posters and doors. */
import * as THREE from 'three';
import type { Collider } from '../app/collision';
import { config } from '../config';
import { placeDecor, type DecorSpot } from '../layout/decor';
import { hashString } from '../util/random';
import { createDecorFinishes } from './decor/parts';
import { defaultDecorRegistry, type DecorRegistry } from './decor/registry';
import { assembleModel } from './lowPoly';
import { createHatch } from './hatch';
import { PX_PER_M } from '../layout/scale';
import { hitTestFormPage, hitTestPage, type PosterPage } from '../layout/poster';
import { focusedFormKeyboard, hitTestFormKeyboard } from '../layout/formKeyboard';
import type { PlacedDoor, RoomPlan } from '../layout/rooms';
import { blend } from '../site/color';
import type { NavStyle, Palette, SiteStyle } from '../site/model';
import { canvasTexture, context2d, createCanvas, loadImage } from './canvas';
import { appLogo, createDoor, type DoorHandle } from './door';
import { paintPoster, posterImageSources } from './painter';
import {
  FLOOR_TILE_M,
  FLOOR_TILE_PX,
  paintCarpet,
  paintFloor,
  paintFloorBump,
  paintSoftShadow,
  paintWall,
  paintWallBump,
  roomColors,
  WALL_TILE_PX,
} from './roomTextures';

export { roomColors };

export type DoorAction =
  | { type: 'open'; url: string }
  | { type: 'room'; index: number; arrive: 'entry' | 'far' }
  | { type: 'back' }
  | { type: 'home' }
  | { type: 'searchKey'; key: string }
  /** Activating a control on a form's podium. */
  | { type: 'formControl'; formId: string; controlId: string; kind: string; optionIndex?: number; key?: string }
  /** To another village in the landscape, by its key: a feed's, a friend's, or 'home'. */
  | { type: 'jump'; cluster: string };

export interface Interactable {
  mesh: THREE.Object3D;
  /** The action and its description at a point on the mesh, or null when nothing is there. */
  resolve(uv: THREE.Vector2 | null): { label: string; action: DoorAction } | null;
  door?: DoorHandle;
}

/** A door to another page, which can be relabelled once more is known about that page. */
export interface LinkDoor {
  href: string;
  /** What the door shows at the moment. */
  title: string;
  dress(info: { title?: string; detail?: string; logoSrc?: string; logoBackground?: string }): void;
}

export interface BuiltRoom {
  group: THREE.Group;
  interactables: Interactable[];
  linkDoors: LinkDoor[];
  /** Solid things that doors can be hidden behind. */
  occluders: THREE.Object3D[];
  /** Pot plants and ornaments around the edges, which can't be walked through. */
  decor: DecorSpot[];
  /** The hatches on the room's boards, each a way on, and where they are. */
  hatches: { label: string; href: string; x: number; y: number; z: number; rotationY: number }[];
  colliders: Collider[];
  /** Repaints the posters without touching the scene, after a form's value or status changes. */
  repaintForms(): void;
  dispose(): void;
}

export interface RoomContext {
  palette: Palette;
  style: SiteStyle;
  exitLabel: string;
  /** Keeps a site's wallpaper and grain the same in all its rooms. */
  seed: string;
  /** Shown on any door without a picture of its own. */
  logo?: { src: string; background?: string };
  /** The decoration styles to furnish it with. */
  decor?: DecorRegistry;
}

/**
 * Stands decorations round the room's edges, each in its own colours and height, some glazed in
 * the site's colour. Their look depends on the room, so each room keeps its own on every visit.
 */
function furnish(plan: RoomPlan, context: RoomContext, res: Resources): { group: THREE.Group; spots: DecorSpot[]; colliders: Collider[] } {
  const registry = context.decor ?? defaultDecorRegistry;
  const seed = hashString(`${context.seed}|${plan.index}|${plan.posters.length}|${plan.doors.length}`);
  const spots = placeDecor(plan, registry.styles, config().rooms.decorations, seed);
  const group = new THREE.Group();
  group.name = 'decor';
  const colliders: Collider[] = [];
  if (!spots.length) return { group, spots, colliders };
  // Shared by colour across the room, so meshes still merge per material; freed with the room.
  const finishes = res.track(createDecorFinishes(context.palette.accent));
  for (const spot of spots) {
    const adapter = registry.byStyle(spot.style)!;
    const model = assembleModel((builder) => adapter.build(builder), spot.seed, finishes.finish(spot.seed), 'decor');
    model.name = `decor-${spot.style}`;
    model.userData.decorStyle = spot.style;
    model.position.set(spot.x, 0, spot.z);
    model.rotation.y = spot.rotationY;
    // Stretched upright only, so it takes the same floor.
    model.scale.set(spot.scale, spot.scale * spot.stretch, spot.scale);
    model.traverse((child) => {
      if (child instanceof THREE.Mesh) res.track(child.geometry);
    });
    group.add(model);
    colliders.push({ x: spot.x, z: spot.z, halfWidth: spot.radius, halfDepth: spot.radius, rotationY: 0 });
  }
  return { group, spots, colliders };
}

/** How far a poster's face stands off the wall, in its frame; a board's hatches sit just in front of it. */
const POSTER_FACE_Z = 0.046;
const MAX_LAMPS = 3;
const BEAM_SPACING = 2.4;
const CARPET_WIDTH = 3;
const CARPET_PX_PER_M = 100;
const MAX_CARPET_PX = 2048;
const SHADOW_PX = 128;
const WALL_BUMP_PX = 512;
const LAMP_COLOR = 0xfff1d8;

/** Resources shared by a room's meshes, freed together when you leave it. */
class Resources {
  private readonly items: { dispose(): void }[] = [];

  track<T extends { dispose(): void }>(item: T): T {
    this.items.push(item);
    return item;
  }

  disposeAll(): void {
    this.items.forEach((item) => item.dispose());
    this.items.length = 0;
  }
}

function tiledTexture(res: Resources, size: number, paint: (ctx: CanvasRenderingContext2D) => void, srgb = true): { texture: THREE.CanvasTexture; repaint: () => void } {
  const canvas = createCanvas(size, size);
  const ctx = context2d(canvas);
  const texture = res.track(canvasTexture(canvas, 8));
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  if (!srgb) texture.colorSpace = THREE.NoColorSpace;
  const repaint = () => {
    paint(ctx);
    texture.needsUpdate = true;
  };
  repaint();
  return { texture, repaint };
}

function box(res: Resources, width: number, height: number, depth: number, material: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(res.track(new THREE.BoxGeometry(width, height, depth)), material);
}

function loadWhileLive(src: string, isLive: () => boolean, onLoad: (image: HTMLImageElement) => void): void {
  loadImage(src).then(
    (image) => {
      if (isLive()) onLoad(image);
    },
    () => undefined,
  );
}

function buildShell(plan: RoomPlan, context: RoomContext, res: Resources, isLive: () => boolean): THREE.Group {
  const shell = new THREE.Group();
  shell.name = 'shell';
  const { width, length, height } = plan;
  const { palette, style, seed } = context;
  const c = roomColors(palette, style);

  // Walls: one tile is the full height of the wall, so bands line up all the way round.
  const siteImages = new Map<string, HTMLImageElement>();
  const spec = { palette, style, heightM: height, seed };
  const wallMap = tiledTexture(res, WALL_TILE_PX, (ctx) => paintWall(ctx, spec, (src) => siteImages.get(src)));
  for (const surface of [style.wall, style.header, style.footer]) {
    if (surface?.image) {
      const { src } = surface.image;
      loadWhileLive(src, isLive, (image) => {
        siteImages.set(src, image);
        wallMap.repaint();
      });
    }
  }
  const wallBump = tiledTexture(res, WALL_BUMP_PX, (ctx) => {
    ctx.save();
    ctx.scale(WALL_BUMP_PX / WALL_TILE_PX, WALL_BUMP_PX / WALL_TILE_PX);
    paintWallBump(ctx, spec);
    ctx.restore();
  }, false);
  const wallMaterial = res.track(new THREE.MeshStandardMaterial({ map: wallMap.texture, bumpMap: wallBump.texture, bumpScale: 1.4, roughness: 0.92 }));

  const walls: [number, number, number, number][] = [
    [length, -width / 2, 0, Math.PI / 2],
    [length, width / 2, 0, -Math.PI / 2],
    [width, 0, -length / 2, 0],
    [width, 0, length / 2, Math.PI],
  ];
  const trim = res.track(new THREE.MeshStandardMaterial({ color: c.trim, roughness: 0.6 }));
  const beamMaterial = res.track(new THREE.MeshStandardMaterial({ color: c.beam, roughness: 0.75 }));
  for (const [span, x, z, rotationY] of walls) {
    const geometry = res.track(new THREE.PlaneGeometry(span, height));
    // The texture repeats along the wall at its true scale.
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, (uv.getX(i) * span) / height);
    const wall = new THREE.Mesh(geometry, wallMaterial);
    wall.position.set(x, height / 2, z);
    wall.rotation.y = rotationY;
    wall.name = 'wall';
    shell.add(wall);

    // Real relief at the joints: skirting, dado rail and cornice.
    const inward = new THREE.Vector3(Math.sin(rotationY), 0, Math.cos(rotationY));
    const moulding = (y: number, h: number, depth: number, material: THREE.Material, name: string) => {
      const part = box(res, span, h, depth, material);
      part.position.set(x + inward.x * (depth / 2), y, z + inward.z * (depth / 2));
      part.rotation.y = rotationY;
      part.name = name;
      shell.add(part);
    };
    moulding(0.1, 0.2, 0.05, trim, 'skirting');
    moulding(0.9, 0.05, 0.04, trim, 'dado-rail');
    moulding(height - 0.45, 0.04, 0.035, trim, 'frieze-rail');
    moulding(height - 0.06, 0.12, 0.09, beamMaterial, 'cornice');
  }

  const floorMap = tiledTexture(res, FLOOR_TILE_PX, (ctx) => paintFloor(ctx, c.floor));
  const floorBump = tiledTexture(res, WALL_BUMP_PX, (ctx) => {
    ctx.save();
    ctx.scale(WALL_BUMP_PX / FLOOR_TILE_PX, WALL_BUMP_PX / FLOOR_TILE_PX);
    paintFloorBump(ctx);
    ctx.restore();
  }, false);
  for (const texture of [floorMap.texture, floorBump.texture]) texture.repeat.set(width / FLOOR_TILE_M, length / FLOOR_TILE_M);
  const floor = new THREE.Mesh(
    res.track(new THREE.PlaneGeometry(width, length)),
    res.track(new THREE.MeshStandardMaterial({ map: floorMap.texture, bumpMap: floorBump.texture, bumpScale: 1, roughness: 0.55 })),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.name = 'floor';
  shell.add(floor);

  // The carpet is painted at its real proportions, so its pattern isn't stretched.
  const carpetLength = Math.max(2, length - 2.6);
  const carpetCanvas = createCanvas(Math.round(CARPET_WIDTH * CARPET_PX_PER_M), Math.min(MAX_CARPET_PX, Math.round(carpetLength * CARPET_PX_PER_M)));
  paintCarpet(context2d(carpetCanvas), carpetCanvas.width, carpetCanvas.height, c.carpet, c.band);
  const carpet = new THREE.Mesh(
    res.track(new THREE.PlaneGeometry(CARPET_WIDTH, carpetLength)),
    res.track(new THREE.MeshStandardMaterial({ map: res.track(canvasTexture(carpetCanvas, 8)), roughness: 1 })),
  );
  carpet.rotation.x = -Math.PI / 2;
  carpet.position.y = 0.012;
  carpet.name = 'carpet';
  shell.add(carpet);

  const ceiling = new THREE.Mesh(res.track(new THREE.PlaneGeometry(width, length)), res.track(new THREE.MeshStandardMaterial({ color: c.ceiling, roughness: 1 })));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = height;
  ceiling.name = 'ceiling';
  shell.add(ceiling);

  const beamCount = Math.floor(length / BEAM_SPACING);
  for (let i = 1; i <= beamCount; i++) {
    const beam = box(res, width, 0.16, 0.2, beamMaterial);
    beam.position.set(0, height - 0.08, -length / 2 + (i * length) / (beamCount + 1));
    beam.name = 'beam';
    shell.add(beam);
  }

  // Even fill keeps the site's colours true; a few real lamps give the surfaces their relief.
  shell.add(new THREE.HemisphereLight(0xffffff, blend(c.floor, '#ffffff', 0.5), 2.1));
  const lampCount = Math.min(MAX_LAMPS, Math.max(1, Math.round(length / 8)));
  const lampMaterial = res.track(new THREE.MeshBasicMaterial({ color: LAMP_COLOR }));
  const lampGeometry = res.track(new THREE.CylinderGeometry(0.28, 0.34, 0.1, 20));
  for (let i = 0; i < lampCount; i++) {
    const z = -length / 2 + ((i + 0.5) * length) / lampCount;
    const lamp = new THREE.Mesh(lampGeometry, lampMaterial);
    lamp.position.set(0, height - 0.22, z);
    lamp.name = 'lamp';
    shell.add(lamp);
    const light = new THREE.PointLight(LAMP_COLOR, 9, 0, 1.5);
    light.position.set(0, height - 0.5, z);
    shell.add(light);
  }
  return shell;
}

interface BuiltPoster {
  draw: () => void;
  group: THREE.Group;
  mesh: THREE.Mesh;
}

/** Paints a poster, repainting as each of its images arrives. */
function buildPoster(page: PosterPage, res: Resources, isLive: () => boolean, frame: THREE.Material, shadow: THREE.Material, withLamp: boolean): BuiltPoster {
  const canvas = createCanvas(page.pxWidth, page.pxHeight);
  const ctx = context2d(canvas);
  const texture = res.track(canvasTexture(canvas));
  const loaded = new Map<string, HTMLImageElement>();
  const draw = () => {
    paintPoster(ctx, page, (src) => loaded.get(src));
    texture.needsUpdate = true;
  };
  draw();
  for (const src of posterImageSources(page)) {
    loadWhileLive(src, isLive, (image) => {
      loaded.set(src, image);
      draw();
    });
  }

  const group = new THREE.Group();
  const mesh = new THREE.Mesh(res.track(new THREE.PlaneGeometry(page.widthM, page.heightM)), res.track(new THREE.MeshBasicMaterial({ map: texture })));
  mesh.name = 'poster';
  mesh.position.z = POSTER_FACE_Z;
  group.add(mesh);

  const frameMesh = new THREE.Mesh(res.track(new THREE.BoxGeometry(page.widthM + 0.09, page.heightM + 0.09, 0.04)), frame);
  frameMesh.position.z = 0.024;
  frameMesh.name = 'poster-frame';
  group.add(frameMesh);

  const drop = new THREE.Mesh(res.track(new THREE.PlaneGeometry(page.widthM * 1.34 + 0.2, page.heightM * 1.34 + 0.2)), shadow);
  drop.position.set(0, -0.05, 0.004);
  drop.name = 'poster-shadow';
  group.add(drop);

  if (withLamp) {
    const lamp = new THREE.Mesh(res.track(new THREE.CylinderGeometry(0.018, 0.018, Math.min(page.widthM * 0.6, 1.1), 8)), res.track(new THREE.MeshBasicMaterial({ color: LAMP_COLOR })));
    lamp.rotation.z = Math.PI / 2;
    lamp.position.set(0, page.heightM / 2 + 0.11, 0.12);
    lamp.name = 'picture-lamp';
    group.add(lamp);
    const arm = box(res, 0.02, 0.02, 0.11, frame);
    arm.position.set(0, page.heightM / 2 + 0.11, 0.065);
    group.add(arm);
  }
  return { group, mesh, draw };
}

const PODIUM_TILT = -0.75;

/** One point on a poster or form podium: typing keys, a form control, or a link beneath them. */
function posterInteraction(page: PosterPage, uv: THREE.Vector2 | null): { label: string; action: DoorAction } | null {
  const point = uv ? { x: uv.x * page.pxWidth, y: (1 - uv.y) * page.pxHeight } : null;
  const keyboardForm = focusedFormKeyboard(page.forms);
  if (keyboardForm) {
    const controlId = keyboardForm.runtime?.focus as string;
    const control = keyboardForm.controls.find((c) => c.id === controlId);
    const hit = point && control ? hitTestFormKeyboard(page, point.x, point.y, keyboardForm.runtime?.keyboardLayer ?? 'letters', control.tag === 'textarea') : null;
    return hit ? { label: hit.label === 'Space' ? 'Space' : `Key ${hit.label}`, action: { type: 'formControl', formId: keyboardForm.id, controlId, kind: 'key', key: hit.key } } : null;
  }
  const formHit = point && hitTestFormPage(page, point.x, point.y);
  if (formHit) {
    return { label: formHit.label, action: { type: 'formControl', formId: formHit.formId, controlId: formHit.controlId, kind: formHit.kind, ...(formHit.optionIndex === undefined ? {} : { optionIndex: formHit.optionIndex }) } };
  }
  const hit = point && hitTestPage(page, point.x, point.y);
  return hit ? { label: hit.label, action: { type: 'open', url: hit.href as string } } : null;
}

/** A lectern in the middle of the room, bearing the site's logo and title. */
function buildRoomPodium(sign: RoomPlan['sign'], res: Resources, isLive: () => boolean, trim: THREE.Material): { group: THREE.Group; solid: THREE.Object3D[]; face: THREE.Mesh; draw: () => void } {
  const { page } = sign;
  const group = new THREE.Group();
  group.name = 'room-podium';
  group.position.set(sign.x, 0, sign.z);
  group.rotation.y = sign.rotationY;

  const base = new THREE.Mesh(res.track(new THREE.CylinderGeometry(0.5, 0.58, 0.12, 24)), trim);
  base.position.y = 0.06;
  const column = new THREE.Mesh(res.track(new THREE.CylinderGeometry(0.2, 0.3, 0.8, 18)), trim);
  column.position.y = 0.5;
  const lectern = new THREE.Group();
  lectern.position.set(0, sign.y, 0.04);
  lectern.rotation.x = PODIUM_TILT;
  const slab = new THREE.Mesh(res.track(new THREE.BoxGeometry(page.widthM + 0.08, page.heightM + 0.08, 0.06)), trim);
  slab.position.z = -0.035;

  const canvas = createCanvas(page.pxWidth, page.pxHeight);
  const ctx = context2d(canvas);
  const texture = res.track(canvasTexture(canvas));
  const loaded = new Map<string, HTMLImageElement>();
  const draw = () => {
    paintPoster(ctx, page, (src) => loaded.get(src));
    texture.needsUpdate = true;
  };
  draw();
  for (const src of posterImageSources(page)) {
    loadWhileLive(src, isLive, (image) => {
      loaded.set(src, image);
      draw();
    });
  }
  const face = new THREE.Mesh(res.track(new THREE.PlaneGeometry(page.widthM, page.heightM)), res.track(new THREE.MeshBasicMaterial({ map: texture })));
  face.name = 'room-podium-face';
  lectern.add(slab, face);
  group.add(base, column, lectern);
  // A form podium is for use, not just reading. Keep its face a ray target and let the slab behind it
  // stop the ray instead, so touching empty podium can't open a poster or door through it.
  const solid = page.forms?.length ? [column, slab] : [column, slab, face];
  return { group, solid, face, draw };
}

export function doorActionFor(door: PlacedDoor, plan: RoomPlan): DoorAction {
  switch (door.kind) {
    case 'link':
      return { type: 'open', url: door.href as string };
    case 'exit':
      return { type: 'back' };
    case 'home':
      return { type: 'home' };
    case 'next':
    case 'prev':
      return { type: 'room', index: door.targetRoom ?? plan.index, arrive: door.kind === 'next' ? 'entry' : 'far' };
  }
}

export function posterHit(page: PosterPage, uv: { x: number; y: number }) {
  return hitTestPage(page, uv.x * page.pxWidth, (1 - uv.y) * page.pxHeight);
}

function doorStyleFor(kind: PlacedDoor['kind'], nav: NavStyle, palette: Palette) {
  // Room-to-room doors are quieter than doors that lead to other pages.
  const quiet = kind !== 'link';
  const background = quiet ? blend(nav.background, palette.background, 0.3) : nav.background;
  return { background, ...(quiet ? {} : { color: nav.color }), font: nav.fontFamily, fontWeight: nav.fontWeight };
}

const HOME_LABEL = 'Back to the valley';
const DOOR_DETAIL_MAX = 160;

/**
 * Whether a page's title is about what a link to it said: every word of the link that says much
 * is in the title. A link of no real words, such as an arrow, leaves it to the title.
 */
export function titleMatches(pageTitle: string, linkLabel: string): boolean {
  const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [];
  const said = words(linkLabel);
  if (!said.length) return true;
  const titled = new Set(words(pageTitle));
  return said.every((word) => titled.has(word));
}

/** Trims a door's fine print to a size that suits a door. */
export function clampDetail(detail: string | undefined, max = DOOR_DETAIL_MAX): string | undefined {
  if (!detail) return undefined;
  const text = detail.replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text || undefined;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function buildRoom(plan: RoomPlan, context: RoomContext): BuiltRoom {
  const group = new THREE.Group();
  group.name = `room-${plan.index}`;
  const res = new Resources();
  let live = true;
  const isLive = () => live;
  const { palette, style } = context;
  const colors = roomColors(palette, style);
  group.add(buildShell(plan, context, res, isLive));
  const furnishings = furnish(plan, context, res);
  group.add(furnishings.group);

  const interactables: Interactable[] = [];
  const linkDoors: LinkDoor[] = [];
  const doorDisposers: (() => void)[] = [];
  const frame = res.track(new THREE.MeshStandardMaterial({ color: colors.trim, roughness: 0.55 }));
  const shadowCanvas = createCanvas(SHADOW_PX, SHADOW_PX);
  paintSoftShadow(context2d(shadowCanvas), SHADOW_PX);
  const shadow = res.track(new THREE.MeshBasicMaterial({ map: res.track(canvasTexture(shadowCanvas, 1)), transparent: true, depthWrite: false, opacity: 0.55 }));

  const formPosters: { page: PosterPage; draw: () => void }[] = [];
  const addPoster = (poster: RoomPlan['posters'][number], interactive: boolean) => {
    const built = buildPoster(poster.page, res, isLive, frame, shadow, interactive);
    if (poster.page.forms?.length) formPosters.push({ page: poster.page, draw: built.draw });
    built.group.position.set(poster.x, poster.y, poster.z);
    built.group.rotation.y = poster.rotationY;
    group.add(built.group);
    if (interactive && (poster.page.hotspots.length || poster.page.formHotspots?.length)) {
      interactables.push({ mesh: built.mesh, resolve: (uv) => posterInteraction(poster.page, uv) });
    }
  };
  plan.posters.forEach((poster) => addPoster(poster, true));

  // Hatches on boards: little doors over the board's painted openings, opening on the same way on.
  const hatches: BuiltRoom['hatches'] = [];
  const hatchLook = doorStyleFor('link', style.nav, palette);
  for (const poster of plan.posters) {
    // The board's own scale, which is larger than painted when it's been enlarged to suit the room.
    const pxPerM = poster.page.pxWidth / poster.page.widthM || PX_PER_M;
    for (const placed of poster.page.hatches ?? []) {
      const [width, height] = [placed.width / pxPerM, placed.height / pxPerM];
      const handle = createHatch(placed, hatchLook, width, height);
      // From the board's canvas, top left, to its middle, in metres; the hatch's origin is its bottom middle.
      const local = new THREE.Vector3((placed.x + placed.width / 2) / pxPerM - poster.page.widthM / 2, poster.page.heightM / 2 - (placed.y + placed.height) / pxPerM, POSTER_FACE_Z + 0.004);
      local.applyAxisAngle(new THREE.Vector3(0, 1, 0), poster.rotationY);
      handle.group.position.set(poster.x + local.x, poster.y + local.y, poster.z + local.z);
      handle.group.rotation.y = poster.rotationY;
      group.add(handle.group);
      doorDisposers.push(() => handle.dispose());
      const label = placed.detail ? `${placed.label}: ${placed.detail}` : placed.label;
      interactables.push({ mesh: handle.hitTarget, door: handle, resolve: () => ({ label: `${label} — ${placed.href}`, action: { type: 'open', url: placed.href } }) });
      hatches.push({ label: placed.label, href: placed.href, x: handle.group.position.x, y: handle.group.position.y + height / 2, z: handle.group.position.z, rotationY: poster.rotationY });
    }
  }
  const podium = buildRoomPodium(plan.sign, res, isLive, frame);
  group.add(podium.group);
  const podiumPage = plan.sign.page;
  if (podiumPage.forms?.length) {
    formPosters.push({ page: podiumPage, draw: podium.draw });
    if (podiumPage.formHotspots?.length || podiumPage.hotspots.length || podiumPage.forms.some((f) => f.runtime?.keyboard)) {
      interactables.push({ mesh: podium.face, resolve: (uv) => posterInteraction(podiumPage, uv) });
    }
  }

  for (const door of plan.doors) {
    const title = door.kind === 'exit' ? context.exitLabel : door.label;
    const siteLogo = context.logo ? { fallbackLogoSrc: context.logo.src, fallbackLogoBackground: context.logo.background ?? palette.background } : {};
    const baseStyle = {
      title,
      detail: clampDetail(door.detail),
      ...doorStyleFor(door.kind, style.nav, palette),
      logoSrc: door.imageSrc,
      logoBackground: palette.background,
      ...siteLogo,
    };
    const handle =
      door.kind === 'home'
        ? createDoor({ title: HOME_LABEL, ...doorStyleFor(door.kind, style.nav, palette), logoSrc: appLogo() })
        : createDoor(baseStyle);
    handle.group.position.set(door.x, 0, door.z);
    handle.group.rotation.y = door.rotationY;
    group.add(handle.group);
    doorDisposers.push(handle.dispose);
    const action = doorActionFor(door, plan);
    const describe = (name: string, detail: string | undefined) => (door.kind === 'home' ? HOME_LABEL : door.href ? `${name}${detail ? `: ${detail}` : ''} — ${door.href}` : name);
    let label = describe(title, door.detail);
    interactables.push({ mesh: handle.hitTarget, door: handle, resolve: () => ({ label, action }) });
    if (door.kind === 'link' && door.href) {
      const linkDoor: LinkDoor = {
        href: door.href,
        title,
        dress: (info) => {
          if (!live) return;
          // A paging door keeps its name, and the page it steps to is its detail: "Previous", and
          // the comic before. Random's page is different each time, so it says nothing of it.
          // Another door takes its page's title only if that's evidently about what the link said:
          // "Gear" becomes "Gear - Alpha", but "Archive" isn't renamed after the site's slogan.
          const takesTitle = !door.pager && !!info.title && titleMatches(info.title, title);
          const name = takesTitle ? (info.title as string) : title;
          // The link's own words win over the page's general summary.
          const detail = door.pager
            ? door.pager === 'random' ? undefined : info.title
            : door.detail ?? (takesTitle ? info.detail : info.title && info.title !== title ? info.title : info.detail);
          linkDoor.title = name;
          label = describe(name, detail);
          handle.paint({
            ...baseStyle,
            title: name,
            detail: clampDetail(detail),
            // A picture the link itself has says more about it than the target's logo.
            logoSrc: door.imageSrc ?? info.logoSrc,
            logoBackground: door.imageSrc ? palette.background : (info.logoBackground ?? palette.background),
          });
        },
      };
      linkDoors.push(linkDoor);
    }
  }

  return {
    group,
    interactables,
    linkDoors,
    occluders: podium.solid,
    decor: furnishings.spots,
    hatches,
    colliders: furnishings.colliders,
    repaintForms: () => {
      if (!live) return;
      formPosters.forEach((poster) => poster.draw());
    },
    dispose: () => {
      live = false;
      doorDisposers.forEach((dispose) => dispose());
      res.disposeAll();
    },
  };
}
