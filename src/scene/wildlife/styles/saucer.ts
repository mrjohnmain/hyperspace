/** A saucer drone: a little flying saucer hovering about the crater floor, its lights going round. */
import { defineCreature } from '../contract';

export default defineCreature({
  style: 'saucer',
  display: true,
  habitats: ['moon'],
  weight: 1,
  sizes: [1, 1.2],
  radius: 0.55,
  gait: 'hover',
  speed: 1.8,
  roam: 10,
  pauses: [1, 4],
  hover: { altitude: 1.6, bob: 0.15 },
  flee: { distance: 5, speed: 4 },
  colors: { hull: 0xb8c2d0, dark: 0x4a5266, dome: 0x7af0ff, light: 0xffd040, beam: 0x6affb0 },
  glow: ['dome', 'light', 'beam'],
  build(c) {
    c.turned([[0.001, -0.06], [0.22, -0.05], [0.5, 0.04], [0.58, 0.1], [0.42, 0.16], [0.001, 0.17]], 'hull');
    c.turned([[0.001, -0.08], [0.16, -0.07], [0.2, -0.04]], 'dark');
    c.ball([0, -0.08, 0], [0.09, 0.03, 0.09], 'beam', 0);
    c.ball([0, 0.19, 0], [0.22, 0.15, 0.22], 'dome');
    c.part([0, 0.1, 0], { kind: 'spin', axis: 'y', amount: 0, rate: 0.4 }, (ring) => {
      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        ring.ball([Math.sin(angle) * 0.57, 0, Math.cos(angle) * 0.57], [0.04, 0.03, 0.04], i % 2 ? 'light' : 'beam', 0);
      }
    });
  },
});
