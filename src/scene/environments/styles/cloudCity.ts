/** A floating metropolis: a broad inhabited cloud-island and distant, independent tower-islands. */
import * as THREE from 'three';
import type { Collider } from '../../../app/collision';
import { walkableReach } from '../../../layout/village';
import { mulberry32 } from '../../../util/random';
import { defineEnvironment } from '../contract';

const SEED = 0xc10d;
const PLATFORM_EDGE = 7;
const CITY_RADIUS = 190;
const TOWER_COUNT = 24;
const WALK_CLOUD_MAX_HEIGHT = 0.9; // Keep low cloud below the avatar's head.

function cloudBank(group: THREE.Group, radius: number, y: number, count: number, seed: number, walkArea = false): void {
  const rng = mulberry32(seed);
  const material = new THREE.MeshLambertMaterial({ color: 0xf1f9ff, transparent: true, opacity: walkArea ? 0.62 : 0.7, depthWrite: false });
  // One instanced draw call per bank keeps the wide cloudscape inexpensive in WebGL and XR.
  const clouds = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 10), material, count);
  clouds.name = 'cloud-bank';
  clouds.userData.cloudPuff = true;
  clouds.userData.walkArea = walkArea;
  const transform = new THREE.Object3D();
  const clusterCount = Math.ceil(count / 5);
  for (let i = 0; i < count; i++) {
    const cluster = Math.floor(i / 5);
    const angle = (cluster / clusterCount) * Math.PI * 2 + rng() * (walkArea ? 0.05 : 0.12);
    const localAngle = angle + (rng() - 0.5) * (walkArea ? 0.12 : 0.1);
    const r = radius * (walkArea ? 0.96 + rng() * 0.12 : 0.72 + rng() * 0.3) + (rng() - 0.5) * (walkArea ? 4 : 14);
    const cloudRadius = walkArea ? 3 + rng() * 2 : 3.5 + rng() * 4;
    const scaleX = cloudRadius * (walkArea ? 1.2 + rng() * 0.5 : 1.15 + rng() * 0.8);
    const scaleY = cloudRadius * (walkArea ? 0.35 + rng() * 0.14 : 0.65 + rng() * 0.5);
    const scaleZ = cloudRadius * (walkArea ? 1.1 + rng() * 0.35 : 1.05 + rng() * 0.8);
    const cloudY = y + rng() * (walkArea ? 4 : 9);
    // Constrain the actual top of each puff, not its centre, to the half-door limit.
    const cloudTopLimit = WALK_CLOUD_MAX_HEIGHT - scaleY;
    transform.position.set(Math.cos(localAngle) * r, walkArea ? Math.min(cloudY, cloudTopLimit) : cloudY, Math.sin(localAngle) * r);
    transform.scale.set(scaleX, scaleY, scaleZ);
    transform.updateMatrix();
    clouds.setMatrixAt(i, transform.matrix);
  }
  clouds.instanceMatrix.needsUpdate = true;
  clouds.computeBoundingSphere();
  group.add(clouds);
}

interface TowerSpec {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  crownHeight: number;
  bodyColor: number;
}

function addTowerInstances(group: THREE.Group, towers: readonly TowerSpec[]): Collider[] {
  const transform = new THREE.Object3D();
  const bases = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1.55, 1.05, 1, 7),
    new THREE.MeshStandardMaterial({ color: 0x637c98, metalness: 0.55, roughness: 0.42 }),
    towers.length,
  );
  bases.name = 'tower-islands';
  const bodies = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.42, roughness: 0.3, emissive: 0x18334b, emissiveIntensity: 0.28 }),
    towers.length,
  );
  bodies.name = 'tower-bodies';
  const crowns = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.62, 1, 6),
    new THREE.MeshStandardMaterial({ color: 0xd7eaff, metalness: 0.65, roughness: 0.22, emissive: 0x315b82, emissiveIntensity: 0.35 }),
    towers.length,
  );
  crowns.name = 'tower-crowns';
  const spines = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0x8feaff, transparent: true, opacity: 0.82, depthWrite: false }),
    towers.length * 2,
  );
  spines.name = 'tower-light-spines';
  const bandCount = towers.reduce((sum, tower) => sum + Math.ceil((tower.height - 6) / 6), 0);
  const bands = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0xffd99a }),
    bandCount,
  );
  bands.name = 'tower-window-bands';

  let bandIndex = 0;
  let spineIndex = 0;
  towers.forEach((tower, i) => {
    transform.position.set(tower.x, -2.5, tower.z);
    transform.scale.set(tower.width, 5, tower.width);
    transform.updateMatrix();
    bases.setMatrixAt(i, transform.matrix);

    transform.position.set(tower.x, tower.height / 2, tower.z);
    transform.scale.set(tower.width, tower.height, tower.depth);
    transform.updateMatrix();
    bodies.setMatrixAt(i, transform.matrix);
    bodies.setColorAt(i, new THREE.Color(tower.bodyColor));

    transform.position.set(tower.x, tower.height + 4, tower.z);
    transform.scale.set(tower.width, tower.crownHeight, tower.width);
    transform.updateMatrix();
    crowns.setMatrixAt(i, transform.matrix);

    for (const side of [-1, 1]) {
      transform.position.set(tower.x + side * tower.width * 0.27, tower.height * 0.52, tower.z + tower.depth / 2 + 0.045);
      transform.scale.set(0.12, tower.height * 0.78, 0.06);
      transform.updateMatrix();
      spines.setMatrixAt(spineIndex++, transform.matrix);
    }

    for (let y = 4; y < tower.height - 2; y += 6) {
      transform.position.set(tower.x, y, tower.z);
      transform.scale.set(tower.width + 0.08, 0.22, tower.depth + 0.08);
      transform.updateMatrix();
      bands.setMatrixAt(bandIndex++, transform.matrix);
    }
  });
  for (const mesh of [bases, bodies, crowns, bands, spines]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return towers.map(({ x, z, width }) => ({ x, z, halfWidth: width * 0.58, halfDepth: width * 0.48, rotationY: 0 }));
}

export default defineEnvironment({
  name: 'cloudCity',
  dimensions(villageRadius) {
    const reach = walkableReach(villageRadius);
    const walkRadius = reach.walkRadius;
    const mountainInner = walkRadius + 7.5;
    return { flatRadius: reach.flatRadius, mountainInner, mountainOuter: mountainInner + CITY_RADIUS, walkRadius };
  },
  terrainHeight: () => 0,
  // No planted trees or tree-like substitutes: the skyline is architectural infrastructure.
  trees: [],
  // The uninterrupted deck is itself the walking surface; paths are etched into its finish instead.
  villagePaths: false,
  sky: { horizon: 0xd7f0ff, zenith: 0x5c9fda, starBrightness: 0, body: 'earth', shootingStars: false },
  lighting: { sky: 0xc9e8ff, ground: 0x7189a8, skyIntensity: 2.7, moon: 0xffedcf, moonIntensity: 1.25, direction: [-45, 65, 30] },
  build({ dims }) {
    const group = new THREE.Group();
    group.name = 'environment-cloudCity';
    const deckRadius = dims.walkRadius + PLATFORM_EDGE;
    // Keep the walk surface truly flat; a cylinder cap here overlapped the island cap and z-fought.
    const deckMaterial = new THREE.MeshStandardMaterial({ color: 0x90afc0, metalness: 0.3, roughness: 0.54 });
    const underside = new THREE.Mesh(new THREE.CylinderGeometry(deckRadius, deckRadius * 0.58, 18, 128), new THREE.MeshStandardMaterial({ color: 0x526e8a, metalness: 0.4, roughness: 0.6 }));
    underside.position.y = -9.1; group.add(underside);
    const deck = new THREE.Mesh(new THREE.CircleGeometry(deckRadius, 128), deckMaterial);
    deck.rotation.x = -Math.PI / 2; deck.name = 'ground'; deck.userData.surface = 'porcelain-alloy'; group.add(deck);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(deckRadius - 0.5, 0.42, 10, 192), new THREE.MeshBasicMaterial({ color: 0x8ddcff, transparent: true, opacity: 0.8 }));
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.43; group.add(rim);
    const inlayMaterial = new THREE.MeshBasicMaterial({ color: 0xb8e6f2, transparent: true, opacity: 0.5, depthWrite: false });
    for (const radius of [deckRadius * 0.32, deckRadius * 0.62, deckRadius * 0.86]) {
      const inlay = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.08, 6, 160), inlayMaterial);
      inlay.rotation.x = Math.PI / 2;
      inlay.position.y = 0.14;
      inlay.name = 'deck-inlay';
      group.add(inlay);
    }
    const seams = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0x42647c, transparent: true, opacity: 0.38, depthWrite: false }),
      24,
    );
    seams.name = 'deck-seams';
    const seam = new THREE.Object3D();
    const seamStart = deckRadius * 0.22;
    const seamEnd = deckRadius - 3;
    for (let i = 0; i < seams.count; i++) {
      const angle = (i / seams.count) * Math.PI * 2;
      const middle = (seamStart + seamEnd) / 2;
      seam.position.set(Math.sin(angle) * middle, 0.045, Math.cos(angle) * middle);
      seam.rotation.set(0, angle, 0);
      seam.scale.set(0.035, 0.018, seamEnd - seamStart);
      seam.updateMatrix();
      seams.setMatrixAt(i, seam.matrix);
    }
    seams.instanceMatrix.needsUpdate = true;
    seams.computeBoundingSphere();
    group.add(seams);
    // Required by the environment contract; Cloud City deliberately draws no path overlays.
    const pathMaterial = new THREE.MeshStandardMaterial({ color: 0x809caf, metalness: 0.24, roughness: 0.62 });

    // Low clouds ring the platform, with enough clearance that none drift over the cabins or avatar.
    cloudBank(group, deckRadius + 15, -0.5, 60, SEED, true);
    // Higher, distant layers build a cloudscape behind the skyline without veiling the inhabited deck.
    cloudBank(group, dims.mountainInner + 55, 15, 100, SEED + 2);
    cloudBank(group, dims.mountainInner + 105, 25, 120, SEED + 4);
    cloudBank(group, dims.mountainInner + 155, 34, 144, SEED + 5);

    // Architectural beacons replace vegetation: low, tapered light pylons integrated into the deck rim.
    const beaconGroup = new THREE.Group(); beaconGroup.name = 'architectural-beacons'; group.add(beaconGroup);
    const beaconMetal = new THREE.MeshStandardMaterial({ color: 0x9fb9c9, metalness: 0.72, roughness: 0.22, emissive: 0x16465b, emissiveIntensity: 0.75 });
    const pylons = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.72, 4.8, 8), beaconMetal, 16);
    pylons.name = 'beacon-pylons';
    const transform = new THREE.Object3D();
    for (let i = 0; i < 16; i++) {
      const angle = i / 16 * Math.PI * 2;
      const radius = deckRadius - 3.2;
      const x = Math.cos(angle) * radius; const z = Math.sin(angle) * radius;
      transform.position.set(x, 2.4, z);
      transform.updateMatrix();
      pylons.setMatrixAt(i, transform.matrix);
    }
    pylons.instanceMatrix.needsUpdate = true;
    pylons.computeBoundingSphere();
    beaconGroup.add(pylons);

    // Separate tower-islands float beyond the village, connected by narrow elevated bridges.
    const rng = mulberry32(SEED + 3);
    const towers: { position: THREE.Vector3; collider: Collider }[] = [];
    const towerSpecs: TowerSpec[] = [];
    const buildingsGroup = new THREE.Group(); buildingsGroup.name = 'buildings'; group.add(buildingsGroup);
    for (let i = 0; i < TOWER_COUNT; i++) {
      const angle = i / TOWER_COUNT * Math.PI * 2 + 0.12;
      const radius = dims.mountainInner + 92 + rng() * 80;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const width = 4.5 + rng() * 3.5;
      const height = 20 + rng() * 48;
      const towerRng = mulberry32(SEED + i * 17);
      const depth = width * (0.72 + towerRng() * 0.25);
      const bodyColor = [0x9bbbd0, 0x789bb5, 0xb4c9d9][Math.floor(towerRng() * 3)];
      const crownHeight = 6 + towerRng() * 8;
      towerSpecs.push({ x, z, width, depth, height, crownHeight, bodyColor });
      const collider: Collider = { x, z, halfWidth: width * 0.58, halfDepth: width * 0.48, rotationY: 0 };
      towers.push({ position: new THREE.Vector3(x, 0, z), collider });
    }
    addTowerInstances(buildingsGroup, towerSpecs);
    // No elevated skybridges: long cross-scene beams obscured the skyline and walking view.

    // Small illuminated landing pads and beacons give the skyline a lived-in transport network.
    const padMaterial = new THREE.MeshBasicMaterial({ color: 0x8feaff, transparent: true, opacity: 0.85 });
    const pads = new THREE.InstancedMesh(new THREE.CircleGeometry(3.2, 24), padMaterial, Math.ceil(towers.length / 2));
    pads.name = 'landing-pads';
    for (let i = 0; i < towers.length; i += 2) {
      const p = towers[i].position;
      transform.rotation.set(-Math.PI / 2, 0, 0);
      transform.position.set(p.x, 2.2, p.z);
      transform.scale.set(1, 1, 1);
      transform.updateMatrix();
      pads.setMatrixAt(i / 2, transform.matrix);
    }
    pads.instanceMatrix.needsUpdate = true;
    pads.computeBoundingSphere();
    buildingsGroup.add(pads);

    const colliders = towers.map(({ collider }) => collider);
    const footprints = colliders;
    return { group, pathMaterial, colliders, footprints };
  },
});
