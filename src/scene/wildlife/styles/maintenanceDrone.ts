/** A compact hovering service drone with a rotating sensor and illuminated side pods. */
import { defineCreature } from '../contract';

export default defineCreature({
  style: 'maintenanceDrone',
  display: true,
  habitats: ['cloudCity'],
  weight: 3,
  sizes: [0.85, 1.1],
  radius: 0.35,
  gait: 'hover',
  speed: 1.15,
  roam: 18,
  pauses: [1, 3],
  hover: { altitude: 3.8, bob: 0.12 },
  colors: { hull: 0xb9cbd8, trim: 0x526c82, sensor: 0x43e4f3, light: 0xffd88a },
  glow: ['sensor', 'light'],
  build(c) {
    c.box([0, 0.56, 0], [0.62, 0.25, 0.52], 'hull');
    c.ball([0, 0.58, 0.32], [0.19, 0.13, 0.15], 'sensor');
    c.box([0, 0.39, -0.02], [0.42, 0.08, 0.34], 'trim');
    for (const side of [-1, 1]) {
      c.box([side * 0.39, 0.49, -0.03], [0.18, 0.16, 0.38], 'trim');
      c.ball([side * 0.4, 0.51, 0.18], [0.07, 0.055, 0.055], 'light', 0);
    }
    c.part([0, 0.77, -0.02], { kind: 'spin', axis: 'y', amount: Math.PI * 2, rate: 0.7 }, (sensor) => {
      sensor.plate([[-0.32, 0, 0], [-0.08, 0.025, 0.055], [0.08, 0.025, 0.055], [0.32, 0, 0], [0.08, -0.025, -0.055], [-0.08, -0.025, -0.055]], 'sensor');
    });
  },
});
