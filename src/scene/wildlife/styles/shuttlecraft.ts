/** A compact winged passenger shuttle, with a glazed cockpit and twin engine pods. */
import { defineCreature } from '../contract';

export default defineCreature({
  style: 'shuttlecraft',
  display: true,
  habitats: ['cloudCity'],
  weight: 2,
  sizes: [1.15, 1.45],
  radius: 0.7,
  gait: 'hover',
  speed: 2.2,
  roam: 28,
  pauses: [0.8, 2.5],
  hover: { altitude: 5.5, bob: 0.12 },
  flee: { distance: 7, speed: 5 },
  colors: { hull: 0xd9e4f2, dark: 0x536b8b, canopy: 0x4bd8f2, engine: 0x8feaff, light: 0xffd78a },
  glow: ['canopy', 'engine', 'light'],
  build(c) {
    // The shuttle faces +z. A long narrow fuselage and swept wings make its silhouette
    // unmistakably a small atmospheric craft, not a circular flying saucer.
    c.ball([0, 0.52, 0], [0.22, 0.2, 0.82], 'hull');
    c.ball([0, 0.61, 0.48], [0.17, 0.13, 0.25], 'canopy');
    c.plate([
      [-0.16, 0.48, 0.18], [-1.18, 0.43, -0.38], [-1.02, 0.42, -0.68],
      [-0.18, 0.46, -0.28], [0.18, 0.46, -0.28], [1.02, 0.42, -0.68],
      [1.18, 0.43, -0.38], [0.16, 0.48, 0.18],
    ], 'hull');
    c.plate([[-0.13, 0.52, -0.54], [-0.62, 0.49, -0.91], [-0.52, 0.49, -1.02], [-0.1, 0.52, -0.78],
      [0.1, 0.52, -0.78], [0.52, 0.49, -1.02], [0.62, 0.49, -0.91], [0.13, 0.52, -0.54]], 'dark');
    for (const side of [-1, 1]) {
      c.box([side * 0.43, 0.43, -0.48], [0.22, 0.2, 0.72], 'dark');
      c.ball([side * 0.43, 0.43, -0.82], [0.12, 0.1, 0.14], 'engine');
      c.ball([side * 0.43, 0.43, 0.02], [0.045, 0.035, 0.06], 'light', 0);
    }
    c.ball([0, 0.29, -0.72], [0.07, 0.07, 0.22], 'dark', 0);
    c.part([0, 0.42, -0.98], { kind: 'pulse', axis: 'z', amount: 0.18, rate: 2.2 }, (exhaust) => {
      exhaust.ball([0, 0, 0], [0.1, 0.1, 0.24], 'engine', 0);
    });
  },
});
