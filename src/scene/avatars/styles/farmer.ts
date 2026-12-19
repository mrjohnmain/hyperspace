/**
 * Farmer: a sturdy rural caricature. Red shirt, denim overalls with a clear bib, pocket, straps and buttons front and back,
 * a very wide straw hat with a dark band, a yellow neckerchief, brown boots and a three-pronged pitchfork held upright at the right side.
 */
import { defineAdapter } from '../contract';
import { addBody, torsoSurfaceZ, type TorsoSpec } from '../parts';

const SKIN = 0xa9653c;
const HAIR = 0x3b220f;
const SHIRT = 0xb73024;
const DENIM = 0x2f5e88;
const DENIM_LIGHT = 0x3e6f9b;
const STRAW = 0xd8b24a;
const STRAW_DARK = 0x6b3f1c;
const NECKERCHIEF = 0xf0c832;
const BOOT = 0x4b2c17;
const WOOD = 0x6d4420;
const STEEL = 0xc5ced0;
const BUTTON = 0xe0bd3e;

const torso: TorsoSpec = { center: [0, 1.0, 0], radii: [0.330, 0.355, 0.240] };
const handX = torso.radii[0] + 0.155;
function surfaceZ(x: number, y: number, side: 'front' | 'back'): number {
  return torsoSurfaceZ(torso, x, y, side);
}

export default defineAdapter({
  id: 'farmer',
  height: 2.00,
  build(b) {
    addBody(b, {
      skin: SKIN, hair: HAIR, eyeColor: 0x14201f, mouthColor: 0x4a130e,
      torsoColor: SHIRT, torsoRadii: torso.radii, torsoY: torso.center[1], torsoZ: torso.center[2],
      legColor: DENIM, bootColor: BOOT, armColor: SHIRT, handColor: SKIN,
      headRadius: 0.235, headY: 1.51, headZ: -0.01, armRadius: 0.088, hipX: 0.155,
    });

    // Overalls: bib front and back, a lighter pocket, long straps over both shoulders and brass buttons.
    b.box('bib-front', [0, 0.985, surfaceZ(0, 0.985, 'front') - 0.016], [0.34, 0.40, 0.045], DENIM, [0.045, 0, 0]);
    b.box('bib-back', [0, 0.985, surfaceZ(0, 0.985, 'back') + 0.016], [0.34, 0.40, 0.045], DENIM, [-0.045, 0, 0]);
    b.box('bib-pocket', [0, 1.020, surfaceZ(0, 1.020, 'front') - 0.050], [0.205, 0.150, 0.035], DENIM_LIGHT);
    b.box('strap-front-left', [-0.150, 1.245, surfaceZ(-0.150, 1.235, 'front') - 0.025], [0.075, 0.310, 0.035], DENIM, [0.30, -0.10, -0.10]);
    b.box('strap-front-right', [0.150, 1.245, surfaceZ(0.150, 1.235, 'front') - 0.025], [0.075, 0.310, 0.035], DENIM, [0.30, 0.10, 0.10]);
    b.box('strap-back-left', [-0.150, 1.245, surfaceZ(-0.150, 1.235, 'back') + 0.025], [0.075, 0.310, 0.035], DENIM, [-0.30, 0.10, -0.10]);
    b.box('strap-back-right', [0.150, 1.245, surfaceZ(0.150, 1.235, 'back') + 0.025], [0.075, 0.310, 0.035], DENIM, [-0.30, -0.10, 0.10]);
    b.cylinder('button-left', [-0.135, 1.185, surfaceZ(-0.135, 1.185, 'front') - 0.060], 0.036, 0.036, 0.018, BUTTON, [Math.PI / 2, 0, 0], 10);
    b.cylinder('button-right', [0.135, 1.185, surfaceZ(0.135, 1.185, 'front') - 0.060], 0.036, 0.036, 0.018, BUTTON, [Math.PI / 2, 0, 0], 10);

    // Neckerchief: yellow collar cloth, knot and two tails, clearly different from the red shirt.
    b.torus('neckerchief', [0, 1.345, -0.008], 0.205, 0.043, NECKERCHIEF, { rotation: [Math.PI / 2, 0, 0], radialSegments: 7, tubularSegments: 16 });
    b.ball('neckerchief-knot', [0, 1.315, -0.225], 0.070, NECKERCHIEF);
    b.box('neckerchief-tail-left', [-0.075, 1.185, -0.225], [0.085, 0.205, 0.025], NECKERCHIEF, [0.10, 0.15, 0.18]);
    b.box('neckerchief-tail-right', [0.075, 1.185, -0.225], [0.085, 0.205, 0.025], NECKERCHIEF, [0.10, -0.15, -0.18]);

    // Wide straw hat: brim diameter about 0.74 m, crown and dark band. Dominates the rear silhouette.
    b.cylinder('hat-brim', [0, 1.680, -0.012], 0.370, 0.370, 0.040, STRAW, undefined, 22);
    b.dome('hat-crown', [0, 1.670, -0.012], [0.205, 0.175, 0.205], STRAW, { segments: 16, rings: 8 });
    b.cylinder('hat-band', [0, 1.705, -0.012], 0.212, 0.212, 0.060, STRAW_DARK, undefined, 16);

    // Pitchfork upright in the right hand. Handle low into view, crossbar and three steel prongs at the top <= 2.00 m.
    b.limb('pitchfork-handle', [handX + 0.020, 0.000, -0.090], [handX + 0.020, 1.760, -0.090], 0.034, WOOD, 0.95);
    b.box('pitchfork-crossbar', [handX + 0.020, 1.755, -0.090], [0.315, 0.055, 0.050], WOOD, [0.02, 0, 0]);
    b.cylinder('pitchfork-prong-left', [handX - 0.110, 1.865, -0.090], 0.015, 0.015, 0.205, STEEL, undefined, 8);
    b.cylinder('pitchfork-prong-centre', [handX + 0.020, 1.880, -0.090], 0.015, 0.015, 0.225, STEEL, undefined, 8);
    b.cylinder('pitchfork-prong-right', [handX + 0.150, 1.865, -0.090], 0.015, 0.015, 0.205, STEEL, undefined, 8);
  },
});
