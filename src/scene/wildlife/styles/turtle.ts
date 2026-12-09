/** A sea turtle, come up the sand from the sea, plodding slowly about near the shore. */
import { defineCreature } from '../contract';

export default defineCreature({
  style: 'turtle',
  display: true,
  habitats: ['island'],
  weight: 1,
  sizes: [0.9, 1.2],
  radius: 0.45,
  gait: 'walk',
  speed: 0.22,
  roam: 4,
  pauses: [4, 12],
  stride: 0.25,
  zone: 'edge',
  colors: { shell: 0x5e6e3a, rim: 0x3e4a2a, skin: 0x8c9a70, eye: 0xe8ffd8 },
  glow: ['eye'],
  build(c) {
    c.ball([0, 0.16, 0], [0.36, 0.15, 0.44], 'shell');
    c.ball([0, 0.1, 0], [0.4, 0.06, 0.48], 'rim', 0);
    for (const [x, z] of [[0, 0], [0.16, 0.14], [-0.16, 0.14], [0.16, -0.16], [-0.16, -0.16]]) c.ball([x, 0.27, z], [0.11, 0.04, 0.11], 'rim', 0);
    c.cone([0, 0.04, -0.46], 0.05, 0.12, 'skin');
    // Flippers, rowing it over the sand.
    for (const side of [1, -1]) {
      c.part([0.3 * side, 0.09, 0.22], { kind: 'stride', axis: 'y', amount: 0.5 * side, phase: 0 }, (flipper) => {
        flipper.plate([[0, 0, 0.06], [0.3 * side, -0.05, 0.02], [0.34 * side, -0.06, -0.08], [0, 0, -0.06]], 'skin');
      });
      c.part([0.26 * side, 0.08, -0.3], { kind: 'stride', axis: 'y', amount: 0.35 * side, phase: 0.5 }, (flipper) => {
        flipper.plate([[0, 0, 0.04], [0.14 * side, -0.05, -0.08], [0, 0, -0.08]], 'skin');
      });
    }
    c.part([0, 0.13, 0.42], { kind: 'sway', axis: 'y', amount: 0.3, rate: 0.15 }, (head) => {
      head.limb([0, 0, 0], [0, 0.02, 0.12], 0.06, 'skin', 0.9);
      head.ball([0, 0.04, 0.17], [0.075, 0.065, 0.09], 'skin');
      for (const side of [1, -1]) head.ball([0.05 * side, 0.07, 0.2], [0.014, 0.014, 0.014], 'eye', 0);
    });
  },
});
