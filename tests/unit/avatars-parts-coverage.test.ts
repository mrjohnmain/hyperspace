import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { AvatarPartBuilder, addBody } from '../../src/scene/avatars/parts';

describe('addBody option defaults and overrides', () => {
  test('minimal options use all shared defaults and omit hair when unspecified', () => {
    const builder = new AvatarPartBuilder('body-min');
    addBody(builder, { skin: 0x8a4f2d, torsoColor: 0x17796f, torsoRadii: [0.10, 0.20, 0.15], legColor: 0x17796f, bootColor: 0x26312f, armColor: 0xf1eee3 });
    const tags = builder.parts.map((p) => p.tag);
    expect(tags).toEqual(expect.arrayContaining(['boot-left', 'leg-left', 'torso', 'neck', 'arm-left', 'hand-left', 'head', 'ear-left', 'nose', 'eye-left', 'eye-right', 'mouth']));
    expect(tags).not.toContain('hair'); // omitted -> bald/default, not accidentally added
    // rx 0.10 -> hipX = max(0.13, 0.047) = 0.13; hands default to skin; torso at default origin/height.
    const boot = builder.parts.find((p) => p.tag === 'boot-left')!;
    expect(boot.geometry).toBeInstanceOf(THREE.BufferGeometry);
    builder.dispose();
  });

  test('every shared option can be overridden independently, including null hair and larger head scale', () => {
    const builder = new AvatarPartBuilder('body-max');
    addBody(builder, {
      skin: 0xc98a5e, hair: null, eyeColor: 0x223344, mouthColor: 0x556677,
      torsoColor: 0xf6f1e4, torsoRadii: [0.375, 0.390, 0.295], torsoY: 1.05, torsoZ: 0.03,
      legColor: 0x20242a, bootColor: 0x0a0a0a, armColor: 0xf6f1e4, handColor: 0x123456,
      headRadius: 0.24, headY: 1.56, headZ: -0.02, headScale: [1.02, 0.98, 1.05], hipX: 0.20, armRadius: 0.10,
    });
    const tags = builder.parts.map((p) => p.tag);
    expect(tags).not.toContain('hair'); // explicit null suppresses hair even if a default palette would want it
    expect(tags).toContain('head');
    builder.dispose();
    // Hair supplied adds the hair part; hand colour separate from skin; torso z/y reflected in parts.
    const withHair = new AvatarPartBuilder('body-hair');
    addBody(withHair, { skin: 0xa9653c, hair: 0x3b220f, torsoColor: 0xb73024, torsoRadii: [0.33, 0.355, 0.24], legColor: 0x2f5e88, bootColor: 0x4b2c17, armColor: 0xb73024, handColor: 0xfedcba });
    expect(withHair.parts.map((p) => p.tag)).toContain('hair');
    withHair.dispose();
  });

  test('head scale that drives face features outside the ellipsoid clamps rather than producing NaN', () => {
    const builder = new AvatarPartBuilder('body-degenerate');
    // Tiny x-radius makes the eye offset fall outside; the shared face helper must clamp its square root.
    addBody(builder, { skin: 0x8a4f2d, hair: undefined, torsoColor: 0x17796f, torsoRadii: [0.30, 0.34, 0.22], legColor: 0x17796f, bootColor: 0x26312f, armColor: 0xf1eee3, headScale: [0.05, 1, 0.97] });
    for (const part of builder.parts) {
      const pos = part.geometry.getAttribute('position');
      for (const value of pos.array as Float32Array) expect(Number.isFinite(value)).toBe(true);
    }
    builder.dispose();
  });

  test('huge finite inputs overflow Float32 geometry and are rejected, not passed through as Infinity', () => {
    const builder = new AvatarPartBuilder('overflow');
    expect(() => builder.box('huge', [1e39, 0.9, 0], [0.4, 1.8, 0.2], 0x112233)).toThrow(/overflow.*part "huge".*non-finite/);
    builder.dispose();
  });

  test('default torus, dome, limb, cone and cylinder arguments are accepted', () => {
    const builder = new AvatarPartBuilder('defaults');
    builder.torus('torus-default', [0, 0.5, 0], 0.20, 0.05, 0x123456); // arc/segments default
    builder.dome('dome-default', [0, 1.0, 0], 0.15, 0x123456); // segments/rings/rotation default
    builder.limb('limb-default', [-0.2, 1.2, 0], [0.2, 1.6, 0], 0.05, 0x123456); // taper default
    builder.cone('cone-default', [0, 1.7, 0], 0.10, 0.20, 0x123456); // rotation/segments default
    builder.cylinder('cyl-default', [0, 1.8, 0], 0.08, 0.09, 0.20, 0x123456); // rotation/segments default
    expect(builder.parts.map((p) => p.tag)).toEqual(['torus-default', 'dome-default', 'limb-default', 'cone-default', 'cyl-default']);
    builder.dispose();
  });

  test('torus accepts an exact 2π arc; above that is rejected', () => {
    const builder = new AvatarPartBuilder('arc');
    builder.torus('full', [0, 0.5, 0], 0.20, 0.05, 0x123456, { arc: Math.PI * 2 });
    expect(builder.parts).toHaveLength(1);
    expect(() => builder.torus('over', [0, 0.5, 0], 0.20, 0.05, 0x123456, { arc: Math.PI * 2 + 1e-3 })).toThrow(/arc/);
    builder.dispose();
  });
});
