/**
 * The shared part kit and the assembler. Adapters never create Three objects themselves; they call the
 * builder with named literal parts. That keeps a style inspectable, deterministic and easy to test with a
 * recording builder. The real builder makes actual BufferGeometry, gives every vertex a flat-shaded colour,
 * then merges all pieces sharing a colour into one mesh. There is one material for the whole group and no
 * textures, images, shaders, lights, cameras, network, clocks or randomness.
 *
 * addBody() is only the stocky torso/limb/head vocabulary shared by the five styles. It is not an avatar on
 * its own: every adapter supplies its own torso radii/palette and adds the profession parts that identify it.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAX_AVATAR_HEIGHT, MIN_AVATAR_HEIGHT, type AvatarAdapter, type AvatarBuilder, type AvatarEuler, type AvatarGroup, type AvatarVec3 } from './contract';

export { MAX_AVATAR_HEIGHT, MIN_AVATAR_HEIGHT } from './contract';

const DEFAULT_BALL_SEGMENTS = 14;
const DEFAULT_BALL_RINGS = 9;
const DEFAULT_CYLINDER_SEGMENTS = 12;
const DEFAULT_TORUS_RADIAL = 7;
const DEFAULT_TORUS_TUBULAR = 14;
/** Feet may land a hair's breadth either side of zero through floating-point transforms, never a real hover. */
const FOOT_TOLERANCE = 0.025;
/** A declared height is the style's intended build; actual geometry may differ only by curved-part tessellation. */
const DECLARED_HEIGHT_TOLERANCE = 0.08;
/** Generous bounds for a held tool/hat, still rejecting a model that cannot fit the third-person view. */
const MAX_WIDTH = 1.8;
const MAX_DEPTH = 1.5;
const MAX_CENTER_X = 0.38;

function fail(id: string, tag: string, problem: string): never {
  throw new Error(`Avatar "${id}" part "${tag}" ${problem}`);
}

function finite(value: number, id: string, tag: string, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(id, tag, `needs a finite ${field}, received ${String(value)}.`);
  return value;
}

function positive(value: number, id: string, tag: string, field: string): number {
  const v = finite(value, id, tag, field);
  if (!(v > 0)) fail(id, tag, `needs a positive ${field}, received ${v}.`);
  return v;
}

function vec(value: AvatarVec3, id: string, tag: string, field: string): THREE.Vector3 {
  if (!Array.isArray(value) || value.length !== 3) fail(id, tag, `needs ${field} as [x, y, z].`);
  return new THREE.Vector3(finite(value[0], id, tag, `${field} x`), finite(value[1], id, tag, `${field} y`), finite(value[2], id, tag, `${field} z`));
}

function radii(value: number | AvatarVec3, id: string, tag: string, field: string): THREE.Vector3 {
  if (typeof value === 'number') {
    const r = positive(value, id, tag, field);
    return new THREE.Vector3(r, r, r);
  }
  const v = vec(value, id, tag, `${field} radii`);
  if (!(v.x > 0 && v.y > 0 && v.z > 0)) fail(id, tag, `needs positive ${field} radii [x, y, z], received [${v.x}, ${v.y}, ${v.z}].`);
  return v;
}

function euler(value: AvatarEuler | undefined, id: string, tag: string, field = 'rotation'): THREE.Euler {
  if (value === undefined) return new THREE.Euler(0, 0, 0, 'XYZ');
  if (!Array.isArray(value) || value.length !== 3) fail(id, tag, `needs ${field} as [x, y, z] radians.`);
  return new THREE.Euler(finite(value[0], id, tag, `${field} x`), finite(value[1], id, tag, `${field} y`), finite(value[2], id, tag, `${field} z`), 'XYZ');
}

function segments(value: number | undefined, id: string, tag: string, field: string, fallback: number): number {
  if (value === undefined) return fallback;
  const v = positive(value, id, tag, field);
  if (!Number.isInteger(v) || v < 3 || v > 48) fail(id, tag, `needs ${field} as a whole number from 3 to 48, received ${v}.`);
  return v;
}

function color(value: number, id: string, tag: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0x000000 || value > 0xffffff) {
    fail(id, tag, `needs a colour integer from 0x000000 to 0xffffff, received ${String(value)}.`);
  }
  return value;
}

function applyRotation(geometry: THREE.BufferGeometry, rotation: THREE.Euler): void {
  geometry.rotateX(rotation.x);
  geometry.rotateY(rotation.y);
  geometry.rotateZ(rotation.z);
}

/** One queued literal part, before merging. Geometry is owned by the builder until merged or disposed. */
interface Piece {
  readonly tag: string;
  readonly color: number;
  readonly geometry: THREE.BufferGeometry;
}

/** The real builder. Exported for tests that need to inspect raw pieces; normally used through assembleAvatar(). */
export class AvatarPartBuilder implements AvatarBuilder {
  private readonly pieces: Piece[] = [];
  private readonly seen = new Set<string>();

  readonly id: string;
  constructor(id: string) {
    if (typeof id !== 'string' || !id) throw new Error('An avatar parts builder needs a non-empty avatar id.');
    this.id = id;
  }

  ball(tag: string, center: AvatarVec3, radius: number | AvatarVec3, col: number, rotation?: AvatarEuler): void {
    const [name, ok] = this.begin(tag, col);
    const c = vec(center, this.id, name, 'center');
    const r = radii(radius, this.id, name, 'radius');
    const rot = euler(rotation, this.id, name);
    const geometry = new THREE.SphereGeometry(1, DEFAULT_BALL_SEGMENTS, DEFAULT_BALL_RINGS);
    geometry.scale(r.x, r.y, r.z);
    applyRotation(geometry, rot);
    geometry.translate(c.x, c.y, c.z);
    this.commit(name, ok, geometry);
  }

  box(tag: string, center: AvatarVec3, size: AvatarVec3, col: number, rotation?: AvatarEuler): void {
    const [name, ok] = this.begin(tag, col);
    const c = vec(center, this.id, name, 'center');
    const s = vec(size, this.id, name, 'size');
    if (!(s.x > 0 && s.y > 0 && s.z > 0)) fail(this.id, name, `needs positive box size [width, height, depth], received [${s.x}, ${s.y}, ${s.z}].`);
    const rot = euler(rotation, this.id, name);
    const geometry = new THREE.BoxGeometry(s.x, s.y, s.z);
    applyRotation(geometry, rot);
    geometry.translate(c.x, c.y, c.z);
    this.commit(name, ok, geometry);
  }

  plate(tag: string, center: AvatarVec3, width: number, depth: number, thickness: number, col: number, rotation?: AvatarEuler): void {
    const [name, ok] = this.begin(tag, col);
    const c = vec(center, this.id, name, 'center');
    plateArgsCheck(this.id, name, width, depth, thickness);
    const rot = euler(rotation, this.id, name);
    const geometry = new THREE.BoxGeometry(width, thickness, depth);
    applyRotation(geometry, rot);
    geometry.translate(c.x, c.y, c.z);
    this.commit(name, ok, geometry);
  }

  cylinder(tag: string, center: AvatarVec3, radiusTop: number, radiusBottom: number, height: number, col: number, rotation?: AvatarEuler, seg?: number): void {
    const [name, ok] = this.begin(tag, col);
    const c = vec(center, this.id, name, 'center');
    const rt = positive(radiusTop, this.id, name, 'top radius');
    const rb = positive(radiusBottom, this.id, name, 'bottom radius');
    const h = positive(height, this.id, name, 'height');
    const rot = euler(rotation, this.id, name);
    const geometry = new THREE.CylinderGeometry(rt, rb, h, segments(seg, this.id, name, 'segments', DEFAULT_CYLINDER_SEGMENTS), 1, false);
    applyRotation(geometry, rot);
    geometry.translate(c.x, c.y, c.z);
    this.commit(name, ok, geometry);
  }

  cone(tag: string, center: AvatarVec3, radius: number, height: number, col: number, rotation?: AvatarEuler, seg?: number): void {
    const [name, ok] = this.begin(tag, col);
    const c = vec(center, this.id, name, 'center');
    const r = positive(radius, this.id, name, 'radius');
    const h = positive(height, this.id, name, 'height');
    const rot = euler(rotation, this.id, name);
    const geometry = new THREE.ConeGeometry(r, h, segments(seg, this.id, name, 'segments', DEFAULT_CYLINDER_SEGMENTS), 1, false);
    applyRotation(geometry, rot);
    geometry.translate(c.x, c.y, c.z);
    this.commit(name, ok, geometry);
  }

  torus(tag: string, center: AvatarVec3, radius: number, tube: number, col: number, options: { rotation?: AvatarEuler; arc?: number; radialSegments?: number; tubularSegments?: number } = {}): void {
    const [name, ok] = this.begin(tag, col);
    const c = vec(center, this.id, name, 'center');
    const r = positive(radius, this.id, name, 'ring radius');
    const t = positive(tube, this.id, name, 'tube radius');
    if (!(t < r)) fail(this.id, name, `needs tube radius smaller than ring radius, received tube ${t} and ring ${r}.`);
    const arc = options.arc === undefined ? Math.PI * 2 : finite(options.arc, this.id, name, 'arc');
    if (!(arc > 0 && arc <= Math.PI * 2 + 1e-9)) fail(this.id, name, `needs arc in (0, 2π], received ${arc}.`);
    const radial = segments(options.radialSegments, this.id, name, 'radial segments', DEFAULT_TORUS_RADIAL);
    const tubular = segments(options.tubularSegments, this.id, name, 'tubular segments', DEFAULT_TORUS_TUBULAR);
    const rot = euler(options.rotation, this.id, name);
    const geometry = new THREE.TorusGeometry(r, t, radial, tubular, arc);
    applyRotation(geometry, rot);
    geometry.translate(c.x, c.y, c.z);
    this.commit(name, ok, geometry);
  }

  dome(tag: string, center: AvatarVec3, radius: number | AvatarVec3, col: number, options: { rotation?: AvatarEuler; segments?: number; rings?: number } = {}): void {
    const [name, ok] = this.begin(tag, col);
    const c = vec(center, this.id, name, 'center');
    const r = radii(radius, this.id, name, 'radius');
    const seg = segments(options.segments, this.id, name, 'segments', 16);
    const ringsValue = options.rings === undefined ? 8 : segments(options.rings, this.id, name, 'rings', 8);
    const rot = euler(options.rotation, this.id, name);
    const geometry = new THREE.SphereGeometry(1, seg, ringsValue, 0, Math.PI * 2, 0, Math.PI / 2);
    geometry.scale(r.x, r.y, r.z);
    applyRotation(geometry, rot);
    geometry.translate(c.x, c.y, c.z);
    this.commit(name, ok, geometry);
  }

  limb(tag: string, from: AvatarVec3, to: AvatarVec3, radius: number, col: number, taper = 0.82): void {
    const [name, ok] = this.begin(tag, col);
    const a = vec(from, this.id, name, 'from');
    const b = vec(to, this.id, name, 'to');
    const r = positive(radius, this.id, name, 'radius');
    const endScale = positive(taper, this.id, name, 'taper');
    const direction = b.clone().sub(a);
    const length = direction.length();
    if (!(length > 1e-6)) fail(this.id, name, 'needs distinct from and to points.');
    const geometry = new THREE.CylinderGeometry(r * endScale, r, length, DEFAULT_CYLINDER_SEGMENTS, 1, false);
    geometry.translate(0, length / 2, 0);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()));
    geometry.translate(a.x, a.y, a.z);
    this.commit(name, ok, geometry);
  }

  /** All pieces currently held, in call order. Used by tests and by assembly. */
  get parts(): readonly { tag: string; color: number; geometry: THREE.BufferGeometry }[] {
    return this.pieces;
  }

  /** Dispose every not-yet-merged geometry exactly once. Used when a build throws part-way. */
  dispose(): void {
    for (const piece of this.pieces.splice(0)) piece.geometry.dispose();
  }

  /** Mark the finished pieces handed to the assembler so failure cleanup does not double-dispose them. */
  release(): void {
    this.pieces.length = 0;
  }

  private begin(tag: string, col: number): [string, number] {
    if (typeof tag !== 'string' || !tag.trim()) throw new Error(`Avatar "${this.id}" needs a non-empty part tag.`);
    if (this.seen.has(tag)) throw new Error(`Avatar "${this.id}" part "${tag}" is declared more than once; part tags must be unique.`);
    this.seen.add(tag);
    return [tag, color(col, this.id, tag)];
  }

  private commit(tag: string, col: number, geometry: THREE.BufferGeometry): void {
    // Every primitive built above is indexed; flatten once here. Flat-shading is a material property, but face normals
    // are still computed so consumers can inspect honest low-poly geometry without an index buffer.
    const flat = geometry.toNonIndexed();
    geometry.dispose();
    flat.computeVertexNormals();
    try {
      const position = flat.getAttribute('position');
      for (let i = 0; i < position.array.length; i += 1) {
        if (!Number.isFinite(position.array[i])) fail(this.id, tag, 'produced a non-finite vertex position.');
      }
    } catch (error) {
      flat.dispose();
      throw error;
    }
    this.pieces.push({ tag, color: col, geometry: flat });
  }
}

function plateArgsCheck(id: string, tag: string, width: number, depth: number, thickness: number): void {
  positive(width, id, tag, 'plate width');
  positive(depth, id, tag, 'plate depth');
  positive(thickness, id, tag, 'plate thickness');
}

/** The vertical/horizontal surface of an ellipsoid torso at x,y, for pinning coat panels, badges and tools to it. */
export interface TorsoSpec {
  readonly center: AvatarVec3;
  readonly radii: AvatarVec3;
}

/** z on the front (-) or back (+) of a torso ellipsoid. Clamped at silhouette edges rather than NaN. */
export function torsoSurfaceZ(torso: TorsoSpec, x: number, y: number, side: 'front' | 'back'): number {
  const dx = (x - torso.center[0]) / torso.radii[0];
  const dy = (y - torso.center[1]) / torso.radii[1];
  const rim = Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
  return torso.center[2] + (side === 'front' ? -1 : 1) * torso.radii[2] * rim;
}

/** Options for the stocky body common to the five styles. Professions still vary radii, palette, limbs and props. */
export interface BodyOptions {
  readonly skin: number;
  /** Hair at the back/top of the head, under hats where present. Omit/null for a bald chef under a toque. */
  readonly hair?: number | null;
  readonly eyeColor?: number;
  readonly mouthColor?: number;
  readonly torsoColor: number;
  readonly torsoRadii: AvatarVec3;
  readonly torsoY?: number;
  readonly torsoZ?: number;
  readonly legColor: number;
  readonly bootColor: number;
  readonly armColor: number;
  readonly handColor?: number;
  readonly headRadius?: number;
  readonly headY?: number;
  readonly headZ?: number;
  readonly headScale?: AvatarVec3;
  readonly hipX?: number;
  /** Sleeve/arm radius; stocky caricatures usually 0.078..0.095. */
  readonly armRadius?: number;
}

/**
 * Adds feet at exactly y=0, legs, a rounded torso, bent-free arms, and a large head with ears/nose/eyes/mouth.
 * Front is -Z throughout. This is shared geometry vocabulary, not a complete avatar: no profession is conveyed
 * by these calls alone, and every caller adds its own identifying clothing/tools.
 */
export function addBody(b: AvatarBuilder, options: BodyOptions): void {
  const torsoY = options.torsoY ?? 1.0;
  const torsoZ = options.torsoZ ?? 0;
  const [rx, ry, rz] = options.torsoRadii;
  const hipX = options.hipX ?? Math.max(0.13, rx * 0.47);
  const armRadius = options.armRadius ?? 0.083;
  const headRadius = options.headRadius ?? 0.235;
  const headY = options.headY ?? 1.51;
  const headZ = options.headZ ?? -0.01;
  const headScale = options.headScale ?? [1, 1, 0.97];
  const skin = options.skin;
  const hand = options.handColor ?? skin;
  const eye = options.eyeColor ?? 0x152025;
  const mouth = options.mouthColor ?? 0x4a1717;
  const shoulderX = rx + 0.018;
  const shoulderY = torsoY + ry * 0.62;
  const handX = rx + 0.155;
  const handY = torsoY - ry * 0.58;
  const handZ = -0.055;

  b.box('boot-left', [-hipX, 0.07, -0.055], [0.205, 0.14, 0.31], options.bootColor);
  b.box('boot-right', [hipX, 0.07, -0.055], [0.205, 0.14, 0.31], options.bootColor);
  b.cylinder('leg-left', [-hipX, 0.455, 0.012], 0.096, 0.102, 0.655, options.legColor);
  b.cylinder('leg-right', [hipX, 0.455, 0.012], 0.096, 0.102, 0.655, options.legColor);
  b.ball('torso', [0, torsoY, torsoZ], [rx, ry, rz], options.torsoColor);
  b.cylinder('neck', [0, torsoY + ry * 0.91, torsoZ + 0.002], 0.092, 0.099, 0.18, skin);
  b.limb('arm-left', [-shoulderX, shoulderY, 0.012], [-handX, handY, handZ], armRadius, options.armColor, 0.86);
  b.limb('arm-right', [shoulderX, shoulderY, 0.012], [handX, handY, handZ], armRadius, options.armColor, 0.86);
  b.ball('hand-left', [-handX, handY, handZ], 0.106, hand);
  b.ball('hand-right', [handX, handY, handZ], 0.106, hand);

  const hr: AvatarVec3 = [headRadius * headScale[0], headRadius * headScale[1], headRadius * headScale[2]];
  b.ball('head', [0, headY, headZ], hr, skin);
  b.ball('ear-left', [-hr[0] - 0.004, headY - 0.005, headZ + 0.004], 0.056, skin);
  b.ball('ear-right', [hr[0] + 0.004, headY - 0.005, headZ + 0.004], 0.056, skin);
  b.ball('nose', [0, headY - 0.008, headZ - hr[2] - 0.038], 0.055, skin);
  const eyeX = headRadius * 0.405;
  const eyeY = headY + 0.047;
  const eyeZ = featureZ(headZ, hr, eyeX, eyeY - headY) - 0.017;
  b.ball('eye-left', [-eyeX, eyeY, eyeZ], 0.034, eye);
  b.ball('eye-right', [eyeX, eyeY, eyeZ], 0.034, eye);
  const mouthY = headY - 0.079;
  const mouthZ = featureZ(headZ, hr, 0, mouthY - headY) - 0.012;
  b.box('mouth', [0, mouthY, mouthZ], [0.132, 0.030, 0.024], mouth);
  if (options.hair != null) {
    b.ball('hair', [0, headY + headRadius * 0.43, headZ + headRadius * 0.24], [headRadius * 0.88, headRadius * 0.50, headRadius * 0.80], options.hair);
  }
}

function featureZ(headZ: number, hr: AvatarVec3, x: number, yOffset: number): number {
  const dx = x / hr[0];
  const dy = yOffset / hr[1];
  return headZ - hr[2] * Math.sqrt(Math.max(0.05, 1 - dx * dx - dy * dy));
}

function mergeTagged(id: string, pieces: Piece[], col: number): { geometry: THREE.BufferGeometry; tags: string[] } {
  const tags: string[] = [];
  const geometries = pieces.map((piece) => {
    const flat = piece.geometry; // assembled from commit(), already non-indexed with normals
    const position = flat.getAttribute('position');
    const c = new THREE.Color(col);
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i += 1) {
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    tags.push(piece.tag);
    return flat;
  });
  const merged = mergeGeometries(geometries, false);
  if (!merged) throw new Error(`Avatar "${id}" could not merge its ${tags.join(', ')} parts in colour #${hex(col)}.`);
  return { geometry: merged, tags };
}

function avatarMotionKey(avatar: string, tag: string): string | null {
  const match = /^(arm|hand|leg|boot)-(left|right)$/.exec(tag);
  if (match) return `${match[1] === 'arm' || match[1] === 'hand' ? 'arm' : 'leg'}-${match[2]}`;
  // Handheld profession props follow the hand carrying them rather than floating in place.
  if (avatar === 'engineer' && tag.startsWith('wrench-')) return 'arm-right';
  if (avatar === 'engineer' && tag.startsWith('blueprint')) return 'arm-left';
  if (avatar === 'chef' && tag.startsWith('spoon-')) return 'arm-right';
  if (avatar === 'police' && tag.startsWith('baton')) return 'arm-right';
  return null;
}
function avatarMotionPivot(key: string): [number, number, number] {
  const side = key.endsWith('left') ? -1 : 1;
  return key.startsWith('arm') ? [side * 0.34, 1.23, 0.012] : [side * 0.15, 0.78, 0.012];
}

function hex(col: number): string { return col.toString(16).padStart(6, '0'); }

class BuiltAvatarGroup extends THREE.Group implements AvatarGroup {
  private disposed = false;
  readonly materials: readonly THREE.Material[];
  constructor(materials: readonly THREE.Material[]) { super(); this.materials = materials; }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const geometries = new Set<THREE.BufferGeometry>();
    this.traverse((object) => {
      if ((object as THREE.Mesh).isMesh) geometries.add((object as THREE.Mesh).geometry);
    });
    geometries.forEach((g) => g.dispose());
    new Set(this.materials).forEach((m) => m.dispose());
  }
}

/**
 * Builds one avatar from an adapter. This is the only path main should need. It creates fresh state per call,
 * so one style cannot mutate another; on any error it disposes every piece made so far and rethrows with the id.
 * On success it returns group meshes named `avatar-<id>-<colour>`, tagged with `userData.avatarId`, colour and
 * source part tags, plus group.userData containing the measured height, front and part names. Call dispose() when
 * the avatar is removed from the scene or replaced.
 *
 * Geometry contract enforced here: finite vertices by construction, floor at ~0, x-centred within held props,
 * front -Z by every adapter, and measured height within [MIN_AVATAR_HEIGHT, MAX_AVATAR_HEIGHT] and within
 * DECLARED_HEIGHT_TOLERANCE of adapter.height. A height/declaration mismatch fails rather than silently scaling it.
 */
export function assembleAvatar(adapter: AvatarAdapter): AvatarGroup {
  validateHeightDeclaration(adapter);
  const builder = new AvatarPartBuilder(adapter.id);
  let group: BuiltAvatarGroup | null = null;
  try {
    adapter.build(builder);
    if (!builder.parts.length) throw new Error(`Avatar "${adapter.id}" built no parts.`);
    const byColor = new Map<number, Piece[]>();
    const moving = new Map<string, Piece[]>();
    for (const piece of builder.parts) {
      const motionKey = avatarMotionKey(adapter.id, piece.tag);
      if (motionKey) moving.set(motionKey, [...(moving.get(motionKey) ?? []), piece]);
      else byColor.set(piece.color, [...(byColor.get(piece.color) ?? []), piece]);
    }
    const allPieces = builder.parts.slice();
    builder.release(); // assembly owns the pieces now; each is disposed exactly once on success or failure
    const remaining = new Set(allPieces);
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    group = new BuiltAvatarGroup([material]);
    group.name = `avatar-${adapter.id}`;
    try {
      const addMerged = (parent: THREE.Object3D, pieces: Piece[], col: number, prefix: string) => {
        const merged = mergeTagged(adapter.id, pieces, col);
        pieces.forEach((piece) => { piece.geometry.dispose(); remaining.delete(piece); });
        const mesh = new THREE.Mesh(merged.geometry, material);
        mesh.name = `${prefix}-${hex(col)}`; mesh.castShadow = true; mesh.receiveShadow = false;
        mesh.userData = { avatarId: adapter.id, color: col, tags: [...merged.tags] };
        parent.add(mesh);
      };
      for (const [col, pieces] of byColor) addMerged(group, pieces, col, `avatar-${adapter.id}`);
      for (const [key, pieces] of moving) {
        const pivot = avatarMotionPivot(key);
        const joint = new THREE.Group(); joint.name = `avatar-motion-${key}`;
        joint.position.set(...pivot);
        joint.userData = { motion: key.startsWith('arm') ? 'arm' : 'leg', phase: key.endsWith('left') ? 0 : Math.PI };
        for (const piece of pieces) piece.geometry.translate(-pivot[0], -pivot[1], -pivot[2]);
        const byJointColor = new Map<number, Piece[]>();
        for (const piece of pieces) byJointColor.set(piece.color, [...(byJointColor.get(piece.color) ?? []), piece]);
        for (const [col, sameColor] of byJointColor) addMerged(joint, sameColor, col, `avatar-${adapter.id}`);
        group.add(joint);
      }
    } catch (error) {
      remaining.forEach((piece) => piece.geometry.dispose()); // pieces not yet merged keep ownership here
      throw error;
    }
    const size = measure(group);
    validateBuiltMeasurements(adapter, size);
    group.userData = {
      avatarId: adapter.id,
      front: '-Z',
      up: '+Y',
      declaredHeight: adapter.height,
      height: size.height,
      width: size.width,
      depth: size.depth,
      minY: size.minY,
      parts: [...byColor.values()].flatMap((pieces) => pieces.map((p) => p.tag)),
    };
    return group;
  } catch (error) {
    builder.dispose();
    group?.dispose();
    throw decoratedError(adapter.id, error);
  }
}

/** Validates only the declaration, for registry-time checks before any geometry is built. */
export function validateHeightDeclaration(adapter: Pick<AvatarAdapter, 'id' | 'height'>): void {
  if (typeof adapter.height !== 'number' || !Number.isFinite(adapter.height) || adapter.height <= 0) {
    throw new Error(`Avatar "${adapter.id}" needs a finite height above 0 metres, received ${String(adapter.height)}.`);
  }
  if (adapter.height < MIN_AVATAR_HEIGHT || adapter.height > MAX_AVATAR_HEIGHT) {
    throw new Error(`Avatar "${adapter.id}" declares height ${adapter.height} m; expected ${MIN_AVATAR_HEIGHT}–${MAX_AVATAR_HEIGHT} m including props.`);
  }
}

interface Measurements { readonly width: number; readonly height: number; readonly depth: number; readonly minY: number; readonly centerX: number; }

function measure(group: THREE.Group): Measurements {
  // Every committed part is non-empty with finite vertices, so a built group always has a finite box.
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  return { width: size.x, height: size.y, depth: size.z, minY: box.min.y, centerX: center.x };
}

function validateBuiltMeasurements(adapter: AvatarAdapter, size: Measurements): void {
  if (size.height > MAX_AVATAR_HEIGHT + 1e-4) {
    throw new Error(`Avatar "${adapter.id}" builds ${size.height.toFixed(3)} m tall including props, over the ${MAX_AVATAR_HEIGHT} m limit.`);
  }
  if (size.height < MIN_AVATAR_HEIGHT - 1e-4) {
    throw new Error(`Avatar "${adapter.id}" builds only ${size.height.toFixed(3)} m tall; expected at least ${MIN_AVATAR_HEIGHT} m.`);
  }
  if (Math.abs(size.height - adapter.height) > DECLARED_HEIGHT_TOLERANCE) {
    throw new Error(`Avatar "${adapter.id}" declares height ${adapter.height} m but builds ${size.height.toFixed(3)} m including props (tolerance ${DECLARED_HEIGHT_TOLERANCE} m).`);
  }
  if (size.minY < -FOOT_TOLERANCE || size.minY > FOOT_TOLERANCE) {
    throw new Error(`Avatar "${adapter.id}" feet are at y=${size.minY.toFixed(3)} m; expected approximately 0.`);
  }
  if (size.width > MAX_WIDTH) throw new Error(`Avatar "${adapter.id}" is ${size.width.toFixed(3)} m wide; expected at most ${MAX_WIDTH} m including props.`);
  if (size.depth > MAX_DEPTH) throw new Error(`Avatar "${adapter.id}" is ${size.depth.toFixed(3)} m deep; expected at most ${MAX_DEPTH} m including props.`);
  if (Math.abs(size.centerX) > MAX_CENTER_X) throw new Error(`Avatar "${adapter.id}" is off-centre on x (bounds centre ${size.centerX.toFixed(3)} m); expected within ${MAX_CENTER_X} m.`);
}

function decoratedError(id: string, error: unknown): Error {
  if (error instanceof Error && error.message.includes(`Avatar "${id}"`)) return error;
  const detail = error instanceof Error ? error.message : String(error);
  return new Error(`Avatar "${id}" failed to build: ${detail}`);
}
