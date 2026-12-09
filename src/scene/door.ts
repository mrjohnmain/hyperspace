/** Hinged doors with a painted face, and the open doorway back out to the landscape. */
import { config } from '../config';
import * as THREE from 'three';
import { blend, readableOn } from '../site/color';
import { canvasTexture, context2d, createCanvas, loadImage } from './canvas';
import { DOOR_PX_HEIGHT, DOOR_PX_WIDTH, paintDoor } from './painter';

export interface DoorStyle {
  title: string;
  detail?: string;
  background: string;
  /** Text colour. Defaults to whichever of black or white reads best. */
  color?: string;
  font: string;
  fontWeight?: number;
  logoSrc?: string;
  logoBackground?: string;
  /** Shown if logoSrc is missing or doesn't load: the logo of the site this door is in. */
  fallbackLogoSrc?: string;
  fallbackLogoBackground?: string;
}

/** The last resort, which ships with the app and so is always there. */
/** The app's own logo, which a door falls back to. */
export const appLogo = (): string => config().app.logo;

export const DOOR_DEFAULTS = { width: 1.2, height: 2.3 };

export interface DoorHandle {
  group: THREE.Group;
  hitTarget: THREE.Mesh;
  /** 0 is shut, 1 fully open. */
  setOpen(amount: number): void;
  setHighlight(on: boolean): void;
  paint(style: DoorStyle): void;
  /** Whether a picture has been painted on it. */
  readonly hasPicture: boolean;
  /** Where the picture it shows came from: its own logo, a fallback, or the app's. */
  readonly pictureSrc: string | null;
  dispose(): void;
}

const FRAME = 0.09;
/** Skirting and rails stand 5cm off a wall, and must not run across the doorway. */
const STAND_OFF = 0.06;
const FRAME_DEPTH = 0.14;
const OPEN_ANGLE = (Math.PI / 180) * 105;

/** Every door opens onto plain black, and shows a picture: its own, or failing that the app's. */
export function createDoor(initial: DoorStyle, width = DOOR_DEFAULTS.width, height = DOOR_DEFAULTS.height): DoorHandle {
  const group = new THREE.Group();

  const opening = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ color: 0x000000, fog: false, toneMapped: false }));
  opening.name = 'door-opening';
  opening.position.set(0, height / 2, STAND_OFF + 0.002);
  group.add(opening);

  const frameMaterial = new THREE.MeshLambertMaterial({ color: 0x3a2c20 });
  const frameParts: [number, number, number, number, number][] = [
    [FRAME, height + FRAME, -width / 2 - FRAME / 2, (height + FRAME) / 2, FRAME_DEPTH],
    [FRAME, height + FRAME, width / 2 + FRAME / 2, (height + FRAME) / 2, FRAME_DEPTH],
    [width + FRAME * 2, FRAME, 0, height + FRAME / 2, FRAME_DEPTH],
  ];
  for (const [w, h, x, y, d] of frameParts) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMaterial);
    part.position.set(x, y, d / 2);
    group.add(part);
  }

  const canvas = createCanvas(DOOR_PX_WIDTH, DOOR_PX_HEIGHT);
  const texture = canvasTexture(canvas);
  const faceMaterial = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.32 });

  // The hinge sits on the door's left edge, so the leaf hangs off a pivot.
  const pivot = new THREE.Group();
  pivot.position.set(-width / 2, 0, STAND_OFF + 0.02);
  group.add(pivot);
  const leaf = new THREE.Mesh(new THREE.PlaneGeometry(width, height), faceMaterial);
  leaf.position.set(width / 2, height / 2, 0.02);
  leaf.name = 'door-leaf';
  pivot.add(leaf);
  // A plane can't be seen from behind, which would leave a door you can see through once it swings.
  const leafBack = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ color: 0x000000, fog: false, toneMapped: false }));
  leafBack.position.set(width / 2, height / 2, 0.015);
  leafBack.rotation.y = Math.PI;
  leafBack.name = 'door-leaf-back';
  pivot.add(leafBack);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), new THREE.MeshStandardMaterial({ color: 0xd9b45a, metalness: 0.7, roughness: 0.35 }));
  knob.position.set(width - 0.11, height * 0.46, 0.06);
  pivot.add(knob);

  let token = 0;
  let hasPicture = false;
  let pictureSrc: string | null = null;
  const paint = (style: DoorStyle) => {
    const mine = ++token;
    const ctx = context2d(canvas);
    const color = style.color ?? readableOn(style.background);
    const draw = (logo: HTMLImageElement | null, plaque?: string) => {
      paintDoor(ctx, { title: style.title, detail: style.detail, background: style.background, color, font: style.font, fontWeight: style.fontWeight, logo, logoBackground: plaque });
      hasPicture = !!logo;
      texture.needsUpdate = true;
    };
    frameMaterial.color.set(blend(style.background, '#000000', 0.55));
    draw(null);
    // Works down the list until something loads, so that a door always has a picture.
    const candidates = [
      ...(style.logoSrc ? [{ src: style.logoSrc, plaque: style.logoBackground }] : []),
      ...(style.fallbackLogoSrc ? [{ src: style.fallbackLogoSrc, plaque: style.fallbackLogoBackground }] : []),
      { src: appLogo(), plaque: undefined },
    ];
    const tryFrom = (index: number) => {
      const candidate = candidates[index];
      if (!candidate) return;
      loadImage(candidate.src).then(
        (image) => {
          if (mine !== token) return;
          pictureSrc = candidate.src;
          draw(image, candidate.plaque);
        },
        () => tryFrom(index + 1),
      );
    };
    tryFrom(0);
  };
  paint(initial);

  return {
    group,
    hitTarget: leaf,
    setOpen: (amount) => {
      pivot.rotation.y = -OPEN_ANGLE * amount;
    },
    setHighlight: (on) => {
      faceMaterial.emissiveIntensity = on ? 0.6 : 0.32;
    },
    paint,
    get hasPicture() {
      return hasPicture;
    },
    get pictureSrc() {
      return pictureSrc;
    },
    dispose: () => {
      token++;
      texture.dispose();
      faceMaterial.dispose();
      frameMaterial.dispose();
      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (child.material !== faceMaterial && child.material !== frameMaterial) (child.material as THREE.Material).dispose();
        }
      });
    },
  };
}
