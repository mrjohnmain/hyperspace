/** A moon jelly: a glowing bell that floats a little above the dust, pulsing, its tendrils trailing. */
import { defineCreature } from '../contract';

export default defineCreature({
  style: 'jelly',
  display: true,
  habitats: ['moon'],
  weight: 1,
  sizes: [0.9, 1.3],
  radius: 0.35,
  gait: 'hover',
  speed: 0.45,
  roam: 6,
  pauses: [2, 6],
  hover: { altitude: 1.3, bob: 0.3 },
  colors: { bell: 0x6e4ed2, inner: 0xff9af0, spot: 0xffb8f4, rim: 0xc6a8ff, tendril: 0x9a7aff },
  glow: ['bell', 'inner', 'spot', 'rim', 'tendril'],
  build(c) {
    c.part([0, 0.35, 0], { kind: 'pulse', amount: 0.07, rate: 0.6 }, (bell) => {
      bell.turned([[0.34, 0], [0.33, 0.08], [0.28, 0.2], [0.17, 0.3], [0.001, 0.34]], 'bell');
      bell.ball([0, 0.1, 0], [0.16, 0.1, 0.16], 'inner', 0);
      // Lights about the bell, and round its rim.
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2;
        bell.ball([Math.sin(angle) * 0.25, 0.22, Math.cos(angle) * 0.25], [0.035, 0.035, 0.035], 'spot', 0);
      }
      for (let i = 0; i < 10; i++) {
        const angle = ((i + 0.5) / 10) * Math.PI * 2;
        bell.ball([Math.sin(angle) * 0.34, 0.01, Math.cos(angle) * 0.34], [0.025, 0.02, 0.025], 'rim', 0);
      }
    });
    c.part([0, 0.36, 0], { kind: 'sway', axis: 'x', amount: 0.2, rate: 0.5 }, (tendrils) => {
      for (let i = 0; i < 6; i++) {
        const angle = (i / 6) * Math.PI * 2;
        const [x, z] = [Math.sin(angle) * 0.2, Math.cos(angle) * 0.2];
        tendrils.limb([x, 0, z], [x * 1.2, -0.2, z * 1.2], 0.016, 'tendril', 0.8);
        tendrils.limb([x * 1.2, -0.2, z * 1.2], [x * 0.9, -0.38, z * 0.9], 0.013, 'tendril', 0.5);
      }
    });
  },
});
