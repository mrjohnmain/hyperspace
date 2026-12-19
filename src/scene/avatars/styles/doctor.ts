/**
 * Doctor: a cheerful, non-realistic physician caricature. Scrubs are teal, coat off-white, and the cross is just a
 * red plus built from two boxes on each side of the body. No text, hospital names, caduceus or medical-snake insignia.
 * Shared limbs come from addBody; this file owns the doctor's proportions, palette and identifying parts.
 */
import { defineAdapter } from '../contract';
import { addBody, torsoSurfaceZ, type TorsoSpec } from '../parts';

const SKIN = 0x8a4f2d;
const HAIR = 0x241710;
const SCRUBS = 0x17796f;
const COAT = 0xf1eee3;
const CROSS = 0xd92323;
const MIRROR = 0xd7e3e6;
const STRAP = 0x34464a;
const SCOPE = 0x213238;
const SCOPE_METAL = 0xc9d4d3;

const torso: TorsoSpec = { center: [0, 1.0, 0], radii: [0.305, 0.345, 0.225] };

function surfaceZ(x: number, y: number, side: 'front' | 'back'): number {
  return torsoSurfaceZ(torso, x, y, side);
}

export default defineAdapter({
  id: 'doctor',
  height: 1.75,
  build(b) {
    addBody(b, {
      skin: SKIN, hair: HAIR, eyeColor: 0x121b1c, mouthColor: 0x5a1818,
      torsoColor: SCRUBS, torsoRadii: torso.radii, torsoY: torso.center[1], torsoZ: torso.center[2],
      legColor: SCRUBS, bootColor: 0x26312f, armColor: COAT, handColor: SKIN,
      headRadius: 0.235, headY: 1.51, headZ: -0.01,
    });

    // Off-white coat: open at the front over teal scrubs, whole across the back where the App camera will see it.
    b.box('coat-back', [0, 1.015, surfaceZ(0, 1.015, 'back') + 0.012], [0.43, 0.50, 0.045], COAT, [0.035, 0, 0]);
    b.box('coat-lapel-left', [-0.185, 1.035, surfaceZ(-0.185, 1.035, 'front') - 0.012], [0.165, 0.46, 0.055], COAT, [0.06, -0.10, -0.10]);
    b.box('coat-lapel-right', [0.185, 1.035, surfaceZ(0.185, 1.035, 'front') - 0.012], [0.165, 0.46, 0.055], COAT, [0.06, 0.10, 0.10]);
    b.box('coat-skirt-left', [-0.19, 0.755, surfaceZ(-0.19, 0.80, 'front') - 0.015], [0.15, 0.18, 0.05], COAT, [0.10, -0.12, -0.08]);
    b.box('coat-skirt-right', [0.19, 0.755, surfaceZ(0.19, 0.80, 'front') - 0.015], [0.15, 0.18, 0.05], COAT, [0.10, 0.12, 0.08]);

    // Generic red crosses, front and back. Just two boxes each, no lettering and no snake.
    b.box('cross-back-vertical', [0, 1.055, surfaceZ(0, 1.055, 'back') + 0.049], [0.075, 0.225, 0.028], CROSS);
    b.box('cross-back-horizontal', [0, 1.055, surfaceZ(0, 1.055, 'back') + 0.063], [0.205, 0.075, 0.028], CROSS);
    b.box('cross-front-vertical', [0.02, 1.055, surfaceZ(0.02, 1.055, 'front') - 0.020], [0.065, 0.195, 0.026], CROSS);
    b.box('cross-front-horizontal', [0.02, 1.055, surfaceZ(0.02, 1.055, 'front') - 0.034], [0.175, 0.065, 0.026], CROSS);

    // Head mirror: a strap around the temples and a shallow round reflector on the forehead.
    b.torus('head-mirror-strap', [0, 1.585, -0.01], 0.224, 0.0165, STRAP, { rotation: [Math.PI / 2, 0, 0], radialSegments: 7, tubularSegments: 18 });
    b.cylinder('head-mirror', [0, 1.592, -0.251], 0.073, 0.073, 0.026, MIRROR, [Math.PI / 2, 0, 0], 16);
    b.cylinder('head-mirror-hole', [0, 1.592, -0.267], 0.021, 0.021, 0.008, STRAP, [Math.PI / 2, 0, 0], 12);

    // Stethoscope: two curved tubes meeting at a chestpiece, plus ear tubes. Built as geometry, not a decal.
    b.torus('stethoscope-tube-left', [-0.085, 1.005, -0.230], 0.125, 0.017, SCOPE, { rotation: [0.10, 0.12, -0.36], arc: Math.PI * 1.12, radialSegments: 7, tubularSegments: 16 });
    b.torus('stethoscope-tube-right', [0.090, 1.005, -0.230], 0.125, 0.017, SCOPE, { rotation: [0.10, -0.12, 0.36], arc: Math.PI * 1.12, radialSegments: 7, tubularSegments: 16 });
    b.limb('stethoscope-ear-left', [-0.075, 1.225, -0.185], [-0.155, 1.345, -0.105], 0.016, SCOPE, 0.9);
    b.limb('stethoscope-ear-right', [0.075, 1.225, -0.185], [0.155, 1.345, -0.105], 0.016, SCOPE, 0.9);
    b.cylinder('stethoscope-chestpiece', [0.005, 0.885, surfaceZ(0.005, 0.885, 'front') - 0.028], 0.062, 0.062, 0.025, SCOPE_METAL, [Math.PI / 2, 0, 0], 16);
    b.cylinder('stethoscope-chestpiece-centre', [0.005, 0.885, surfaceZ(0.005, 0.885, 'front') - 0.046], 0.027, 0.027, 0.008, SCOPE, [Math.PI / 2, 0, 0], 12);
  },
});
