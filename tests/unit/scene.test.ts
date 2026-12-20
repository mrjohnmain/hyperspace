/**
 * Scene builders, against a stand-in canvas: three.js builds meshes happily without WebGL,
 * so structure and behaviour can be checked here. Pixels are covered by the e2e suite.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordingContext, model, measure, palette, run, siteStyle } from './helpers';

const contexts: ReturnType<typeof recordingContext>[] = [];
const images = new Map<string, Promise<unknown>>();
/** Every texture painted from a canvas, so that tests can check they're all freed. */
const textures: unknown[] = [];

vi.mock('../../src/scene/canvas', () => {
  return {
    createCanvas: (width: number, height: number) => ({ width, height }),
    context2d: () => {
      const ctx = recordingContext();
      contexts.push(ctx);
      return ctx;
    },
    canvasTexture: () => {
      const texture = new (THREE as typeof import('three')).Texture();
      textures.push(texture);
      return texture;
    },
    loadImage: (src: string) => images.get(src) ?? Promise.reject(new Error('no image')),
  };
});

const { buildRoom, clampDetail, doorActionFor, posterHit, roomColors } = await import('../../src/scene/interior');
const { createDoor } = await import('../../src/scene/door');
const { buildWorld, disposeWorld, hutCollider } = await import('../../src/scene/world');
const { buildRoofGeometry } = await import('../../src/scene/cabins/parts');
const { CABIN_ADAPTERS, createCabinRegistry, defaultCabinRegistry } = await import('../../src/scene/cabins/registry');
const { chooseLook } = await import('../../src/scene/cabins/finishes');
const { createCabinParts } = await import('../../src/scene/cabins/parts');
const CABIN_STYLES = defaultCabinRegistry.styles.map((cabin) => cabin.style);
const { createTreeRegistry, TREE_ADAPTERS } = await import('../../src/scene/trees/registry');
const { createDecorRegistry, DECOR_ADAPTERS } = await import('../../src/scene/decor/registry');
const { wrapLines } = await import('../../src/scene/hatch');
const { DEFAULT_CONFIG, parseConfig, setConfig } = await import('../../src/config');
const withSettings = (settings: unknown) => setConfig(parseConfig(settings).config);
const { detailLayout, doorTextBox, paintDoor, paintPoster, measureWith, posterImageSources } = await import('../../src/scene/painter');
const { planBuilding } = await import('../../src/layout/rooms');
const { collideAll, pushOutOfBox } = await import('../../src/app/collision');
const { terrainHeight } = await import('../../src/layout/village');
const { Hud, HUD_BUTTONS } = await import('../../src/app/hud');
const { paintWall, paintWallBump, paintFloor, paintFloorBump, paintCarpet, paintSoftShadow, paintTiledSurface, floorPlanks, wallPatternFor, WALL_TILE_PX, FLOOR_TILE_PX } = await import('../../src/scene/roomTextures');
const { coverFit, canvasGradient, paintSurface } = await import('../../src/scene/painter');

const flush = () => new Promise((resolve) => setTimeout(resolve));
const style = { title: 'Door', background: '#112233', font: 'serif' };

afterEach(() => setConfig(DEFAULT_CONFIG));

beforeEach(() => {
  contexts.length = 0;
  images.clear();
});

describe('paintPoster', () => {
  const page = {
    widthM: 1,
    heightM: 1,
    pxWidth: 100,
    pxHeight: 100,
    background: '#102030',
    hotspots: [],
    items: [
      { type: 'rect', x: 1, y: 2, width: 3, height: 4, color: '#ff0000' },
      { type: 'text', text: 'hello', x: 5, y: 6, font: '20px serif', color: '#00ff00', width: 50, underline: false },
      { type: 'text', text: 'link', x: 5, y: 30, font: '20px serif', color: '#0000ff', width: 40, underline: true },
      { type: 'image', src: '/i.png', alt: 'Alt words', x: 0, y: 40, width: 100, height: 50 },
    ],
  } as never;

  it('fills the background first', () => {
    const ctx = recordingContext();
    paintPoster(ctx, page, () => null);
    expect(ctx.calls[0]).toMatchObject({ op: 'fillRect', args: [0, 0, 100, 100], fillStyle: '#102030' });
  });

  it('draws text with its own font and colour', () => {
    const ctx = recordingContext();
    paintPoster(ctx, page, () => null);
    expect(ctx.calls.find((c) => c.op === 'fillText' && c.args[0] === 'hello')).toMatchObject({ args: ['hello', 5, 6], font: '20px serif', fillStyle: '#00ff00' });
  });

  it('underlines links', () => {
    const ctx = recordingContext();
    paintPoster(ctx, page, () => null);
    expect(ctx.calls.find((c) => c.op === 'fillRect' && c.args[1] === 34)).toMatchObject({ args: [5, 34, 40, 2], fillStyle: '#0000ff' });
  });

  it('draws loaded images fitted to their box, without distortion', () => {
    const ctx = recordingContext();
    const image = { naturalWidth: 200, naturalHeight: 200, width: 200, height: 200 };
    paintPoster(ctx, page, () => image);
    expect(ctx.calls.find((c) => c.op === 'drawImage')?.args).toEqual([image, 25, 40, 50, 50]);
  });

  it('shows the alt text until an image has loaded', () => {
    const ctx = recordingContext();
    paintPoster(ctx, page, () => null);
    expect(ctx.calls.some((c) => c.op === 'drawImage')).toBe(false);
    expect(ctx.calls.some((c) => c.op === 'fillText' && c.args[0] === 'Alt words')).toBe(true);
  });
});

describe('paintPoster image options', () => {
  const page = (extra: object) =>
    ({ widthM: 1, heightM: 1, pxWidth: 100, pxHeight: 100, background: '#000000', hotspots: [], items: [{ type: 'image', src: '/i.png', alt: '', x: 0, y: 0, width: 50, height: 50, ...extra }] }) as never;

  it('paints a backdrop beneath a loaded image', () => {
    const ctx = recordingContext();
    paintPoster(ctx, page({ backdrop: '#123456' }), () => ({ width: 10, height: 10 }));
    const draw = ctx.calls.findIndex((c) => c.op === 'drawImage');
    expect(ctx.calls[draw - 1]).toMatchObject({ op: 'fillRect', fillStyle: '#123456', args: [0, 0, 50, 50] });
  });

  it('leaves no trace of a missing optional image', () => {
    const ctx = recordingContext();
    paintPoster(ctx, page({ backdrop: '#123456', optional: true }), () => null);
    expect(ctx.calls).toHaveLength(1); // Only the poster background.
  });
});

describe('paintDoor', () => {
  const texts = (ctx: ReturnType<typeof recordingContext>) => ctx.calls.filter((c) => c.op === 'fillText');

  it('paints the colour, title and logo', () => {
    const ctx = recordingContext();
    const logo = { width: 200, height: 100 };
    paintDoor(ctx, { title: 'My Site', background: '#334455', color: '#ffffff', font: 'serif', logo });
    expect(ctx.calls[0]).toMatchObject({ op: 'fillRect', fillStyle: '#334455' });
    expect(ctx.calls.find((c) => c.op === 'drawImage')?.args[0]).toBe(logo);
    expect(texts(ctx).map((c) => c.args[0]).join(' ')).toBe('My Site');
    expect(texts(ctx)[0].fillStyle).toBe('#ffffff');
  });

  it('sets the logo on its backdrop, so that it reads on any door', () => {
    const ctx = recordingContext();
    paintDoor(ctx, { title: 'S', background: '#000000', color: '#ffffff', font: 'serif', logo: { width: 10, height: 10 }, logoBackground: '#f8f9fa' });
    const draw = ctx.calls.findIndex((c) => c.op === 'drawImage');
    expect(ctx.calls[draw - 1]).toMatchObject({ op: 'fillRect', fillStyle: '#f8f9fa' });
  });

  it('never splits a word just because it is long', () => {
    const ctx = recordingContext();
    paintDoor(ctx, { title: 'Outfitters Extraordinaire', background: '#000000', color: '#ffffff', font: 'serif' });
    expect(texts(ctx).map((c) => c.args[0])).toEqual(['Outfitters', 'Extraordinaire']);
  });

  it('keeps a long title on the door', () => {
    const ctx = recordingContext();
    paintDoor(ctx, { title: 'word '.repeat(60).trim(), background: '#000000', color: '#ffffff', font: 'serif' });
    for (const call of texts(ctx)) {
      expect(call.args[1] as number).toBeGreaterThanOrEqual(0);
      expect(call.args[1] as number).toBeLessThan(512);
    }
    expect(texts(ctx).length).toBeGreaterThan(0);
  });

  describe('keeps its words in the lower panel, clear of the middle rail', () => {
    const logo = { width: 10, height: 10 };
    const cases: [string, Record<string, unknown>][] = [
      ['a short title', { title: 'Site' }],
      ['a short title, before its logo arrives', { title: 'Site', logo: undefined }],
      ['a long title', { title: 'word '.repeat(60).trim() }],
      ['a very long word', { title: 'x'.repeat(200) }],
      ['a long title and long detail', { title: 'A rather long title for a door, going on a bit', detail: 'word '.repeat(80) }],
      ['long words in the detail', { title: 'T', detail: `${'y'.repeat(300)} ${'z'.repeat(300)}` }],
    ];
    it.each(cases)('with %s', (_name, over) => {
      const ctx = recordingContext();
      paintDoor(ctx, { title: 'S', background: '#000000', color: '#ffffff', font: 'serif', logo, ...over } as never);
      const box = doorTextBox();
      expect(box.y).toBeGreaterThan(980 / 2 + 16);
      // Whatever is written is clipped to the box, so that it can't reach the rail.
      expect(ctx.calls.find((c) => c.op === 'rect')?.args).toEqual([box.x, box.y, box.width, box.height]);
      expect(ctx.calls.findIndex((c) => c.op === 'clip')).toBeLessThan(ctx.calls.findIndex((c) => c.op === 'fillText'));
      for (const call of texts(ctx)) {
        const baseline = call.args[2] as number;
        const size = parseFloat(/(\d+)px/.exec(call.font as string)![1]);
        expect(baseline - size * 0.8).toBeGreaterThanOrEqual(box.y - 1);
        expect(baseline).toBeLessThanOrEqual(box.y + box.height);
      }
    });
    it('puts the words in the same place with a logo or without', () => {
      const withLogo = recordingContext();
      const without = recordingContext();
      paintDoor(withLogo, { title: 'Site', background: '#000000', color: '#ffffff', font: 'serif', logo });
      paintDoor(without, { title: 'Site', background: '#000000', color: '#ffffff', font: 'serif' });
      expect(texts(without)[0].args).toEqual(texts(withLogo)[0].args);
    });
    it('leaves the logo clear of the rail too', () => {
      const ctx = recordingContext();
      paintDoor(ctx, { title: 'S', background: '#000000', color: '#ffffff', font: 'serif', logo: { width: 10, height: 1000 } });
      const draw = ctx.calls.find((c) => c.op === 'drawImage')!;
      expect((draw.args[2] as number) + (draw.args[4] as number)).toBeLessThan(980 / 2 - 16);
    });
  });

  it('measures with the font passed', () => {
    const ctx = recordingContext();
    expect(measureWith(ctx)('abcd', '20px serif')).toBe(measure('abcd', '20px serif'));
  });
});

describe('createDoor', () => {
  it('stands on the ground, with a hit target at door height', () => {
    const door = createDoor(style);
    door.group.updateMatrixWorld(true);
    const position = door.hitTarget.getWorldPosition(new THREE.Vector3());
    expect(position.y).toBeCloseTo(1.15);
    expect(position.x).toBeCloseTo(0);
  });

  it('swings on a hinge at its edge, keeping that edge in place', () => {
    const door = createDoor(style);
    const closed = door.hitTarget.getWorldPosition(new THREE.Vector3()).clone();
    door.setOpen(1);
    door.group.updateMatrixWorld(true);
    const open = door.hitTarget.getWorldPosition(new THREE.Vector3());
    expect(open.distanceTo(closed)).toBeGreaterThan(0.5);
    const hinge = door.hitTarget.parent!.getWorldPosition(new THREE.Vector3());
    expect(hinge.x).toBeCloseTo(-0.6);
    door.setOpen(0);
    door.group.updateMatrixWorld(true);
    expect(door.hitTarget.getWorldPosition(new THREE.Vector3()).distanceTo(closed)).toBeCloseTo(0);
  });

  it('highlights', () => {
    const door = createDoor(style);
    const material = door.hitTarget.material as THREE.MeshStandardMaterial;
    const resting = material.emissiveIntensity;
    door.setHighlight(true);
    expect(material.emissiveIntensity).toBeGreaterThan(resting);
    door.setHighlight(false);
    expect(material.emissiveIntensity).toBe(resting);
  });

  it('repaints with the logo when it arrives', async () => {
    images.set('/logo.png', Promise.resolve({ width: 10, height: 10 }));
    const door = createDoor({ ...style, logoSrc: '/logo.png' });
    const ctx = contexts[contexts.length - 1];
    expect(ctx.calls.some((c) => c.op === 'drawImage')).toBe(false);
    await flush();
    expect(ctx.calls.some((c) => c.op === 'drawImage')).toBe(true);
    door.dispose();
  });

  it('ignores a logo that arrives after a repaint', async () => {
    let release: (value: unknown) => void = () => undefined;
    images.set('/slow.png', new Promise((resolve) => (release = resolve)));
    const door = createDoor({ ...style, logoSrc: '/slow.png' });
    const ctx = contexts[contexts.length - 1];
    door.paint({ ...style, title: 'Newer' });
    release({ width: 10, height: 10 });
    await flush();
    expect(ctx.calls.some((c) => c.op === 'drawImage')).toBe(false);
  });

  it('survives a logo failing to load', async () => {
    const door = createDoor({ ...style, logoSrc: '/gone.png' });
    await flush();
    expect(contexts[contexts.length - 1].calls.some((c) => c.op === 'fillText')).toBe(true);
    door.dispose();
  });

  describe('always has a picture', () => {
    const drawnWith = async (over: object) => {
      const door = createDoor({ ...style, ...over });
      await flush();
      await flush();
      const picture = contexts[contexts.length - 1].calls.filter((c) => c.op === 'drawImage').at(-1)?.args[0];
      door.dispose();
      return picture;
    };
    const site = { width: 1, height: 1 };
    const app = { width: 2, height: 2 };
    const own = { width: 3, height: 3 };

    it('its own, if it has one', async () => {
      images.set('/own.png', Promise.resolve(own));
      images.set('/logo.svg', Promise.resolve(app));
      expect(await drawnWith({ logoSrc: '/own.png', fallbackLogoSrc: '/site.png' })).toBe(own);
    });
    it('or the logo of the site it is in', async () => {
      images.set('/site.png', Promise.resolve(site));
      images.set('/logo.svg', Promise.resolve(app));
      expect(await drawnWith({ fallbackLogoSrc: '/site.png' })).toBe(site);
    });
    it('including when its own fails to load', async () => {
      images.set('/site.png', Promise.resolve(site));
      images.set('/logo.svg', Promise.resolve(app));
      expect(await drawnWith({ logoSrc: '/gone.png', fallbackLogoSrc: '/site.png' })).toBe(site);
    });
    it('or at the very least the app\'s', async () => {
      images.set('/logo.svg', Promise.resolve(app));
      expect(await drawnWith({})).toBe(app);
      expect(await drawnWith({ logoSrc: '/gone.png', fallbackLogoSrc: '/gone2.png' })).toBe(app);
    });
    it('sits on the backdrop belonging to whichever is shown', async () => {
      images.set('/site.png', Promise.resolve(site));
      const door = createDoor({ ...style, logoSrc: '/gone.png', logoBackground: '#111111', fallbackLogoSrc: '/site.png', fallbackLogoBackground: '#222222' });
      await flush();
      await flush();
      const calls = contexts[contexts.length - 1].calls;
      const draw = calls.map((c) => c.op).lastIndexOf('drawImage');
      expect(calls[draw - 1]).toMatchObject({ op: 'fillRect', fillStyle: '#222222' });
      door.dispose();
    });
  });

  it('stands proud of the skirting and rails, so that none shows through the doorway', () => {
    const door = createDoor(style);
    door.group.updateMatrixWorld(true);
    const SKIRTING_DEPTH = 0.05;
    for (const name of ['door-opening', 'door-leaf-back', 'door-leaf']) {
      const part = door.group.getObjectByName(name)!;
      expect(part.getWorldPosition(new THREE.Vector3()).z, name).toBeGreaterThan(SKIRTING_DEPTH);
    }
    door.dispose();
  });

  it('is black inside, seen from either side of the open door', () => {
    const door = createDoor(style);
    const part = (name: string) => {
      let found: THREE.Mesh | undefined;
      door.group.traverse((o) => {
        if (o.name === name) found = o as THREE.Mesh;
      });
      return found?.material as THREE.MeshBasicMaterial;
    };
    for (const name of ['door-opening', 'door-leaf-back']) {
      expect(part(name).color.getHex()).toBe(0x000000);
      expect(part(name).map).toBeNull();
    }
    door.dispose();
  });
});

describe('buildRoom', () => {
  const site = model({
    blocks: [{ kind: 'paragraph', runs: [run('see '), run('this', { href: 'https://x.test/' })], align: 'left' }],
    links: [{ href: 'https://door.test/', label: 'Door', role: 'nav', imageSrc: '/d.png' }],
    logo: { src: '/logo.png', alt: '' },
  });
  const plan = planBuilding(site, measure);
  const context = { palette, style: siteStyle, exitLabel: '←', seed: 'https://site.test' };

  describe('hatches', () => {
    const menu = model({
      blocks: [
        { kind: 'paragraph', runs: [run('Some words to begin with, enough for a poster of their own.')], align: 'left' },
        { kind: 'links', items: Array.from({ length: 6 }, (_, i) => ({ href: `https://h${i}.test/`, label: `Hatch ${i}` })) },
      ],
    });
    const room = () => buildRoom(planBuilding(menu, measure).rooms[0], context);

    it('builds one on its board for every entry, in front of the board, each leading where it says', () => {
      const built = room();
      expect(built.hatches.map((h) => h.href)).toEqual(Array.from({ length: 6 }, (_, i) => `https://h${i}.test/`));
      const doors = built.interactables.filter((i) => built.hatches.some((h) => i.resolve(null)?.label.includes(h.href)));
      expect(doors).toHaveLength(6);
      const action = doors[0].resolve(null)!;
      expect(action.action).toEqual({ type: 'open', url: 'https://h0.test/' });
      expect(action.label).toBe('Hatch 0 — https://h0.test/');
      built.dispose();
    });

    it('opens like a door, swinging on its hinge', () => {
      const built = room();
      const hatch = built.interactables.find((i) => i.resolve(null)?.label.startsWith('Hatch 0'))!;
      expect(hatch.door).toBeDefined();
      const leaf = hatch.door!.hitTarget;
      const shut = leaf.getWorldPosition(new THREE.Vector3());
      hatch.door!.setOpen(1);
      built.group.updateMatrixWorld(true);
      expect(leaf.getWorldPosition(new THREE.Vector3()).distanceTo(shut)).toBeGreaterThan(0.1);
      built.dispose();
    });

    it('stands its hatches on the wall the board hangs on, within the board', () => {
      const built = room();
      const plan = planBuilding(menu, measure).rooms[0];
      const board = plan.posters.find((p) => p.page.hatches)!;
      for (const hatch of built.hatches) {
        const along = Math.abs(Math.sin(board.rotationY)) > 0.5 ? Math.abs(hatch.z - board.z) : Math.abs(hatch.x - board.x);
        expect(along).toBeLessThanOrEqual(board.page.widthM / 2);
        expect(Math.abs(hatch.y - board.y)).toBeLessThanOrEqual(board.page.heightM / 2);
      }
      built.dispose();
    });

    it('grow with an enlarged board, spread across it as they were painted', () => {
      const plan = planBuilding(menu, measure).rooms[0];
      const board = plan.posters.find((p) => p.page.hatches)!;
      // Hung larger than painted.
      expect(board.page.widthM).toBeGreaterThan(board.page.pxWidth / 600);
      const built = buildRoom(plan, context);
      const along = built.hatches.map((hatch) => (Math.abs(Math.sin(board.rotationY)) > 0.5 ? hatch.z - board.z : hatch.x - board.x) * (Math.abs(Math.sin(board.rotationY)) > 0.5 ? -Math.sign(board.rotationY) : 1));
      const painted = board.page.hatches!.map((h) => ((h.x + h.width / 2) / board.page.pxWidth - 0.5) * board.page.widthM);
      along.forEach((at, i) => expect(Math.abs(at)).toBeCloseTo(Math.abs(painted[i]), 5));
      built.dispose();
    });
  });

  describe('hatch labels', () => {
    const ctx = { measureText: (text: string) => ({ width: text.length * 10 }) as TextMetrics };
    it('wrap to the lines they\'re allowed, and say when there was more', () => {
      expect(wrapLines(ctx, 'Short', 100, 2)).toEqual(['Short']);
      expect(wrapLines(ctx, 'one two three four', 90, 3)).toEqual(['one two', 'three', 'four']);
      const cut = wrapLines(ctx, 'one two three four five six', 90, 2);
      expect(cut).toHaveLength(2);
      expect(cut[1].endsWith('…')).toBe(true);
    });

    it('cut short a word too long for any line, wherever it comes, rather than run off the hatch', () => {
      const lines = wrapLines(ctx, 'Supercalifragilisticexpialidocious and more', 90, 3);
      expect(lines[0].endsWith('…')).toBe(true);
      for (const line of lines) expect(ctx.measureText(line).width).toBeLessThanOrEqual(90);
      expect(lines.slice(1)).toEqual(['and more']);
    });
  });

  describe('decorations', () => {
    const decorOf = (room: ReturnType<typeof buildRoom>) => (room.group.getObjectByName('decor') as THREE.Group).children;

    it('stands some round the edges, each a few merged meshes, solid to walk into', () => {
      const room = buildRoom(plan.rooms[0], context);
      const models = decorOf(room);
      expect(models.length).toBeGreaterThan(0);
      expect(models).toHaveLength(room.decor.length);
      expect(room.colliders).toHaveLength(room.decor.length);
      for (const decoration of models) {
        expect(decoration.children.length).toBeGreaterThan(0);
        expect(decoration.children.length).toBeLessThanOrEqual(4);
        expect(decoration.position.y).toBe(0);
      }
      room.dispose();
    });
    it('are the same for a room each time it is built', () => {
      expect(buildRoom(plan.rooms[0], context).decor).toEqual(buildRoom(plan.rooms[0], context).decor);
    });
    it('glaze some ornaments in the site\'s accent colour, and others not', () => {
      const vases = createDecorRegistry(DECOR_ADAPTERS.filter((a) => a.style === 'vase'));
      const accent = new THREE.Color(palette.accent);
      const isAccent = (c: THREE.Color) => Math.abs(c.r - accent.r * 0.85) + Math.abs(c.g - accent.g * 0.85) + Math.abs(c.b - accent.b * 0.85) < 0.1;
      const glazed: THREE.Color[] = [];
      for (let i = 0; i < 8; i++) {
        const room = buildRoom(plan.rooms[0], { ...context, seed: `https://s${i}.test`, decor: vases });
        room.group.traverse((o) => {
          if (o instanceof THREE.Mesh && o.name === 'decor-glaze') glazed.push((o.material as THREE.MeshPhongMaterial).color);
        });
        room.dispose();
      }
      expect(glazed.some(isAccent)).toBe(true);
      expect(glazed.some((c) => !isAccent(c))).toBe(true);
    });
    it('vary in height and colour within a room, sharing materials by colour', () => {
      let tallAndShort = 0;
      let manyColours = 0;
      for (let i = 0; i < 10; i++) {
        const room = buildRoom(plan.rooms[0], { ...context, seed: `https://s${i}.test` });
        const models = decorOf(room);
        room.group.updateMatrixWorld(true);
        const heights = models.map((m) => new THREE.Box3().setFromObject(m).max.y);
        for (const height of heights) expect(height).toBeLessThanOrEqual(2.2 + 1e-6);
        if (Math.max(...heights) / Math.min(...heights) > 1.4) tallAndShort++;
        // Upright only: the floor it takes is as placed.
        models.forEach((m, j) => {
          expect(m.scale.x).toBeCloseTo(room.decor[j].scale, 9);
          expect(m.scale.y).toBeCloseTo(room.decor[j].scale * room.decor[j].stretch, 9);
        });
        const colours = new Set<number>();
        const materials = new Set<THREE.Material>();
        let meshes = 0;
        for (const m of models) {
          m.traverse((o) => {
            if (!(o instanceof THREE.Mesh)) return;
            meshes++;
            materials.add(o.material as THREE.Material);
            if (/decor-(pot|leaves|darkLeaves|cactus|stone|glaze)$/.test(o.name)) colours.add((o.material as THREE.MeshLambertMaterial).color.getHex());
          });
        }
        if (colours.size >= Math.min(4, models.length + 1)) manyColours++;
        if (models.length > 2) expect(materials.size).toBeLessThan(meshes);
        room.dispose();
      }
      expect(tallAndShort).toBeGreaterThanOrEqual(6);
      expect(manyColours).toBeGreaterThanOrEqual(8);
    });
    it('go when the settings ask for none, and leave out an inhibited style', () => {
      withSettings({ rooms: { decorations: 0 } });
      expect(buildRoom(plan.rooms[0], context).decor).toEqual([]);
      setConfig(DEFAULT_CONFIG);
      const noPlants = createDecorRegistry(DECOR_ADAPTERS.map((a) => (a.style === 'pottedPlant' ? { ...a, display: false } : a)));
      for (let i = 0; i < 10; i++) {
        const room = buildRoom(plan.rooms[0], { ...context, seed: `https://s${i}.test`, decor: noPlants });
        expect(room.decor.some((d) => d.style === 'pottedPlant')).toBe(false);
      }
    });
    it('come in every style, across rooms', () => {
      const seen = new Set<string>();
      for (let i = 0; i < 40; i++) buildRoom(plan.rooms[0], { ...context, seed: `https://s${i}.test` }).decor.forEach((d) => seen.add(d.style));
      expect(seen).toEqual(new Set(DECOR_ADAPTERS.map((a) => a.style)));
    });
    it('are held to the contract', () => {
      expect(() => createDecorRegistry([{ style: 'rug', display: true, weight: 1, radius: 1, sizes: [1, 1], places: ['floor'] } as never])).toThrow(/places: 'corner' and\/or 'wall', a build function/);
      expect(() => createDecorRegistry([...DECOR_ADAPTERS, DECOR_ADAPTERS[0]])).toThrow(/Two decoration styles/);
    });
  });

  it('encloses the room, in the site\'s colours', () => {
    const { group } = buildRoom(plan.rooms[0], context);
    const named = (name: string) => {
      const found: THREE.Mesh[] = [];
      group.traverse((o) => {
        if (o.name === name) found.push(o as THREE.Mesh);
      });
      return found;
    };
    expect(named('wall')).toHaveLength(4);
    expect(named('floor')).toHaveLength(1);
    expect(named('ceiling')).toHaveLength(1);
    expect(named('carpet')).toHaveLength(1);
    expect(named('lamp').length).toBeGreaterThanOrEqual(1);
    expect(named('beam').length).toBeGreaterThan(1);
    for (const wall of named('wall')) {
      const material = wall.material as THREE.MeshStandardMaterial;
      expect(material.map).toBeTruthy();
      expect(material.bumpMap).toBeTruthy();
    }
  });

  it('repeats wall texture at its true scale, whatever the wall length', () => {
    const { group } = buildRoom(plan.rooms[0], context);
    const walls: THREE.Mesh[] = [];
    group.traverse((o) => {
      if (o.name === 'wall') walls.push(o as THREE.Mesh);
    });
    for (const wall of walls) {
      const { width, height } = (wall.geometry as THREE.PlaneGeometry).parameters;
      const uv = wall.geometry.attributes.uv;
      expect(uv.getX(1)).toBeCloseTo(width / height);
    }
  });

  it('uses the site\'s background image on its walls', async () => {
    let release: (value: unknown) => void = () => undefined;
    const src = '/tile.png';
    images.set(src, new Promise((resolve) => (release = resolve)));
    const room = buildRoom(plan.rooms[0], { ...context, style: { ...siteStyle, wall: { color: '#000000', image: { src, repeat: true, widthPx: 100, heightPx: 100 } } } });
    release({ width: 100, height: 100 });
    await flush();
    expect(contexts[0].calls.filter((c) => c.op === 'drawImage').length).toBeGreaterThan(1);
    room.dispose();
  });

  it('adds relief and lights', () => {
    const { group } = buildRoom(plan.rooms[0], context);
    const names = new Set<string>();
    let pointLights = 0;
    group.traverse((o) => {
      names.add(o.name);
      if (o instanceof THREE.PointLight) pointLights++;
    });
    for (const name of ['skirting', 'dado-rail', 'cornice', 'poster-frame', 'poster-shadow', 'picture-lamp']) expect(names, name).toContain(name);
    expect(pointLights).toBeGreaterThanOrEqual(1);
    expect(pointLights).toBeLessThanOrEqual(3);
  });

  it('faces its walls inward', () => {
    const { group } = buildRoom(plan.rooms[0], context);
    group.updateMatrixWorld(true);
    group.traverse((o) => {
      if (o.name !== 'wall') return;
      const normal = new THREE.Vector3(0, 0, 1).transformDirection(o.matrixWorld);
      const toCentre = o.getWorldPosition(new THREE.Vector3()).setY(0).negate().normalize();
      expect(normal.dot(toCentre)).toBeCloseTo(1);
    });
  });

  it('derives its shell from the site', () => {
    const c = roomColors(palette, { ...siteStyle, header: { color: '#aa0000' }, footer: { color: '#00aa00' }, swatches: ['#aa0000', '#0000aa'] });
    expect(c.wall).toBe(palette.background);
    expect(c.floor).not.toBe(palette.background);
    expect(c.band).toBe('#aa0000');
    expect(c.panel).toBe('#00aa00');
    expect(c.carpet).toBe('#0000aa');
  });

  it('offers doors and linked posters as interactive, and nothing else', () => {
    const room = buildRoom(plan.rooms[0], context);
    expect(room.interactables.filter((i) => i.door)).toHaveLength(3);
    expect(room.interactables.filter((i) => !i.door)).toHaveLength(1);
  });

  it('has a real, labelled door home', () => {
    const room = buildRoom(plan.rooms[0], context);
    const home = room.interactables.find((i) => i.resolve(null)?.action.type === 'home')!;
    expect(home.resolve(null)?.label).toBe('Back to the valley');
    // Regression: this was an empty arch, which looked like a door that was missing.
    expect(home.mesh.name).toBe('door-leaf');
    const label = contexts.find((c) => c.calls.some((call) => call.op === 'fillText' && String(call.args[0]).includes('valley')));
    expect(label).toBeDefined();
  });

  it('stands the site\'s logo and title on a podium in the middle of the room', () => {
    const room = buildRoom(plan.rooms[0], context);
    const podium = room.group.getObjectByName('room-podium')!;
    expect(podium.position.x).toBe(0);
    expect(podium.position.z).toBe(0);
    expect(podium.getObjectByName('room-podium-face')).toBeDefined();
    expect(room.occluders).toContain(podium.getObjectByName('room-podium-face'));
  });

  it('prints a link door\'s detail, and adds it to the hover label', () => {
    const detailed = model({ links: [{ href: 'https://door.test/', label: 'Door', detail: 'Everything about doors', role: 'nav' }] });
    const room = buildRoom(planBuilding(detailed, measure).rooms[0], context);
    const printed = contexts.some((c) => c.calls.some((call) => call.op === 'fillText' && String(call.args[0]).includes('doors')));
    expect(printed).toBe(true);
    const labels = room.interactables.map((i) => i.resolve(null)?.label);
    expect(labels).toContain('Door: Everything about doors — https://door.test/');
  });

  it('dresses link doors like the site\'s navigation', () => {
    buildRoom(plan.rooms[0], context);
    const door = contexts.find((c) => c.calls.some((call) => call.op === 'fillText' && call.args[0] === 'Door'))!;
    expect(door.calls[0].fillStyle).toBe(siteStyle.nav.background);
    expect(door.calls.find((call) => call.args[0] === 'Door')?.fillStyle).toBe(siteStyle.nav.color);
  });

  it('labels doors with their target', () => {
    const room = buildRoom(plan.rooms[0], context);
    const labels = room.interactables.filter((i) => i.door).map((i) => i.resolve(null)?.label);
    expect(labels).toContain('Door — https://door.test/');
    expect(labels).toContain('←');
  });

  it('resolves a point on a poster to its link, and elsewhere to nothing', () => {
    const room = buildRoom(plan.rooms[0], context);
    const poster = room.interactables.find((i) => !i.door)!;
    const page = plan.rooms[0].posters[0].page;
    const spot = page.hotspots[0];
    const on = new THREE.Vector2((spot.x + spot.width / 2) / page.pxWidth, 1 - (spot.y + spot.height / 2) / page.pxHeight);
    expect(poster.resolve(on)).toEqual({ label: 'this', action: { type: 'open', url: 'https://x.test/' } });
    expect(poster.resolve(new THREE.Vector2(0.99, 0.01))).toBeNull();
    expect(poster.resolve(null)).toBeNull();
  });

  it('flips V when mapping to canvas space', () => {
    const page = { pxWidth: 100, pxHeight: 100, hotspots: [{ x: 0, y: 0, width: 10, height: 10, href: 'h', label: 'l' }] } as never;
    expect(posterHit(page, { x: 0.05, y: 0.95 })?.href).toBe('h');
    expect(posterHit(page, { x: 0.05, y: 0.05 })).toBeNull();
  });

  it('repaints a poster as its images load, but not after disposal', async () => {
    images.set('/logo.png', Promise.resolve({ width: 10, height: 10 }));
    const room = buildRoom(plan.rooms[0], context);
    const signCtx = contexts.find((c) => c.calls.some((call) => call.op === 'fillText' && call.args[0] === 'Test Site'))!;
    await flush();
    expect(signCtx.calls.some((c) => c.op === 'drawImage')).toBe(true);

    let release: (value: unknown) => void = () => undefined;
    images.set('/logo.png', new Promise((resolve) => (release = resolve)));
    contexts.length = 0;
    const second = buildRoom(plan.rooms[0], context);
    const secondCtx = contexts.find((c) => c.calls.some((call) => call.op === 'fillText' && call.args[0] === 'Test Site'))!;
    second.dispose();
    release({ width: 10, height: 10 });
    await flush();
    expect(secondCtx.calls.some((c) => c.op === 'drawImage')).toBe(false);
    room.dispose();
  });

  it('frees every texture it painted on disposal, hatches and doors included', () => {
    const menu = model({ blocks: [{ kind: 'links', items: Array.from({ length: 4 }, (_, i) => ({ href: `https://h${i}.test/`, label: `Hatch ${i}` })) }], links: [{ href: 'https://door.test/', label: 'Door', role: 'nav' }] });
    const first = textures.length;
    const room = buildRoom(planBuilding(menu, measure).rooms[0], context);
    expect(room.hatches.length).toBe(4);
    const made = textures.slice(first);
    const freed = new Set<unknown>();
    const spy = vi.spyOn(THREE.Texture.prototype, 'dispose').mockImplementation(function (this: THREE.Texture) {
      freed.add(this);
    });
    room.dispose();
    spy.mockRestore();
    expect(made.filter((texture) => !freed.has(texture))).toEqual([]);
  });

  it('frees GPU resources on disposal', () => {
    const room = buildRoom(plan.rooms[0], context);
    const geometries: THREE.BufferGeometry[] = [];
    room.group.traverse((o) => {
      if (o instanceof THREE.Mesh) geometries.push(o.geometry);
    });
    const spies = geometries.map((g) => vi.spyOn(g, 'dispose'));
    room.dispose();
    expect(spies.every((spy) => spy.mock.calls.length > 0)).toBe(true);
  });

  it('frees every decoration\'s materials on disposal, whatever colours they came in', () => {
    for (let i = 0; i < 4; i++) {
      const room = buildRoom(plan.rooms[0], { ...context, seed: `https://s${i}.test` });
      const materials = new Set<THREE.Material>();
      room.group.getObjectByName('decor')!.traverse((o) => {
        if (o instanceof THREE.Mesh) materials.add(o.material as THREE.Material);
      });
      expect(materials.size).toBeGreaterThan(0);
      const spies = [...materials].map((m) => vi.spyOn(m, 'dispose'));
      room.dispose();
      expect(spies.every((spy) => spy.mock.calls.length > 0)).toBe(true);
    }
  });
});

describe('doorActionFor', () => {
  const room = { index: 2 } as never;
  const door = (over: object) => ({ x: 0, y: 0, z: 0, rotationY: 0, label: '', ...over }) as never;

  it('maps each kind of door to its action', () => {
    expect(doorActionFor(door({ kind: 'link', href: 'https://a.test/' }), room)).toEqual({ type: 'open', url: 'https://a.test/' });
    expect(doorActionFor(door({ kind: 'exit' }), room)).toEqual({ type: 'back' });
    expect(doorActionFor(door({ kind: 'home' }), room)).toEqual({ type: 'home' });
    expect(doorActionFor(door({ kind: 'next', targetRoom: 3 }), room)).toEqual({ type: 'room', index: 3, arrive: 'entry' });
    expect(doorActionFor(door({ kind: 'prev', targetRoom: 1 }), room)).toEqual({ type: 'room', index: 1, arrive: 'far' });
  });
});

describe('buildWorld', () => {
  const styles = [style, { ...style, title: 'Two' }, { ...style, title: 'Three' }];

  it('contains land, mountains, sky, stars, paths and a cabin per bookmark', () => {
    const world = buildWorld(styles);
    for (const name of ['ground', 'mountains', 'sky', 'stars', 'path']) {
      expect(world.group.getObjectByName(name), name).toBeDefined();
    }
    expect(world.huts).toHaveLength(3);
    // A cabin each, a tree each, and the podium.
    expect(world.trees.length).toBeGreaterThan(0);
    expect(world.colliders).toHaveLength(3 + world.trees.length + 1);
  });

  describe('a cabin taken away, for a site that refuses us', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ title: `S${i}`, background: '#334455', font: 'serif' }));

    it('goes from sight, and leaves nothing to bump into, its plot empty', () => {
      const world = buildWorld(many, 1, { trees: createTreeRegistry([]) });
      const hut = world.huts[2];
      const before = world.colliders.length;
      world.hideHut(2);
      expect(hut.group.visible).toBe(false);
      expect(world.hiddenHuts.has(2)).toBe(true);
      expect(world.colliders).toHaveLength(before - 1);
      const pushed = collideAll({ x: hut.placement.x, z: hut.placement.z }, 0.4, world.colliders);
      expect(pushed).toEqual({ x: hut.placement.x, z: hut.placement.z });
      // No other cabin moves.
      expect(world.huts[3].placement).toEqual(buildWorld(many, 1).huts[3].placement);
      world.hideHut(2);
      expect(world.colliders).toHaveLength(before - 1);
    });

    it('takes the path that only led to it, but not one that goes on to other cabins', () => {
      const world = buildWorld(many, 1);
      const paths = world.group.children.filter((c) => c.name === 'path');
      const { paths: edges } = world.village;
      const leaf = world.huts.findIndex((_, i) => !edges.some((e) => e.from === i));
      const branch = world.huts.findIndex((_, i) => edges.some((e) => e.from === i));
      world.hideHut(leaf);
      world.hideHut(branch);
      const pathTo = (i: number) => paths[edges.findIndex((e) => e.to === i)];
      expect(pathTo(leaf).visible).toBe(false);
      expect(pathTo(branch).visible).toBe(true);
    });
  });

  describe('night sky', () => {
    const skyOf = (world: ReturnType<typeof buildWorld>) => ({
      stars: (world.group.getObjectByName('starfield') as THREE.Group).quaternion.clone(),
      moon: (world.group.getObjectByName('moon') as THREE.Mesh).position.clone(),
    });
    /** Runs the frame loop for a while, a tenth of a second a frame. */
    const run = (world: ReturnType<typeof buildWorld>, seconds: number, options?: Parameters<ReturnType<typeof buildWorld>['tick']>[1]) => {
      for (let t = 0; t <= seconds; t += 0.1) world.tick(100 + t, options);
    };

    it('turns slowly, the moon going its own way a little faster', () => {
      const world = buildWorld(styles, 1);
      const before = skyOf(world);
      run(world, 20);
      const after = skyOf(world);
      const starTurn = before.stars.angleTo(after.stars);
      // A turn in 30 minutes: 20 seconds is 4 degrees.
      expect(starTurn).toBeCloseTo((Math.PI * 2 * 20) / (30 * 60), 2);
      expect(before.moon.angleTo(after.moon)).toBeCloseTo(starTurn * 1.25, 2);
      // Still facing the middle, so it isn't seen edge-on.
      const facing = new THREE.Vector3(0, 0, 1).applyQuaternion((world.group.getObjectByName('moon') as THREE.Mesh).quaternion);
      expect(facing.dot(after.moon.clone().normalize())).toBeCloseTo(-1);
    });
    it('holds still when asked, as tests that compare pictures do, or when the settings say', () => {
      const world = buildWorld(styles, 1);
      const before = skyOf(world);
      run(world, 20, { skyTurns: false });
      expect(skyOf(world)).toEqual(before);
      withSettings({ world: { skyTurnMinutes: 0 } });
      const still = buildWorld(styles, 1);
      run(still, 20);
      expect(skyOf(still)).toEqual(before);
    });
    it('doesn\'t leap ahead after a long pause between frames, as when the tab was hidden', () => {
      const world = buildWorld(styles, 1);
      world.tick(100);
      world.tick(700);
      expect(world.skyTime).toBeCloseTo(0.5);
    });
    it('carries on where it was in a rebuilt world', () => {
      const world = buildWorld(styles, 1);
      run(world, 30);
      const rebuilt = buildWorld([...styles, style], 1, { skyTime: world.skyTime });
      expect(skyOf(rebuilt).stars.angleTo(skyOf(world).stars)).toBeCloseTo(0);
      expect(skyOf(rebuilt).moon.distanceTo(skyOf(world).moon) / skyOf(world).moon.length()).toBeLessThan(0.01);
    });
  });

  describe('trees', () => {
    const treesOf = (world: ReturnType<typeof buildWorld>) => (world.group.getObjectByName('trees') as THREE.Group).children;

    it('plants as many as the settings say', () => {
      withSettings({ world: { trees: 12 } });
      expect(treesOf(buildWorld(styles))).toHaveLength(12);
      withSettings({ world: { trees: 0 } });
      expect(treesOf(buildWorld(styles))).toHaveLength(0);
    });
    it('comes in every style, each a few merged meshes rather than many', () => {
      withSettings({ world: { trees: 80 } });
      const trees = treesOf(buildWorld(styles));
      // In the mountains, every style that doesn't belong somewhere else in particular.
      expect(new Set(trees.map((t) => t.userData.treeStyle))).toEqual(new Set(TREE_ADAPTERS.filter((a) => !a.habitats).map((a) => a.style)));
      for (const tree of trees) {
        expect(tree.children.length).toBeGreaterThan(0);
        expect(tree.children.length).toBeLessThanOrEqual(3);
      }
    });
    it('stand on the ground and are in the same places every time', () => {
      const world = buildWorld(styles);
      expect(buildWorld(styles).trees).toEqual(world.trees);
      for (const tree of treesOf(world)) expect(tree.position.y).toBeCloseTo(terrainHeight(tree.position.x, tree.position.z, world.dims));
    });
    it('have trunks you cannot walk through', () => {
      const world = buildWorld(styles);
      const [first] = world.trees;
      const pushed = collideAll({ x: first.x + 0.1, z: first.z }, 0.4, world.colliders);
      expect(Math.hypot(pushed.x - first.x, pushed.z - first.z)).toBeGreaterThan(0.4);
    });
    it('leave out a style whose display is inhibited, and plant a new one as soon as it is added', () => {
      withSettings({ world: { trees: 60 } });
      const noPalms = createTreeRegistry(TREE_ADAPTERS.map((a) => (a.style === 'palm' ? { ...a, display: false } : a)));
      expect(buildWorld(styles, 1, { trees: noPalms }).trees.some((t) => t.style === 'palm')).toBe(false);
      const fir = TREE_ADAPTERS.find((a) => a.style === 'fir')!;
      const willow = { ...fir, style: 'willow', weight: 50 };
      expect(buildWorld(styles, 1, { trees: createTreeRegistry([...TREE_ADAPTERS, willow]) }).trees.some((t) => t.style === 'willow')).toBe(true);
      expect(buildWorld(styles, 1, { trees: createTreeRegistry(TREE_ADAPTERS.map((a) => ({ ...a, display: false }))) }).trees).toEqual([]);
    });
    it('are held to the contract', () => {
      expect(() => createTreeRegistry([{ style: 'shrub', display: true, weight: 0 } as never])).toThrow(/weight above 0, a spread and trunk radius above 0, sizes from smallest to largest, a build function/);
      expect(() => createTreeRegistry([...TREE_ADAPTERS, TREE_ADAPTERS[0]])).toThrow(/Two tree styles/);
    });
  });

  it('lights the scene for night, with something to see by', () => {
    const lights: THREE.Light[] = [];
    buildWorld(styles).group.traverse((o) => {
      if (o instanceof THREE.Light) lights.push(o);
    });
    expect(lights.length).toBeGreaterThan(0);
    expect(lights.reduce((sum, l) => sum + l.intensity, 0)).toBeGreaterThan(1);
  });

  it('works with no bookmarks', () => {
    expect(buildWorld([]).huts).toEqual([]);
  });

  describe('comes in several styles', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ title: `S${i}`, background: '#334455', font: 'serif' }));

    it('all of them are used, with no single one dominating', () => {
      const counts = new Map<string, number>();
      for (const hut of buildWorld(many).huts) counts.set(hut.group.userData.cabinStyle, (counts.get(hut.group.userData.cabinStyle) ?? 0) + 1);
      expect([...counts.keys()].sort()).toEqual([...CABIN_STYLES].sort());
      for (const count of counts.values()) expect(count).toBe(5);
    });
    it('stays the same from one building of the world to the next', () => {
      const styles = () => buildWorld(many).huts.map((hut) => hut.group.userData.cabinStyle);
      expect(styles()).toEqual(styles());
    });
    it('are all the same size, so that they collide alike', () => {
      for (const hut of buildWorld(many).huts) {
        const box = new THREE.Box3().setFromObject(hut.group.children[0]);
        expect(box.max.x - box.min.x).toBeCloseTo(6);
      }
    });
    it('have different roofs', () => {
      const names = new Set(buildWorld(many).huts.map((hut) => hut.group.children.find((child) => child.name.startsWith('roof-'))?.name));
      expect(names.size).toBe(CABIN_STYLES.length);
    });
    it.each([
      ['dormer', 'dormer'],
      ['hipped', 'chimney'],
      ['alpine', 'chimney'],
      ['leanTo', 'stovepipe'],
      ['leanTo', 'awning'],
      ['beach', 'palm-fringe'],
      ['beach', 'palm-tuft'],
      ['beach', 'sand'],
    ])('%s cabins have a %s', (style, part) => {
      const hut = buildWorld(many).huts.find((h) => h.group.userData.cabinStyle === style)!;
      expect(hut.group.getObjectByName(part)).toBeDefined();
    });
    it('every cabin has flaming torches either side of its door, and no lantern above', () => {
      for (const hut of buildWorld(many).huts) {
        const torches = hut.group.children.filter((child) => child.name === 'torch');
        expect(torches.map((t) => Math.sign(t.position.x)).sort()).toEqual([-1, 1]);
        for (const torch of torches) {
          // Beside the door frame, clear of the windows and any awning overhead.
          expect(Math.abs(torch.position.x)).toBeGreaterThan(0.7);
          expect(Math.abs(torch.position.x)).toBeLessThan(1.4);
          expect(torch.position.y + 0.46 + 0.2 * 1.3).toBeLessThan(2.6);
        }
        expect(hut.flames).toHaveLength(2);
      }
    });
    it('flicker with time', () => {
      const world = buildWorld(many);
      world.tick(1);
      const first = world.huts[0].flames[0].scale.y;
      world.tick(1.13);
      expect(world.huts[0].flames[0].scale.y).not.toBe(first);
    });
    it('keep their wall and roof finishes whatever the site\'s colours, which go on their painted accents', () => {
      const world = buildWorld(many);
      for (const hut of world.huts) {
        const body = hut.group.getObjectByName('walls') as THREE.Mesh;
        const roof = hut.group.children.find((c) => c.name.startsWith('roof-')) as THREE.Mesh;
        const wall = body.material as THREE.MeshLambertMaterial;
        const roofs = roof.material as THREE.MeshLambertMaterial[];
        const before = { wall: wall.color.getHex(), wallMap: wall.map, roof: roofs.map((m) => m.color.getHex()), roofMap: roofs[0].map };
        const doorColours = () => {
          const colours: number[] = [];
          hut.door.group.traverse((o) => {
            if (o instanceof THREE.Mesh) colours.push(...([] as THREE.MeshBasicMaterial[]).concat(o.material).map((m) => m.color?.getHex()));
          });
          return colours;
        };
        const door = doorColours();
        const accents = new Set<THREE.MeshLambertMaterial>();
        hut.group.traverse((o) => {
          if (o instanceof THREE.Mesh && ['window-accents', 'awning', 'fascia'].includes(o.name)) accents.add(o.material as THREE.MeshLambertMaterial);
        });
        hut.setPalette('#ff0000', '#ffffff');
        expect(wall.color.getHex()).toBe(before.wall);
        expect(wall.map).toBe(before.wallMap);
        expect(roofs.map((m) => m.color.getHex())).toEqual(before.roof);
        expect(roofs[0].map).toBe(before.roofMap);
        // The door is the site's, painted by itself, and the palette leaves it be.
        expect(doorColours()).toEqual(door);
        for (const accent of accents) expect(accent.color.r).toBeGreaterThan(accent.color.g * 2);
      }
    });
    it('keep their doors in the same place', () => {
      for (const hut of buildWorld(many).huts) expect(hut.door.group.position.z).toBeCloseTo(2.5);
    });
    it('leave out a style whose display is inhibited', () => {
      const cabins = createCabinRegistry(CABIN_ADAPTERS.map((c) => (c.style === 'beach' ? { ...c, display: false } : c)));
      const built = new Set(buildWorld(many, 1, { cabins }).huts.map((hut) => hut.group.userData.cabinStyle));
      expect(built.has('beach')).toBe(false);
      expect(built.size).toBe(CABIN_STYLES.length - 1);
    });
    it('build in a new style as soon as one is added', () => {
      const gable = CABIN_ADAPTERS.find((c) => c.style === 'gable')!;
      const tower = { ...gable, style: 'tower', windows: { width: 0.4, height: 1.6 }, decorate: undefined };
      const huts = buildWorld(many, 1, { cabins: createCabinRegistry([...CABIN_ADAPTERS, tower]) }).huts;
      const built = huts.filter((hut) => hut.group.userData.cabinStyle === 'tower');
      expect(built.length).toBeGreaterThan(0);
      expect(built[0].group.getObjectByName('roof-tower')).toBeDefined();
    });
    it('put the search cabin in another style if its own is inhibited', () => {
      const cabins = createCabinRegistry(CABIN_ADAPTERS.map((c) => (c.style === 'gable' ? { ...c, display: false } : c)));
      expect(cabins.cabinFor(-1).style).not.toBe('gable');
      expect(defaultCabinRegistry.cabinFor(-1).style).toBe('gable');
    });
    it('are held to the contract', () => {
      expect(() => createCabinRegistry([{ style: 'shed', display: true } as never])).toThrow(/walls, a roof, windows/);
      expect(() => createCabinRegistry([...CABIN_ADAPTERS, CABIN_ADAPTERS[0]])).toThrow(/Two cabin styles/);
      expect(() => createCabinRegistry(CABIN_ADAPTERS.map((c) => ({ ...c, display: false })))).toThrow(/Every cabin style is inhibited/);
    });
    it('have roofs closed underneath, so the overhang is solid from below', () => {
      for (const hut of buildWorld(many).huts) {
        const roof = hut.group.children.find((child) => child.name.startsWith('roof-')) as THREE.Mesh;
        const position = roof.geometry.getAttribute('position');
        const index = roof.geometry.getIndex()!;
        let downward = 0;
        const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
        for (let i = 0; i < index.count; i += 3) {
          a.fromBufferAttribute(position, index.getX(i));
          b.fromBufferAttribute(position, index.getX(i + 1));
          c.fromBufferAttribute(position, index.getX(i + 2));
          const normal = new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());
          if (normal.y < -0.99) downward += new THREE.Triangle(a, b, c).getArea();
        }
        // The whole footprint, eaves and all.
        expect(downward).toBeCloseTo((6 + 0.9) * (5 + 0.9));
      }
    });
    it('show the whole of each dormer window above the roof', () => {
      const hut = buildWorld(many).huts.find((h) => h.group.userData.cabinStyle === 'dormer')!;
      const roof = hut.group.children.find((child) => child.name === 'roof-dormer') as THREE.Mesh;
      roof.geometry.computeBoundingBox();
      const [rise, half] = [roof.geometry.boundingBox!.max.y, roof.geometry.boundingBox!.max.z];
      hut.group.updateMatrixWorld(true);
      const toHut = new THREE.Matrix4().copy(hut.group.matrixWorld).invert();
      const windows = hut.group.children.filter((c) => c.name === 'dormer').map((d) => d.getObjectByName('dormer-window') as THREE.Mesh);
      expect(windows).toHaveLength(2);
      for (const glass of windows) {
        glass.geometry.computeBoundingBox();
        const lowest = glass.geometry.boundingBox!.min.clone().applyMatrix4(glass.matrixWorld).applyMatrix4(toHut);
        const roofThere = 3 + rise * (1 - lowest.z / half);
        expect(lowest.y).toBeGreaterThan(roofThere);
        // On the slope, not hanging out past the front wall.
        expect(lowest.z).toBeLessThan(2.5);
      }
    });
    it('have roofs that stay within the same footprint', () => {
      for (const hut of buildWorld(many).huts) {
        const roof = hut.group.children.find((child) => child.name.startsWith('roof-')) as THREE.Mesh;
        roof.geometry.computeBoundingBox();
        expect(roof.geometry.boundingBox!.max.x).toBeLessThanOrEqual(3.5);
        expect(roof.geometry.boundingBox!.max.z).toBeLessThanOrEqual(3);
      }
    });
  });

  it('points each door at its doorstep', () => {
    const world = buildWorld(styles);
    world.group.updateMatrixWorld(true);
    for (const hut of world.huts) {
      const door = hut.door.group.getWorldPosition(new THREE.Vector3());
      const facing = new THREE.Vector3(0, 0, 1).transformDirection(hut.door.group.matrixWorld);
      const toStep = new THREE.Vector3(hut.placement.doorstep.x - door.x, 0, hut.placement.doorstep.z - door.z).normalize();
      expect(facing.dot(toStep)).toBeCloseTo(1);
      expect(door.distanceTo(new THREE.Vector3(hut.placement.doorstep.x, 0, hut.placement.doorstep.z))).toBeLessThan(2);
    }
  });

  it('paints a cabin\'s accents in its site\'s colours', () => {
    const world = buildWorld([style]);
    const [hut] = world.huts;
    const painted: THREE.MeshLambertMaterial[] = [];
    hut.group.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshLambertMaterial && !painted.includes(o.material)) painted.push(o.material);
    });
    const before = painted.map((m) => m.color.getHex());
    hut.setPalette('#ff0000', '#ffffff');
    const changed = painted.filter((m, i) => m.color.getHex() !== before[i]);
    expect(changed).toHaveLength(1);
    expect(changed[0].color.r).toBeGreaterThan(changed[0].color.g * 2);
  });

  it('collides around the cabin, but leaves the doorstep reachable', () => {
    const world = buildWorld(styles);
    for (const hut of world.huts) {
      const box = hutCollider(hut.placement);
      const inside = { x: hut.placement.x, z: hut.placement.z };
      expect(pushOutOfBox(inside, 0.4, box)).not.toEqual(inside);
      expect(pushOutOfBox(hut.placement.doorstep, 0.4, box)).toBe(hut.placement.doorstep);
    }
  });
});

describe('cabin finishes', () => {
  const titles = (count: number) => Array.from({ length: count }, (_, i) => ({ title: `Site ${i}`, background: '#808080', font: 'serif' }));
  const looks = (world: ReturnType<typeof buildWorld>) => world.huts.map((hut) => hut.group.userData.look as { wall: string; roof: string; windows: object });

  it('are the same for the same cabin, every time, wherever it stands', () => {
    expect(looks(buildWorld(titles(12)))).toEqual(looks(buildWorld(titles(12))));
    // The same bookmark keeps its finishes when the cabins before it change, if its style hasn't.
    const before = buildWorld(titles(12)).huts;
    const after = buildWorld([{ ...style, title: 'Someone new' }, ...titles(12)]).huts.slice(1);
    const kept = after.filter((hut, i) => hut.group.userData.cabinStyle === before[i].group.userData.cabinStyle);
    expect(kept.length).toBeGreaterThan(0);
    for (const hut of kept) {
      const was = before[after.indexOf(hut)];
      expect([hut.look.wall.name, hut.look.roof.name, hut.look.wallTint]).toEqual([was.look.wall.name, was.look.roof.name, was.look.wallTint]);
    }
  });

  it('vary across a village: walls, roofs and windows', () => {
    const world = buildWorld(titles(20));
    const all = looks(world);
    expect(new Set(all.map((l) => l.wall)).size).toBeGreaterThanOrEqual(4);
    expect(new Set(all.map((l) => l.roof)).size).toBeGreaterThanOrEqual(4);
    const windows = world.huts.map((hut) => hut.look.windows);
    expect(windows.some((w) => w.shape === 'arched')).toBe(true);
    expect(windows.some((w) => w.shape === 'square')).toBe(true);
    expect(windows.some((w) => w.shutters)).toBe(true);
    expect(windows.some((w) => w.flowerBox)).toBe(true);
    expect(new Set(windows.map((w) => w.frame)).size).toBeGreaterThan(1);
  });

  it('suit their environment', () => {
    const share = (environment: 'mountains' | 'island' | 'city' | 'cloudCity' | 'moon' | 'wasteland', test: (look: ReturnType<typeof chooseLook>) => boolean) => {
      let hits = 0;
      for (let seed = 0; seed < 600; seed++) if (test(chooseLook(seed, { windows: { width: 0.9, height: 0.9 } }, environment))) hits++;
      return hits / 600;
    };
    expect(share('moon', (l) => l.wall.family === 'metal')).toBeGreaterThan(share('mountains', (l) => l.wall.family === 'metal') + 0.2);
    expect(share('mountains', (l) => l.wall.family === 'metal')).toBe(0);
    expect(share('city', (l) => l.wall.family === 'brick')).toBeGreaterThan(share('island', (l) => l.wall.family === 'brick') * 2);
    expect(share('island', (l) => l.roof.name === 'thatch')).toBeGreaterThan(share('city', (l) => l.roof.name === 'thatch') * 2);
    expect(share('mountains', (l) => l.wall.family === 'timber')).toBeGreaterThan(0.3);
    expect(share('wasteland', (l) => l.roof.name === 'tin')).toBeGreaterThan(share('mountains', (l) => l.roof.name === 'tin') * 2);
  });

  it('keep to what each style allows', () => {
    const world = buildWorld(titles(30));
    for (const hut of world.huts) {
      const style = hut.group.userData.cabinStyle;
      if (style === 'beach') {
        expect([hut.look.wall.name, hut.look.roof.name]).toEqual(['beach stripes', 'palm']);
      } else {
        expect(hut.look.wall.name).not.toBe('beach stripes');
        expect(hut.look.roof.name).not.toBe('palm');
      }
      if (style === 'dormer') expect(['turf', 'thatch']).not.toContain(hut.look.roof.name);
    }
    expect(() => createCabinRegistry([{ ...CABIN_ADAPTERS[0], style: 'odd', walls: { finishes: ['marzipan'] } }])).toThrow(/walls/);
    expect(() => createCabinRegistry([{ ...CABIN_ADAPTERS[0], style: 'odd', roof: { ...CABIN_ADAPTERS[0].roof, finishes: ['marzipan'] } }])).toThrow(/a roof/);
  });

  it('give each roof its finish on the slopes, the walls\' on its gable ends and trim underneath', () => {
    for (const hut of buildWorld(titles(12)).huts) {
      const roof = hut.group.children.find((c) => c.name.startsWith('roof-')) as THREE.Mesh;
      const [slopes, gables] = roof.material as THREE.MeshLambertMaterial[];
      expect(slopes.map).toBeTruthy();
      expect(gables).toBe((hut.group.getObjectByName('walls') as THREE.Mesh).material);
      // Every triangle is in a group.
      const covered = roof.geometry.groups.reduce((sum, g) => sum + g.count, 0);
      expect(covered).toBe(roof.geometry.getIndex()!.count);
      expect(roof.geometry.groups.some((g) => g.materialIndex === 0)).toBe(true);
    }
  });

  it('are mapped in metres, so a finish\'s tile is the same size on every face', () => {
    const [hut] = buildWorld([style]).huts;
    const body = hut.group.getObjectByName('walls') as THREE.Mesh;
    const uv = body.geometry.getAttribute('uv');
    const normal = body.geometry.getAttribute('normal');
    const span = (axis: 'x' | 'z') => {
      const us: number[] = [];
      for (let i = 0; i < uv.count; i++) if (Math.abs(axis === 'z' ? normal.getZ(i) : normal.getX(i)) > 0.9) us.push(uv.getX(i));
      return Math.max(...us) - Math.min(...us);
    };
    expect(span('z')).toBeCloseTo(6);
    expect(span('x')).toBeCloseTo(5);
  });

  it('share their tiles and glass between cabins', () => {
    const world = buildWorld(titles(20));
    const maps = new Set<THREE.Texture>();
    const glass = new Set<THREE.Material>();
    for (const hut of world.huts) {
      maps.add(((hut.group.getObjectByName('walls') as THREE.Mesh).material as THREE.MeshLambertMaterial).map!);
      glass.add((hut.group.getObjectByName('window-glass') as THREE.Mesh).material as THREE.Material);
    }
    expect(maps.size).toBe(new Set(world.huts.map((hut) => hut.look.wall.texture)).size);
    expect(glass.size).toBeLessThanOrEqual(3);
  });

  it('frame their windows, with a sill and glazing bars, and keep shutters clear of the torches', () => {
    for (const hut of buildWorld(titles(30)).huts) {
      for (const name of ['window-glass', 'window-frames', 'window-sills']) expect(hut.group.getObjectByName(name), name).toBeDefined();
      const shutters = hut.group.getObjectByName('window-accents') as THREE.Mesh | undefined;
      if (!shutters || !hut.look.windows.shutters) continue;
      shutters.geometry.computeBoundingBox();
      const position = shutters.geometry.getAttribute('position');
      let nearest = Infinity;
      for (let i = 0; i < position.count; i++) nearest = Math.min(nearest, Math.abs(position.getX(i)));
      expect(nearest).toBeGreaterThan(1.18);
      expect(shutters.geometry.boundingBox!.max.x).toBeLessThan(3);
    }
  });

  it('paints only the tiles that are wanted, once each, and frees them all', () => {
    const first = textures.length;
    const parts = createCabinParts();
    const a = parts.wallTexture('brickRed');
    expect(parts.wallTexture('brickRed')).toBe(a);
    parts.roofTexture('thatch');
    parts.glass('lamp');
    const made = textures.slice(first) as THREE.Texture[];
    // The torches' glow, the brick, the thatch and the lamp-lit glass.
    expect(made).toHaveLength(4);
    const freed = new Set<unknown>();
    const spy = vi.spyOn(THREE.Texture.prototype, 'dispose').mockImplementation(function (this: THREE.Texture) {
      freed.add(this);
    });
    parts.dispose();
    spy.mockRestore();
    expect(made.filter((texture) => !freed.has(texture))).toEqual([]);
  });

  it('frees every material the cabins were made of with the world', () => {
    const world = buildWorld(titles(20));
    world.searchCabin(style);
    const materials = new Set<THREE.Material>();
    world.group.traverse((o) => {
      if (o instanceof THREE.Mesh) ([] as THREE.Material[]).concat(o.material).forEach((m) => materials.add(m));
    });
    const freed = new Set<unknown>();
    const spy = vi.spyOn(THREE.Material.prototype, 'dispose').mockImplementation(function (this: THREE.Material) {
      freed.add(this);
    });
    disposeWorld(world);
    spy.mockRestore();
    expect([...materials].filter((m) => !freed.has(m))).toEqual([]);
  });
});

describe('rebuilding the world', () => {
  it('frees what the old one held', () => {
    const world = buildWorld([style, style]);
    const geometries: THREE.BufferGeometry[] = [];
    world.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) geometries.push(o.geometry);
    });
    const spies = geometries.map((g) => vi.spyOn(g, 'dispose'));
    disposeWorld(world);
    expect(spies.every((spy) => spy.mock.calls.length > 0)).toBe(true);
  });

  it.each([0, 3, 24])('frees every texture it painted, even those no cabin wears, with %i cabins', (count) => {
    const first = textures.length;
    const world = buildWorld(Array.from({ length: count }, (_, i) => ({ ...style, title: `Site ${i}` })));
    world.searchCabin(style);
    const made = textures.slice(first) as THREE.Texture[];
    const freed = new Set<unknown>();
    const spy = vi.spyOn(THREE.Texture.prototype, 'dispose').mockImplementation(function (this: THREE.Texture) {
      freed.add(this);
    });
    disposeWorld(world);
    spy.mockRestore();
    expect(made.length).toBeGreaterThan(0);
    expect(made.filter((texture) => !freed.has(texture))).toEqual([]);
  });

  describe('with other villages', () => {
    const clusters = [
      { key: 'home', kind: 'home' as const, title: 'Your cabins', count: 3 },
      { key: 'feed:1', kind: 'feed' as const, title: 'Night Sky News', count: 4 },
      { key: 'friend:2', kind: 'friend' as const, title: "Alex's links", count: 2 },
    ];
    const styles = () => Array.from({ length: 9 }, () => style);

    it('builds every village\'s cabins, a clearing and a sign for each other one, and an arm pointing to each', () => {
      const world = buildWorld(styles(), 1, { clusters });
      expect(world.huts).toHaveLength(9);
      expect(world.land.clusters.map((c) => c.key)).toEqual(['home', 'feed:1', 'friend:2']);
      expect(world.group.getObjectByName('clearing-feed:1')).toBeDefined();
      expect(world.group.getObjectByName('sign-friend:2')).toBeDefined();
      // Arms jump to each village; each village's board jumps home.
      // Both faces of each, each painted to read the right way round from its side; an arm's wooden edge too.
      expect(world.signs.map((s) => s.cluster).sort()).toEqual(['feed:1', 'feed:1', 'feed:1', 'friend:2', 'friend:2', 'friend:2', 'home', 'home', 'home', 'home']);
      // The boundary takes in every village.
      for (const hut of world.village.huts) expect(Math.hypot(hut.x, hut.z)).toBeLessThan(world.dims.walkRadius);
      disposeWorld(world);
    });

    it('refuses villages that don\'t add up to the cabins given', () => {
      expect(() => buildWorld(styles().slice(1), 1, { clusters })).toThrow(/different number/);
    });

    it('frees the signs\' textures with the world', () => {
      const first = textures.length;
      const world = buildWorld(styles(), 1, { clusters });
      const made = textures.slice(first) as THREE.Texture[];
      const freed = new Set<unknown>();
      const spy = vi.spyOn(THREE.Texture.prototype, 'dispose').mockImplementation(function (this: THREE.Texture) {
        freed.add(this);
      });
      disposeWorld(world);
      spy.mockRestore();
      expect(made.filter((texture) => !freed.has(texture))).toEqual([]);
    });
  });

  it('can keep the same stars', () => {
    const stars = (seed: number) => {
      const points = buildWorld([style], seed).group.getObjectByName('stars') as THREE.Points;
      return Array.from(points.geometry.attributes.position.array.slice(0, 30));
    };
    expect(stars(5)).toEqual(stars(5));
    expect(stars(5)).not.toEqual(stars(6));
  });
});

describe('buildRoofGeometry', () => {
  it('rises to a central ridge, spanning the footprint', () => {
    const geometry = buildRoofGeometry(6, 4, 2);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    expect(box.max.y).toBe(2);
    expect(box.min.y).toBe(0);
    expect(box.max.x).toBe(3);
    expect(box.max.z).toBe(2);
  });
});

describe('Hud settings', () => {
  const setup = () => new Hud(new THREE.PerspectiveCamera());

  it('leaves off the compass, breadcrumbs and speed slider when the settings say', () => {
    withSettings({ hud: { compass: false, breadcrumbs: false, speedSlider: false } });
    const hud = setup();
    expect(hud.hasCompass).toBe(false);
    hud.setCrumbs(['Valley', 'Alpha', 'About']);
    expect(hud.crumbLabels).toEqual([]);
    expect(hud.controls).not.toContain(hud.sliderMesh);
    // A ray straight at it finds nothing.
    const raycaster = new THREE.Raycaster();
    hud.sliderMesh.updateWorldMatrix(true, false);
    const at = new THREE.Vector3().setFromMatrixPosition(hud.sliderMesh.matrixWorld);
    raycaster.set(new THREE.Vector3(at.x, at.y, 0), new THREE.Vector3(0, 0, -1));
    expect(hud.isOnSlider(raycaster)).toBe(false);
  });
  it('shows them all by default', () => {
    const hud = setup();
    expect(hud.hasCompass).toBe(true);
    hud.setCrumbs(['Valley', 'Alpha']);
    expect(hud.crumbLabels).toEqual(['Valley', 'Alpha']);
    expect(hud.controls).toContain(hud.sliderMesh);
  });
  it('has only the buttons the settings ask for', () => {
    withSettings({ hud: { buttons: { bookmarks: false, lookUp: false } } });
    const hud = setup();
    expect(hud.hasButton('bookmarks')).toBe(false);
    expect(hud.hasButton('lookUp')).toBe(false);
    expect(hud.hasButton('back')).toBe(true);
    expect(() => hud.buttonMesh('bookmarks')).toThrow(/turned off/);
    // Enabling and disabling a missing button is harmless, as the app does each frame.
    expect(() => hud.setEnabled('bookmarks', false)).not.toThrow();
  });
});

describe('Hud', () => {
  const setup = () => {
    const camera = new THREE.PerspectiveCamera();
    const hud = new Hud(camera);
    return { hud, camera, ctx: contexts[0] };
  };

  it('attaches to the camera, so it is visible in VR', () => {
    const { camera } = setup();
    expect(camera.children.length).toBeGreaterThanOrEqual(3);
  });

  it('shows the current status', () => {
    const { hud, ctx } = setup();
    hud.setStatus('Aiming at a door');
    hud.update(0);
    expect(hud.currentMessage).toBe('Aiming at a door');
    expect(ctx.calls.some((c) => c.op === 'fillText' && c.args[0] === 'Aiming at a door')).toBe(true);
  });

  it('gives a flash priority until it expires', () => {
    const { hud } = setup();
    const now = performance.now();
    hud.setStatus('status');
    hud.flash('flash', 1000);
    hud.update(now + 500);
    expect(hud.currentMessage).toBe('flash');
    hud.update(now + 2000);
    expect(hud.currentMessage).toBe('status');
  });

  it('truncates text too long for the panel', () => {
    const { hud, ctx } = setup();
    hud.setStatus('x'.repeat(500));
    hud.update(0);
    const drawn = ctx.calls.find((c) => c.op === 'fillText')!.args[0] as string;
    expect(drawn.length).toBeLessThan(500);
    expect(drawn.endsWith('…')).toBe(true);
  });

  it('hides the fade when clear', () => {
    const { hud, camera } = setup();
    const veil = camera.children.find((c) => (c as THREE.Mesh).geometry instanceof THREE.SphereGeometry)!;
    hud.setFade(0.5);
    expect(veil.visible).toBe(true);
    hud.setFade(0);
    expect(veil.visible).toBe(false);
  });
});

describe('HUD controls', () => {
  const setup = () => {
    const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 100);
    camera.add(new THREE.Object3D());
    const hud = new Hud(camera);
    camera.updateMatrixWorld(true);
    return { hud, camera };
  };
  const rayAt = (camera: THREE.Camera, target: THREE.Object3D) => {
    const raycaster = new THREE.Raycaster();
    const point = target.getWorldPosition(new THREE.Vector3());
    raycaster.set(new THREE.Vector3(), point.normalize());
    raycaster.camera = camera;
    return raycaster;
  };

  it('has a button for each control', () => {
    const { hud } = setup();
    for (const def of HUD_BUTTONS) expect(hud.buttonMesh(def.id)).toBeDefined();
  });

  it('finds the button a ray points at', () => {
    const { hud, camera } = setup();
    // The arrow that brings the controls back is there only while they're put away.
    for (const def of HUD_BUTTONS) expect(hud.buttonAt(rayAt(camera, hud.buttonMesh(def.id)))).toBe(def.id === 'restore' ? null : def.id);
  });

  it('keeps the valley crumb visible at the root and makes it a link in deeper history', () => {
    const { hud, camera } = setup();
    hud.setCrumbs(['Valley']);
    expect(hud.crumbLabels).toEqual(['Valley']);
    expect(hud.crumbAt(rayAt(camera, hud.crumbsMesh))).toBeNull();
    hud.setCrumbs(['Valley', 'Alpha']);
    expect(hud.crumbLabels).toEqual(['Valley', 'Alpha']);
    const point = hud.crumbsMesh.getWorldPosition(new THREE.Vector3());
    point.x += hud.crumbPosition(0)! * hud.crumbsMesh.scale.x;
    const raycaster = new THREE.Raycaster(new THREE.Vector3(), point.normalize());
    raycaster.camera = camera;
    expect(hud.crumbAt(raycaster)).toMatchObject({ index: 0, label: 'Valley' });
  });

  it('when the controls are put away, finds only the arrow that brings them back', () => {
    const { hud, camera } = setup();
    hud.setCollapsed(true);
    expect(hud.collapsed).toBe(true);
    for (const def of HUD_BUTTONS) expect(hud.buttonAt(rayAt(camera, hud.buttonMesh(def.id)))).toBe(def.id === 'restore' ? 'restore' : null);
    expect(hud.isShown('forward')).toBe(false);
    expect(hud.isShown('restore')).toBe(true);
    hud.setCollapsed(false);
    expect(hud.buttonAt(rayAt(camera, hud.buttonMesh('forward')))).toBe('forward');
    expect(hud.isShown('restore')).toBe(false);
  });

  it('finds nothing away from the buttons', () => {
    const { hud } = setup();
    const raycaster = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
    expect(hud.buttonAt(raycaster)).toBeNull();
  });

  it('draws over the scene, regardless of what is near', () => {
    const { hud } = setup();
    const material = hud.buttonMesh('back').material as THREE.MeshBasicMaterial;
    expect(material.depthTest).toBe(false);
    expect(hud.buttonMesh('back').renderOrder).toBeGreaterThan(999);
  });

  it('dims disabled buttons, and reports them', () => {
    const { hud } = setup();
    const material = hud.buttonMesh('back').material as THREE.MeshBasicMaterial;
    const normal = material.opacity;
    hud.setEnabled('back', false);
    expect(hud.isEnabled('back')).toBe(false);
    expect(material.opacity).toBeLessThan(normal);
    hud.setEnabled('back', true);
    expect(material.opacity).toBe(normal);
  });

  it('shows hover and press', () => {
    const { hud } = setup();
    const material = hud.buttonMesh('forward').material as THREE.MeshBasicMaterial;
    const normal = material.opacity;
    hud.setHoveredButton('forward');
    expect(material.opacity).toBeGreaterThan(normal);
    hud.setHoveredButton(null);
    expect(material.opacity).toBe(normal);
    const colour = material.color.getHex();
    hud.setPressed('forward', true);
    expect(material.color.getHex()).not.toBe(colour);
    hud.setPressed('forward', false);
    expect(material.color.getHex()).toBe(colour);
  });

  it('turns the card so that the way you face is at the top', () => {
    const { hud } = setup();
    hud.setHeading(90);
    expect(hud.cardRotation).toBeCloseTo(Math.PI / 2);
    expect(hud.heading).toBe(90);
    expect(hud.headingLabel).toBe('E');
  });

  it('repaints the readout only when the direction name changes', () => {
    const { hud } = setup();
    const readout = contexts.find((c) => c.calls.some((call) => call.op === 'fillText' && call.args[0] === 'N' && String(c.font).includes('48px')))!;
    const before = readout.calls.length;
    hud.setHeading(5);
    expect(readout.calls.length).toBe(before);
    hud.setHeading(90);
    expect(readout.calls.length).toBeGreaterThan(before);
  });

  it('re-anchors when the window changes shape', () => {
    const { hud } = setup();
    const x = hud.buttonMesh('back').position.x;
    hud.setViewport(1, 70);
    expect(hud.buttonMesh('back').position.x).toBeLessThan(x);
    hud.setImmersive();
    expect(Math.abs(hud.buttonMesh('back').position.x)).toBeLessThan(1);
  });
});

describe('what a door reveals', () => {
  const opening = (door: { group: THREE.Group }) => {
    let found: THREE.Mesh | undefined;
    door.group.traverse((o) => {
      if (o.name === 'door-opening') found = o as THREE.Mesh;
    });
    return found?.material as THREE.MeshBasicMaterial;
  };

  it('is plain black', () => {
    expect(opening(createDoor(style)).map).toBeNull();
    expect(opening(createDoor(style)).color.getHex()).toBe(0x000000);
  });
});

describe('door detail', () => {
  it('prints under the title, in the door\'s colour', () => {
    const ctx = recordingContext();
    paintDoor(ctx, { title: 'Gear', detail: 'Boots and packs', background: '#000000', color: '#ffcc00', font: 'serif' });
    const texts = ctx.calls.filter((c) => c.op === 'fillText');
    const title = texts.find((c) => c.args[0] === 'Gear')!;
    const detail = texts.find((c) => c.args[0] === 'Boots and packs')!;
    expect(detail.fillStyle).toBe('#ffcc00');
    expect(detail.args[2] as number).toBeGreaterThan(title.args[2] as number);
    expect(parseFloat(/(\d+)px/.exec(detail.font as string)![1])).toBeLessThan(parseFloat(/(\d+)px/.exec(title.font as string)![1]));
  });
  it('stays on the door, with a logo and a long title', () => {
    const ctx = recordingContext();
    paintDoor(ctx, { title: 'A rather long title for a door', detail: 'word '.repeat(80), background: '#000000', color: '#ffffff', font: 'serif', logo: { width: 10, height: 10 } });
    for (const call of ctx.calls.filter((c) => c.op === 'fillText')) expect(call.args[2] as number).toBeLessThan(980);
  });
  it('centres its lines and marks what was cut', () => {
    const lines = detailLayout('word '.repeat(200), 'serif', 200, measure);
    expect(lines).toHaveLength(4);
    expect(lines[3].text.endsWith('…')).toBe(true);
    const short = detailLayout('hi', 'serif', 200, measure);
    expect(short).toEqual([{ text: 'hi', x: (200 - measure('hi', '400 30px serif')) / 2 }]);
  });
  it('trims to a sensible length, at a word', () => {
    expect(clampDetail(undefined)).toBeUndefined();
    expect(clampDetail('   ')).toBeUndefined();
    expect(clampDetail('  a  b ')).toBe('a b');
    const clamped = clampDetail('word '.repeat(100), 22)!;
    expect(clamped).toBe('word word word word…');
    expect(clampDetail('x'.repeat(50), 10)).toBe(`${'x'.repeat(10)}…`);
  });
});

describe('door styling', () => {
  it('uses the given text colour and weight', () => {
    createDoor({ title: 'Nav', background: '#102030', color: '#ffcc00', font: 'serif', fontWeight: 300 });
    const ctx = contexts[contexts.length - 1];
    const text = ctx.calls.find((c) => c.op === 'fillText')!;
    expect(text.fillStyle).toBe('#ffcc00');
    expect(text.font).toMatch(/^300 /);
  });
  it('adds grain without leaving the canvas translucent', () => {
    const ctx = recordingContext();
    paintDoor(ctx, { title: 'x', background: '#000000', color: '#ffffff', font: 'serif' });
    expect(ctx.calls.filter((c) => c.op === 'fillRect').length).toBeGreaterThan(5);
    expect(ctx.globalAlpha).toBe(1);
  });
});

describe('painting site surfaces', () => {
  const hasColor = (ctx: ReturnType<typeof recordingContext>, color: string) => ctx.calls.some((c) => c.fillStyle === color);

  it('fits images to cover a box, centred', () => {
    expect(coverFit(200, 100, 0, 0, 100, 100)).toEqual({ x: -50, y: 0, width: 200, height: 100 });
    expect(coverFit(0, 0, 1, 2, 3, 4)).toEqual({ x: 1, y: 2, width: 3, height: 4 });
  });

  it('follows CSS gradient geometry', () => {
    const lines: number[][] = [];
    const stops: [number, string][] = [];
    const ctx = {
      createLinearGradient: (...args: number[]) => {
        lines.push(args);
        return { addColorStop: (at: number, color: string) => stops.push([at, color]) };
      },
    } as never;
    canvasGradient(ctx, { type: 'linear', angleDeg: 90, stops: [{ color: '#000000', at: null }, { color: '#111111', at: 0.25 }, { color: '#ffffff', at: null }] }, 0, 0, 100, 50);
    // 90deg runs left to right across the width.
    expect(lines[0][0]).toBeCloseTo(0);
    expect(lines[0][2]).toBeCloseTo(100);
    expect(lines[0][1]).toBeCloseTo(25);
    expect(stops).toEqual([[0, '#000000'], [0.25, '#111111'], [1, '#ffffff']]);
  });

  it('runs a 180deg gradient top to bottom, and a radial one from the centre', () => {
    const linear: number[][] = [];
    const radial: number[][] = [];
    const stop = { addColorStop: () => undefined };
    const ctx = {
      createLinearGradient: (...args: number[]) => (linear.push(args), stop),
      createRadialGradient: (...args: number[]) => (radial.push(args), stop),
    } as never;
    const stops = [{ color: '#000000', at: null }, { color: '#ffffff', at: null }];
    canvasGradient(ctx, { type: 'linear', angleDeg: 180, stops }, 0, 0, 100, 50);
    expect(linear[0][1]).toBeCloseTo(0);
    expect(linear[0][3]).toBeCloseTo(50);
    canvasGradient(ctx, { type: 'radial', angleDeg: 0, stops }, 0, 0, 100, 50);
    expect(radial[0].slice(0, 2)).toEqual([50, 25]);
  });

  it('tiles a repeating image at the site\'s size, scaled, never too finely', () => {
    const ctx = recordingContext();
    paintSurface(ctx, { color: '#000000', image: { src: '/t.png', repeat: true, widthPx: 100, heightPx: 50 } }, 0, 0, 200, 100, () => ({ width: 10, height: 10 }), 1);
    expect(ctx.calls.filter((c) => c.op === 'drawImage')).toHaveLength(4);
    const tiny = recordingContext();
    paintSurface(tiny, { color: '#000000', image: { src: '/t.png', repeat: true, widthPx: 2, heightPx: 2 } }, 0, 0, 96, 96, () => ({ width: 2, height: 2 }), 1);
    expect(tiny.calls.filter((c) => c.op === 'drawImage')).toHaveLength(16);
  });

  it('covers with a single image when it doesn\'t repeat', () => {
    const ctx = recordingContext();
    paintSurface(ctx, { color: '#000000', image: { src: '/t.png', repeat: false, widthPx: 0, heightPx: 0 } }, 0, 0, 200, 100, () => ({ width: 10, height: 10 }), 1);
    expect(ctx.calls.filter((c) => c.op === 'drawImage')).toHaveLength(1);
  });

  it('shows the colour until a background image arrives', () => {
    const ctx = recordingContext();
    paintSurface(ctx, { color: '#123456', image: { src: '/t.png', repeat: true, widthPx: 0, heightPx: 0 } }, 0, 0, 10, 10, () => null);
    expect(ctx.calls.map((c) => c.op)).toEqual(['fillRect']);
    expect(hasColor(ctx, '#123456')).toBe(true);
  });

  it('paints a poster box: shadow, fill, then edges', () => {
    const ctx = recordingContext();
    const shadows: string[] = [];
    Object.defineProperty(ctx, 'shadowColor', { set: (v: string) => shadows.push(v), get: () => '' });
    paintPoster(ctx, {
      widthM: 1, heightM: 1, pxWidth: 100, pxHeight: 100, background: '#000000', hotspots: [],
      items: [{
        type: 'box', x: 1, y: 1, width: 50, height: 50, radius: 6, surface: { color: '#112233' }, shadow: { x: 0, y: 2, blur: 4, color: '#333333' },
        edges: { top: { width: 2, color: '#ff0000' }, bottom: { width: 2, color: '#00ff00' } },
      }],
    } as never, () => null);
    expect(shadows).toEqual(['#333333', 'transparent']);
    expect(ctx.calls.some((c) => c.op === 'roundRect')).toBe(true);
    expect(hasColor(ctx, '#ff0000')).toBe(true);
    expect(hasColor(ctx, '#00ff00')).toBe(true);
  });

  it('strokes a uniform border around the rounded box', () => {
    const ctx = recordingContext();
    const edge = { width: 2, color: '#ff0000' };
    paintPoster(ctx, { widthM: 1, heightM: 1, pxWidth: 100, pxHeight: 100, background: '#000000', hotspots: [], items: [{ type: 'box', x: 0, y: 0, width: 50, height: 50, radius: 6, edges: { top: edge, right: edge, bottom: edge, left: edge } }] } as never, () => null);
    expect(ctx.calls.some((c) => c.op === 'stroke')).toBe(true);
  });

  it('paints text styling, and leaves the context clean afterwards', () => {
    const ctx = recordingContext();
    paintPoster(ctx, {
      widthM: 1, heightM: 1, pxWidth: 100, pxHeight: 100, background: '#000000', hotspots: [],
      items: [{ type: 'text', text: 'x', x: 1, y: 20, font: '20px serif', color: '#ffffff', width: 10, underline: false, strike: true, sizePx: 20, letterSpacingPx: 3, background: '#ff0000', backgroundRadiusPx: 2, shadow: { x: 1, y: 1, blur: 1, color: '#000000' } }],
    } as never, () => null);
    expect(ctx.calls.some((c) => c.op === 'roundRect')).toBe(true);
    expect(hasColor(ctx, '#ff0000')).toBe(true);
    expect(ctx.letterSpacing).toBe('0px');
    expect(ctx.shadowColor).toBe('transparent');
    expect(ctx.calls.filter((c) => c.op === 'fillRect' && c.args[3] === 2)).toHaveLength(1);
  });

  it('clips rounded and cropped images', () => {
    const ctx = recordingContext();
    paintPoster(ctx, { widthM: 1, heightM: 1, pxWidth: 100, pxHeight: 100, background: '#000000', hotspots: [], items: [{ type: 'image', src: '/a', alt: '', x: 0, y: 0, width: 100, height: 50, radius: 8, cover: true }] } as never, () => ({ width: 100, height: 100 }));
    expect(ctx.calls.some((c) => c.op === 'clip')).toBe(true);
    expect(ctx.calls.find((c) => c.op === 'drawImage')?.args.slice(1)).toEqual([0, -25, 100, 100]);
  });

  it('loads box background images', () => {
    const sources = posterImageSources({ items: [{ type: 'image', src: '/a' }, { type: 'box', surface: { color: '#000', image: { src: '/b' } } }, { type: 'box' }] } as never);
    expect([...sources]).toEqual(['/a', '/b']);
  });
});

describe('room finishes', () => {
  const spec = { palette, style: siteStyle, heightM: 4.4, seed: 'https://a.test' };

  it('paints walls in the site\'s background, banner and footer', () => {
    const ctx = recordingContext();
    paintWall(ctx, { ...spec, style: { ...siteStyle, header: { color: '#aa0000' }, footer: { color: '#00aa00' } } }, () => null);
    const fills = ctx.calls.filter((c) => c.op === 'fillRect').map((c) => c.fillStyle);
    expect(fills).toContain(palette.background);
    expect(fills).toContain('#aa0000');
    expect(fills).toContain('#00aa00');
  });

  it('falls back to the accent and a shade of the scheme', () => {
    const ctx = recordingContext();
    paintWall(ctx, spec, () => null);
    expect(ctx.calls.some((c) => c.fillStyle === palette.accent)).toBe(true);
  });

  it('adds wallpaper only where the site has no background of its own', () => {
    const patterned = recordingContext();
    paintWall(patterned, spec, () => null);
    const plain = recordingContext();
    const withImage = { ...siteStyle, wall: { color: palette.background, image: { src: '/t', repeat: true, widthPx: 0, heightPx: 0 } } };
    paintWall(plain, { ...spec, style: withImage }, () => null);
    expect(patterned.calls.length).toBeGreaterThan(plain.calls.length);
  });

  it('picks a site\'s wallpaper consistently', () => {
    expect(wallPatternFor('https://a.test')).toBe(wallPatternFor('https://a.test'));
    const seen = new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(wallPatternFor));
    expect(seen.size).toBeGreaterThan(1);
  });

  it('mirrors a sideways gradient, so that the tile has no seam', () => {
    const gradient = { type: 'linear' as const, angleDeg: 90, stops: [{ color: '#000000', at: null }, { color: '#ffffff', at: null }] };
    const ctx = recordingContext();
    paintTiledSurface(ctx, { color: '#000000', gradient }, 0, 100, () => null);
    expect(ctx.calls.some((c) => c.op === 'scale' && c.args[0] === -1)).toBe(true);
    const down = recordingContext();
    paintTiledSurface(down, { color: '#000000', gradient: { ...gradient, angleDeg: 180 } }, 0, 100, () => null);
    expect(down.calls.some((c) => c.op === 'scale')).toBe(false);
  });

  it('paints a height map over the whole wall', () => {
    const ctx = recordingContext();
    paintWallBump(ctx, spec);
    expect(ctx.calls[0]).toMatchObject({ op: 'fillRect', args: [0, 0, WALL_TILE_PX, WALL_TILE_PX] });
  });

  it('lays boards staggered, filling the tile', () => {
    const planks = floorPlanks();
    const rows = new Set(planks.map((p) => p.y));
    expect(rows.size).toBeGreaterThan(8);
    for (const y of rows) {
      const row = planks.filter((p) => p.y === y);
      expect(row.reduce((sum, p) => sum + p.width, 0)).toBeCloseTo(FLOOR_TILE_PX);
    }
    expect(new Set(planks.map((p) => Math.round(p.x))).size).toBeGreaterThan(rows.size / 2);
  });

  it('paints boards with grain and seams, matching in the height map', () => {
    const ctx = recordingContext();
    paintFloor(ctx, '#884422');
    expect(ctx.calls.length).toBeGreaterThan(floorPlanks().length * 4);
    const bump = recordingContext();
    paintFloorBump(bump);
    expect(bump.calls.length).toBeGreaterThan(floorPlanks().length);
    expect(ctx.globalAlpha).toBe(1);
  });

  it('paints a carpet in the site\'s colours', () => {
    const ctx = recordingContext();
    paintCarpet(ctx, 300, 800, '#aa0000', '#00aa00');
    expect(ctx.calls[0]).toMatchObject({ fillStyle: '#aa0000', args: [0, 0, 300, 800] });
    expect(ctx.calls.some((c) => c.op === 'closePath')).toBe(true);
    expect(ctx.globalAlpha).toBe(1);
  });

  it('paints a soft shadow, and leaves the context clean', () => {
    const ctx = recordingContext();
    paintSoftShadow(ctx, 128);
    expect(ctx.shadowBlur).toBe(0);
    expect(ctx.calls.some((c) => c.op === 'clearRect')).toBe(true);
  });
});

describe('door names from the page behind them', () => {
  it('takes the page\'s title only when it\'s about what the link said', async () => {
    const { titleMatches } = await import('../../src/scene/interior');
    expect(titleMatches('Gear - Alpha', 'Gear')).toBe(true);
    expect(titleMatches('A webcomic of romance, sarcasm, math, and language', 'Archive')).toBe(false);
    expect(titleMatches('Comet Ice', 'What If?')).toBe(false);
    expect(titleMatches('Anything at all', '→')).toBe(true);
  });
});
