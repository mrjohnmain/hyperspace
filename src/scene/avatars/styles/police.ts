/**
 * Police officer: a friendly, non-official public-safety caricature. Navy clothing, a peaked cap and plain gold badge
 * shapes only; no force names, crests, letters, rank marks or real insignia. Baton and linked cuffs are generic props on the belt.
 */
import { defineAdapter } from '../contract';
import { addBody, torsoSurfaceZ, type TorsoSpec } from '../parts';

const SKIN = 0x4f2d1e;
const HAIR = 0x120c08;
const NAVY = 0x17243f;
const NAVY_DARK = 0x0e1729;
const BOOT = 0x05070a;
const GOLD = 0xf0c43d;
const TIE = 0x651c24;
const BELT = 0x111111;
const POUCH = 0x20242a;
const BATON = 0x171008;
const STEEL = 0xcfd5d2;

const torso: TorsoSpec = { center: [0, 1.0, 0], radii: [0.305, 0.36, 0.225] };
function surfaceZ(x: number, y: number, side: 'front' | 'back'): number {
  return torsoSurfaceZ(torso, x, y, side);
}

export default defineAdapter({
  id: 'police',
  height: 1.79,
  build(b) {
    addBody(b, {
      skin: SKIN, hair: HAIR, eyeColor: 0x101819, mouthColor: 0x35110f,
      torsoColor: NAVY, torsoRadii: torso.radii, torsoY: torso.center[1], torsoZ: torso.center[2],
      legColor: NAVY_DARK, bootColor: BOOT, armColor: NAVY, handColor: SKIN,
      headRadius: 0.235, headY: 1.51, headZ: -0.01, armRadius: 0.084,
    });

    // Shirt details: plain tie, chest pockets and generic badges (shield-like plate + coin, no engraving).
    b.box('tie', [0, 1.085, surfaceZ(0, 1.085, 'front') - 0.025], [0.075, 0.235, 0.025], TIE, [0.04, 0, 0.02]);
    b.box('pocket-left', [-0.135, 1.115, surfaceZ(-0.135, 1.115, 'front') - 0.020], [0.115, 0.095, 0.025], NAVY_DARK);
    b.box('pocket-right', [0.135, 1.115, surfaceZ(0.135, 1.115, 'front') - 0.020], [0.115, 0.095, 0.025], NAVY_DARK);
    b.cylinder('badge-chest', [0.155, 1.225, surfaceZ(0.155, 1.225, 'front') - 0.030], 0.062, 0.062, 0.024, GOLD, [Math.PI / 2, 0, 0], 12);
    b.cylinder('badge-chest-centre', [0.155, 1.225, surfaceZ(0.155, 1.225, 'front') - 0.046], 0.025, 0.025, 0.008, NAVY_DARK, [Math.PI / 2, 0, 0], 10);
    b.cylinder('badge-back', [-0.150, 1.170, surfaceZ(-0.150, 1.170, 'back') + 0.028], 0.058, 0.058, 0.022, GOLD, [Math.PI / 2, 0, 0], 12);
    b.cylinder('badge-back-centre', [-0.150, 1.170, surfaceZ(-0.150, 1.170, 'back') + 0.043], 0.023, 0.023, 0.008, NAVY_DARK, [Math.PI / 2, 0, 0], 10);

    // Belt, buckle, pouches and the optional moustache above the mouth.
    b.box('belt-front', [0, 0.785, surfaceZ(0, 0.785, 'front') - 0.020], [0.50, 0.095, 0.055], BELT);
    b.box('belt-back', [0, 0.785, surfaceZ(0, 0.785, 'back') + 0.020], [0.50, 0.095, 0.055], BELT);
    b.box('belt-buckle', [0, 0.785, surfaceZ(0, 0.785, 'front') - 0.058], [0.120, 0.070, 0.030], GOLD);
    b.box('pouch-left', [-0.175, 0.785, surfaceZ(-0.175, 0.785, 'back') + 0.060], [0.105, 0.125, 0.060], POUCH, [0.05, -0.08, 0.04]);
    b.box('pouch-right', [0.175, 0.785, surfaceZ(0.175, 0.785, 'back') + 0.060], [0.105, 0.125, 0.060], POUCH, [0.05, 0.08, -0.04]);
    b.box('moustache-left', [-0.055, 1.447, -0.252], [0.105, 0.040, 0.025], HAIR, [0.05, 0.10, 0.20]);
    b.box('moustache-right', [0.055, 1.447, -0.252], [0.105, 0.040, 0.025], HAIR, [0.05, -0.10, -0.20]);

    // Peaked cap: crown, shiny brim, plain gold cap badge and a top button.
    b.dome('cap-crown', [0, 1.610, -0.008], [0.248, 0.125, 0.248], NAVY, { segments: 16, rings: 8 });
    b.cylinder('cap-band', [0, 1.615, -0.008], 0.252, 0.252, 0.075, NAVY_DARK, undefined, 16);
    b.box('cap-brim', [0, 1.600, -0.285], [0.235, 0.035, 0.185], BOOT, [0.08, 0, 0]);
    b.cylinder('cap-badge', [0, 1.695, -0.205], 0.055, 0.055, 0.020, GOLD, [Math.PI / 2, 0, 0], 12);
    b.ball('cap-button', [0, 1.742, -0.008], 0.048, NAVY_DARK);

    // Baton clipped at the right-rear hip, angled upward.
    b.limb('baton', [0.275, 0.665, 0.185], [0.430, 1.120, 0.245], 0.043, BATON, 0.80);
    b.cylinder('baton-cap', [0.438, 1.140, 0.248], 0.050, 0.050, 0.060, GOLD, [0.36, 0.25, 0.18], 10);

    // Handcuffs: two linked tori on the rear belt, with a short joining limb.
    b.torus('handcuff-left', [-0.075, 0.825, surfaceZ(-0.075, 0.825, 'back') + 0.070], 0.058, 0.0145, STEEL, { rotation: [0.08, 0.10, 0.12], radialSegments: 6, tubularSegments: 14 });
    b.torus('handcuff-right', [0.035, 0.825, surfaceZ(0.035, 0.825, 'back') + 0.075], 0.058, 0.0145, STEEL, { rotation: [0.08, -0.10, -0.12], radialSegments: 6, tubularSegments: 14 });
    b.limb('handcuff-link', [-0.020, 0.825, surfaceZ(-0.020, 0.825, 'back') + 0.082], [-0.020, 0.825, surfaceZ(-0.020, 0.825, 'back') + 0.112], 0.012, STEEL, 1);
  },
});
