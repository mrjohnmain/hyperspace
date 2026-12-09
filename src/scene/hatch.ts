/**
 * A hatch: a small hinged door in a board on the wall, one to each entry of a menu or each card
 * of a grid. It opens like a door, swinging on its left edge onto a dark opening, and takes you to
 * where the entry leads. Its face carries the entry's name and, for a card, its picture and blurb.
 */
import * as THREE from 'three';
import type { LinkCard } from '../site/model';
import { readableOn } from '../site/color';
import { canvasTexture, context2d, createCanvas, loadImage } from './canvas';
import type { DoorHandle } from './door';
import { coverFit, type PaintContext } from './painter';

export interface HatchLook {
  background: string;
  color?: string;
  font: string;
  fontWeight?: number;
}

const FACE_PX_W = 512;
const OPEN_ANGLE = (Math.PI / 180) * 100;
const FRAME_M = 0.025;
const STAND_OFF = 0.012;
/** The picture takes this much of a card's face, the words the rest. */
const PICTURE_SHARE = 0.52;
const MARGIN = 26;
/** Kept clear at the right of the face for the knob, in face pixels. */
const KNOB_ROOM = 34;

/** Lines of text within a width, at most `maxLines`, the last ending … if there was more. */
export function wrapLines(ctx: Pick<PaintContext, 'measureText'>, text: string, width: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const tried = line ? `${line} ${word}` : word;
    if (ctx.measureText(tried).width <= width || !line) {
      line = tried;
      continue;
    }
    lines.push(line);
    line = word;
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && line) lines.push(line);
  const shown = lines.join(' ').split(/\s+/).length;
  const cut = (text: string) => {
    let kept = Array.from(text);
    while (kept.length > 1 && ctx.measureText(`${kept.join('')}…`).width > width) kept = Array.from(kept.slice(0, -1).join('').trimEnd());
    return `${kept.join('')}…`;
  };
  // A word too long for a line of its own is cut short, rather than running off the hatch.
  lines.forEach((text, i) => {
    if (i < lines.length - 1 && ctx.measureText(text).width > width) lines[i] = cut(text);
  });
  if (shown < words.length || ctx.measureText(lines[lines.length - 1] ?? '').width > width) {
    lines[lines.length - 1] = cut(lines[lines.length - 1] ?? '');
  }
  return lines;
}

/**
 * Paints a hatch's face. A menu entry's name is as large as fits, up to three lines. A card has its
 * picture across the top, then its name, then as much of its blurb as fits.
 */
export function paintHatch(ctx: PaintContext, width: number, height: number, card: LinkCard, look: HatchLook, picture: CanvasImageSource & { width: number; height: number } | null): void {
  const color = look.color ?? readableOn(look.background);
  const weight = look.fontWeight ?? 700;
  ctx.fillStyle = look.background;
  ctx.fillRect(0, 0, width, height);
  // A bevel, so that it reads as a panel rather than a printed label.
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.25;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, width - 20, height - 20);
  ctx.globalAlpha = 1;
  const isCard = !!(card.imageSrc || card.description);
  let top = MARGIN;
  // A card of words alone has no picture to make room for.
  if (isCard && card.imageSrc) {
    const pictureH = Math.round(height * PICTURE_SHARE);
    if (picture) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(MARGIN, MARGIN, width - MARGIN * 2, pictureH - MARGIN);
      ctx.clip();
      const fit = coverFit(picture.width, picture.height, MARGIN, MARGIN, width - MARGIN * 2, pictureH - MARGIN);
      ctx.drawImage(picture, fit.x, fit.y, fit.width, fit.height);
      ctx.restore();
    } else {
      ctx.globalAlpha = 0.12;
      ctx.fillStyle = color;
      ctx.fillRect(MARGIN, MARGIN, width - MARGIN * 2, pictureH - MARGIN);
      ctx.globalAlpha = 1;
    }
    top = pictureH + 18;
  }
  // Words keep clear of the knob, on the right.
  const inner = width - MARGIN * 2 - KNOB_ROOM;
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';
  ctx.textAlign = isCard ? 'left' : 'center';
  const x = isCard ? MARGIN : MARGIN + inner / 2;
  // The name as large as will fit in its space, from generous down to small.
  const nameRoom = isCard ? Math.min(110, height - top - MARGIN) : height - MARGIN * 2 - (card.detail ? 40 : 0);
  // On one line if it fits at a good size; wrapped only when it must be, as larger words on two
  // lines read better than tiny ones on one.
  const fit = (maxLines: number, smallest: number): { size: number; lines: string[] } | null => {
    for (let size = isCard ? 40 : 62; size >= smallest; size -= 2) {
      ctx.font = `${weight} ${size}px ${look.font}`;
      const lines = wrapLines(ctx, card.label, inner, maxLines);
      if (lines.length * size * 1.18 <= nameRoom && !lines.some((line) => line.endsWith('…'))) return { size, lines };
    }
    return null;
  };
  const chosen = fit(1, isCard ? 30 : 40) ?? fit(isCard ? 2 : 3, 24) ?? { size: 24, lines: wrapLines(ctx, card.label, inner, isCard ? 2 : 3) };
  const { size, lines } = chosen;
  ctx.font = `${weight} ${size}px ${look.font}`;
  const nameH = lines.length * size * 1.18;
  const nameTop = isCard ? top : MARGIN + (nameRoom - nameH) / 2;
  lines.forEach((line, i) => ctx.fillText(line, x, nameTop + i * size * 1.18));
  const extra = isCard ? card.description : card.detail;
  if (extra) {
    // Big enough to read from a few paces back.
    const small = isCard ? 32 : 26;
    ctx.font = `400 ${small}px ${look.font}`;
    ctx.globalAlpha = 0.82;
    const room = height - MARGIN - (nameTop + nameH + 10);
    const more = wrapLines(ctx, extra, inner, Math.max(1, Math.floor(room / (small * 1.25))));
    more.forEach((line, i) => ctx.fillText(line, x, nameTop + nameH + 10 + i * small * 1.25));
    ctx.globalAlpha = 1;
  }
}

/** A hatch `width` by `height` metres, its origin at the middle of its bottom edge, as a door's is. */
export function createHatch(card: LinkCard, look: HatchLook, width: number, height: number): DoorHandle {
  const group = new THREE.Group();
  group.name = 'hatch';
  const opening = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ color: 0x050505, toneMapped: false }));
  opening.position.set(0, height / 2, 0.001);
  group.add(opening);

  const frameMaterial = new THREE.MeshLambertMaterial({ color: 0x2b2118 });
  for (const [w, h, x, y] of [
    [FRAME_M, height + FRAME_M * 2, -width / 2 - FRAME_M / 2, height / 2],
    [FRAME_M, height + FRAME_M * 2, width / 2 + FRAME_M / 2, height / 2],
    [width, FRAME_M, 0, height + FRAME_M / 2],
    [width, FRAME_M, 0, -FRAME_M / 2],
  ]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), frameMaterial);
    bar.position.set(x, y, 0.015);
    group.add(bar);
  }

  const pxHeight = Math.round((FACE_PX_W * height) / width);
  const canvas = createCanvas(FACE_PX_W, pxHeight);
  const texture = canvasTexture(canvas);
  const faceMaterial = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.8, emissive: 0xffffff, emissiveMap: texture, emissiveIntensity: 0.3 });
  const pivot = new THREE.Group();
  pivot.position.set(-width / 2, 0, STAND_OFF);
  group.add(pivot);
  const leaf = new THREE.Mesh(new THREE.PlaneGeometry(width, height), faceMaterial);
  leaf.position.set(width / 2, height / 2, 0.004);
  leaf.name = 'hatch-leaf';
  pivot.add(leaf);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  back.position.set(width / 2, height / 2, 0.002);
  back.rotation.y = Math.PI;
  pivot.add(back);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), new THREE.MeshStandardMaterial({ color: 0xd9b45a, metalness: 0.7, roughness: 0.35 }));
  knob.position.set(width - 0.045, height / 2, 0.022);
  pivot.add(knob);

  let live = true;
  let hasPicture = false;
  const draw = (picture: (CanvasImageSource & { width: number; height: number }) | null) => {
    paintHatch(context2d(canvas), FACE_PX_W, pxHeight, card, look, picture);
    texture.needsUpdate = true;
  };
  draw(null);
  if (card.imageSrc) {
    loadImage(card.imageSrc).then(
      (image) => {
        if (!live) return;
        hasPicture = true;
        draw(image as unknown as CanvasImageSource & { width: number; height: number });
      },
      () => {},
    );
  }

  return {
    group,
    hitTarget: leaf,
    setOpen: (amount) => {
      pivot.rotation.y = -OPEN_ANGLE * amount;
    },
    setHighlight: (on) => {
      faceMaterial.emissiveIntensity = on ? 0.6 : 0.3;
    },
    // A hatch shows what its entry is from the start; there's nothing more to paint on later.
    paint: () => {},
    get hasPicture() {
      return hasPicture;
    },
    // A hatch's picture is its card's own, when it has one.
    get pictureSrc() {
      return hasPicture ? (card.imageSrc ?? null) : null;
    },
    dispose: () => {
      live = false;
      texture.dispose();
      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          (child.material as THREE.Material).dispose();
        }
      });
    },
  };
}
