/**
 * Engineer: a sturdy, friendly builder. The vest is orange with pale reflective stripes front and back; the hard hat
 * has a brim and a raised ridge; the wrench is deliberately oversized and held at the right hand, and a rolled blueprint
 * rides in the left. No employer marks, text or sponsor logos.
 */
import { defineAdapter } from '../contract';
import { addBody, torsoSurfaceZ, type TorsoSpec } from '../parts';

const SKIN = 0x6f3f24;
const SHIRT = 0x25465a;
const VEST = 0xe97818;
const STRIPE = 0xe8f0df;
const HAT = 0xffd31f;
const HAT_DARK = 0xd9a90f;
const BELT = 0x51351d;
const BUCKLE = 0xd8b43a;
const WRENCH = 0xc9d2d1;
const GLASS = 0x20333f;
const GLASS_FRAME = 0xd9e4e1;
const BLUEPRINT = 0x9cc9dc;
const BLUEPRINT_BAND = 0x315d70;

const torso: TorsoSpec = { center: [0, 1.0, 0], radii: [0.325, 0.37, 0.245] };
const handX = torso.radii[0] + 0.155;
const handY = torso.center[1] - torso.radii[1] * 0.58;

function surfaceZ(x: number, y: number, side: 'front' | 'back'): number {
  return torsoSurfaceZ(torso, x, y, side);
}

export default defineAdapter({
  id: 'engineer',
  height: 1.83,
  build(b) {
    addBody(b, {
      skin: SKIN, hair: 0x19120d, eyeColor: 0x132022, mouthColor: 0x462016,
      torsoColor: SHIRT, torsoRadii: torso.radii, torsoY: torso.center[1], torsoZ: torso.center[2],
      legColor: 0x2c3a3a, bootColor: 0x2b2117, armColor: VEST, handColor: SKIN,
      headRadius: 0.235, headY: 1.51, headZ: -0.01, armRadius: 0.089,
    });

    // Vest panels and stripes, front and back. The torso beneath is a dark work shirt; the orange panels carry the hi-vis read.
    b.box('vest-panel-front', [0, 1.015, surfaceZ(0, 1.015, 'front') - 0.018], [0.43, 0.50, 0.045], VEST, [0.035, 0, 0]);
    b.box('vest-panel-back', [0, 1.015, surfaceZ(0, 1.015, 'back') + 0.018], [0.43, 0.50, 0.045], VEST, [-0.035, 0, 0]);
    b.box('vest-stripe-front', [0, 1.045, surfaceZ(0, 1.045, 'front') - 0.052], [0.46, 0.075, 0.025], STRIPE);
    b.box('vest-stripe-back', [0, 1.045, surfaceZ(0, 1.045, 'back') + 0.052], [0.46, 0.075, 0.025], STRIPE);
    b.box('vest-stripe-front-low', [0, 0.895, surfaceZ(0, 0.895, 'front') - 0.052], [0.40, 0.060, 0.025], STRIPE);
    b.box('vest-stripe-back-low', [0, 0.895, surfaceZ(0, 0.895, 'back') + 0.052], [0.40, 0.060, 0.025], STRIPE);
    b.box('vest-stripe-shoulder-left', [-0.155, 1.255, -0.035], [0.075, 0.23, 0.030], STRIPE, [0.55, 0.18, -0.16]);
    b.box('vest-stripe-shoulder-right', [0.155, 1.255, -0.035], [0.075, 0.23, 0.030], STRIPE, [0.55, -0.18, 0.16]);
    b.box('vest-stripe-shoulder-back-left', [-0.155, 1.255, 0.045], [0.075, 0.23, 0.030], STRIPE, [-0.55, -0.18, -0.16]);
    b.box('vest-stripe-shoulder-back-right', [0.155, 1.255, 0.045], [0.075, 0.23, 0.030], STRIPE, [-0.55, 0.18, 0.16]);

    // Belt and buckle around the waist, front and back so the rear view is not a blank shirt.
    b.box('belt-front', [0, 0.785, surfaceZ(0, 0.785, 'front') - 0.018], [0.50, 0.095, 0.055], BELT);
    b.box('belt-back', [0, 0.785, surfaceZ(0, 0.785, 'back') + 0.018], [0.50, 0.095, 0.055], BELT);
    b.box('belt-buckle', [0, 0.785, surfaceZ(0, 0.785, 'front') - 0.055], [0.115, 0.070, 0.030], BUCKLE);

    // Hard hat: wide brim, tall crown and a fore-aft ridge. Height is governed by the ridge, checked in the build test.
    b.cylinder('hard-hat-brim', [0, 1.640, -0.01], 0.315, 0.315, 0.038, HAT, undefined, 20);
    b.dome('hard-hat-crown', [0, 1.625, -0.01], [0.255, 0.160, 0.255], HAT, { segments: 16, rings: 8 });
    b.box('hard-hat-ridge', [0, 1.795, -0.01], [0.085, 0.055, 0.375], HAT_DARK, [0.025, 0, 0]);

    // Safety glasses on the face, with a bridge and temple arms reaching toward the ears.
    b.box('safety-glasses-left', [-0.096, 1.558, -0.247], [0.125, 0.075, 0.028], GLASS, [0.04, -0.10, 0]);
    b.box('safety-glasses-right', [0.096, 1.558, -0.247], [0.125, 0.075, 0.028], GLASS, [0.04, 0.10, 0]);
    b.box('safety-glasses-bridge', [0, 1.566, -0.263], [0.075, 0.024, 0.022], GLASS_FRAME);
    b.limb('safety-glasses-arm-left', [-0.155, 1.565, -0.225], [-0.238, 1.565, -0.020], 0.014, GLASS_FRAME, 0.9);
    b.limb('safety-glasses-arm-right', [0.155, 1.565, -0.225], [0.238, 1.565, -0.020], 0.014, GLASS_FRAME, 0.9);

    // Oversized open-ended wrench in the right hand: long shaft, a two-jaw head and a collar at the grip.
    b.limb('wrench-handle', [handX + 0.015, handY - 0.28, -0.085], [handX + 0.105, 1.285, -0.115], 0.052, WRENCH, 0.88);
    b.torus('wrench-head', [handX + 0.130, 1.385, -0.125], 0.132, 0.047, WRENCH, { arc: Math.PI * 1.42, rotation: [0.08, 0.18, -0.55], radialSegments: 7, tubularSegments: 16 });
    b.box('wrench-jaw-upper', [handX + 0.200, 1.465, -0.135], [0.115, 0.075, 0.065], WRENCH, [0.15, 0.25, 0.55]);
    b.box('wrench-jaw-lower', [handX + 0.065, 1.440, -0.105], [0.105, 0.070, 0.060], WRENCH, [-0.12, -0.25, -0.65]);
    b.cylinder('wrench-collar', [handX + 0.035, handY - 0.02, -0.095], 0.070, 0.070, 0.070, BELT, [Math.PI / 2, 0.2, 0], 12);

    // Rolled blueprint in the left hand, with two retaining bands.
    b.cylinder('blueprint', [-handX - 0.060, handY + 0.170, -0.045], 0.072, 0.072, 0.66, BLUEPRINT, [0.13, 0, 0.10], 14);
    b.torus('blueprint-band-top', [-handX - 0.103, handY + 0.410, -0.008], 0.073, 0.016, BLUEPRINT_BAND, { rotation: [Math.PI / 2, 0.10, 0], radialSegments: 6, tubularSegments: 14 });
    b.torus('blueprint-band-bottom', [-handX - 0.020, handY - 0.060, -0.078], 0.073, 0.016, BLUEPRINT_BAND, { rotation: [Math.PI / 2, 0.10, 0], radialSegments: 6, tubularSegments: 14 });
  },
});
