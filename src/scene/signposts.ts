/**
 * Signs for a landscape of several villages: a board at each other village naming it, and in your
 * own clearing a fingerpost with an arm pointing to each one. Pointing at an arm and opening it
 * takes you there; the board at a village takes you home.
 */
import * as THREE from 'three';
import { SIGN_ASIDE, type ClusterKind, type LandPlan } from '../layout/clusters';
import { canvasTexture, context2d, createCanvas } from './canvas';

export interface SignTarget {
  /** The part that can be pointed at. */
  mesh: THREE.Object3D;
  /** The cluster it takes you to, by key. */
  cluster: string;
  label: string;
}

export interface Signs {
  group: THREE.Group;
  targets: SignTarget[];
  /** Bobs and brightens the names floating over the villages, given the time in seconds. */
  tick(seconds: number): void;
  /** Puts a village's logo beside its floating name, once it has loaded. */
  setLogo(key: string, image: CanvasImageSource, background?: string): void;
  dispose(): void;
}

const WOOD = 0x6b4a2e;
const DARK_WOOD = 0x3e2a18;
const LANTERN = 0xffd27a;
const BOARD = { width: 2.6, height: 0.9, px: 200, depth: 0.08 };
/** An arm: its length, height, the point at its end, and how far apart arms stand up the post. */
const ARM = { length: 2.1, height: 0.38, tip: 0.3, px: 220, rise: 0.46, lowest: 1.3, depth: 0.045 };
const POST = { radius: 0.075, cap: 0.22 };
/** Signs glow a little, as if lamplit, so they can be read at night. */
const GLOW = 0.42;
/** Words on the board, by what it's for. */
export const KIND_NOTE: Record<ClusterKind, string> = { home: 'Your cabins', feed: 'Feed', friend: 'Shared by a friend' };

type Tip = 'left' | 'right' | null;

/**
 * Paints a sign's face: cream boards with a dark inked border, the words set inside generous
 * margins. An arm's face is arrow-shaped, its point on the `tip` side, which the words keep clear of.
 */
function paintBoard(title: string, note: string, width: number, height: number, tip: Tip): HTMLCanvasElement {
  const canvas = createCanvas(width, height);
  const ctx = context2d(canvas);
  const tipPx = tip ? Math.round((ARM.tip / ARM.length) * width) : 0;
  const outline = (inset: number) => {
    ctx.beginPath();
    if (tip === 'right') {
      ctx.moveTo(inset, inset);
      ctx.lineTo(width - tipPx, inset);
      ctx.lineTo(width - inset * 1.6, height / 2);
      ctx.lineTo(width - tipPx, height - inset);
      ctx.lineTo(inset, height - inset);
    } else if (tip === 'left') {
      ctx.moveTo(width - inset, inset);
      ctx.lineTo(tipPx, inset);
      ctx.lineTo(inset * 1.6, height / 2);
      ctx.lineTo(tipPx, height - inset);
      ctx.lineTo(width - inset, height - inset);
    } else {
      ctx.roundRect(inset, inset, width - inset * 2, height - inset * 2, height * 0.06);
    }
    ctx.closePath();
  };
  // Weathered cream, a little lighter in the middle, as a painted board is.
  const paint = ctx.createLinearGradient(0, 0, 0, height);
  paint.addColorStop(0, '#efe3c6');
  paint.addColorStop(0.5, '#f7eedb');
  paint.addColorStop(1, '#e3d4b2');
  ctx.fillStyle = '#5a3d22';
  ctx.fillRect(0, 0, width, height);
  outline(height * 0.05);
  ctx.fillStyle = paint;
  ctx.fill();
  ctx.lineWidth = Math.max(3, height * 0.035);
  ctx.strokeStyle = '#7a5530';
  outline(height * 0.12);
  ctx.stroke();
  ctx.fillStyle = '#2b1d0e';
  ctx.textBaseline = 'middle';
  const pad = height * 0.3;
  const left = (tip === 'left' ? tipPx : 0) + pad;
  const room = width - pad * 2 - tipPx;
  let size = Math.round(height * (note ? 0.36 : 0.46));
  for (; size > 12; size -= 2) {
    ctx.font = `700 ${size}px Georgia, 'Times New Roman', serif`;
    if (ctx.measureText(title).width <= room) break;
  }
  let text = title;
  while (text.length > 1 && ctx.measureText(text).width > room) text = text.slice(0, -2) + '…';
  ctx.textAlign = tip === 'left' ? 'right' : 'left';
  const x = tip === 'left' ? width - pad : left;
  ctx.fillText(text, x, note ? height * 0.42 : height / 2);
  if (note) {
    ctx.font = `italic 400 ${Math.round(height * 0.17)}px Georgia, 'Times New Roman', serif`;
    ctx.globalAlpha = 0.72;
    ctx.fillText(note, x, height * 0.74);
    ctx.globalAlpha = 1;
  }
  return canvas;
}

/** An arrow's outline in metres: along +x from the post, `length` long, pointed at the end. Mirrored, it points along -x. */
function arrowShape(start: number, mirrored: boolean): THREE.Shape {
  const sign = mirrored ? -1 : 1;
  const [h, end, body] = [ARM.height / 2, start + ARM.length, start + ARM.length - ARM.tip];
  const shape = new THREE.Shape();
  shape.moveTo(sign * start, -h);
  shape.lineTo(sign * body, -h);
  shape.lineTo(sign * end, 0);
  shape.lineTo(sign * body, h);
  shape.lineTo(sign * start, h);
  shape.closePath();
  return shape;
}

/** Fits a flat shape's texture across it: 0 to 1 over its width and height. */
function fitUvs(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox as THREE.Box3;
  const [w, h] = [box.max.x - box.min.x || 1, box.max.y - box.min.y || 1];
  const position = geometry.attributes.position;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) uv.set([(position.getX(i) - box.min.x) / w, (position.getY(i) - box.min.y) / h], i * 2);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

/** A village's name floating over its middle: this high, letters this tall, bobbing this much, this fast. */
const FLOAT = { height: 19, letters: 6.5, maxWidth: 42, bob: 0.9, speed: 2.1, px: 160 };
/** Neon tube colours: each village gets one, the same every time, by its key. */
const NEON = ['#ff3348', '#39ff6a', '#3d8bff'] as const;
const neonFor = (key: string) => NEON[[...key].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7) % NEON.length];

/**
 * A name in neon, to float in the air: bright tube-like letters with a wide glow, on nothing, so
 * that only the light shows. A logo, if there is one, glows on a dark tile beside it.
 */
function paintFloatingName(title: string, note: string, color: string, logo: CanvasImageSource | null, logoBackground = '#ffffff'): HTMLCanvasElement {
  const height = FLOAT.px;
  const font = `700 ${height * 0.5}px Georgia, 'Times New Roman', serif`;
  const probe = context2d(createCanvas(8, 8));
  probe.font = font;
  const logoRoom = logo ? height * 0.95 : 0;
  const width = Math.min(1600, Math.max(height * 3, Math.ceil(probe.measureText(title).width + logoRoom + height * 0.8)));
  const canvas = createCanvas(width, height);
  const ctx = context2d(canvas);
  ctx.textBaseline = 'middle';
  const textX = (width + logoRoom) / 2;
  if (logo) {
    const size = height * 0.7;
    const x = (width - logoRoom - probe.measureText(title).width) / 2 - height * 0.1;
    const y = (height * 0.86 - size) / 2;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = height * 0.2;
    // On the colour the logo was drawn for, so that a light logo or a dark one shows.
    ctx.fillStyle = logoBackground;
    ctx.beginPath();
    ctx.roundRect(x - 8, y - 8, size + 16, size + 16, 16);
    ctx.fill();
    ctx.restore();
    ctx.drawImage(logo, x, y, size, size);
  }
  ctx.font = font;
  ctx.textAlign = 'center';
  let text = title;
  while (text.length > 1 && ctx.measureText(text).width > width - logoRoom - height * 0.6) text = text.slice(0, -2) + '…';
  // The glow, wide then close, under a hot white core: how a neon tube looks.
  for (const [blur, alpha] of [[height * 0.4, 0.9], [height * 0.18, 1]] as const) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillText(text, textX, height * 0.43);
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = height * 0.05;
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${height * 0.5}px Georgia, 'Times New Roman', serif`;
  ctx.fillText(text, textX, height * 0.43);
  ctx.shadowBlur = height * 0.12;
  ctx.font = `italic 400 ${height * 0.17}px Georgia, 'Times New Roman', serif`;
  ctx.fillStyle = color;
  ctx.fillText(note, textX, height * 0.85);
  return canvas;
}

/** Builds the signs for a land plan, standing on the ground as `heightAt` gives it. */
export function buildSigns(land: LandPlan, heightAt: (x: number, z: number) => number): Signs {
  const group = new THREE.Group();
  group.name = 'signs';
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(thing: T) => (disposables.push(thing), thing);
  const wood = track(new THREE.MeshLambertMaterial({ color: WOOD }));
  const darkWood = track(new THREE.MeshLambertMaterial({ color: DARK_WOOD }));
  const lanternGlow = track(new THREE.MeshBasicMaterial({ color: LANTERN }));
  const targets: SignTarget[] = [];
  /** A face, lit a little from within, so it reads at night. */
  const lit = (canvas: HTMLCanvasElement) => {
    const texture = track(canvasTexture(canvas));
    return track(new THREE.MeshLambertMaterial({ map: texture, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: GLOW }));
  };
  const post = (x: number, z: number, height: number) => {
    const mesh = new THREE.Mesh(track(new THREE.CylinderGeometry(POST.radius, POST.radius * 1.2, height, 8)), wood);
    mesh.position.set(x, heightAt(x, z) + height / 2, z);
    group.add(mesh);
    return mesh;
  };
  /** A little lantern on top of a post: a dark cap over a warm glowing box. */
  const lantern = (x: number, y: number, z: number) => {
    const light = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.2, 0.16)), lanternGlow);
    light.position.set(x, y + 0.1, z);
    const cap = new THREE.Mesh(track(new THREE.ConeGeometry(0.16, 0.12, 4)), darkWood);
    cap.position.set(x, y + 0.26, z);
    cap.rotation.y = Math.PI / 4;
    group.add(light, cap);
  };

  // A board at each other village, at the edge of its clearing, facing the way you come from:
  // framed, under a little roof, on two posts.
  for (const cluster of land.clusters) {
    if (!cluster.signpost) continue;
    const { x, z, rotationY } = cluster.signpost;
    const ground = heightAt(x, z);
    const tall = 2.5;
    const spread = BOARD.width / 2 + 0.05;
    for (const side of [-1, 1]) {
      const px = x + Math.cos(rotationY) * (SIGN_ASIDE + side * spread);
      const pz = z - Math.sin(rotationY) * (SIGN_ASIDE + side * spread);
      post(px, pz, tall);
    }
    const holder = new THREE.Group();
    holder.position.set(x, ground + tall - BOARD.height / 2 - 0.18, z);
    // Beside where the path comes in, not across it.
    holder.position.x += Math.cos(rotationY) * SIGN_ASIDE;
    holder.position.z -= Math.sin(rotationY) * SIGN_ASIDE;
    holder.rotation.y = rotationY;
    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(BOARD.width + 0.16, BOARD.height + 0.16, BOARD.depth)), darkWood);
    const painted = () => paintBoard(cluster.title, KIND_NOTE[cluster.kind], Math.round(BOARD.width * BOARD.px), Math.round(BOARD.height * BOARD.px), null);
    const plane = track(new THREE.PlaneGeometry(BOARD.width, BOARD.height));
    const front = new THREE.Mesh(plane, lit(painted()));
    front.position.z = BOARD.depth / 2 + 0.003;
    const back = new THREE.Mesh(plane, lit(painted()));
    back.position.z = -BOARD.depth / 2 - 0.003;
    back.rotation.y = Math.PI;
    const roof = new THREE.Mesh(track(new THREE.BoxGeometry(BOARD.width + 0.5, 0.06, 0.36)), darkWood);
    roof.position.y = BOARD.height / 2 + 0.2;
    front.name = `sign-${cluster.key}`;
    holder.add(frame, front, back, roof);
    group.add(holder);
    for (const mesh of [front, back]) targets.push({ mesh, cluster: 'home', label: `${cluster.title} — back to your own cabins` });
  }

  // In your clearing, one post with an arrow for each village, one above another, pointing its
  // way, the highest near the top; a lantern on top.
  const { fingerpost } = land;
  if (fingerpost.arms.length) {
    const top = ARM.lowest + (fingerpost.arms.length - 1) * ARM.rise + ARM.height / 2 + POST.cap;
    post(fingerpost.x, fingerpost.z, top);
    const ground = heightAt(fingerpost.x, fingerpost.z);
    lantern(fingerpost.x, ground + top, fingerpost.z);
    const core = track(new THREE.ExtrudeGeometry(arrowShape(POST.radius, false), { depth: ARM.depth, bevelEnabled: false }));
    core.translate(0, 0, -ARM.depth / 2);
    const frontShape = track(fitUvs(new THREE.ShapeGeometry(arrowShape(POST.radius, false))));
    const backShape = track(fitUvs(new THREE.ShapeGeometry(arrowShape(POST.radius, true))));
    // Lowest first: the first village's arm at the top, read first.
    [...fingerpost.arms].reverse().forEach((arm, i) => {
      const size = [Math.round(ARM.length * ARM.px), Math.round(ARM.height * ARM.px)] as const;
      const pivot = new THREE.Group();
      pivot.position.set(fingerpost.x, ground + ARM.lowest + i * ARM.rise, fingerpost.z);
      // The shape's +x runs along the arm, from the post out towards the village it names.
      pivot.rotation.y = arm.angle - Math.PI / 2;
      const body = new THREE.Mesh(core, darkWood);
      const front = new THREE.Mesh(frontShape, lit(paintBoard(arm.title, '', ...size, 'right')));
      front.position.z = ARM.depth / 2 + 0.002;
      // Seen from behind, the arm points the other way across the view: painted that way round.
      const back = new THREE.Mesh(backShape, lit(paintBoard(arm.title, '', ...size, 'left')));
      back.position.z = -ARM.depth / 2 - 0.002;
      back.rotation.y = Math.PI;
      front.name = `fingerpost-${arm.key}`;
      pivot.add(body, front, back);
      group.add(pivot);
      for (const side of [front, back, body]) targets.push({ mesh: side, cluster: arm.key, label: `Jump to ${arm.title}` });
    });
  }
  // Each other village's name in neon, floating over its middle, always turned to you.
  interface Floating { sprite: THREE.Sprite; texture: THREE.CanvasTexture; y: number; phase: number; title: string; note: string; color: string }
  const floating = new Map<string, Floating>();
  const sizeTo = (sprite: THREE.Sprite, canvas: HTMLCanvasElement) => {
    const wide = Math.min(FLOAT.maxWidth, FLOAT.letters * (canvas.width / canvas.height));
    sprite.userData = { wide, tall: wide * (canvas.height / canvas.width) };
    sprite.scale.set(wide, wide * (canvas.height / canvas.width), 1);
  };
  land.clusters.forEach((cluster, i) => {
    if (!cluster.signpost) return;
    const color = neonFor(cluster.key);
    const note = KIND_NOTE[cluster.kind];
    const canvas = paintFloatingName(cluster.title, note, color, null);
    const texture = track(canvasTexture(canvas));
    // Only the letters and their glow are painted, so the sky shows through all round them.
    const material = track(new THREE.SpriteMaterial({ map: texture, transparent: true, opacity: 0.9, depthWrite: false }));
    const sprite = new THREE.Sprite(material);
    const y = heightAt(cluster.centre.x, cluster.centre.z) + FLOAT.height;
    sprite.position.set(cluster.centre.x, y, cluster.centre.z);
    sizeTo(sprite, canvas);
    sprite.name = `name-${cluster.key}`;
    group.add(sprite);
    floating.set(cluster.key, { sprite, texture, y, phase: i * 1.7, title: cluster.title, note, color });
  });
  return {
    group,
    targets,
    tick: (seconds) => {
      for (const { sprite, y, phase } of floating.values()) {
        const wave = Math.sin(seconds * FLOAT.speed + phase);
        sprite.position.y = y + wave * FLOAT.bob;
        // A gentle swell, and now and then the flicker of a tube catching.
        const flicker = Math.sin(seconds * 23 + phase * 5) > 0.97 ? 0.55 : 1;
        (sprite.material as THREE.SpriteMaterial).opacity = (0.7 + 0.3 * (wave * 0.5 + 0.5)) * flicker;
        const swell = 1 + 0.06 * Math.sin(seconds * FLOAT.speed * 1.5 + phase);
        sprite.scale.set(sprite.userData.wide * swell, sprite.userData.tall * swell, 1);
      }
    },
    setLogo: (key, image, background) => {
      const entry = floating.get(key);
      if (!entry) return;
      const canvas = paintFloatingName(entry.title, entry.note, entry.color, image, background);
      entry.texture.image = canvas;
      entry.texture.needsUpdate = true;
      sizeTo(entry.sprite, canvas);
    },
    dispose: () => disposables.forEach((thing) => thing.dispose()),
  };
}
