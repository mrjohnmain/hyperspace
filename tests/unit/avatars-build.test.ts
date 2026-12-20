import { describe, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { AVATAR_IDS } from '../../src/scene/avatars/catalog';
import type { AvatarAdapter, AvatarBuilder } from '../../src/scene/avatars/contract';
import { assembleAvatar } from '../../src/scene/avatars/parts';
import { AVATAR_ADAPTERS, defaultAvatarRegistry } from '../../src/scene/avatars/registry';
import doctor from '../../src/scene/avatars/styles/doctor';
import engineer from '../../src/scene/avatars/styles/engineer';
import police from '../../src/scene/avatars/styles/police';
import farmer from '../../src/scene/avatars/styles/farmer';
import chef from '../../src/scene/avatars/styles/chef';

const adapters = [doctor, engineer, police, farmer, chef];
interface RecordedCall { method: string; tag: string; color: number; args: unknown[]; }
function record(adapter: AvatarAdapter) {
  const calls: RecordedCall[] = [];
  const colorAt: Record<string, number> = { ball: 3, box: 3, plate: 5, cylinder: 5, cone: 4, torus: 4, dome: 3, limb: 4 };
  const builder = new Proxy({}, {
    get: (_target, prop: string | symbol) => (...args: unknown[]) => {
      const method = String(prop);
      const tag = String(args[0]);
      const color = Number(args[colorAt[method]]);
      calls.push({ method, tag, color, args });
    },
  }) as AvatarBuilder;
  adapter.build(builder);
  const byTag = new Map(calls.map((call) => [call.tag, call]));
  return { calls, byTag };
}
function headRadii(call: RecordedCall): [number, number, number] {
  const radius = call.args[2] as number | readonly [number, number, number];
  return typeof radius === 'number' ? [radius, radius, radius] : [...radius] as [number, number, number];
}
function ballTop(call: RecordedCall): number {
  const [, y] = call.args[1] as readonly [number, number, number];
  return y + headRadii(call)[1];
}
function tags(adapter: AvatarAdapter): Set<string> { return new Set(record(adapter).calls.map((call) => call.tag)); }
function boxSize(call: RecordedCall): [number, number, number] { return [...(call.args[2] as readonly [number, number, number])] as [number, number, number]; }
function uniqueProfessionTags(id: AvatarAdapter['id']): string[] {
  switch (id) {
    case 'doctor': return ['coat-back', 'cross-back-vertical', 'head-mirror', 'stethoscope-tube-left', 'stethoscope-chestpiece'];
    case 'engineer': return ['vest-stripe-back', 'hard-hat-brim', 'hard-hat-ridge', 'wrench-handle', 'blueprint'];
    case 'police': return ['cap-crown', 'cap-brim', 'badge-chest', 'baton', 'handcuff-left', 'handcuff-right'];
    case 'farmer': return ['hat-brim', 'bib-front', 'strap-back-left', 'pitchfork-handle', 'pitchfork-prong-centre'];
    case 'chef': return ['toque-band', 'toque-top', 'apron-back', 'spoon-handle', 'scarf'];
  }
}

describe('all five adapters build independently, deterministically and legally', () => {
  test('registry returns exactly these five adapters and catalog order', () => {
    expect(AVATAR_ADAPTERS.map((a) => a.id).sort()).toEqual([...AVATAR_IDS].sort());
    expect(defaultAvatarRegistry.adapters.map((a) => a.id)).toEqual(AVATAR_IDS);
  });

  for (const adapter of adapters) {
    test(`${adapter.id}: stands on y≈0, centred x, faces -Z, large head, declared≈measured height, finite bounded geometry`, () => {
      const group = assembleAvatar(adapter);
      expect(group).toBeInstanceOf(THREE.Group);
      expect(group.name).toBe(`avatar-${adapter.id}`);
      expect(group.userData.avatarId).toBe(adapter.id);
      expect(group.userData.front).toBe('-Z');
      expect(group.userData.declaredHeight).toBeCloseTo(adapter.height, 12);
      const box = new THREE.Box3().setFromObject(group);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      expect(box.min.y).toBeGreaterThanOrEqual(-0.001);
      expect(box.min.y).toBeLessThanOrEqual(0.001); // boot soles exactly at 0
      expect(size.y).toBeCloseTo(adapter.height, 1); // declared must match measured incl. props within ~5 cm
      expect(size.y).toBeGreaterThanOrEqual(1.7);
      expect(size.y).toBeLessThanOrEqual(2.05);
      expect(size.x).toBeGreaterThan(0.75); // stocky, readable from behind at ~3 m
      expect(size.x).toBeLessThanOrEqual(1.8);
      expect(size.z).toBeGreaterThan(0.45);
      expect(size.z).toBeLessThanOrEqual(1.5);
      expect(Math.abs(center.x)).toBeLessThanOrEqual(0.38);
      // Real merged meshes: one per colour, all named/tagged, vertex-coloured, flat-shaded, finite and indexed-free.
      expect(group.children.length).toBeGreaterThanOrEqual(8);
      const seenColors = new Set<number>();
      const builtMeshes = meshes(group);
      for (const object of builtMeshes) {
        const mesh = object;
        expect(mesh.isMesh).toBe(true);
        expect(mesh.name).toMatch(new RegExp(`^avatar-${adapter.id}-[0-9a-f]{6}$`));
        expect(mesh.userData.avatarId).toBe(adapter.id);
        expect(mesh.userData.tags.length).toBeGreaterThan(0);
        expect(mesh.userData.tags.every((tag: unknown) => typeof tag === 'string' && tag.length > 0)).toBe(true);
        seenColors.add(mesh.userData.color);
        const geometry = mesh.geometry as THREE.BufferGeometry;
        expect(geometry.index).toBeNull(); // mergeGeometries(false) on non-indexed parts
        const pos = geometry.getAttribute('position');
        const nor = geometry.getAttribute('normal');
        const uv = geometry.getAttribute('uv');
        const col = geometry.getAttribute('color');
        expect(pos).toBeDefined(); expect(nor).toBeDefined(); expect(uv).toBeDefined(); expect(col).toBeDefined();
        expect(pos.count).toBeGreaterThan(0); expect(col.count).toBe(pos.count); expect(col.itemSize).toBe(3);
        for (const value of pos.array as Float32Array) expect(Number.isFinite(value)).toBe(true);
        for (const value of nor.array as Float32Array) expect(Number.isFinite(value)).toBe(true);
        for (const value of col.array as Float32Array) expect(Number.isFinite(value)).toBe(true);
        const material = mesh.material as THREE.MeshLambertMaterial;
        expect(material).toBeInstanceOf(THREE.MeshLambertMaterial);
        expect(material.vertexColors).toBe(true);
        expect(material.flatShading).toBe(true);
        expect(material.map).toBeNull(); // no textures/images
      }
      expect(builtMeshes.length).toBeGreaterThanOrEqual(seenColors.size); // shared colours can occur in independently animated joints
      expect(meshTags(group).sort()).toEqual([...group.userData.parts].sort()); // mesh tags == adapter parts exactly
      group.dispose();
    });

    test(`${adapter.id}: two builds are deeply identical in mesh names, geometry attributes, colours and part ownership`, () => {
      const a = assembleAvatar(adapter);
      const b = assembleAvatar(adapter);
      expect(snapshot(a)).toEqual(snapshot(b));
      a.dispose(); b.dispose();
    });

    test(`${adapter.id}: big head, torso distinct, face on -Z not +Z, feet at floor`, () => {
      const { byTag } = record(adapter);
      const head = byTag.get('head'); expect(head).toBeDefined();
      const headR = headRadii(head!);
      expect(headR[0] * 2).toBeGreaterThanOrEqual(0.45); // ~0.47 m diameter
      expect(headR[0] * 2).toBeLessThanOrEqual(0.51);
      expect(headR[1] * 2).toBeGreaterThanOrEqual(0.45);
      const torso = byTag.get('torso'); expect(torso).toBeDefined();
      const torsoR = headRadii(torso!); // torso ball radius tuple shares shape [x,y,z]
      expect(torsoR[0] * 2).toBeGreaterThan(headR[0] * 1.15); // torso wider than head, stocky not balloon head
      expect(torsoR[2] * 2).toBeGreaterThan(0.40); // deep rounded chest
      const nose = byTag.get('nose'); expect(nose).toBeDefined();
      const eye = byTag.get('eye-left'); expect(eye).toBeDefined();
      const headCenter = head!.args[1] as readonly [number, number, number];
      const noseCenter = nose!.args[1] as readonly [number, number, number];
      const eyeCenter = eye!.args[1] as readonly [number, number, number];
      expect(noseCenter[2]).toBeLessThan(headCenter[2] - headR[2] * 0.85); // protrudes front -Z
      expect(eyeCenter[2]).toBeLessThan(headCenter[2]); // eyes on the -Z face
      expect(noseCenter[2]).toBeLessThan(0); // visibly front, not back
      // Rear geometry exists too: at least one prop/clothing part extends behind the back beyond the torso rear.
      const torsoCenter = torso!.args[1] as readonly [number, number, number];
      const backParts = record(adapter).calls.filter((call) => {
        const center = call.args[1] as readonly [number, number, number] | undefined;
        return Array.isArray(center) && center.length === 3 && typeof center[2] === 'number' && center[2] > torsoCenter[2] + torsoR[2] * 0.62;
      });
      expect(backParts.length).toBeGreaterThan(0); // the third-person rear view has identifying clothing/props
      // Boots bottom exactly at 0; head above torso, not floating.
      const bootL = byTag.get('boot-left')!; const bootR = byTag.get('boot-right')!;
      for (const boot of [bootL, bootR]) { const c = boot.args[1] as readonly [number, number, number]; const s = boxSize(boot); expect(c[1] - s[1] / 2).toBeCloseTo(0, 12); }
    });
  }
});

function meshes(group: THREE.Group): THREE.Mesh[] {
  const found: THREE.Mesh[] = []; group.traverse((object) => { if ((object as THREE.Mesh).isMesh) found.push(object as THREE.Mesh); }); return found;
}
function meshTags(group: THREE.Group): string[] { return meshes(group).flatMap((object) => object.userData.tags as string[]); }

function snapshot(group: THREE.Group) {
  return {
    name: group.name,
    userData: group.userData,
    children: meshes(group).map((mesh) => {
      const geometry = mesh.geometry;
      return {
        name: mesh.name,
        castShadow: mesh.castShadow,
        userData: mesh.userData,
        attributes: Object.fromEntries(Object.entries(geometry.attributes).map(([key, attribute]) => [key, Array.from(attribute.array)])),
        groups: geometry.groups.map((g) => ({ ...g })),
      };
    }),
  };
}

describe('profession discriminators survive beyond the shared body', () => {
  test('each adapter owns its named markers; body parts alone are common, markers are not', () => {
    const allTags = Object.fromEntries(adapters.map((adapter) => [adapter.id, tags(adapter)]));
    // Shared body vocabulary is common to every style, which is allowed.
    for (const adapter of adapters) {
      for (const shared of ['torso', 'head', 'nose', 'eye-left', 'eye-right', 'boot-left', 'boot-right', 'hand-left', 'hand-right']) {
        expect(allTags[adapter.id].has(shared), `${adapter.id} ${shared}`).toBe(true);
      }
    }
    // Profession markers are unique to their adapter (or at least absent from the other four), proving decorations are not shared.
    for (const adapter of adapters) {
      for (const marker of uniqueProfessionTags(adapter.id)) {
        expect(allTags[adapter.id].has(marker), `${adapter.id} should call ${marker}`).toBe(true);
        for (const other of adapters.filter((a) => a.id !== adapter.id)) {
          expect(allTags[other.id].has(marker), `${other.id} must not inherit ${marker}`).toBe(false);
        }
      }
    }
  });

  test('doctor: teal scrubs, off-white coat front/back, red crosses both sides, mirror+strap, stethoscope tubes and chestpiece', () => {
    const { byTag } = record(doctor);
    expect(byTag.get('torso')?.color).toBe(0x17796f); // teal scrubs, not just a white coat
    expect(byTag.get('leg-left')?.color).toBe(0x17796f);
    expect(byTag.get('arm-left')?.color).toBe(0xf1eee3); // coat sleeves
    expect(byTag.get('coat-back')?.color).toBe(0xf1eee3);
    expect(byTag.get('coat-lapel-left')?.color).toBe(0xf1eee3);
    for (const side of ['back', 'front']) {
      expect(byTag.get(`cross-${side}-vertical`)?.color).toBe(0xd92323);
      expect(byTag.get(`cross-${side}-horizontal`)?.color).toBe(0xd92323);
      const v = boxSize(byTag.get(`cross-${side}-vertical`)!); const h = boxSize(byTag.get(`cross-${side}-horizontal`)!);
      expect(v[1]).toBeGreaterThan(v[0] * 2); // a vertical bar taller than wide
      expect(h[0]).toBeGreaterThan(h[1] * 2); // a horizontal bar wider than tall
    }
    expect(byTag.get('head-mirror')).toMatchObject({ method: 'cylinder', color: 0xd7e3e6 });
    expect(byTag.get('head-mirror-strap')).toMatchObject({ method: 'torus', color: 0x34464a });
    for (const tag of ['stethoscope-tube-left', 'stethoscope-tube-right']) expect(byTag.get(tag)).toMatchObject({ method: 'torus', color: 0x213238 });
    expect(byTag.get('stethoscope-chestpiece')).toMatchObject({ method: 'cylinder', color: 0xc9d4d3 });
    // Real built mesh contains the scrub, coat and cross colours as vertex colours.
    const group = assembleAvatar(doctor);
    expect(meshColors(group)).toEqual(expect.arrayContaining([0x17796f, 0xf1eee3, 0xd92323, 0xd7e3e6, 0x213238]));
    group.dispose();
  });

  test('engineer: orange vest with pale reflective stripes front and back, yellow hard hat + brim + ridge, glasses, belt, oversized wrench, blueprint', () => {
    const { byTag, calls } = record(engineer);
    expect(byTag.get('vest-panel-front')?.color).toBe(0xe97818); expect(byTag.get('vest-panel-back')?.color).toBe(0xe97818);
    const stripes = calls.filter((call) => call.tag.startsWith('vest-stripe'));
    expect(stripes.length).toBeGreaterThanOrEqual(8);
    expect(stripes.every((call) => call.color === 0xe8f0df)).toBe(true); // all reflective pale, not random trim
    expect(stripes.some((call) => call.tag === 'vest-stripe-front')).toBe(true); expect(stripes.some((call) => call.tag === 'vest-stripe-back')).toBe(true);
    const brim = byTag.get('hard-hat-brim')!; expect(brim.method).toBe('cylinder'); expect(brim.color).toBe(0xffd31f); expect(Number(brim.args[2])).toBeGreaterThanOrEqual(0.30); // wide brim > head radius
    expect(byTag.get('hard-hat-crown')).toMatchObject({ method: 'dome', color: 0xffd31f });
    const ridge = byTag.get('hard-hat-ridge')!; expect(boxSize(ridge)[2]).toBeGreaterThan(0.35); // fore-aft ridge
    expect(byTag.get('belt-front')?.color).toBe(0x51351d); expect(byTag.get('belt-buckle')?.color).toBe(0xd8b43a);
    for (const tag of ['safety-glasses-left', 'safety-glasses-right']) expect(byTag.get(tag)?.color).toBe(0x20333f);
    expect(byTag.get('safety-glasses-bridge')?.color).toBe(0xd9e4e1);
    const wrench = byTag.get('wrench-handle')!; expect(wrench.method).toBe('limb'); expect(wrench.color).toBe(0xc9d2d1); // long handle
    const head = byTag.get('wrench-head')!; expect(head.method).toBe('torus'); expect(Number(head.args[2])).toBeGreaterThanOrEqual(0.12); // oversized jaw
    expect(byTag.get('wrench-jaw-upper')?.method).toBe('box'); expect(byTag.get('wrench-jaw-lower')?.method).toBe('box');
    expect(byTag.get('blueprint')).toMatchObject({ method: 'cylinder', color: 0x9cc9dc });
    expect(byTag.get('blueprint-band-top')?.method).toBe('torus');
    const group = assembleAvatar(engineer);
    expect(meshColors(group)).toEqual(expect.arrayContaining([0xe97818, 0xe8f0df, 0xffd31f, 0x20333f, 0xc9d2d1, 0x9cc9dc]));
    group.dispose();
  });

  test('police: navy uniform and cap, brim, plain gold badges front/back/cap, belt+pouches, baton, linked cuffs, moustache', () => {
    const { byTag } = record(police);
    expect(byTag.get('torso')?.color).toBe(0x17243f); expect(byTag.get('leg-left')?.color).toBe(0x0e1729); expect(byTag.get('boot-left')?.color).toBe(0x05070a);
    expect(byTag.get('cap-crown')).toMatchObject({ method: 'dome', color: 0x17243f });
    const brim = byTag.get('cap-brim')!; expect(brim.method).toBe('box'); expect(brim.color).toBe(0x05070a); expect(boxSize(brim)[2]).toBeGreaterThan(0.15); // peak projects forward -Z
    expect(byTag.get('cap-button')?.method).toBe('ball'); expect(byTag.get('cap-badge')?.color).toBe(0xf0c43d);
    // Gold is a generic badge/buckle, never a crest, letters or real insignia: adapter has only primitives, no texture/text path.
    expect(byTag.get('badge-chest')?.color).toBe(0xf0c43d); expect(byTag.get('badge-back')?.color).toBe(0xf0c43d);
    expect(byTag.get('badge-chest')?.method).toBe('cylinder');
    expect(byTag.get('belt-front')?.color).toBe(0x111111); expect(byTag.get('belt-buckle')?.color).toBe(0xf0c43d);
    for (const pouch of ['pouch-left', 'pouch-right']) expect(byTag.get(pouch)?.method).toBe('box');
    expect(byTag.get('baton')).toMatchObject({ method: 'limb', color: 0x171008 });
    expect(byTag.get('baton-cap')?.method).toBe('cylinder');
    const cuffs = ['handcuff-left', 'handcuff-right'].map((tag) => byTag.get(tag)!);
    expect(cuffs.every((call) => call.method === 'torus' && call.color === 0xcfd5d2)).toBe(true);
    expect(byTag.get('handcuff-link')?.method).toBe('limb');
    expect(byTag.get('moustache-left')?.color).toBe(0x120c08); expect(byTag.get('moustache-right')?.color).toBe(0x120c08);
    const group = assembleAvatar(police);
    expect(meshColors(group)).toEqual(expect.arrayContaining([0x17243f, 0x0e1729, 0xf0c43d, 0x111111, 0x171008, 0xcfd5d2]));
    group.dispose();
  });

  test('farmer: red shirt, denim overalls with bib/pocket/straps/buttons, wide straw hat ≥0.34 m diameter, yellow neckerchief, boots, upright 3-prong pitchfork', () => {
    const { byTag, calls } = record(farmer);
    expect(byTag.get('torso')?.color).toBe(0xb73024); expect(byTag.get('leg-left')?.color).toBe(0x2f5e88); expect(byTag.get('boot-left')?.color).toBe(0x4b2c17);
    expect(byTag.get('bib-front')?.color).toBe(0x2f5e88); expect(byTag.get('bib-back')?.color).toBe(0x2f5e88); expect(byTag.get('bib-pocket')?.color).toBe(0x3e6f9b);
    for (const strap of ['strap-front-left', 'strap-front-right', 'strap-back-left', 'strap-back-right']) expect(byTag.get(strap)?.color).toBe(0x2f5e88);
    for (const button of ['button-left', 'button-right']) expect(byTag.get(button)?.color).toBe(0xe0bd3e);
    const brim = byTag.get('hat-brim')!; expect(brim.method).toBe('cylinder'); expect(brim.color).toBe(0xd8b24a); const diameter = Number(brim.args[2]) * 2; expect(diameter).toBeGreaterThanOrEqual(0.34); expect(diameter).toBeGreaterThanOrEqual(0.70); // wide caricature brim
    expect(byTag.get('hat-crown')).toMatchObject({ method: 'dome', color: 0xd8b24a }); expect(byTag.get('hat-band')?.color).toBe(0x6b3f1c);
    expect(byTag.get('neckerchief')).toMatchObject({ method: 'torus', color: 0xf0c832 }); expect(byTag.get('neckerchief-knot')?.color).toBe(0xf0c832);
    expect(byTag.get('pitchfork-handle')).toMatchObject({ method: 'limb', color: 0x6d4420 }); expect(byTag.get('pitchfork-crossbar')?.method).toBe('box');
    const prongs = calls.filter((call) => call.tag.startsWith('pitchfork-prong')); expect(prongs).toHaveLength(3); expect(prongs.every((call) => call.method === 'cylinder' && call.color === 0xc5ced0)).toBe(true); expect(prongs.every((call) => Number(call.args[4]) >= 0.20)).toBe(true); // ~20 cm steel prongs
    // Fork stands taller than the hat and reaches near the height declaration, but never beyond the global maximum.
    expect(Math.max(...prongs.map((call) => (call.args[1] as readonly [number, number, number])[1] + Number(call.args[4]) / 2))).toBeGreaterThan(1.90);
    expect(Math.max(...prongs.map((call) => (call.args[1] as readonly [number, number, number])[1] + Number(call.args[4]) / 2))).toBeLessThanOrEqual(2.05);
    const group = assembleAvatar(farmer);
    expect(meshColors(group)).toEqual(expect.arrayContaining([0xb73024, 0x2f5e88, 0xd8b24a, 0x6d4420, 0xc5ced0, 0xf0c832]));
    group.dispose();
  });

  test('chef: big belly, white double-breasted coat + six black buttons, red scarf/tails and apron front/back/bib, tall toque ≫ head, moustache, oversized spoon', () => {
    const { byTag, calls } = record(chef);
    const belly = headRadii(byTag.get('torso')!); expect(belly[0] * 2).toBeGreaterThanOrEqual(0.74); expect(belly[1] * 2).toBeGreaterThanOrEqual(0.76); expect(belly[2] * 2).toBeGreaterThanOrEqual(0.58); // round, not a slim body
    expect(byTag.get('torso')?.color).toBe(0xf6f1e4); expect(byTag.get('leg-left')?.color).toBe(0x20242a); expect(byTag.get('boot-left')?.color).toBe(0x0a0a0a);
    const buttons = calls.filter((call) => call.tag.startsWith('button-')); expect(buttons).toHaveLength(6); expect(buttons.every((call) => call.method === 'cylinder' && call.color === 0x151515)).toBe(true); // two columns × three rows
    const columns = new Set(buttons.map((call) => (call.args[1] as readonly [number, number, number])[0])); const rows = new Set(buttons.map((call) => (call.args[1] as readonly [number, number, number])[1])); expect(columns.size).toBe(2); expect(rows.size).toBe(3);
    expect(byTag.get('scarf')).toMatchObject({ method: 'torus', color: 0xc9252d }); expect(byTag.get('scarf-knot')?.color).toBe(0xc9252d); expect(byTag.get('scarf-tail-left')?.color).toBe(0xc9252d); expect(byTag.get('scarf-tail-right')?.color).toBe(0xc9252d);
    expect(byTag.get('apron-front')?.color).toBe(0x8f1d27); expect(byTag.get('apron-back')?.color).toBe(0x8f1d27); expect(byTag.get('apron-bib')?.color).toBe(0x8f1d27);
    // Tall toque: base band over the head and a top + puffs rising at least 0.20 m above the head's top.
    const head = byTag.get('head')!; const headTop = (head.args[1] as readonly [number, number, number])[1] + headRadii(head)[1];
    const toqueCalls = calls.filter((call) => call.tag.startsWith('toque-')); expect(toqueCalls.length).toBeGreaterThanOrEqual(5);
    const toqueTop = Math.max(...toqueCalls.map((call) => call.method === 'ball' ? ballTop(call) : (call.args[1] as readonly [number, number, number])[1] + Number(call.args[4]) / 2));
    expect(toqueTop).toBeGreaterThan(headTop + 0.20); expect(toqueTop).toBeLessThanOrEqual(2.05); expect(byTag.get('toque-band')?.color).toBe(0xfffaf0); expect(byTag.get('toque-top')?.color).toBe(0xfffaf0);
    expect(byTag.get('moustache-left')?.color).toBe(0x2a180e); expect(byTag.get('moustache-right')?.color).toBe(0x2a180e);
    const handle = byTag.get('spoon-handle')!; expect(handle.method).toBe('limb'); expect(handle.color).toBe(0xcbd3d3); const bowl = byTag.get('spoon-bowl')!; expect(bowl.method).toBe('ball'); expect(bowl.color).toBe(0xcbd3d3); expect(headRadii(bowl)[0] * 2).toBeGreaterThanOrEqual(0.20); // oversized bowl
    const group = assembleAvatar(chef);
    expect(meshColors(group)).toEqual(expect.arrayContaining([0xf6f1e4, 0x20242a, 0x151515, 0xc9252d, 0x8f1d27, 0xfffaf0, 0xcbd3d3]));
    group.dispose();
  });

  test('every adapter calls build independently: mutating a shared body option cannot leak into another build', () => {
    // Each adapter closes over its own torso spec; record calls from doctor twice and engineer once, then doctor again.
    const before = snapshotCalls(record(doctor).calls);
    record(engineer); record(chef);
    const after = snapshotCalls(record(doctor).calls);
    expect(after).toEqual(before);
    // And each assembler result is a fresh group with its own geometries.
    const g1 = assembleAvatar(doctor); const g2 = assembleAvatar(doctor);
    expect((g1.children[0] as THREE.Mesh).geometry).not.toBe((g2.children[0] as THREE.Mesh).geometry);
    g1.dispose(); g2.dispose();
  });
});

function meshColors(group: THREE.Group): number[] { return meshes(group).map((object) => object.userData.color as number); }
function snapshotCalls(calls: RecordedCall[]) { return calls.map((call) => ({ method: call.method, tag: call.tag, color: call.color, args: JSON.parse(JSON.stringify(call.args)) })); }

describe('built avatars are disposable and failures do not leak geometry', () => {
  test('dispose frees each mesh geometry once and the shared material once; second call is a no-op', () => {
    for (const adapter of adapters) {
      const group = assembleAvatar(adapter);
      const geometries = meshes(group).map((object) => object.geometry);
      const materials = [...new Set(meshes(group).map((object) => object.material as THREE.Material))];
      const geometrySpies = geometries.map((g) => vi.spyOn(g, 'dispose'));
      const materialSpies = materials.map((m) => vi.spyOn(m, 'dispose'));
      group.dispose();
      for (const spy of geometrySpies) expect(spy).toHaveBeenCalledTimes(1);
      for (const spy of materialSpies) expect(spy).toHaveBeenCalledTimes(1);
      group.dispose();
      for (const spy of geometrySpies) expect(spy).toHaveBeenCalledTimes(1);
      for (const spy of materialSpies) expect(spy).toHaveBeenCalledTimes(1);
      expect(materials).toHaveLength(1); // one shared vertex-colour material for the whole group
    }
  });

  test('build failure isolates: a throwing adapter does not prevent another adapter, and the message names the id', () => {
    const broken: AvatarAdapter = { id: 'doctor', height: 1.75, build: () => { throw new Error('boom'); } };
    expect(() => assembleAvatar(broken)).toThrow(/doctor.*boom/);
    const ok = assembleAvatar(engineer); expect(ok.children.length).toBeGreaterThan(0); ok.dispose();
    const nonError: AvatarAdapter = { id: 'chef', height: 2.02, build: () => { throw 'string failure'; } };
    expect(() => assembleAvatar(nonError)).toThrow(/chef.*string failure/);
  });
});
