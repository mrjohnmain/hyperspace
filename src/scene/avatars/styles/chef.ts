/**
 * Chef: a round welcoming cook. White double-breasted coat with two columns of black buttons, a red neck scarf and apron,
 * a tall white toque rising well above the head, a dark moustache and an oversized spoon in the right hand. No restaurant marks.
 */
import { defineAdapter } from '../contract';
import { addBody, torsoSurfaceZ, type TorsoSpec } from '../parts';

const SKIN = 0xc98a5e;
const COAT = 0xf6f1e4;
const COAT_BRIGHT = 0xfffaf0;
const PANTS = 0x20242a;
const BOOT = 0x0a0a0a;
const BUTTON = 0x151515;
const SCARF = 0xc9252d;
const APRON = 0x8f1d27;
const HAIR = 0x2a180e;
const SPOON = 0xcbd3d3;

const torso: TorsoSpec = { center: [0, 1.0, 0], radii: [0.375, 0.390, 0.295] };
const handX = torso.radii[0] + 0.155;
const handY = torso.center[1] - torso.radii[1] * 0.58;
function surfaceZ(x: number, y: number, side: 'front' | 'back'): number {
  return torsoSurfaceZ(torso, x, y, side);
}

export default defineAdapter({
  id: 'chef',
  height: 2.02,
  build(b) {
    addBody(b, {
      skin: SKIN, hair: null, eyeColor: 0x152022, mouthColor: 0x481611,
      torsoColor: COAT, torsoRadii: torso.radii, torsoY: torso.center[1], torsoZ: torso.center[2],
      legColor: PANTS, bootColor: BOOT, armColor: COAT, handColor: SKIN,
      headRadius: 0.235, headY: 1.52, headZ: -0.015, armRadius: 0.092, hipX: 0.165,
    });

    // Double-breasted front: two columns of three black buttons on the coat front. The back carries the apron instead.
    [-0.13, 0.13].forEach((x, col) => {
      [1.190, 1.065, 0.940].forEach((y, row) => {
        const z = surfaceZ(x, y, 'front');
        b.cylinder(`button-${col === 0 ? 'left' : 'right'}-${row}`, [x, y, z - 0.025], 0.035, 0.035, 0.022, BUTTON, [Math.PI / 2, 0, 0], 10);
      });
    });

    // Red apron over the belly front and back, with waist ties and a bib; makes the chef readable from behind.
    b.box('apron-front', [0, 0.945, surfaceZ(0, 0.945, 'front') - 0.020], [0.40, 0.50, 0.045], APRON, [0.05, 0, 0]);
    b.box('apron-back', [0, 0.945, surfaceZ(0, 0.945, 'back') + 0.020], [0.44, 0.54, 0.050], APRON, [-0.05, 0, 0]);
    b.box('apron-bib', [0, 1.245, surfaceZ(0, 1.245, 'front') - 0.025], [0.27, 0.20, 0.040], APRON, [0.10, 0, 0]);
    b.box('apron-tie-left', [-0.235, 0.805, 0.020], [0.16, 0.065, 0.055], SCARF, [0.05, 0.25, 0.12]);
    b.box('apron-tie-right', [0.235, 0.805, 0.020], [0.16, 0.065, 0.055], SCARF, [0.05, -0.25, -0.12]);

    // Neck scarf: horizontal ring, knot and two tails.
    b.torus('scarf', [0, 1.380, -0.012], 0.215, 0.048, SCARF, { rotation: [Math.PI / 2, 0, 0], radialSegments: 8, tubularSegments: 18 });
    b.ball('scarf-knot', [0, 1.350, -0.295], 0.075, SCARF);
    b.box('scarf-tail-left', [-0.080, 1.205, -0.280], [0.095, 0.220, 0.030], SCARF, [0.12, 0.16, 0.20]);
    b.box('scarf-tail-right', [0.080, 1.205, -0.280], [0.095, 0.220, 0.030], SCARF, [0.12, -0.16, -0.20]);

    // Two-part toque: a band over the head and a tall, slightly overhanging top. Clearly above the 1.75 m head.
    b.cylinder('toque-band', [0, 1.762, -0.015], 0.205, 0.205, 0.100, COAT_BRIGHT, undefined, 16);
    b.ball('toque-top', [0, 1.875, -0.015], [0.228, 0.105, 0.228], COAT_BRIGHT);
    b.ball('toque-puff-left', [-0.150, 1.905, -0.020], 0.080, COAT_BRIGHT);
    b.ball('toque-puff-right', [0.150, 1.905, -0.020], 0.080, COAT_BRIGHT);
    b.ball('toque-puff-centre', [0, 1.935, -0.015], 0.080, COAT_BRIGHT);

    // Moustache, two comma-like boxes under the nose.
    b.box('moustache-left', [-0.060, 1.440, -0.270], [0.115, 0.043, 0.027], HAIR, [0.05, 0.10, 0.22]);
    b.box('moustache-right', [0.060, 1.440, -0.270], [0.115, 0.043, 0.027], HAIR, [0.05, -0.10, -0.22]);

    // Oversized spoon at the right hand: long handle, collar and oval bowl. Top stays below the toque.
    b.limb('spoon-handle', [handX + 0.020, handY - 0.12, -0.075], [handX + 0.100, 1.555, -0.110], 0.037, SPOON, 0.90);
    b.cylinder('spoon-collar', [handX + 0.040, handY + 0.010, -0.080], 0.060, 0.060, 0.065, BUTTON, [Math.PI / 2, 0.2, 0], 12);
    b.ball('spoon-bowl', [handX + 0.120, 1.660, -0.125], [0.115, 0.145, 0.050], SPOON, [0.10, 0.15, -0.20]);
  },
});
