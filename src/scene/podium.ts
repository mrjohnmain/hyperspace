/** The search podium in the middle of the valley: a stone lectern with a lit search box and keys. */
import * as THREE from 'three';
import { FACE_BOX, FACE_KEYS, faceKeyAt } from '../layout/searchKeys';
import { canvasTexture, context2d, createCanvas } from './canvas';
import type { Interactable } from './interior';

const FACE_PX_W = 1024;
const FACE_PX_H = 760;
const FACE_W_M = 1.25;
const FACE_H_M = FACE_W_M * (FACE_PX_H / FACE_PX_W);
const TILT = -0.85;
const FONT = 'system-ui, sans-serif';
const BODY = '#14192f';
const KEY = '#2a3358';
const ACCENT = '#ffd166';
const TEXT = '#eef2ff';
const PLACEHOLDER = 'Type here to search the web';

export interface PodiumFace {
  text: string;
  /** Where the caret is, while the box is being typed in. */
  caret: number | null;
  status?: string;
}

export interface Podium {
  group: THREE.Group;
  face: THREE.Mesh;
  /** Paints what's being typed. */
  show(face: PodiumFace): void;
  interactable: Interactable;
}

function paintFace(ctx: CanvasRenderingContext2D, face: PodiumFace): void {
  const W = FACE_PX_W;
  const H = FACE_PX_H;
  ctx.fillStyle = BODY;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = ACCENT;
  ctx.font = `700 54px ${FONT}`;
  ctx.fillText(face.status ?? 'Search', W * FACE_BOX.x, H * 0.08);

  const box = { x: FACE_BOX.x * W, y: FACE_BOX.y * H, width: FACE_BOX.width * W, height: FACE_BOX.height * H };
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(box.x, box.y, box.width, box.height);
  if (face.caret !== null) {
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 8;
    ctx.strokeRect(box.x, box.y, box.width, box.height);
  }
  const pad = 20;
  const room = box.width - pad * 2;
  ctx.font = `500 46px ${FONT}`;
  const middle = box.y + box.height / 2;
  if (!face.text && face.caret === null) {
    ctx.fillStyle = '#6b7280';
    ctx.fillText(PLACEHOLDER, box.x + pad, middle);
  } else {
    // Long queries scroll, keeping the end in view.
    const before = face.text.slice(0, face.caret ?? face.text.length);
    const overflow = Math.max(0, ctx.measureText(before).width - room + 4);
    ctx.save();
    ctx.beginPath();
    ctx.rect(box.x + pad, box.y, room, box.height);
    ctx.clip();
    ctx.fillStyle = '#111827';
    ctx.fillText(face.text, box.x + pad - overflow, middle);
    if (face.caret !== null) ctx.fillRect(box.x + pad - overflow + ctx.measureText(before).width, middle - 26, 4, 52);
    ctx.restore();
  }

  for (const key of FACE_KEYS) {
    const isAction = key.label === 'Search';
    ctx.fillStyle = isAction ? ACCENT : KEY;
    ctx.fillRect(key.x * W, key.y * H, key.width * W, key.height * H);
    ctx.fillStyle = isAction ? BODY : TEXT;
    ctx.font = `600 ${key.label.length > 1 ? 36 : 46}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(key.label, (key.x + key.width / 2) * W, (key.y + key.height / 2) * H);
    ctx.textAlign = 'left';
  }
}

const keyLabel = (key: string) => {
  if (key === 'box') return 'Search box: click and type';
  if (key === 'submit') return 'Search';
  if (key === 'backspace') return 'Delete';
  return key === ' ' ? 'Space' : key;
};

export function createPodium(): Podium {
  const group = new THREE.Group();
  group.name = 'podium';
  const stone = new THREE.MeshLambertMaterial({ color: 0x8d90a0 });
  const dark = new THREE.MeshLambertMaterial({ color: 0x4c4f5f });

  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.72, 0.16, 24), dark);
  plinth.position.y = 0.08;
  group.add(plinth);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 0.72, 18), stone);
  column.position.y = 0.52;
  group.add(column);

  // Sloped towards whoever approaches from the spawn side.
  const lectern = new THREE.Group();
  lectern.position.set(0, 1.15, 0.05);
  lectern.rotation.x = TILT;
  group.add(lectern);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(FACE_W_M + 0.1, FACE_H_M + 0.1, 0.07), dark);
  slab.position.z = -0.04;
  lectern.add(slab);

  const canvas = createCanvas(FACE_PX_W, FACE_PX_H);
  const ctx = context2d(canvas);
  const texture = canvasTexture(canvas);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(FACE_W_M, FACE_H_M), new THREE.MeshBasicMaterial({ map: texture }));
  face.name = 'podium-face';
  lectern.add(face);

  const show = (state: PodiumFace) => {
    paintFace(ctx, state);
    texture.needsUpdate = true;
  };
  show({ text: '', caret: null });

  return {
    group,
    face,
    show,
    interactable: {
      mesh: face,
      resolve: (uv) => {
        const key = uv && faceKeyAt(uv.x, 1 - uv.y);
        return key ? { label: keyLabel(key), action: { type: 'searchKey', key } } : null;
      },
    },
  };
}
