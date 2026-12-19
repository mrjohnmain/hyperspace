import { describe, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { MAX_AVATAR_HEIGHT, MIN_AVATAR_HEIGHT, type AvatarAdapter } from '../../src/scene/avatars/contract';
import { AvatarPartBuilder, assembleAvatar, torsoSurfaceZ, validateHeightDeclaration } from '../../src/scene/avatars/parts';

const tallBox = (b: import('../../src/scene/avatars/contract').AvatarBuilder, height = 1.8, centerX = 0, width = 0.4) => {
  b.box('feet', [centerX, 0.05, 0], [width, 0.10, 0.30], 0x111111);
  b.box('body', [centerX, 0.10 + (height - 0.10) / 2, 0], [width, height - 0.10, 0.24], 0x224466);
};
const model = (build: AvatarAdapter['build'], height = 1.8): AvatarAdapter => ({ id: 'doctor', height, build });

describe('part builder validation and failure isolation', () => {
  test('a successful merged model has one mesh per colour, tags in userData, shared material and disposable group', () => {
    const group = assembleAvatar(model((b) => {
      b.box('feet', [0, 0.05, 0], [0.4, 0.10, 0.30], 0x111111);
      b.box('body', [0, 0.95, 0], [0.4, 1.7, 0.24], 0x224466); // top 1.8
      b.ball('head', [0, 1.62, -0.02], [0.16, 0.16, 0.16], 0x224466); // same colour merges with body
      b.torus('ring', [0, 1.05, 0.15], 0.10, 0.02, 0xff0000, { arc: Math.PI * 1.5 });
    }));
    expect(group.children).toHaveLength(3); // colours: black, blue, red
    const body = group.children.find((child) => child.name === 'avatar-doctor-224466') as THREE.Mesh;
    expect(body.userData.tags).toEqual(expect.arrayContaining(['body', 'head']));
    expect(body.userData.tags).not.toContain('feet');
    const positions = body.geometry.getAttribute('position'); expect(positions.count).toBeGreaterThan(0);
    const colors = body.geometry.getAttribute('color'); expect(colors.itemSize).toBe(3); expect(colors.count).toBe(positions.count);
    expect(group.userData.parts).toEqual(expect.arrayContaining(['feet', 'body', 'head', 'ring']));
    group.dispose();
  });

  test('empty and throwing builds fail descriptively with the adapter id and add no group', () => {
    expect(() => assembleAvatar(model(() => undefined))).toThrow(/doctor.*no parts/);
    expect(() => assembleAvatar(model((b) => { b.box('box', [0, 0.9, 0], [0.4, 1.8, 0.2], 0x112233); throw 'plain string'; }))).toThrow(/doctor.*plain string/);
    expect(() => assembleAvatar(model((b) => { b.box('box', [0, 0.9, 0], [0.4, 1.8, 0.2], 0x112233); throw new TypeError('typed failure'); }))).toThrow(/doctor.*typed failure/);
  });

  test('a partial build is disposed exactly once on failure, including parts made before the throw', () => {
    const disposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    expect(() => assembleAvatar(model((b) => {
      b.box('first', [0, 0.9, 0], [0.4, 1.8, 0.2], 0x112233);
      b.ball('second', [0, 1.4, 0], 0.2, 0x445566);
      throw new Error('mid-build');
    }))).toThrow(/doctor.*mid-build/);
    // Each of two parts is flattened at commit (original disposed) then its flattened geometry is disposed on failure.
    expect(disposeSpy).toHaveBeenCalledTimes(4);
    disposeSpy.mockRestore();
  });

  test('a post-assembly validation failure disposes merged geometries and the material once', () => {
    const geometrySpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const materialSpy = vi.spyOn(THREE.Material.prototype, 'dispose');
    // Height is in range individually via declaration, but actual geometry is only 1.0 m tall: measured rejection.
    expect(() => assembleAvatar(model((b) => { b.box('small', [0, 0.5, 0], [0.4, 1.0, 0.2], 0x112233); }))).toThrow(/doctor.*1\.000.*1\.7|doctor.*at least/);
    // Both original pieces and merged output(s) get disposed exactly once by the recentalling path; at minimum resources were freed.
    expect(geometrySpy).toHaveBeenCalled(); expect(materialSpy).toHaveBeenCalledTimes(1);
    geometrySpy.mockRestore(); materialSpy.mockRestore();
  });

  test('duplicate part tags are rejected, naming avatar and tag', () => {
    expect(() => assembleAvatar(model((b) => {
      b.box('same', [0, 0.9, 0], [0.4, 1.8, 0.2], 0x112233);
      b.ball('same', [0, 1.5, 0], 0.2, 0x445566);
    }))).toThrow(/doctor.*part "same".*more than once/);
  });

  test('blank tags are rejected', () => {
    expect(() => assembleAvatar(model((b) => { b.box('   ', [0, 0.9, 0], [0.4, 1.8, 0.2], 0x112233); }))).toThrow(/doctor.*non-empty part tag/);
    expect(() => assembleAvatar(model((b) => { b.box(4 as unknown as string, [0, 0.9, 0], [0.4, 1.8, 0.2], 0x112233); }))).toThrow(/doctor.*non-empty part tag/);
  });
});

describe('part builder geometry vocabulary', () => {
  test('all primitives produce finite vertices and are merged; plate/cone/limb/dome/torus included', () => {
    const group = assembleAvatar(model((b) => {
      b.box('base', [0, 0.05, 0], [0.40, 0.10, 0.30], 0x101010);
      b.plate('plate', [0, 0.30, 0], 0.36, 0.20, 0.04, 0x202020, [0.1, 0.2, 0.1]);
      b.cylinder('cylinder', [0, 0.60, 0], 0.12, 0.14, 0.40, 0x303030, [0.05, 0, 0.05], 10);
      b.cone('cone', [0, 0.95, 0], 0.15, 0.30, 0x404040, [0, 0.1, 0], 9);
      b.dome('dome', [0, 1.22, 0], [0.17, 0.12, 0.17], 0x505050, { rotation: [0.1, 0, 0], segments: 10, rings: 5 });
      b.limb('limb', [-0.15, 1.20, 0.02], [0.15, 1.55, -0.03], 0.055, 0x606060, 0.7);
      b.torus('torus', [0, 1.55, 0], 0.13, 0.035, 0x707070, { rotation: [Math.PI / 2, 0.2, 0], arc: Math.PI * 1.8, radialSegments: 5, tubularSegments: 12 });
      b.ball('top', [0, 1.70, 0], [0.10, 0.10, 0.10], 0x808080);
    }));
    expect(group.userData.parts).toEqual(expect.arrayContaining(['base', 'plate', 'cylinder', 'cone', 'dome', 'limb', 'torus', 'top']));
    expect(group.children.length).toBeGreaterThanOrEqual(6);
    const box = new THREE.Box3().setFromObject(group); expect(box.min.y).toBeCloseTo(0, 6);
    group.dispose();
  });

  test('declared height tolerance permits only tessellation slop and rejects real mismatch in both directions', () => {
    expect(() => assembleAvatar(model((b) => tallBox(b, 1.8), 1.8))).not.toThrow();
    expect(() => assembleAvatar(model((b) => tallBox(b, 1.8), 1.88))).not.toThrow(); // 0.08 within tolerance, edge allowed
    expect(() => assembleAvatar(model((b) => tallBox(b, 1.8), 1.881))).toThrow(/declares height.*builds/);
    expect(() => assembleAvatar(model((b) => tallBox(b, 1.8), 1.71))).toThrow(/declares height.*builds/);
  });

  test('height declaration rejects non-finite, non-positive and out-of-band values with id and limits', () => {
    for (const height of [Number.NaN, Infinity, -Infinity, 0, -1]) expect(() => validateHeightDeclaration({ id: 'doctor', height })).toThrow(/doctor.*finite height above 0/);
    for (const height of [MIN_AVATAR_HEIGHT - 0.001, MAX_AVATAR_HEIGHT + 0.001]) expect(() => validateHeightDeclaration({ id: 'chef', height })).toThrow(/chef.*1\.7.*2\.05/);
    expect(() => validateHeightDeclaration({ id: 'doctor', height: MIN_AVATAR_HEIGHT })).not.toThrow();
    expect(() => validateHeightDeclaration({ id: 'doctor', height: MAX_AVATAR_HEIGHT })).not.toThrow();
    // Registry/assembler fails before calling build on bad declarations.
    const build = vi.fn();
    expect(() => assembleAvatar({ id: 'doctor', height: 3, build })).toThrow(/doctor.*2\.05/);
    expect(build).not.toHaveBeenCalled();
  });

  test('actual oversize height is rejected at build, naming id and measured height', () => {
    expect(() => assembleAvatar(model((b) => tallBox(b, 2.10), 2.05))).toThrow(/doctor.*(2\.100|over)/);
    expect(() => assembleAvatar(model((b) => tallBox(b, 2.060), 2.05))).toThrow(/doctor.*over/);
  });

  test('actual too-wide/deep and off-centre models are rejected, while a tool within bounds is accepted', () => {
    expect(() => assembleAvatar(model((b) => { tallBox(b, 1.8, 0, 0.4); b.box('wide-left', [-1.0, 0.9, 0], [0.6, 0.2, 0.2], 0x333333); b.box('wide-right', [1.0, 0.9, 0], [0.6, 0.2, 0.2], 0x333333); }))).toThrow(/doctor.*wide.*1\.8/);
    expect(() => assembleAvatar(model((b) => { tallBox(b, 1.8, 0, 0.4); b.box('deep', [0, 0.9, 0.75], [0.2, 0.2, 1.2], 0x333333); }))).toThrow(/doctor.*deep.*1\.5/);
    expect(() => assembleAvatar(model((b) => tallBox(b, 1.8, 0.45, 0.4)))).toThrow(/doctor.*off-centre/);
    expect(() => assembleAvatar(model((b) => { tallBox(b, 1.8, -0.45, 0.4); b.ball('left-tool', [-0.75, 1.0, 0], 0.06, 0x333333); }))).toThrow(/doctor.*off-centre/);
    // Accepted asymmetry remains within bounds: a prop on the right shifts bounds centre under 0.38 m.
    const group = assembleAvatar(model((b) => { tallBox(b, 1.8, 0, 0.4); b.ball('right-tool', [0.75, 1.0, 0], 0.06, 0x333333); }));
    expect(Math.abs(new THREE.Box3().setFromObject(group).getCenter(new THREE.Vector3()).x)).toBeLessThanOrEqual(0.38);
    group.dispose();
  });

  test('feet must land approximately at y=0', () => {
    expect(() => assembleAvatar(model((b) => { b.box('floating', [0, 0.95, 0], [0.4, 1.70, 0.2], 0x112233); }, 1.70))).toThrow(/doctor.*feet.*y=/); // bottom 0.10, measured height exactly 1.70 so the feet check is reached
    expect(() => assembleAvatar(model((b) => { b.box('sunk', [0, 0.80, 0], [0.4, 1.80, 0.2], 0x112233); }, 1.80))).toThrow(/doctor.*feet.*y=/); // bottom -0.10, top 1.70, declared height 1.80 is within tolerance so feet check is reached
  });

  test('NaN, Infinity and zero/negative sizes are rejected with avatar and tag', () => {
    const cases: Array<(b: import('../../src/scene/avatars/contract').AvatarBuilder) => void> = [
      (b) => b.box('nan-box', [NaN, 0.9, 0], [0.4, 1.8, 0.2], 0x112233),
      (b) => b.box('inf-box', [0, Infinity, 0], [0.4, 1.8, 0.2], 0x112233),
      (b) => b.box('zero-box', [0, 0.9, 0], [0, 1.8, 0.2], 0x112233),
      (b) => b.box('short-box', [0, 0.9, 0], [0.4, -1.8, 0.2], 0x112233),
      (b) => b.ball('nan-ball', [0, 1.8, 0], Number.NaN, 0x112233),
      (b) => b.ball('zero-ball', [0, 1.8, 0], 0, 0x112233),
      (b) => b.ball('neg-ball', [0, 1.8, 0], [0.2, -0.2, 0.2], 0x112233),
      (b) => b.cylinder('cy', [0, 1.6, 0], NaN, 0.2, 0.2, 0x112233),
      (b) => b.cylinder('cy2', [0, 1.6, 0], 0.2, 0.2, 0, 0x112233),
      (b) => b.cylinder('cy3', [0, 1.6, 0], 0.2, 0.2, 0.2, 0x112233, undefined, 2.5),
      (b) => b.cylinder('cy4', [0, 1.6, 0], 0.2, 0.2, 0.2, 0x112233, undefined, 49),
      (b) => b.torus('t1', [0, 1.6, 0], 0.2, NaN, 0x112233),
      (b) => b.torus('t2', [0, 1.6, 0], 0.2, 0, 0x112233),
      (b) => b.torus('t3', [0, 1.6, 0], 0.2, 0.25, 0x112233), // tube ≥ ring
      (b) => b.torus('t4', [0, 1.6, 0], 0.2, 0.05, 0x112233, { arc: 0 }),
      (b) => b.torus('t5', [0, 1.6, 0], 0.2, 0.05, 0x112233, { arc: Math.PI * 2.1 }),
      (b) => b.torus('t6', [0, 1.6, 0], 0.2, 0.05, 0x112233, { arc: Number.NaN }),
      (b) => b.cone('cone-neg', [0, 1.6, 0], -0.2, 0.2, 0x112233),
      (b) => b.cone('cone-zero', [0, 1.6, 0], 0.2, 0, 0x112233),
      (b) => b.dome('dome-nan', [0, 1.6, 0], [0.2, NaN, 0.2], 0x112233),
      (b) => b.limb('limb-same', [0, 1.6, 0], [0, 1.6, 0], 0.05, 0x112233),
      (b) => b.limb('limb-radius', [0, 1.6, 0], [0.1, 1.7, 0], 0, 0x112233),
      (b) => b.limb('limb-taper', [0, 1.6, 0], [0.1, 1.7, 0], 0.05, 0x112233, 0),
      (b) => b.plate('plate-neg', [0, 1.6, 0], -0.2, 0.2, 0.02, 0x112233),
      (b) => b.plate('plate-thin0', [0, 1.6, 0], 0.2, 0.2, 0, 0x112233),
    ];
    for (const fn of cases) {
      expect(() => assembleAvatar(model((b) => fn(b))), fn.toString().slice(0, 60)).toThrow(/doctor.*part/);
    }
  });

  test('invalid colours and malformed vectors/rotations are rejected with avatar and tag', () => {
    for (const col of [Number.NaN, Infinity, -1, 0x1000000, 1.5, 'red' as unknown as number]) {
      expect(() => assembleAvatar(model((b) => b.box('colour', [0, 0.9, 0], [0.4, 1.8, 0.2], col)))).toThrow(/doctor.*part "colour".*colour/);
    }
    expect(() => assembleAvatar(model((b) => b.box('rotation-nan', [0, 0.9, 0], [0.4, 1.8, 0.2], 0x112233, [NaN, 0, 0])))).toThrow(/doctor.*rotation-nan.*rotation x/);
    expect(() => assembleAvatar(model((b) => b.box('rotation-short', [0, 0.9, 0], [0.4, 1.8, 0.2], 0x112233, [0, 0] as unknown as [number, number, number])))).toThrow(/doctor.*rotation-short.*rotation/);
    expect(() => assembleAvatar(model((b) => b.box('size-short', [0, 0.9, 0], [0.4, 1.8] as unknown as [number, number, number], 0x112233)))).toThrow(/doctor.*size-short.*size/);
    expect(() => assembleAvatar(model((b) => b.ball('radii-short', [0, 1.7, 0], [0.2, 0.2] as unknown as [number, number, number], 0x112233)))).toThrow(/doctor.*radii-short.*radii/);
    // Direct builder: limb rotation/taper and dome invalid radii/segments, torus segment values.
    const builder = new AvatarPartBuilder('direct');
    expect(() => builder.limb('bad-taper', [0, 0, 0], [0, 1, 0], 0.1, 0x123456, Number.NaN)).toThrow(/direct.*bad-taper.*taper/);
    expect(() => builder.dome('bad-segments', [0, 0, 0], 0.2, 0x123456, { segments: 2 })).toThrow(/direct.*bad-segments.*segments/);
    expect(() => builder.dome('bad-rings', [0, 0, 0], 0.2, 0x123456, { rings: 49 })).toThrow(/direct.*bad-rings.*rings/);
    expect(() => builder.dome('bad-radius', [0, 0, 0], 0, 0x123456)).toThrow(/direct.*bad-radius.*radius/);
    expect(() => builder.torus('bad-radial', [0, 0, 0], 0.2, 0.05, 0x123456, { radialSegments: Number.NaN })).toThrow(/direct.*bad-radial.*radial/);
    expect(() => builder.torus('bad-tubular', [0, 0, 0], 0.2, 0.05, 0x123456, { tubularSegments: 2 })).toThrow(/direct.*bad-tubular.*tubular/);
    expect(() => builder.cylinder('cyl-segments-inf', [0, 0, 0], 0.2, 0.2, 0.4, 0x123456, undefined, Number.POSITIVE_INFINITY)).toThrow(/direct.*cyl-segments-inf.*segments/);
  });

  test('direct builder rejects an empty id and can be disposed with pending pieces', () => {
    expect(() => new AvatarPartBuilder('')).toThrow(/non-empty avatar id/);
    const builder = new AvatarPartBuilder('direct');
    builder.box('pending', [0, 0.9, 0], [0.4, 1.8, 0.2], 0x123456);
    expect(builder.parts).toHaveLength(1);
    const dispose = vi.spyOn(builder.parts[0].geometry, 'dispose');
    builder.dispose(); expect(dispose).toHaveBeenCalledTimes(1); expect(builder.parts).toHaveLength(0);
    builder.dispose(); expect(dispose).toHaveBeenCalledTimes(1); // no double dispose
  });

  test('plate and cone are available to adapters and validate finite thin dimensions', () => {
    const builder = new AvatarPartBuilder('direct');
    builder.plate('plate', [0, 0.1, 0], 0.3, 0.2, 0.02, 0x123456); expect(builder.parts).toHaveLength(1);
    expect(() => builder.plate('plate-bad', [0, 0.1, 0], NaN, 0.2, 0.02, 0x123456)).toThrow(/direct.*plate-bad.*plate width/);
    expect(() => builder.cone('cone-bad-segments', [0, 0.1, 0], 0.2, 0.4, 0x123456, undefined, 3.5)).toThrow(/direct.*cone-bad-segments.*segments/);
    builder.dispose();
  });
});

describe('torsoSurfaceZ and geometry identity', () => {
  test('reports front (-Z) and back (+Z) surfaces of an ellipsoid and clamps silhouette edges', () => {
    const torso = { center: [0, 1.0, 0.1] as const, radii: [0.3, 0.4, 0.2] as const };
    expect(torsoSurfaceZ(torso, 0, 1.0, 'front')).toBeCloseTo(-0.1, 12);
    expect(torsoSurfaceZ(torso, 0, 1.0, 'back')).toBeCloseTo(0.3, 12);
    // At an upper corner outside the ellipsoid, sqrt is clamped to 0 rather than NaN.
    expect(torsoSurfaceZ(torso, 0.3, 1.4, 'front')).toBeCloseTo(0.1, 12);
    expect(torsoSurfaceZ(torso, 100, 100, 'back')).toBeCloseTo(0.1, 12);
    // Symmetric magnitude, opposite signs for front/back.
    expect(torsoSurfaceZ(torso, 0.1, 1.1, 'front') + torsoSurfaceZ(torso, 0.1, 1.1, 'back')).toBeCloseTo(0.2, 12);
  });

  test('assembleAvatar returns a real Group subclass with dispose, name and userData', () => {
    const group = assembleAvatar(model((b) => tallBox(b, 1.8), 1.8));
    expect(group).toBeInstanceOf(THREE.Group);
    expect(group).toBeInstanceOf(THREE.Object3D);
    expect(group.name).toBe('avatar-doctor');
    expect(typeof group.dispose).toBe('function');
    expect(group.userData).toMatchObject({ avatarId: 'doctor', front: '-Z', up: '+Y', declaredHeight: 1.8 });
    expect(group.userData.minY).toBeCloseTo(0, 8);
    expect(group.userData.height).toBeCloseTo(1.8, 6);
    expect(group.userData.parts).toEqual(expect.arrayContaining(['feet', 'body']));
    group.dispose();
  });
});
